/**
 * Polling controlado da API do Holyrics.
 *
 * Garantias:
 * - Ciclos estritamente sequenciais: nunca há dois ciclos simultâneos (sem acúmulo de requisições).
 * - Cada requisição tem timeout próprio.
 * - Backoff exponencial em falhas, com reconexão automática (o ciclo continua tentando).
 * - Respostas de uma "geração" anterior (após parar/reconectar) são descartadas: nada atrasado é aplicado.
 * - A consulta leve (sem slides) roda a cada intervalo; a consulta completa (include_slides=true)
 *   só roda quando a assinatura muda, ou na revalidação periódica (fullRefreshMs).
 * - wake(): antecipa o próximo ciclo (usado pelo gatilho do Holyrics), sem criar ciclo concorrente.
 */
import { nowMs } from '../../shared/clock.ts';
import type { PresentationSnapshot, ScreenModifiers } from '../../core/presentation.ts';
import { TEXT_PRESENTATION_TYPES } from '../../core/presentation.ts';
import { HolyricsApiError, type ApiCaller, type ReadOnlyAction } from './api-client.ts';
import { findCurrentSlide, lightSignature, parseBoolean, parsePresentation, parseSlides } from './normalize.ts';

export interface PollerConfig {
  pollIntervalMs: number;
  requestTimeoutMs: number;
  maxBackoffMs: number;
  pollModifiers: boolean;
  /** Consulta F8/F9/F10 a cada N ciclos (1 = todo ciclo). Reduz a carga no Holyrics. */
  modifiersEveryNTicks: number;
  fullRefreshMs: number;
}

export type PollTrigger = 'timer' | 'wake';

export interface PollSuccess {
  ok: true;
  snapshot: PresentationSnapshot;
  /** A assinatura ou o texto mudou em relação ao ciclo anterior. */
  changed: boolean;
  pollSentAt: number;
  detectedAt: number;
  pollRttMs: number;
  fullFetchMs: number | null;
  trigger: PollTrigger;
  wakeAt: number | null;
}

export interface PollFailure {
  ok: false;
  error: Error;
  at: number;
  consecutiveFailures: number;
  nextDelayMs: number;
}

export type PollOutcome = PollSuccess | PollFailure;

export interface PollerHooks {
  onOutcome(outcome: PollOutcome): void;
  onNotice?(level: 'info' | 'warn', message: string): void;
}

export class HolyricsPoller {
  private readonly caller: ApiCaller;
  private readonly hooks: PollerHooks;
  private config: PollerConfig;

  private generation = 0;
  private running = false;
  private inFlight = false;
  private wakePending = false;
  private wakeAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private tickCount = 0;

  private lastSignature: string | null = null;
  private lastSnapshot: PresentationSnapshot | null = null;
  private lastFullAt = 0;
  /** Teclas F8/F9/F10 recusadas pelo Holyrics nesta sessão. Cada uma falha de forma independente. */
  private unavailable = new Set<string>();

  /** Total de requisições HTTP enviadas (diagnóstico de carga no Holyrics). */
  requestCount = 0;

  constructor(caller: ApiCaller, config: PollerConfig, hooks: PollerHooks) {
    this.caller = caller;
    this.config = config;
    this.hooks = hooks;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** false = desativado (configuração, falta de permissão ou versão sem suporte). */
  get modifiersAvailable(): boolean {
    return this.config.pollModifiers && this.unavailable.size < 3;
  }

  /** Teclas F8/F9/F10 recusadas pelo Holyrics nesta sessão. */
  get unavailableModifiers(): string[] {
    return [...this.unavailable];
  }

  updateConfig(config: PollerConfig): void {
    this.config = config;
    if (!config.pollModifiers) this.unavailable.clear();
  }

  start(): void {
    this.stop();
    this.running = true;
    this.failures = 0;
    this.lastSignature = null;
    this.lastSnapshot = null;
    this.lastFullAt = 0;
    this.tickCount = 0;
    this.unavailable.clear();
    const gen = ++this.generation;
    this.schedule(gen, 0);
  }

  stop(): void {
    this.running = false;
    this.generation++;
    this.wakePending = false;
    this.wakeAt = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.inFlight = false;
  }

  /** Antecipa a próxima consulta. Seguro para chamar a qualquer momento. */
  wake(): void {
    if (!this.running) return;
    this.wakeAt ??= nowMs();
    if (this.inFlight) {
      this.wakePending = true;
      return;
    }
    this.schedule(this.generation, 0);
  }

  backoffDelay(failures: number): number {
    const base = Math.max(50, this.config.pollIntervalMs);
    return Math.min(this.config.maxBackoffMs, base * 2 ** Math.max(1, failures));
  }

  private schedule(gen: number, delayMs: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.cycle(gen);
    }, delayMs);
  }

  private async cycle(gen: number): Promise<void> {
    if (gen !== this.generation || !this.running || this.inFlight) return;
    this.inFlight = true;
    const trigger: PollTrigger = this.wakeAt !== null ? 'wake' : 'timer';
    const wakeAt = this.wakeAt;
    this.wakeAt = null;
    this.wakePending = false;

    let delay = this.config.pollIntervalMs;
    try {
      const outcome = await this.pollOnce(trigger, wakeAt);
      if (gen !== this.generation) return; // resposta de geração antiga: descartar
      this.failures = 0;
      this.hooks.onOutcome(outcome);
    } catch (error) {
      if (gen !== this.generation) return;
      this.failures++;
      delay = this.backoffDelay(this.failures);
      this.hooks.onOutcome({
        ok: false,
        error: error instanceof Error ? error : new Error(String(error)),
        at: nowMs(),
        consecutiveFailures: this.failures,
        nextDelayMs: delay,
      });
    } finally {
      if (gen === this.generation) this.inFlight = false;
    }

    if (gen !== this.generation || !this.running) return;
    if (this.wakePending && this.failures === 0) delay = 0;
    this.schedule(gen, delay);
  }

  private async call(action: ReadOnlyAction, body: Record<string, unknown> = {}) {
    this.requestCount++;
    return this.caller(action, body, this.config.requestTimeoutMs);
  }

  private async modifier(action: 'GetF8' | 'GetF9' | 'GetF10'): Promise<boolean | null> {
    if (!this.config.pollModifiers || this.unavailable.has(action)) return null;
    try {
      const result = await this.call(action);
      return parseBoolean(result.data, action);
    } catch (error) {
      if (error instanceof HolyricsApiError && isUnsupportedModifier(error)) {
        // Sem permissão, ação inexistente ou versão sem suporte: só esta tecla é desativada.
        this.unavailable.add(action);
        this.hooks.onNotice?.(
          'warn',
          `${action} indisponível (${error.message}). Este estado deixa de ser consultado; ` +
            'tela preta/vazia depende do campo slide_type.',
        );
        return null;
      }
      throw error;
    }
  }

  private async pollOnce(trigger: PollTrigger, wakeAt: number | null): Promise<PollSuccess> {
    const pollSentAt = nowMs();
    const every = Math.max(1, Math.round(this.config.modifiersEveryNTicks));
    const pollModifiers = trigger === 'wake' || this.lastSnapshot === null || this.tickCount % every === 0;
    this.tickCount++;
    const previous = this.lastSnapshot?.modifiers ?? { wallpaper: null, blank: null, black: null };
    const [light, f8, f9, f10] = await Promise.all([
      this.call('GetCurrentPresentation'),
      pollModifiers ? this.modifier('GetF8') : previous.wallpaper,
      pollModifiers ? this.modifier('GetF9') : previous.blank,
      pollModifiers ? this.modifier('GetF10') : previous.black,
    ]);
    const detectedAt = nowMs();
    const modifiers: ScreenModifiers = { wallpaper: f8, blank: f9, black: f10 };
    let view = parsePresentation(light.data);
    let signature = lightSignature(view, modifiers);

    const signatureChanged = signature !== this.lastSignature;
    const refreshDue = detectedAt - this.lastFullAt >= this.config.fullRefreshMs;
    const wantsText = view !== null && TEXT_PRESENTATION_TYPES.has(view.type);

    let fullFetchMs: number | null = null;
    let rawText: string | null = null;
    let textAvailable = false;
    let slideDescription: string | null = null;

    if (wantsText && view && (signatureChanged || refreshDue || !this.lastSnapshot)) {
      const full = await this.call('GetCurrentPresentation', { include_slides: true });
      fullFetchMs = full.rttMs;
      this.lastFullAt = full.receivedAt;
      const fullView = parsePresentation(full.data);
      if (fullView) {
        // A resposta completa é mais recente que a leve: ela prevalece.
        view = fullView;
        signature = lightSignature(view, modifiers);
        const slide = findCurrentSlide(view, parseSlides(full.data));
        if (slide) {
          rawText = slide.text;
          textAvailable = true;
          slideDescription = slide.slideDescription;
        }
      } else {
        view = null;
        signature = lightSignature(null, modifiers);
      }
    } else if (wantsText && this.lastSnapshot?.presentation) {
      rawText = this.lastSnapshot.rawText;
      textAvailable = this.lastSnapshot.textAvailable;
      slideDescription = this.lastSnapshot.presentation.slideDescription;
    }

    if (view) view = { ...view, slideDescription };
    const snapshot: PresentationSnapshot = { presentation: view, modifiers, rawText, textAvailable };
    const textChanged = (this.lastSnapshot?.rawText ?? null) !== rawText;
    const changed = signature !== this.lastSignature || textChanged || this.lastSnapshot === null;
    this.lastSignature = signature;
    this.lastSnapshot = snapshot;

    return {
      ok: true,
      snapshot,
      changed,
      pollSentAt,
      detectedAt,
      pollRttMs: light.rttMs,
      fullFetchMs,
      trigger,
      wakeAt,
    };
  }
}

/** Erros que significam "esta ação não existe ou não é permitida" (e não falha de rede). */
function isUnsupportedModifier(error: HolyricsApiError): boolean {
  if (error.kind === 'api_error' || error.kind === 'invalid_shape') return true;
  return error.kind === 'http' && error.httpStatus !== null && error.httpStatus >= 400 && error.httpStatus < 500;
}
