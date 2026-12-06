import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { filesToPrune, formatLine, localDay, LogFile, LOG_KEEP_DAYS } from '../src/server/log-file.ts';
import { Logger } from '../src/server/logger.ts';
import { sanitizeOutputInfo } from '../src/server/app.ts';
import { createTestApp, FakeRenderer, ROOT, waitFor } from './helpers.ts';

describe('histórico em arquivo (Fase 7, etapa B)', () => {
  it('um arquivo por dia (data local), linha legível, sem quebras de linha', () => {
    const at = new Date(2026, 11, 1, 19, 5, 7, 42).getTime();
    expect(localDay(at)).toBe('2026-12-01');
    const line = formatLine({ id: 1, at, level: 'warn', source: 'telão', message: 'a\nb' });
    expect(line).toBe('19:05:07.042 AVISO telão: a b\n');
  });

  it('guarda os últimos 14 dias e só apaga arquivos do próprio motor', () => {
    expect(LOG_KEEP_DAYS).toBe(14);
    const names = ['2026-11-17.log', '2026-11-18.log', '2026-12-01.log', 'notas.txt', '2026-11-01.txt'];
    expect(filesToPrune(names, '2026-12-01')).toEqual(['2026-11-17.log']);
  });

  it('grava info/aviso/erro, ignora os detalhes (debug) e apaga os antigos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motor-logs-'));
    writeFileSync(join(dir, '2020-01-01.log'), 'velho\n');
    writeFileSync(join(dir, 'outro.txt'), 'do operador\n');
    const file = new LogFile(dir);
    const now = Date.now();
    file.write({ id: 1, at: now, level: 'info', source: 'telão', message: 'Motor ativo' });
    file.write({ id: 2, at: now, level: 'debug', source: 'projeção', message: 'comando 12' });
    file.write({ id: 3, at: now, level: 'error', source: 'holyrics', message: 'falhou' });
    const names = readdirSync(dir).sort();
    expect(names).toEqual([`${localDay(now)}.log`, 'outro.txt']);
    const text = readFileSync(join(dir, `${localDay(now)}.log`), 'utf8');
    expect(text).toContain('INFO  telão: Motor ativo');
    expect(text).toContain('ERRO  holyrics: falhou');
    expect(text).not.toContain('comando 12');
  });

  it('o token nunca chega ao arquivo (mascarado antes)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'motor-logs-'));
    const logger = new Logger(50, 'silent');
    const file = new LogFile(dir);
    logger.addSink((e) => file.write(e));
    const secret = 'tok-SEGREDO-123';
    logger.addSecret(secret);
    logger.log('error', 'holyrics', `falha em http://x/api/GetVersion?token=${secret} (${secret})`);
    const text = readFileSync(join(dir, readdirSync(dir)[0]!), 'utf8');
    expect(text).not.toContain(secret);
    expect(text).toContain('***');
  });

  it('pasta sem permissão não derruba o motor', () => {
    const blocked = join(mkdtempSync(join(tmpdir(), 'motor-logs-')), 'arquivo');
    writeFileSync(blocked, 'não é pasta');
    const file = new LogFile(join(blocked, 'logs'));
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(() => file.write({ id: 1, at: Date.now(), level: 'info', source: 'x', message: 'y' })).not.toThrow();
      expect(() => file.write({ id: 2, at: Date.now(), level: 'info', source: 'x', message: 'y' })).not.toThrow();
    } finally {
      console.warn = warn;
    }
  });
});

describe('dispositivo de saída (10.1)', () => {
  it('aceita só números plausíveis e booleanos', () => {
    expect(sanitizeOutputInfo({ width: 1920, height: 1080, screenWidth: 1920, screenHeight: 1080, fullscreen: true, hz: 59.94, visible: true })).toEqual({
      width: 1920,
      height: 1080,
      screenWidth: 1920,
      screenHeight: 1080,
      fullscreen: true,
      hz: 60,
      visible: true,
    });
    expect(sanitizeOutputInfo({ width: 'x', height: 1, screenWidth: 1, screenHeight: 1 })).toBeNull();
    expect(sanitizeOutputInfo(null)).toBeNull();
    expect(sanitizeOutputInfo({ width: 1, height: 1, screenWidth: 1, screenHeight: 1, hz: 5000, fullscreen: 'sim' })).toMatchObject({ hz: null, fullscreen: false });
  });

  describe('servidor', () => {
    let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
    let r: FakeRenderer | null = null;
    afterEach(async () => {
      r?.close();
      await ctx?.app.close();
      ctx = null;
      r = null;
    });

    it('a janela informa a tela; ficar oculta vira aviso no histórico; fechar limpa', async () => {
      ctx = await createTestApp();
      r = new FakeRenderer(ctx.url);
      await r.opened;
      const info = { width: 1920, height: 1080, screenWidth: 1920, screenHeight: 1080, fullscreen: true, hz: 60, visible: true };
      r.ws.send(JSON.stringify({ type: 'output', info }));
      await waitFor(() => ctx!.app.status().output !== null);
      expect(ctx.app.status().output).toEqual(info);
      r.ws.send(JSON.stringify({ type: 'output', info: { ...info, visible: false, hz: null } }));
      await waitFor(() => ctx!.app.status().output?.visible === false);
      expect(ctx.app.logger.recent(20).some((e) => e.level === 'warn' && e.message.includes('oculta'))).toBe(true);
      r.close();
      await waitFor(() => ctx!.app.status().output === null);
    });

    it('em espera (telão com o Holyrics), janela coberta não vira aviso', async () => {
      ctx = await createTestApp({
        holyrics: {
          host: '127.0.0.1', port: 8091, token: '', pollIntervalMs: 20, requestTimeoutMs: 150, maxBackoffMs: 200,
          failureThreshold: 3, pollModifiers: true, fullRefreshMs: 5000, screenBridge: { enabled: true, unhideDelayMs: 100 },
        },
      });
      r = new FakeRenderer(ctx.url);
      await r.opened;
      await waitFor(() => ctx!.app.status().operation.standby === true);
      const info = { width: 1920, height: 1080, screenWidth: 1920, screenHeight: 1080, fullscreen: true, hz: 60, visible: true };
      r.ws.send(JSON.stringify({ type: 'output', info }));
      await waitFor(() => ctx!.app.status().output !== null);
      r.ws.send(JSON.stringify({ type: 'output', info: { ...info, visible: false } }));
      await waitFor(() => ctx!.app.status().output?.visible === false);
      const recent = ctx.app.logger.recent(30);
      expect(recent.some((e) => e.message.includes('coberta pelo Holyrics') && e.level === 'info')).toBe(true);
      expect(recent.some((e) => e.level === 'warn' && e.message.includes('oculta'))).toBe(false);
    });
  });
});

describe('painel (estrutura)', () => {
  const html = readFileSync(resolve(ROOT, 'src/dashboard/index.html'), 'utf8');
  const renderer = readFileSync(resolve(ROOT, 'src/renderer/main.ts'), 'utf8');

  it('a mesa agrupa prévia, operação ao vivo e os seis indicadores', () => {
    const desk = html.slice(html.indexOf('id="operacao"'), html.indexOf('id="aparencia"'));
    for (const id of ['preview', 'live-black', 'transport', 'sum-holyrics', 'sum-telao', 'sum-tema', 'sum-audio', 'sum-fps', 'sum-lat']) {
      expect(desk).toContain(`id="${id}"`);
    }
  });

  it('cada destino da navegação existe e agrupa os controles da tarefa', () => {
    const views = Object.entries({
      operacao: ['preview', 'live-emergency'],
      aparencia: ['theme-picker', 'an-entry'],
      audio: ['audio-source', 'm-bass'],
      conexao: ['connect-form', 'output-info'],
      simulador: ['sim-controls', 'sim-faults'],
      diagnostico: ['h-metrics', 'h-text', 'h-log', 'h-hook'],
    });
    for (const [index, [view, controls]] of views.entries()) {
      expect(html).toContain(`href="#${view}"`);
      const next = views[index + 1];
      const section = html.slice(html.indexOf(`id="${view}"`), next ? html.indexOf(`id="${next[0]}"`) : html.indexOf('</main>'));
      for (const control of controls) expect(section).toContain(`id="${control}"`);
    }
  });

  it('histórico com filtros e exportação; prévia leve', () => {
    for (const id of ['log-filter', 'log-export', 'preview-lite', 'output-info']) expect(html).toContain(`id="${id}"`);
  });

  it('ponte ligada sem janela do telão: o painel avisa que ela está esperando', () => {
    const main = readFileSync(resolve(ROOT, 'src/dashboard/main.ts'), 'utf8');
    expect(main).toContain("'Ponte ligada — esperando a janela do telão'");
    // coberta pelo Holyrics em espera não vira alarme no resumo
    expect(main.indexOf("op?.standby) setSum('sum-telao'")).toBeLessThan(main.indexOf("!out.visible) setSum('sum-telao'"));
  });

  it('prévia com o mesmo motor do telão (10.4), leve: qualidade baixa e 30 quadros', () => {
    expect(renderer).toContain("quality: preview ? 'low' : 'auto'");
    expect(renderer).toContain('maxFps: 30');
    expect(renderer).toContain("const background = lite ? null : new BackgroundEngine(");
  });
});

describe('painel no navegador', () => {
  it('controles do app (monitor do telão, abrir minimizado) não aparecem fora do app', () => {
    const css = readFileSync(resolve(ROOT, 'src/dashboard/style.css'), 'utf8');
    expect(css).toMatch(/\.app-display\[hidden\],\s*\.app-prefs\[hidden\]\s*\{\s*display: none;/);
  });
});

describe('barras deslizantes', () => {
  it('não têm espaçamento interno (no máximo a bolinha chega ao fim)', () => {
    const css = readFileSync(resolve(ROOT, 'src/dashboard/style.css'), 'utf8');
    expect(css).toMatch(/input\[type='range'\] \{\s*background: transparent;\s*border: 0;\s*padding: 0;/);
  });
});
