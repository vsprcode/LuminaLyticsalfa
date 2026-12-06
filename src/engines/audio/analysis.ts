/**
 * Análise de frequência (Fase 5, seção 8.2): a partir do espectro da FFT (AnalyserNode do navegador,
 * valores 0–255 por faixa de frequência), calcula graves, médios, agudos, intensidade geral,
 * variação de frequência (fluxo espectral) e picos de energia. Cálculo puro (testável).
 */

export interface AudioFrame {
  /** Energia média de cada faixa, 0 a 1. */
  bass: number;
  mid: number;
  treble: number;
  /** Intensidade geral, 0 a 1. */
  level: number;
  /** Variação de frequência: quanto o espectro subiu desde o quadro anterior (fluxo espectral), ≥ 0. */
  flux: number;
  /** Fluxo só nos graves (base para as batidas). */
  bassFlux: number;
  /** Pico de energia: maior valor entre as faixas, 0 a 1. */
  peak: number;
  /** Energia e fluxo só na faixa do foco (bateria, baixo ou guitarra). */
  focus: number;
  focusFlux: number;
  /** Fluxo em 150–500 Hz, onde fica o corpo da voz: usado para não confundir sílaba com bumbo. */
  voiceFlux: number;
}

export interface BandEdges {
  /** Índices das faixas da FFT: graves [1, bassEnd), médios [bassEnd, trebleStart), agudos [trebleStart, end). */
  bassEnd: number;
  trebleStart: number;
  end: number;
  /** Faixa do foco [focusStart, focusEnd). */
  focusStart: number;
  focusEnd: number;
  /** Faixa da voz [voiceStart, voiceEnd), 150–500 Hz. */
  voiceStart: number;
  voiceEnd: number;
}

/** Converte as frequências de corte (Hz) em índices da FFT. Ignora o índice 0 (corrente contínua). */
export function bandEdges(
  sampleRate: number,
  fftSize: number,
  bassMaxHz: number,
  trebleMinHz: number,
  focus: { fromHz: number; toHz: number } = { fromHz: 40, toHz: bassMaxHz },
  topHz = 16000,
): BandEdges {
  const binHz = sampleRate / fftSize;
  const bins = fftSize / 2;
  const idx = (hz: number) => Math.min(bins, Math.max(1, Math.round(hz / binHz)));
  const bassEnd = Math.max(2, idx(bassMaxHz) + 1);
  const trebleStart = Math.max(bassEnd + 1, idx(trebleMinHz));
  const end = Math.max(trebleStart + 1, idx(topHz));
  const focusStart = idx(focus.fromHz);
  const focusEnd = Math.max(focusStart + 1, idx(focus.toHz) + 1);
  const voiceStart = idx(150);
  const voiceEnd = Math.max(voiceStart + 1, idx(500) + 1);
  return { bassEnd, trebleStart, end: Math.min(end, bins), focusStart, focusEnd: Math.min(focusEnd, bins), voiceStart, voiceEnd: Math.min(voiceEnd, bins) };
}

function mean(data: ArrayLike<number>, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += data[i]!;
  return to > from ? s / (to - from) / 255 : 0;
}

/** Analisa um quadro. `prev` = espectro do quadro anterior (para o fluxo); é atualizado no lugar. */
export function analyzeSpectrum(spectrum: ArrayLike<number>, edges: BandEdges, prev: Float32Array): AudioFrame {
  const bass = mean(spectrum, 1, edges.bassEnd);
  const mid = mean(spectrum, edges.bassEnd, edges.trebleStart);
  const treble = mean(spectrum, edges.trebleStart, edges.end);
  const level = mean(spectrum, 1, edges.end);
  const focus = mean(spectrum, edges.focusStart, edges.focusEnd);
  let flux = 0;
  let bassFlux = 0;
  let focusFlux = 0;
  let voiceFlux = 0;
  for (let i = 1; i < edges.end; i++) {
    const v = spectrum[i]! / 255;
    const d = v - prev[i]!;
    if (d > 0) {
      flux += d;
      if (i < edges.bassEnd) bassFlux += d;
      if (i >= edges.focusStart && i < edges.focusEnd) focusFlux += d;
      if (i >= edges.voiceStart && i < edges.voiceEnd) voiceFlux += d;
    }
    prev[i] = v;
  }
  flux /= Math.max(1, edges.end - 1);
  bassFlux /= Math.max(1, edges.bassEnd - 1);
  focusFlux /= Math.max(1, edges.focusEnd - edges.focusStart);
  voiceFlux /= Math.max(1, edges.voiceEnd - edges.voiceStart);
  return { bass, mid, treble, level, flux, bassFlux, peak: Math.max(bass, mid, treble), focus, focusFlux, voiceFlux };
}

/** Quantas faixas o desenho do bass recebe (ondas e equalizador). */
export const BASS_BANDS = 32;

/**
 * Espectro em `out.length` faixas espaçadas em escala logarítmica de 40 Hz a 12 kHz (como o ouvido
 * percebe), 0 a 1. Faixas mais estreitas que uma faixa da FFT usam a faixa mais próxima.
 */
export function logBands(spectrum: ArrayLike<number>, sampleRate: number, fftSize: number, out: Float32Array, fromHz = 40, toHz = 12000): Float32Array {
  const binHz = sampleRate / fftSize;
  const bins = fftSize / 2;
  const n = out.length;
  const ratio = Math.log(toHz / fromHz);
  for (let b = 0; b < n; b++) {
    const lo = fromHz * Math.exp((ratio * b) / n);
    const hi = fromHz * Math.exp((ratio * (b + 1)) / n);
    let i0 = Math.max(1, Math.floor(lo / binHz));
    let i1 = Math.min(bins - 1, Math.ceil(hi / binHz));
    if (i1 <= i0) i1 = i0 + 1;
    let sum = 0;
    for (let i = i0; i < i1; i++) sum += spectrum[i] ?? 0;
    out[b] = sum / (i1 - i0) / 255;
  }
  return out;
}
