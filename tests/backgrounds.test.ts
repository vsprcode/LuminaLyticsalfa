import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_BACKGROUNDS, findBackground, NO_SURFACE, parseCatalog } from '../src/engines/graphics/backgrounds.ts';
import { NO_DECOR } from '../src/engines/graphics/decor.ts';
import { NO_LIGHTING } from '../src/engines/graphics/lighting.ts';
import { FRAGMENT_SHADER } from '../src/engines/graphics/shaders.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, ROOT, waitFor } from './helpers.ts';

describe('catálogo de fundos', () => {
  it('themes/fundos.json de fábrica é válido e igual aos fundos embutidos', () => {
    const catalog = parseCatalog(JSON.parse(readFileSync(join(ROOT, 'themes', 'fundos.json'), 'utf8')));
    expect(catalog).toEqual(BUILTIN_BACKGROUNDS);
  });

  it('8 fundos; a Poeira dourada é independente (sem o violeta); o Palco demonstra a etapa 3; a Tinta neon é imagem reativa (Fase 9)', () => {
    expect(BUILTIN_BACKGROUNDS.map((b) => b.id)).toEqual(['violeta', 'poeira-dourada', 'azul-profundo', 'ambar', 'verde-agua', 'grafite', 'palco', 'tinta-neon']);
    expect(BUILTIN_BACKGROUNDS.find((b) => b.id === 'tinta-neon')!.image?.src).toBe('/imagens/tinta-neon.jpg');
    const dust = BUILTIN_BACKGROUNDS.find((b) => b.id === 'poeira-dourada')!;
    expect(dust.aurora).toBe(0);
    expect(dust.particles.enabled).toBe(true);
    expect(BUILTIN_BACKGROUNDS.filter((b) => b.particles.enabled).map((b) => b.id)).toEqual(['poeira-dourada', 'palco']);
  });

  it('fundos já aprovados não ganharam luz, decoração, textura nem câmera (visual inalterado)', () => {
    for (const id of ['violeta', 'poeira-dourada', 'azul-profundo', 'ambar', 'verde-agua', 'grafite']) {
      const b = BUILTIN_BACKGROUNDS.find((x) => x.id === id)!;
      expect(b.lighting, id).toEqual(NO_LIGHTING);
      expect(b.decor, id).toEqual(NO_DECOR);
      expect(b.surface, id).toEqual(NO_SURFACE);
      expect(b.highlight.glow, id).toBe(0);
      expect(b.particles.opacity, id).toBe(1);
      expect(b.particles.direction, id).toBe(90);
    }
  });

  it('o Palco usa os itens da 7.1 a 7.5 (menos decorativos)', () => {
    const p = BUILTIN_BACKGROUNDS.find((x) => x.id === 'palco')!;
    expect(p.surface).toMatchObject({ texture: 'grain' });
    expect(p.surface.camera).toBeGreaterThan(0);
    expect(p.surface.blur).toBeGreaterThan(0);
    for (const k of ['ambient', 'radial', 'rays', 'pulse', 'reactive', 'bloom'] as const) expect(p.lighting[k], k).toBeGreaterThan(0);
    expect(p.particles.direction).not.toBe(90);
    expect(p.particles.opacity).toBeLessThan(1);
    expect(p.particles.depthBlur).toBeGreaterThan(0);
    // Moldura e linha retiradas a pedido do operador (01/12); a camada decorativa segue disponível.
    expect(p.decor).toEqual(NO_DECOR);
    expect(p.highlight.glow).toBeGreaterThan(0);
  });

  it('JSON inválido: descarta itens ruins, ids repetidos; vazio = null', () => {
    expect(parseCatalog(null)).toBeNull();
    expect(parseCatalog({ backgrounds: [] })).toBeNull();
    const c = parseCatalog({ backgrounds: [{ id: 'A B', name: 'x' }, { id: 'ok', name: 'Ok' }, { id: 'ok', name: 'Dup' }, { id: 'sem-nome' }] });
    expect(c?.map((b) => b.id)).toEqual(['ok']);
  });

  it('id desconhecido cai no Violeta', () => {
    expect(findBackground(BUILTIN_BACKGROUNDS, 'nao-existe').id).toBe('violeta');
  });

  it('shader do fundo: linha de luz sem pow() com base negativa', () => {
    expect(FRAGMENT_SHADER).not.toMatch(/pow\(/);
  });
});

describe('seletor de fundos (painel → servidor → projeção)', () => {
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

  it('status traz o catálogo e o fundo atual (Violeta, sem partículas)', async () => {
    const { ctx } = await setup();
    const s = ctx.app.status();
    expect(s.backgrounds.length).toBe(8);
    expect(s.graphics).toMatchObject({ background: 'violeta', aurora: 1 });
    expect(s.graphics.particles.enabled).toBe(false);
  });

  it('clicar num fundo: aplica, liga o fundo animado, salva e avisa a projeção', async () => {
    const { ctx, renderer } = await setup();
    const res = await control(ctx.url, 'graphics/background', { id: 'poeira-dourada' });
    expect(res.status).toBeLessThan(300);
    const g = ctx.app.status().graphics;
    expect(g).toMatchObject({ enabled: true, background: 'poeira-dourada', aurora: 0 });
    expect(g.particles.enabled).toBe(true);
    expect(saves).toBe(1);
    await waitFor(() => renderer.messages.some((m) => m.type === 'graphics'));
    const msg = renderer.messages.find((m) => m.type === 'graphics') as Extract<ServerMessage, { type: 'graphics' }>;
    expect(msg.graphics.background).toBe('poeira-dourada');
    expect(msg.graphics.particles.lineY).toBeGreaterThan(0);
  });

  it('fundo desconhecido ou pedido de outro site é recusado sem mudar nada', async () => {
    const { ctx } = await setup();
    expect((await control(ctx.url, 'graphics/background', { id: 'nao-existe' })).status).toBe(400);
    expect((await control(ctx.url, 'graphics/background', { id: 'ambar' }, 'http://evil.example')).status).toBe(403);
    expect(ctx.app.status().graphics.background).toBe('violeta');
    expect(saves).toBe(0);
  });
});
