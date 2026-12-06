/**
 * Subida do servidor do motor, compartilhada pelo terminal (src/server/main.ts) e pelo aplicativo
 * Lumina Lyrics (src/desktop/main.ts — Fase 8). Os dois usam exatamente o mesmo motor.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from './app.ts';
import { ConfigStore, type SecretCodec } from './config.ts';
import { ThemeStore } from './theme-store.ts';
import { LogFile } from './log-file.ts';
import { Logger } from './logger.ts';
import { BUILTIN_BACKGROUNDS, parseCatalog, type BackgroundDef } from '../engines/graphics/backgrounds.ts';

/** themes/fundos.json; ausente ou inválido → fundos de fábrica (com aviso). */
export function loadBackgroundCatalog(path: string): BackgroundDef[] {
  try {
    const catalog = parseCatalog(JSON.parse(readFileSync(path, 'utf8')));
    if (catalog) return catalog;
    console.warn('  Aviso: themes/fundos.json sem fundos válidos; usando os fundos de fábrica.');
  } catch (error) {
    console.warn(`  Aviso: não foi possível ler themes/fundos.json (${(error as Error).message}); usando os fundos de fábrica.`);
  }
  return BUILTIN_BACKGROUNDS;
}

export interface ServerPaths {
  /** Arquivos que vêm com o programa: themes/ (fundos e temas de fábrica) e dist/ (páginas compiladas). */
  appDir: string;
  /** Dados do operador: config/ (configuração, temas próprios) e logs/. */
  dataDir: string;
}

export interface StartOptions {
  paths: ServerPaths;
  dev?: boolean;
  overrides?: Record<string, unknown>;
  /** Proteção do token (app: criptografia do Windows). Ausente = como antes. */
  secrets?: SecretCodec | null;
  /** Conectar ao Holyrics sozinho ao abrir, se já houver token salvo (11.3). Padrão: sim. */
  autoConnect?: boolean;
}

export async function startServer(options: StartOptions): Promise<{ app: App; url: string; store: ConfigStore }> {
  const { appDir, dataDir } = options.paths;
  const store = new ConfigStore(join(dataDir, 'config'), options.overrides ?? {}, join(appDir, 'config'), options.secrets ?? null);
  const backgrounds = loadBackgroundCatalog(join(appDir, 'themes', 'fundos.json'));
  // Temas: os de fábrica (themes/temas) + os do operador (config/temas), com gestão pelo painel.
  const themeStore = new ThemeStore(join(appDir, 'themes', 'temas'), join(dataDir, 'config', 'temas'));
  // Histórico em arquivo (Fase 7, etapa B): logs/AAAA-MM-DD.log, últimos 14 dias.
  const logger = new Logger();
  const logFile = new LogFile(join(dataDir, 'logs'));
  logger.addSink((entry) => logFile.write(entry));
  const app = new App({
    logger,
    config: store.config,
    persist: () => store.persistLocal(),
    backgrounds,
    themeStore,
    distDir: join(appDir, 'dist'),
    imagensDirs: [join(appDir, 'themes', 'imagens'), join(dataDir, 'config', 'imagens')],
    fontsDirs: [join(appDir, 'themes', 'fonts'), join(dataDir, 'config', 'fonts')],
    dev: options.dev ?? false,
  });
  const { url } = await app.listen();
  for (const note of store.notes) logger.log(note.includes('outro usuário') ? 'warn' : 'info', 'app', note);
  // 11.3: reconectar ao Holyrics ao abrir (o último tema já volta sozinho, salvo na configuração).
  // Se o Holyrics ainda não estiver aberto, o motor fica tentando de novo até ele responder.
  if ((options.autoConnect ?? true) && store.config.holyrics.token) {
    try {
      logger.log('info', 'holyrics', 'Conectando sozinho ao Holyrics (endereço e token salvos).');
      app.connect();
    } catch (error) {
      logger.log('warn', 'holyrics', `Não foi possível conectar sozinho: ${(error as Error).message}`);
    }
  }
  return { app, url, store };
}
