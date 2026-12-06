import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveTheme } from '../src/engines/themes/apply.ts';
import { FONT_KEYS } from '../src/engines/themes/fonts.ts';
import { scaleLook, validateTheme, THEME_SCHEMA_VERSION } from '../src/engines/themes/schema.ts';
import { BUILTIN_BACKGROUNDS, findBackground } from '../src/engines/graphics/backgrounds.ts';
import { normalizeConfig } from '../src/server/config.ts';
import { loadThemeDir } from '../src/server/themes.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { control, createTestApp, FakeRenderer, ROOT, waitFor } from './helpers.ts';

const lib = loadThemeDir(join(ROOT, 'themes', 'temas'));
const base = normalizeConfig({}).display.animation;

describe('9.2 biblioteca inicial', () => {
  it('os temas de fábrica existem e são válidos (6 originais + Tinta neon, Fase 9)', () => {
    expect(lib.problems).toEqual([]);
    expect(lib.themes.map((t) => t.name).sort()).toEqual(['Atmosfera', 'Cinematográfico', 'Elegante', 'Imersivo', 'Minimalista', 'Tinta neon', 'Órbita']);
  });

  it('cada tema traz os 10 itens da 9.1', () => {
    for (const t of lib.themes) {
      expect(t.colors.text, t.id).toMatch(/^#/); // paleta
      expect(FONT_KEYS, t.id).toContain(t.typography.fontFamily); // tipografia + layouts
      expect(t.motion.entry, t.id).toBeTruthy(); // animações + transições
      expect(findBackground(BUILTIN_BACKGROUNDS, t.graphics.background).id, t.id).toBe(t.graphics.background); // fundo existe
      expect(t.graphics.intensity, t.id).toBeGreaterThan(0); // intensidade gráfica
      expect(t.audio.bass.style, t.id).toBeTruthy(); // comportamento audiorreativo
    }
  });

  it('temas usam os 4 estilos de bass pedidos pelo operador', () => {
    expect(new Set(lib.themes.map((t) => t.audio.bass.style))).toEqual(new Set(['linha', 'ondas', 'equalizador', 'gravitacional']));
  });
});

describe('9.3 validação de schema e versionamento', () => {
  const ok = JSON.parse(readFileSync(join(ROOT, 'themes', 'temas', 'orbita.json'), 'utf8'));

  it('um tema mínimo é aceito e completado com padrões', () => {
    const r = validateTheme({ schemaVersion: 1, id: 'meu-tema', name: 'Meu tema' });
    expect(r.ok).toBe(true);
    expect(r.theme?.version).toBe(1);
    expect(r.theme?.typography.fontFamily).toBe('sistema');
  });
  it('textura da letra (Fase 9): ausente = limpa; valores inválidos apontam o campo', () => {
    // sem textura declarada → tudo zerado (temas antigos não mudam de aparência)
    const limpa = validateTheme({ schemaVersion: 1, id: 'sem-tex', name: 'Sem textura' });
    expect(limpa.theme?.typography.texture).toEqual({ grain: 0, rough: 0, blend: 'overlay' });
    // valores válidos passam
    const tex = validateTheme({ ...ok, typography: { texture: { grain: 0.5, rough: 0.2, blend: 'multiply' } } });
    expect(tex.ok).toBe(true);
    expect(tex.theme?.typography.texture).toEqual({ grain: 0.5, rough: 0.2, blend: 'multiply' });
    // fora da faixa / mistura desconhecida → erro no campo certo (validação estrita do tema)
    const ruim = validateTheme({ ...ok, typography: { texture: { grain: -1, rough: 9, blend: 'neon' } } });
    expect(ruim.ok).toBe(false);
    expect(ruim.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^typography\.texture\.grain: /),
        expect.stringMatching(/^typography\.texture\.rough: /),
        expect.stringMatching(/^typography\.texture\.blend: /),
      ]),
    );
  });
  it('textura: o config ao vivo clampa (runtime tolerante, ao contrário do tema)', () => {
    const c = normalizeConfig({ display: { typography: { texture: { grain: 5, rough: -2, blend: 'neon' } } } });
    expect(c.display.typography.texture).toEqual({ grain: 1, rough: 0, blend: 'overlay' });
    // sem textura declarada no config → limpa
    expect(normalizeConfig({}).display.typography.texture).toEqual({ grain: 0, rough: 0, blend: 'overlay' });
  });

  it('erros apontam o campo e o motivo', () => {
    const r = validateTheme({ ...ok, schemaVersion: 2, id: 'Ruim!', colors: { text: 'branco' }, motion: { entry: 'pular' }, typography: { fontFamily: 'Comic Sans' }, extra: 1 });
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^schemaVersion: versão 2 não suportada/),
        expect.stringMatching(/^id: /),
        expect.stringMatching(/^colors\.text: precisa ser uma cor/),
        expect.stringMatching(/^motion\.entry: precisa ser um de/),
        expect.stringMatching(/^typography\.fontFamily: precisa ser um de/),
        'extra: campo desconhecido',
      ]),
    );
  });

  it(`versão do formato obrigatória (${THEME_SCHEMA_VERSION})`, () => {
    const { schemaVersion: _, ...noVersion } = ok;
    expect(validateTheme(noVersion).errors[0]).toMatch(/^schemaVersion: obrigatório/);
  });

  it('não aceita CSS livre (fonte só por nome) nem campos estranhos no fundo', () => {
    expect(validateTheme({ ...ok, typography: { fontFamily: "x'; } body { display:none" } }).ok).toBe(false);
    expect(validateTheme({ ...ok, graphics: { background: 'violeta', look: { script: 1 } } }).errors[0]).toMatch(/graphics\.look\.script/);
  });
});

describe('9.5 aplicação do tema (motores independentes)', () => {
  const t = lib.themes.find((x) => x.id === 'elegante')!;
  const r = resolveTheme(t, base, BUILTIN_BACKGROUNDS);

  it('tipografia, animação, fundo e áudio saem do tema', () => {
    expect(r.typography).toMatchObject({ fontFamily: 'elegante', fontWeight: 500, textColor: '#fbf3e6', extraLayouts: ['asymmetric'] });
    expect(r.animation).toMatchObject({ preset: 'mask-reveal', transition: 'sequential', intensity: 0.7 });
    expect(r.animation.durationMs).toBe(Math.round(base.durationMs / 0.75)); // mais lento
    expect(r.background).toBe('poeira-dourada');
    // Tinta neon leva a textura do tema até o config aplicado
    const tinta = resolveTheme(lib.themes.find((x) => x.id === 'tinta-neon')!, base, BUILTIN_BACKGROUNDS);
    expect(tinta.typography.texture).toEqual({ grain: 0.4, rough: 0.2, blend: 'soft-light' });
    expect(r.look.palette.background).toBe('#0d0709'); // cores do tema por cima do fundo
    expect(r.look.particles.color).toBe('#d9b77a');
    expect(r.audio).toMatchObject({ focus: 'baixo', bass: { style: 'ondas' } });
  });

  it('intensidade gráfica: mais forte ou mais discreto, sempre nos limites', () => {
    const look = findBackground(BUILTIN_BACKGROUNDS, 'palco');
    const low = scaleLook(look, 0.5);
    const high = scaleLook(look, 1.5);
    expect(low.lighting.rays).toBeCloseTo(look.lighting.rays * 0.5);
    expect(high.lighting.rays).toBeLessThanOrEqual(0.35);
    expect(low.particles.density).toBeCloseTo(look.particles.density * 0.5);
    expect(scaleLook(look, 1)).toBe(look);
  });
});

describe('troca de tema no servidor (sem reiniciar)', () => {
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
  async function setup(overrides: Record<string, unknown> = {}) {
    ctx = await createTestApp(overrides, { persist: () => void saves++, themes: lib });
    renderer = new FakeRenderer(ctx.url);
    await renderer.opened;
    return { ctx, renderer };
  }

  it('sem tema escolhido, nada muda (compatível com antes)', async () => {
    const { ctx } = await setup();
    expect(ctx.app.status().theme.id).toBe('');
    expect(ctx.app.status().themes.length).toBe(7);
    expect(ctx.app.status().graphics.background).toBe('violeta');
  });

  it('aplicar: muda tudo, salva e avisa a projeção na hora (letra reentra com a nova aparência)', async () => {
    const { ctx, renderer } = await setup();
    expect((await control(ctx.url, 'theme/apply', { id: 'cinematografico' })).status).toBeLessThan(300);
    const s = ctx.app.status();
    expect(s.theme).toMatchObject({ id: 'cinematografico', fundo: null });
    expect(s.typography).toMatchObject({ fontFamily: 'condensada', letterSpacing: 0.06 });
    expect(s.graphics).toMatchObject({ enabled: true, background: 'grafite' });
    expect(s.audio.settings.bassLine.style).toBe('linha');
    expect(saves).toBe(1);
    await waitFor(() => renderer.messages.some((m) => m.type === 'reanimate' && !!m.animation));
    const re = renderer.messages.find((m) => m.type === 'reanimate') as Extract<ServerMessage, { type: 'reanimate' }>;
    expect(re.animation?.preset).toBe('blur-reveal');
    expect(re.typography?.fontFamily).toBe('condensada');
    await waitFor(() => renderer.messages.some((m) => m.type === 'graphics'));
  });

  it('fundo trocado por cima do tema; trocar de tema volta ao fundo dele', async () => {
    const { ctx } = await setup();
    await control(ctx.url, 'theme/apply', { id: 'orbita' });
    await control(ctx.url, 'graphics/background', { id: 'poeira-dourada' });
    expect(ctx.app.status().theme).toMatchObject({ id: 'orbita', fundo: 'poeira-dourada' });
    expect(ctx.app.status().typography.fontWeight).toBe(700); // a letra continua a do tema
    await control(ctx.url, 'theme/apply', { id: 'orbita' });
    expect(ctx.app.status().theme.fundo).toBeNull();
    expect(ctx.app.status().graphics.background).toBe('violeta');
  });

  it('ao reiniciar, volta o tema e o fundo trocado', async () => {
    await setup({ theme: { id: 'elegante', fundo: 'grafite' } });
    const s = ctx!.app.status();
    expect(s.theme).toMatchObject({ id: 'elegante', fundo: 'grafite' });
    expect(s.typography.fontFamily).toBe('elegante');
    expect(s.graphics.background).toBe('grafite');
  });

  it('tema desconhecido ou de outro site é recusado', async () => {
    const { ctx } = await setup();
    expect((await control(ctx.url, 'theme/apply', { id: 'nao-existe' })).status).toBe(400);
    expect((await control(ctx.url, 'theme/apply', { id: 'orbita' }, 'http://evil.example')).status).toBe(403);
    expect(saves).toBe(0);
  });
});
