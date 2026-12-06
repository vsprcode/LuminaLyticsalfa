import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { capLuminance, DEFAULT_PALETTE, hexToRgb, luminance, rgbToHex, safePalette } from '../src/engines/graphics/palette.ts';
import { AdaptiveQuality, MAX_RENDER_PIXELS, renderSize } from '../src/engines/graphics/quality.ts';
import { FRAGMENT_SHADER, VERTEX_SHADER } from '../src/engines/graphics/shaders.ts';
import { DEFAULT_PARTICLES } from '../src/engines/graphics/particles.ts';
import { DEFAULT_LOOK } from '../src/engines/graphics/backgrounds.ts';
import { backgroundVisible } from '../src/engines/graphics/visibility.ts';
import { sanitizeGraphicsReport } from '../src/server/app.ts';
import { ConfigStore, normalizeConfig } from '../src/server/config.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, waitFor } from './helpers.ts';
import WebSocket from 'ws';

describe('paleta e legibilidade', () => {
  it('converte cores sem perder valor', () => {
    expect(rgbToHex(hexToRgb('#5865d8'))).toBe('#5865d8');
    expect(rgbToHex(hexToRgb('80FF00'))).toBe('#80ff00');
  });

  it('cor clara demais é escurecida mantendo o tom', () => {
    const white = capLuminance([1, 1, 1], 0.3);
    expect(luminance(white)).toBeLessThanOrEqual(0.3001);
    const yellow = capLuminance(hexToRgb('#ffff00'), 0.3);
    expect(yellow[0]).toBeCloseTo(yellow[1], 6);
    expect(yellow[2]).toBe(0);
  });

  it('cores escuras não mudam', () => {
    expect(capLuminance(hexToRgb('#080b19'), 0.3)).toEqual(hexToRgb('#080b19'));
  });

  it('paleta segura: fundo de base bem escuro, luzes até o limite, inválidas viram o padrão', () => {
    const p = safePalette({ background: '#ffffff', primary: '#ffffff', secondary: 'azul' });
    expect(luminance(p.background)).toBeLessThanOrEqual(0.0501);
    expect(luminance(p.primary)).toBeLessThanOrEqual(0.3001);
    expect(rgbToHex(p.secondary)).toBe(DEFAULT_PALETTE.secondary);
  });

  it('a paleta padrão (cores do prompt) já é legível sem ajuste nas luzes', () => {
    const p = safePalette(DEFAULT_PALETTE);
    expect(rgbToHex(p.primary)).toBe(DEFAULT_PALETTE.primary);
    expect(rgbToHex(p.secondary)).toBe(DEFAULT_PALETTE.secondary);
  });
});

describe('qualidade adaptativa', () => {
  it('desce um nível depois de 3 s seguidos abaixo de 50 FPS', () => {
    const q = new AdaptiveQuality('auto');
    expect(q.report(40).changed).toBe(false);
    expect(q.report(40).changed).toBe(false);
    const d = q.report(40);
    expect(d.changed).toBe(true);
    expect(d.level).toBe('medium');
  });

  it('um segundo bom no meio zera a contagem (não desce por um tranco isolado)', () => {
    const q = new AdaptiveQuality('auto');
    q.report(40);
    q.report(40);
    q.report(60);
    q.report(40);
    expect(q.level).toBe('high');
  });

  it('sobe só depois de 10 s estáveis (histerese)', () => {
    const q = new AdaptiveQuality('auto');
    for (let i = 0; i < 3; i++) q.report(30);
    expect(q.level).toBe('medium');
    for (let i = 0; i < 9; i++) expect(q.report(60).changed).toBe(false);
    expect(q.report(60).level).toBe('high');
  });

  it('abaixo do nível mais baixo pede a reserva', () => {
    const q = new AdaptiveQuality('auto');
    for (let i = 0; i < 9; i++) q.report(10);
    expect(q.level).toBe('low');
    expect(q.inFallback).toBe(true);
  });

  it('modo fixo não muda sozinho', () => {
    const q = new AdaptiveQuality('medium');
    for (let i = 0; i < 20; i++) q.report(5);
    expect(q.level).toBe('medium');
    expect(q.inFallback).toBe(false);
  });

  it('desenho em fração da resolução, com teto para 4K', () => {
    expect(renderSize(1920, 1080, 'medium')).toEqual({ width: 960, height: 540 });
    const k4 = renderSize(3840, 2160, 'high');
    expect(k4.width * k4.height).toBeLessThanOrEqual(MAX_RENDER_PIXELS * 1.01);
    expect(k4.width / k4.height).toBeCloseTo(16 / 9, 2);
  });
});

describe('quando o fundo aparece', () => {
  it('F10 (tela preta) apaga; letra, F8, F9, slide vazio e sem apresentação mostram o fundo', () => {
    expect(backgroundVisible('black')).toBe(false);
    expect(backgroundVisible('text')).toBe(true);
    expect(backgroundVisible('clear')).toBe(true);
  });
});

describe('shader (conferência estática; a compilação real é no navegador)', () => {
  it('WebGL2: versão na primeira linha', () => {
    expect(VERTEX_SHADER.startsWith('#version 300 es')).toBe(true);
    expect(FRAGMENT_SHADER.startsWith('#version 300 es')).toBe(true);
  });

  it('toda variável enviada pelo motor está declarada no shader', () => {
    for (const name of ['uTime', 'uRes', 'uBg', 'uC1', 'uC2', 'uSpeed', 'uScrim', 'uAurora', 'uAlpha', 'uReveal', 'uMask', 'uCam', 'uTexKind', 'uTexAmt', 'uBlur']) {
      expect(FRAGMENT_SHADER, name).toMatch(new RegExp(`uniform\\s+\\w+\\s+${name};`));
    }
    expect(VERTEX_SHADER).toMatch(/in vec2 aPos;/);
  });

  it('chaves e parênteses balanceados', () => {
    for (const src of [VERTEX_SHADER, FRAGMENT_SHADER]) {
      const count = (c: string) => src.split(c).length - 1;
      expect(count('{')).toBe(count('}'));
      expect(count('(')).toBe(count(')'));
    }
  });
});

describe('configuração do fundo', () => {
  it('padrões: desligado, qualidade automática, cores do prompt', () => {
    const g = normalizeConfig({}).display.graphics;
    expect(g).toEqual({ enabled: false, background: 'violeta', quality: 'auto', speed: 1, scrim: 0.5, ...DEFAULT_LOOK });
    expect(g.palette).toEqual(DEFAULT_PALETTE);
    expect(g.particles).toEqual(DEFAULT_PARTICLES);
  });

  it('valores inválidos voltam ao padrão; cores são normalizadas', () => {
    const g = normalizeConfig({
      display: { graphics: { enabled: 'sim', quality: 'ultra', palette: { background: '112233', primary: 'red', secondary: '#ABCDEF' }, speed: 9, scrim: -1 } },
    }).display.graphics;
    expect(g.enabled).toBe(false);
    expect(g.quality).toBe('auto');
    expect(g.palette).toEqual({ background: '#112233', primary: DEFAULT_PALETTE.primary, secondary: '#abcdef' });
    expect(g.speed).toBe(2);
    expect(g.scrim).toBe(0);
  });
});

describe('relatório do fundo vindo da projeção', () => {
  it('aceita só valores esperados e corta textos', () => {
    expect(sanitizeGraphicsReport({ renderer: 'webgl', level: 'high', fps: 59.6, error: null })).toEqual({
      renderer: 'webgl',
      level: 'high',
      fps: 60,
      error: null,
    });
    expect(sanitizeGraphicsReport({ renderer: 'hack', level: 'high' })).toBeNull();
    expect(sanitizeGraphicsReport('x')).toBeNull();
    const long = sanitizeGraphicsReport({ renderer: 'fallback', level: 'low', fps: 1e9, error: 'a\nb'.repeat(200) });
    expect(long?.fps).toBeNull();
    expect(long?.error?.length).toBeLessThanOrEqual(200);
    expect(long?.error).not.toMatch(/\n/);
  });
});

describe('botão do fundo (painel → servidor → projeção)', () => {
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

  it('liga: salva, avisa a projeção na hora e as próximas letras levam a configuração', async () => {
    ctx = await createTestApp({}, { persist: () => void saves++ });
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    const res = await control(ctx.url, 'graphics/enabled', { enabled: true });
    expect(res.status).toBeLessThan(300);
    expect(saves).toBe(1);
    expect(ctx.app.status().graphics.enabled).toBe(true);
    await waitFor(() => renderer!.messages.some((m) => m.type === 'graphics'));
    const msg = renderer.messages.find((m) => m.type === 'graphics') as Extract<ServerMessage, { type: 'graphics' }>;
    expect(msg.graphics.enabled).toBe(true);
    await ctx.app.startSimulation();
    await waitFor(() => renderer!.commands.length > 0);
    expect(renderer.last?.graphics?.enabled).toBe(true);
  });

  it('pedido inválido ou de outro site é recusado', async () => {
    ctx = await createTestApp({}, { persist: () => void saves++ });
    expect((await control(ctx.url, 'graphics/enabled', { enabled: 1 })).status).toBe(400);
    expect((await control(ctx.url, 'graphics/enabled', { enabled: true }, 'http://evil.example')).status).toBe(403);
    expect(ctx.app.status().graphics.enabled).toBe(false);
    expect(saves).toBe(0);
  });

  it('o painel recebe o estado informado pela projeção; a pré-visualização é ignorada', async () => {
    ctx = await createTestApp();
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    const preview = new WebSocket(`${ctx.url.replace('http', 'ws')}/ws?role=renderer&preview=1`, { origin: ctx.url });
    await new Promise((res) => preview.once('open', res));
    preview.send(JSON.stringify({ type: 'graphics', report: { renderer: 'fallback', level: 'low', fps: 1, error: 'preview' } }));
    renderer.ws.send(JSON.stringify({ type: 'graphics', report: { renderer: 'webgl', level: 'medium', fps: 58, error: null } }));
    await waitFor(() => ctx!.app.status().graphicsReport !== null);
    expect(ctx.app.status().graphicsReport).toEqual({ renderer: 'webgl', level: 'medium', fps: 58, error: null });
    preview.close();
  });
});

describe('a escolha do fundo fica salva', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('grava só o ligado/desligado, sem apagar token, destaque nem outros campos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motor-bg-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'default.json'), '{}');
    writeFileSync(join(dir, 'local.json'), JSON.stringify({ holyrics: { token: 'segredo' }, display: { typography: { emphasis: true } } }));
    const store = new ConfigStore(dir);
    store.config.display.graphics.enabled = true;
    store.persistLocal();
    const saved = JSON.parse(readFileSync(join(dir, 'local.json'), 'utf8'));
    expect(saved.display.graphics).toEqual({ enabled: true, background: 'violeta' });
    expect(saved.display.typography.emphasis).toBe(true);
    expect(saved.holyrics.token).toBe('segredo');
    expect(new ConfigStore(dir).config.display.graphics.enabled).toBe(true);
  });
});
