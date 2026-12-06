/**
 * Áudio que cai no meio do culto (pedido do operador, 01/12): cabo solto e placa USB em outra
 * porta. A projeção tenta reconectar sozinha e acha a entrada pelo nome; nunca escolhe outra.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceNameKey, resolveDevice } from '../src/engines/audio/capture.ts';
import { sanitizeAudioReport } from '../src/server/app.ts';
import { DEFAULT_AUDIO } from '../src/engines/audio/settings.ts';
import type { AudioReport } from '../src/shared/protocol.ts';

describe('entrada achada pelo nome', () => {
  it('ignora o que o Windows muda ao trocar a porta USB', () => {
    expect(deviceNameKey('Microfone (2- USB Audio Device) (0d8c:0014)')).toBe(deviceNameKey('Microfone (USB Audio Device)'));
    expect(deviceNameKey('Padrão - Linha (Realtek(R) Audio)')).toBe(deviceNameKey('Linha (Realtek(R) Audio)'));
    expect(deviceNameKey('Linha (Realtek(R) Audio)')).not.toBe(deviceNameKey('Microfone (Realtek(R) Audio)'));
  });

  const inputs = [
    { id: 'default', label: 'Padrão - Microfone (Realtek(R) Audio)' },
    { id: 'novo', label: 'Microfone (3- USB Audio Device) (0d8c:0014)' },
    { id: 'rt', label: 'Microfone (Realtek(R) Audio)' },
  ];

  it('código salvo existe: usa ele', () => {
    expect(resolveDevice({ deviceId: 'rt', label: 'qualquer' }, inputs)).toEqual({ deviceId: 'rt', by: 'id' });
    expect(resolveDevice({ deviceId: 'default', label: '' }, inputs)).toEqual({ deviceId: 'default', by: 'default' });
  });

  it('código mudou (outra porta USB): acha pelo nome', () => {
    expect(resolveDevice({ deviceId: 'velho', label: 'Microfone (2- USB Audio Device) (0d8c:0014)' }, inputs)).toEqual({ deviceId: 'novo', by: 'name' });
  });

  it('não acha, ou acha mais de um com o mesmo nome: não escolhe nenhum', () => {
    expect(resolveDevice({ deviceId: 'velho', label: 'Placa que não está ligada' }, inputs).by).toBe('missing');
    const twins = [...inputs, { id: 'gemea', label: 'Microfone (4- USB Audio Device)' }];
    expect(resolveDevice({ deviceId: 'velho', label: 'Microfone (USB Audio Device)' }, twins).by).toBe('missing');
  });
});

describe('relatório de áudio com reconexão', () => {
  it('campos novos são limpos', () => {
    const r = sanitizeAudioReport({ supported: true, running: true, retrying: 'sim', recovered: true, deviceId: 'x'.repeat(500), foundByName: 1 })!;
    expect(r).toMatchObject({ retrying: false, recovered: true, foundByName: false });
    expect(r.deviceId!.length).toBe(200);
    expect(sanitizeAudioReport({ deviceId: '' })!.deviceId).toBeNull();
  });
});

// ---------- projeção (AudioReactor) num navegador de mentira ----------

type Listener = () => void;
class FakeTrack {
  private ended: Listener[] = [];
  addEventListener(_: string, fn: Listener) {
    this.ended.push(fn);
  }
  stop() {}
  unplug() {
    for (const fn of this.ended) fn();
  }
}
class FakeStream {
  track = new FakeTrack();
  getAudioTracks() {
    return [this.track];
  }
  getVideoTracks() {
    return [];
  }
  getTracks() {
    return [this.track];
  }
}
class FakeAudioContext {
  state = 'running';
  sampleRate = 48000;
  createMediaStreamSource() {
    return { connect() {} };
  }
  createAnalyser() {
    return { fftSize: 0, smoothingTimeConstant: 0, minDecibels: 0, maxDecibels: 0, getByteFrequencyData() {} };
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

describe('projeção: reconecta sozinha', () => {
  let devices: { deviceId: string; kind: string; label: string }[];
  let plugged: boolean;
  let opened: string[];
  let streams: FakeStream[];
  let deviceChange: Listener | null;
  let frames: ((t: number) => void)[];
  let now: number;

  beforeEach(() => {
    devices = [
      { deviceId: 'default', kind: 'audioinput', label: 'Padrão - Linha (Realtek(R) Audio)' },
      { deviceId: 'linha', kind: 'audioinput', label: 'Linha (Realtek(R) Audio)' },
    ];
    plugged = true;
    opened = [];
    streams = [];
    deviceChange = null;
    frames = [];
    now = 0;
    const notFound = () => Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' });
    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', {
      permissions: { query: async () => ({ state: 'granted' }) },
      mediaDevices: {
        enumerateDevices: async () => (plugged ? devices : devices.filter((d) => d.deviceId !== 'linha')),
        getUserMedia: async (c: { audio: { deviceId?: { exact: string } } }) => {
          const id = c.audio?.deviceId?.exact ?? 'default';
          if (!plugged && id !== 'default') throw notFound();
          if (!devices.some((d) => d.deviceId === id)) throw notFound();
          opened.push(id);
          const s = new FakeStream();
          streams.push(s);
          return s;
        },
        addEventListener: (_: string, fn: Listener) => {
          deviceChange = fn;
        },
      },
    });
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('requestAnimationFrame', (fn: (t: number) => void) => {
      frames.push(fn);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  const flush = () => new Promise((r) => setTimeout(r, 0));
  const frame = (t: number) => {
    now = t;
    const fn = frames.shift();
    fn?.(t);
  };

  async function reactor() {
    const { AudioReactor } = await import('../src/renderer/audio-reactor.ts');
    const reports: AudioReport[] = [];
    const r = new AudioReactor({ onModulation() {}, sendReport: (x) => reports.push(x), sendLevels() {}, showClickButton() {} });
    const settings = { ...DEFAULT_AUDIO, enabled: true, source: { kind: 'device' as const, deviceId: 'linha', label: 'Linha (Realtek(R) Audio)' } };
    r.apply(settings);
    for (let i = 0; i < 5; i++) await flush();
    return { r, reports, settings, last: () => reports.at(-1)! };
  }

  it('cabo solto: avisa, tenta de novo e volta quando o cabo volta', async () => {
    const { last } = await reactor();
    expect(last()).toMatchObject({ running: true, deviceId: 'linha', retrying: false });
    plugged = false;
    streams.at(-1)!.track.unplug();
    expect(last()).toMatchObject({ running: false, retrying: true });
    expect(last().error).toContain('sumiu');
    // 5 s depois, ainda sem cabo: tenta e continua esperando
    frame(5100);
    for (let i = 0; i < 5; i++) await flush();
    expect(last()).toMatchObject({ running: false, retrying: true });
    // cabo de volta: o Windows avisa e a captura volta na hora
    plugged = true;
    deviceChange!();
    for (let i = 0; i < 5; i++) await flush();
    expect(last()).toMatchObject({ running: true, recovered: true, retrying: false, error: null, deviceId: 'linha' });
    expect(opened.filter((id) => id === 'linha').length).toBe(2);
    expect(opened).not.toContain('default'); // nunca passou a escutar outra entrada
  });

  it('placa em outra porta (código novo): acha pelo nome', async () => {
    devices[1] = { deviceId: 'linha-nova', kind: 'audioinput', label: 'Linha (2- Realtek(R) Audio)' };
    const { last } = await reactor();
    expect(last()).toMatchObject({ running: true, deviceId: 'linha-nova', foundByName: true });
    expect(opened).toEqual(['linha-nova']);
  });

  it('a entrada escolhida não existe: espera por ela sem trocar de entrada', async () => {
    devices = devices.filter((d) => d.deviceId !== 'linha');
    const { last } = await reactor();
    expect(last()).toMatchObject({ running: false, retrying: true });
    expect(opened).toEqual([]);
  });
});

// ---------- servidor: guarda o código novo da entrada achada pelo nome ----------
import WebSocket from 'ws';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';

describe('servidor: entrada com código novo', () => {
  it('guarda o código novo, avisa no histórico e não troca a escolha do operador', async () => {
    let saves = 0;
    const ctx = await createTestApp({}, { persist: () => void saves++ });
    const renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    const dash = new WebSocket(`${ctx.url.replace('http', 'ws')}/ws?role=dashboard`, { origin: ctx.url });
    const got: ServerMessage[] = [];
    dash.on('message', (d) => got.push(JSON.parse(d.toString()) as ServerMessage));
    await new Promise((r) => dash.once('open', r));
    try {
      await control(ctx.url, 'audio/enabled', { enabled: true });
      await control(ctx.url, 'audio/source', { kind: 'device', deviceId: 'velho', label: 'Linha (USB Audio)' });
      const before = saves;
      const report = { supported: true, needsClick: false, error: null, devices: [], retrying: false, recovered: false };
      // Achou pelo nome: adota o código novo
      renderer.ws.send(JSON.stringify({ type: 'audio-report', report: { ...report, running: true, deviceId: 'novo', foundByName: true } }));
      await waitFor(() => ctx.app.status().audio.settings.source.deviceId === 'novo');
      expect(ctx.app.status().audio.settings.source).toMatchObject({ kind: 'device', label: 'Linha (USB Audio)' });
      expect(saves).toBe(before + 1);
      await waitFor(() => got.some((m) => m.type === 'log' && m.entry.message.includes('achada pelo nome')));
      // Reconectou sozinha: aparece no histórico
      renderer.ws.send(JSON.stringify({ type: 'audio-report', report: { ...report, running: false, retrying: true, error: 'sumiu', deviceId: null, foundByName: false } }));
      renderer.ws.send(JSON.stringify({ type: 'audio-report', report: { ...report, running: true, recovered: true, deviceId: 'novo', foundByName: false } }));
      await waitFor(() => got.some((m) => m.type === 'log' && m.entry.message.includes('reconectado sozinho')));
      expect(got.some((m) => m.type === 'log' && m.entry.message.includes('Tentando reconectar'))).toBe(true);
      // Sem "achada pelo nome", um código diferente NÃO muda a escolha (padrão do Windows fica padrão)
      await control(ctx.url, 'audio/source', { kind: 'device', deviceId: 'default', label: 'Padrão' });
      renderer.ws.send(JSON.stringify({ type: 'audio-report', report: { ...report, running: true, deviceId: 'outro', foundByName: true } }));
      await new Promise((r) => setTimeout(r, 100));
      expect(ctx.app.status().audio.settings.source.deviceId).toBe('default');
    } finally {
      dash.close();
      renderer.close();
      await ctx.app.close();
    }
  });
});
