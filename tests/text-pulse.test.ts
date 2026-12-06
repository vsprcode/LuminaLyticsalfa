import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_AUDIO, normalizeAudio, TEXT_PULSE_MAX } from '../src/engines/audio/settings.ts';
import { computeReactions } from '../src/engines/audio/reactions.ts';
import type { AudioState } from '../src/engines/audio/beats.ts';
import { control, createTestApp, ROOT } from './helpers.ts';

const beat = (pulse: number): AudioState =>
  ({ active: true, beat: pulse > 0.9, pulse, bass: 0.5, mid: 0.3, treble: 0.2, level: 0.5, highEnergy: false, dynamics: 'estavel', drive: pulse, bpm: 120 }) as unknown as AudioState;

describe('pulso da letra (ideia do operador, 01/12)', () => {
  it('padrão: ligado e bem mínimo (até ~1,4% na batida mais forte)', () => {
    expect(DEFAULT_AUDIO.textPulse).toEqual({ enabled: true, amount: 0.35 });
    expect(TEXT_PULSE_MAX * DEFAULT_AUDIO.textPulse.amount).toBeCloseTo(0.014, 3);
    expect(TEXT_PULSE_MAX).toBeLessThanOrEqual(0.04); // nunca mais que 4%
  });

  it('normaliza: quantidade de 0 a 1', () => {
    expect(normalizeAudio({ textPulse: { amount: 5 } }).textPulse.amount).toBe(1);
    expect(normalizeAudio({ textPulse: { amount: -1, enabled: false } }).textPulse).toEqual({ enabled: false, amount: 0 });
  });

  it('segue a batida do foco; desligado ou sem áudio reativo = parado', () => {
    const on = { ...DEFAULT_AUDIO, enabled: true };
    expect(computeReactions(beat(1), on).text).toBeCloseTo(0.35, 5);
    expect(computeReactions(beat(0), on).text).toBe(0);
    expect(computeReactions(beat(1), { ...on, textPulse: { enabled: false, amount: 1 } }).text).toBe(0);
    expect(computeReactions(beat(1), { ...on, enabled: false }).text).toBe(0);
    // nunca passa da quantidade escolhida, mesmo com intensidade máxima
    expect(computeReactions(beat(1), { ...on, intensity: 2 }).text).toBeLessThanOrEqual(0.35);
  });

  it('telão: só transform na estrofe; nada durante a entrada, na emergência, com efeitos pausados ou "reduzir movimento"', () => {
    const main = readFileSync(resolve(ROOT, 'src/renderer/main.ts'), 'utf8');
    const css = readFileSync(resolve(ROOT, 'src/renderer/style.css'), 'utf8');
    expect(main).toContain('const off = entering || live.emergency || live.paused || reducedMotionQuery.matches;');
    expect(css).toContain('transform: scale(var(--text-pulse, 1));');
  });

  describe('painel', () => {
    let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
    afterEach(async () => {
      await ctx?.app.close();
      ctx = null;
    });
    it('liga/desliga e ajusta a força sem mexer no resto', async () => {
      ctx = await createTestApp();
      expect((await control(ctx.url, 'audio/settings', { textPulse: { enabled: false } })).status).toBeLessThan(300);
      expect(ctx.app.status().audio.settings.textPulse).toEqual({ enabled: false, amount: 0.35 });
      expect((await control(ctx.url, 'audio/settings', { textPulse: { amount: 0.2 } })).status).toBeLessThan(300);
      expect(ctx.app.status().audio.settings.textPulse).toEqual({ enabled: false, amount: 0.2 });
    });
  });
});
