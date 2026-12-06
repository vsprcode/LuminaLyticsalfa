/**
 * Composição tipográfica (Fase 3): análise → destaque → distribuição → layout.
 *
 * Integridade (seção 3.2): a sequência de palavras da composição é idêntica à recebida,
 * com a mesma pontuação e os mesmos acentos. Ao redistribuir as linhas, só os espaços
 * entre palavras são normalizados (um espaço). `sameWords` confere isso, e o palco usa
 * o texto original se a conferência falhar.
 */
import type { TypographySettings } from '../../shared/protocol.ts';
import { tokenizeLine } from '../motion/tokens.ts';
import { analyze, type TextAnalysis, type WordInfo } from './analysis.ts';
import { chooseEmphasis, isMinorWord } from './emphasis.ts';
import {
  balancedBreaks,
  dominantBreaks,
  lineCountFor,
  phraseBreaks,
  totalLength,
  type LayoutWord,
  type LineBreaks,
} from './layouts.ts';

export type WordRole = 'minor' | 'normal' | 'emphasis';
export type LayoutName = 'original' | 'isolated' | 'minimal' | 'dominant' | 'phrase' | 'centered' | 'asymmetric' | 'blocks';

/** Layouts opcionais (desligados por padrão): ligar em `typography.extraLayouts`. */
export const EXTRA_LAYOUTS = ['asymmetric', 'blocks'] as const;

export interface ComposedToken {
  text: string;
  word: boolean;
  role: WordRole;
}

export interface ComposedLine {
  tokens: ComposedToken[];
  /** Alinhamento da linha (assimétrico). Ausente = centralizada. */
  align?: 'start' | 'end';
  /** Em blocos: a linha é ampliada até a largura da mais larga. */
  fill?: boolean;
}

export interface Composition {
  layout: LayoutName;
  lines: ComposedLine[];
  /** Palavras que o motor destacaria (mesmo com o destaque desligado: prévia do painel). */
  suggestedEmphasis: string[];
  /** O destaque foi aplicado nesta composição? */
  emphasisApplied: boolean;
}

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  lineBreaks: 'auto',
  emphasis: false,
  maxEmphasis: 2,
  minScore: 6,
  targetChars: 24,
  alwaysEmphasize: [],
  neverEmphasize: [],
  extraLayouts: [],
  fontFamily: 'sistema',
  fontWeight: 600,
  textColor: '#ffffff',
  fontScale: 1,
  letterSpacing: 0,
  texture: { grain: 0, rough: 0, blend: 'overlay' },
};

export function lineText(line: ComposedLine): string {
  return line.tokens.map((t) => t.text).join('');
}

function wordsOf(lines: readonly string[]): string[] {
  return lines.flatMap((l) => tokenizeLine(l).filter((t) => t.word).map((t) => t.text));
}

/** A composição tem exatamente as mesmas palavras, na mesma ordem? */
export function sameWords(composition: Composition, lines: readonly string[]): boolean {
  const a = composition.lines.flatMap((l) => l.tokens.filter((t) => t.word).map((t) => t.text));
  const b = wordsOf(lines);
  return a.length === b.length && a.every((w, i) => w === b[i]);
}

function roleOf(w: WordInfo, emphasized: ReadonlySet<number>, apply: boolean): WordRole {
  if (!apply) return 'normal';
  if (emphasized.has(w.index)) return 'emphasis';
  return isMinorWord(w) ? 'minor' : 'normal';
}

function lineFromWords(words: readonly WordInfo[], roles: (w: WordInfo) => WordRole): ComposedLine {
  const tokens: ComposedToken[] = [];
  words.forEach((w, i) => {
    if (i > 0) tokens.push({ text: ' ', word: false, role: 'normal' });
    tokens.push({ text: w.text, word: true, role: roles(w) });
  });
  return { tokens };
}

/** Blocos separados por linhas em branco do original. */
function blocks(a: TextAnalysis, lines: readonly string[]): (WordInfo[] | 'blank')[] {
  const out: (WordInfo[] | 'blank')[] = [];
  let current: WordInfo[] = [];
  lines.forEach((_, li) => {
    if (a.blankLines.includes(li)) {
      if (current.length) out.push(current);
      current = [];
      out.push('blank');
      return;
    }
    current.push(...a.words.filter((w) => w.line === li));
  });
  if (current.length) out.push(current);
  return out;
}

export function composeLyric(lines: readonly string[], settings: TypographySettings = DEFAULT_TYPOGRAPHY): Composition {
  const a = analyze(lines);
  const emphasizedList = chooseEmphasis(a, settings);
  const emphasized = new Set(emphasizedList);
  const suggestedEmphasis = emphasizedList.map((i) => a.words[i]!.text);
  const apply = settings.emphasis && emphasizedList.length > 0;
  const role = (w: WordInfo) => roleOf(w, emphasized, apply);

  // Linhas originais: preserva também os espaços exatos.
  if (settings.lineBreaks === 'keep') {
    let cursor = 0;
    const out: ComposedLine[] = lines.map((line) => ({
      tokens: tokenizeLine(line).map((t) => {
        if (!t.word) return { text: t.text, word: false, role: 'normal' as WordRole };
        const w = a.words[cursor++]!;
        return { text: t.text, word: true, role: role(w) };
      }),
    }));
    return { layout: 'original', lines: out, suggestedEmphasis, emphasisApplied: apply };
  }

  const target = settings.targetChars;
  const asLayout = (ws: readonly WordInfo[]): LayoutWord[] =>
    ws.map((w) => ({ graphemes: w.graphemes, minor: isMinorWord(w), endsClause: w.endsClause, originalBreak: w.lastInLine }));
  const build = (ws: readonly WordInfo[], breaks: LineBreaks): ComposedLine[] =>
    breaks.map((idx) => lineFromWords(idx.map((i) => ws[i]!), role));

  const parts = blocks(a, lines);
  const single = parts.length === 1 && parts[0] !== 'blank' ? parts[0] : null;

  if (single) {
    const n = single.length;
    const total = totalLength(asLayout(single));
    if (n === 1) return { layout: 'isolated', lines: build(single, [[0]]), suggestedEmphasis, emphasisApplied: apply };
    if (n <= 3 && total <= target * 1.2) {
      return { layout: 'minimal', lines: build(single, [single.map((_, i) => i)]), suggestedEmphasis, emphasisApplied: apply };
    }
    // Palavra dominante: só com destaque aplicado, 1 destaque e texto curto.
    if (apply && emphasizedList.length === 1 && n <= 8) {
      const at = single.findIndex((w) => w.index === emphasizedList[0]);
      const before = at > 0 ? totalLength(asLayout(single.slice(0, at))) : 0;
      const after = at < n - 1 ? totalLength(asLayout(single.slice(at + 1))) : 0;
      if (before <= target * 1.5 && after <= target * 1.5) {
        return { layout: 'dominant', lines: build(single, dominantBreaks(n, at)), suggestedEmphasis, emphasisApplied: apply };
      }
    }
    // Frase em destaque: exatamente uma quebra de oração interna, metades de tamanho razoável.
    const internal = single.map((w, i) => (w.endsClause && i < n - 1 ? i : -1)).filter((i) => i >= 0);
    if (internal.length === 1 && total > target * 1.1) {
      const at = internal[0]!;
      const left = totalLength(asLayout(single.slice(0, at + 1)));
      const right = totalLength(asLayout(single.slice(at + 1)));
      if (left <= target * 1.5 && right <= target * 1.5) {
        return { layout: 'phrase', lines: build(single, phraseBreaks(n, at)), suggestedEmphasis, emphasisApplied: apply };
      }
    }
  }

  // Layouts opcionais, sobre a divisão equilibrada de um bloco único.
  if (single) {
    const lw = asLayout(single);
    const lines = balancedBreaks(lw, lineCountFor(lw, target));
    const lengths = lines.map((idx) => totalLength(idx.map((i) => lw[i]!)));
    const extras = new Set(settings.extraLayouts ?? []);
    // Em blocos: slide curto (4 a 9 palavras), dividido em 2 a 4 linhas de até 3 palavras.
    // Divisão própria: o slide curto caberia numa linha só, e o efeito precisa de várias.
    if (extras.has('blocks') && single.length >= 4 && single.length <= 9 && totalLength(lw) <= target * 2.2) {
      const k = Math.min(4, Math.max(2, Math.ceil(single.length / 3)));
      const stacked = balancedBreaks(lw, k);
      if (stacked.every((idx) => idx.length <= 3)) {
        const composed = build(single, stacked).map((l) => ({ ...l, fill: true }));
        return { layout: 'blocks', lines: composed, suggestedEmphasis, emphasisApplied: apply };
      }
    }
    // Assimétrico: 2 ou 3 linhas de tamanhos bem diferentes, alternando esquerda e direita.
    if (
      extras.has('asymmetric') &&
      lines.length >= 2 &&
      lines.length <= 3 &&
      Math.max(...lengths) >= 1.35 * Math.min(...lengths)
    ) {
      const composed = build(single, lines).map((l, i) => ({ ...l, align: i % 2 === 0 ? ('start' as const) : ('end' as const) }));
      return { layout: 'asymmetric', lines: composed, suggestedEmphasis, emphasisApplied: apply };
    }
  }

  const out: ComposedLine[] = [];
  for (const part of parts) {
    if (part === 'blank') {
      out.push({ tokens: [] });
      continue;
    }
    const lw = asLayout(part);
    out.push(...build(part, balancedBreaks(lw, lineCountFor(lw, target))));
  }
  return { layout: 'centered', lines: out, suggestedEmphasis, emphasisApplied: apply };
}
