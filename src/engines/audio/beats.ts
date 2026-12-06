/**
 * Detecção de batidas (Fase 5, seção 8.3): batidas, pulsação, variações de intensidade,
 * momentos de maior energia e mudanças de dinâmica — com suavização, para o visual não ficar
 * nervoso. Cálculo puro (testável com sinais sintéticos).
 *
 * Tudo segue a faixa do FOCO (bateria = bumbo, baixo, guitarra = médios).
 * Bateria: só conta como batida se o salto for de bumbo — mais forte abaixo de 120 Hz do que no
 * corpo da voz (150–500 Hz). Uma sílaba de voz grave também mexe nos graves, mas mexe mais na voz
 * (teste do operador em 01/12: o fundo reagia à voz).
 * Batida: o fluxo da faixa do foco passa de um limiar adaptativo (média + k × desvio do último ~1 s),
 * acima de um salto mínimo, com intervalo mínimo de 250 ms (até 240 BPM). `sensitivity` baixa os dois.
 * Pulsação: envelope que salta a 1 em cada batida e decai; BPM estimado pela mediana dos intervalos.
 * Energia: seguidores de envelope (subida rápida, descida conforme `smoothing`).
 * Dinâmica: energia de curto prazo (~0,5 s) contra a de longo prazo (~6 s).
 * Silêncio (abaixo do piso de ruído): nada reage.
 */
import type { AudioFrame } from './analysis.ts';

export type Dynamics = 'crescendo' | 'caindo' | 'estavel';

export interface AudioState {
  /** Há som acima do piso de ruído. */
  active: boolean;
  /** Batida neste quadro. */
  beat: boolean;
  /** Envelope da pulsação: 1 na batida, decai até 0. */
  pulse: number;
  /** Energias suavizadas, 0 a 1. */
  bass: number;
  mid: number;
  treble: number;
  level: number;
  /** Momento de maior energia (energia de curto prazo bem acima da média recente). */
  highEnergy: boolean;
  dynamics: Dynamics;
  /** Andamento estimado (null até haver batidas suficientes). */
  bpm: number | null;
  /**
   * Energia do foco, normalizada pela faixa recente (~4 s): 0 = o mínimo recente, 1 = o máximo.
   * Assim o visual segue as subidas e descidas daquele instrumento, e não o volume geral.
   */
  drive: number;
}

export interface BeatOptions {
  sensitivity: number;
  smoothing: number;
  /** Bateria = pulsação seca e curta; baixo/guitarra = mais longa. */
  percussive?: boolean;
}

const NOISE_FLOOR = 0.04;
/** Salto mínimo dos graves para contar como batida (o ruído do som contínuo fica abaixo). */
const MIN_FLUX = 0.06;
const REFRACTORY_MS = 250;

export class BeatDetector {
  private history: number[] = [];
  private lastBeatAt = -Infinity;
  private intervals: number[] = [];
  private clock = 0;
  private pulseLevel = 0;
  private env = { bass: 0, mid: 0, treble: 0, level: 0 };
  private shortE = 0;
  private longE = 0;
  private dyn: Dynamics = 'estavel';
  private focusEnv = 0;
  private lo = 1;
  private hi = 0;

  update(frame: AudioFrame, dtMs: number, opts: BeatOptions): AudioState {
    const dt = Math.max(1, Math.min(dtMs, 100));
    this.clock += dt;
    const smoothing = Math.min(1, Math.max(0, opts.smoothing));
    const active = frame.level > NOISE_FLOOR;

    // Batidas: limiar adaptativo sobre o fluxo dos graves.
    const h = this.history;
    h.push(frame.focusFlux);
    if (h.length > 60) h.shift();
    const m = h.reduce((a, b) => a + b, 0) / h.length;
    const sd = Math.sqrt(h.reduce((a, b) => a + (b - m) * (b - m), 0) / h.length);
    const k = 1.8 / Math.min(2, Math.max(0.5, opts.sensitivity));
    let beat = false;
    const kickLike = opts.percussive === false || frame.focusFlux > 1.3 * frame.voiceFlux;
    if (
      active &&
      kickLike &&
      h.length >= 10 &&
      frame.focusFlux > Math.max(MIN_FLUX / Math.min(2, Math.max(0.5, opts.sensitivity)), m + k * sd) &&
      this.clock - this.lastBeatAt >= REFRACTORY_MS
    ) {
      beat = true;
      const interval = this.clock - this.lastBeatAt;
      if (interval < 2000) {
        this.intervals.push(interval);
        if (this.intervals.length > 16) this.intervals.shift();
      } else {
        this.intervals = [];
      }
      this.lastBeatAt = this.clock;
    }

    // Pulsação: salta na batida e decai (mais devagar com mais suavização).
    const pulseDecay = opts.percussive === false ? 160 + 420 * smoothing : 80 + 240 * smoothing;
    this.pulseLevel = beat ? 1 : this.pulseLevel * Math.exp(-dt / pulseDecay);

    // Energias: subida rápida, descida conforme a suavização.
    const attack = 25 + 60 * smoothing;
    const release = 120 + 900 * smoothing;
    const follow = (cur: number, target: number) => {
      const tau = target > cur ? attack : release;
      return cur + (target - cur) * (1 - Math.exp(-dt / tau));
    };
    const gate = active ? 1 : 0;
    this.env.bass = follow(this.env.bass, frame.bass * gate);
    this.env.mid = follow(this.env.mid, frame.mid * gate);
    this.env.treble = follow(this.env.treble, frame.treble * gate);
    this.env.level = follow(this.env.level, frame.level * gate);

    // Energia do foco normalizada pela faixa recente (mínimo e máximo que se esquecem em ~4 s).
    this.focusEnv = follow(this.focusEnv, frame.focus * gate);
    const forget = 1 - Math.exp(-dt / 4000);
    this.lo = Math.min(this.focusEnv, this.lo + (this.focusEnv - this.lo) * forget);
    this.hi = Math.max(this.focusEnv, this.hi + (this.focusEnv - this.hi) * forget);
    const range = this.hi - this.lo;
    const drive = active && range > 0.03 ? Math.min(1, Math.max(0, (this.focusEnv - this.lo) / range)) : 0;

    // Dinâmica e momentos de maior energia.
    this.shortE += (frame.level * gate - this.shortE) * (1 - Math.exp(-dt / 500));
    this.longE += (frame.level * gate - this.longE) * (1 - Math.exp(-dt / 6000));
    const ratio = this.shortE / Math.max(this.longE, 0.02);
    // Histerese: só muda de estado com folga, para não oscilar.
    if (this.dyn !== 'crescendo' && ratio > 1.25) this.dyn = 'crescendo';
    else if (this.dyn !== 'caindo' && ratio < 0.75) this.dyn = 'caindo';
    else if (this.dyn !== 'estavel' && ratio > 0.9 && ratio < 1.1) this.dyn = 'estavel';
    const highEnergy = active && ratio > 1.35 && this.shortE > 0.15;

    return {
      active,
      beat,
      pulse: this.pulseLevel,
      bass: this.env.bass,
      mid: this.env.mid,
      treble: this.env.treble,
      level: this.env.level,
      highEnergy,
      dynamics: this.dyn,
      bpm: this.estimateBpm(),
      drive,
    };
  }

  private estimateBpm(): number | null {
    if (this.intervals.length < 4) return null;
    const sorted = [...this.intervals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    let bpm = 60000 / median;
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return Math.round(bpm);
  }
}
