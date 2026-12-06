import { afterEach, describe, expect, it } from 'vitest';
import {
  applyAnimationControl,
  AUTO_ENTRY_POOL,
  DEFAULT_ANIMATION_CONTROL,
  effectivePool,
  normalizeAnimationControl,
  pickSongPreset,
  resolveEntryPreset,
} from '../src/engines/motion/presets.ts';
import type { AnimationSettings } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, sleep, waitFor } from './helpers.ts';

const THEME: AnimationSettings = {
  durationMs: 400, staggerMs: 60, exitMs: 160, preset: 'auto', granularity: 'word', wordStaggerMs: 40, charStaggerMs: 18,
  maxSpreadMs: 900, exitPreset: 'match', transition: 'overlap', overlap: 1, intensity: 1, varyByLength: true,
};

describe('gerenciamento de animações (Fase 7, etapa D) — regras', () => {
  it('padrão: a animação do tema, sem mudanças', () => {
    const a = applyAnimationControl(THEME, DEFAULT_ANIMATION_CONTROL, null);
    expect(a).toMatchObject({ preset: 'auto', durationMs: 400, intensity: 1, enabled: true });
    expect(a.autoPool).toEqual([...AUTO_ENTRY_POOL]);
  });

  it('normaliza: faixas, rotação e só animações conhecidas no sorteio', () => {
    const c = normalizeAnimationControl({ speed: 9, intensity: -1, rotation: 'x', pool: ['fade', 'nada', 'fade', 'zoom-in'], entry: 'explodir' });
    expect(c).toMatchObject({ speed: 2, intensity: 0, rotation: 'verso', pool: ['fade', 'zoom-in'], entry: 'tema' });
  });

  it('escolha por cima do tema, velocidade e intensidade como multiplicadores', () => {
    const a = applyAnimationControl({ ...THEME, intensity: 1.5 }, { ...DEFAULT_ANIMATION_CONTROL, entry: 'zoom-in', speed: 2, intensity: 2 }, null);
    expect(a.preset).toBe('zoom-in');
    expect(a.durationMs).toBe(200); // 2× mais rápido
    expect(a.exitMs).toBe(80);
    expect(a.intensity).toBe(2); // 1,5 × 2 = 3 → teto 2
  });

  it('letra sem animação', () => {
    expect(applyAnimationControl(THEME, { ...DEFAULT_ANIMATION_CONTROL, animate: false }, null).enabled).toBe(false);
  });

  it('evitar efeitos pesados: troca desfoque e espaçamento por versões leves e tira do sorteio', () => {
    const c = { ...DEFAULT_ANIMATION_CONTROL, entry: 'blur-reveal', avoidHeavy: true, pool: ['tracking-in', 'fade'] };
    const a = applyAnimationControl({ ...THEME, exitPreset: 'blur-out' }, c, null);
    expect(a.preset).toBe('fade');
    expect(a.exitPreset).toBe('fade-out');
    expect(a.autoPool).toEqual(['fade']);
    expect(effectivePool({ ...c, pool: ['tracking-in'] })).not.toContain('tracking-in');
  });

  it('rotação a cada verso usa só a lista escolhida', () => {
    const pool = ['fade', 'zoom-in'];
    for (let w = 1; w < 30; w++) expect(pool).toContain(resolveEntryPreset('auto', null, { lines: 2, words: w }, pool));
    // lista vazia ou inválida → lista padrão
    expect(AUTO_ENTRY_POOL).toContain(resolveEntryPreset('auto', null, { lines: 2, words: 7 }, ['nada']));
  });

  it('rotação a cada música: a animação sorteada vale só quando a escolha é automática', () => {
    const c = { ...DEFAULT_ANIMATION_CONTROL, rotation: 'musica' as const };
    expect(applyAnimationControl(THEME, c, 'scale-in').preset).toBe('scale-in');
    expect(applyAnimationControl({ ...THEME, preset: 'fade' }, c, 'scale-in').preset).toBe('fade');
    // sorteio não repete a da música anterior
    for (let i = 0; i < 20; i++) expect(pickSongPreset(['fade', 'zoom-in'], 'fade', () => i / 20)).toBe('zoom-in');
  });
});

describe('gerenciamento de animações — servidor', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  let r: FakeRenderer | null = null;
  afterEach(async () => {
    r?.close();
    await ctx?.app.close();
    ctx = null;
    r = null;
  });

  it('a escolha vai para o telão na próxima letra; pedido inválido é recusado', async () => {
    ctx = await createTestApp();
    r = new FakeRenderer(ctx.url);
    await r.opened;
    expect((await control(ctx.url, 'animation/control', { entry: 'zoom-in', speed: 2 })).status).toBeLessThan(300);
    expect(ctx.app.status().animationControl).toMatchObject({ entry: 'zoom-in', speed: 2 });
    await ctx.app.startSimulation();
    await waitFor(() => r!.commands.some((c) => c.decision.mode === 'text'));
    const cmd = r.commands.filter((c) => c.decision.mode === 'text').at(-1)!;
    expect(cmd.animation.preset).toBe('zoom-in');
    expect((await control(ctx.url, 'animation/control', { entry: 'explodir' })).status).toBe(400);
    expect((await control(ctx.url, 'animation/control', {})).status).toBe(400);
    expect((await control(ctx.url, 'animation/try', { preset: 'nada' })).status).toBe(400);
  });

  it('a cada música: a mesma animação em todos os versos da música', async () => {
    ctx = await createTestApp();
    r = new FakeRenderer(ctx.url);
    await r.opened;
    await control(ctx.url, 'animation/control', { entry: 'auto', rotation: 'musica', pool: ['fade', 'zoom-in', 'scale-in'] });
    await ctx.app.startSimulation();
    const mock = ctx.app.sim.mock;
    await waitFor(() => r!.commands.some((c) => c.decision.mode === 'text'));
    for (let i = 0; i < 3; i++) {
      mock.next();
      await sleep(120);
    }
    const presets = new Set(r.commands.filter((c) => c.decision.mode === 'text').map((c) => c.animation.preset));
    expect(presets.size).toBe(1);
    expect(['fade', 'zoom-in', 'scale-in']).toContain([...presets][0]);
  });
});
