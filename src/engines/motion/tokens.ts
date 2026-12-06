/**
 * Divisão da letra em palavras para a animação por palavra (Fase 2).
 *
 * Regra de integridade: juntar os pedaços devolve EXATAMENTE a linha original
 * (mesmas letras, acentos, pontuação e espaços). Divide só em espaços em branco,
 * então a pontuação fica junto da palavra e a linha nunca quebra antes de um ponto.
 */

export interface TextToken {
  text: string;
  /** true = palavra (animada); false = espaço em branco (texto comum). */
  word: boolean;
}

export const GRANULARITIES = ['line', 'word', 'char'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export function tokenizeLine(line: string): TextToken[] {
  const tokens: TextToken[] = [];
  for (const part of line.split(/(\s+)/u)) {
    if (part === '') continue;
    tokens.push({ text: part, word: !/^\s+$/u.test(part) });
  }
  return tokens;
}

export function joinTokens(tokens: readonly TextToken[]): string {
  return tokens.map((t) => t.text).join('');
}

export function countWords(lines: readonly string[]): number {
  let n = 0;
  for (const line of lines) for (const t of tokenizeLine(line)) if (t.word) n++;
  return n;
}

/**
 * Atraso entre um elemento e o próximo. Limita o espalhamento total a `maxSpreadMs`,
 * para que uma estrofe longa não demore a aparecer inteira.
 */
export function staggerStepMs(count: number, staggerMs: number, maxSpreadMs: number): number {
  if (count <= 1 || staggerMs <= 0) return 0;
  return Math.min(staggerMs, Math.max(0, maxSpreadMs) / (count - 1));
}

/**
 * Acima disso, o modo por caractere cai para o modo por palavra (desempenho:
 * cada caractere vira um elemento animado).
 */
export const MAX_CHAR_TARGETS = 300;

const graphemes = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

/**
 * Divide uma palavra em grafemas (a "letra" como o olho vê). Mantém juntos acentos
 * combinados ("e" + acento), emojis compostos e bandeiras. Juntar devolve a palavra original.
 */
export function splitGraphemes(word: string): string[] {
  return Array.from(graphemes.segment(word), (s) => s.segment);
}

export function countGraphemes(lines: readonly string[]): number {
  let n = 0;
  for (const line of lines) for (const t of tokenizeLine(line)) if (t.word) n += splitGraphemes(t.text).length;
  return n;
}
