import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARTICLES,
  MAX_PARTICLES,
  PARTICLE_FRAGMENT_SHADER,
  PARTICLE_VERTEX_SHADER,
  particleAt,
  particleCount,
  type ParticleSettings,
} from '../src/engines/graphics/particles.ts';
import { BUILTIN_BACKGROUNDS, normalizeParticles } from '../src/engines/graphics/backgrounds.ts';

const FLOOR: ParticleSettings = { ...DEFAULT_PARTICLES, enabled: true };
const DUST = BUILTIN_BACKGROUNDS.find((b) => b.id === 'poeira-dourada')!.particles;

/** Amostra muitas partículas em muitos instantes (mesma conta do shader). */
function sample(settings: ParticleSettings, n = 320, times = 120) {
  const out: ReturnType<typeof particleAt>[] = [];
  for (let k = 0; k < times; k++) for (let id = 0; id < n; id++) out.push(particleAt(id, k * 0.37 + 3, settings));
  return out.filter((p) => p.alpha > 0.02);
}
const mean = (xs: { alpha: number }[]) => xs.reduce((s, p) => s + p.alpha, 0) / Math.max(1, xs.length);

describe('poeira de luz — modo chão', () => {
  const visible = sample(FLOOR);
  const band = (a: number, b: number) => visible.filter((p) => p.y >= a && p.y < b);

  it('mais concentrada no chão e rareando com a altura', () => {
    const b = [band(0, 0.15), band(0.15, 0.3), band(0.3, 0.45), band(0.45, 0.6)].map((x) => x.length);
    expect(b[0]).toBeGreaterThan(b[1]!);
    expect(b[1]).toBeGreaterThan(b[2]!);
    expect(b[2]).toBeGreaterThan(b[3]!);
  });

  it('nada visível acima de maxHeight', () => {
    expect(visible.every((p) => p.y <= FLOOR.maxHeight)).toBe(true);
  });

  it('espalhadas pela largura toda', () => {
    const xs = visible.map((p) => p.x);
    expect(Math.min(...xs)).toBeLessThan(0.05);
    expect(Math.max(...xs)).toBeGreaterThan(0.95);
  });
});

describe('poeira de luz — "Poeira dourada" (horizonte, referência do operador)', () => {
  const visible = sample(DUST, 800);
  const line = DUST.lineY;

  it('concentrada na linha de luz e rareando para cima', () => {
    const near = visible.filter((p) => Math.abs(p.y - line) < 0.05).length;
    const mid = visible.filter((p) => p.y - line >= 0.15 && p.y - line < 0.2).length;
    expect(near).toBeGreaterThan(mid * 4);
    expect(mean(visible.filter((p) => Math.abs(p.y - line) < 0.05))).toBeGreaterThan(mean(visible.filter((p) => p.y - line > 0.15)));
  });

  it('nuvem em elipse: mais no centro, poucas nas pontas, nenhuma colada nas bordas', () => {
    const center = visible.filter((p) => Math.abs(p.x - 0.5) < 0.1).length;
    const sides = visible.filter((p) => Math.abs(p.x - 0.5) > 0.3).length;
    expect(center).toBeGreaterThan(sides * 2);
    expect(visible.every((p) => p.x > 0.05 && p.x < 0.95)).toBe(true);
    // Nas pontas sobem menos que no centro.
    const top = (xs: typeof visible) => Math.max(...xs.map((p) => p.y));
    expect(top(visible.filter((p) => Math.abs(p.x - 0.5) > 0.3))).toBeLessThan(top(visible.filter((p) => Math.abs(p.x - 0.5) < 0.1)));
  });

  it('a maioria sobe; algumas descem um pouco abaixo da linha', () => {
    const below = visible.filter((p) => p.y < line - 0.02);
    expect(below.length).toBeGreaterThan(0);
    expect(below.length).toBeLessThan(visible.length * 0.35);
    expect(below.every((p) => p.y > line - 0.15)).toBe(true);
  });

  it('somem antes do topo (pouco acima da metade)', () => {
    expect(visible.every((p) => p.y <= DUST.maxHeight)).toBe(true);
  });

  it('mesmo tamanho minúsculo do modo chão', () => {
    expect(visible.every((p) => p.coreRadius <= 1.5)).toBe(true);
    expect(DUST.size).toBe(FLOOR.size);
  });

  it('bem mais densa que o modo chão', () => {
    expect(particleCount('high', DUST.density)).toBeGreaterThan(particleCount('high', 1) * 2);
  });
});

describe('poeira de luz — quantidade e configuração', () => {
  it('quantidade segue a qualidade adaptativa e tem teto', () => {
    expect(particleCount('high', 1)).toBeGreaterThan(particleCount('medium', 1));
    expect(particleCount('medium', 1)).toBeGreaterThan(particleCount('low', 1));
    expect(particleCount('high', 0)).toBe(0);
    expect(particleCount('high', 99)).toBeLessThanOrEqual(MAX_PARTICLES);
    expect(particleCount('high', Number.NaN)).toBe(particleCount('high', 1));
  });

  it('configuração inválida volta aos limites', () => {
    const p = normalizeParticles({ color: 'vermelho', density: 9, size: 0, speed: -1, maxHeight: 5, floorGlow: 'x', lineY: 3, spread: 0, downShare: 1 });
    expect(p).toEqual({ ...DEFAULT_PARTICLES, density: 3, size: 0.5, speed: 0.2, maxHeight: 1, lineY: 0.8, spread: 0.1, downShare: 0.5 });
  });
});

describe('shaders das partículas (conferência estática)', () => {
  it('WebGL2 e variáveis declaradas', () => {
    expect(PARTICLE_VERTEX_SHADER.startsWith('#version 300 es')).toBe(true);
    expect(PARTICLE_FRAGMENT_SHADER.startsWith('#version 300 es')).toBe(true);
    for (const name of ['uTime', 'uRes', 'uPSpeed', 'uMaxH', 'uPSize', 'uScrim', 'uLineY', 'uSpread', 'uDown']) {
      expect(PARTICLE_VERTEX_SHADER, name).toMatch(new RegExp(`uniform\\s+\\w+\\s+${name};`));
    }
    expect(PARTICLE_FRAGMENT_SHADER).toMatch(/uniform\s+vec3\s+uPColor;/);
    expect(PARTICLE_FRAGMENT_SHADER).toMatch(/uniform\s+float\s+uFade;/);
  });

  it('saídas do vértice batem com as entradas do fragmento', () => {
    for (const v of ['vAlpha', 'vCoreFrac']) {
      expect(PARTICLE_VERTEX_SHADER).toMatch(new RegExp(`out float ${v};`));
      expect(PARTICLE_FRAGMENT_SHADER).toMatch(new RegExp(`in float ${v};`));
    }
  });

  it('mesma conta do TypeScript (trechos principais presentes)', () => {
    for (const piece of [
      '(7.0 + 7.0 * r1) / speed',
      'rise * sqrt(edge) * (0.12 + 0.88 * skew)',
      '0.12 * edge * (0.15 + 0.85 * r3 * r3)',
      'smoothstep(0.45, 1.0, phase)',
      'smoothstep(maxH * 0.75, maxH, y)',
      'exp(-abs(y - lineY) * 10.0)',
    ]) {
      expect(PARTICLE_VERTEX_SHADER).toContain(piece);
    }
  });

  it('sem pow() com base possivelmente negativa (indefinido em GLSL)', () => {
    expect(PARTICLE_VERTEX_SHADER).not.toMatch(/pow\(/);
  });

  it('chaves e parênteses balanceados', () => {
    for (const src of [PARTICLE_VERTEX_SHADER, PARTICLE_FRAGMENT_SHADER]) {
      const count = (c: string) => src.split(c).length - 1;
      expect(count('{')).toBe(count('}'));
      expect(count('(')).toBe(count(')'));
    }
  });
});
