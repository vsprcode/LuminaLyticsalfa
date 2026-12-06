/**
 * Distribuição em linhas (seções 6.3 e 6.5).
 *
 * Recebe a sequência de palavras de um bloco e devolve onde quebrar, sem mudar a ordem.
 * O "centralizado" usa programação dinâmica: procura a divisão em k linhas mais equilibrada,
 * com penalidade para terminar linha em palavra de ligação ("de", "à") e para deixar
 * uma palavra sozinha na última linha, e bônus para quebrar depois de vírgula ou ponto
 * e onde o Holyrics quebrava (quem montou o slide costuma quebrar onde faz sentido).
 */

export interface LayoutWord {
  graphemes: number;
  minor: boolean;
  endsClause: boolean;
  /** O Holyrics quebrava a linha depois desta palavra (dica de sentido, não obrigação). */
  originalBreak?: boolean;
}

/** Quebras: lista de linhas, cada uma com os índices (locais) das palavras. */
export type LineBreaks = number[][];

function lineLength(words: readonly LayoutWord[], from: number, to: number): number {
  let n = to - from; // espaços
  for (let i = from; i <= to; i++) n += words[i]!.graphemes;
  return n;
}

export function totalLength(words: readonly LayoutWord[]): number {
  return words.length === 0 ? 0 : lineLength(words, 0, words.length - 1);
}

/** Quantas linhas para um bloco, mirando `targetChars` por linha. */
export function lineCountFor(words: readonly LayoutWord[], targetChars: number, maxLines = 6): number {
  if (words.length <= 1) return 1;
  const k = Math.round(totalLength(words) / Math.max(4, targetChars));
  return Math.max(1, Math.min(k, words.length, maxLines));
}

/** Divisão equilibrada em exatamente k linhas. */
export function balancedBreaks(words: readonly LayoutWord[], k: number): LineBreaks {
  const n = words.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  if (k === 1) return [words.map((_, i) => i)];
  const ideal = totalLength(words) / k;
  const big = ideal * ideal;
  const cost = (from: number, to: number, last: boolean): number => {
    const len = lineLength(words, from, to);
    let c = (len - ideal) ** 2;
    if (!last) {
      if (words[to]!.minor) c += big;
      if (words[to]!.endsClause) c -= 0.3 * big;
      if (words[to]!.originalBreak) c -= 0.3 * big;
    } else if (from === to && n > 1) {
      c += 0.5 * big;
    }
    return c;
  };
  // best[m][j]: menor custo para as j primeiras palavras em m linhas.
  const best: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(-1));
  best[0]![0] = 0;
  for (let m = 1; m <= k; m++) {
    for (let j = m; j <= n; j++) {
      for (let i = m - 1; i < j; i++) {
        const prev = best[m - 1]![i]!;
        if (prev === Infinity) continue;
        const c = prev + cost(i, j - 1, m === k);
        if (c < best[m]![j]!) {
          best[m]![j] = c;
          from[m]![j] = i;
        }
      }
    }
  }
  const lines: LineBreaks = [];
  let j = n;
  for (let m = k; m >= 1; m--) {
    const i = from[m]![j]!;
    lines.unshift(Array.from({ length: j - i }, (_, t) => i + t));
    j = i;
  }
  return lines;
}

/** Palavra dominante: a destacada sozinha numa linha, o resto antes e depois. */
export function dominantBreaks(n: number, emphasized: number): LineBreaks {
  const lines: LineBreaks = [];
  if (emphasized > 0) lines.push(Array.from({ length: emphasized }, (_, i) => i));
  lines.push([emphasized]);
  if (emphasized < n - 1) lines.push(Array.from({ length: n - emphasized - 1 }, (_, i) => emphasized + 1 + i));
  return lines;
}

/** Frase em destaque: quebra exatamente depois da vírgula/ponto interno. */
export function phraseBreaks(n: number, splitAfter: number): LineBreaks {
  return [
    Array.from({ length: splitAfter + 1 }, (_, i) => i),
    Array.from({ length: n - splitAfter - 1 }, (_, i) => splitAfter + 1 + i),
  ];
}
