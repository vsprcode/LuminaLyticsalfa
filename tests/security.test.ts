import { request } from 'node:http';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';

let ctx: Awaited<ReturnType<typeof createTestApp>>;

beforeEach(async () => {
  ctx = await createTestApp();
});
afterEach(async () => {
  await ctx.app.close();
});

function rawRequest(path: string, headers: Record<string, string>, method = 'GET', body = ''): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: ctx.port, path, method, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('segurança do servidor local', () => {
  it('escuta só em 127.0.0.1 por padrão', () => {
    expect(ctx.config.server.host).toBe('127.0.0.1');
  });

  it('recusa Host estranho (proteção contra DNS rebinding)', async () => {
    expect(await rawRequest('/local/status', { Host: 'evil.example:80' })).toBe(421);
    expect(await rawRequest('/local/status', { Host: `127.0.0.1:${ctx.port}` })).toBe(200);
  });

  it('rotas de controle exigem a própria origem e JSON (proteção contra CSRF)', async () => {
    expect((await control(ctx.url, 'disconnect', {}, 'http://evil.example')).status).toBe(403);
    const noOrigin = await rawRequest('/control/disconnect', { Host: `127.0.0.1:${ctx.port}`, 'Content-Type': 'application/json' }, 'POST', '{}');
    expect(noOrigin).toBe(403);
    const textPlain = await rawRequest(
      '/control/disconnect',
      { Host: `127.0.0.1:${ctx.port}`, Origin: ctx.url, 'Content-Type': 'text/plain' },
      'POST',
      '{}',
    );
    expect(textPlain).toBe(415);
    expect((await control(ctx.url, 'disconnect')).status).toBe(200);
  });

  it('WebSocket recusa outra origem', async () => {
    const evil = new FakeRenderer(ctx.url, { origin: 'http://evil.example' });
    await expect(evil.opened).rejects.toThrow(/403/);
  });

  it('token nunca aparece no status, no histórico nem no WebSocket', async () => {
    const secret = 'segredo-super-secreto-123';
    const renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    ctx.app.connect({ host: '127.0.0.1', port: 9, token: secret });
    await waitFor(() => ctx.app.controller.machine.consecutiveFailures > 0, 3000);
    const status = JSON.stringify(ctx.app.status());
    const logs = JSON.stringify(ctx.app.logger.recent(500));
    const ws = JSON.stringify(renderer.messages);
    expect(status).not.toContain(secret);
    expect(logs).not.toContain(secret);
    expect(ws).not.toContain(secret);
    expect(ctx.app.status().connection.tokenConfigured).toBe(true);
    renderer.close();
  });

  it('trocar o endereço sem informar token descarta o token salvo', async () => {
    ctx.app.connect({ host: '127.0.0.1', port: 9, token: 'abc123' });
    ctx.app.connect({ host: '10.0.0.99', port: 9 });
    expect(ctx.app.config.holyrics.token).toBe('');
    ctx.app.disconnect();
  });

  it('gatilho exige a chave', async () => {
    const bad = await fetch(`${ctx.url}/hooks/holyrics?key=errada`, { method: 'POST' });
    expect(bad.status).toBe(403);
    const good = await fetch(`${ctx.url}/hooks/holyrics?key=chave-de-teste-1234`, { method: 'POST' });
    expect(good.status).toBe(204);
  });

  it('arquivos estáticos não escapam da pasta dist (path traversal)', async () => {
    const status = await rawRequest('/..%2f..%2fpackage.json', { Host: `127.0.0.1:${ctx.port}` });
    expect(status).toBe(404);
    const status2 = await rawRequest('/dashboard/..%2f..%2fconfig%2fdefault.json', { Host: `127.0.0.1:${ctx.port}` });
    expect(status2).toBe(404);
  });

  it('endereço do Holyrics inválido é recusado', async () => {
    const res = await control(ctx.url, 'connect', { host: 'http://x/y', port: 8091 });
    expect(res.status).toBe(400);
  });

  it('corpo grande demais é recusado', async () => {
    const big = JSON.stringify({ host: 'a'.repeat(70 * 1024) });
    const res = await fetch(`${ctx.url}/control/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ctx.url },
      body: big,
    }).catch(() => null);
    expect(res === null || res.status === 413).toBe(true);
  });
});

describe('celular como telão (rede local, desligado por padrão)', () => {
  const LAN_IP = '192.168.50.7';

  function httpGet(port: number, path: string, headers: Record<string, string> = {}, method = 'GET', body = ''): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  /** Lê a chave da projeção pelo status local (só o painel local enxerga o endereço). */
  async function projectionKeyOf(port: number): Promise<string> {
    const local = await httpGet(port, '/local/status', { Host: `127.0.0.1:${port}` });
    const urls = (JSON.parse(local.body) as { projection: { urls: string[] } }).projection.urls;
    const first = urls[0];
    if (!first) return '';
    return new URL(first).searchParams.get('key') ?? '';
  }

  it('sem a opção ligada, o endereço da rede local é recusado', async () => {
    const r = await httpGet(ctx.port, '/renderer/', { Host: `${LAN_IP}:${ctx.port}` });
    expect(r.status).toBe(421);
  });

  it('com a opção: a projeção exige a chave e abre com ela', async () => {
    const lan = await createTestApp({ projection: { lan: true } }, { lanAddresses: () => [LAN_IP] });
    try {
      const key = await projectionKeyOf(lan.port);
      expect(key.length).toBeGreaterThanOrEqual(32);
      const remote = { Host: `${LAN_IP}:${lan.port}` };
      expect((await httpGet(lan.port, '/renderer/', remote)).status).toBe(403);
      expect((await httpGet(lan.port, '/renderer/?key=errada', remote)).status).toBe(403);
      expect((await httpGet(lan.port, `/renderer/?key=${key}`, remote)).status).toBe(200);
    } finally {
      await lan.app.close();
    }
  });

  it('pela rede, painel, status, hook e controle ficam fechados', async () => {
    const lan = await createTestApp({ projection: { lan: true } }, { lanAddresses: () => [LAN_IP] });
    try {
      const remote = { Host: `${LAN_IP}:${lan.port}` };
      expect((await httpGet(lan.port, '/local/status', remote)).status).toBe(403);
      expect((await httpGet(lan.port, '/dashboard/', remote)).status).toBe(403);
      expect((await httpGet(lan.port, '/hooks/holyrics?key=x', remote)).status).toBe(403);
      const control = await httpGet(
        lan.port,
        '/control/disconnect',
        { ...remote, Origin: `http://${LAN_IP}:${lan.port}`, 'Content-Type': 'application/json' },
        'POST',
        '{}',
      );
      expect(control.status).toBe(405);
    } finally {
      await lan.app.close();
    }
  });

  it('WebSocket pela rede: só a projeção, com a chave, nunca a prévia', async () => {
    const lan = await createTestApp({ projection: { lan: true } }, { lanAddresses: () => [LAN_IP] });
    try {
      const key = await projectionKeyOf(lan.port);
      const attempt = (query: string) =>
        new Promise<string>((resolve) => {
          const ws = new WebSocket(`ws://127.0.0.1:${lan.port}/ws?${query}`, {
            headers: { Host: `${LAN_IP}:${lan.port}`, Origin: `http://${LAN_IP}:${lan.port}` },
          });
          ws.once('open', () => {
            ws.close();
            resolve('open');
          });
          ws.once('unexpected-response', (_req, res) => resolve(String(res.statusCode)));
          ws.once('error', () => resolve('error'));
        });
      expect(await attempt(`role=renderer&key=${key}`)).toBe('open');
      expect(await attempt('role=renderer')).toBe('403');
      expect(await attempt(`role=renderer&preview=1&key=${key}`)).toBe('403');
      expect(await attempt(`role=dashboard&key=${key}`)).toBe('403');
    } finally {
      await lan.app.close();
    }
  });
});

