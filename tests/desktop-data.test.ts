import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigStore, type SecretCodec } from '../src/server/config.ts';
import { hasSealedTokenOnly, migrateProjectData, scrubPlainToken } from '../src/desktop/data.ts';
import { normalizePrefs } from '../src/desktop/displays.ts';
import { startServer } from '../src/server/bootstrap.ts';
import { ROOT } from './helpers.ts';

/** "Criptografia" de teste (no app é a do Windows): reversível e diferente do texto. */
const codec: SecretCodec = {
  encrypt: (s) => `SELADO:${Buffer.from(s).toString('base64')}`,
  decrypt: (s) => {
    if (!s.startsWith('SELADO:')) throw new Error('não dá para ler');
    return Buffer.from(s.slice(7), 'base64').toString();
  },
};
const SECRET = 'tok-SEGREDO-987';

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'lumina-'));
}
function writeLocal(cfgDir: string, data: unknown): void {
  mkdirSync(cfgDir, { recursive: true });
  writeFileSync(join(cfgDir, 'local.json'), JSON.stringify(data));
}
const readLocal = (cfgDir: string) => JSON.parse(readFileSync(join(cfgDir, 'local.json'), 'utf8')) as { holyrics: Record<string, unknown> };

describe('Lumina Lyrics — token criptografado (11.4)', () => {
  it('token em texto vira criptografado na primeira abertura; o texto some do arquivo', () => {
    const cfg = dir();
    writeLocal(cfg, { holyrics: { host: '127.0.0.1', port: 8091, token: SECRET }, hook: { key: 'k' } });
    const store = new ConfigStore(cfg, {}, join(ROOT, 'config'), codec);
    expect(store.config.holyrics.token).toBe(SECRET);
    const raw = readFileSync(join(cfg, 'local.json'), 'utf8');
    expect(raw).not.toContain(SECRET);
    expect(readLocal(cfg).holyrics.tokenEnc).toMatch(/^SELADO:/);
    expect(store.notes.join()).toContain('criptografado');
    // Abrir de novo: lê o criptografado
    expect(new ConfigStore(cfg, {}, join(ROOT, 'config'), codec).config.holyrics.token).toBe(SECRET);
  });

  it('salvar um token novo grava só a versão criptografada', () => {
    const cfg = dir();
    writeLocal(cfg, { hook: { key: 'k' } });
    const store = new ConfigStore(cfg, {}, join(ROOT, 'config'), codec);
    store.config.holyrics.token = 'outro-segredo';
    store.persistLocal();
    const raw = readFileSync(join(cfg, 'local.json'), 'utf8');
    expect(raw).not.toContain('outro-segredo');
    expect(readLocal(cfg).holyrics.token).toBeUndefined();
  });

  it('criptografado em outro usuário do Windows: não lê, pede de novo (sem travar)', () => {
    const cfg = dir();
    writeLocal(cfg, { holyrics: { tokenEnc: 'de-outro-usuario' }, hook: { key: 'k' } });
    const store = new ConfigStore(cfg, {}, join(ROOT, 'config'), codec);
    expect(store.config.holyrics.token).toBe('');
    expect(store.notes.join()).toContain('outro usuário');
  });

  it('sem a proteção (modo navegador): como antes', () => {
    const cfg = dir();
    writeLocal(cfg, { holyrics: { token: SECRET }, hook: { key: 'k' } });
    const store = new ConfigStore(cfg, {}, join(ROOT, 'config'), null);
    expect(store.config.holyrics.token).toBe(SECRET);
    store.persistLocal();
    expect(readLocal(cfg).holyrics.token).toBe(SECRET);
  });
});

describe('Lumina Lyrics — dados em %APPDATA% (11.4)', () => {
  it('traz da pasta do projeto só o que ainda não existe; nunca sobrescreve', () => {
    const proj = dir();
    const data = dir();
    writeLocal(join(proj, 'config'), { a: 1 });
    mkdirSync(join(proj, 'config', 'temas'), { recursive: true });
    writeFileSync(join(proj, 'config', 'temas', 'meu.json'), '{}');
    mkdirSync(join(proj, 'logs'));
    writeFileSync(join(proj, 'logs', '2026-12-01.log'), 'x');
    writeLocal(join(data, 'config'), { ja: 'existia' });
    const copied = migrateProjectData(proj, data);
    expect(copied).toEqual(['config/temas', 'logs']);
    expect(JSON.parse(readFileSync(join(data, 'config', 'local.json'), 'utf8'))).toEqual({ ja: 'existia' });
    expect(existsSync(join(data, 'config', 'temas', 'meu.json'))).toBe(true);
    expect(migrateProjectData(proj, data)).toEqual([]); // segunda vez: nada
    expect(migrateProjectData(proj, proj)).toEqual([]);
  });

  it('tira o token em texto do projeto só depois de guardado criptografado; o resto do arquivo fica igual', () => {
    const proj = dir();
    const data = dir();
    writeLocal(join(proj, 'config'), { holyrics: { host: 'h', token: SECRET }, outro: { x: 1 } });
    expect(hasSealedTokenOnly(join(data, 'config', 'local.json'))).toBe(false);
    writeLocal(join(data, 'config'), { holyrics: { tokenEnc: 'SELADO:abc' } });
    expect(hasSealedTokenOnly(join(data, 'config', 'local.json'))).toBe(true);
    expect(scrubPlainToken(join(proj, 'config', 'local.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(proj, 'config', 'local.json'), 'utf8'))).toEqual({ holyrics: { host: 'h', token: '' }, outro: { x: 1 } });
    expect(scrubPlainToken(join(proj, 'config', 'local.json'))).toBe(false);
  });

  it('preferências do app: iniciar minimizado só se marcado', () => {
    expect(normalizePrefs({ startMinimized: true }).startMinimized).toBe(true);
    expect(normalizePrefs({ startMinimized: 'sim' }).startMinimized).toBe(false);
  });
});

describe('Lumina Lyrics — inicialização (11.3)', () => {
  let stop: (() => Promise<void>) | null = null;
  afterEach(async () => {
    await stop?.();
    stop = null;
  });

  it('com token salvo, conecta sozinho ao Holyrics; o último tema volta', async () => {
    const data = dir();
    writeLocal(join(data, 'config'), { holyrics: { host: '127.0.0.1', port: 9, token: SECRET }, hook: { key: 'k' }, theme: { id: 'orbita', fundo: null } });
    const { app } = await startServer({ paths: { appDir: ROOT, dataDir: data }, overrides: { server: { host: '127.0.0.1', port: 0 } }, secrets: codec });
    stop = () => app.close();
    app.logger.consoleLevel = 'silent';
    const s = app.status();
    expect(s.connection.active).toBe(true);
    expect(s.connection.mode).toBe('real');
    expect(s.theme.id).toBe('orbita');
    expect(readFileSync(join(data, 'config', 'local.json'), 'utf8')).not.toContain(SECRET);
    // histórico na pasta de dados
    expect(existsSync(join(data, 'logs'))).toBe(true);
  });

  it('sem token, não tenta conectar', async () => {
    const data = dir();
    writeLocal(join(data, 'config'), { hook: { key: 'k' } });
    const { app } = await startServer({ paths: { appDir: ROOT, dataDir: data }, overrides: { server: { host: '127.0.0.1', port: 0 } } });
    stop = () => app.close();
    expect(app.status().connection.active).toBe(false);
  });
});
