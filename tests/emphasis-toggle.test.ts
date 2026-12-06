import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigStore } from '../src/server/config.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';

describe('botão de destaque (painel → servidor → projeção)', () => {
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

  it('liga: muda a configuração, salva e reexibe a letra com a nova tipografia', async () => {
    const { ctx, renderer } = await setup();
    expect(ctx.app.status().typography.emphasis).toBe(false);
    const res = await control(ctx.url, 'typography/emphasis', { enabled: true });
    expect(res.status).toBeLessThan(300);
    expect(ctx.app.status().typography.emphasis).toBe(true);
    expect(saves).toBe(1);
    await waitFor(() => renderer.messages.some((m) => m.type === 'reanimate'));
    const msg = renderer.messages.find((m) => m.type === 'reanimate') as Extract<ServerMessage, { type: 'reanimate' }>;
    expect(msg.typography?.emphasis).toBe(true);
  });

  it('as próximas letras já saem com a nova escolha', async () => {
    const { ctx, renderer } = await setup();
    await control(ctx.url, 'typography/emphasis', { enabled: true });
    await ctx.app.startSimulation();
    await waitFor(() => renderer.commands.length > 0);
    expect(renderer.last?.typography?.emphasis).toBe(true);
    await control(ctx.url, 'typography/emphasis', { enabled: false });
    ctx.app.sim.mock.next();
    await waitFor(() => renderer.last?.typography?.emphasis === false);
  });

  it('pedido inválido é recusado sem mudar nada', async () => {
    const { ctx } = await setup();
    const res = await control(ctx.url, 'typography/emphasis', { enabled: 'sim' });
    expect(res.status).toBe(400);
    expect(ctx.app.status().typography.emphasis).toBe(false);
    expect(saves).toBe(0);
  });

  it('pedido de outro site é recusado (proteção contra CSRF)', async () => {
    const { ctx } = await setup();
    const res = await control(ctx.url, 'typography/emphasis', { enabled: true }, 'http://evil.example');
    expect(res.status).toBe(403);
    expect(ctx.app.status().typography.emphasis).toBe(false);
  });
});

describe('a escolha fica salva no local.json', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('grava o destaque sem apagar o token nem outros campos, e volta ligado ao reiniciar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motor-cfg-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'default.json'), '{}');
    writeFileSync(
      join(dir, 'local.json'),
      JSON.stringify({ holyrics: { token: 'segredo' }, projection: { lan: true }, display: { typography: { emphasis: false } } }),
    );
    const store = new ConfigStore(dir);
    store.config.display.typography.emphasis = true;
    store.persistLocal();
    const saved = JSON.parse(readFileSync(join(dir, 'local.json'), 'utf8'));
    expect(saved.display.typography.emphasis).toBe(true);
    expect(saved.holyrics.token).toBe('segredo');
    expect(saved.projection.lan).toBe(true);
    // "Reinício": nova leitura dos arquivos.
    expect(new ConfigStore(dir).config.display.typography.emphasis).toBe(true);
  });
});
