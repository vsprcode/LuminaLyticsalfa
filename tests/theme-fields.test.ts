import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deletePath, formatValue, getPath, isLookField, roundToStep, setPath, TABS, THEME_FIELDS, type RangeField } from '../src/engines/themes/fields.ts';
import { validateTheme } from '../src/engines/themes/schema.ts';
import { BUILTIN_BACKGROUNDS, DEFAULT_LOOK, normalizeLook } from '../src/engines/graphics/backgrounds.ts';
import { ROOT } from './helpers.ts';

const base = (): Record<string, unknown> => JSON.parse(readFileSync(resolve(ROOT, 'themes/temas/orbita.json'), 'utf8')) as Record<string, unknown>;

/** Valor efetivo depois da validação (tema) ou da normalização do fundo (look). */
function effective(fieldPath: string[], value: unknown): { ok: boolean; value: unknown; errors: string[] } {
  const raw = setPath(base(), fieldPath, value);
  const r = validateTheme(raw);
  if (!r.ok || !r.theme) return { ok: false, value: undefined, errors: r.errors };
  if (fieldPath[0] === 'graphics' && fieldPath[1] === 'look') {
    const look = normalizeLook(r.theme.graphics.look, DEFAULT_LOOK);
    return { ok: true, value: getPath(look, fieldPath.slice(2)), errors: [] };
  }
  return { ok: true, value: getPath(r.theme, fieldPath), errors: [] };
}

describe('editor visual: lista de campos (Fase 7, etapa C)', () => {
  it('toda aba tem campos e todo campo está numa aba conhecida', () => {
    const ids = TABS.map((t) => t.id);
    for (const f of THEME_FIELDS) expect(ids).toContain(f.tab);
    for (const t of ids) expect(THEME_FIELDS.some((f) => f.tab === t)).toBe(true);
  });

  it('cobre o que a seção 10.3 pede (cores, fontes, tamanhos, espaçamento, fundo, partículas, luz, animação, intensidade)', () => {
    const paths = THEME_FIELDS.map((f) => f.path.join('.'));
    for (const p of ['colors.text', 'typography.fontFamily', 'typography.fontScale', 'typography.letterSpacing', 'graphics.background', 'graphics.look.particles.enabled', 'graphics.look.lighting.radial', 'motion.entry', 'graphics.intensity', 'motion.intensity']) {
      expect(paths).toContain(p);
    }
  });

  it('faixas: o mínimo e o máximo de cada controle são aceitos e chegam ao motor sem corte', () => {
    for (const f of THEME_FIELDS.filter((x): x is RangeField => x.kind === 'range')) {
      for (const v of [f.min, f.max, roundToStep((f.min + f.max) / 2, f.step)]) {
        const r = effective(f.path, v);
        expect(r.ok, `${f.path.join('.')} = ${v}: ${r.errors.join('; ')}`).toBe(true);
        expect(r.value, `${f.path.join('.')} = ${v}`).toBeCloseTo(f.path[1] === 'fontWeight' ? Math.round(v / 100) * 100 : v, 6);
      }
    }
  });

  it('faixas: fora do controle, o tema recusa (campos do tema) ou o motor corta (ajustes do fundo)', () => {
    for (const f of THEME_FIELDS.filter((x): x is RangeField => x.kind === 'range')) {
      const over = f.max + Math.max(f.step, Math.abs(f.max) * 0.5, 1);
      const r = effective(f.path, over);
      if (isLookField(f)) expect(r.value, f.path.join('.')).toBeLessThanOrEqual(f.max);
      else expect(r.ok, f.path.join('.')).toBe(false);
    }
  });

  it('listas: toda opção do controle é aceita e mantida', () => {
    for (const f of THEME_FIELDS) {
      if (f.kind !== 'select') continue;
      const options = f.options === 'backgrounds' ? BUILTIN_BACKGROUNDS.map((b) => ({ value: b.id })) : f.options;
      for (const o of options) {
        const r = effective(f.path, o.value);
        expect(r.ok, `${f.path.join('.')} = ${o.value}: ${r.errors.join('; ')}`).toBe(true);
        expect(r.value).toBe(o.value);
      }
    }
  });

  it('cores, liga/desliga e layouts chegam como escolhidos', () => {
    for (const f of THEME_FIELDS) {
      if (f.kind === 'color') expect(effective(f.path, '#12ab34').value, f.path.join('.')).toBe('#12ab34');
      if (f.kind === 'toggle') {
        expect(effective(f.path, false).value, f.path.join('.')).toBe(false);
        expect(effective(f.path, true).value, f.path.join('.')).toBe(true);
      }
      if (f.kind === 'flag') expect(effective(f.path, [f.item]).value).toEqual([f.item]);
    }
  });
});

describe('editor visual: gravar e voltar ("↺")', () => {
  it('gravar cria os níveis que faltam sem alterar o original', () => {
    const o = { colors: { text: '#fff' } };
    const n = setPath(o, ['graphics', 'look', 'lighting', 'radial'], 0.2);
    expect(getPath(n, ['graphics', 'look', 'lighting', 'radial'])).toBe(0.2);
    expect(o).toEqual({ colors: { text: '#fff' } });
  });

  it('"↺" num ajuste do fundo apaga só o ajuste (volta ao valor do fundo de partida)', () => {
    const o = { graphics: { background: 'violeta', look: { lighting: { radial: 0.2 } } } };
    expect(deletePath(o, ['graphics', 'look', 'lighting', 'radial'])).toEqual({ graphics: { background: 'violeta', look: {} } });
    const theme = setPath(base(), ['graphics', 'look', 'lighting', 'radial'], 0.3);
    const back = deletePath(theme, ['graphics', 'look', 'lighting', 'radial']);
    expect(validateTheme(back).ok).toBe(true);
  });

  it('"↺" num campo do tema volta ao padrão da validação', () => {
    const back = deletePath(base(), ['typography', 'fontScale']);
    expect(validateTheme(back).theme?.typography.fontScale).toBe(1);
  });

  it('valores sem lixo de arredondamento e com texto legível', () => {
    expect(roundToStep(0.1 + 0.2, 0.05)).toBe(0.3);
    expect(roundToStep(0.333, 0.01)).toBe(0.33);
    const pct = THEME_FIELDS.find((f): f is RangeField => f.kind === 'range' && f.format === 'pct')!;
    expect(formatValue(pct, 0.25)).toBe('25%');
  });
});
