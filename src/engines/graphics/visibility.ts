/**
 * Quando o fundo aparece (decisão do operador em 30/11–01/12):
 * - F10 / tela preta: nada, preto puro.
 * - Letra, F8 (papel de parede), F9 (tela vazia), slide vazio, sem apresentação ou
 *   Holyrics desconectado: o fundo animado aparece (sem letra nos casos sem texto).
 */
import type { DisplayMode } from '../../shared/protocol.ts';

export function backgroundVisible(mode: DisplayMode): boolean {
  return mode !== 'black';
}
