/**
 * Paleta do fundo (Fase 4). Cores em "#rrggbb".
 *
 * Legibilidade (seção 7.5): a letra é branca, então nenhuma cor do fundo pode ficar clara demais.
 * Cada cor é escurecida, se preciso, até a luminância relativa máxima `maxLuminance`
 * (padrão 0,30: contraste de pelo menos ~3:1 com o branco mesmo no ponto mais claro,
 * antes da escurecida extra atrás da letra).
 *
 * Preparada para receber cores de fora (ex.: as cores predominantes do fundo do Holyrics).
 */

export interface Palette {
  background: string;
  primary: string;
  secondary: string;
}

/** Cores do exemplo do prompt (azul-marinho, azul e violeta). */
export const DEFAULT_PALETTE: Palette = { background: '#080b19', primary: '#5865d8', secondary: '#873bc4' };

export type Rgb = [number, number, number];

const HEX = /^#?([0-9a-f]{6})$/i;

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v.trim());
}

export function hexToRgb(hex: string): Rgb {
  const m = HEX.exec(hex.trim());
  if (!m) throw new Error(`Cor inválida: ${hex}`);
  const n = Number.parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const c = (x: number) =>
    Math.round(Math.min(1, Math.max(0, x)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Luminância relativa (WCAG), 0 a 1. */
export function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Escurece (mantendo o tom) até a luminância caber no limite. */
export function capLuminance(rgb: Rgb, maxLuminance: number): Rgb {
  if (luminance(rgb) <= maxLuminance) return rgb;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (luminance([rgb[0] * mid, rgb[1] * mid, rgb[2] * mid]) <= maxLuminance) lo = mid;
    else hi = mid;
  }
  return [rgb[0] * lo, rgb[1] * lo, rgb[2] * lo];
}

/** Paleta pronta para o desenho: cores válidas e escurecidas para a legibilidade. */
export function safePalette(p: Partial<Palette> | null | undefined, maxLuminance = 0.3): { background: Rgb; primary: Rgb; secondary: Rgb } {
  const pick = (v: unknown, fallback: string) => hexToRgb(isHexColor(v) ? v : fallback);
  return {
    // O fundo de base fica bem mais escuro que as cores de luz.
    background: capLuminance(pick(p?.background, DEFAULT_PALETTE.background), Math.min(maxLuminance, 0.05)),
    primary: capLuminance(pick(p?.primary, DEFAULT_PALETTE.primary), maxLuminance),
    secondary: capLuminance(pick(p?.secondary, DEFAULT_PALETTE.secondary), maxLuminance),
  };
}
