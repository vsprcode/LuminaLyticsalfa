import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeDisplays, isTrustedUrl, normalizePrefs, pageOf, pickProjectionDisplay, validDisplayId, type DisplayLike } from '../src/desktop/displays.ts';
import { ROOT } from './helpers.ts';

const notebook: DisplayLike = { id: 1, bounds: { x: 0, y: 0, width: 1366, height: 768 }, label: 'Tela do notebook' };
const projetor: DisplayLike = { id: 2, bounds: { x: 1366, y: 0, width: 1920, height: 1080 }, label: 'Projetor' };
const tv: DisplayLike = { id: 3, bounds: { x: 3286, y: 0, width: 1280, height: 720 } };
const ORIGIN = 'http://127.0.0.1:4777';

describe('Lumina Lyrics — monitor do telão (11.2)', () => {
  it('igreja: sem escolha salva, vai para o monitor que não é o principal', () => {
    expect(pickProjectionDisplay([notebook, projetor], 1, null)).toEqual({ display: projetor, reason: 'externo' });
  });

  it('com mais de um externo, o maior (o projetor)', () => {
    expect(pickProjectionDisplay([notebook, tv, projetor], 1, null).display).toBe(projetor);
  });

  it('a escolha do operador vale quando o monitor está conectado', () => {
    expect(pickProjectionDisplay([notebook, projetor, tv], 1, 3)).toEqual({ display: tv, reason: 'salvo' });
    // monitor escolhido desconectado: cai no externo
    expect(pickProjectionDisplay([notebook, projetor], 1, 3).reason).toBe('externo');
  });

  it('um monitor só (em casa): nenhum — telão em janela, sem cobrir o painel', () => {
    expect(pickProjectionDisplay([notebook], 1, null)).toEqual({ display: null, reason: 'unico' });
  });

  it('nomes para o seletor do painel, com a resolução real', () => {
    const list = describeDisplays([notebook, { ...projetor, scaleFactor: 1.25 }], 1, 2);
    expect(list[0]).toMatchObject({ label: 'Tela do notebook — 1366×768 (principal)', primary: true, projection: false });
    expect(list[1]).toMatchObject({ label: 'Projetor — 2400×1350', projection: true });
    expect(describeDisplays([tv], 1, null)[0]!.label).toBe('Monitor 1 — 1280×720');
  });
});

describe('Lumina Lyrics — segurança (11.5)', () => {
  it('só as páginas do próprio motor são confiáveis', () => {
    expect(isTrustedUrl(`${ORIGIN}/dashboard/`, ORIGIN)).toBe(true);
    expect(isTrustedUrl('http://127.0.0.1:4778/dashboard/', ORIGIN)).toBe(false);
    expect(isTrustedUrl('https://exemplo.com/', ORIGIN)).toBe(false);
    expect(isTrustedUrl('javascript:alert(1)', ORIGIN)).toBe(false);
    expect(isTrustedUrl('não é endereço', ORIGIN)).toBe(false);
  });

  it('cada função só atende a página certa (painel ou telão)', () => {
    expect(pageOf(`${ORIGIN}/dashboard/`, ORIGIN)).toBe('painel');
    expect(pageOf(`${ORIGIN}/renderer/?preview=1`, ORIGIN)).toBe('telao');
    expect(pageOf(`${ORIGIN}/api/status`, ORIGIN)).toBeNull();
    expect(pageOf('https://evil.example/renderer/', ORIGIN)).toBeNull();
  });

  it('id de monitor vindo do painel é conferido', () => {
    expect(validDisplayId(2, [notebook, projetor])).toBe(2);
    expect(validDisplayId(9, [notebook, projetor])).toBeNull();
    expect(validDisplayId('2', [notebook, projetor])).toBeNull();
    expect(validDisplayId(2.5, [notebook, projetor])).toBeNull();
  });

  it('preferências do app: só um id inteiro', () => {
    expect(normalizePrefs({ projectionDisplayId: 7 })).toEqual({ projectionDisplayId: 7, startMinimized: false });
    expect(normalizePrefs({ projectionDisplayId: 'x' })).toEqual({ projectionDisplayId: null, startMinimized: false });
    expect(normalizePrefs(null)).toEqual({ projectionDisplayId: null, startMinimized: false });
  });

  it('janelas: isoladas, sem Node, sandbox, preload controlado; telão nunca reduz os quadros', () => {
    const main = readFileSync(resolve(ROOT, 'src/desktop/main.ts'), 'utf8');
    for (const s of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true', "preload: join(import.meta.dirname, 'preload.cjs')", 'backgroundThrottling: false']) {
      expect(main).toContain(s);
    }
    // navegação para fora do motor bloqueada; janelas novas negadas
    expect(main).toContain("if (pageOf(url, origin) === null) event.preventDefault();");
    expect(main).toContain("return { action: 'deny' };");
    // som do PC: só o telão pode pedir; som do sistema (loopback), sem janela de escolha
    expect(main).toContain("if (!frame || pageOf(frame.url, origin) !== 'telao')");
    // vídeo = uma janela invisível e vazia (NÃO o telão: filmar o telão deixava a imagem de tinta preta)
    expect(main).toContain("const sink = ensureAudioSink();");
    expect(main).toContain("callback({ video: sink.webContents.mainFrame, audio: 'loopback' });");
    expect(main).toContain("void win.loadURL('about:blank');");
    expect(main).not.toContain('desktopCapturer');
  });

  it('preload expõe só as funções combinadas', () => {
    const preload = readFileSync(resolve(ROOT, 'src/desktop/preload.ts'), 'utf8');
    const channels = [...preload.matchAll(/'(lumina:[a-z-]+)'/g)].map((m) => m[1]);
    expect(new Set(channels)).toEqual(new Set(['lumina:list-displays', 'lumina:set-display', 'lumina:show-projection', 'lumina:displays-changed', 'lumina:audio-gesture', 'lumina:get-prefs', 'lumina:set-start-minimized']));
    // Nunca repassa um canal escolhido pela página (só nomes fixos) nem expõe o ipcRenderer inteiro.
    expect(preload).not.toMatch(/ipcRenderer\.(invoke|send|on|removeListener)\(\s*[a-zA-Z_]/);
    expect(preload.match(/exposeInMainWorld\(/g)).toHaveLength(1);
    expect(preload).toContain("exposeInMainWorld('luminaApp', api)");
    expect(preload).not.toMatch(/process\.env/);
  });
});
