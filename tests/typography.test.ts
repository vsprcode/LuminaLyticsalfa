import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engines/typography/analysis.ts';
import { composeLyric, DEFAULT_TYPOGRAPHY, lineText, sameWords, type Composition } from '../src/engines/typography/compose.ts';
import { balancedBreaks, lineCountFor } from '../src/engines/typography/layouts.ts';
import { STOPWORDS_PT } from '../src/engines/typography/stopwords-pt.ts';
import { SAMPLE_SONGS } from '../src/integrations/simulator/sample-songs.ts';
import { normalizeConfig } from '../src/server/config.ts';
import type { TypographySettings } from '../src/shared/protocol.ts';
import { createTestApp, FakeRenderer, waitFor } from './helpers.ts';

const ON: TypographySettings = { ...DEFAULT_TYPOGRAPHY, emphasis: true };
const texts = (c: Composition) => c.lines.map(lineText);
const emphasized = (c: Composition) =>
  c.lines.flatMap((l) => l.tokens.filter((t) => t.role === 'emphasis').map((t) => t.text));

const EXTRA = [
  ['Mesmo em meio à tempestade eu permanecerei firme.'],
  ['Grande é o Senhor', 'e mui digno de louvor'],
  ['Aclame ao Senhor toda a terra e cantemos', 'poder, majestade e louvores ao Rei'],
  ['Santo, santo, santo'],
  ['Aleluia'],
  ['Tu és fiel, Senhor'],
  ['Primeiro bloco aqui', '', 'Segundo bloco depois'],
  ['  espaços   estranhos  ', 'é com acento combinado 🇧🇷'],
  [''],
];
const ALL = [...SAMPLE_SONGS.flatMap((s) => s.slides.map((sl) => sl.text.split('\n'))), ...EXTRA];

describe('integridade da letra (seção 3.2)', () => {
  it('em todas as letras, em todos os modos: mesmas palavras, mesma ordem, mesma pontuação', () => {
    for (const lines of ALL) {
      for (const settings of [DEFAULT_TYPOGRAPHY, ON, { ...ON, lineBreaks: 'keep' as const }, { ...DEFAULT_TYPOGRAPHY, lineBreaks: 'keep' as const }]) {
        const c = composeLyric(lines, settings);
        expect(sameWords(c, lines), JSON.stringify(lines)).toBe(true);
      }
    }
  });

  it('mantendo as linhas do Holyrics, o texto sai idêntico (até os espaços)', () => {
    for (const lines of ALL) {
      expect(texts(composeLyric(lines, { ...ON, lineBreaks: 'keep' }))).toEqual(lines);
    }
  });

  it('a conferência pega uma composição adulterada', () => {
    const c = composeLyric(['Grande é o Senhor'], ON);
    c.lines[0]!.tokens.find((t) => t.word)!.text = 'Enorme';
    expect(sameWords(c, ['Grande é o Senhor'])).toBe(false);
  });
});

describe('destaque automático (seção 6.2)', () => {
  it('exemplo do prompt: TEMPESTADE e FIRME, não PERMANECEREI', () => {
    const c = composeLyric(['Mesmo em meio à tempestade eu permanecerei firme.'], ON);
    expect(c.suggestedEmphasis).toEqual(['tempestade', 'firme.']);
  });

  it('nunca destaca palavra de ligação e respeita o máximo', () => {
    for (const lines of ALL) {
      const c = composeLyric(lines, ON);
      expect(emphasized(c).length).toBeLessThanOrEqual(2);
      for (const w of emphasized(c)) {
        const core = w.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').toLocaleLowerCase('pt-BR');
        expect(STOPWORDS_PT.has(core), w).toBe(false);
      }
    }
  });

  it('não destaca duas palavras vizinhas', () => {
    for (const lines of ALL) {
      const c = composeLyric(lines, ON);
      const words = c.lines.flatMap((l) => l.tokens.filter((t) => t.word));
      words.forEach((w, i) => {
        if (w.role === 'emphasis' && words[i + 1]) expect(words[i + 1]!.role).not.toBe('emphasis');
      });
    }
  });

  it('no máximo metade das palavras de conteúdo: "Grande é o Senhor" tem um destaque só', () => {
    expect(composeLyric(['Grande é o Senhor'], ON).suggestedEmphasis).toEqual(['Senhor']);
  });

  it('palavra repetida é destacada no máximo uma vez', () => {
    const c = composeLyric(['Santo, santo, santo'], ON);
    expect(c.suggestedEmphasis).toEqual(['Santo,']);
  });

  it('nome próprio no meio da linha sobe (Senhor); verbo desce (cantemos)', () => {
    const c = composeLyric(['Aclame ao Senhor toda a terra e cantemos', 'poder, majestade e louvores ao Rei'], ON);
    expect(c.suggestedEmphasis).toEqual(['Senhor', 'majestade']);
  });

  it('listas "sempre" e "nunca" destacar', () => {
    const lines = ['Mesmo em meio à tempestade eu permanecerei firme.'];
    expect(composeLyric(lines, { ...ON, neverEmphasize: ['tempestade'] }).suggestedEmphasis).not.toContain('tempestade');
    expect(composeLyric(lines, { ...ON, alwaysEmphasize: ['meio'] }).suggestedEmphasis).toContain('meio');
  });

  it('desligado: calcula a sugestão (prévia), mas não aplica nada', () => {
    const c = composeLyric(['Mesmo em meio à tempestade eu permanecerei firme.'], DEFAULT_TYPOGRAPHY);
    expect(c.suggestedEmphasis.length).toBeGreaterThan(0);
    expect(c.emphasisApplied).toBe(false);
    expect(c.lines.flatMap((l) => l.tokens).every((t) => t.role === 'normal')).toBe(true);
  });

  it('com destaque ligado, palavras de ligação ficam "menores" (hierarquia)', () => {
    const c = composeLyric(['Grande é o Senhor'], ON);
    const roles = Object.fromEntries(c.lines.flatMap((l) => l.tokens.filter((t) => t.word).map((t) => [t.text, t.role])));
    expect(roles).toMatchObject({ Grande: 'normal', é: 'minor', o: 'minor', Senhor: 'emphasis' });
  });
});

describe('distribuição e layouts (seções 6.3 a 6.5)', () => {
  it('exemplo do prompt: duas linhas equilibradas, sem terminar linha em "à"', () => {
    expect(texts(composeLyric(['Mesmo em meio à tempestade eu permanecerei firme.'], DEFAULT_TYPOGRAPHY))).toEqual([
      'Mesmo em meio à tempestade',
      'eu permanecerei firme.',
    ]);
  });

  it('nenhuma linha (exceto a última) termina em palavra de ligação, nas letras do simulador', () => {
    for (const lines of ALL) {
      const c = composeLyric(lines, DEFAULT_TYPOGRAPHY);
      if (c.layout !== 'centered') continue;
      const a = analyze(lines);
      void a;
      c.lines.slice(0, -1).forEach((l) => {
        const words = l.tokens.filter((t) => t.word);
        const last = words.at(-1);
        if (!last) return;
        const core = last.text.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').toLocaleLowerCase('pt-BR');
        expect(['a', 'o', 'de', 'em', 'à', 'ao', 'do', 'da', 'no', 'na'], `${JSON.stringify(lines)} → ${lineText(l)}`).not.toContain(core);
      });
    }
  });

  it('uma palavra: isolada; até 3 palavras curtas: uma linha só', () => {
    expect(composeLyric(['Aleluia'], DEFAULT_TYPOGRAPHY).layout).toBe('isolated');
    const c = composeLyric(['Santo, santo, santo'], DEFAULT_TYPOGRAPHY);
    expect(c.layout).toBe('minimal');
    expect(c.lines).toHaveLength(1);
  });

  it('frase em destaque: quebra exatamente na vírgula interna', () => {
    const c = composeLyric(['Quando a manhã desperta o céu, teu nome eu vou cantar'], DEFAULT_TYPOGRAPHY);
    expect(c.layout).toBe('phrase');
    expect(texts(c)).toEqual(['Quando a manhã desperta o céu,', 'teu nome eu vou cantar']);
  });

  it('palavra dominante (com destaque ligado): a palavra sozinha numa linha', () => {
    const c = composeLyric(['Tu és fiel, Senhor'], ON);
    expect(c.layout).toBe('dominant');
    expect(texts(c)).toEqual(['Tu és fiel,', 'Senhor']);
  });

  it('linha em branco do original continua separando blocos', () => {
    const c = composeLyric(['Primeiro bloco aqui', '', 'Segundo bloco depois'], DEFAULT_TYPOGRAPHY);
    expect(texts(c)).toContain('');
    expect(texts(c).indexOf('')).toBeGreaterThan(0);
  });

  it('letra longa vira várias linhas, com tamanhos parecidos', () => {
    const words = 'a'.repeat(5).split('').map(() => ({ graphemes: 6, minor: false, endsClause: false }));
    const many = [...words, ...words, ...words];
    const k = lineCountFor(many, 24);
    expect(k).toBeGreaterThan(2);
    const lines = balancedBreaks(many, k);
    const sizes = lines.map((l) => l.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    expect(lines.flat()).toEqual(many.map((_, i) => i));
  });
});

describe('configuração da tipografia', () => {
  it('padrões: redistribuir linhas, destaque desligado, máximo 2', () => {
    const t = normalizeConfig({}).display.typography;
    expect(t).toEqual(DEFAULT_TYPOGRAPHY);
  });

  it('valores inválidos voltam ao padrão; listas são filtradas', () => {
    const t = normalizeConfig({
      display: {
        typography: {
          lineBreaks: 'quebrar',
          emphasis: 'sim',
          maxEmphasis: 99,
          alwaysEmphasize: ['Deus', 3, '', 'x'.repeat(50), '  Jesus  '],
          neverEmphasize: 'tempestade',
        },
      },
    }).display.typography;
    expect(t.lineBreaks).toBe('auto');
    expect(t.emphasis).toBe(false);
    expect(t.maxEmphasis).toBe(3);
    expect(t.alwaysEmphasize).toEqual(['Deus', 'Jesus']);
    expect(t.neverEmphasize).toEqual([]);
  });

  it('a configuração chega à projeção em cada comando e ao painel', async () => {
    const ctx = await createTestApp({ display: { typography: { emphasis: true, maxEmphasis: 1 } } });
    const r = new FakeRenderer(ctx.url);
    try {
      await r.opened;
      await ctx.app.startSimulation();
      await waitFor(() => r.commands.length > 0);
      expect(r.last?.typography?.emphasis).toBe(true);
      expect(r.last?.typography?.maxEmphasis).toBe(1);
      expect(ctx.app.status().typography.emphasis).toBe(true);
    } finally {
      r.close();
      await ctx.app.close();
    }
  });
});

describe('layouts opcionais: assimétrico e em blocos (seção 6.5)', () => {
  const EX: TypographySettings = { ...DEFAULT_TYPOGRAPHY, extraLayouts: ['asymmetric', 'blocks'] };

  it('desligados por padrão: nenhum slide sai assimétrico ou em blocos', () => {
    for (const lines of ALL) expect(['asymmetric', 'blocks']).not.toContain(composeLyric(lines, DEFAULT_TYPOGRAPHY).layout);
  });

  it('em blocos: slide curto vira pilha de linhas curtas, todas ampliadas', () => {
    const c = composeLyric(['Aleluia, aleluia, glória ao Rei'], EX);
    expect(c.layout).toBe('blocks');
    expect(texts(c)).toEqual(['Aleluia, aleluia,', 'glória ao Rei']);
    expect(c.lines.every((l) => l.fill === true)).toBe(true);
    expect(c.lines.every((l) => l.tokens.filter((t) => t.word).length <= 3)).toBe(true);
  });

  it('assimétrico: linhas de tamanhos bem diferentes, alternando esquerda e direita', () => {
    const c = composeLyric(['Santo, santo,', 'santo és, Senhor,', 'toda a terra canta o teu louvor'], { ...EX, extraLayouts: ['asymmetric'] });
    expect(c.layout).toBe('asymmetric');
    expect(c.lines.map((l) => l.align)).toEqual(['start', 'end', 'start']);
  });

  it('linhas de tamanho parecido continuam centralizadas', () => {
    const c = composeLyric(['Nas águas calmas do coração', 'encontro paz e direção'], { ...EX, extraLayouts: ['asymmetric'] });
    expect(c.layout).toBe('centered');
    expect(c.lines.every((l) => l.align === undefined)).toBe(true);
  });

  it('integridade com os layouts opcionais ligados, em todas as letras', () => {
    for (const lines of ALL) {
      for (const s of [EX, { ...EX, emphasis: true }]) expect(sameWords(composeLyric(lines, s), lines), JSON.stringify(lines)).toBe(true);
    }
  });

  it('configuração aceita só os nomes conhecidos', () => {
    const t = normalizeConfig({ display: { typography: { extraLayouts: ['blocks', 'diagonal', 'asymmetric', 7] } } }).display.typography;
    expect(t.extraLayouts).toEqual(['blocks', 'asymmetric']);
  });
});
