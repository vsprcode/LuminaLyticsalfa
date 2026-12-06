import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lengthFactor, planEndMs, planEntry } from '../src/engines/motion/plan.ts';
import { AUTO_ENTRY_POOL, ENTRY_PRESET_NAMES, entryPreset, exitPreset, matchExitPreset } from '../src/engines/motion/presets.ts';
import { normalizeConfig } from '../src/server/config.ts';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';

describe('plano por item (propriedades independentes)', () => {
  const preset = entryPreset('slide-up', 20);

  it('um item por texto, com atrasos crescentes e cópias independentes das propriedades', () => {
    const plan = planEntry(['Mesmo', 'em', 'tempestade'], preset, { durationMs: 400, stepMs: 30, varyByLength: false });
    expect(plan.map((p) => p.delayMs)).toEqual([0, 30, 60]);
    expect(plan.map((p) => p.durationMs)).toEqual([400, 400, 400]);
    (plan[0]?.from as Record<string, unknown>).y = 999;
    expect(plan[1]?.from.y).toBe(20);
    expect(preset.from.y).toBe(20);
  });

  it('com variação por tamanho, palavra longa dura mais que palavra curta', () => {
    const plan = planEntry(['em', 'permanecerei'], preset, { durationMs: 400, stepMs: 0, varyByLength: true });
    expect(plan[1]!.durationMs).toBeGreaterThan(plan[0]!.durationMs);
  });

  it('a variação fica entre 85% e 125% e conta letras como o olho vê', () => {
    expect(lengthFactor('a')).toBeGreaterThanOrEqual(0.85);
    expect(lengthFactor('inconstitucionalissimamente')).toBe(1.25);
    expect(lengthFactor('é')).toBe(lengthFactor('é'));
  });

  it('o fim do plano é o maior atraso + duração', () => {
    const plan = planEntry(['a', 'b', 'c'], preset, { durationMs: 300, stepMs: 50, varyByLength: false });
    expect(planEndMs(plan)).toBe(400);
    expect(planEndMs([])).toBe(0);
  });
});

describe('intensidade dos efeitos', () => {
  it('intensidade 1 é o comportamento já aprovado', () => {
    expect(entryPreset('slide-up', 20, 1).from).toEqual({ autoAlpha: 0, y: 20 });
    expect(entryPreset('scale-in', 20, 1).from.scale).toBe(0.92);
    expect(entryPreset('zoom-in', 20, 1).from.scale).toBe(0.7);
  });

  it('intensidade 0: nada se move, escala ou desfoca; só a opacidade muda', () => {
    for (const name of ENTRY_PRESET_NAMES) {
      const { from, to } = entryPreset(name, 20, 0);
      expect(from.autoAlpha, name).toBe(0);
      expect(to.autoAlpha, name).toBe(1);
      if ('x' in from) expect(from.x, name).toBe(0);
      if ('y' in from) expect(from.y, name).toBe(0);
      if ('scale' in from) expect(from.scale, name).toBe(1);
      if ('filter' in from) expect(from.filter, name).toBe('blur(0px)');
      if ('letterSpacing' in from) expect(from.letterSpacing, name).toBe('0em');
    }
  });

  it('intensidade 2 amplia o efeito, sem escala negativa', () => {
    expect(entryPreset('slide-up', 20, 2).from.y).toBe(40);
    expect(entryPreset('zoom-in', 20, 2).from.scale).toBe(0.4);
    expect(entryPreset('zoom-in', 20, 10).from.scale).toBe(0.1);
    expect(exitPreset('slide-out', 20, 2).to.y).toBe(-40);
  });
});

describe('transição tipográfica (tracking-in)', () => {
  it('o espaçamento começa apertado e abre até o normal (nunca mais largo)', () => {
    const p = entryPreset('tracking-in', 20);
    expect(p.from.letterSpacing).toBe('-0.08em');
    expect(p.to.letterSpacing).toBe('0em');
  });

  it('é pesada, fica fora da rotação automática e sai em fade', () => {
    expect(entryPreset('tracking-in', 20).heavy).toBe(true);
    expect(AUTO_ENTRY_POOL).not.toContain('tracking-in');
    expect(matchExitPreset('tracking-in')).toBe('fade-out');
  });
});

describe('configuração de sobreposição e intensidade', () => {
  it('padrões preservam o comportamento aprovado', () => {
    const a = normalizeConfig({}).display.animation;
    expect(a.overlap).toBe(1);
    expect(a.intensity).toBe(1);
    expect(a.varyByLength).toBe(true);
  });

  it('frações não são arredondadas e são limitadas', () => {
    const a = normalizeConfig({ display: { animation: { overlap: 0.5, intensity: 1.4 } } }).display.animation;
    expect(a.overlap).toBe(0.5);
    expect(a.intensity).toBe(1.4);
    const b = normalizeConfig({ display: { animation: { overlap: 7, intensity: -3, varyByLength: 'sim' } } }).display
      .animation;
    expect(b.overlap).toBe(1);
    expect(b.intensity).toBe(0);
    expect(b.varyByLength).toBe(true);
  });
});

describe('Reanimar letra (painel → servidor → projeção)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let renderer: FakeRenderer;

  beforeEach(async () => {
    ctx = await createTestApp();
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
  });

  afterEach(async () => {
    renderer.close();
    await ctx.app.close();
  });

  it('a projeção recebe o pedido de reanimar', async () => {
    const res = await control(ctx.url, 'motion/replay');
    expect(res.status).toBeLessThan(300);
    await waitFor(() => renderer.messages.some((m) => m.type === 'reanimate'));
  });

  it('pedido de outra origem é recusado (proteção contra CSRF)', async () => {
    const res = await control(ctx.url, 'motion/replay', {}, 'http://evil.example');
    expect(res.status).toBe(403);
    expect(renderer.messages.some((m) => m.type === 'reanimate')).toBe(false);
  });
});
