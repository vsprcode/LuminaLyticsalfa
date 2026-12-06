import { afterEach, describe, expect, it, vi } from 'vitest';
import { decideBridge, ScreenBridge, type BridgeInput } from '../src/integrations/holyrics/screen-bridge.ts';
import { control, createTestApp, FakeRenderer, sleep, waitFor } from './helpers.ts';

const base: BridgeInput = { enabled: true, connected: true, renderers: 1, presentationType: 'song', canWrite: true };

describe('ponte do telão — decisão', () => {
  it('música no ar com projeção aberta: oculta o Holyrics', () => {
    expect(decideBridge(base)).toMatchObject({ hide: true, reason: 'song' });
  });

  it('versículo, imagem, vídeo, aviso: devolve na hora', () => {
    for (const type of ['verse', 'image', 'video', 'announcement', 'text', 'audio', 'automatic_presentation']) {
      expect(decideBridge({ ...base, presentationType: type })).toMatchObject({ hide: false, reason: 'other-content', immediate: true });
    }
  });

  it('nada no ar: devolve com espera (entre músicas)', () => {
    expect(decideBridge({ ...base, presentationType: null })).toMatchObject({ hide: false, reason: 'no-presentation', immediate: false });
  });

  it('nunca oculta sem projeção do motor aberta (telão não fica vazio)', () => {
    expect(decideBridge({ ...base, renderers: 0 })).toMatchObject({ hide: false, reason: 'no-renderer', immediate: true });
  });

  it('desligada, sem permissão ou sem comunicação: só desfaz o que a ponte fez', () => {
    expect(decideBridge({ ...base, enabled: false })).toMatchObject({ hide: false, reason: 'disabled', onlyUndo: true });
    expect(decideBridge({ ...base, canWrite: false })).toMatchObject({ hide: false, reason: 'no-permission', onlyUndo: true });
    expect(decideBridge({ ...base, connected: false })).toMatchObject({ hide: false, reason: 'disconnected', onlyUndo: true });
  });

  it('permissão desconhecida: tenta', () => {
    expect(decideBridge({ ...base, canWrite: null }).hide).toBe(true);
  });
});

describe('ponte do telão — envio', () => {
  afterEach(() => vi.useRealTimers());

  function make(fail = false) {
    const writes: boolean[] = [];
    let shouldFail = fail;
    const bridge = new ScreenBridge(
      async (hide) => {
        writes.push(hide);
        if (shouldFail) throw new Error('offline');
      },
      () => {},
      { unhideDelayMs: 500, retryMs: 3000 },
    );
    return { bridge, writes, setFail: (v: boolean) => void (shouldFail = v) };
  }

  it('só envia quando precisa mudar', async () => {
    const { bridge, writes } = make();
    for (let i = 0; i < 5; i++) {
      bridge.update(decideBridge(base));
      await sleep(0);
    }
    expect(writes).toEqual([true]);
    bridge.update(decideBridge({ ...base, presentationType: 'verse' }));
    await sleep(0);
    bridge.update(decideBridge({ ...base, presentationType: 'verse' }));
    await sleep(0);
    expect(writes).toEqual([true, false]);
  });

  it('entre músicas espera antes de devolver; se outra música entra, nem devolve', async () => {
    vi.useFakeTimers();
    const { bridge, writes } = make();
    bridge.update(decideBridge(base));
    await vi.advanceTimersByTimeAsync(0);
    bridge.update(decideBridge({ ...base, presentationType: null }));
    await vi.advanceTimersByTimeAsync(300);
    bridge.update(decideBridge(base));
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toEqual([true]);
    bridge.update(decideBridge({ ...base, presentationType: null }));
    await vi.advanceTimersByTimeAsync(499);
    expect(writes).toEqual([true]);
    await vi.advanceTimersByTimeAsync(2);
    expect(writes).toEqual([true, false]);
  });

  it('desligar a ponte só envia se ela tinha ocultado o Holyrics', async () => {
    const a = make();
    a.bridge.update(decideBridge({ ...base, enabled: false }));
    await sleep(0);
    expect(a.writes).toEqual([]);
    const b = make();
    b.bridge.update(decideBridge(base));
    await sleep(0);
    b.bridge.update(decideBridge({ ...base, enabled: false }));
    await sleep(0);
    expect(b.writes).toEqual([true, false]);
  });

  it('falha: espera retryMs antes de tentar de novo', async () => {
    vi.useFakeTimers();
    const { bridge, writes, setFail } = make(true);
    bridge.update(decideBridge(base));
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 10; i++) {
      bridge.update(decideBridge(base));
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(writes).toEqual([true]);
    expect(bridge.status.error).toBe('offline');
    setFail(false);
    await vi.advanceTimersByTimeAsync(3000);
    bridge.update(decideBridge(base));
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual([true, true]);
    expect(bridge.status).toMatchObject({ holyricsHidden: true, error: null });
  });

  it('release devolve o telão e zera o estado; sem ocultação, não envia', async () => {
    const { bridge, writes } = make();
    await bridge.release();
    expect(writes).toEqual([]);
    bridge.update(decideBridge(base));
    await sleep(0);
    const other: boolean[] = [];
    await bridge.release(500, async (h) => void other.push(h));
    expect(other).toEqual([false]);
    expect(bridge.status.holyricsHidden).toBeNull();
  });
});

describe('ponte do telão — servidor + simulador', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  let renderer: FakeRenderer | null = null;

  afterEach(async () => {
    renderer?.close();
    await ctx?.app.close();
    ctx = null;
    renderer = null;
  });

  async function setup(enabled: boolean) {
    ctx = await createTestApp({
      holyrics: {
        host: '127.0.0.1',
        port: 8091,
        token: '',
        pollIntervalMs: 20,
        requestTimeoutMs: 150,
        maxBackoffMs: 200,
        failureThreshold: 3,
        pollModifiers: true,
        fullRefreshMs: 5000,
        screenBridge: { enabled, unhideDelayMs: 100 },
      },
    });
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    await ctx.app.startSimulation();
    return { ctx, renderer, mock: ctx.app.sim.mock };
  }

  it('desligada (padrão): nunca escreve no Holyrics', async () => {
    const { mock } = await setup(false);
    await waitFor(() => renderer!.commands.length > 0);
    await sleep(150);
    expect(mock.displayWrites).toBe(0);
    expect(mock.publicHidden).toBe(false);
  });

  it('música oculta o Holyrics; texto avulso devolve; volta a ocultar', async () => {
    const { ctx, mock } = await setup(true);
    await waitFor(() => mock.publicHidden === true, 3000, 'ocultar com música');
    expect(ctx.app.status().bridge).toMatchObject({ enabled: true, canWrite: true, holyricsHidden: true });
    const texto = mock.songs.findIndex((s) => s.id === 'sim-texto');
    mock.present(texto, 0);
    await waitFor(() => mock.publicHidden === false, 3000, 'devolver com texto');
    mock.present(0, 0);
    await waitFor(() => mock.publicHidden === true, 3000, 'ocultar de novo');
  });

  it('nada no ar devolve depois da espera; fechar a projeção devolve; encerrar devolve', async () => {
    const { ctx: c, mock, renderer } = await setup(true);
    await waitFor(() => mock.publicHidden === true);
    mock.close();
    await waitFor(() => mock.publicHidden === false, 3000, 'nada no ar');
    mock.present(0, 0);
    await waitFor(() => mock.publicHidden === true);
    renderer.close();
    await waitFor(() => mock.publicHidden === false, 3000, 'sem projeção');
    const r2 = new FakeRenderer(c.url);
    await r2.opened;
    await waitFor(() => mock.publicHidden === true, 3000, 'projeção de volta');
    // Ctrl+C com a projeção ainda aberta: app.close() devolve o telão antes de parar o simulador.
    await c.app.close();
    ctx = null;
    r2.close();
    expect(mock.publicHidden).toBe(false);
  });

  it('botão desliga: devolve o telão e para de escrever', async () => {
    const { ctx, mock } = await setup(true);
    await waitFor(() => mock.publicHidden === true);
    const res = await control(ctx.url, 'bridge/enabled', { enabled: false });
    expect(res.status).toBeLessThan(300);
    await waitFor(() => mock.publicHidden === false);
    const writes = mock.displayWrites;
    mock.next();
    await sleep(150);
    expect(mock.displayWrites).toBe(writes);
    expect(ctx.app.status().bridge.enabled).toBe(false);
  });

  it('pedido inválido é recusado', async () => {
    const { ctx } = await setup(false);
    const res = await control(ctx.url, 'bridge/enabled', { enabled: 'sim' });
    expect(res.status).toBe(400);
  });
});
