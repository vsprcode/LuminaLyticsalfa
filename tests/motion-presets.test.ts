import { describe, expect, it } from 'vitest';
import {
  AUTO_ENTRY_POOL,
  DEFAULT_ENTRY_PRESET,
  ENTRY_PRESET_NAMES,
  EXIT_PRESET_NAMES,
  chooseEntryPreset,
  entryPreset,
  exitPreset,
} from '../src/engines/motion/presets.ts';

describe('presets de entrada', () => {
  it('todo preset de entrada começa invisível e termina visível', () => {
    for (const name of ENTRY_PRESET_NAMES) {
      const p = entryPreset(name, 20);
      expect(p.from.autoAlpha, name).toBe(0);
      expect(p.to.autoAlpha, name).toBe(1);
    }
  });

  it('o padrão reproduz exatamente a entrada da Fase 1 (sobe e aparece)', () => {
    const p = entryPreset(DEFAULT_ENTRY_PRESET, 24);
    expect(DEFAULT_ENTRY_PRESET).toBe('slide-up');
    expect(p.from).toEqual({ autoAlpha: 0, y: 24 });
    expect(p.to).toEqual({ autoAlpha: 1, y: 0, ease: 'power2.out' });
    expect(p.heavy).toBe(false);
  });

  it('movimento reduzido (deslocamento 0) não move a linha', () => {
    for (const name of ENTRY_PRESET_NAMES) {
      const p = entryPreset(name, 0);
      for (const key of ['x', 'y'] as const) {
        if (key in p.from) expect(p.from[key], name).toBe(0);
      }
    }
  });

  it('slides em sentidos opostos partem de lados opostos', () => {
    expect(entryPreset('slide-down', 10).from.y).toBe(-10);
    expect(entryPreset('slide-right', 10).from.x).toBe(-10);
    expect(entryPreset('slide-left', 10).from.x).toBe(10);
  });

  it('só blur e espaçamento (tracking) são pesados, e ficam fora da rotação automática', () => {
    const heavy = ['blur-reveal', 'tracking-in'];
    for (const name of heavy) {
      expect(entryPreset(name, 10).heavy, name).toBe(true);
      expect(AUTO_ENTRY_POOL).not.toContain(name);
    }
    for (const name of ENTRY_PRESET_NAMES.filter((n) => !heavy.includes(n))) {
      expect(entryPreset(name, 10).heavy, name).toBe(false);
    }
  });

  it('nome desconhecido falha de forma explícita', () => {
    expect(() => entryPreset('nao-existe', 10)).toThrow(/desconhecido/);
  });
});

describe('presets de saída', () => {
  it('todo preset de saída termina invisível', () => {
    for (const name of EXIT_PRESET_NAMES) {
      expect(exitPreset(name, 10).to.autoAlpha, name).toBe(0);
    }
  });

  it('nome desconhecido falha de forma explícita', () => {
    expect(() => exitPreset('nao-existe', 10)).toThrow(/desconhecido/);
  });
});

describe('rotação automática', () => {
  it('nunca repete o preset anterior quando há alternativas', () => {
    let previous: string | null = null;
    for (let words = 1; words <= 60; words++) {
      const next = chooseEntryPreset(previous, { lines: 2, words });
      expect(next).not.toBe(previous);
      expect(AUTO_ENTRY_POOL).toContain(next);
      previous = next;
    }
  });

  it('é determinística: mesma forma, mesma escolha', () => {
    expect(chooseEntryPreset(null, { lines: 3, words: 9 })).toBe(chooseEntryPreset(null, { lines: 3, words: 9 }));
  });

  it('usa o pool que for passado', () => {
    expect(chooseEntryPreset(null, { lines: 1, words: 1 }, ['fade'])).toBe('fade');
    expect(() => chooseEntryPreset(null, { lines: 1, words: 1 }, [])).toThrow(/vazio/);
  });
});
