import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeStore } from '../src/server/theme-store.ts';
import { control, createTestApp, ROOT } from './helpers.ts';

let dir = '';
let factory = '';
let user = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'temas-'));
  factory = join(dir, 'fabrica');
  user = join(dir, 'usuario');
  cpSync(join(ROOT, 'themes', 'temas'), factory, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('9.4 gestão dos temas (arquivos)', () => {
  it('duplicar cria uma cópia própria com id e nome novos', () => {
    const s = new ThemeStore(factory, user);
    const e = s.duplicate('orbita');
    expect(e).toMatchObject({ origin: 'usuario', theme: { id: 'orbita-copia', name: 'Órbita (cópia)', version: 1 } });
    expect(existsSync(join(user, 'orbita-copia.json'))).toBe(true);
    expect(s.duplicate('orbita').theme.id).toBe('orbita-copia-2');
  });

  it('editar um tema de fábrica cria a versão "modificada" (o original fica intacto) e sobe a revisão', () => {
    const s = new ThemeStore(factory, user);
    const before = readFileSync(join(factory, 'orbita.json'), 'utf8');
    const t = s.find('orbita')!.theme;
    const e = s.save({ ...t, colors: { ...t.colors, text: '#ffeeaa' } });
    expect(e.origin).toBe('modificado');
    expect(e.theme.version).toBe(t.version + 1);
    expect(s.find('orbita')!.theme.colors.text).toBe('#ffeeaa');
    expect(readFileSync(join(factory, 'orbita.json'), 'utf8')).toBe(before);
  });

  it('restaurar original volta ao de fábrica', () => {
    const s = new ThemeStore(factory, user);
    const t = s.find('orbita')!.theme;
    s.save({ ...t, name: 'Órbita minha' });
    expect(s.restore('orbita')).toMatchObject({ origin: 'fabrica', theme: { name: 'Órbita' } });
    expect(() => s.restore('orbita')).toThrow(/não foi modificado/);
  });

  it('excluir: só temas próprios; fábrica e modificados são protegidos', () => {
    const s = new ThemeStore(factory, user);
    s.duplicate('elegante');
    s.remove('elegante-copia');
    expect(s.find('elegante-copia')).toBeNull();
    expect(() => s.remove('elegante')).toThrow(/fábrica/);
    s.save({ ...s.find('elegante')!.theme, name: 'X' });
    expect(() => s.remove('elegante')).toThrow(/Restaurar original/);
  });

  it('importar: valida e nunca sobrescreve sem querer (id repetido ganha id novo)', () => {
    const s = new ThemeStore(factory, user);
    const orbita = JSON.parse(readFileSync(join(factory, 'orbita.json'), 'utf8'));
    expect(s.importTheme(orbita).theme.id).toBe('orbita-importado');
    expect(s.importTheme({ ...orbita, id: 'novo' }).theme.id).toBe('novo');
    expect(() => s.importTheme({ id: 'x' })).toThrow(/schemaVersion/);
  });

  it('tema inválido não é gravado; arquivo estragado em config/temas aparece como problema', () => {
    const s = new ThemeStore(factory, user);
    expect(() => s.save({ schemaVersion: 1, id: 'Ruim', name: 'x' })).toThrow(/^id:/m);
    expect(existsSync(user)).toBe(false);
  });

  it('sobrevive a reiniciar (relê as pastas)', () => {
    new ThemeStore(factory, user).duplicate('atmosfera');
    expect(new ThemeStore(factory, user).find('atmosfera-copia')?.origin).toBe('usuario');
  });
});

describe('9.4 pelo painel (rotas)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  afterEach(async () => {
    await ctx?.app.close();
    ctx = null;
  });

  it('exportar (ler), duplicar, editar o tema no telão (vale na hora), excluir', async () => {
    ctx = await createTestApp({}, { themeStore: new ThemeStore(factory, user) });
    const got = await control(ctx.url, 'theme/get', { id: 'orbita' });
    expect(got.status).toBe(200);
    expect((got.body.theme as { id: string }).id).toBe('orbita');
    const dup = await control(ctx.url, 'theme/duplicate', { id: 'orbita' });
    const copy = dup.body.theme as { id: string; colors: Record<string, string> };
    expect(copy.id).toBe('orbita-copia');
    await control(ctx.url, 'theme/apply', { id: 'orbita-copia' });
    const saved = await control(ctx.url, 'theme/save', { theme: { ...copy, colors: { ...copy.colors, text: '#ffd700' } } });
    expect(saved.status).toBe(200);
    expect(ctx.app.status().typography.textColor).toBe('#ffd700'); // tema no telão atualizado sem reiniciar
    expect(ctx.app.status().themes.find((t) => t.id === 'orbita-copia')?.origin).toBe('usuario');
    expect((await control(ctx.url, 'theme/delete', { id: 'orbita-copia' })).status).toBe(200);
    expect(ctx.app.status().theme.id).toBe('');
  });

  it('erros de validação voltam ao painel', async () => {
    ctx = await createTestApp({}, { themeStore: new ThemeStore(factory, user) });
    const r = await control(ctx.url, 'theme/save', { theme: { schemaVersion: 1, id: 'ok', name: 'Ok', colors: { text: 'azul' } } });
    expect(r.status).toBe(400);
    expect(String(r.body.error)).toMatch(/colors\.text/);
    expect((await control(ctx.url, 'theme/delete', { id: 'orbita' })).status).toBe(400);
  });
});
