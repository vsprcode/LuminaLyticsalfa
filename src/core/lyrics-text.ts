/**
 * Normalização do texto da letra, independente da origem.
 *
 * Regras (prioridade: integridade da letra):
 * - Nunca inventar, omitir ou reescrever palavras.
 * - O texto é tratado como dado não confiável: o resultado é sempre texto puro,
 *   exibido com textContent (nunca innerHTML). Nada aqui executa ou interpreta HTML.
 * - Apenas marcações de formatação conhecidas são removidas (ex.: <b>, <i>, <br>),
 *   e só quando aparecem como tags reais. Qualquer outro "<...>" é preservado literalmente.
 * - Quebras de linha são preservadas; espaços nas pontas de cada linha são aparados.
 */

export interface NormalizedLyrics {
  lines: string[];
  /** Texto final (linhas unidas por \n), para comparação e diagnóstico. */
  text: string;
  /** Havia marcação de formatação conhecida que foi convertida em texto puro. */
  hadMarkup: boolean;
}

const FORMAT_TAGS = 'b|i|u|s|em|strong|span|font|p|div|sup|sub|mark|small|big|strike|del|ins';
const BREAK_TAG = /<br\s*\/?>/gi;
const BLOCK_CLOSE_TAG = /<\/(?:p|div)\s*>/gi;
const FORMAT_TAG = new RegExp(`<\\/?(?:${FORMAT_TAGS})(?:\\s[^<>]*)?\\/?>`, 'gi');
const HAS_MARKUP = new RegExp(`<br\\s*\\/?>|<\\/?(?:${FORMAT_TAGS})(?:\\s[^<>]*)?\\/?>`, 'i');
// Caracteres de controle C0/C1, exceto \n e \t (tratados à parte).
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (match, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      if (code >= 0xd800 && code <= 0xdfff) return match;
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? match;
  });
}

export function normalizeLyricText(raw: string | null | undefined): NormalizedLyrics {
  if (raw == null || raw === '') return { lines: [], text: '', hadMarkup: false };

  let text = String(raw).replace(/\r\n?/g, '\n');
  const hadMarkup = HAS_MARKUP.test(text);
  if (hadMarkup) {
    text = text.replace(BREAK_TAG, '\n').replace(BLOCK_CLOSE_TAG, '\n').replace(FORMAT_TAG, '');
    text = decodeEntities(text);
  }

  text = text.replace(/\t/g, ' ').replace(CONTROL_CHARS, '').normalize('NFC');

  const lines = text.split('\n').map((line) => line.trim());
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  return { lines, text: lines.join('\n'), hadMarkup };
}
