/**
 * Ponte automática do telão (decisão do operador, 01/12/2026; ver docs/decisions/ponte-holyrics.md).
 *
 * O motor é só para o louvor. Ele controla a opção "Ocultar tela" da tela Público do Holyrics:
 * - música no ar → oculta o Holyrics → o telão mostra o motor;
 * - qualquer outra coisa (versículo, imagem, vídeo, aviso) ou nada no ar → mostra o Holyrics,
 *   que fica por cima de tudo (comportamento confirmado em teste).
 *
 * Única escrita que o motor faz no Holyrics: `SetDisplaySettings` com {"id":"public","hide":...}
 * (teste de 01/12: só o campo `hide` muda). Separado em decisão (função pura) e envio (classe).
 *
 * Proteções para o telão nunca ficar vazio:
 * - só oculta com uma janela de projeção do motor conectada;
 * - devolve o telão ao desligar a ponte, ao desconectar do Holyrics e ao encerrar o servidor
 *   (Ctrl+C ou fechar a janela do terminal no X — o Windows avisa o Node com SIGHUP);
 * - entre músicas (nada no ar), espera `unhideDelayMs` antes de devolver, para não piscar a logo;
 *   para conteúdo que não é música, devolve na hora;
 * - só envia quando precisa mudar; depois de uma falha, espera `retryMs` antes de tentar de novo.
 * Limite: se o processo morrer sem aviso (Gerenciador de Tarefas, queda de energia, travamento),
 * não há como devolver — plano B: desmarcar "Ocultar tela" no Holyrics.
 */

export type BridgeReason =
  | 'disabled'
  | 'no-permission'
  | 'disconnected'
  | 'no-renderer'
  | 'song'
  | 'other-content'
  | 'no-presentation';

export interface BridgeInput {
  enabled: boolean;
  /** Comunicação com o Holyrics funcionando. */
  connected: boolean;
  /** Janelas de projeção do motor conectadas (sem contar a pré-visualização do painel). */
  renderers: number;
  /** `type` da apresentação no ar (null = nada no ar). */
  presentationType: string | null;
  /** O token tem `SetDisplaySettings`? null = desconhecido (tenta). */
  canWrite: boolean | null;
}

export interface BridgeDecision {
  /** Ocultar o Holyrics (telão com o motor)? */
  hide: boolean;
  reason: BridgeReason;
  /** Aplicar já (true) ou esperar `unhideDelayMs` (false: só entre músicas). */
  immediate: boolean;
  /**
   * Só desfazer o que a própria ponte fez (desligada, sem permissão, desconectada):
   * se o motor não ocultou o Holyrics nesta sessão, não envia nada.
   */
  onlyUndo: boolean;
}

/** O conteúdo que o motor projeta: só músicas (o resto do culto fica com o Holyrics). */
export const MOTOR_PRESENTATION_TYPES: ReadonlySet<string> = new Set(['song']);

export function decideBridge(i: BridgeInput): BridgeDecision {
  if (!i.enabled) return { hide: false, reason: 'disabled', immediate: true, onlyUndo: true };
  if (i.canWrite === false) return { hide: false, reason: 'no-permission', immediate: true, onlyUndo: true };
  if (!i.connected) return { hide: false, reason: 'disconnected', immediate: true, onlyUndo: true };
  if (i.renderers < 1) return { hide: false, reason: 'no-renderer', immediate: true, onlyUndo: false };
  if (i.presentationType && MOTOR_PRESENTATION_TYPES.has(i.presentationType)) {
    return { hide: true, reason: 'song', immediate: true, onlyUndo: false };
  }
  if (i.presentationType) return { hide: false, reason: 'other-content', immediate: true, onlyUndo: false };
  return { hide: false, reason: 'no-presentation', immediate: false, onlyUndo: false };
}

export interface BridgeStatus {
  /** Holyrics oculto pelo motor? null = ainda não definido nesta sessão. */
  holyricsHidden: boolean | null;
  reason: BridgeReason | null;
  error: string | null;
}

export interface BridgeOptions {
  unhideDelayMs: number;
  retryMs: number;
}

export class ScreenBridge {
  private applied: boolean | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  private inflightTarget: boolean | null = null;
  /** Muda a cada release(): respostas de envios antigos são ignoradas. */
  private generation = 0;
  private failedUntil = 0;
  private lastError: string | null = null;
  private last: BridgeDecision | null = null;
  private readonly setHidden: (hide: boolean) => Promise<void>;
  private readonly log: (level: 'info' | 'warn', message: string) => void;
  private readonly options: BridgeOptions;
  private readonly onChange: () => void;

  constructor(
    setHidden: (hide: boolean) => Promise<void>,
    log: (level: 'info' | 'warn', message: string) => void,
    options: BridgeOptions,
    onChange: () => void = () => {},
  ) {
    this.setHidden = setHidden;
    this.log = log;
    this.options = options;
    this.onChange = onChange;
  }

  get status(): BridgeStatus {
    return { holyricsHidden: this.applied, reason: this.last?.reason ?? null, error: this.lastError };
  }

  update(decision: BridgeDecision): void {
    const changed = this.last?.reason !== decision.reason;
    this.last = decision;
    if (changed) this.onChange();
    if (decision.hide || decision.immediate) {
      this.cancelPending();
      if (decision.onlyUndo && this.applied !== true) return;
      this.ensure(decision.hide);
      return;
    }
    // Nada no ar: espera um pouco antes de devolver (evita piscar a logo entre músicas).
    if (!this.pending && this.applied !== false) {
      this.pending = setTimeout(() => {
        this.pending = null;
        if (this.last && !this.last.hide) this.ensure(false);
      }, this.options.unhideDelayMs);
    }
  }

  /**
   * Devolve o telão ao Holyrics e zera o estado (encerramento, troca real↔simulador, desconectar).
   * Só envia se a ponte tinha ocultado o Holyrics. `setter` permite mirar o Holyrics antigo
   * quando o endereço está prestes a mudar.
   */
  async release(timeoutMs = 1500, setter: (hide: boolean) => Promise<void> = this.setHidden): Promise<void> {
    this.cancelPending();
    const wasHidden = this.applied === true || (this.inflight !== null && this.inflightTarget === true);
    const flight = this.inflight;
    this.generation++;
    this.applied = null;
    this.inflight = null;
    this.inflightTarget = null;
    this.failedUntil = 0;
    this.last = null;
    if (flight) await Promise.race([flight, delay(timeoutMs)]);
    if (!wasHidden) return;
    try {
      await Promise.race([setter(false), delay(timeoutMs).then(() => Promise.reject(new Error('tempo esgotado')))]);
      this.log('info', 'Telão devolvido ao Holyrics.');
    } catch (error) {
      this.log('warn', `Não foi possível devolver o telão ao Holyrics: ${(error as Error).message}. Desmarque "Ocultar tela" no Holyrics.`);
    }
    this.onChange();
  }

  dispose(): void {
    this.cancelPending();
  }

  private cancelPending(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
  }

  private ensure(target: boolean): void {
    if (this.applied === target || this.inflight) return;
    if (Date.now() < this.failedUntil) return;
    const gen = this.generation;
    const reason = this.last?.reason;
    this.inflightTarget = target;
    const flight: Promise<void> = this.setHidden(target)
      .then(() => {
        if (gen !== this.generation) return;
        this.applied = target;
        this.lastError = null;
        this.log('info', target ? 'Telão: motor (música no ar) — Holyrics oculto.' : `Telão: Holyrics (${describeReason(reason)}).`);
      })
      .catch((error: Error) => {
        if (gen !== this.generation) return;
        const message = error.message || 'erro desconhecido';
        if (message !== this.lastError) {
          this.log('warn', `Falha ao trocar o telão: ${message}. Nova tentativa em ${Math.round(this.options.retryMs / 1000)} s.`);
        }
        this.lastError = message;
        this.failedUntil = Date.now() + this.options.retryMs;
      })
      .finally(() => {
        if (this.inflight !== flight) return;
        this.inflight = null;
        this.inflightTarget = null;
        this.onChange();
        // Reavalia com a decisão mais recente (pode ter mudado durante o envio).
        const d = this.last;
        if (!d || this.applied === d.hide) return;
        if (d.hide || (d.immediate && !(d.onlyUndo && this.applied !== true))) this.ensure(d.hide);
      });
    this.inflight = flight;
  }
}

export function describeReason(reason: BridgeReason | null | undefined): string {
  switch (reason) {
    case 'disabled':
      return 'ponte desligada';
    case 'no-permission':
      return 'token sem a permissão SetDisplaySettings';
    case 'disconnected':
      return 'motor sem comunicação com o Holyrics';
    case 'no-renderer':
      return 'nenhuma janela de projeção do motor aberta';
    case 'song':
      return 'música no ar';
    case 'other-content':
      return 'conteúdo que não é música';
    case 'no-presentation':
      return 'nada no ar';
    default:
      return 'estado inicial';
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
