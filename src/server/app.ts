/**
 * Composição da aplicação: servidor HTTP local, WebSocket interno, adaptador Holyrics,
 * controlador da apresentação, métricas e simulador.
 *
 * Segurança (ver docs/seguranca.md):
 * - Escuta em 127.0.0.1 por padrão (não exposto à rede/internet).
 * - Cabeçalho Host validado (proteção contra DNS rebinding).
 * - Rotas /control/* exigem Origin igual à própria origem e Content-Type JSON (proteção contra CSRF).
 * - O token do Holyrics fica só no servidor; nunca é enviado ao navegador nem aparece em logs.
 */
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { nowMs } from '../shared/clock.ts';
import type { AnimationSettings, AudioLevels, AudioReport, ClientMessage, GraphicsReport, OperationState, OutputInfo, ServerMessage, StatusSnapshot, ThemeSummary } from '../shared/protocol.ts';
import { applyAnimationControl, effectivePool, ENTRY_PRESET_NAMES, isEntryPresetSetting, normalizeAnimationControl, pickSongPreset } from '../engines/motion/presets.ts';
import { MetricsRecorder } from '../core/metrics.ts';
import { UNKNOWN_MODIFIERS } from '../core/presentation.ts';
import { PresentationController } from '../core/presentation-controller.ts';
import {
  createApiCaller,
  createDisplayCaller,
  setPublicScreenHidden,
  validateEndpoint,
  type HolyricsEndpoint,
} from '../integrations/holyrics/api-client.ts';
import { probeToken, type TokenProbe } from '../integrations/holyrics/handshake.ts';
import { decideBridge, describeReason, ScreenBridge } from '../integrations/holyrics/screen-bridge.ts';
import { BUILTIN_BACKGROUNDS, findBackground, lookOf, type BackgroundDef } from '../engines/graphics/backgrounds.ts';
import { BASS_STYLES, normalizeAudio, type BassStyle } from '../engines/audio/settings.ts';
import { resolveTheme } from '../engines/themes/apply.ts';
import type { ThemeDefinition } from '../engines/themes/schema.ts';
import type { ThemeLibrary } from './themes.ts';
import { ThemeStore, ThemeStoreError } from './theme-store.ts';
import { HolyricsPoller, type PollerConfig } from '../integrations/holyrics/poller.ts';
import { MOCK_TOKEN } from '../integrations/simulator/mock-holyrics.ts';
import { SimulatorController, type SimAction } from '../integrations/simulator/simulator-controller.ts';
import { isLoopbackHost, type AppConfig } from './config.ts';
import { Logger } from './logger.ts';
import { WsHub, type HubClient } from './ws-hub.ts';
import { rankLanAddresses } from './lan-addresses.ts';

export interface AppOptions {
  config: AppConfig;
  /** Grava a configuração local (endereço/token). Omitido nos testes. */
  persist?: () => void;
  /** Pasta com o front-end compilado (vite build). */
  distDir?: string | null;
  /** Modo desenvolvimento: front-end servido pelo Vite em middleware. */
  dev?: boolean;
  logger?: Logger;
  /** Catálogo de fundos (themes/fundos.json). Omitido = fundos de fábrica. */
  backgrounds?: BackgroundDef[];
  /** Biblioteca de temas só para leitura (testes). */
  themes?: ThemeLibrary;
  /** Temas com gestão (9.4): fábrica + config/temas/. Tem prioridade sobre `themes`. */
  themeStore?: ThemeStore;
  /** Endereços IPv4 da rede local (celular como telão). Os testes trocam por uma lista fixa. */
  lanAddresses?: () => string[];
  /** Pastas das imagens dos fundos de tinta (Fase 9): fábrica (themes/imagens) e do operador (config/imagens). */
  imagensDirs?: string[];
  /** Pastas das fontes temáticas (Fase 9): fábrica (themes/fonts) e do operador (config/fonts). */
  fontsDirs?: string[];
}

const MAX_BODY_BYTES = 64 * 1024;

type LiveKey = 'emergency' | 'paused' | 'hidden' | 'black';
const LIVE_KEYS: Record<string, LiveKey> = { 'live/emergency': 'emergency', 'live/pause': 'paused', 'live/hide': 'hidden', 'live/black': 'black' };
const LIVE_LABELS: Record<LiveKey, string> = { emergency: 'Modo de emergência', paused: 'Pausar efeitos', hidden: 'Ocultar letra', black: 'Tela preta' };

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
  "connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** IPv4 das interfaces de rede locais (não inclui loopback). */
/** Endereços da rede local, o do Wi-Fi/cabo primeiro, sem adaptadores virtuais (ver lan-addresses.ts). */
function lanIPv4Addresses(): string[] {
  return rankLanAddresses(networkInterfaces());
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export class App {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly metrics = new MetricsRecorder(1000);
  readonly bootId = randomUUID();
  readonly controller: PresentationController;
  readonly poller: HolyricsPoller;
  readonly hub: WsHub;
  readonly sim = new SimulatorController();

  private readonly options: AppOptions;
  private readonly server: Server;
  private mode: 'real' | 'simulation' = 'real';
  private probe: TokenProbe | null = null;
  private allowedHosts = new Set<string>();
  private localHosts = new Set<string>();
  private projectionKey = '';
  /** Última resposta de relógio por projeção (limite de frequência). */
  private readonly clockRepliedAt = new WeakMap<HubClient, number>();
  /** Último estado do fundo informado por uma projeção (diagnóstico). */
  private graphicsReport: GraphicsReport | null = null;
  /** Ponte automática do telão (oculta o Holyrics com música no ar). */
  private readonly bridge: ScreenBridge;
  /** Controles "Ao vivo" (só na memória: reiniciar volta ao normal). */
  private readonly live = { emergency: false, paused: false, hidden: false, black: false, handedOver: false };
  private lastOperationJson = '';
  /** Rotação "a cada música": música atual e a animação sorteada para ela. */
  private songKey: string | null = null;
  private songPreset: string | null = null;
  /** Fundos do seletor (themes/fundos.json). */
  private readonly backgrounds: BackgroundDef[];
  /** Temas (Fase 6) e os tempos de animação de config/default.json (a velocidade do tema divide esses tempos). */
  private readonly themes: ThemeStore;
  private readonly baseAnimation: AnimationSettings;
  /** Estado da captura de áudio por projeção (Fase 5). */
  private readonly audioReports = new Map<HubClient, AudioReport>();
  private readonly outputs = new Map<HubClient, OutputInfo>();
  private readonly audioLevelsAt = new WeakMap<HubClient, number>();
  private lanUrls: string[] = [];
  private origin = '';
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly intervals: ReturnType<typeof setInterval>[] = [];
  private requestsAtConnect = 0;
  private connectedAt: number | null = null;
  private vite: { middlewares: (req: IncomingMessage, res: ServerResponse, next: () => void) => void; close(): Promise<void> } | null =
    null;

  constructor(options: AppOptions) {
    this.options = options;
    this.config = options.config;
    this.logger = options.logger ?? new Logger();
    this.logger.addSecret(this.config.holyrics.token);
    this.backgrounds = options.backgrounds ?? BUILTIN_BACKGROUNDS;
    this.themes = options.themeStore ?? ThemeStore.fromLibrary(options.themes ?? { themes: [], problems: [] });
    this.baseAnimation = { ...this.config.display.animation };
    for (const p of this.themes.library.problems) this.logger.log('warn', 'temas', `Tema ignorado (${p.file}): ${p.errors.join('; ')}`);
    // Ao iniciar: vale o tema escolhido (e o fundo trocado por cima, se houver). O áudio fica como
    // o operador deixou (foco, intensidade e estilo do bass são lembrados em local.json).
    const startTheme = this.findTheme(this.config.theme.id);
    if (startTheme) {
      this.applyTheme(startTheme, false);
      if (this.config.theme.fundo) this.applyBackground(this.config.theme.fundo);
    } else {
      this.config.theme.id = '';
      this.applyBackground(this.config.display.graphics.background);
    }

    const displayCaller = createDisplayCaller(() => this.endpoint());
    this.bridge = new ScreenBridge(
      (hide) => setPublicScreenHidden(displayCaller, hide, this.config.holyrics.requestTimeoutMs),
      (level, message) => this.logger.log(level, 'telão', message),
      { unhideDelayMs: this.config.holyrics.screenBridge.unhideDelayMs, retryMs: this.config.holyrics.screenBridge.retryMs },
      () => {
        this.syncOperation();
        this.markDirty();
      },
    );

    this.controller = new PresentationController(this.controllerConfig(), this.bootId, this.metrics, {
      dispatch: (command) => {
        command.timing.sentAt = nowMs();
        // Gerenciamento de animações (Fase 7, etapa D): escolhas do operador por cima do tema.
        command.animation = this.effectiveAnimation();
        this.hub.broadcast('renderer', { type: 'display', command, replay: false });
        this.markDirty();
      },
      log: (level, message) => this.logger.log(level, 'apresentação', message),
      sourceChangedAt: (slideKey, detectedAt, notBefore) => {
        if (this.mode !== 'simulation' || !slideKey) return null;
        const at = this.sim.mock.changeTimes.get(slideKey);
        // A mudança tem de ser a que causou esta exibição: depois da anterior e antes da detecção.
        return at !== undefined && at > notBefore && at <= detectedAt ? at : null;
      },
    });

    this.poller = new HolyricsPoller(createApiCaller(() => this.endpoint()), this.pollerConfig(), {
      onOutcome: (outcome) => {
        const before = this.controller.machine.consecutiveFailures;
        if (!outcome.ok) {
          const n = outcome.consecutiveFailures;
          if (n === 1 || n === this.config.holyrics.failureThreshold || n % 20 === 0) {
            this.logger.log('warn', 'holyrics', `Falha ${n}: ${outcome.error.message} — nova tentativa em ${outcome.nextDelayMs} ms`);
          }
        } else if (before > 0) {
          this.logger.log('info', 'holyrics', `Comunicação restabelecida após ${before} falha(s).`);
        }
        this.controller.handleOutcome(outcome);
        this.evaluateBridge();
        if (!outcome.ok || outcome.changed || before > 0) this.markDirty();
      },
      onNotice: (level, message) => this.logger.log(level, 'holyrics', message),
    });

    this.hub = new WsHub({
      isAllowedRequest: (req) => this.isAllowedHost(req) && this.isSameOrigin(req) && this.isWsAllowed(req),
      onConnect: (client) => {
        this.onClientConnect(client);
        setImmediate(() => this.evaluateBridge());
      },
      onMessage: (client, message) => this.onClientMessage(client, message),
      onDisconnect: (client) => {
        if (client.role === 'renderer' && !client.preview) this.logger.log('info', 'projeção', 'Janela de projeção desconectada.');
        this.audioReports.delete(client);
        this.outputs.delete(client);
        setImmediate(() => this.evaluateBridge());
        this.markDirty();
      },
    });

    this.logger.onEntry((entry) => this.hub.broadcast('dashboard', { type: 'log', entry }));

    this.server = createServer((req, res) => {
      this.route(req, res).catch((error: unknown) => {
        const status = error instanceof HttpError ? error.status : 500;
        if (status >= 500) this.logger.log('error', 'http', `Erro interno: ${(error as Error).message}`);
        if (!res.headersSent) {
          res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: (error as Error).message }));
        } else res.end();
      });
    });
    this.server.on('upgrade', (req, socket, head) => {
      const handled = this.hub.handleUpgrade(req, socket, head);
      if (!handled && !this.vite) socket.destroy();
    });
  }

  // ---------------- ciclo de vida ----------------

  async listen(): Promise<{ host: string; port: number; url: string }> {
    const lan = this.config.projection.lan;
    const { port } = this.config.server;
    const host = lan ? '0.0.0.0' : this.config.server.host;
    if (!isLoopbackHost(host)) {
      this.logger.log('warn', 'servidor', `ATENÇÃO: servidor escutando em ${host} (fora do localhost). Não exponha à internet.`);
    }
    if (lan) this.logger.log('warn', 'servidor', 'Projeção pelo celular ligada: a página de projeção fica acessível na rede local, com chave.');
    if (this.options.dev) await this.startVite();
    await new Promise<void>((resolvePromise, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, host, () => {
        this.server.off('error', reject);
        resolvePromise();
      });
    });
    const address = this.server.address();
    const actualPort = address && typeof address === 'object' ? address.port : port;
    const hostForUrl = host.includes(':') ? `[${host}]` : host;
    this.localHosts = new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`, `[::1]:${actualPort}`]);
    this.allowedHosts = new Set(this.localHosts);
    if (!lan && !isLoopbackHost(host)) this.allowedHosts.add(`${hostForUrl}:${actualPort}`.toLowerCase());
    if (lan) {
      this.projectionKey = randomBytes(16).toString('hex');
      const ips = (this.options.lanAddresses ?? lanIPv4Addresses)();
      for (const ip of ips) this.allowedHosts.add(`${ip}:${actualPort}`.toLowerCase());
      this.lanUrls = ips.map((ip) => `http://${ip}:${actualPort}/renderer/?key=${this.projectionKey}`);
    }
    this.origin = lan ? `http://127.0.0.1:${actualPort}` : `http://${hostForUrl}:${actualPort}`;

    this.intervals.push(setInterval(() => this.controller.tick(), 250));
    this.intervals.push(
      setInterval(() => {
        this.hub.broadcast('renderer', { type: 'heartbeat', now: nowMs(), state: this.controller.machine.state });
      }, this.config.display.heartbeatMs),
    );
    this.intervals.push(setInterval(() => this.markDirty(), 1000));
    // O tick pode retirar a letra por segurança: garante que o painel veja.
    this.logger.log('info', 'servidor', `Servidor local em ${this.origin}`);
    return { host, port: actualPort, url: this.origin };
  }

  async close(): Promise<void> {
    // Primeiro devolve o telão ao Holyrics (Ctrl+C no terminal), depois para o resto.
    await this.bridge.release();
    this.bridge.dispose();
    this.poller.stop();
    for (const t of this.intervals) clearInterval(t);
    if (this.statusTimer) clearTimeout(this.statusTimer);
    await this.sim.stop();
    await this.hub.close();
    await this.vite?.close();
    this.server.closeAllConnections?.();
    await new Promise<void>((resolvePromise) => this.server.close(() => resolvePromise()));
  }

  private async startVite(): Promise<void> {
    const { createServer: createViteServer } = await import('vite');
    const root = resolve(import.meta.dirname, '..', '..');
    this.vite = (await createViteServer({
      configFile: join(root, 'vite.config.ts'),
      server: { middlewareMode: true, hmr: { server: this.server } },
      appType: 'mpa',
    })) as unknown as NonNullable<App['vite']>;
  }

  // ---------------- conexão com o Holyrics ----------------

  /** Preenche cores, aurora e partículas a partir do fundo escolhido (id desconhecido → Violeta). */
  private applyBackground(id: string): BackgroundDef {
    const def = findBackground(this.backgrounds, id);
    const g = this.config.display.graphics;
    delete g.image; // limpa o modo tinta antes (lookOf só traz image quando o fundo tem)
    Object.assign(g, lookOf(def), { background: def.id });
    return def;
  }

  private broadcastGraphics(): void {
    const g = this.config.display.graphics;
    this.hub.broadcast('renderer', { type: 'graphics', graphics: { ...g, ...lookOf(g) } });
  }

  private findTheme(id: string): ThemeDefinition | null {
    return this.themes.find(id)?.theme ?? null;
  }

  /** Aplica um tema nos motores (9.5: sem reiniciar). `includeAudio` = também foco, intensidade e bass. */
  private applyTheme(theme: ThemeDefinition, includeAudio: boolean): void {
    const r = resolveTheme(theme, this.baseAnimation, this.backgrounds);
    Object.assign(this.config.display.typography, r.typography);
    Object.assign(this.config.display.animation, r.animation);
    delete this.config.display.graphics.image; // limpa o modo tinta antes
    Object.assign(this.config.display.graphics, lookOf(r.look), { background: r.background });
    if (includeAudio) {
      this.config.audio.focus = r.audio.focus;
      this.config.audio.intensity = r.audio.intensity;
      Object.assign(this.config.audio.bassLine, r.audio.bass);
    }
  }

  private themeSummaries(): ThemeSummary[] {
    return this.themes.entries.map(({ theme: t, origin }) => {
      const r = resolveTheme(t, this.baseAnimation, this.backgrounds);
      return {
        id: t.id,
        origin,
        name: t.name,
        description: t.description,
        version: t.version,
        background: r.background,
        look: r.look,
        text: { fontFamily: t.typography.fontFamily, fontWeight: t.typography.fontWeight, color: t.colors.text, letterSpacing: t.typography.letterSpacing },
      };
    });
  }

  /** A projeção que está capturando (ou a que pode capturar) representa o áudio no painel. */
  /**
   * A projeção achou a entrada salva pelo nome (o Windows trocou o código dela, ex.: placa USB em
   * outra porta): guarda o código novo para a próxima vez. Só para entrada escolhida pelo operador.
   */
  private adoptRenamedDevice(report: AudioReport): void {
    const source = this.config.audio.source;
    if (!report.supported || !report.running || !report.foundByName || !report.deviceId) return;
    if (source.kind !== 'device' || source.deviceId === 'default' || source.deviceId === report.deviceId) return;
    this.config.audio.source = { ...source, deviceId: report.deviceId };
    this.options.persist?.();
    this.broadcastAudio();
    this.logger.log('info', 'áudio', `Entrada "${source.label}" achada pelo nome (o Windows trocou o código dela). Escolha atualizada.`);
    this.markDirty();
  }

  private bestAudioReport(): AudioReport | null {
    const all = [...this.audioReports.values()];
    return all.find((r) => r.running) ?? all.find((r) => r.supported) ?? all[0] ?? null;
  }

  private broadcastAudio(): void {
    this.hub.broadcast('renderer', { type: 'audio', audio: this.config.audio });
  }

  /** Decide e aplica a ponte do telão com o estado atual (chamada a cada resposta do Holyrics). */
  private evaluateBridge(): void {
    const m = this.controller.machine;
    const permissions = this.probe?.permissions;
    this.bridge.update(
      decideBridge({
        enabled: this.config.holyrics.screenBridge.enabled,
        connected: this.poller.isRunning && m.lastSuccessAt !== null && m.consecutiveFailures < this.config.holyrics.failureThreshold,
        renderers: this.hub.count('renderer'),
        presentationType: m.snapshot?.presentation?.type ?? null,
        canWrite: permissions ? permissions.includes('SetDisplaySettings') : null,
      }),
    );
  }

  /**
   * Estado "Ao vivo" enviado ao telão. Espera (`standby`): com a ponte ligada, o telão está com o
   * Holyrics sempre que a ponte não está mostrando o motor — ou seja, fora de música e depois que o
   * Holyrics foi de fato mostrado (o atraso de 500 ms entre músicas não apaga o motor à toa).
   * Música no ar (`song`): sai da espera na hora, junto com a letra.
   */
  operationState(): OperationState {
    const st = this.bridge.status;
    const bridgeOn = this.config.holyrics.screenBridge.enabled;
    const motorOnAir = st.reason === 'song' || st.holyricsHidden === true;
    return {
      emergency: this.live.emergency,
      paused: this.live.paused,
      hidden: this.live.hidden,
      black: this.live.black,
      standby: this.live.handedOver || (bridgeOn && !motorOnAir),
      handedOver: this.live.handedOver,
    };
  }

  /**
   * Animação que vai para o telão (Fase 7, etapa D): a do tema com as escolhas do operador por cima.
   * Rotação "a cada música": sorteia uma animação quando a música muda e mantém até acabar.
   */
  effectiveAnimation(): AnimationSettings {
    const c = this.config.display.animationControl;
    const song = this.controller.machine.snapshot?.presentation;
    const key = song && song.type === 'song' ? song.id : null;
    if (c.rotation === 'musica' && key && key !== this.songKey) {
      this.songKey = key;
      this.songPreset = pickSongPreset(effectivePool(c), this.songPreset);
      this.logger.log('info', 'projeção', `Animação desta música: ${this.songPreset}.`);
    }
    return applyAnimationControl(this.config.display.animation, c, c.rotation === 'musica' ? this.songPreset : null);
  }

  /** Manda o estado "Ao vivo" ao telão quando ele muda (e registra a entrada/saída da espera). */
  private syncOperation(): void {
    const op = this.operationState();
    const json = JSON.stringify(op);
    if (json === this.lastOperationJson) return;
    const before = this.lastOperationJson ? (JSON.parse(this.lastOperationJson) as OperationState) : null;
    this.lastOperationJson = json;
    if (before && before.standby !== op.standby) {
      this.logger.log('info', 'projeção', op.standby ? 'Motor em espera: telão com o Holyrics (fundo apagado).' : 'Motor ativo: música no ar.');
    }
    this.hub.broadcast('renderer', { type: 'operation', operation: op });
  }

  /** Antes de trocar de Holyrics (real↔simulador) ou desconectar: devolve o telão ao Holyrics atual. */
  private releaseBridgeAtCurrentEndpoint(): void {
    const ep = { ...this.endpoint() };
    const caller = createDisplayCaller(() => ep);
    void this.bridge.release(1500, (hide) => setPublicScreenHidden(caller, hide, this.config.holyrics.requestTimeoutMs));
  }

  private bridgeView() {
    const permissions = this.probe?.permissions;
    const st = this.bridge.status;
    return {
      enabled: this.config.holyrics.screenBridge.enabled,
      canWrite: permissions ? permissions.includes('SetDisplaySettings') : null,
      holyricsHidden: st.holyricsHidden,
      reason: st.reason ? describeReason(st.reason) : null,
      error: st.error,
    };
  }

  private endpoint(): HolyricsEndpoint {
    if (this.mode === 'simulation') {
      return { host: '127.0.0.1', port: this.sim.mock.port ?? this.config.simulator.port, token: MOCK_TOKEN };
    }
    const h = this.config.holyrics;
    return { host: h.host, port: h.port, token: h.token };
  }

  private pollerConfig(): PollerConfig {
    const h = this.config.holyrics;
    return {
      pollIntervalMs: h.pollIntervalMs,
      requestTimeoutMs: h.requestTimeoutMs,
      maxBackoffMs: h.maxBackoffMs,
      pollModifiers: h.pollModifiers,
      modifiersEveryNTicks: h.modifiersEveryNTicks,
      fullRefreshMs: h.fullRefreshMs,
    };
  }

  private controllerConfig() {
    return {
      failureThreshold: this.config.holyrics.failureThreshold,
      staleClearMs: this.config.display.staleClearMs,
      reanimateIdenticalText: this.config.display.reanimateIdenticalText,
      animation: this.config.display.animation,
      typography: this.config.display.typography,
      graphics: this.config.display.graphics,
    };
  }

  connect(params: { host?: string; port?: number; token?: string } = {}): void {
    const h = this.config.holyrics;
    const host = (params.host ?? h.host).trim();
    const port = params.port ?? h.port;
    const problem = validateEndpoint(host, port);
    if (problem) throw new HttpError(400, problem);
    const endpointChanged = host !== h.host || port !== h.port;
    if (typeof params.token === 'string' && params.token.length > 0) {
      if (params.token.length > 512) throw new HttpError(400, 'Token longo demais.');
      h.token = params.token;
    } else if (endpointChanged) {
      // Segurança: não reenviar o token salvo para um endereço diferente sem o operador informá-lo de novo.
      h.token = '';
    }
    h.host = host;
    h.port = port;
    this.logger.addSecret(h.token);
    this.options.persist?.();
    if (!h.token) this.logger.log('warn', 'holyrics', 'Nenhum token configurado: o Holyrics deve recusar as requisições.');
    this.startPolling('real');
  }

  private startPolling(mode: 'real' | 'simulation'): void {
    this.releaseBridgeAtCurrentEndpoint();
    this.poller.stop();
    this.mode = mode;
    this.probe = null;
    this.controller.connect();
    this.requestsAtConnect = this.poller.requestCount;
    this.connectedAt = nowMs();
    const ep = this.endpoint();
    this.logger.log(
      'info',
      'holyrics',
      `Conectando a ${ep.host}:${ep.port} (${mode === 'simulation' ? 'SIMULADOR' : 'Holyrics real'}), intervalo ${this.config.holyrics.pollIntervalMs} ms.`,
    );
    const caller = createApiCaller(() => this.endpoint());
    void probeToken(caller, this.config.holyrics.requestTimeoutMs).then((probe) => {
      if (this.mode !== mode || !this.poller.isRunning) return;
      this.probe = probe;
      if (probe.error) this.logger.log('info', 'holyrics', `GetTokenInfo indisponível (${probe.error}). Requer Holyrics 2.25.0+.`);
      else {
        this.logger.log('info', 'holyrics', `Holyrics ${probe.version ?? '?'}; permissões: ${probe.permissions?.join(', ') ?? '?'}`);
        if (probe.missing && probe.missing.length > 0) {
          this.logger.log('warn', 'holyrics', `Token sem permissão para: ${probe.missing.join(', ')}`);
        }
      }
      this.evaluateBridge();
      this.markDirty();
    });
    this.poller.start();
    this.markDirty();
  }

  disconnect(): void {
    this.releaseBridgeAtCurrentEndpoint();
    this.poller.stop();
    this.controller.disconnect();
    this.connectedAt = null;
    this.logger.log('info', 'holyrics', 'Desconectado pelo operador.');
    this.markDirty();
  }

  async startSimulation(): Promise<void> {
    if (!this.sim.running) {
      const port = await this.sim.start(this.config.simulator.port);
      this.sim.mock.present(0, 0);
      this.logger.log('info', 'simulador', `Simulador do Holyrics ativo em 127.0.0.1:${port} (MODO SIMULAÇÃO).`);
    }
    this.startPolling('simulation');
  }

  async stopSimulation(): Promise<void> {
    if (this.mode === 'simulation') this.disconnect();
    await this.sim.stop();
    this.mode = 'real';
    this.logger.log('info', 'simulador', 'Simulador encerrado.');
    this.markDirty();
  }

  /** Gatilho do Holyrics: só antecipa a consulta; o conteúdo recebido é ignorado. */
  wakeFromHook(): void {
    this.poller.wake();
  }

  // ---------------- clientes WebSocket ----------------

  private onClientConnect(client: HubClient): void {
    const hello: ServerMessage = {
      type: 'hello',
      bootId: this.bootId,
      role: client.role,
      staleClearMs: this.config.display.staleClearMs,
      heartbeatMs: this.config.display.heartbeatMs,
      now: nowMs(),
    };
    this.hub.send(client, hello);
    if (client.role === 'renderer') {
      const last = this.controller.lastCommand;
      if (last) this.hub.send(client, { type: 'display', command: last, replay: true });
      if (!client.preview) this.hub.send(client, { type: 'audio', audio: this.config.audio });
      this.hub.send(client, { type: 'operation', operation: this.operationState() });
      if (!client.preview) this.logger.log('info', 'projeção', 'Janela de projeção conectada.');
    } else {
      for (const entry of this.logger.recent(200)) this.hub.send(client, { type: 'log', entry });
      this.hub.send(client, { type: 'status', status: this.status() });
    }
    this.markDirty();
  }

  private onClientMessage(client: HubClient, message: ClientMessage): void {
    if (client.role !== 'renderer' || client.preview) return;
    if (message.type === 'clock') {
      // Sincronização de relógio. Limitada a 1 resposta a cada 100 ms por projeção.
      const t1 = nowMs();
      const last = this.clockRepliedAt.get(client) ?? 0;
      if (typeof message.t0 !== 'number' || !Number.isFinite(message.t0) || t1 - last < 100) return;
      this.clockRepliedAt.set(client, t1);
      this.hub.send(client, { type: 'clock', t0: message.t0, t1 });
      return;
    }
    if (message.type === 'graphics') {
      const report = sanitizeGraphicsReport(message.report);
      if (!report) return;
      const changed = JSON.stringify(report) !== JSON.stringify(this.graphicsReport);
      if (report.error && report.error !== this.graphicsReport?.error) {
        this.logger.log('warn', 'fundo', `Fundo animado em modo reserva: ${report.error}`);
      }
      if (report.renderer === 'webgl' && this.graphicsReport?.renderer === 'fallback') {
        this.logger.log('info', 'fundo', 'Fundo animado voltou: WebGL ativo de novo.');
      }
      this.graphicsReport = report;
      if (changed) this.markDirty();
      return;
    }
    if (message.type === 'audio-report') {
      const report = sanitizeAudioReport(message.report);
      if (!report) return;
      const before = this.audioReports.get(client);
      if (report.error && report.error !== before?.error) this.logger.log('warn', 'áudio', `Captura de áudio: ${report.error}`);
      if (report.running && !before?.running) {
        this.logger.log('info', 'áudio', report.recovered ? 'Áudio reconectado sozinho: a captura voltou.' : 'Captura de áudio ativa.');
      }
      if (report.retrying && !before?.retrying) this.logger.log('info', 'áudio', 'Tentando reconectar o áudio sozinho (a cada 5 s). Confira o cabo ou a placa de áudio.');
      this.audioReports.set(client, report);
      this.adoptRenamedDevice(report);
      if (JSON.stringify(report) !== JSON.stringify(before)) this.markDirty();
      return;
    }
    if (message.type === 'output') {
      const info = sanitizeOutputInfo(message.info);
      if (!info) return;
      const before = this.outputs.get(client);
      this.outputs.set(client, info);
      if (before && before.visible !== info.visible) {
        // Em espera, o Holyrics cobre a janela do motor e o navegador a vê como oculta: é o normal
        // (só registro em info). Fora da espera, oculta = minimizada/coberta por engano: aviso.
        const expected = this.operationState().standby;
        if (info.visible) this.logger.log('info', 'telão', 'Janela do telão visível de novo.');
        else if (expected) this.logger.log('info', 'telão', 'Janela do telão coberta pelo Holyrics (motor em espera).');
        else this.logger.log('warn', 'telão', 'Janela do telão oculta ou minimizada: o navegador reduz os quadros.');
      }
      if (before && before.fullscreen !== info.fullscreen) {
        this.logger.log('info', 'telão', info.fullscreen ? 'Telão em tela cheia.' : 'Telão saiu da tela cheia.');
      }
      if (JSON.stringify(info) !== JSON.stringify(before)) this.markDirty();
      return;
    }
    if (message.type === 'audio-levels') {
      // Só repassa ao medidor do painel; no máximo 15 por segundo por projeção.
      const t = nowMs();
      if (t - (this.audioLevelsAt.get(client) ?? 0) < 66) return;
      const levels = sanitizeAudioLevels(message.levels);
      if (!levels) return;
      this.audioLevelsAt.set(client, t);
      this.hub.broadcast('dashboard', { type: 'audio-levels', levels });
      return;
    }
    if (message.type === 'ack' && message.ack && typeof message.ack.seq === 'number') {
      this.controller.handleAck(message.ack);
    } else if (message.type === 'frames' && message.report && typeof message.report.seq === 'number') {
      this.controller.handleFrames(message.report);
    }
  }

  private markDirty(): void {
    if (this.statusTimer) return;
    this.statusTimer = setTimeout(() => {
      this.statusTimer = null;
      if (this.hub.count('dashboard', true) > 0) this.hub.broadcast('dashboard', { type: 'status', status: this.status() });
    }, 100);
  }

  status(): StatusSnapshot {
    const m = this.controller.machine;
    const ep = this.endpoint();
    const summaries = this.metrics.summaries();
    const elapsed = this.connectedAt ? (nowMs() - this.connectedAt) / 1000 : null;
    const requests = this.poller.requestCount - this.requestsAtConnect;
    return {
      bootId: this.bootId,
      state: m.state,
      connection: {
        mode: this.mode,
        configured: { host: this.config.holyrics.host, port: this.config.holyrics.port },
        host: ep.host,
        port: ep.port,
        tokenConfigured: ep.token.length > 0,
        active: this.poller.isRunning,
        consecutiveFailures: m.consecutiveFailures,
        lastError: m.lastError,
        lastSuccessAt: m.lastSuccessAt,
        lastRttMs: summaries.find((s) => s.name === 'poll_rtt')?.last ?? null,
        holyricsVersion: this.probe?.version ?? null,
        tokenPermissions: this.probe?.permissions ?? null,
        missingPermissions: this.probe?.missing ?? null,
        modifiersAvailable: this.poller.isRunning ? this.poller.modifiersAvailable : null,
      },
      presentation: m.snapshot?.presentation ?? null,
      modifiers: m.snapshot?.modifiers ?? UNKNOWN_MODIFIERS,
      rawText: m.snapshot?.rawText ?? null,
      display: m.display,
      lastDisplaySeq: this.controller.lastSeq,
      lastUpdateAt: this.controller.lastUpdateAt,
      renderers: this.hub.count('renderer'),
      simulation: {
        running: this.sim.running,
        port: this.sim.mock.port,
        faults: this.sim.running ? this.sim.mock.faults : null,
        songs: this.sim.mock.songs.map((s) => s.name),
      },
      projection: { lan: this.config.projection.lan, urls: this.lanUrls },
      typography: this.config.display.typography,
      graphics: this.config.display.graphics,
      graphicsReport: this.graphicsReport,
      backgrounds: this.backgrounds,
      themes: this.themeSummaries(),
      theme: { ...this.config.theme, problems: this.themes.library.problems },
      audio: { settings: this.config.audio, report: this.bestAudioReport() },
      bridge: this.bridgeView(),
      operation: this.operationState(),
      animationControl: { ...this.config.display.animationControl, pool: [...this.config.display.animationControl.pool] },
      output: this.outputs.values().next().value ?? null,
      baseAnimation: { ...this.baseAnimation },
      hook: { url: `${this.origin}/hooks/holyrics?key=${this.config.hook.key}` },
      requests: { total: requests, perSecond: elapsed && elapsed > 1 ? requests / elapsed : null },
      pollIntervalMs: this.config.holyrics.pollIntervalMs,
      metrics: summaries,
    };
  }

  // ---------------- HTTP ----------------

  private isAllowedHost(req: IncomingMessage): boolean {
    const host = (req.headers.host ?? '').toLowerCase();
    return this.allowedHosts.has(host);
  }

  private isSameOrigin(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return false;
    return origin.toLowerCase() === `http://${(req.headers.host ?? '').toLowerCase()}`;
  }

  /** Requisição de outro aparelho da rede (ex.: celular como telão). */
  private isRemoteRequest(req: IncomingMessage): boolean {
    return !this.localHosts.has((req.headers.host ?? '').toLowerCase());
  }

  private hasProjectionKey(url: URL): boolean {
    const key = url.searchParams.get('key') ?? '';
    return this.projectionKey !== '' && safeEqual(key, this.projectionKey);
  }

  /** WebSocket de outro aparelho: somente a projeção, com a chave, nunca a prévia. */
  private isWsAllowed(req: IncomingMessage): boolean {
    if (!this.isRemoteRequest(req)) return true;
    const url = new URL(req.url ?? '/', 'http://local');
    return url.searchParams.get('role') === 'renderer' && url.searchParams.get('preview') !== '1' && this.hasProjectionKey(url);
  }

  /** Outro aparelho da rede: só a página de projeção (com chave) e os arquivos públicos do front-end. */
  private async routeRemote(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    if (!this.config.projection.lan) throw new HttpError(403, 'Acesso pela rede desligado.');
    if (req.method !== 'GET') throw new HttpError(405, 'Use GET.');
    const path = url.pathname;
    const isPage = path === '/renderer' || path === '/renderer/';
    if (!isPage && !path.startsWith('/assets/')) throw new HttpError(403, 'Pela rede, só a página de projeção está disponível.');
    if (isPage && !this.hasProjectionKey(url)) throw new HttpError(403, 'Chave da projeção inválida.');
    if (this.vite) {
      this.vite.middlewares(req, res, () => {
        res.writeHead(404).end('Não encontrado');
      });
      return;
    }
    this.serveStatic(isPage ? '/renderer/' : path, res);
  }

  private async readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolvePromise, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new HttpError(413, 'Corpo da requisição grande demais.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  private async readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/json') throw new HttpError(415, 'Content-Type deve ser application/json.');
    const text = await this.readBody(req);
    if (!text) return {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      /* cai no erro abaixo */
    }
    throw new HttpError(400, 'JSON inválido.');
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(body));
  }

  private async route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.isAllowedHost(req)) throw new HttpError(421, 'Host não permitido.');
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname;

    if (this.isRemoteRequest(req)) {
      await this.routeRemote(req, res, url);
      return;
    }

    if (path === '/hooks/holyrics') {
      if (req.method !== 'POST' && req.method !== 'GET') throw new HttpError(405, 'Método não permitido.');
      const key = url.searchParams.get('key') ?? '';
      if (!this.config.hook.key || !safeEqual(key, this.config.hook.key)) throw new HttpError(403, 'Chave inválida.');
      if (req.method === 'POST') await this.readBody(req); // conteúdo ignorado de propósito
      this.wakeFromHook();
      res.writeHead(204).end();
      return;
    }

    if (path.startsWith('/control/')) {
      if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
      if (!this.isSameOrigin(req)) throw new HttpError(403, 'Origem não permitida.');
      const body = await this.readJson(req);
      const extra = await this.control(path.slice('/control/'.length), body);
      this.json(res, 200, { ok: true, ...(extra ?? {}), status: this.status() });
      return;
    }

    if (path === '/local/status' && req.method === 'GET') {
      this.json(res, 200, this.status());
      return;
    }
    if (path === '/local/metrics' && req.method === 'GET') {
      this.json(res, 200, { summaries: this.metrics.summaries(), raw: this.metrics.raw(), mode: this.mode });
      return;
    }

    if (path.startsWith('/imagens/')) {
      if (req.method !== 'GET') throw new HttpError(405, 'Use GET.');
      this.serveImage(path.slice('/imagens/'.length), res);
      return;
    }

    if (path.startsWith('/fonts/')) {
      if (req.method !== 'GET') throw new HttpError(405, 'Use GET.');
      this.serveFont(path.slice('/fonts/'.length), res);
      return;
    }

    if (path === '/') {
      res.writeHead(302, { Location: '/dashboard/' }).end();
      return;
    }

    if (this.vite) {
      this.vite.middlewares(req, res, () => {
        res.writeHead(404).end('Não encontrado');
      });
      return;
    }
    this.serveStatic(path, res);
  }

  private async control(action: string, body: Record<string, unknown>): Promise<Record<string, unknown> | void> {
    switch (action) {
      case 'connect': {
        const port = body.port === undefined ? undefined : Number(body.port);
        this.connect({
          host: typeof body.host === 'string' ? body.host : undefined,
          port: port === undefined || Number.isNaN(port) ? undefined : port,
          token: typeof body.token === 'string' ? body.token : undefined,
        });
        return;
      }
      case 'disconnect':
        this.disconnect();
        return;
      // ----- Áudio reativo (Fase 5, seção 8.5) -----
      case 'audio/enabled': {
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        this.config.audio.enabled = body.enabled;
        this.options.persist?.();
        this.broadcastAudio();
        this.logger.log('info', 'áudio', `Áudio reativo ${body.enabled ? 'ligado' : 'desligado'}.`);
        this.markDirty();
        return;
      }
      case 'audio/source': {
        if (body.kind !== 'device' && body.kind !== 'system') throw new HttpError(400, 'Fonte inválida.');
        const next = normalizeAudio({ ...this.config.audio, source: { kind: body.kind, deviceId: body.deviceId, label: body.label } });
        this.config.audio.source = next.source;
        this.options.persist?.();
        this.broadcastAudio();
        this.logger.log('info', 'áudio', `Fonte de áudio: ${next.source.kind === 'system' ? 'som do PC (compartilhamento de tela)' : next.source.label}.`);
        this.markDirty();
        return;
      }
      case 'audio/settings': {
        // Ajustes parciais: foco, sensibilidade, intensidade, suavização, limite, faixas e alvos.
        if ('focus' in body && body.focus !== 'bateria' && body.focus !== 'baixo' && body.focus !== 'guitarra') throw new HttpError(400, 'Foco inválido.');
        const allowed = ['focus', 'sensitivity', 'intensity', 'smoothing', 'limit', 'bassMaxHz', 'trebleMinHz', 'targets', 'textPulse'];
        const patch: Record<string, unknown> = {};
        for (const k of allowed) {
          if (!(k in body)) continue;
          if (k === 'targets') patch[k] = { ...this.config.audio.targets, ...(body.targets as object) };
          else if (k === 'textPulse') patch[k] = { ...this.config.audio.textPulse, ...(body.textPulse && typeof body.textPulse === 'object' ? (body.textPulse as object) : {}) };
          else patch[k] = body[k];
        }
        if (Object.keys(patch).length === 0) throw new HttpError(400, 'Nada para ajustar.');
        const next = normalizeAudio({ ...this.config.audio, ...patch });
        Object.assign(this.config.audio, { ...next, enabled: this.config.audio.enabled, source: this.config.audio.source, bassLine: this.config.audio.bassLine });
        this.options.persist?.();
        this.broadcastAudio();
        this.markDirty();
        return;
      }
      case 'audio/bassline': {
        // Bass: ligar/desligar e/ou trocar o estilo (linha, ondas, equalizador, gravitacional, cardiaco).
        const hasEnabled = typeof body.enabled === 'boolean';
        const hasStyle = typeof body.style === 'string';
        if (!hasEnabled && !hasStyle) throw new HttpError(400, 'Informe "enabled" e/ou "style".');
        if (hasStyle && !(BASS_STYLES as readonly string[]).includes(body.style as string)) throw new HttpError(400, 'Estilo de bass inválido.');
        if (hasEnabled) this.config.audio.bassLine.enabled = body.enabled as boolean;
        if (hasStyle) this.config.audio.bassLine.style = body.style as BassStyle;
        this.options.persist?.();
        this.broadcastAudio();
        const b = this.config.audio.bassLine;
        this.logger.log('info', 'áudio', `Bass ${b.enabled ? 'ligado' : 'desligado'} (estilo: ${b.style}).`);
        this.markDirty();
        return;
      }
      // ----- Gestão dos temas (Fase 6, seção 9.4) -----
      case 'theme/get': {
        const e = this.themes.find(typeof body.id === 'string' ? body.id : '');
        if (!e) throw new HttpError(404, 'Tema não encontrado.');
        return { theme: e.theme, origin: e.origin, original: this.themes.factoryTheme(e.theme.id) };
      }
      case 'theme/save':
      case 'theme/import':
      case 'theme/duplicate':
      case 'theme/delete':
      case 'theme/restore': {
        const id = typeof body.id === 'string' ? body.id : '';
        let entry: { theme: ThemeDefinition } | null = null;
        let verb = '';
        try {
          if (action === 'theme/save') [entry, verb] = [this.themes.save(body.theme), 'salvo'];
          else if (action === 'theme/import') [entry, verb] = [this.themes.importTheme(body.theme), 'importado'];
          else if (action === 'theme/duplicate') [entry, verb] = [this.themes.duplicate(id), 'duplicado'];
          else if (action === 'theme/restore') [entry, verb] = [this.themes.restore(id), 'restaurado ao original'];
          else {
            this.themes.remove(id);
            verb = 'excluído';
          }
        } catch (e) {
          if (e instanceof ThemeStoreError) throw new HttpError(400, e.message);
          throw e;
        }
        const affected = entry?.theme.id ?? id;
        this.logger.log('info', 'temas', `Tema "${entry?.theme.name ?? id}" ${verb}.`);
        if (affected === this.config.theme.id) {
          if (entry && action !== 'theme/duplicate' && action !== 'theme/import') {
            // O tema no telão mudou: vale na hora (9.5).
            this.applyTheme(entry.theme, true);
            if (this.config.theme.fundo) this.applyBackground(this.config.theme.fundo);
            this.controller.updateConfig(this.controllerConfig());
            this.broadcastGraphics();
            this.broadcastAudio();
            this.hub.broadcast('renderer', { type: 'reanimate', typography: { ...this.config.display.typography }, animation: this.effectiveAnimation() });
          } else if (!entry) {
            this.config.theme = { id: '', fundo: null }; // excluído: o visual fica como está, sem tema
          }
          this.options.persist?.();
        }
        this.markDirty();
        return entry ? { theme: entry.theme } : {};
      }
      // ----- Temas (Fase 6) -----
      case 'theme/apply': {
        const id = typeof body.id === 'string' ? body.id : '';
        const theme = this.findTheme(id);
        if (!theme) throw new HttpError(400, 'Tema desconhecido.');
        this.config.theme = { id: theme.id, fundo: null };
        this.applyTheme(theme, true);
        this.config.display.graphics.enabled = true;
        this.controller.updateConfig(this.controllerConfig());
        this.options.persist?.();
        this.broadcastGraphics();
        this.broadcastAudio();
        this.hub.broadcast('renderer', {
          type: 'reanimate',
          typography: { ...this.config.display.typography },
          animation: this.effectiveAnimation(),
        });
        this.logger.log('info', 'temas', `Tema: ${theme.name}.`);
        this.markDirty();
        return;
      }
      case 'graphics/background': {
        // Seletor de fundos (antecipação das Fases 6 e 7, aprovada em 01/12). Escolher um fundo também liga o fundo animado.
        const id = typeof body.id === 'string' ? body.id : '';
        if (!this.backgrounds.some((b) => b.id === id)) throw new HttpError(400, 'Fundo desconhecido.');
        const def = this.applyBackground(id);
        // Com tema ativo, o fundo escolhido fica "por cima" do tema até trocar de tema.
        if (this.config.theme.id) this.config.theme.fundo = def.id;
        const graphics = this.config.display.graphics;
        const wasOff = !graphics.enabled;
        graphics.enabled = true;
        this.controller.updateConfig(this.controllerConfig());
        this.options.persist?.();
        this.broadcastGraphics();
        this.logger.log('info', 'projeção', `Fundo do telão: ${def.name}${wasOff ? ' (fundo animado ligado)' : ''}.`);
        this.markDirty();
        return;
      }
      case 'graphics/enabled': {
        // Botão do painel (controle da Fase 7 antecipado para testar a Fase 4; aprovado em 01/12).
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        const graphics = this.config.display.graphics;
        graphics.enabled = body.enabled;
        this.controller.updateConfig(this.controllerConfig());
        this.options.persist?.();
        this.broadcastGraphics();
        if (!body.enabled) this.graphicsReport = null;
        this.logger.log('info', 'projeção', `Fundo animado ${body.enabled ? 'ligado' : 'desligado'}.`);
        this.markDirty();
        return;
      }
      case 'bridge/enabled': {
        // Ponte automática do telão (antecipação da Fase 8, aprovada em 01/12).
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        this.config.holyrics.screenBridge.enabled = body.enabled;
        // Religar a ponte desfaz o "Voltar ao Holyrics".
        if (body.enabled) this.live.handedOver = false;
        this.options.persist?.();
        this.logger.log('info', 'telão', `Ponte automática ${body.enabled ? 'ligada' : 'desligada'}.`);
        this.evaluateBridge();
        this.syncOperation();
        this.markDirty();
        return;
      }
      case 'animation/control': {
        // Gerenciamento de animações (Fase 7, etapa D): ajustes parciais, por cima do tema.
        const keys = ['entry', 'speed', 'intensity', 'rotation', 'pool', 'animate', 'avoidHeavy'];
        if (!keys.some((k) => k in body)) throw new HttpError(400, 'Nada para ajustar.');
        if ('entry' in body && (typeof body.entry !== 'string' || (body.entry !== 'tema' && !isEntryPresetSetting(body.entry)))) {
          throw new HttpError(400, 'Animação desconhecida.');
        }
        const before = this.config.display.animationControl;
        const next = normalizeAnimationControl({ ...before, ...Object.fromEntries(keys.filter((k) => k in body).map((k) => [k, body[k]])) }, before);
        // Mudou a lista ou a rotação: a próxima música sorteia de novo.
        if (next.rotation !== before.rotation || next.pool.join() !== before.pool.join() || next.avoidHeavy !== before.avoidHeavy) this.songKey = null;
        this.config.display.animationControl = next;
        this.options.persist?.();
        this.logger.log('info', 'projeção', 'Animações ajustadas (valem a partir da próxima letra).');
        this.markDirty();
        return;
      }
      case 'animation/try': {
        // "▶" no painel: mostra uma animação só na prévia (o telão não muda).
        const preset = typeof body.preset === 'string' ? body.preset : '';
        if (!(ENTRY_PRESET_NAMES as readonly string[]).includes(preset)) throw new HttpError(400, 'Animação desconhecida.');
        const animation = { ...this.effectiveAnimation(), preset, enabled: true };
        for (const client of this.hub.clients) {
          if (client.role === 'renderer' && client.preview) this.hub.send(client, { type: 'reanimate', animation });
        }
        return;
      }
      case 'live/emergency':
      case 'live/pause':
      case 'live/hide':
      case 'live/black': {
        // Controles "Ao vivo" (Fase 7, etapa A).
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        const key = LIVE_KEYS[action]!;
        this.live[key] = body.enabled;
        this.logger.log(body.enabled ? 'warn' : 'info', 'projeção', `Ao vivo — ${LIVE_LABELS[key]}: ${body.enabled ? 'ligou' : 'desligou'}.`);
        this.syncOperation();
        this.markDirty();
        return;
      }
      case 'live/holyrics': {
        // "Voltar ao Holyrics" (projeção convencional): desliga a ponte (o Holyrics fica com o telão,
        // inclusive nas músicas) e o motor fica em espera, apagado por baixo.
        // O mesmo botão desfaz ("Voltar ao motor", enabled: false): religa a ponte (teste do operador, 01/12).
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        this.config.holyrics.screenBridge.enabled = !body.enabled;
        this.live.handedOver = body.enabled;
        this.options.persist?.();
        this.logger.log(
          body.enabled ? 'warn' : 'info',
          'telão',
          body.enabled
            ? 'Voltar ao Holyrics: ponte desligada, telão com o Holyrics (inclusive músicas), motor em espera.'
            : 'Voltar ao motor: ponte religada, a próxima música vai para o motor.',
        );
        this.evaluateBridge();
        this.syncOperation();
        this.markDirty();
        return;
      }
      case 'typography/emphasis': {
        // Botão do painel (controle da Fase 7 antecipado para testar a Fase 3; aprovado em 30/11).
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Informe "enabled": true ou false.');
        const typography = this.config.display.typography;
        typography.emphasis = body.enabled;
        this.controller.updateConfig(this.controllerConfig());
        this.options.persist?.();
        this.hub.broadcast('renderer', { type: 'reanimate', typography: { ...typography } });
        this.logger.log('info', 'projeção', `Destaque de palavras ${body.enabled ? 'ligado' : 'desligado'}.`);
        this.markDirty();
        return;
      }
      case 'motion/replay':
        this.hub.broadcast('renderer', { type: 'reanimate' });
        this.logger.log('info', 'projeção', 'Reanimar letra: entrada repetida na projeção.');
        return;
      case 'metrics/reset':
        this.metrics.reset();
        this.logger.log('info', 'métricas', 'Métricas zeradas.');
        this.markDirty();
        return;
      case 'sim/start':
        await this.startSimulation();
        return;
      case 'sim/stop':
        await this.stopSimulation();
        return;
      case 'sim/action': {
        if (!this.sim.running) throw new HttpError(409, 'Simulador não está ativo.');
        const result = this.sim.run(body as unknown as SimAction);
        this.logger.log('info', 'simulador', result);
        this.markDirty();
        return;
      }
      default:
        throw new HttpError(404, 'Ação desconhecida.');
    }
  }

  /**
   * Serve uma imagem de fundo de tinta (Fase 9) das pastas de imagens (fábrica e do operador).
   * Só o nome do arquivo (sem subpastas), para não sair das pastas permitidas.
   */
  private serveImage(name: string, res: ServerResponse): void {
    const safe = decodeURIComponent(name);
    if (!/^[A-Za-z0-9._-]+$/.test(safe) || safe.includes('..')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    const ext = extname(safe).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    for (const dir of this.options.imagensDirs ?? []) {
      const root = resolve(dir);
      const file = normalize(join(root, safe));
      if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) continue;
      res.writeHead(200, {
        'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }

  /** Serve uma fonte temática (Fase 9) das pastas de fontes (fábrica e do operador). Só o nome do
   *  arquivo (sem subpastas), para não sair das pastas permitidas. */
  private serveFont(name: string, res: ServerResponse): void {
    const safe = decodeURIComponent(name);
    if (!/^[A-Za-z0-9._-]+$/.test(safe) || safe.includes('..')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    const ext = extname(safe).toLowerCase();
    if (!['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    for (const dir of this.options.fontsDirs ?? []) {
      const root = resolve(dir);
      const file = normalize(join(root, safe));
      if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) continue;
      res.writeHead(200, {
        'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }

  private serveStatic(path: string, res: ServerResponse): void {
    const dist = this.options.distDir;
    if (!dist || !existsSync(dist)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Front-end não compilado. Rode "npm run build" ou use "npm run dev".');
      return;
    }
    let relative = decodeURIComponent(path);
    if (relative.endsWith('/')) relative += 'index.html';
    const root = resolve(dist);
    const file = normalize(join(root, relative));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    const ext = extname(file).toLowerCase();
    const headers: Record<string, string> = {
      'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    };
    if (ext === '.html') {
      headers['Content-Security-Policy'] = file === join(root, 'dashboard/index.html')
        ? CSP.replace("connect-src 'self'", "connect-src 'self' https://0.peerjs.com wss://0.peerjs.com")
        : CSP;
    }
    res.writeHead(200, headers);
    createReadStream(file).pipe(res);
  }
}

/** Valida o estado do fundo vindo da projeção (rede): só valores esperados, textos curtos. */
export function sanitizeGraphicsReport(r: unknown): GraphicsReport | null {
  if (typeof r !== 'object' || r === null) return null;
  const x = r as Record<string, unknown>;
  const renderer = x.renderer === 'webgl' || x.renderer === 'fallback' || x.renderer === 'off' ? x.renderer : null;
  const level = x.level === 'high' || x.level === 'medium' || x.level === 'low' ? x.level : null;
  if (!renderer || !level) return null;
  const fps = typeof x.fps === 'number' && Number.isFinite(x.fps) && x.fps >= 0 && x.fps <= 1000 ? Math.round(x.fps) : null;
  const error = typeof x.error === 'string' ? x.error.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : null;
  return { renderer, level, fps, error };
}

const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Valida o estado da captura vindo da projeção (texto curto, no máximo 32 dispositivos). */
/** Dispositivo de saída vindo da janela de projeção: só números plausíveis e booleanos. */
export function sanitizeOutputInfo(raw: unknown): OutputInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const px = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000 ? Math.round(v) : null);
  const width = px(r.width);
  const height = px(r.height);
  const screenWidth = px(r.screenWidth);
  const screenHeight = px(r.screenHeight);
  if (width === null || height === null || screenWidth === null || screenHeight === null) return null;
  const hz = typeof r.hz === 'number' && Number.isFinite(r.hz) && r.hz > 0 && r.hz <= 1000 ? Math.round(r.hz) : null;
  return { width, height, screenWidth, screenHeight, fullscreen: r.fullscreen === true, hz, visible: r.visible !== false };
}

export function sanitizeAudioReport(raw: unknown): AudioReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const devices = Array.isArray(r.devices)
    ? r.devices
        .slice(0, 32)
        .filter((d): d is { id: string; label: string } => !!d && typeof d === 'object' && typeof (d as { id?: unknown }).id === 'string')
        .map((d) => ({ id: d.id.slice(0, 200), label: typeof d.label === 'string' ? d.label.slice(0, 100) : 'Entrada de áudio' }))
    : [];
  return {
    supported: r.supported === true,
    running: r.running === true,
    needsClick: r.needsClick === true,
    error: typeof r.error === 'string' ? r.error.slice(0, 200) : null,
    devices,
    retrying: r.retrying === true,
    recovered: r.recovered === true,
    deviceId: typeof r.deviceId === 'string' && r.deviceId.length > 0 ? r.deviceId.slice(0, 200) : null,
    foundByName: r.foundByName === true,
  };
}

export function sanitizeAudioLevels(raw: unknown): AudioLevels | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const bpm = typeof r.bpm === 'number' && Number.isFinite(r.bpm) && r.bpm > 0 && r.bpm < 400 ? Math.round(r.bpm) : null;
  return {
    active: r.active === true,
    bass: unit(r.bass),
    mid: unit(r.mid),
    treble: unit(r.treble),
    level: unit(r.level),
    drive: unit(r.drive),
    beat: r.beat === true,
    bpm,
    dynamics: r.dynamics === 'crescendo' || r.dynamics === 'caindo' ? r.dynamics : 'estavel',
    highEnergy: r.highEnergy === true,
  };
}
