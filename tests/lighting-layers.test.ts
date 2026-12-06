import { describe, expect, it } from 'vitest';
import { SHADER_UNIFORMS, cameraAt } from '../src/engines/graphics/background-engine.ts';
import { bloomViable, BLUR_FRAGMENT_SHADER, BRIGHT_FRAGMENT_SHADER, COMPOSITE_FRAGMENT_SHADER } from '../src/engines/graphics/bloom.ts';
import { DECOR_FRAGMENT_SHADER, hasDecor, NO_DECOR, normalizeDecor } from '../src/engines/graphics/decor.ts';
import { BASS_FRAGMENT_SHADER } from '../src/engines/graphics/bass-visualizer.ts';
import { PAINT_FRAGMENT_SHADER } from '../src/engines/graphics/paint-reactive.ts';
import { DEFAULT_LAYERS, LAYER_ORDER, layerIndex, normalizeLayers, WEBGL_LAYERS } from '../src/engines/graphics/layers.ts';
import { LIGHT_FRAGMENT_SHADER, normalizeLighting, NO_LIGHTING, pulseFactor, ReactiveEnvelope } from '../src/engines/graphics/lighting.ts';
import { DEFAULT_PARTICLES, PARTICLE_FRAGMENT_SHADER, PARTICLE_VERTEX_SHADER, particleAt } from '../src/engines/graphics/particles.ts';
import { FRAGMENT_SHADER } from '../src/engines/graphics/shaders.ts';
import { normalizeLook } from '../src/engines/graphics/backgrounds.ts';

describe('camadas (seção 7.5 — ordem exata do prompt)', () => {
  it('1 Fundo, 2 Iluminação, 3 Partículas, 4 Decorativos, 5 Tipografia, 6 Destaque, 7 Transições', () => {
    expect(LAYER_ORDER).toEqual(['fundo', 'iluminacao', 'particulas', 'decorativos', 'tipografia', 'destaque', 'transicoes']);
    expect(layerIndex('fundo')).toBe(1);
    expect(layerIndex('transicoes')).toBe(7);
  });

  it('o canvas desenha as camadas 1 a 4 nessa ordem; a tipografia fica por cima', () => {
    expect(WEBGL_LAYERS).toEqual(LAYER_ORDER.slice(0, 4));
  });

  it('camadas opcionais ligadas por padrão; JSON inválido volta ao padrão', () => {
    expect(normalizeLayers(undefined)).toEqual(DEFAULT_LAYERS);
    expect(normalizeLayers({ iluminacao: false, particulas: 'x' })).toEqual({ ...DEFAULT_LAYERS, iluminacao: false });
  });
});

describe('iluminação (seção 7.3)', () => {
  it('sem luz por padrão; limites de intensidade para a legibilidade', () => {
    expect(normalizeLighting(undefined)).toEqual(NO_LIGHTING);
    const l = normalizeLighting({ ambient: 9, radial: 9, rays: 9, pulse: 9, bloom: 9, raysAngle: 999, ambientColor: 'azul' });
    expect(l.ambient).toBe(0.2);
    expect(l.radial).toBe(0.35);
    expect(l.rays).toBe(0.35);
    expect(l.pulse).toBe(0.5);
    expect(l.bloom).toBe(1.5);
    expect(l.raysAngle).toBe(60);
    expect(l.ambientColor).toBe('#ffffff');
  });

  it('pulsação luminosa: oscila em volta de 1 com o período pedido', () => {
    expect(pulseFactor(0, 0.2, 8)).toBeCloseTo(1);
    expect(pulseFactor(2, 0.2, 8)).toBeCloseTo(1.2);
    expect(pulseFactor(6, 0.2, 8)).toBeCloseTo(0.8);
    expect(pulseFactor(3, 0, 8)).toBe(1);
  });

  it('gradientes reativos: verso novo acende em ~0,3 s e apaga devagar; "calm" acalma rápido', () => {
    const env = new ReactiveEnvelope();
    expect(env.update(16)).toBe(0);
    env.trigger('text');
    let v = 0;
    for (let i = 0; i < 20; i++) v = env.update(16); // ~0,32 s
    expect(v).toBeGreaterThan(0.6);
    for (let i = 0; i < 120; i++) v = env.update(16); // +~1,9 s
    expect(v).toBeGreaterThan(0.2);
    expect(v).toBeLessThan(0.8);
    env.trigger('calm');
    for (let i = 0; i < 60; i++) v = env.update(16); // ~1 s
    expect(v).toBeLessThan(0.1);
  });

  it('bloom só quando viável: qualidade alta ou média e força > 0', () => {
    expect(bloomViable('high', 0.9)).toBe(true);
    expect(bloomViable('medium', 0.9)).toBe(true);
    expect(bloomViable('low', 0.9)).toBe(false);
    expect(bloomViable('high', 0)).toBe(false);
  });

  it('a luz é atenuada na faixa da letra', () => {
    expect(LIGHT_FRAGMENT_SHADER).toContain('float guard = 1.0 - uScrim * 0.55');
  });
});

describe('partículas: opacidade, direção e profundidade (7.2 / 7.1)', () => {
  const base = { ...DEFAULT_PARTICLES, enabled: true };
  it('direção 90° = só sobe (igual ao aprovado); outra direção também anda de lado', () => {
    for (let id = 0; id < 50; id++) {
      const a = particleAt(id, 10, base);
      const b = particleAt(id, 10.3, base);
      const c = particleAt(id, 10, { ...base, direction: 90 });
      expect(a).toEqual(c);
      if (b.y > a.y) expect(Math.abs(b.x - a.x)).toBeLessThan(0.01); // só a leve oscilação
    }
    let side = 0;
    for (let id = 0; id < 100; id++) {
      const a = particleAt(id, 10, { ...base, direction: 30 });
      const b = particleAt(id, 10.3, { ...base, direction: 30 });
      if (b.y > a.y && b.x > a.x) side++;
    }
    expect(side).toBeGreaterThan(80);
  });

  it('opacidade multiplica o brilho', () => {
    const a = particleAt(7, 12, base);
    const b = particleAt(7, 12, { ...base, opacity: 0.5 });
    expect(b.alpha).toBeCloseTo(a.alpha * 0.5);
  });

  it('shader: opacidade, direção, desfoque de profundidade e paralaxe', () => {
    for (const n of ['uOpacity', 'uDir', 'uDepthBlur', 'uCam']) expect(PARTICLE_VERTEX_SHADER).toMatch(new RegExp(`uniform\\s+\\w+\\s+${n};`));
    expect(PARTICLE_VERTEX_SHADER).toMatch(/out float vSoft;/);
    expect(PARTICLE_FRAGMENT_SHADER).toMatch(/in float vSoft;/);
  });
});

describe('fundo: texturas, câmera, desfoque e transição por máscara (7.1 / 7.4)', () => {
  it('câmera parada com quantidade 0; deriva pequena com 1', () => {
    const still = cameraAt(123, 0);
    expect(Math.abs(still.x) + Math.abs(still.y)).toBe(0);
    expect(still.zoom).toBe(1);
    for (let t = 0; t < 300; t += 7) {
      const c = cameraAt(t, 1);
      expect(Math.abs(c.x)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(c.y)).toBeLessThanOrEqual(0.03);
      expect(Math.abs(c.zoom - 1)).toBeLessThanOrEqual(0.04);
    }
  });

  it('textura, desfoque e máscara presentes no shader', () => {
    expect(FRAGMENT_SHADER).toContain('uTexKind');
    expect(FRAGMENT_SHADER).toContain('uBlur');
    expect(FRAGMENT_SHADER).toContain('if (uMask > 0.5)');
  });

  it('aparência: campos ausentes = desligados; transição padrão por máscara', () => {
    const l = normalizeLook({});
    expect(l.surface).toEqual({ texture: 'none', textureAmount: 0, camera: 0, blur: 0 });
    expect(l.transition).toBe('mascara');
    expect(normalizeLook({ transition: 'esmaecer' }).transition).toBe('esmaecer');
    expect(normalizeLook({ surface: { texture: 'tijolo' } }).surface.texture).toBe('none');
  });
});

describe('decorativos (camada 4)', () => {
  it('sem decoração por padrão; limites', () => {
    expect(hasDecor(NO_DECOR)).toBe(false);
    const d = normalizeDecor({ line: 5, frame: 0.3, lineThickness: 99 });
    expect(d.line).toBe(0.8);
    expect(d.lineThickness).toBe(6);
    expect(hasDecor(d)).toBe(true);
  });
});

describe('todos os programas declaram as variáveis que o motor envia', () => {
  const sources: Record<keyof typeof SHADER_UNIFORMS, string> = {
    fundo: FRAGMENT_SHADER,
    iluminacao: LIGHT_FRAGMENT_SHADER,
    particulas: PARTICLE_VERTEX_SHADER + PARTICLE_FRAGMENT_SHADER,
    decorativos: DECOR_FRAGMENT_SHADER,
    bass: BASS_FRAGMENT_SHADER,
    bright: BRIGHT_FRAGMENT_SHADER,
    blur: BLUR_FRAGMENT_SHADER,
    composite: COMPOSITE_FRAGMENT_SHADER,
    tinta: PAINT_FRAGMENT_SHADER,
  };
  for (const [prog, names] of Object.entries(SHADER_UNIFORMS) as [keyof typeof SHADER_UNIFORMS, readonly string[]][]) {
    it(prog, () => {
      for (const n of names) expect(sources[prog], `${prog}.${n}`).toMatch(new RegExp(`uniform\\s+\\w+\\s+${n}(\\[\\d+\\])?;`));
      expect(sources[prog]).not.toMatch(/pow\(/);
      const count = (c: string) => sources[prog].split(c).length - 1;
      expect(count('{')).toBe(count('}'));
      expect(count('(')).toBe(count(')'));
    });
  }
});
