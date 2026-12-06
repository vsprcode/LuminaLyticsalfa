/**
 * Destaque automático (seção 6.2), local e sem IA.
 *
 * Pontuação por palavra:
 * - palavras de ligação, números, palavras sem letras e repetições (2ª ocorrência em diante): nunca;
 * - base: tamanho da palavra (até 12 letras);
 * - +3 se fecha uma oração (antes de vírgula/ponto), +2 se é a última palavra do slide,
 *   +1 se é a última da linha original, +2 se começa com maiúscula no meio da linha (ex.: Deus, Senhor);
 * - −3 para terminações típicas de verbo (-rei, -ndo, -aram, -emos...), para preferir substantivos.
 * Duas palavras vizinhas nunca são destacadas juntas, e no máximo metade das palavras de conteúdo
 * (arredondando para cima) é destacada: quando tudo é destaque, nada se destaca.
 * Listas configuráveis: "sempre destacar" (+100) e "nunca destacar".
 * Limitação conhecida: sem análise gramatical, a escolha é uma aproximação.
 */
import type { TextAnalysis, WordInfo } from './analysis.ts';
import { coreOf } from './analysis.ts';
import { STOPWORDS_PT } from './stopwords-pt.ts';

export interface EmphasisOptions {
  maxEmphasis: number;
  minScore: number;
  alwaysEmphasize: readonly string[];
  neverEmphasize: readonly string[];
}

const VERB_ENDING = /(rei|rás|rá|remos|rão|ndo|aram|eram|iram|avam|amos|emos|imos|ou|ei)$/u;

export function isMinorWord(w: Pick<WordInfo, 'core'>): boolean {
  return STOPWORDS_PT.has(w.core);
}

export function scoreWord(w: WordInfo, a: TextAnalysis, o: EmphasisOptions, firstOccurrence: boolean): number {
  if (!w.core || !/\p{L}/u.test(w.core)) return -Infinity;
  const never = new Set(o.neverEmphasize.map(coreOf));
  const always = new Set(o.alwaysEmphasize.map(coreOf));
  if (never.has(w.core) || !firstOccurrence) return -Infinity;
  if (always.has(w.core)) return 100;
  if (STOPWORDS_PT.has(w.core)) return -Infinity;
  let score = Math.min(w.letters, 12);
  if (w.endsClause) score += 3;
  if (w.index === a.wordCount - 1) score += 2;
  if (w.lastInLine) score += 1;
  if (w.capitalized && !w.firstInLine) score += 2;
  if (w.core.length >= 6 && VERB_ENDING.test(w.core)) score -= 3;
  return score;
}

/** Índices das palavras destacadas (no máximo `maxEmphasis`, pontuação mínima `minScore`). */
export function chooseEmphasis(a: TextAnalysis, o: EmphasisOptions): number[] {
  const seen = new Set<string>();
  const scored = a.words.map((w) => {
    const first = !seen.has(w.core);
    seen.add(w.core);
    return { index: w.index, score: scoreWord(w, a, o, first) };
  });
  const content = a.words.filter((w) => w.core && /\p{L}/u.test(w.core) && !STOPWORDS_PT.has(w.core)).length;
  const limit = Math.min(Math.max(0, o.maxEmphasis), Math.ceil(content / 2));
  const chosen: number[] = [];
  const ranked = scored.filter((s) => s.score >= o.minScore).sort((x, y) => y.score - x.score || x.index - y.index);
  for (const s of ranked) {
    if (chosen.length >= limit) break;
    if (chosen.some((c) => Math.abs(c - s.index) === 1)) continue;
    chosen.push(s.index);
  }
  return chosen.sort((x, y) => x - y);
}
