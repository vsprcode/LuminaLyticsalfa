/**
 * Textura da letra (Fase 9) — pedido do operador: tirar o "branco puro" e dar grão/pincelada,
 * com borda gasta (ar de giz/grunge), por tema. É puro CSS/SVG no render (nada por quadro):
 * - GRÃO: preenche as letras com um ruído (background-clip: text) que se mistura com a cor;
 * - BORDA GASTA: um filtro SVG (feTurbulence + feDisplacementMap) irregulariza as bordas.
 * Aplicado no palco (telão e prévia do editor); só um elemento texturizado por página, então o
 * filtro de borda é único e compartilhado.
 */
import type { TextTexture } from '../../shared/protocol.ts';

const ROUGH_FILTER_ID = 'lumina-text-rough';
const ROUGH_DISP_ID = 'lumina-text-disp';
const noiseCache = new Map<number, string>();

/** Ruído em tons de cinza (tile 120px) como data URI, gerado por canvas 2D. `grain` 0..1. */
function noiseURI(grain: number): string {
  const key = Math.round(grain * 100);
  const hit = noiseCache.get(key);
  if (hit !== undefined) return hit;
  if (typeof document === 'undefined') return '';
  const n = 120;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (Math.random() * 2 - 1) * 127 * grain;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const uri = cv.toDataURL();
  noiseCache.set(key, uri);
  return uri;
}

/** Cria (uma vez por página) o filtro SVG que gasta as bordas da letra. */
function ensureRoughFilter(): void {
  if (typeof document === 'undefined' || document.getElementById(ROUGH_FILTER_ID)) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  (svg as SVGElement).style.position = 'absolute';
  const defs = document.createElementNS(NS, 'defs');
  const filter = document.createElementNS(NS, 'filter');
  filter.setAttribute('id', ROUGH_FILTER_ID);
  filter.setAttribute('x', '-15%');
  filter.setAttribute('y', '-15%');
  filter.setAttribute('width', '130%');
  filter.setAttribute('height', '130%');
  const turb = document.createElementNS(NS, 'feTurbulence');
  turb.setAttribute('type', 'fractalNoise');
  turb.setAttribute('baseFrequency', '0.09 0.12');
  turb.setAttribute('numOctaves', '2');
  turb.setAttribute('seed', '4');
  turb.setAttribute('result', 'n');
  const disp = document.createElementNS(NS, 'feDisplacementMap');
  disp.setAttribute('id', ROUGH_DISP_ID);
  disp.setAttribute('in', 'SourceGraphic');
  disp.setAttribute('in2', 'n');
  disp.setAttribute('scale', '0');
  filter.appendChild(turb);
  filter.appendChild(disp);
  defs.appendChild(filter);
  svg.appendChild(defs);
  document.body.appendChild(svg);
}

/** Aplica a textura ao palco (telão/prévia): classes + variáveis CSS + escala do filtro de borda. */
export function applyTextTexture(stage: HTMLElement, tex: TextTexture | undefined): void {
  const grain = Math.max(0, Math.min(1, tex?.grain ?? 0));
  const rough = Math.max(0, Math.min(1, tex?.rough ?? 0));
  const blend = tex?.blend ?? 'overlay';
  stage.classList.toggle('stage--textured', grain > 0);
  stage.classList.toggle('stage--rough', rough > 0);
  stage.style.setProperty('--text-grain', grain > 0 ? `url("${noiseURI(grain)}")` : 'none');
  stage.style.setProperty('--text-blend', blend);
  if (rough > 0) {
    ensureRoughFilter();
    document.getElementById(ROUGH_DISP_ID)?.setAttribute('scale', (rough * 6).toFixed(2));
  }
}
