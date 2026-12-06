import { describe, expect, it } from 'vitest';
import { countWords, joinTokens, staggerStepMs, tokenizeLine } from '../src/engines/motion/tokens.ts';
import { DEFAULT_ENTRY_PRESET, isEntryPresetSetting, resolveEntryPreset, AUTO_ENTRY_POOL } from '../src/engines/motion/presets.ts';
import { normalizeConfig } from '../src/server/config.ts';

const SAMPLES = [
  'Mesmo em meio à tempestade eu permanecerei firme.',
  'Aclame ao Senhor, toda a terra!',
  'Ó  Deus,   tu és   santo',
  '  espaços nas pontas  ',
  'Aleluia… Hosana! (2x)',
  'Ç ã õ é ü — “aspas” ‘simples’',
  'tab\tentre palavras',
  'espaço inseparável',
  'Jesus 🙏 é o Rei',
  'palavra',
  '',
  '   ',
];

describe('divisão em palavras: integridade da letra', () => {
  it('juntar os pedaços devolve exatamente a linha original', () => {
    for (const line of SAMPLES) expect(joinTokens(tokenizeLine(line)), JSON.stringify(line)).toBe(line);
  });

  it('pontuação fica grudada na palavra', () => {
    const words = tokenizeLine('Aclame ao Senhor, toda a terra!').filter((t) => t.word).map((t) => t.text);
    expect(words).toEqual(['Aclame', 'ao', 'Senhor,', 'toda', 'a', 'terra!']);
  });

  it('espaços múltiplos são preservados como um único pedaço de espaço', () => {
    expect(tokenizeLine('Ó  Deus')).toEqual([
      { text: 'Ó', word: true },
      { text: '  ', word: false },
      { text: 'Deus', word: true },
    ]);
  });

  it('nenhum pedaço de palavra contém espaço, e nenhum pedaço de espaço contém letra', () => {
    for (const line of SAMPLES) {
      for (const t of tokenizeLine(line)) {
        if (t.word) expect(/\s/u.test(t.text)).toBe(false);
        else expect(/^\s+$/u.test(t.text)).toBe(true);
      }
    }
  });

  it('linha vazia não gera pedaços; só espaços gera um pedaço de espaço', () => {
    expect(tokenizeLine('')).toEqual([]);
    expect(tokenizeLine('   ')).toEqual([{ text: '   ', word: false }]);
  });

  it('conta palavras de várias linhas', () => {
    expect(countWords(['Aclame ao Senhor', '', 'toda a terra!'])).toBe(6);
  });
});

describe('espalhamento da entrada', () => {
  it('poucos itens usam o atraso configurado', () => {
    expect(staggerStepMs(5, 35, 900)).toBe(35);
  });

  it('muitos itens são comprimidos para não passar do teto', () => {
    const step = staggerStepMs(61, 35, 900);
    expect(step * 60).toBeLessThanOrEqual(900);
  });

  it('um item ou atraso zero não espalham', () => {
    expect(staggerStepMs(1, 35, 900)).toBe(0);
    expect(staggerStepMs(10, 0, 900)).toBe(0);
  });
});

describe('preset configurado', () => {
  it('aceita nomes válidos e "auto"; recusa o resto', () => {
    expect(isEntryPresetSetting('fade')).toBe(true);
    expect(isEntryPresetSetting('auto')).toBe(true);
    expect(isEntryPresetSetting('explodir')).toBe(false);
  });

  it('nome válido é usado como está; inválido cai no padrão', () => {
    expect(resolveEntryPreset('zoom-in', null, { lines: 1, words: 1 })).toBe('zoom-in');
    expect(resolveEntryPreset('explodir', null, { lines: 1, words: 1 })).toBe(DEFAULT_ENTRY_PRESET);
  });

  it('"auto" alterna sem repetir o anterior', () => {
    const first = resolveEntryPreset('auto', null, { lines: 2, words: 8 });
    const second = resolveEntryPreset('auto', first, { lines: 2, words: 8 });
    expect(AUTO_ENTRY_POOL).toContain(first);
    expect(second).not.toBe(first);
  });
});

describe('configuração da animação', () => {
  it('sem nada configurado: por palavra, com rotação automática (seção 5.4 do prompt)', () => {
    const a = normalizeConfig({}).display.animation;
    expect(a.preset).toBe('auto');
    expect(a.granularity).toBe('word');
  });

  it('aceita voltar ao visual da Fase 1 (por linha, sempre subindo)', () => {
    const a = normalizeConfig({ display: { animation: { preset: 'slide-up', granularity: 'line' } } }).display.animation;
    expect(a.preset).toBe('slide-up');
    expect(a.granularity).toBe('line');
  });

  it('valores inválidos voltam ao padrão', () => {
    const a = normalizeConfig({ display: { animation: { preset: '<script>', granularity: 'letra', wordStaggerMs: -5 } } })
      .display.animation;
    expect(a.preset).toBe('auto');
    expect(a.granularity).toBe('word');
    expect(a.wordStaggerMs).toBe(0);
  });
});
