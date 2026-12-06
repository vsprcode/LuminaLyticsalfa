import { afterEach, describe, expect, it } from 'vitest';
import { BASS_BANDS, logBands } from '../src/engines/audio/analysis.ts';
import { BASS_STYLES, FOCUS_BANDS, normalizeAudio } from '../src/engines/audio/settings.ts';
import { BASS_FRAGMENT_SHADER, GRAVITY_MIN_Y, HEART_REFRACTORY, HeartTrace, MAX_BEATS, MAX_RINGS, RING_SECONDS, RingSpawner, SWEEP_SECONDS, bassY, ecgWave, focusSpan, ringRadius, sweepPhase } from '../src/engines/graphics/bass-visualizer.ts';
import { control, createTestApp } from './helpers.ts';

describe('espectro em 32 faixas (desenho do bass)', () => {
  it('faixas logarítmicas: um tom grave acende só as primeiras, um agudo só as últimas', () => {
    const SR = 48000;
    const FFT = 1024;
    const binHz = SR / FFT;
    const tone = (hz: number) => {
      const s = new Uint8Array(FFT / 2);
      s[Math.round(hz / binHz)] = 255;
      return logBands(s, SR, FFT, new Float32Array(BASS_BANDS));
    };
    const low = tone(60);
    const high = tone(9000);
    const peak = (b: Float32Array) => b.indexOf(Math.max(...b));
    expect(peak(low)).toBeLessThan(5);
    expect(peak(high)).toBeGreaterThan(BASS_BANDS - 6);
    expect(Math.max(...low)).toBeLessThanOrEqual(1);
  });
});

describe('gravitacional: anéis a cada batida', () => {
  it('um anel novo só quando a energia sobe de repente; somem depois de ~1,1 s', () => {
    const sp = new RingSpawner();
    let t = 0;
    expect(sp.update(0.1, t)).toHaveLength(0);
    t += 0.016;
    expect(sp.update(0.9, t)).toHaveLength(1); // batida
    t += 0.016;
    expect(sp.update(0.92, t)).toHaveLength(1); // continua alto: não repete
    t += RING_SECONDS + 0.1;
    expect(sp.update(0.2, t)).toHaveLength(0);
  });

  it('no máximo 6 anéis vivos', () => {
    const sp = new RingSpawner();
    let n = 0;
    for (let i = 0; i < 20; i++) n = sp.update(i % 2 ? 1 : 0, i * 0.05).length;
    expect(n).toBeLessThanOrEqual(MAX_RINGS);
  });

  it('não fica cortado embaixo: sobe até caber (teste do operador)', () => {
    expect(bassY('gravitacional', 0.2)).toBe(GRAVITY_MIN_Y);
    expect(bassY('gravitacional', 0.5)).toBe(0.5);
    expect(bassY('ondas', 0.2)).toBe(0.2);
    // o anel maior (2,2 × raio 0,14 + brilho) cabe acima da borda
    expect(GRAVITY_MIN_Y - 2.2 * 0.14 * 1.12).toBeGreaterThan(0);
  });

  it('o anel nasce grande e cai para o círculo (para dentro)', () => {
    expect(ringRadius(0, 1)).toBeCloseTo(2.2);
    expect(ringRadius(RING_SECONDS, 1)).toBeCloseTo(1);
    expect(ringRadius(RING_SECONDS / 2, 1)).toBeGreaterThan(ringRadius(RING_SECONDS * 0.8, 1));
  });
});

describe('cardíaco: monitor de batimentos (pedido do operador)', () => {
  it('um complexo por batida, com período refratário; some depois de uma varredura', () => {
    const h = new HeartTrace();
    expect(h.update(0.1, 0)).toHaveLength(0);
    expect(h.update(0.9, 0.016)).toHaveLength(1);
    h.update(0.1, 0.05);
    expect(h.update(0.95, 0.1)).toHaveLength(1); // cedo demais: ignorado
    h.update(0.1, 0.2);
    expect(h.update(0.95, 0.016 + HEART_REFRACTORY + 0.01)).toHaveLength(2);
    expect(h.update(0.1, SWEEP_SECONDS + 1)).toHaveLength(0);
  });

  it('no máximo uma varredura de batidas guardada', () => {
    const h = new HeartTrace();
    let n = 0;
    for (let i = 0; i < 40; i++) n = h.update(i % 2 ? 1 : 0, i * 0.15).length;
    expect(n).toBeLessThanOrEqual(MAX_BEATS);
  });

  it('formato P-QRS-T: pico R no centro, Q e S negativos, P e T pequenos', () => {
    expect(ecgWave(0)).toBeCloseTo(1, 1);
    expect(ecgWave(-0.03)).toBeLessThan(0);
    expect(ecgWave(0.03)).toBeLessThan(0);
    expect(ecgWave(-0.16)).toBeGreaterThan(0.05);
    expect(ecgWave(0.22)).toBeGreaterThan(0.15);
    expect(ecgWave(0.22)).toBeLessThan(ecgWave(0));
    expect(Math.abs(ecgWave(0.6))).toBeLessThan(0.01); // linha reta entre batidas
  });

  it('cursor varre da esquerda para a direita e recomeça', () => {
    expect(sweepPhase(0)).toBe(0);
    expect(sweepPhase(SWEEP_SECONDS / 2)).toBeCloseTo(0.5);
    expect(sweepPhase(SWEEP_SECONDS * 1.25)).toBeCloseTo(0.25);
  });
});

describe('região do foco no equalizador e nas ondas (pedido do operador)', () => {
  it('bateria no centro, baixo dos lados do meio, guitarra para as pontas', () => {
    const [b0, b1] = focusSpan(FOCUS_BANDS.bateria.fromHz, FOCUS_BANDS.bateria.toHz);
    const [g0, g1] = focusSpan(FOCUS_BANDS.guitarra.fromHz, FOCUS_BANDS.guitarra.toHz);
    const [, x1] = focusSpan(FOCUS_BANDS.baixo.fromHz, FOCUS_BANDS.baixo.toHz);
    expect(b0).toBe(0);
    expect(b1).toBeLessThan(0.25);
    expect(x1).toBeGreaterThan(b1);
    expect(g0).toBeGreaterThanOrEqual(x1 - 0.01);
    expect(g1).toBeGreaterThan(0.6);
    expect(g1).toBeLessThan(1);
  });

  it('o shader destaca a região do foco nos dois estilos', () => {
    expect(BASS_FRAGMENT_SHADER).toContain('uniform vec2 uFocus;');
    expect(BASS_FRAGMENT_SHADER.match(/inFocus\(/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('estilos do bass', () => {
  it('cinco estilos; padrão linha; inválido volta ao padrão', () => {
    expect(BASS_STYLES).toEqual(['linha', 'ondas', 'equalizador', 'gravitacional', 'cardiaco']);
    expect(normalizeAudio({}).bassLine.style).toBe('linha');
    expect(normalizeAudio({ bassLine: { style: 'fogos' } }).bassLine.style).toBe('linha');
  });

  it('shader: os três desenhos novos e a atenuação na faixa da letra', () => {
    expect(BASS_FRAGMENT_SHADER).toContain('// ---------- ondas');
    expect(BASS_FRAGMENT_SHADER).toContain('// ---------- equalizador');
    expect(BASS_FRAGMENT_SHADER).toContain('// ---------- gravitacional');
    expect(BASS_FRAGMENT_SHADER).toContain('// ---------- cardiaco');
    expect(BASS_FRAGMENT_SHADER).not.toContain('pow(');
    expect(BASS_FRAGMENT_SHADER).toContain(`uniform float uBands[${BASS_BANDS}];`);
    expect(BASS_FRAGMENT_SHADER).toContain('float guard = 1.0 - 0.55');
  });

  describe('painel', () => {
    let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
    afterEach(async () => {
      await ctx?.app.close();
      ctx = null;
    });
    it('trocar o estilo e ligar; estilo inválido recusado', async () => {
      ctx = await createTestApp();
      expect((await control(ctx.url, 'audio/bassline', { style: 'equalizador' })).status).toBeLessThan(300);
      expect((await control(ctx.url, 'audio/bassline', { enabled: true })).status).toBeLessThan(300);
      expect(ctx.app.status().audio.settings.bassLine).toMatchObject({ style: 'equalizador', enabled: true });
      expect((await control(ctx.url, 'audio/bassline', { style: 'fogos' })).status).toBe(400);
      expect((await control(ctx.url, 'audio/bassline', {})).status).toBe(400);
    });
  });
});
