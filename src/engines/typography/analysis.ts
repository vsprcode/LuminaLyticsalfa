/**
 * Análise textual (seção 6.1): palavras, letras, linhas, pontuação e repetições.
 * Não altera nada: só descreve o texto recebido.
 */
import { splitGraphemes, tokenizeLine } from '../motion/tokens.ts';

export interface WordInfo {
  /** Palavra como recebida (com pontuação grudada). */
  text: string;
  /** Sem pontuação nas pontas, em minúsculas (para comparar). */
  core: string;
  /** Posição na letra inteira. */
  index: number;
  /** Linha original (do Holyrics). */
  line: number;
  firstInLine: boolean;
  lastInLine: boolean;
  /** Termina uma oração (vírgula, ponto, exclamação...). */
  endsClause: boolean;
  /** Começa com maiúscula. */
  capitalized: boolean;
  /** Grafemas como aparece na tela (com pontuação): usado na distribuição em linhas. */
  graphemes: number;
  /** Só as letras (sem a pontuação das pontas): usado na pontuação do destaque. */
  letters: number;
}

export interface TextAnalysis {
  words: WordInfo[];
  lineCount: number;
  wordCount: number;
  /** Letras das palavras (grafemas), sem espaços. */
  letterCount: number;
  longestWord: number;
  /** Quantas palavras terminam oração. */
  clauseBreaks: number;
  /** Palavras que aparecem mais de uma vez (minúsculas). */
  repeated: string[];
  /** Linhas originais vazias (separam blocos). */
  blankLines: number[];
}

const EDGE_PUNCT = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;
const CLAUSE_END = /[.,;:!?…][\p{Pf}\p{Pe}"'»]*$/u;

export function coreOf(word: string): string {
  return word.replace(EDGE_PUNCT, '').toLocaleLowerCase('pt-BR');
}

export function analyze(lines: readonly string[]): TextAnalysis {
  const words: WordInfo[] = [];
  const blankLines: number[] = [];
  lines.forEach((line, lineIndex) => {
    const lineWords = tokenizeLine(line).filter((t) => t.word);
    if (lineWords.length === 0) blankLines.push(lineIndex);
    lineWords.forEach((t, i) => {
      const bare = t.text.replace(EDGE_PUNCT, '');
      const first = bare.charAt(0);
      words.push({
        text: t.text,
        core: coreOf(t.text),
        index: words.length,
        line: lineIndex,
        firstInLine: i === 0,
        lastInLine: i === lineWords.length - 1,
        endsClause: CLAUSE_END.test(t.text),
        capitalized: first !== '' && first !== first.toLocaleLowerCase('pt-BR'),
        graphemes: splitGraphemes(t.text).length,
        letters: splitGraphemes(bare).length,
      });
    });
  });
  const seen = new Map<string, number>();
  for (const w of words) if (w.core) seen.set(w.core, (seen.get(w.core) ?? 0) + 1);
  return {
    words,
    lineCount: lines.length,
    wordCount: words.length,
    letterCount: words.reduce((n, w) => n + w.graphemes, 0),
    longestWord: words.reduce((n, w) => Math.max(n, w.graphemes), 0),
    clauseBreaks: words.filter((w) => w.endsClause).length,
    repeated: [...seen].filter(([, n]) => n > 1).map(([core]) => core),
    blankLines,
  };
}
