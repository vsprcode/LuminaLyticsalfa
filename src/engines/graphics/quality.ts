/**
 * Qualidade adaptativa do fundo (seção 7.6).
 *
 * Níveis: o fundo é desenhado numa fração da resolução do telão e ampliado (fundos são
 * suaves por natureza; em 4K isso economiza muito sem diferença visível).
 * - Desce um nível se o FPS ficar abaixo de `downFps` por `downAfter` segundos seguidos.
 * - Sobe um nível só depois de `upAfter` segundos seguidos acima de `upFps` (histerese:
 *   evita ficar subindo e descendo).
 * - Abaixo do nível mais baixo, pede a reserva (gradiente estático, sem WebGL).
 */

export const QUALITY_LEVELS = ['high', 'medium', 'low'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];
export type QualityMode = 'auto' | QualityLevel;

/** Fração da resolução do telão usada no desenho do fundo. */
export const RENDER_SCALE: Record<QualityLevel, number> = { high: 0.75, medium: 0.5, low: 0.33 };
/** Teto de pixels desenhados (evita 4K com escala alta). */
export const MAX_RENDER_PIXELS = 1920 * 1080;

export interface QualityOptions {
  downFps: number;
  upFps: number;
  downAfter: number;
  upAfter: number;
}

export const DEFAULT_QUALITY_OPTIONS: QualityOptions = { downFps: 50, upFps: 57, downAfter: 3, upAfter: 10 };

export type QualityDecision = { level: QualityLevel; fallback: boolean; changed: boolean };

export class AdaptiveQuality {
  private index: number;
  private slow = 0;
  private fast = 0;
  private fallback = false;
  private readonly mode: QualityMode;
  private readonly options: QualityOptions;

  constructor(mode: QualityMode = 'auto', options: QualityOptions = DEFAULT_QUALITY_OPTIONS) {
    this.mode = mode;
    this.options = options;
    this.index = mode === 'auto' ? 0 : QUALITY_LEVELS.indexOf(mode);
  }

  get level(): QualityLevel {
    return QUALITY_LEVELS[this.index]!;
  }

  get inFallback(): boolean {
    return this.fallback;
  }

  /** Recebe o FPS medido no último segundo. */
  report(fps: number): QualityDecision {
    if (this.mode !== 'auto' || this.fallback || !Number.isFinite(fps)) {
      return { level: this.level, fallback: this.fallback, changed: false };
    }
    if (fps < this.options.downFps) {
      this.slow++;
      this.fast = 0;
    } else if (fps >= this.options.upFps) {
      this.fast++;
      this.slow = 0;
    } else {
      this.slow = 0;
      this.fast = 0;
    }
    if (this.slow >= this.options.downAfter) {
      this.slow = 0;
      if (this.index < QUALITY_LEVELS.length - 1) {
        this.index++;
        return { level: this.level, fallback: false, changed: true };
      }
      this.fallback = true;
      return { level: this.level, fallback: true, changed: true };
    }
    if (this.fast >= this.options.upAfter && this.index > 0) {
      this.fast = 0;
      this.index--;
      return { level: this.level, fallback: false, changed: true };
    }
    return { level: this.level, fallback: false, changed: false };
  }
}

/** Tamanho do desenho para um telão de w×h pixels físicos. */
export function renderSize(width: number, height: number, level: QualityLevel): { width: number; height: number } {
  let scale = RENDER_SCALE[level];
  const pixels = width * height * scale * scale;
  if (pixels > MAX_RENDER_PIXELS) scale *= Math.sqrt(MAX_RENDER_PIXELS / pixels);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Intervalo entre quadros acima disto = o navegador PAROU de desenhar (janela coberta,
 *  minimizada, PC ocupado por um instante), não "placa lenta". */
export const STALL_MS = 400;
/** Ao (re)começar a desenhar, os primeiros instantes não contam (compilação, carga da página). */
export const WARMUP_MS = 1500;

/**
 * Mede o FPS de 1 em 1 segundo, só com desenho contínuo. Pausas (STALL_MS) e o aquecimento
 * (WARMUP_MS) recomeçam a janela de medição em vez de virar "FPS baixo" — foi assim que o telão
 * caiu no modo reserva coberto pelo Holyrics (teste do operador, 01/12: "1 FPS").
 */
export class FpsMeter {
  private frames = 0;
  private windowStart = 0;
  private last = 0;
  private startedAt = 0;

  reset(now: number): void {
    this.frames = 0;
    this.windowStart = now;
    this.last = now;
    this.startedAt = now;
  }

  /** Um quadro desenhado. Devolve o FPS quando fecha 1 segundo de desenho contínuo. */
  frame(now: number): number | null {
    const gap = now - this.last;
    this.last = now;
    if (gap > STALL_MS || now - this.startedAt < WARMUP_MS) {
      this.frames = 0;
      this.windowStart = now;
      return null;
    }
    this.frames++;
    const elapsed = now - this.windowStart;
    if (elapsed < 1000) return null;
    const fps = (this.frames * 1000) / elapsed;
    this.frames = 0;
    this.windowStart = now;
    return fps;
  }
}

/** Espera antes de tentar o WebGL de novo depois de cair na reserva por FPS: 30 s, 60 s… até 5 min. */
export function fallbackRetryDelay(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt), 300_000);
}
