/**
 * Áudio reativo na janela de projeção (Fase 5).
 * Captura (capture.ts) → análise (analysis.ts) → batidas (beats.ts) → reações (reactions.ts)
 * → motor gráfico, letra e destaque. Informa o estado ao servidor (painel) e, ~10 vezes por
 * segundo, os níveis para o medidor. Desligado = nenhuma captura, nada aberto.
 */
import { AudioCapture, captureSupported, describeCaptureError, listAudioInputs } from '../engines/audio/capture.ts';
import { BeatDetector } from '../engines/audio/beats.ts';
import { computeReactions, NO_MODULATION, type AudioModulation } from '../engines/audio/reactions.ts';
import { FOCUS_BANDS, type AudioSettings } from '../engines/audio/settings.ts';
import { BASS_BANDS } from '../engines/audio/analysis.ts';
import type { AudioLevels, AudioReport } from '../shared/protocol.ts';

export interface AudioReactorHooks {
  /** `bands` = espectro em 32 faixas, suavizado (desenho do bass). */
  onModulation: (mod: AudioModulation, settings: AudioSettings, bands: Float32Array) => void;
  sendReport: (report: AudioReport) => void;
  sendLevels: (levels: AudioLevels) => void;
  /** Mostra/esconde o botão "Ativar áudio" na janela de projeção. */
  showClickButton: (label: string | null) => void;
}

function isPermissionError(e: unknown): boolean {
  const name = (e as { name?: string })?.name;
  return name === 'NotAllowedError' || name === 'SecurityError';
}

/** Intervalo entre tentativas de reconectar uma entrada de áudio que caiu. */
export const RETRY_MS = 5000;

export class AudioReactor {
  private settings: AudioSettings | null = null;
  private readonly capture = new AudioCapture();
  private detector = new BeatDetector();
  private raf = 0;
  private lastFrameAt = 0;
  private lastLevelsAt = 0;
  private lastBeatAt = -1e9;
  private sourceKey = '';
  private starting = false;
  private error: string | null = null;
  private devices: { id: string; label: string }[] = [];
  private lastStateKey = '';
  /** A captura de uma entrada caiu ou não abriu: tenta de novo sozinha (cabo/placa de volta). */
  private lost = false;
  private recovered = false;
  private lastRetryAt = 0;
  private lastFocus = '';
  /** Espectro suavizado para o desenho do bass (sobe rápido, desce em ~0,2 s). */
  private readonly bands = new Float32Array(BASS_BANDS);
  private readonly hooks: AudioReactorHooks;

  constructor(hooks: AudioReactorHooks) {
    this.hooks = hooks;
    this.capture.onEnded = () => {
      const device = this.settings?.source.kind === 'device';
      this.error = device ? 'a entrada de áudio sumiu (cabo solto ou placa desligada?)' : 'a fonte de áudio foi encerrada';
      this.sourceKey = '';
      this.capture.stop();
      // Som do PC: o app clica sozinho no botão de captura (Fase 8); entrada: tenta de novo aqui.
      if (device) this.markLost();
      this.report();
      this.refreshButton();
    };
    // Cabo ou placa entrou/saiu: atualiza a lista e, se a captura caiu, tenta na hora.
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      void this.refreshDevices();
      if (this.lost) void this.retry();
    });
  }

  /** Nova configuração do servidor. */
  apply(settings: AudioSettings): void {
    this.settings = settings;
    if (!settings.enabled) {
      this.stopAll();
      this.report();
      return;
    }
    if (!captureSupported()) {
      this.error = 'captura indisponível aqui (só na janela de projeção aberta no próprio PC, endereço 127.0.0.1)';
      this.report();
      return;
    }
    // A lista de entradas vai para o painel mesmo sem captura ativa (ex.: fonte "som do PC"
    // esperando o clique), para o operador poder trocar para um dispositivo.
    if (this.devices.length === 0) void this.refreshDevices();
    const key = `${settings.source.kind}:${settings.source.deviceId}`;
    if (key !== this.sourceKey) {
      this.sourceKey = key;
      // Fonte nova escolhida pelo operador: começa do zero (sem "reconectado" velho).
      this.lost = false;
      this.recovered = false;
      // Som do sistema exige um clique na janela de projeção (regra do navegador).
      if (settings.source.kind === 'system') {
        this.capture.stop();
        this.error = null;
        this.refreshButton();
        this.report();
      } else {
        void this.start();
      }
    }
    this.loop();
  }

  /** Clique no botão "Ativar áudio" da janela de projeção. */
  async userClick(): Promise<void> {
    if (!this.settings?.enabled) return;
    if (this.capture.needsClick) {
      await this.capture.resume().catch(() => {});
      this.refreshButton();
      this.report();
      return;
    }
    if (!this.capture.running) await this.start();
  }

  private async start(): Promise<void> {
    if (!this.settings || this.starting) return;
    this.starting = true;
    this.error = null;
    try {
      await this.capture.start(this.settings.source);
      this.detector = new BeatDetector();
      if (this.lost) this.recovered = true;
      this.lost = false;
      // Achou a entrada pelo nome (código novo): o servidor guarda o código novo e manda a
      // configuração de volta; com a chave já no código novo, a captura não reinicia.
      if (this.capture.foundByName && this.capture.deviceId) this.sourceKey = `device:${this.capture.deviceId}`;
      await this.refreshDevices();
    } catch (e) {
      this.error = describeCaptureError(e);
      if (this.settings.source.kind === 'system') this.sourceKey = 'system:pendente';
      // Permissão negada não se resolve tentando de novo (e "confira o cabo" enganaria).
      else if (!isPermissionError(e)) this.markLost();
      else this.lost = false;
    } finally {
      this.starting = false;
      this.refreshButton();
      this.report();
    }
  }

  private markLost(): void {
    this.lost = true;
    this.recovered = false;
    this.lastRetryAt = performance.now();
  }

  /** Nova tentativa automática (entrada que caiu ou não abriu). */
  private async retry(): Promise<void> {
    const s = this.settings;
    if (!this.lost || this.starting || !s?.enabled || s.source.kind !== 'device' || this.capture.running) return;
    this.lastRetryAt = performance.now();
    this.sourceKey = `${s.source.kind}:${s.source.deviceId}`;
    await this.start();
  }

  private async refreshDevices(): Promise<void> {
    try {
      this.devices = await listAudioInputs();
    } catch {
      this.devices = [];
    }
    this.report();
  }

  private refreshButton(): void {
    const s = this.settings;
    if (!s?.enabled) return this.hooks.showClickButton(null);
    if (this.capture.needsClick) return this.hooks.showClickButton('Ativar áudio');
    if (s.source.kind === 'system' && !this.capture.running) return this.hooks.showClickButton('Capturar som do PC');
    this.hooks.showClickButton(null);
  }

  private report(): void {
    this.hooks.sendReport({
      supported: captureSupported(),
      running: this.capture.running,
      needsClick: this.capture.needsClick || (this.settings?.enabled === true && this.settings.source.kind === 'system' && !this.capture.running),
      error: this.settings?.enabled ? this.error : null,
      devices: this.devices,
      retrying: this.settings?.enabled === true && this.lost,
      recovered: this.recovered && this.capture.running,
      deviceId: this.capture.running ? this.capture.deviceId : null,
      foundByName: this.capture.running && this.capture.foundByName,
    });
  }

  private stopAll(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.capture.stop();
    this.sourceKey = '';
    this.error = null;
    this.lost = false;
    this.recovered = false;
    this.hooks.showClickButton(null);
    this.bands.fill(0);
    this.hooks.onModulation(NO_MODULATION, this.settings!, this.bands);
  }

  private loop(): void {
    if (this.raf) return;
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      const s = this.settings;
      if (!s?.enabled) return;
      // Entrada caída: nova tentativa a cada 5 s (caso o Windows não avise que o cabo voltou).
      if (this.lost && now - this.lastRetryAt >= RETRY_MS) void this.retry();
      // O contexto de áudio pode passar a rodar (ou pausar) sozinho: avisa o painel quando muda.
      const stateKey = `${this.capture.running}:${this.capture.needsClick}`;
      if (stateKey !== this.lastStateKey) {
        this.lastStateKey = stateKey;
        this.refreshButton();
        this.report();
      }
      const dt = this.lastFrameAt ? now - this.lastFrameAt : 16;
      this.lastFrameAt = now;
      const frame = this.capture.read(s.bassMaxHz, s.trebleMinHz, FOCUS_BANDS[s.focus]);
      if (!frame) {
        this.bands.fill(0);
        this.hooks.onModulation(NO_MODULATION, s, this.bands);
        return;
      }
      if (s.focus !== this.lastFocus) {
        // Trocou o foco: recomeça a detecção (o histórico era de outra faixa).
        this.lastFocus = s.focus;
        this.detector = new BeatDetector();
      }
      const state = this.detector.update(frame, dt, { sensitivity: s.sensitivity, smoothing: s.smoothing, percussive: s.focus === 'bateria' });
      if (state.beat) this.lastBeatAt = now;
      const fall = Math.exp(-dt / (120 + 250 * s.smoothing));
      const src = this.capture.bands;
      for (let i = 0; i < this.bands.length; i++) {
        const target = state.active ? src[i]! : 0;
        this.bands[i] = target > this.bands[i]! ? this.bands[i]! + (target - this.bands[i]!) * 0.6 : this.bands[i]! * fall + target * (1 - fall);
      }
      this.hooks.onModulation(computeReactions(state, s), s, this.bands);
      if (now - this.lastLevelsAt >= 100) {
        this.lastLevelsAt = now;
        this.hooks.sendLevels({
          active: state.active,
          bass: state.bass,
          mid: state.mid,
          treble: state.treble,
          level: state.level,
          drive: state.drive,
          beat: now - this.lastBeatAt < 150,
          bpm: state.bpm,
          dynamics: state.dynamics,
          highEnergy: state.highEnergy,
        });
      }
    };
    this.raf = requestAnimationFrame(tick);
  }
}
