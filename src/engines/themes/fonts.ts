/**
 * Famílias de fonte dos temas. Só fontes do próprio Windows (o motor funciona offline e a página
 * não carrega nada de fora). O tema escolhe pelo nome curto; o CSS nunca vem do arquivo do tema
 * (evita injeção de estilo por um tema importado).
 */
export const FONT_STACKS = {
  sistema: "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
  condensada: "'Bahnschrift SemiCondensed', 'Bahnschrift', 'Arial Narrow', 'Segoe UI', sans-serif",
  geometrica: "'Century Gothic', 'Futura', 'Segoe UI', sans-serif",
  humanista: "'Candara', 'Corbel', 'Segoe UI', sans-serif",
  serifa: "'Georgia', 'Cambria', 'Times New Roman', serif",
  elegante: "'Constantia', 'Georgia', 'Cambria', serif",
  // Temáticas (Fase 9): fontes empacotadas (OFL/Apache), servidas em /fonts/ via @font-face.
  tinta: "'Lumina Marker', 'Permanent Marker', 'Segoe UI', sans-serif",
  grafite: "'Lumina Graffiti', 'Bangers', Impact, sans-serif",
  giz: "'Lumina Chalk', 'Rock Salt', 'Segoe UI', sans-serif",
  rascunho: "'Lumina Sketch', 'Patrick Hand', 'Segoe UI', sans-serif",
  divertida: "'Lumina Fun', 'Chewy', 'Segoe UI', sans-serif",
} as const;

export type FontKey = keyof typeof FONT_STACKS;
export const FONT_KEYS = Object.keys(FONT_STACKS) as FontKey[];

export const FONT_NAMES: Record<FontKey, string> = {
  sistema: 'Sistema (Segoe UI)',
  condensada: 'Condensada (Bahnschrift)',
  geometrica: 'Geométrica (Century Gothic)',
  humanista: 'Humanista (Candara)',
  serifa: 'Serifa (Georgia)',
  elegante: 'Elegante (Constantia)',
  tinta: 'Tinta (marcador)',
  grafite: 'Grafite',
  giz: 'Giz',
  rascunho: 'Rascunho',
  divertida: 'Divertida',
};
