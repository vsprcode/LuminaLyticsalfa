import type { PresentationView } from '../shared/protocol.ts';

/** Estado dos modificadores de tela do Holyrics (F8 papel de parede, F9 tela vazia, F10 tela preta). */
export interface ScreenModifiers {
  wallpaper: boolean | null;
  blank: boolean | null;
  black: boolean | null;
}

export const UNKNOWN_MODIFIERS: ScreenModifiers = { wallpaper: null, blank: null, black: null };

/**
 * Retrato normalizado e independente de origem do que está sendo apresentado.
 * Produzido pelo adaptador (Holyrics real ou simulador) e consumido pela máquina de estados.
 */
export interface PresentationSnapshot {
  presentation: PresentationView | null;
  modifiers: ScreenModifiers;
  /** Texto cru do slide atual, se a origem o forneceu. */
  rawText: string | null;
  /** A origem forneceu o texto do slide atual? (ex.: versículos não trazem slides na API) */
  textAvailable: boolean;
}

/** Tipos de apresentação cujo conteúdo é texto exibível. */
export const TEXT_PRESENTATION_TYPES = new Set(['song', 'text', 'verse', 'quick_presentation', 'announcement']);
