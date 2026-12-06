/**
 * Janela de projeção.
 * Parâmetros de URL: ?preview=1 (pré-visualização no painel, sem métricas), ?debug=1 (indicadores técnicos).
 */
import './style.css';
import '../shared/desktop-api.ts';
import { nowMs } from '../shared/clock.ts';
import type { AnimationSettings, DisplayCommand, DisplayMode, FrameReport, GraphicsSettings, OperationState, OutputInfo, ServerMessage, TypographySettings } from '../shared/protocol.ts';
import { FONT_STACKS, type FontKey } from '../engines/themes/fonts.ts';
import { ReconnectingSocket, socketUrl } from '../shared/ws-client.ts';
import { LyricStage, type ShowOptions } from './lyric-stage.ts';
import { ClockSync } from '../shared/clock-sync.ts';
import { composeLyric, DEFAULT_TYPOGRAPHY } from '../engines/typography/compose.ts';
import { applyTextTexture } from '../engines/typography/text-texture.ts';
import { BackgroundEngine, type BackgroundStatus } from '../engines/graphics/background-engine.ts';
import { backgroundVisible } from '../engines/graphics/visibility.ts';
import { hexToRgb, rgbToHex, safePalette } from '../engines/graphics/palette.ts';
import { lookOf } from '../engines/graphics/backgrounds.ts';
import { AudioReactor } from './audio-reactor.ts';
import { NO_MODULATION, type AudioModulation } from '../engines/audio/reactions.ts';
import { FOCUS_BANDS, TEXT_PULSE_MAX } from '../engines/audio/settings.ts';

const params = new URLSearchParams(location.search);
const web = import.meta.env.MODE === 'web';
const preview = params.get('preview') === '1';
let debug = params.get('debug') === '1';

const stageEl = document.getElementById('stage') as HTMLElement;
const hudEl = document.getElementById('hud') as HTMLElement;
const controlsEl = document.getElementById('controls') as HTMLElement;
const fullscreenBtn = document.getElementById('fullscreen') as HTMLButtonElement;
const connEl = document.getElementById('conn') as HTMLElement;

document.documentElement.classList.toggle('is-preview', preview);
hudEl.hidden = !debug;

const stage = new LyricStage(stageEl);

let bootId: string | null = null;
let lastSeq = 0;
let lastMessageAt = nowMs();
let staleClearMs = 6000;
let staleCleared = false;
let lastCommand: DisplayCommand | null = null;
/** Opções da última letra exibida, usadas para "Reanimar letra". */
let lastShowOptions: ShowOptions | null = null;
let lastTypography: TypographySettings = DEFAULT_TYPOGRAPHY;
/** Controles "Ao vivo" (Fase 7, etapa A), vindos do servidor. */
let live: OperationState = { emergency: false, paused: false, hidden: false, black: false, standby: false, handedOver: false };
/** Modo do último comando (letra, F8/F9, F10…). */
let lastMode: DisplayMode = 'clear';
/** Diferença entre o relógio deste aparelho e o do servidor (projeção no celular). */
const clock = new ClockSync();
let clockTimer: ReturnType<typeof setInterval> | null = null;

function syncClock(): void {
  socket.send({ type: 'clock', t0: nowMs() });
}

/** Ao conectar: 5 medições rápidas; depois, uma a cada 30 s (o relógio do aparelho pode derivar). */
function startClockSync(): void {
  clock.reset();
  if (clockTimer) clearInterval(clockTimer);
  for (let i = 0; i < 5; i++) setTimeout(syncClock, i * 150);
  clockTimer = setInterval(syncClock, 30_000);
}

// ---------- estatística de quadros durante a animação de entrada ----------
let frameProbe: { seq: number; last: number; deltas: number[]; raf: number } | null = null;

function stopFrameProbe(send: boolean): void {
  if (!frameProbe) return;
  cancelAnimationFrame(frameProbe.raf);
  const { seq, deltas } = frameProbe;
  frameProbe = null;
  if (!send || deltas.length < 2 || preview) return;
  const total = deltas.reduce((a, b) => a + b, 0);
  const report: FrameReport = {
    seq,
    frames: deltas.length,
    avgFps: (deltas.length / total) * 1000,
    worstFrameMs: Math.max(...deltas),
    longFrames: deltas.filter((d) => d > 25).length,
  };
  socket.send({ type: 'frames', report });
}

function startFrameProbe(seq: number): void {
  stopFrameProbe(false);
  const probe = { seq, last: performance.now(), deltas: [] as number[], raf: 0 };
  const loop = (t: number) => {
    probe.deltas.push(t - probe.last);
    probe.last = t;
    if (probe.deltas.length < 600) probe.raf = requestAnimationFrame(loop);
  };
  probe.raf = requestAnimationFrame(loop);
  frameProbe = probe;
}

stage.onEnterComplete = () => {
  stopFrameProbe(true);
  entering = false;
};

// ---------- aplicação dos comandos ----------

// ---------- fundo animado (Fase 4) ----------

const bgCanvas = document.getElementById('bg') as HTMLCanvasElement;
/**
 * Prévia do painel (Fase 7, etapa B — 10.4: o mesmo motor do telão): WebGL em qualidade baixa e no
 * máximo 30 quadros por segundo, para não pesar no PC do telão. Com ?lite=1 ("Prévia leve"), só o
 * gradiente de reserva, como antes.
 */
const lite = preview && params.get('lite') === '1';
const background = lite ? null : new BackgroundEngine({ quality: preview ? 'low' : 'auto', speed: 1, scrim: 0.5, ...(preview ? { maxFps: 30 } : {}) });
let graphicsSettings: GraphicsSettings | null = null;
let backgroundShown = true;
let lastGraphicsReportAt = 0;
let pendingGraphicsReport: ReturnType<typeof setTimeout> | null = null;

function reportGraphics(status: BackgroundStatus): void {
  // No máximo um relatório a cada 2 s (o FPS muda a cada segundo).
  const send = () => {
    pendingGraphicsReport = null;
    lastGraphicsReportAt = performance.now();
    socket.send({ type: 'graphics', report: status });
  };
  if (pendingGraphicsReport) clearTimeout(pendingGraphicsReport);
  const wait = Math.max(0, 2000 - (performance.now() - lastGraphicsReportAt));
  pendingGraphicsReport = setTimeout(send, status.error ? 0 : wait);
}

if (background) {
  background.mount(bgCanvas, stageEl);
  background.onStatus = reportGraphics;
}

function applyGraphics(settings: GraphicsSettings): void {
  graphicsSettings = settings;
  if (background) {
    background.configure({
      quality: preview ? 'low' : settings.quality,
      ...(preview ? { maxFps: 30 } : {}),
      speed: settings.speed,
      scrim: settings.scrim,
      look: lookOf(settings),
      backgroundId: settings.background,
    });
    background.setEnabled(settings.enabled);
  } else {
    const p = safePalette(settings.palette);
    stageEl.style.setProperty('--bg-base', rgbToHex(p.background));
    stageEl.style.setProperty('--bg-c1', rgbToHex(p.primary));
    stageEl.style.setProperty('--bg-c2', rgbToHex(p.secondary));
  }
  applyHighlight(settings);
  setBackgroundVisible(backgroundShown);
}

/** Camada 6 (efeitos de destaque): brilho nas palavras de destaque, na cor do fundo escolhido. */
function applyHighlight(settings: GraphicsSettings): void {
  const h = settings.highlight;
  const on = settings.enabled && settings.layers.destaque && h.glow > 0.001;
  stageEl.classList.toggle('fx-destaque', on);
  if (!on) return;
  const [r, g, b] = hexToRgb(h.color).map((c) => Math.round(c * 255));
  stageEl.style.setProperty('--destaque-rgb', `${r} ${g} ${b}`);
  stageEl.style.setProperty('--destaque', String(h.glow));
}

// ---------- áudio reativo (Fase 5) ----------

const audioBtn = document.getElementById('audio-btn') as HTMLButtonElement;
let lastAudioGestureAt = -1e9;
let audioMod: AudioModulation = NO_MODULATION;
let lastHighlightBoost = 1;
let lastHighlightAt = 0;
/** Pulso da letra (ideia do operador, 01/12): nunca durante a entrada da letra. */
let entering = false;
let lastTextPulse = 1;
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Escala da estrofe na batida: transform (não mexe no texto nem nas quebras de linha). */
function applyTextPulse(amount: number): void {
  const off = entering || live.emergency || live.paused || reducedMotionQuery.matches;
  const scale = off ? 1 : 1 + TEXT_PULSE_MAX * Math.min(1, Math.max(0, amount));
  if (Math.abs(scale - lastTextPulse) < 0.0005) return;
  lastTextPulse = scale;
  stageEl.style.setProperty('--text-pulse', scale.toFixed(4));
}
/** A pré-visualização do painel nunca captura áudio. */
const audioReactor = preview || web
  ? null
  : new AudioReactor({
      onModulation: (mod, settings, bands) => {
        audioMod = mod;
        background?.setAudio(mod, settings.enabled && settings.bassLine.enabled ? settings.bassLine : null, bands, FOCUS_BANDS[settings.focus]);
        applyTextPulse(mod.text);
        // Efeitos de destaque (8.4): brilho das palavras de destaque com a batida (no máximo 20×/s).
        const boost = 1 + 1.2 * mod.highlight;
        const now = performance.now();
        if (Math.abs(boost - lastHighlightBoost) > 0.03 && now - lastHighlightAt > 50) {
          lastHighlightBoost = boost;
          lastHighlightAt = now;
          stageEl.style.setProperty('--destaque-boost', boost.toFixed(2));
        }
      },
      sendReport: (report) => socket.send({ type: 'audio-report', report }),
      sendLevels: (levels) => socket.send({ type: 'audio-levels', levels }),
      showClickButton: (label) => {
        audioBtn.hidden = !label;
        if (label) audioBtn.textContent = label;
        // Lumina Lyrics (Fase 8): o app faz o clique pelo operador (som do PC sem a janela de escolher tela).
        // No máximo um pedido a cada 5 s: se a captura falhar, não fica tentando sem parar.
        if (label && window.luminaApp && performance.now() - lastAudioGestureAt > 5000) {
          lastAudioGestureAt = performance.now();
          window.luminaApp.requestAudioGesture();
        }
      },
    });
audioBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  void audioReactor?.userClick();
});

/** O fundo aparece? Depende do modo (F10 apaga) e dos controles "Ao vivo". */
function wantBackground(): boolean {
  return backgroundVisible(lastMode) && !live.emergency && !live.black && !live.standby;
}

/** Sem animação de letra: emergência (10.6) e efeitos pausados. */
function quiet(): boolean {
  return live.emergency || live.paused;
}

/**
 * Aplica os controles "Ao vivo". A emergência, a tela preta e a espera não dependem do motor
 * gráfico: são classes CSS no palco (preto por cima, letra branca simples). O motor é só parado,
 * e uma falha nele não impede o resto.
 */
function applyLive(op: OperationState): void {
  const emergencyChanged = op.emergency !== live.emergency;
  live = op;
  stageEl.classList.toggle('stage--emergency', op.emergency);
  stageEl.classList.toggle('stage--text-hidden', op.hidden);
  stageEl.classList.toggle('stage--blackout', op.black || op.standby);
  try {
    background?.setPaused(op.paused);
    setBackgroundVisible(wantBackground());
  } catch (error) {
    console.error('fundo animado:', error);
  }
  // Entrar ou sair da emergência troca a letra atual na hora (sem animação).
  const lines = stage.currentLines;
  if (emergencyChanged && lines && lastShowOptions) {
    stage.show(lines, { ...lastShowOptions, animate: false }, op.emergency ? null : composeLyric(lines, lastTypography));
  }
}

function setBackgroundVisible(visible: boolean): void {
  backgroundShown = visible;
  if (background) {
    background.setVisible(visible);
    return;
  }
  const on = Boolean(graphicsSettings?.enabled) && visible;
  stageEl.classList.toggle('stage--fallback-bg', on);
  stageEl.classList.toggle('stage--graphics', on);
}

/** Opções de entrada da letra a partir da configuração de animação (comando ou troca de tema). */
function buildShowOptions(animation: AnimationSettings): ShowOptions {
  // Velocidade das animações (8.4): com a música mais intensa, a letra entra um pouco mais rápido (até ~20%).
  const tempo = 1 / (1 + 0.35 * audioMod.animation);
  return {
    // "Letra animada" desligada no painel (Fase 7, etapa D): só aparece e some.
    animate: animation.enabled !== false,
    ...(animation.autoPool ? { autoPool: animation.autoPool } : {}),
    durationMs: animation.durationMs * tempo,
    staggerMs: animation.staggerMs * tempo,
    exitMs: animation.enabled === false ? 0 : animation.exitMs,
    preset: animation.preset ?? 'slide-up',
    granularity: animation.granularity === 'char' || animation.granularity === 'line' ? animation.granularity : 'word',
    wordStaggerMs: animation.wordStaggerMs ?? 35,
    charStaggerMs: animation.charStaggerMs ?? 18,
    maxSpreadMs: animation.maxSpreadMs ?? 900,
    exitPreset: animation.exitPreset ?? 'match',
    transition: animation.transition === 'sequential' ? 'sequential' : 'overlap',
    overlap: animation.overlap ?? 1,
    intensity: animation.intensity ?? 1,
    varyByLength: animation.varyByLength ?? true,
  };
}

/** Aparência da letra (tema — Fase 6): fonte, peso, cor, espaçamento e escala. */
function applyTextAppearance(t: TypographySettings): void {
  const stack = FONT_STACKS[t.fontFamily as FontKey] ?? FONT_STACKS.sistema;
  stageEl.style.setProperty('--lyric-font', stack);
  stageEl.style.setProperty('--lyric-weight', String(t.fontWeight ?? 600));
  stageEl.style.setProperty('--lyric-color', t.textColor ?? '#ffffff');
  stageEl.style.setProperty('--lyric-spacing', `${t.letterSpacing ?? 0}em`);
  stage.fontScale = t.fontScale ?? 1;
  applyTextTexture(stageEl, t.texture);
}

function applyCommand(command: DisplayCommand, replay: boolean): void {
  const receivedAt = nowMs();
  if (command.graphics) applyGraphics(command.graphics);
  lastMode = command.decision.mode;
  setBackgroundVisible(wantBackground());
  // Gradientes reativos (7.3): verso novo acende de leve; letra saindo, F8 ou F9 acalma.
  if (!replay && background) {
    if (command.decision.mode === 'text' && stage.currentText !== command.decision.lines.join('\n')) background.react('text');
    else if (command.decision.mode !== 'text') background.react('calm');
  }
  lastCommand = command;
  staleCleared = false;
  const { decision, animation } = command;
  stageEl.dataset.mode = decision.mode;

  let layoutMs = 0;
  let fontSizePx: number | null = null;
  let wrapped = false;

  if (decision.mode === 'text') {
    const text = decision.lines.join('\n');
    const identical = stage.currentText === text;
    if (identical && !command.animate) {
      // Mesmo texto já visível e configuração pede para não reanimar: nada a fazer.
    } else {
      startFrameProbe(command.seq);
      const showOptions = buildShowOptions(animation);
      lastShowOptions = showOptions;
      lastTypography = command.typography ?? DEFAULT_TYPOGRAPHY;
      applyTextAppearance(lastTypography);
      entering = !quiet();
      applyTextPulse(0);
      const result = stage.show(
        decision.lines,
        quiet() ? { ...showOptions, animate: false } : showOptions,
        live.emergency ? null : composeLyric(decision.lines, lastTypography),
      );
      layoutMs = result.layoutMs;
      fontSizePx = result.fontSizePx;
      wrapped = result.wrapped;
    }
  } else {
    stopFrameProbe(false);
    stage.clear(quiet() || animation.enabled === false ? 0 : animation.exitMs, animation.exitPreset ?? 'match', animation.intensity ?? 1);
  }

  const renderStartAt = nowMs();
  updateHud();
  if (replay || preview) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      socket.send({
        type: 'ack',
        ack: {
          seq: command.seq,
          // Convertidos para o relógio do servidor (diferença ≈ 0 no mesmo computador).
          receivedAt: clock.toServer(receivedAt),
          renderStartAt: clock.toServer(renderStartAt),
          firstFrameAt: clock.toServer(nowMs()),
          clockSynced: clock.synced,
          clockOffsetMs: Math.round(clock.offsetMs * 10) / 10,
          layoutMs,
          fontSizePx,
          wrapped,
          layersInDom: stage.layerCount,
        },
      });
    }),
  );
}

function handleMessage(message: ServerMessage): void {
  lastMessageAt = nowMs();
  switch (message.type) {
    case 'hello':
      if (message.bootId !== bootId) {
        // Servidor reiniciado: a numeração recomeça.
        bootId = message.bootId;
        lastSeq = 0;
      }
      staleClearMs = message.staleClearMs;
      break;
    case 'display': {
      const { command } = message;
      if (command.bootId !== bootId) return;
      if (command.seq <= lastSeq) return; // comando atrasado ou duplicado
      lastSeq = command.seq;
      applyCommand(command, message.replay);
      break;
    }
    case 'clock':
      clock.add(message.t0, message.t1, nowMs());
      break;
    case 'graphics':
      applyGraphics(message.graphics);
      break;
    case 'audio':
      audioReactor?.apply(message.audio);
      break;
    case 'reanimate': {
      // Botão de destaque: a nova tipografia vale para esta e as próximas letras.
      if (message.typography) {
        lastTypography = message.typography;
        applyTextAppearance(lastTypography);
      }
      if (message.animation) lastShowOptions = buildShowOptions(message.animation);
      // Repete a entrada da letra atual (painel → "Reanimar letra"). Não gera confirmação nem métrica.
      const lines = stage.currentLines;
      if (lines && lastShowOptions && !quiet()) stage.show(lines, lastShowOptions, composeLyric(lines, lastTypography));
      break;
    }
    case 'operation':
      applyLive(message.operation);
      break;
    case 'heartbeat':
      if (debug) hudEl.dataset.state = message.state;
      break;
    default:
      break;
  }
}

const projectionKey = params.get('key') ?? '';
const keyQuery = projectionKey ? `&key=${encodeURIComponent(projectionKey)}` : '';
const socket = new ReconnectingSocket(socketUrl(`role=renderer${preview ? '&preview=1' : ''}${keyQuery}`), {
  onMessage: handleMessage,
  onOpen: () => {
    if (!preview) startClockSync();
    lastOutputJson = '';
    setTimeout(reportOutput, 0);
    connEl.dataset.state = 'ok';
    updateHud();
  },
  onClose: () => {
    connEl.dataset.state = 'down';
    updateHud();
  },
});
if (web) {
  const id = params.get('session');
  connEl.title = 'Conexão com o painel web';
  if (params.has('ponte')) {
    void import('../shared/projection-link.ts').then(async ({ pairingCodePattern, watchProjection }) => {
      const notice = document.createElement('p');
      notice.className = 'projection-link-status';
      notice.setAttribute('role', 'status');
      document.body.append(notice);
      const code = new URLSearchParams(location.hash.slice(1)).get('codigo') ?? '';
      if (!pairingCodePattern.test(code)) {
        notice.textContent = 'Abra o link com um código válido, gerado no painel local.';
        return;
      }
      const stop = await watchProjection(code, handleMessage, value => {
        connEl.dataset.state = value === 'connected' ? 'ok' : 'down';
        notice.hidden = value === 'connected';
        notice.textContent = value === 'connecting' ? 'Pareando com o Lumina local…' : 'Sinal interrompido. Reconectando…';
        if (value !== 'connected') {
          lastSeq = 0;
          stage.clear(0);
          stageEl.dataset.mode = 'clear';
          setBackgroundVisible(false);
        }
      });
      window.addEventListener('pagehide', stop, { once: true });
    });
  } else if (id) {
    const channel = new BroadcastChannel('lumina-projection-' + id);
    channel.onmessage = ({ data }: MessageEvent<ServerMessage | { type: 'spectrum'; bands: Float32Array | null }>) => {
      if (data.type === 'spectrum') {
        const bands = data.bands;
        const energy = bands ? Math.max(...bands.subarray(0, 36)) : 0;
        background?.setAudio(
          { ...NO_MODULATION, bassLine: energy, focusDrive: energy, gradient: energy, light: energy },
          bands ? { enabled: true, style: 'equalizador', color: '#c5adff', y: .2, width: .8, thickness: 2 } : null,
          bands ?? undefined,
          FOCUS_BANDS.baixo,
        );
      } else {
        connEl.dataset.state = 'ok';
        handleMessage(data);
      }
    };
    channel.postMessage('ready');
    window.addEventListener('pagehide', () => channel.close(), { once: true });
  }
} else {
  socket.start();
}

// Vigia: sem notícias do servidor por tempo demais, a letra sai da tela (nunca fica "congelada").
setInterval(() => {
  if (debug) updateHud();
  if (staleCleared || stage.currentText === null) return;
  if (nowMs() - lastMessageAt > staleClearMs) {
    staleCleared = true;
    stage.clear(0);
    stageEl.dataset.mode = 'clear';
    updateHud();
  }
}, 250);

// Reajuste ao redimensionar (ex.: ao entrar em tela cheia).
new ResizeObserver(() => stage.refit()).observe(stageEl);

// ---------- tela cheia e controles ----------

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

fullscreenBtn.addEventListener('click', toggleFullscreen);
document.addEventListener('dblclick', toggleFullscreen);
// No celular não há tecla F: um toque na tela entra em tela cheia.
document.addEventListener('click', (event) => {
  if (navigator.maxTouchPoints > 0 && !document.fullscreenElement && event.target !== fullscreenBtn) toggleFullscreen();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'f' || event.key === 'F') toggleFullscreen();
  else if (event.key === 'd' || event.key === 'D') toggleDebug();
});

// Tecla D: liga/desliga o diagnóstico técnico sobre o telão (estado da tinta, FPS, canvas), para
// o operador tirar um print quando algo renderiza errado. Fica escondido por padrão.
function toggleDebug(): void {
  debug = !debug;
  hudEl.hidden = !debug;
  updateHud();
}
document.addEventListener('fullscreenchange', () => {
  fullscreenBtn.textContent = document.fullscreenElement ? 'Sair da tela cheia (F)' : 'Tela cheia (F)';
});

let idleTimer: ReturnType<typeof setTimeout> | null = null;
function wake(): void {
  document.body.classList.remove('is-idle');
  controlsEl.classList.add('is-visible');
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    document.body.classList.add('is-idle');
    controlsEl.classList.remove('is-visible');
  }, 2000);
}
if (!preview) {
  document.addEventListener('pointermove', wake);
  wake();
}

// ---------- dispositivo de saída (Fase 7, etapa B) ----------

let measuredHz: number | null = null;

/**
 * Mede a taxa de atualização da tela pela mediana do intervalo entre ~60 quadros.
 * Com o motor pesado, o navegador entrega menos quadros que a tela suporta: por isso fica o MAIOR
 * valor medido (a tela nunca entrega mais do que suporta), arredondado para as taxas comuns.
 * Trocar de tela (resize/tela cheia) zera.
 */
function measureHz(reset = false): void {
  if (reset) measuredHz = null;
  if (document.hidden) return;
  const deltas: number[] = [];
  let last = 0;
  const step = (t: number) => {
    if (last) deltas.push(t - last);
    last = t;
    if (deltas.length < 60 && !document.hidden) requestAnimationFrame(step);
    else if (deltas.length >= 20) {
      deltas.sort((x, y) => x - y);
      const hz = snapHz(1000 / deltas[Math.floor(deltas.length / 2)]!);
      if (measuredHz === null || hz > measuredHz) measuredHz = hz;
      reportOutput();
    }
  };
  requestAnimationFrame(step);
}

const COMMON_HZ = [30, 50, 60, 75, 90, 100, 120, 144, 165, 240];
function snapHz(hz: number): number {
  const near = COMMON_HZ.find((c) => Math.abs(hz - c) / c < 0.04);
  return near ?? Math.round(hz);
}

let lastOutputJson = '';
function reportOutput(): void {
  if (preview || !socket.connected) return;
  const dpr = window.devicePixelRatio || 1;
  const info: OutputInfo = {
    width: Math.round(window.innerWidth * dpr),
    height: Math.round(window.innerHeight * dpr),
    screenWidth: Math.round(screen.width * dpr),
    screenHeight: Math.round(screen.height * dpr),
    // F11 do navegador não aparece em fullscreenElement: compara a janela com a tela.
    fullscreen: Boolean(document.fullscreenElement) || (window.innerWidth >= screen.width - 1 && window.innerHeight >= screen.height - 1),
    hz: document.hidden ? null : measuredHz,
    visible: !document.hidden,
  };
  const json = JSON.stringify(info);
  if (json === lastOutputJson) return;
  lastOutputJson = json;
  socket.send({ type: 'output', info });
}

if (!preview) {
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const later = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      reportOutput();
      measureHz(true); // trocar de monitor pode mudar a taxa
    }, 400);
  };
  window.addEventListener('resize', later);
  document.addEventListener('fullscreenchange', later);
  document.addEventListener('visibilitychange', () => {
    reportOutput();
    if (!document.hidden) measureHz();
  });
  measureHz();
  // Remede de tempos em tempos (fica o maior): pega a taxa real mesmo se o começo foi pesado.
  setInterval(() => measureHz(), 20_000);
}

function updateHud(): void {
  if (!debug) return;
  const d = background?.debugInfo();
  const gfx = d ? `${d.renderer} ${d.level} · ${d.fps ?? '-'}fps · canvas ${d.canvasW}x${d.canvasH}` : '';
  const paint =
    d && d.image
      ? `tinta ${d.paintReady ? 'ok' : d.paintFailed ? 'FALHOU' : 'carregando'} · tex ${d.texW}x${d.texH} · drive ${d.drive} · beat ${d.beat ? '●' : '·'} · relógio ${d.clock} · nível ${d.level2}`
      : '';
  hudEl.textContent = [
    `seq ${lastSeq}`,
    `modo ${stageEl.dataset.mode ?? '-'}`,
    `camadas ${stage.layerCount}`,
    `ws ${socket.connected ? 'ok' : 'caído'}`,
    gfx,
    paint,
    staleCleared ? 'LIMPO POR SEGURANÇA' : '',
    lastCommand ? lastCommand.decision.reason : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// Exposto para testes automatizados no navegador (somente leitura).
Object.defineProperty(window, '__projection', {
  value: Object.freeze({
    layerCount: () => stage.layerCount,
    currentText: () => stage.currentText,
    lastSeq: () => lastSeq,
  }),
});
