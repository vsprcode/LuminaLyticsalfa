/**
 * Lumina Lyrics — processo principal do aplicativo (Fase 8, etapa A; seções 11.1, 11.2 e 11.5).
 *
 * - Sobe o mesmo servidor do motor (src/server/bootstrap.ts) dentro do app.
 * - Abre o painel e o telão; o telão vai em tela cheia para o monitor do projetor (lembrado em
 *   config/desktop.json) e volta sozinho se o projetor desconectar e reconectar.
 * - A janela do telão nunca reduz os quadros, mesmo coberta pelo Holyrics (backgroundThrottling).
 * - Som do PC sem a janela de compartilhar tela: o app autoriza a captura do som do sistema.
 * - Segurança: páginas sem acesso ao Node, isoladas, só falam com o app por funções conferidas.
 */
import { app, BrowserWindow, dialog, ipcMain, safeStorage, screen, session, type Display, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../server/bootstrap.ts';
import type { App as MotorApp } from '../server/app.ts';
import { describeDisplays, normalizePrefs, pageOf, pickProjectionDisplay, validDisplayId, type DesktopPrefs } from './displays.ts';
import { hasSealedTokenOnly, migrateProjectData, scrubPlainToken } from './data.ts';
import type { SecretCodec } from '../server/config.ts';

const APP_NAME = 'Lumina Lyrics';
app.setName(APP_NAME);
// O telão fica coberto pelo Holyrics fora das músicas e, num monitor só, por outras janelas.
// O Windows avisa o Chromium que a janela está "coberta" e ele para de desenhar — o fundo media
// 1 FPS e caía no modo reserva (teste do operador, 01/12). Estas chaves mantêm o desenho em dia
// (o backgroundThrottling da janela cuida só dos temporizadores).
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Pasta de dados fixa: %APPDATA%\Lumina Lyrics (o mesmo no modo de desenvolvimento e no instalado).
app.setPath('userData', join(app.getPath('appData'), APP_NAME));

let motor: MotorApp | null = null;
let origin = '';
let panel: BrowserWindow | null = null;
let projection: BrowserWindow | null = null;
// Janela invisível só para a captura de som (Fase 9): filmar a janela do telão deixava a imagem
// do fundo de tinta preta enquanto a captura "Som do PC" estava ativa. A captura filma esta
// janelinha vazia (vídeo descartado); o som do PC (loopback) vem igual.
let audioSink: BrowserWindow | null = null;
let prefs: DesktopPrefs = { projectionDisplayId: null, startMinimized: false };
let dataDir = '';
let tokenProtected = false;
let prefsPath = '';
let quitting = false;
/** Monitor em que o telão está agora (para saber se foi ele que desconectou). */
let currentTargetId: number | null = null;

// ---------- preferências do app (config/desktop.json) ----------

function loadPrefs(path: string): DesktopPrefs {
  try {
    return normalizePrefs(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return normalizePrefs({});
  }
}

function savePrefs(): void {
  try {
    mkdirSync(join(prefsPath, '..'), { recursive: true });
    const tmp = `${prefsPath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(prefs, null, 2)}\n`, 'utf8');
    renameSync(tmp, prefsPath);
  } catch (error) {
    motor?.logger.log('warn', 'app', `Não foi possível salvar a escolha do monitor: ${(error as Error).message}`);
  }
}

// ---------- janelas ----------

function secureWebPreferences(extra: Electron.WebPreferences = {}): Electron.WebPreferences {
  return {
    // 11.5: isolamento, sem Node nas páginas, preload controlado.
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: false,
    preload: join(import.meta.dirname, 'preload.cjs'),
    ...extra,
  };
}

function log(level: 'info' | 'warn', message: string): void {
  motor?.logger.log(level, 'app', message);
}

/** Monitor onde o telão deve ficar agora (null = um monitor só: janela comum). */
function projectionTarget(): Display | null {
  const displays = screen.getAllDisplays();
  const pick = pickProjectionDisplay(displays, screen.getPrimaryDisplay().id, prefs.projectionDisplayId);
  return (pick.display as Display | null) ?? null;
}

/** Coloca a janela do telão no monitor certo, em tela cheia (ou em janela, com um monitor só). */
function placeProjection(win: BrowserWindow): void {
  const target = projectionTarget();
  currentTargetId = target?.id ?? null;
  if (win.isFullScreen()) win.setFullScreen(false);
  if (!target) {
    win.setBounds({ ...screen.getPrimaryDisplay().workArea, width: 1280, height: 720 });
    win.center();
    return;
  }
  win.setBounds(target.bounds);
  win.setFullScreen(true);
}

function openProjection(): BrowserWindow {
  if (projection && !projection.isDestroyed()) {
    placeProjection(projection);
    projection.show();
    return projection;
  }
  const target = projectionTarget();
  const win = new BrowserWindow({
    title: `${APP_NAME} — Telão`,
    backgroundColor: '#000000',
    show: false,
    autoHideMenuBar: true,
    // Telão no projetor: sem bordas. Em casa (um monitor): janela comum, para dar para mexer.
    frame: target === null,
    webPreferences: secureWebPreferences({
      // A janela fica coberta pelo Holyrics fora das músicas: nunca reduzir os quadros.
      backgroundThrottling: false,
    }),
  });
  projection = win;
  placeProjection(win);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (projection === win) projection = null;
  });
  void win.loadURL(`${origin}/renderer/`);
  log('info', target ? `Telão aberto em tela cheia no monitor ${target.label || target.id}.` : 'Um monitor só: telão aberto em janela (sem tela cheia).');
  return win;
}

function openPanel(): void {
  const win = new BrowserWindow({
    title: `${APP_NAME} — Painel do operador`,
    width: 1600,
    height: 950,
    backgroundColor: '#0f1114',
    show: false,
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(),
  });
  panel = win;
  win.once('ready-to-show', () => {
    win.maximize();
    // 11.3: "iniciar minimizado" — o painel fica na barra de tarefas; o telão abre normalmente.
    if (prefs.startMinimized) win.minimize();
    else win.show();
  });
  // Fechar o painel encerra o app (e devolve o telão ao Holyrics).
  win.on('closed', () => {
    panel = null;
    app.quit();
  });
  void win.loadURL(`${origin}/dashboard/`);
}

/** Monitores mudaram (projetor ligado/desligado, resolução trocada). */
function onDisplaysChanged(kind: 'added' | 'removed' | 'changed', display: Display): void {
  panel?.webContents.send('lumina:displays-changed');
  if (!projection || projection.isDestroyed()) return;
  const target = projectionTarget();
  if (kind === 'removed' && currentTargetId === display.id) {
    // Projetor saiu: some com o telão em vez de jogá-lo por cima do painel. Volta sozinho.
    if (projection.isFullScreen()) projection.setFullScreen(false);
    projection.hide();
    log('warn', 'Monitor do telão desconectado: telão escondido até ele voltar.');
    return;
  }
  if (target && (kind === 'added' || kind === 'changed') && target.id === display.id) {
    placeProjection(projection);
    projection.show();
    log('info', `Monitor do telão ${kind === 'added' ? 'reconectado' : 'ajustado'}: telão reposicionado.`);
  }
}

// ---------- comunicação com as páginas (11.5: IPC com validação) ----------

/** Só o painel do próprio motor pode chamar as funções do painel; só o telão, as do telão. */
function senderPage(event: IpcMainEvent | IpcMainInvokeEvent): 'painel' | 'telao' | null {
  const url = event.senderFrame?.url ?? '';
  return pageOf(url, origin);
}

function registerIpc(): void {
  ipcMain.handle('lumina:list-displays', (event) => {
    if (senderPage(event) !== 'painel') return [];
    return describeDisplays(screen.getAllDisplays(), screen.getPrimaryDisplay().id, currentTargetId);
  });
  ipcMain.handle('lumina:set-display', (event, value: unknown) => {
    if (senderPage(event) !== 'painel') return false;
    const id = validDisplayId(value, screen.getAllDisplays());
    if (id === null) return false;
    prefs.projectionDisplayId = id;
    savePrefs();
    log('info', 'Monitor do telão escolhido pelo operador.');
    if (projection && !projection.isDestroyed()) {
      projection.setResizable(true);
      placeProjection(projection);
      projection.show();
    }
    panel?.webContents.send('lumina:displays-changed');
    return true;
  });
  ipcMain.handle('lumina:show-projection', (event) => {
    if (senderPage(event) !== 'painel') return false;
    openProjection();
    return true;
  });
  ipcMain.handle('lumina:get-prefs', (event) => {
    if (senderPage(event) !== 'painel') return null;
    return { startMinimized: prefs.startMinimized, dataDir, tokenProtected };
  });
  ipcMain.handle('lumina:set-start-minimized', (event, value: unknown) => {
    if (senderPage(event) !== 'painel' || typeof value !== 'boolean') return false;
    prefs.startMinimized = value;
    savePrefs();
    log('info', `Iniciar com o painel minimizado: ${value ? 'sim' : 'não'}.`);
    return true;
  });
  ipcMain.on('lumina:audio-gesture', (event) => {
    if (senderPage(event) !== 'telao') return;
    // O navegador só deixa capturar o som com um clique: o app clica no botão do telão pelo operador.
    void event.sender.executeJavaScript("document.getElementById('audio-btn')?.click()", true).catch(() => {});
  });
}

// ---------- segurança das páginas (11.5) ----------

function ensureAudioSink(): BrowserWindow {
  if (audioSink && !audioSink.isDestroyed()) return audioSink;
  const win = new BrowserWindow({
    // 1 pixel, fora da área visível: invisível na prática, mas uma janela REAL e filmável
    // (uma janela oculta com show:false não serve de fonte de captura).
    width: 1,
    height: 1,
    x: -20000,
    y: -20000,
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  win.setIgnoreMouseEvents(true);
  // Página em branco, sem WebGL nem o motor: só serve de "fonte de vídeo" (descartada) para a
  // captura do som do PC.
  void win.loadURL('about:blank');
  // Mostra SEM roubar o foco e sem aparecer na barra de tarefas (fica fora da tela), para ser filmável.
  win.once('ready-to-show', () => {
    win.showInactive();
    win.setPosition(-20000, -20000);
  });
  win.on('closed', () => {
    if (audioSink === win) audioSink = null;
  });
  audioSink = win;
  return win;
}

function hardenSession(): void {
  const ses = session.defaultSession;
  // Permissões: só para as páginas do motor e só o necessário (microfone/som, tela cheia).
  const allowed = new Set(['media', 'display-capture', 'fullscreen', 'window-management']);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(allowed.has(permission) && pageOf(details.requestingUrl || wc.getURL(), origin) !== null);
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowed.has(permission) && requestingOrigin === origin);
  // Som do PC (11.2/Fase 5): sem a janela de escolher tela. Só o telão do motor pode pedir.
  ses.setDisplayMediaRequestHandler(
    (request, callback) => {
      const frame = request.frame;
      if (!frame || pageOf(frame.url, origin) !== 'telao') {
        callback({});
        return;
      }
      // O navegador exige um vídeo junto com o som. O motor descarta o vídeo, então filma uma
      // janela invisível e vazia (NÃO o telão: filmar o telão deixava a imagem de fundo preta).
      // 'loopback' = o som que sai do computador.
      const sink = ensureAudioSink();
      callback({ video: sink.webContents.mainFrame, audio: 'loopback' });
    },
    { useSystemPicker: false },
  );
}

function hardenContents(contents: WebContents): void {
  // Restrições de navegação: nada fora do motor.
  contents.on('will-navigate', (event, url) => {
    if (pageOf(url, origin) === null) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    // "Abrir janela de projeção" do painel: o app abre (ou mostra) o telão no monitor certo.
    if (pageOf(url, origin) === 'telao') openProjection();
    return { action: 'deny' };
  });
}

// ---------- ciclo de vida ----------

async function start(): Promise<void> {
  const root = app.getAppPath();
  // 11.4: dados do operador na pasta de dados do app no Windows (%APPDATA%\Lumina Lyrics);
  // o programa (themes/, dist/, config/default.json) continua onde o app está.
  dataDir = app.getPath('userData');
  const paths = { appDir: root, dataDir };
  let copied: string[] = [];
  // Instalado (app.isPackaged): o programa fica num pacote só de leitura, sem dados do operador
  // dentro (o instalador não leva config/local.json). Migração e limpeza são só do modo projeto.
  if (!app.isPackaged) {
    try {
      copied = migrateProjectData(root, dataDir);
    } catch (error) {
      dialog.showErrorBox(APP_NAME, `Não foi possível trazer os dados da pasta do projeto: ${(error as Error).message}`);
    }
  }
  prefsPath = join(dataDir, 'config', 'desktop.json');
  prefs = loadPrefs(prefsPath);
  // 11.4/11.5: token criptografado pelo próprio Windows (preso ao usuário do Windows).
  tokenProtected = safeStorage.isEncryptionAvailable();
  const secrets: SecretCodec | null = tokenProtected
    ? {
        encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
        decrypt: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
      }
    : null;
  try {
    const started = await startServer({ paths, secrets });
    motor = started.app;
    origin = new URL(started.url).origin;
  } catch (error) {
    const msg = (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
      ? 'A porta do motor já está em uso. Feche o servidor aberto no terminal (Ctrl+C) e abra o Lumina Lyrics de novo.'
      : `Não foi possível iniciar o motor: ${(error as Error).message}`;
    dialog.showErrorBox(APP_NAME, msg);
    app.exit(1);
    return;
  }
  log('info', `${APP_NAME} ${app.getVersion()} iniciado. Dados em ${dataDir}.`);
  if (copied.length) log('info', `Dados trazidos da pasta do projeto: ${copied.join(', ')}.`);
  if (!tokenProtected) log('warn', 'A criptografia do Windows não está disponível: o token fica como antes.');
  // Com o token já criptografado aqui, tira o token em texto do local.json da pasta do projeto.
  if (!app.isPackaged && root !== dataDir && hasSealedTokenOnly(join(dataDir, 'config', 'local.json'))) {
    try {
      if (scrubPlainToken(join(root, 'config', 'local.json'))) {
        log('info', 'Token em texto removido do config/local.json da pasta do projeto (agora fica só criptografado no app).');
      }
    } catch (error) {
      log('warn', `Não foi possível tirar o token em texto da pasta do projeto: ${(error as Error).message}`);
    }
  }
  hardenSession();
  registerIpc();
  screen.on('display-added', (_e, d) => onDisplaysChanged('added', d));
  screen.on('display-removed', (_e, d) => onDisplaysChanged('removed', d));
  screen.on('display-metrics-changed', (_e, d) => onDisplaysChanged('changed', d));
  ensureAudioSink(); // antes do telão, para já estar pronto quando a captura começar
  openPanel();
  openProjection();
}

// Uma instância só (abrir de novo traz o painel para a frente).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (panel) {
      if (panel.isMinimized()) panel.restore();
      panel.focus();
    }
  });
  app.on('web-contents-created', (_e, contents) => hardenContents(contents));
  app.whenReady().then(start, (error: unknown) => {
    dialog.showErrorBox(APP_NAME, String(error));
    app.exit(1);
  });
  // Ao sair: devolve o telão ao Holyrics (ponte) e fecha o servidor com calma.
  app.on('before-quit', (event) => {
    if (quitting || !motor) return;
    event.preventDefault();
    quitting = true;
    projection?.destroy();
    audioSink?.destroy();
    void motor.close().finally(() => app.quit());
  });
  app.on('window-all-closed', () => app.quit());
}
