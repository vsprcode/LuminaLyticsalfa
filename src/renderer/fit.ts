/**
 * Ajuste automático do tamanho da fonte.
 *
 * Estratégia (preserva palavras e quebras de linha):
 * 1. Tenta manter cada linha da letra em uma única linha visual (sem quebra automática),
 *    com o maior tamanho que caiba na área segura, desde que não fique menor que `minNoWrapPx`.
 * 2. Se não couber, permite quebra automática APENAS entre palavras (nunca dentro de uma palavra)
 *    e busca o maior tamanho entre `minPx` e `maxPx`.
 * A busca é binária em pixels inteiros (≈ 7–9 medições de layout por modo).
 */
export interface FitOptions {
  width: number;
  height: number;
  maxPx: number;
  minNoWrapPx: number;
  minPx: number;
}

export interface FitResult {
  fontSizePx: number;
  wrapped: boolean;
  fits: boolean;
}

function measureFits(block: HTMLElement, size: number, width: number, height: number): boolean {
  block.style.fontSize = `${size}px`;
  // offsetWidth/Height forçam layout síncrono; scrollWidth detecta palavra maior que a largura.
  return block.offsetWidth <= width && block.offsetHeight <= height && block.scrollWidth <= Math.ceil(width);
}

function search(block: HTMLElement, lo: number, hi: number, width: number, height: number): number | null {
  lo = Math.floor(lo);
  hi = Math.floor(hi);
  if (hi < lo) return null;
  if (!measureFits(block, lo, width, height)) return null;
  let best = lo;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (measureFits(block, mid, width, height)) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function fitText(block: HTMLElement, options: FitOptions): FitResult {
  const { width, height, maxPx, minNoWrapPx, minPx } = options;

  block.classList.add('block--nowrap');
  block.classList.remove('block--wrap');
  const noWrap = search(block, minNoWrapPx, maxPx, width, height);
  if (noWrap !== null) {
    block.style.fontSize = `${noWrap}px`;
    return { fontSizePx: noWrap, wrapped: false, fits: true };
  }

  block.classList.remove('block--nowrap');
  block.classList.add('block--wrap');
  const wrapped = search(block, minPx, maxPx, width, height);
  if (wrapped !== null) {
    block.style.fontSize = `${wrapped}px`;
    return { fontSizePx: wrapped, wrapped: true, fits: true };
  }

  // Não coube nem no mínimo: exibe no mínimo (nada é omitido; pode ultrapassar a área segura).
  block.style.fontSize = `${Math.floor(minPx)}px`;
  return { fontSizePx: Math.floor(minPx), wrapped: true, fits: false };
}
