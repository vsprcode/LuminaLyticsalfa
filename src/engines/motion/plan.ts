/**
 * Plano por item (seção 5.2 do prompt): cada palavra, linha ou caractere recebe
 * atraso, duração e propriedades próprias, em vez de uma animação idêntica para todos.
 *
 * Função pura: recebe os textos dos itens e o preset; devolve o plano. Não toca no DOM.
 */
import type { MotionPreset, MotionVars } from './presets.ts';

export interface ItemAnimation {
  delayMs: number;
  durationMs: number;
  from: MotionVars;
  to: MotionVars;
}

/**
 * Palavras longas entram um pouco mais devagar, curtas um pouco mais rápido
 * (entre 85% e 125% da duração base). Conta grafemas, não códigos.
 */
export function lengthFactor(text: string): number {
  const n = Array.from(new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(text)).length;
  return Math.min(1.25, Math.max(0.85, 0.85 + 0.03 * n));
}

export function planEntry(
  texts: readonly string[],
  preset: Pick<MotionPreset, 'from' | 'to'>,
  options: { durationMs: number; stepMs: number; varyByLength: boolean },
): ItemAnimation[] {
  return texts.map((text, i) => ({
    delayMs: i * options.stepMs,
    durationMs: options.durationMs * (options.varyByLength ? lengthFactor(text) : 1),
    from: { ...preset.from },
    to: { ...preset.to },
  }));
}

/** Momento em que o último item termina (para a proteção contra janela encoberta). */
export function planEndMs(plan: readonly ItemAnimation[]): number {
  let end = 0;
  for (const item of plan) end = Math.max(end, item.delayMs + item.durationMs);
  return end;
}
