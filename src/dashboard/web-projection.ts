import { setSum } from './system-status.ts';
import { BUILTIN_BACKGROUNDS, findBackground, lookOf } from '../engines/graphics/backgrounds.ts';
import { resolveTheme } from '../engines/themes/apply.ts';
import { validateTheme } from '../engines/themes/schema.ts';
import { DEFAULT_TYPOGRAPHY } from '../engines/typography/compose.ts';
import { SAMPLE_SONGS } from '../integrations/simulator/sample-songs.ts';
import type { AnimationSettings, DisplayCommand, GraphicsSettings, OperationState, ServerMessage } from '../shared/protocol.ts';

const id = crypto.randomUUID();
const channel = new BroadcastChannel('lumina-projection-' + id);
const select = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const preview = select<HTMLIFrameElement>('preview');
const boot = () => '/renderer/?session=' + encodeURIComponent(id);
const emptyOperation: OperationState = { emergency: false, paused: false, hidden: false, black: false, standby: false, handedOver: false };
const operation = { ...emptyOperation };
let graphics: GraphicsSettings = { ...lookOf(findBackground(BUILTIN_BACKGROUNDS, 'violeta')), enabled: true, background: 'violeta', quality: 'auto', speed: 1, scrim: .5 };
let typography = { ...DEFAULT_TYPOGRAPHY };
const baseAnimation: AnimationSettings = {
  preset: 'slide-up', durationMs: 500, staggerMs: 60, exitMs: 180, granularity: 'word',
  wordStaggerMs: 35, charStaggerMs: 18, maxSpreadMs: 900, exitPreset: 'match',
  transition: 'overlap', overlap: .8, intensity: 1, varyByLength: true,
};
let animation = { ...baseAnimation };
const themes = Object.values(import.meta.glob('../../../themes/temas/*.json', { eager: true, import: 'default' }))
  .flatMap(raw => { const result = validateTheme(raw); return result.theme ? [result.theme] : []; });
let sequence = 0;
let songIndex = 0;
let slideIndex = 0;
let running = false;
let presenting = false;
let reactive = false;
let autoplay: ReturnType<typeof setInterval> | undefined;
let burst: ReturnType<typeof setInterval> | undefined;
let command: DisplayCommand | undefined;
let bands: Float32Array | null = null;
let projectionWindow: Window | null = null;

function renderOutputStatus() {
  if (operation.black) setSum('sum-telao', 'warn', 'Telão: tela preta');
  else if (projectionWindow && !projectionWindow.closed) setSum('sum-telao', 'ok', 'Telão: janela aberta');
  else setSum('sum-telao', 'info', 'Telão: prévia no painel');
}

function send(message: ServerMessage) { channel.postMessage(message); }
function press(button: string, active: boolean) { select(button).setAttribute('aria-pressed', String(active)); }

export function sendProjectionAudio(next: Float32Array | null) {
  const sourceChanged = Boolean(bands) !== Boolean(next);
  bands = next;
  if (sourceChanged) renderAudioStatus();
  if (reactive) channel.postMessage({ type: 'spectrum', bands });
}

function renderAudioStatus() {
  if (!reactive) setSum('sum-audio', 'off', 'Áudio: desligado');
  else if (!bands) setSum('sum-audio', 'warn', 'Áudio: escolha uma fonte');
  else setSum('sum-audio', 'ok', 'Áudio: capturando');
}

function publish() {
  const song = SAMPLE_SONGS[songIndex]!;
  const slide = song.slides[slideIndex]!;
  const active = running && presenting;
  const now = Date.now();
  command = {
    bootId: id, seq: ++sequence, animate: true, animation, typography,
    decision: { mode: active ? 'text' : 'clear', lines: active ? slide.text.split('\n') : [], slideKey: active ? song.id + ':' + slideIndex : null, reason: 'Simulação web' },
    timing: { detectedAt: now, processedAt: now, sentAt: now, pollSentAt: null, fullFetchMs: null },
  };
  send({ type: 'display', command, replay: false });
  select('mode-badge').hidden = !running;
  select('state-badge').dataset.state = active ? 'PRESENTING' : 'DISCONNECTED';
  select('state-badge').textContent = active ? 'Apresentando' : 'Modo web';
  select('ws-indicator').dataset.state = running ? 'ok' : 'down';
  select('ws-indicator').title = 'Estado do simulador web';
  setSum('sum-holyrics', running ? 'ok' : 'off', running ? 'Simulador: ativo no navegador' : 'Simulador: parado');
  select('transport').hidden = !active;
  select<HTMLFieldSetElement>('sim-controls').disabled = !running;
  select('now-song').textContent = active ? song.name : 'Aguardando apresentação';
  select('now-slide').textContent = active ? `Slide ${slideIndex + 1} de ${song.slides.length}` : '';
  select('pres-name').textContent = active ? song.name : '—';
  select('pres-slide').textContent = active ? String(slideIndex + 1) : '—';
  select('shown-text').textContent = active && !operation.black && !operation.hidden ? slide.text : '—';
}

function advance(delta: number) {
  const slides = SAMPLE_SONGS[songIndex]!.slides;
  slideIndex = (slideIndex + delta + slides.length) % slides.length;
  presenting = true;
  publish();
}

function stopTimers() {
  clearInterval(autoplay);
  clearInterval(burst);
}

function chooseSong(index: number) {
  songIndex = index;
  slideIndex = 0;
  presenting = true;
  publish();
}

function simulate(body: Record<string, unknown>): boolean {
  if (!running) return false;
  switch (body.action) {
    case 'previous': advance(-1); return true;
    case 'next': advance(1); return true;
    case 'nextSong': chooseSong((songIndex + 1) % SAMPLE_SONGS.length); return true;
    case 'close': presenting = false; stopTimers(); publish(); return true;
    case 'toggle':
      if (body.key === 'f10') return controlProjection('live/black', { enabled: !operation.black });
      if (body.key === 'f8' || body.key === 'f9') {
        presenting = !presenting;
        publish();
        return true;
      }
      return false;
    case 'autoplay':
      stopTimers();
      if (body.intervalMs === 3000) autoplay = setInterval(() => advance(1), 3000);
      return true;
    case 'burst': {
      stopTimers();
      let remaining = 20;
      burst = setInterval(() => { advance(1); if (--remaining === 0) clearInterval(burst); }, 40);
      return true;
    }
    default: return false;
  }
}

const liveControls = {
  'live/emergency': ['emergency', 'live-emergency'],
  'live/pause': ['paused', 'live-pause'],
  'live/hide': ['hidden', 'live-hide'],
  'live/black': ['black', 'live-black'],
} as const;

export function controlProjection(action: string, body: Record<string, unknown>): boolean {
  const live = liveControls[action as keyof typeof liveControls];
  if (live) {
    operation[live[0]] = body.enabled === true;
    press(live[1], operation[live[0]]);
    send({ type: 'operation', operation });
    select('live-status').textContent = 'Comando enviado ao telão web.';
    renderOutputStatus();
    return true;
  }
  switch (action) {
    case 'sim/start':
      if (!running) { running = true; chooseSong(0); }
      return true;
    case 'sim/stop':
      running = presenting = false;
      stopTimers();
      publish();
      return true;
    case 'sim/action': return simulate(body);
    case 'theme/apply': {
      const theme = themes.find(theme => theme.id === body.id);
      if (!theme) return false;
      const resolved = resolveTheme(theme, baseAnimation, BUILTIN_BACKGROUNDS);
      typography = { ...typography, ...resolved.typography };
      animation = { ...baseAnimation, ...resolved.animation };
      graphics = { ...graphics, ...resolved.look, background: resolved.background, enabled: true };
      select('theme-current').textContent = theme.name;
      setSum('sum-tema', 'ok', 'Tema: ' + theme.name);
      select('bg-current').textContent = findBackground(BUILTIN_BACKGROUNDS, resolved.background).name;
      press('toggle-graphics', true);
      select('toggle-graphics').textContent = 'Fundo animado: ligado';
      send({ type: 'graphics', graphics });
      publish();
      return true;
    }
    case 'motion/replay':
      send({ type: 'reanimate', animation, typography });
      return true;
    case 'graphics/background': {
      if (typeof body.id !== 'string') return false;
      const background = findBackground(BUILTIN_BACKGROUNDS, body.id);
      graphics = { ...graphics, ...lookOf(background), background: background.id, enabled: true };
      select('bg-current').textContent = background.name;
      press('toggle-graphics', true);
      select('toggle-graphics').textContent = 'Fundo animado: ligado';
      send({ type: 'graphics', graphics });
      return true;
    }
    case 'graphics/enabled':
      graphics.enabled = !graphics.enabled;
      press('toggle-graphics', graphics.enabled);
      select('toggle-graphics').textContent = graphics.enabled ? 'Fundo animado: ligado' : 'Fundo animado: desligado';
      send({ type: 'graphics', graphics });
      return true;
    case 'typography/emphasis':
      typography = { ...typography, emphasis: body.enabled === true };
      press('toggle-emphasis', typography.emphasis);
      select('toggle-emphasis').textContent = typography.emphasis ? 'Destaque: ligado' : 'Destaque: desligado';
      send({ type: 'reanimate', typography });
      return true;
    case 'audio/enabled':
      reactive = body.enabled === true;
      renderAudioStatus();
      press('live-audio', reactive);
      press('toggle-audio', reactive);
      select('toggle-audio').textContent = reactive ? 'Áudio reativo: ligado' : 'Áudio reativo: desligado';
      channel.postMessage({ type: 'spectrum', bands: reactive ? bands : null });
      if (!bands && reactive) location.hash = 'audio';
      return true;
    default: return false;
  }
}

channel.onmessage = ({ data }) => {
  if (data !== 'ready') return;
  send({ type: 'hello', bootId: id, role: 'renderer', staleClearMs: 6000, heartbeatMs: 1000, now: Date.now() });
  send({ type: 'graphics', graphics });
  send({ type: 'operation', operation });
  if (command) send({ type: 'display', command, replay: true });
  if (reactive) channel.postMessage({ type: 'spectrum', bands });
};
setInterval(() => {
  renderOutputStatus();
  send({ type: 'heartbeat', now: Date.now(), state: running && presenting ? 'PRESENTING' : 'DISCONNECTED' });
}, 1000);

select('theme-grid').replaceChildren(...themes.map(theme => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = theme.name;
  button.onclick = () => controlProjection('theme/apply', { id: theme.id });
  return button;
}));
select('bg-grid').replaceChildren(...BUILTIN_BACKGROUNDS.map(background => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = background.name;
  button.onclick = () => controlProjection('graphics/background', { id: background.id });
  return button;
}));
select('sim-songs').replaceChildren(...SAMPLE_SONGS.map((song, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = song.name;
  button.onclick = () => chooseSong(index);
  return button;
}));
select('state-badge').textContent = 'Modo web';
renderOutputStatus();
renderAudioStatus();
select('bg-current').textContent = findBackground(BUILTIN_BACKGROUNDS, graphics.background).name;
press('toggle-graphics', true);
select('toggle-graphics').textContent = 'Fundo animado: ligado';
function updatePreview() {
  const lite = select('preview-lite').getAttribute('aria-pressed') === 'true';
  preview.src = boot() + (lite ? '&preview=1&lite=1' : '&preview=1');
}
controlProjection('theme/apply', { id: 'elegante' });
updatePreview();
preview.hidden = false;
select('preview-lite').addEventListener('click', updatePreview);
select('open-projection').addEventListener('click', () => {
  controlProjection('sim/start', {});
  projectionWindow = window.open(boot(), 'lumina-telao-' + id, 'popup,width=1280,height=720');
  renderOutputStatus();
  if (!projectionWindow) select('live-status').textContent = 'Permita pop-ups neste site para abrir o telão em outra janela.';
});
