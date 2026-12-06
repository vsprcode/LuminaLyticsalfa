import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OperationState, ServerMessage } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, ROOT, waitFor } from './helpers.ts';

/** Último estado "Ao vivo" que o telão recebeu. */
function lastOperation(r: FakeRenderer): OperationState | null {
  const ops = r.messages.filter((m): m is Extract<ServerMessage, { type: 'operation' }> => m.type === 'operation');
  return ops.at(-1)?.operation ?? null;
}

describe('Ao vivo (Fase 7, etapa A) — servidor', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  let renderer: FakeRenderer | null = null;

  afterEach(async () => {
    renderer?.close();
    await ctx?.app.close();
    ctx = null;
    renderer = null;
  });

  async function setup(bridge: boolean) {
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
        screenBridge: { enabled: bridge, unhideDelayMs: 100 },
      },
    });
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    return { ctx, renderer };
  }

  it('o telão recebe o estado ao conectar: tudo normal', async () => {
    const { renderer } = await setup(false);
    await waitFor(() => lastOperation(renderer) !== null);
    expect(lastOperation(renderer)).toEqual({ emergency: false, paused: false, hidden: false, black: false, standby: false, handedOver: false });
  });

  it('emergência, pausar, ocultar e tela preta: ligam, desligam e chegam ao telão', async () => {
    const { ctx, renderer } = await setup(false);
    for (const [action, key] of [
      ['live/emergency', 'emergency'],
      ['live/pause', 'paused'],
      ['live/hide', 'hidden'],
      ['live/black', 'black'],
    ] as const) {
      expect((await control(ctx.url, action, { enabled: true })).status).toBeLessThan(300);
      expect(ctx.app.status().operation[key]).toBe(true);
      await waitFor(() => lastOperation(renderer)?.[key] === true, 2000, action);
      expect((await control(ctx.url, action, { enabled: false })).status).toBeLessThan(300);
      await waitFor(() => lastOperation(renderer)?.[key] === false, 2000, `${action} desligar`);
    }
    expect((await control(ctx.url, 'live/black', { enabled: 'sim' })).status).toBe(400);
    expect((await control(ctx.url, 'live/black', {})).status).toBe(400);
  });

  it('não fica salvo: um servidor novo começa normal (sem tela preta esquecida)', async () => {
    const { ctx } = await setup(false);
    await control(ctx.url, 'live/black', { enabled: true });
    await control(ctx.url, 'live/emergency', { enabled: true });
    await ctx.app.close();
    renderer?.close();
    const again = await setup(false);
    expect(again.ctx.app.status().operation).toMatchObject({ emergency: false, black: false });
  });

  it('ponte ligada: música tira da espera; Esc (nada no ar) põe em espera depois que o Holyrics volta', async () => {
    const { ctx, renderer } = await setup(true);
    await ctx.app.startSimulation();
    const mock = ctx.app.sim.mock;
    await waitFor(() => mock.publicHidden === true, 3000, 'música no ar');
    await waitFor(() => lastOperation(renderer)?.standby === false, 2000, 'motor ativo');
    mock.close(); // Esc no Holyrics
    await waitFor(() => mock.publicHidden === false, 3000, 'Holyrics de volta');
    await waitFor(() => lastOperation(renderer)?.standby === true, 2000, 'motor em espera');
    mock.present(0, 0); // lançou o slide da música
    await waitFor(() => lastOperation(renderer)?.standby === false, 2000, 'motor ativo de novo');
  });

  it('ponte desligada: nunca entra em espera sozinho (operação manual)', async () => {
    const { ctx, renderer } = await setup(false);
    await ctx.app.startSimulation();
    ctx.app.sim.mock.close();
    await waitFor(() => lastOperation(renderer) !== null);
    await new Promise((r) => setTimeout(r, 300));
    expect(lastOperation(renderer)?.standby).toBe(false);
  });

  it('"Voltar ao Holyrics": desliga a ponte, devolve o telão e põe o motor em espera; o mesmo botão ou religar a ponte desfaz', async () => {
    const { ctx, renderer } = await setup(true);
    await ctx.app.startSimulation();
    const mock = ctx.app.sim.mock;
    await waitFor(() => mock.publicHidden === true, 3000, 'música no ar');
    expect((await control(ctx.url, 'live/holyrics')).status).toBe(400);
    expect((await control(ctx.url, 'live/holyrics', { enabled: true })).status).toBeLessThan(300);
    await waitFor(() => mock.publicHidden === false, 3000, 'Holyrics de volta');
    expect(ctx.app.status().bridge.enabled).toBe(false);
    await waitFor(() => lastOperation(renderer)?.standby === true && lastOperation(renderer)?.handedOver === true, 2000, 'espera');
    // música no ar continua com o Holyrics (é o objetivo do botão)
    await new Promise((r) => setTimeout(r, 200));
    expect(mock.publicHidden).toBe(false);
    // "Voltar ao motor" (mesmo botão): religa a ponte e a música volta para o motor
    expect((await control(ctx.url, 'live/holyrics', { enabled: false })).status).toBeLessThan(300);
    expect(ctx.app.status().bridge.enabled).toBe(true);
    await waitFor(() => mock.publicHidden === true, 3000, 'motor de volta com a música');
    await waitFor(() => lastOperation(renderer)?.standby === false && lastOperation(renderer)?.handedOver === false, 2000, 'ativo');
    // de novo, desfazendo pelo botão da ponte
    await control(ctx.url, 'live/holyrics', { enabled: true });
    await waitFor(() => mock.publicHidden === false, 3000, 'Holyrics de novo');
    expect((await control(ctx.url, 'bridge/enabled', { enabled: true })).status).toBeLessThan(300);
    await waitFor(() => mock.publicHidden === true, 3000, 'motor de volta pela ponte');
    expect(lastOperation(renderer)?.handedOver).toBe(false);
  });
});

describe('Ao vivo — telão e painel', () => {
  const renderer = readFileSync(resolve(ROOT, 'src/renderer/main.ts'), 'utf8');
  const css = readFileSync(resolve(ROOT, 'src/renderer/style.css'), 'utf8');
  const html = readFileSync(resolve(ROOT, 'src/dashboard/index.html'), 'utf8');

  it('emergência, tela preta e espera são CSS no palco (não dependem do motor gráfico)', () => {
    expect(css).toContain('.stage--blackout::after');
    expect(css).toContain('.stage--emergency .block');
    expect(renderer).toContain("stageEl.classList.toggle('stage--emergency', op.emergency)");
    expect(renderer).toContain("stageEl.classList.toggle('stage--blackout', op.black || op.standby)");
    // falha no fundo não impede o resto
    expect(renderer).toMatch(/try \{\s*background\?\.setPaused/);
  });

  it('em emergência e pausa a letra entra sem animação; emergência sem composição tipográfica', () => {
    expect(renderer).toContain('quiet() ? { ...showOptions, animate: false } : showOptions');
    expect(renderer).toContain('live.emergency ? null : composeLyric(decision.lines, lastTypography)');
  });

  it('a mesa oferece os controles ao vivo e o cabeçalho abre o telão em qualquer área', () => {
    const live = html.indexOf('control--live');
    expect(live).toBeGreaterThan(html.indexOf('id="h-ctrl"'));
    expect(live).toBeLessThan(html.indexOf('id="theme-title"'));
    for (const id of ['live-emergency', 'live-pause', 'live-audio', 'live-hide', 'live-black', 'live-holyrics', 'open-projection']) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('id="live-banner"');
  });
});
