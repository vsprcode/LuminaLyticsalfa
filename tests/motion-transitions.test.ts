import { describe, expect, it } from 'vitest';
import {
  AUTO_ENTRY_POOL,
  ENTRY_PRESET_NAMES,
  EXIT_PRESET_NAMES,
  entryPreset,
  exitPreset,
  isExitPresetSetting,
  matchExitPreset,
  resolveExitPreset,
} from '../src/engines/motion/presets.ts';
import { MAX_CHAR_TARGETS, countGraphemes, splitGraphemes } from '../src/engines/motion/tokens.ts';
import { normalizeConfig } from '../src/server/config.ts';

describe('saída acompanhando a entrada (transição direcional)', () => {
  it('toda entrada tem uma saída correspondente válida', () => {
    for (const name of ENTRY_PRESET_NAMES) expect(EXIT_PRESET_NAMES).toContain(matchExitPreset(name));
  });

  it('a antiga sai no mesmo sentido em que a nova se move', () => {
    // A nova sobe (vem de baixo): a antiga sai por cima.
    expect(entryPreset('slide-up', 10).from.y).toBe(10);
    expect(exitPreset(matchExitPreset('slide-up'), 10).to.y).toBe(-10);
    // A nova desce: a antiga sai por baixo.
    expect(exitPreset(matchExitPreset('slide-down'), 10).to.y).toBe(10);
    // A nova vai para a esquerda (vem da direita): a antiga sai pela esquerda.
    expect(entryPreset('slide-left', 10).from.x).toBe(10);
    expect(exitPreset(matchExitPreset('slide-left'), 10).to.x).toBe(-10);
    // A nova vai para a direita: a antiga sai pela direita.
    expect(exitPreset(matchExitPreset('slide-right'), 10).to.x).toBe(10);
  });

  it('a rotação automática nunca leva a uma saída pesada', () => {
    for (const name of AUTO_ENTRY_POOL) expect(exitPreset(matchExitPreset(name), 10).heavy, name).toBe(false);
  });

  it('tela vazia (sem letra nova) sai em fade', () => {
    expect(resolveExitPreset('match', null)).toBe('fade-out');
  });

  it('saída fixa configurada é respeitada; inválida cai no fade', () => {
    expect(resolveExitPreset('dissolve', 'slide-up')).toBe('dissolve');
    expect(resolveExitPreset('sumir', 'slide-up')).toBe('fade-out');
    expect(isExitPresetSetting('match')).toBe(true);
    expect(isExitPresetSetting('sumir')).toBe(false);
  });

  it('movimento reduzido: nenhuma saída desloca a letra', () => {
    for (const name of EXIT_PRESET_NAMES) {
      const to = exitPreset(name, 0).to;
      for (const key of ['x', 'y'] as const) if (key in to) expect(to[key], name).toBe(0);
    }
  });

  it('a máscara revela por clip-path e termina sem corte', () => {
    const p = entryPreset('mask-reveal', 10);
    expect(p.from.clipPath).toBe('inset(0% 100% 0% 0%)');
    expect(p.to.clipPath).toBe('inset(0% 0% 0% 0%)');
    expect(p.heavy).toBe(false);
  });
});

describe('divisão por caractere (grafemas): integridade da letra', () => {
  const WORDS = ['tempestade', 'à', 'Ç', 'é', 'ação!', 'família👨‍👩‍👧', '🇧🇷', '🙏🏽', '“firme”', 'x'];

  it('juntar os caracteres devolve exatamente a palavra original', () => {
    for (const w of WORDS) expect(splitGraphemes(w).join(''), w).toBe(w);
  });

  it('acento combinado, emoji composto e bandeira ficam inteiros', () => {
    expect(splitGraphemes('é')).toEqual(['é']);
    expect(splitGraphemes('🇧🇷')).toEqual(['🇧🇷']);
    expect(splitGraphemes('👨‍👩‍👧')).toEqual(['👨‍👩‍👧']);
    expect(splitGraphemes('🙏🏽')).toEqual(['🙏🏽']);
    expect(splitGraphemes('ação')).toEqual(['a', 'ç', 'ã', 'o']);
  });

  it('conta só os caracteres das palavras (espaços não contam)', () => {
    expect(countGraphemes(['Ó  Deus', '', 'é 🇧🇷'])).toBe(7);
  });

  it('existe um teto de caracteres para o modo por caractere', () => {
    expect(MAX_CHAR_TARGETS).toBeGreaterThan(50);
    expect(MAX_CHAR_TARGETS).toBeLessThanOrEqual(500);
  });
});

describe('configuração de saída e transição', () => {
  it('padrões: saída acompanha a entrada, transição sobreposta', () => {
    const a = normalizeConfig({}).display.animation;
    expect(a.exitPreset).toBe('match');
    expect(a.transition).toBe('overlap');
    expect(a.charStaggerMs).toBe(18);
  });

  it('aceita modo por caractere, transição sequencial e saída fixa', () => {
    const a = normalizeConfig({
      display: { animation: { granularity: 'char', transition: 'sequential', exitPreset: 'dissolve' } },
    }).display.animation;
    expect(a.granularity).toBe('char');
    expect(a.transition).toBe('sequential');
    expect(a.exitPreset).toBe('dissolve');
  });

  it('valores inválidos voltam ao padrão', () => {
    const a = normalizeConfig({ display: { animation: { transition: 'pulo', exitPreset: 'x', granularity: 1 } } })
      .display.animation;
    expect(a.transition).toBe('overlap');
    expect(a.exitPreset).toBe('match');
    expect(a.granularity).toBe('word');
  });
});
