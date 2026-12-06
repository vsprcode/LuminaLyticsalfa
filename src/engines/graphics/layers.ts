/**
 * Sistema de camadas (Fase 4, seção 7.5 do prompt mestre — ordem exata do texto):
 *
 *   1. Fundo  2. Iluminação  3. Partículas  4. Elementos decorativos
 *   5. Tipografia  6. Efeitos de destaque  7. Transições
 *
 * "A tipografia deverá permanecer legível em qualquer condição."
 *
 * Onde cada uma é desenhada:
 * - 1 a 4: no canvas do fundo (WebGL2), um passe por camada, nesta ordem (`WEBGL_LAYERS`);
 * - 5: a letra (DOM), por cima do canvas;
 * - 6: brilho nas palavras de destaque (CSS sobre a letra);
 * - 7: transições — troca de fundo por máscara (canvas) e entrada/saída da letra (motor de animações).
 * Cada fundo liga ou desliga as camadas opcionais (`LayerToggles`); fundo, tipografia e transições
 * estão sempre presentes.
 */

export const LAYER_ORDER = [
  'fundo',
  'iluminacao',
  'particulas',
  'decorativos',
  'tipografia',
  'destaque',
  'transicoes',
] as const;
export type LayerId = (typeof LAYER_ORDER)[number];

/** Camadas desenhadas no canvas WebGL, na ordem da 7.5. */
export const WEBGL_LAYERS = ['fundo', 'iluminacao', 'particulas', 'decorativos'] as const satisfies readonly LayerId[];

export const LAYER_NAMES: Record<LayerId, string> = {
  fundo: 'Fundo',
  iluminacao: 'Iluminação',
  particulas: 'Partículas',
  decorativos: 'Elementos decorativos',
  tipografia: 'Tipografia',
  destaque: 'Efeitos de destaque',
  transicoes: 'Transições',
};

/** Camadas opcionais, ligadas por fundo. */
export interface LayerToggles {
  iluminacao: boolean;
  particulas: boolean;
  decorativos: boolean;
  destaque: boolean;
}

export const DEFAULT_LAYERS: LayerToggles = { iluminacao: true, particulas: true, decorativos: true, destaque: true };

export function normalizeLayers(raw: unknown, base: LayerToggles = DEFAULT_LAYERS): LayerToggles {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const b = (k: keyof LayerToggles) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : base[k]);
  return { iluminacao: b('iluminacao'), particulas: b('particulas'), decorativos: b('decorativos'), destaque: b('destaque') };
}

/** Posição (1 a 7) de uma camada na pilha. */
export function layerIndex(id: LayerId): number {
  return LAYER_ORDER.indexOf(id) + 1;
}
