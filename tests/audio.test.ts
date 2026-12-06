import { describe, expect, it } from 'vitest';
import { analyzeSpectrum, bandEdges, type AudioFrame } from '../src/engines/audio/analysis.ts';
import { BeatDetector, type AudioState } from '../src/engines/audio/beats.ts';
import { computeReactions, NO_MODULATION } from '../src/engines/audio/reactions.ts';
import { DEFAULT_AUDIO, FOCUS_BANDS, normalizeAudio } from '../src/engines/audio/settings.ts';

const SR = 48000;
const FFT = 1024;
const BINS = FFT / 2;
const edges = bandEdges(SR, FFT, 200, 4000);

/** Gerador pseudoaleatório determinístico. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/**
 * Espectro sintético (0–255) num instante t (ms): bumbo a cada `beatMs` (graves fortes ~80 ms,
 * decaindo), graves de fundo, médios e agudos constantes, ruído.
 */
function spectrumAt(t: number, rand: () => number, o: { beatMs?: number; base?: number; kick?: number; silent?: boolean } = {}): Uint8Array {
  const out = new Uint8Array(BINS);
  if (o.silent) {
    for (let i = 0; i < BINS; i++) out[i] = Math.floor(rand() * 4);
    return out;
  }
  const beatMs = o.beatMs ?? 500;
  const since = t % beatMs;
  const kick = (o.kick ?? 170) * Math.exp(-since / 70);
  const base = o.base ?? 1;
  for (let i = 1; i < BINS; i++) {
    let v: number;
    if (i < edges.bassEnd) v = 60 * base + kick;
    else if (i < edges.trebleStart) v = 90 * base;
    else v = 50 * base;
    out[i] = Math.max(0, Math.min(255, Math.round(v + (rand() - 0.5) * 20)));
  }
  return out;
}

function run(seconds: number, o: Parameters<typeof spectrumAt>[2] = {}, sensitivity = 1, smoothing = 0.5) {
  const rand = rng(42);
  const prev = new Float32Array(BINS);
  const det = new BeatDetector();
  const states: (AudioState & { t: number; frame: AudioFrame })[] = [];
  const dt = 1000 / 60;
  for (let t = 0; t < seconds * 1000; t += dt) {
    const frame = analyzeSpectrum(spectrumAt(t, rand, o), edges, prev);
    states.push({ ...det.update(frame, dt, { sensitivity, smoothing }), t, frame });
  }
  return states;
}

describe('8.2 análise de frequência', () => {
  it('faixas: graves até ~200 Hz, agudos a partir de ~4 kHz', () => {
    const binHz = SR / FFT;
    expect((edges.bassEnd - 1) * binHz).toBeGreaterThanOrEqual(180); // uma faixa da FFT = ~47 Hz
    expect((edges.bassEnd - 1) * binHz).toBeLessThan(260);
    expect(edges.trebleStart * binHz).toBeGreaterThan(3900);
    expect(edges.end).toBeLessThanOrEqual(BINS);
  });

  it('separa graves, médios e agudos; mede intensidade, variação e pico', () => {
    const prev = new Float32Array(BINS);
    const s = new Uint8Array(BINS);
    for (let i = 1; i < BINS; i++) s[i] = i < edges.bassEnd ? 200 : i < edges.trebleStart ? 100 : 20;
    const f = analyzeSpectrum(s, edges, prev);
    expect(f.bass).toBeCloseTo(200 / 255, 2);
    expect(f.mid).toBeCloseTo(100 / 255, 2);
    expect(f.treble).toBeCloseTo(20 / 255, 2);
    expect(f.peak).toBeCloseTo(f.bass);
    expect(f.flux).toBeGreaterThan(0); // tudo subiu desde o silêncio
    const again = analyzeSpectrum(s, edges, prev);
    expect(again.flux).toBe(0); // nada mudou
  });
});

describe('8.3 detecção de batidas', () => {
  it('bumbo a 120 BPM: acerta as batidas e o andamento', () => {
    const st = run(10);
    const beats = st.filter((s) => s.beat).map((s) => s.t);
    // ~20 batidas em 10 s (ignora o primeiro segundo de aquecimento)
    const after = beats.filter((t) => t > 1000);
    expect(after.length).toBeGreaterThanOrEqual(16);
    expect(after.length).toBeLessThanOrEqual(19);
    // cada batida cai perto do início de um bumbo (até 2 quadros depois)
    for (const t of after) expect(t % 500).toBeLessThan(40);
    expect(st.at(-1)!.bpm).toBeGreaterThanOrEqual(118);
    expect(st.at(-1)!.bpm).toBeLessThanOrEqual(122);
  });

  it('90 BPM também', () => {
    const st = run(12, { beatMs: 60000 / 90 });
    expect(st.at(-1)!.bpm).toBeGreaterThanOrEqual(88);
    expect(st.at(-1)!.bpm).toBeLessThanOrEqual(92);
  });

  it('som contínuo sem bumbo: sem batidas falsas', () => {
    const st = run(8, { kick: 0 });
    expect(st.filter((s) => s.beat && s.t > 1000).length).toBe(0);
  });

  it('silêncio: nada ativo, nada reage', () => {
    const st = run(3, { silent: true });
    expect(st.every((s) => !s.active && !s.beat)).toBe(true);
    expect(computeReactions(st.at(-1)!, { ...DEFAULT_AUDIO, enabled: true })).toEqual(NO_MODULATION);
  });

  it('suavização: mais suavização = energia menos nervosa', () => {
    const jitter = (smoothing: number) => {
      const st = run(6, {}, 1, smoothing).slice(60);
      let j = 0;
      for (let i = 1; i < st.length; i++) j += Math.abs(st[i]!.bass - st[i - 1]!.bass);
      return j;
    };
    expect(jitter(1)).toBeLessThan(jitter(0) * 0.6);
  });

  it('pulsação: 1 na batida e decai', () => {
    const st = run(4);
    const i = st.findIndex((s, k) => s.beat && k > 60);
    expect(st[i]!.pulse).toBe(1);
    expect(st[i + 6]!.pulse).toBeLessThan(0.8);
    expect(st[i + 6]!.pulse).toBeGreaterThan(0);
  });

  it('mudança de dinâmica: música cresce depois de um trecho calmo', () => {
    const rand = rng(7);
    const prev = new Float32Array(BINS);
    const det = new BeatDetector();
    const dt = 1000 / 60;
    let last: AudioState | null = null;
    const seen = new Set<string>();
    let high = false;
    for (let t = 0; t < 30000; t += dt) {
      const loud = t > 10000;
      const frame = analyzeSpectrum(spectrumAt(t, rand, { base: loud ? 2.2 : 0.6, kick: loud ? 200 : 60 }), edges, prev);
      last = det.update(frame, dt, { sensitivity: 1, smoothing: 0.5 });
      if (t > 10000 && t < 13000) {
        seen.add(last.dynamics);
        high ||= last.highEnergy;
      }
    }
    expect(seen.has('crescendo')).toBe(true);
    expect(high).toBe(true);
    expect(last!.dynamics).toBe('estavel'); // depois de ~20 s no mesmo volume, estabiliza
  });
});

describe('8.4 reação visual', () => {
  const on = { ...DEFAULT_AUDIO, enabled: true };
  const beatState: AudioState = { active: true, beat: true, pulse: 1, bass: 1, mid: 1, treble: 1, level: 1, highEnergy: true, dynamics: 'crescendo', bpm: 120, drive: 1 };

  it('os 7 efeitos do prompt reagem, todos dentro do limite de reação', () => {
    const m = computeReactions(beatState, { ...on, intensity: 2 });
    for (const k of ['light', 'particles', 'scale', 'pulse', 'gradient', 'animation', 'highlight'] as const) {
      expect(m[k], k).toBeGreaterThan(0);
      expect(m[k], k).toBeLessThanOrEqual(on.limit);
    }
  });

  it('desligado, alvo 0 ou limite 0: não reage', () => {
    expect(computeReactions(beatState, DEFAULT_AUDIO)).toEqual(NO_MODULATION);
    expect(computeReactions(beatState, { ...on, limit: 0 }).light).toBe(0);
    expect(computeReactions(beatState, { ...on, targets: { ...on.targets, particles: 0 } }).particles).toBe(0);
  });

  it('linha bass só reage se estiver ligada', () => {
    expect(computeReactions(beatState, on).bassLine).toBe(0);
    expect(computeReactions(beatState, { ...on, bassLine: { ...on.bassLine, enabled: true } }).bassLine).toBeGreaterThan(0.5);
  });
});

describe('foco (decisão do operador): o visual segue UMA fonte', () => {
  const on = { ...DEFAULT_AUDIO, enabled: true };
  const hitOnly: AudioState = { active: true, beat: true, pulse: 1, bass: 0.5, mid: 0.5, treble: 0.5, level: 0.5, highEnergy: false, dynamics: 'estavel', bpm: 120, drive: 0 };
  const driveOnly: AudioState = { ...hitOnly, beat: false, pulse: 0, drive: 1 };

  it('padrão: bateria; faixas bateria 40–120 Hz, baixo 40–250 Hz, guitarra 250–2500 Hz', () => {
    expect(DEFAULT_AUDIO.focus).toBe('bateria');
    expect(FOCUS_BANDS.bateria).toMatchObject({ fromHz: 40, toHz: 120 });
    expect(FOCUS_BANDS.baixo).toMatchObject({ fromHz: 40, toHz: 250 });
    expect(FOCUS_BANDS.guitarra).toMatchObject({ fromHz: 250, toHz: 2500 });
    expect(normalizeAudio({ focus: 'voz' }).focus).toBe('bateria');
  });

  it('bateria reage à batida; baixo e guitarra à energia do instrumento', () => {
    expect(computeReactions(hitOnly, on).light).toBeGreaterThan(computeReactions(driveOnly, on).light * 3);
    const baixo = { ...on, focus: 'baixo' as const };
    expect(computeReactions(driveOnly, baixo).light).toBeGreaterThan(computeReactions(hitOnly, baixo).light * 2);
  });

  it('todas as reações saem do mesmo sinal (nada de graves, médios e agudos misturados)', () => {
    const a = computeReactions(hitOnly, on);
    const b = computeReactions({ ...hitOnly, bass: 0, mid: 1, treble: 1, level: 1 }, on);
    expect(b).toEqual(a);
  });

  it('foco guitarra ignora um bumbo sozinho (sem batidas falsas)', () => {
    const rand = rng(3);
    const e = bandEdges(SR, FFT, 200, 4000, FOCUS_BANDS.guitarra);
    const prev = new Float32Array(BINS);
    const det = new BeatDetector();
    let beats = 0;
    for (let t = 0; t < 8000; t += 1000 / 60) {
      const st = det.update(analyzeSpectrum(spectrumAt(t, rand), e, prev), 1000 / 60, { sensitivity: 1, smoothing: 0.5 });
      if (st.beat && t > 1000) beats++;
    }
    expect(beats).toBe(0);
  });

  it('foco baixo: a energia acompanha as notas (sobe com o baixo forte, desce com o fraco)', () => {
    const rand = rng(5);
    const e = bandEdges(SR, FFT, 200, 4000, FOCUS_BANDS.baixo);
    const prev = new Float32Array(BINS);
    const det = new BeatDetector();
    const at: Record<string, number[]> = { forte: [], fraco: [] };
    for (let t = 0; t < 12000; t += 1000 / 60) {
      const loud = Math.floor(t / 1000) % 2 === 0; // nota forte e fraca alternando a cada 1 s
      const st = det.update(analyzeSpectrum(spectrumAt(t, rand, { kick: 0, base: loud ? 2.5 : 0.8 }), e, prev), 1000 / 60, { sensitivity: 1, smoothing: 0.3, percussive: false });
      if (t > 4000 && t % 1000 > 600) at[loud ? 'forte' : 'fraco']!.push(st.drive);
    }
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(at.forte!)).toBeGreaterThan(0.7);
    expect(avg(at.fraco!)).toBeLessThan(0.3);
  });
});

describe('bateria não confunde voz com bumbo (teste do operador, 01/12)', () => {
  /** Voz grave falada/cantada: corpo em 100–500 Hz, sílabas ~4 por segundo, sem bumbo. */
  function voiceAt(t: number, rand: () => number, kick = 0): Uint8Array {
    const out = new Uint8Array(BINS);
    const binHz = SR / FFT;
    const syl = Math.max(0, Math.sin((t / 1000) * Math.PI * 4 + Math.sin(t / 700))) ** 2; // sílabas irregulares
    const since = t % 500;
    const k = kick * Math.exp(-since / 70);
    for (let i = 1; i < BINS; i++) {
      const hz = i * binHz;
      let v = 20;
      if (hz >= 90 && hz <= 500) v += 150 * syl * (hz < 150 ? 0.7 : 1);
      if (hz < 130) v += k;
      out[i] = Math.max(0, Math.min(255, Math.round(v + (rand() - 0.5) * 10)));
    }
    return out;
  }
  function beatsWith(kick: number) {
    const rand = rng(11);
    const e = bandEdges(SR, FFT, 200, 4000, FOCUS_BANDS.bateria);
    const prev = new Float32Array(BINS);
    const det = new BeatDetector();
    const times: number[] = [];
    for (let t = 0; t < 10000; t += 1000 / 60) {
      const st = det.update(analyzeSpectrum(voiceAt(t, rand, kick), e, prev), 1000 / 60, { sensitivity: 1, smoothing: 0.5, percussive: true });
      if (st.beat && t > 1000) times.push(t);
    }
    return times;
  }

  it('só voz: nenhuma batida', () => {
    expect(beatsWith(0).length).toBe(0);
  });

  it('voz com bumbo a 120 BPM: batidas no bumbo, não nas sílabas', () => {
    const t = beatsWith(200);
    expect(t.length).toBeGreaterThanOrEqual(14);
    expect(t.length).toBeLessThanOrEqual(19);
    for (const x of t) expect(x % 500).toBeLessThan(40);
  });

  it('no foco bateria, só a batida move o visual', () => {
    const on = { ...DEFAULT_AUDIO, enabled: true };
    const st: AudioState = { active: true, beat: false, pulse: 0, bass: 1, mid: 1, treble: 1, level: 1, highEnergy: true, dynamics: 'estavel', bpm: null, drive: 1 };
    expect(computeReactions(st, on)).toMatchObject({ light: 0, particles: 0, pulse: 0, animation: 0 });
  });
});

describe('8.5 configurações', () => {
  it('padrão: desligado, fonte padrão do Windows, linha bass desligada abaixo da letra', () => {
    expect(normalizeAudio(undefined)).toEqual(DEFAULT_AUDIO);
    expect(DEFAULT_AUDIO.enabled).toBe(false);
    expect(DEFAULT_AUDIO.bassLine).toMatchObject({ enabled: false, y: 0.2 });
  });

  it('valores inválidos voltam aos limites', () => {
    const a = normalizeAudio({ sensitivity: 9, intensity: -1, smoothing: 2, limit: 5, bassMaxHz: 10, trebleMinHz: 100, source: { kind: 'x', deviceId: 3 }, targets: { light: 7 } });
    expect(a.sensitivity).toBe(2);
    expect(a.intensity).toBe(0);
    expect(a.smoothing).toBe(1);
    expect(a.limit).toBe(1);
    expect(a.bassMaxHz).toBe(60);
    expect(a.trebleMinHz).toBe(1000);
    expect(a.source).toEqual(DEFAULT_AUDIO.source);
    expect(a.targets.light).toBe(1);
  });
});

// ---------- servidor (rotas do painel, projeção, medidor) ----------
import { afterEach } from 'vitest';
import WebSocket from 'ws';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { sanitizeAudioLevels, sanitizeAudioReport } from '../src/server/app.ts';
import { bassLineDecor } from '../src/engines/graphics/background-engine.ts';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';

describe('linha bass (ideia do operador)', () => {
  const b = { ...DEFAULT_AUDIO.bassLine, enabled: true };
  it('sem graves: fio discreto; com graves: mais longa, grossa e brilhante (até 0,7)', () => {
    const quiet = bassLineDecor(b, 0);
    const loud = bassLineDecor(b, 1);
    expect(quiet.line).toBeLessThan(0.2);
    expect(loud.line).toBeLessThanOrEqual(0.7);
    expect(loud.lineWidth).toBeGreaterThan(quiet.lineWidth * 2);
    expect(loud.lineThickness).toBeGreaterThan(quiet.lineThickness);
    expect(loud.lineY).toBe(0.2);
    expect(loud.frame).toBe(0);
  });
});

describe('áudio reativo no servidor', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  let renderer: FakeRenderer | null = null;
  let saves = 0;
  afterEach(async () => {
    renderer?.close();
    await ctx?.app.close();
    ctx = null;
    renderer = null;
    saves = 0;
  });

  async function setup() {
    ctx = await createTestApp({}, { persist: () => void saves++ });
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    return { ctx, renderer };
  }
  const audioMsgs = (r: FakeRenderer) => r.messages.filter((m): m is Extract<ServerMessage, { type: 'audio' }> => m.type === 'audio');

  it('a projeção recebe a configuração ao conectar (desligado por padrão)', async () => {
    const { renderer } = await setup();
    await waitFor(() => audioMsgs(renderer).length > 0);
    expect(audioMsgs(renderer)[0]!.audio.enabled).toBe(false);
  });

  it('ligar, trocar fonte, ajustar e ligar a linha bass: salva e avisa a projeção', async () => {
    const { ctx, renderer } = await setup();
    expect((await control(ctx.url, 'audio/enabled', { enabled: true })).status).toBeLessThan(300);
    expect((await control(ctx.url, 'audio/source', { kind: 'system', deviceId: 'x', label: 'Som do PC' })).status).toBeLessThan(300);
    expect((await control(ctx.url, 'audio/settings', { sensitivity: 1.5, limit: 0.4, targets: { light: 0.2 }, focus: 'baixo' })).status).toBeLessThan(300);
    expect((await control(ctx.url, 'audio/bassline', { enabled: true })).status).toBeLessThan(300);
    const a = ctx.app.status().audio.settings;
    expect(a).toMatchObject({ enabled: true, sensitivity: 1.5, limit: 0.4 });
    expect(a.source.kind).toBe('system');
    expect(a.focus).toBe('baixo');
    expect(a.targets.light).toBe(0.2);
    expect(a.targets.particles).toBe(DEFAULT_AUDIO.targets.particles); // os outros alvos não mudam
    expect(a.bassLine.enabled).toBe(true);
    expect(saves).toBe(4);
    await waitFor(() => audioMsgs(renderer).at(-1)?.audio.bassLine.enabled === true);
  });

  it('pedidos inválidos ou de outro site são recusados', async () => {
    const { ctx } = await setup();
    expect((await control(ctx.url, 'audio/enabled', { enabled: 'sim' })).status).toBe(400);
    expect((await control(ctx.url, 'audio/source', { kind: 'microfone' })).status).toBe(400);
    expect((await control(ctx.url, 'audio/settings', {})).status).toBe(400);
    expect((await control(ctx.url, 'audio/settings', { focus: 'voz' })).status).toBe(400);
    expect((await control(ctx.url, 'audio/enabled', { enabled: true }, 'http://evil.example')).status).toBe(403);
    expect(ctx.app.status().audio.settings.enabled).toBe(false);
    expect(saves).toBe(0);
  });

  it('estado da captura vem da projeção; níveis vão só para o painel', async () => {
    const { ctx, renderer } = await setup();
    const dash = new WebSocket(`${ctx.url.replace('http', 'ws')}/ws?role=dashboard`, { origin: ctx.url });
    const got: ServerMessage[] = [];
    dash.on('message', (d) => got.push(JSON.parse(d.toString()) as ServerMessage));
    await new Promise((r) => dash.once('open', r));
    renderer.ws.send(JSON.stringify({ type: 'audio-report', report: { supported: true, running: true, needsClick: false, error: null, devices: [{ id: 'a1', label: 'Microfone' }] } }));
    await waitFor(() => ctx.app.status().audio.report?.running === true);
    expect(ctx.app.status().audio.report?.devices).toEqual([{ id: 'a1', label: 'Microfone' }]);
    renderer.ws.send(JSON.stringify({ type: 'audio-levels', levels: { active: true, bass: 0.8, mid: 0.3, treble: 9, level: 0.5, beat: true, bpm: 120, dynamics: 'crescendo', highEnergy: false } }));
    await waitFor(() => got.some((m) => m.type === 'audio-levels'));
    const lv = got.find((m) => m.type === 'audio-levels') as Extract<ServerMessage, { type: 'audio-levels' }>;
    expect(lv.levels).toMatchObject({ bass: 0.8, treble: 1, bpm: 120, beat: true });
    expect(renderer.messages.some((m) => m.type === 'audio-levels')).toBe(false);
    dash.close();
  });

  it('dados ruins da projeção são limpos', () => {
    expect(sanitizeAudioReport(null)).toBeNull();
    const r = sanitizeAudioReport({ supported: 'sim', running: true, error: 'x'.repeat(999), devices: [{ id: 1 }, { id: 'ok', label: 5 }] })!;
    expect(r.supported).toBe(false);
    expect(r.error!.length).toBe(200);
    expect(r.devices).toEqual([{ id: 'ok', label: 'Entrada de áudio' }]);
    expect(sanitizeAudioLevels({ bpm: 9999, dynamics: 'x', bass: -3 })).toMatchObject({ bpm: null, dynamics: 'estavel', bass: 0 });
  });
});

describe('8.1 nunca interfere no áudio', () => {
  it('a captura não liga nada à saída de som', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/engines/audio/capture.ts', import.meta.url), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/destination/);
    expect(code).toMatch(/echoCancellation: false/);
    expect(code).toMatch(/autoGainControl: false/);
  });
});
