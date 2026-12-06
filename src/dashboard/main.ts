/**
 * Painel do operador. Todo conteúdo vindo do servidor/Holyrics é inserido com textContent.
 */
import qrcode from 'qrcode-generator';
import { composeLyric, DEFAULT_TYPOGRAPHY } from '../engines/typography/compose.ts';
import { applyTextTexture } from '../engines/typography/text-texture.ts';
import { LyricStage } from '../renderer/lyric-stage.ts';
import { resolveTheme } from '../engines/themes/apply.ts';
import { ThemeEditor } from './theme-editor.ts';
import { ENTRY_LABELS } from '../engines/themes/fields.ts';
import { ENTRY_PRESET_NAMES, HEAVY_ENTRY_PRESETS } from '../engines/motion/presets.ts';
import '../shared/desktop-api.ts';
import { BackgroundEngine } from '../engines/graphics/background-engine.ts';
import { findBackground, lookOf, type BackgroundDef } from '../engines/graphics/backgrounds.ts';
import { judgeMetric, overallVerdict, VERDICT_TEXT, type Verdict } from '../shared/metric-judgement.ts';
import './workspace.ts';
import './style.css';
import './workspace.css';
import './welcome.ts';
import type { AudioLevels, LogEntry, MetricSummary, StatusSnapshot, ThemeSummary } from '../shared/protocol.ts';
import { FONT_STACKS, type FontKey } from '../engines/themes/fonts.ts';
import { FOCUS_BANDS } from '../engines/audio/settings.ts';
import { themeLook, validateTheme, type ThemeDefinition } from '../engines/themes/schema.ts';
import { ReconnectingSocket, socketUrl } from '../shared/ws-client.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} ausente`);
  return el as T;
};

const form = $<HTMLFormElement>('connect-form');
const hostInput = $<HTMLInputElement>('host');
const portInput = $<HTMLInputElement>('port');
const tokenInput = $<HTMLInputElement>('token');
const logList = $<HTMLOListElement>('log');
const logDebug = $<HTMLInputElement>('log-debug');
const toast = $('toast');

const web = import.meta.env.MODE === 'web';
let webControl: ((action: string, body: Record<string, unknown>) => boolean) | undefined;
const localRequired = 'Este controle precisa do servidor local do Lumina.';
let status: StatusSnapshot | null = null;

let formTouched = false;
const logEntries: LogEntry[] = [];
const MAX_LOG = 300;

// ---------- utilidades ----------

function fmtMs(v: number | null): string {
  return v === null ? '—' : v < 10 ? v.toFixed(2) : v.toFixed(1);
}

function fmtTime(epochMs: number | null): string {
  if (epochMs === null) return '—';
  const d = new Date(epochMs);
  return `${d.toLocaleTimeString('pt-BR')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function setText(id: string, value: string): void {
  const el = $(id);
  if (el.textContent !== value) el.textContent = value;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function notify(message: string, isError = false): void {
  toast.textContent = message;
  toast.dataset.error = String(isError);
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 4000);
}

async function control(action: string, body: Record<string, unknown> = {}): Promise<void> {
  if (web) {
    if (!webControl?.(action, body)) notify(localRequired);
    return;
  }
  try {
    const res = await fetch(`/control/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; status?: StatusSnapshot };
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    if (data.status) render(data.status);
  } catch (error) {
    notify((error as Error).message, true);
  }
}

// ---------- celular como telão: QR code ----------

let lanQrUrl: string | null = null;

/** Mostra o endereço principal e o QR code; só regenera o QR quando o endereço muda. */
function renderLan(projection: { lan: boolean; urls: string[] }): void {
  const box = $('lan-box');
  const primary = projection.lan ? (projection.urls[0] ?? null) : null;
  box.hidden = !projection.lan;
  if (!projection.lan) {
    lanQrUrl = null;
    return;
  }
  $('lan-url').textContent = primary ?? 'nenhum endereço de rede encontrado (o PC está no Wi-Fi?)';
  const others = projection.urls.slice(1);
  const othersEl = $('lan-others');
  othersEl.hidden = others.length === 0;
  othersEl.textContent = others.length ? `Se não abrir, tente: ${others.join(' · ')}` : '';
  if (primary === lanQrUrl) return;
  lanQrUrl = primary;
  const qrEl = $('lan-qr');
  if (!primary) {
    qrEl.replaceChildren();
    return;
  }
  // Gerado localmente (sem internet): a chave nunca sai deste computador.
  const qr = qrcode(0, 'M');
  qr.addData(primary);
  qr.make();
  const svg = new DOMParser().parseFromString(qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true }), 'image/svg+xml');
  qrEl.replaceChildren(document.importNode(svg.documentElement, true));
}

// ---------- fundo animado (Fase 4) ----------

const LEVEL_TEXT: Record<string, string> = { high: 'alta', medium: 'média', low: 'baixa' };

function renderGraphics(s: StatusSnapshot): void {
  const on = s.graphics?.enabled ?? false;
  // Em espera (telão com o Holyrics): o botão aparece desligado e liga sozinho quando a música
  // entrar (pedido do operador, 01/12). A escolha do operador continua guardada por baixo.
  const standby = on && Boolean(s.operation?.standby);
  const btn = $('toggle-graphics');
  btn.textContent = standby ? 'Fundo animado: em espera' : on ? 'Fundo animado: ligado' : 'Fundo animado: desligado';
  btn.setAttribute('aria-pressed', String(on && !standby));
  btn.dataset.standby = String(standby);
  const el = $('graphics-status');
  const r = s.graphicsReport;
  if (standby) {
    el.textContent = s.operation.handedOver
      ? 'Telão com o Holyrics ("Voltar ao Holyrics"). Ligue a ponte automática para o motor voltar.'
      : 'Telão com o Holyrics: fundo apagado. Liga sozinho quando a música entrar.';
  } else if (!on) {
    el.textContent = 'Fundo animado: desligado.';
  } else if (!r) {
    el.textContent = 'Fundo animado: ligado — aguardando a janela de projeção informar o estado.';
  } else if (r.renderer === 'webgl') {
    el.textContent = r.error ? `Fundo animado: ${r.error}` : `Fundo animado: WebGL ativo · qualidade ${LEVEL_TEXT[r.level] ?? r.level}${r.fps !== null ? ` · ${r.fps} FPS` : ''}.`;
  } else if (r.renderer === 'fallback') {
    el.textContent = `Fundo animado: modo reserva (gradiente estático) — ${r.error ?? 'motivo não informado'}.`;
  } else {
    el.textContent = 'Fundo animado: parado (F10 ou janela de projeção oculta).';
  }
}

// ---------- seletor de fundos ----------

const thumbs = new Map<string, { button: HTMLButtonElement; engine: BackgroundEngine }>();
let catalogKey = '';

/** Monta a grade só quando o catálogo muda (cada miniatura tem seu desenho, parado até o mouse passar). */
function buildBackgroundGrid(list: BackgroundDef[]): void {
  const key = JSON.stringify(list);
  if (key === catalogKey) return;
  catalogKey = key;
  for (const t of thumbs.values()) t.engine.dispose();
  thumbs.clear();
  const grid = $('bg-grid');
  grid.replaceChildren();
  for (const def of list) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bg-thumb';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.title = `Usar o fundo "${def.name}" no telão`;
    const canvas = document.createElement('canvas');
    const label = document.createElement('span');
    label.textContent = def.name;
    button.append(canvas, label);
    grid.append(button);
    const engine = new BackgroundEngine({ quality: 'high', speed: 1, scrim: 0.5, look: lookOf(def) });
    engine.mount(canvas, button);
    const still = () => requestAnimationFrame(() => engine.renderStill(8));
    button.addEventListener('mouseenter', () => engine.setEnabled(true));
    button.addEventListener('focus', () => engine.setEnabled(true));
    for (const ev of ['mouseleave', 'blur'] as const) {
      button.addEventListener(ev, () => {
        engine.setEnabled(false);
        still();
      });
    }
    button.addEventListener('click', () => {
      ($('bg-picker') as HTMLDetailsElement).open = false;
      void control('graphics/background', { id: def.id });
    });
    thumbs.set(def.id, { button, engine });
    still();
  }
}

function renderBackgrounds(s: StatusSnapshot): void {
  if (!s.backgrounds?.length) return;
  buildBackgroundGrid(s.backgrounds);
  // Com tema ativo e sem fundo trocado, o fundo é o do tema (nenhuma miniatura de fundo marcada).
  const themeOwnsBackground = !!s.theme?.id && !s.theme.fundo;
  const selected = s.graphics?.enabled && !themeOwnsBackground ? s.graphics.background : null;
  for (const [id, t] of thumbs) t.button.setAttribute('aria-checked', String(id === selected));
  const name = (id: string | null) => s.backgrounds.find((b) => b.id === id)?.name ?? id ?? '—';
  setText('bg-current', !s.graphics?.enabled ? 'desligado' : themeOwnsBackground ? `o do tema (${name(s.graphics.background)})` : name(s.graphics.background));
}

// ---------- temas (Fase 6) ----------

const themeThumbs = new Map<string, { button: HTMLButtonElement; engine: BackgroundEngine }>();
let themesKey = '';

function buildThemeGrid(list: ThemeSummary[]): void {
  const key = JSON.stringify(list);
  if (key === themesKey) return;
  themesKey = key;
  for (const t of themeThumbs.values()) t.engine.dispose();
  themeThumbs.clear();
  const grid = $('theme-grid');
  grid.replaceChildren();
  for (const th of list) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bg-thumb';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.title = th.description ? `${th.name}: ${th.description}` : th.name;
    const media = document.createElement('div');
    media.className = 'thumb-media';
    const canvas = document.createElement('canvas');
    const sample = document.createElement('span');
    sample.className = 'theme-sample';
    sample.textContent = 'Santo';
    sample.style.fontFamily = FONT_STACKS[th.text.fontFamily as FontKey] ?? FONT_STACKS.sistema;
    sample.style.fontWeight = String(th.text.fontWeight);
    sample.style.color = th.text.color;
    sample.style.letterSpacing = `${th.text.letterSpacing}em`;
    media.append(canvas, sample);
    const label = document.createElement('span');
    label.textContent = th.name;
    button.append(media, label);
    grid.append(button);
    const engine = new BackgroundEngine({ quality: 'high', speed: 1, scrim: 0.5, look: th.look });
    engine.mount(canvas, button);
    const still = () => requestAnimationFrame(() => engine.renderStill(8));
    button.addEventListener('mouseenter', () => engine.setEnabled(true));
    button.addEventListener('focus', () => engine.setEnabled(true));
    for (const ev of ['mouseleave', 'blur'] as const) {
      button.addEventListener(ev, () => {
        engine.setEnabled(false);
        still();
      });
    }
    button.addEventListener('click', () => {
      ($('theme-picker') as HTMLDetailsElement).open = false;
      void control('theme/apply', { id: th.id });
    });
    themeThumbs.set(th.id, { button, engine });
    still();
  }
}

function renderThemes(s: StatusSnapshot): void {
  if (!s.themes) return;
  buildThemeGrid(s.themes);
  const current = s.theme?.id ?? '';
  for (const [id, t] of themeThumbs) t.button.setAttribute('aria-checked', String(id === current));
  const st = $('theme-status');
  const th = s.themes.find((t) => t.id === current);
  setText('theme-current', th ? th.name : 'nenhum');
  const problems = s.theme?.problems ?? [];
  const warn = problems.length ? ` · ${problems.length} tema(s) com erro ignorado(s): ${problems.map((p) => p.file).join(', ')} (detalhes no log)` : '';
  if (!th) st.textContent = `Nenhum tema escolhido: vale o fundo abaixo.${warn}`;
  else if (s.theme.fundo) {
    const f = s.backgrounds.find((b) => b.id === s.theme.fundo)?.name ?? s.theme.fundo;
    st.textContent = `Tema ${th.name} com o fundo trocado para ${f}. Clique no tema de novo para voltar ao fundo dele.${warn}`;
  } else st.textContent = `Tema ${th.name}${th.description ? ` — ${th.description}` : ''}${warn}`;
}

// Seletores recolhidos (pedido do operador, 01/12: os cartões ficavam muito compridos). Fechados,
// as miniaturas não têm tamanho; ao abrir, redesenha o quadro parado de cada uma.
for (const [pickerId, map] of [
  ['theme-picker', themeThumbs],
  ['bg-picker', thumbs],
] as const) {
  $(pickerId).addEventListener('toggle', () => {
    if (!($(pickerId) as HTMLDetailsElement).open) return;
    requestAnimationFrame(() => {
      for (const t of map.values()) t.engine.renderStill(8);
    });
  });
}

// ---------- gestão dos temas (Fase 6, 9.4) ----------

/** Chamada ao servidor que devolve os dados (ou lança o erro com a mensagem do servidor). */
async function request(action: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  if (web) throw new Error(localRequired);
  const res = await fetch(`/control/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; status?: StatusSnapshot };
  if (data.status) render(data.status);
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const ORIGIN_TEXT: Record<string, string> = { fabrica: 'fábrica', modificado: 'modificado', usuario: 'seu' };
const td = {
  dialog: $('theme-dialog') as HTMLDialogElement,
  list: $('td-list'),
  editor: $('td-editor') as HTMLTextAreaElement,
  errors: $('td-errors'),
  msg: $('td-msg'),
  stage: new LyricStage($('td-stage')),
  /** Chave da letra/animação mostrada na prévia (reanima só quando muda). */
  previewKey: '',
  /** Alterna entre duas estrofes no "Reanimar" (para ver a saída também). */
  verse: 0,
  file: $('td-file') as HTMLInputElement,
  engine: null as BackgroundEngine | null,
  selected: '' as string,
  /** Tema novo (ainda não salvo): salva pelo caminho de importação, que nunca sobrescreve. */
  isNew: false,
  valid: null as ThemeDefinition | null,
  timer: 0 as ReturnType<typeof setTimeout> | 0,
};

function tdEntries(): ThemeSummary[] {
  return status?.themes ?? [];
}

function tdRenderList(): void {
  td.list.replaceChildren();
  for (const t of tdEntries()) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(t.id === td.selected && !td.isNew));
    const name = document.createElement('span');
    name.textContent = t.name + (t.id === status?.theme.id ? ' • no telão' : '');
    const badge = document.createElement('span');
    badge.className = 'td-badge';
    badge.textContent = ORIGIN_TEXT[t.origin] ?? t.origin;
    b.append(name, badge);
    b.addEventListener('click', () => void tdSelect(t.id));
    li.append(b);
    td.list.append(li);
  }
  const cur = tdEntries().find((t) => t.id === td.selected);
  ($('td-restore') as HTMLButtonElement).disabled = td.isNew || cur?.origin !== 'modificado';
  ($('td-delete') as HTMLButtonElement).disabled = td.isNew || cur?.origin !== 'usuario';
  ($('td-duplicate') as HTMLButtonElement).disabled = td.isNew || !cur;
  ($('td-export') as HTMLButtonElement).disabled = !td.valid;
}

async function tdSelect(id: string): Promise<void> {
  try {
    const data = await request('theme/get', { id });
    td.selected = id;
    td.isNew = false;
    td.editor.value = JSON.stringify(data.theme, null, 2);
    td.msg.textContent = '';
    tdValidate();
  } catch (e) {
    notify((e as Error).message, true);
  }
}

/** Validação ao vivo: mostra os erros por campo e atualiza a pré-visualização quando está tudo certo. */
function tdValidate(): void {
  td.errors.replaceChildren();
  let raw: unknown;
  try {
    raw = JSON.parse(td.editor.value);
  } catch (e) {
    td.valid = null;
    const li = document.createElement('li');
    li.textContent = `JSON inválido: ${(e as Error).message}`;
    td.errors.append(li);
    tdButtons();
    return;
  }
  const r = validateTheme(raw);
  td.valid = r.ok ? r.theme : null;
  for (const err of r.errors) {
    const li = document.createElement('li');
    li.textContent = err;
    td.errors.append(li);
  }
  if (td.valid) {
    tdPreview(td.valid);
    themeEditor.sync(td.valid);
  }
  tdSimulateBass(td.valid);
  tdButtons();
}

function tdButtons(): void {
  ($('td-save') as HTMLButtonElement).disabled = !td.valid;
  ($('td-apply') as HTMLButtonElement).disabled = !td.valid || td.isNew;
  ($('td-export') as HTMLButtonElement).disabled = !td.valid;
}

// ---- editor visual (Fase 7, etapa C): controles em abas que escrevem no texto do tema ----
const themeEditor = new ThemeEditor($('te-root'), {
  readRaw: () => {
    try {
      const raw = JSON.parse(td.editor.value) as unknown;
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  },
  writeRaw: (raw) => {
    td.editor.value = JSON.stringify(raw, null, 2);
    td.msg.textContent = 'Alterado (ainda não salvo).';
    tdValidate();
  },
  backgrounds: () => status?.backgrounds ?? [],
  say: (text) => {
    td.msg.textContent = text;
    ($('td-advanced') as HTMLDetailsElement).open = true;
  },
});

/** Música simulada (bumbo a 120 BPM) para o bass aparecer na pré-visualização. */
let tdSimTimer: ReturnType<typeof setInterval> | 0 = 0;
const tdBands = new Float32Array(32);
function tdSimulateBass(theme: ThemeDefinition | null): void {
  if (tdSimTimer) clearInterval(tdSimTimer);
  tdSimTimer = 0;
  if (!theme || !td.engine || !td.dialog.open) return;
  const t0 = performance.now();
  const bass = { enabled: true, width: 0.32, thickness: 2, ...theme.audio.bass };
  const focus = FOCUS_BANDS[theme.audio.focus];
  tdSimTimer = setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    const beat = Math.exp(-((t * 1000) % 500) / 90);
    for (let i = 0; i < 32; i++) tdBands[i] = Math.max(0, 0.7 - i * 0.017 + 0.18 * Math.sin(t * 3 + i * 0.9) + (i < 6 ? 0.25 * beat : 0));
    const e = Math.min(1, 0.3 + 0.7 * beat);
    td.engine?.setAudio({ light: 0, particles: 0, scale: 0, pulse: 0, gradient: 0, animation: 0, highlight: 0, bassLine: e, text: 0, focusDrive: e, beat: false }, bass, tdBands, focus);
  }, 33);
}

function tdPreview(theme: ThemeDefinition): void {
  const fundos = status?.backgrounds ?? [];
  const look = themeLook(theme, findBackground(fundos, theme.graphics.background));
  if (!td.engine) {
    td.engine = new BackgroundEngine({ quality: 'high', speed: 1, scrim: 0.5, look });
    td.engine.mount($('td-canvas') as HTMLCanvasElement, $('td-canvas').parentElement!);
  } else td.engine.configure({ quality: 'high', speed: 1, scrim: 0.5, look });
  td.engine.setEnabled(td.dialog.open);
  tdShowLyric(theme, false);
}

/** Estrofes de exemplo da prévia (alternadas no "Reanimar"). */
const TD_VERSES = [
  ['Quando a manhã desperta o céu,', 'teu nome eu vou cantar'],
  ['Santo, santo, santo és, Senhor,', 'toda a terra canta o teu louvor'],
];

/**
 * Letra da prévia com o mesmo componente do telão (LyricStage): fonte, cor, tamanho, layout e
 * animação do tema. Reanima só quando a letra ou a animação mudam (arrastar uma cor não fica
 * repetindo a entrada); `force` = botão "Reanimar" (troca de estrofe).
 */
function tdShowLyric(theme: ThemeDefinition, force: boolean): void {
  const base = status?.baseAnimation;
  if (!base) return;
  const r = resolveTheme(theme, base, status?.backgrounds ?? []);
  const typography = { ...DEFAULT_TYPOGRAPHY, ...r.typography };
  const el = $('td-stage');
  el.style.setProperty('--lyric-font', FONT_STACKS[typography.fontFamily as FontKey] ?? FONT_STACKS.sistema);
  el.style.setProperty('--lyric-weight', String(typography.fontWeight));
  el.style.setProperty('--lyric-color', typography.textColor);
  el.style.setProperty('--lyric-spacing', `${typography.letterSpacing}em`);
  td.stage.fontScale = typography.fontScale;
  applyTextTexture(el, typography.texture);
  const key = JSON.stringify([r.animation, typography.fontScale, typography.lineBreaks, typography.extraLayouts]);
  if (!force && key === td.previewKey && td.stage.currentLines) return;
  td.previewKey = key;
  if (force) td.verse = (td.verse + 1) % TD_VERSES.length;
  const lines = TD_VERSES[td.verse]!;
  const a = { ...base, ...r.animation };
  td.stage.show(
    lines,
    {
      animate: true,
      durationMs: a.durationMs,
      staggerMs: a.staggerMs,
      exitMs: a.exitMs,
      preset: a.preset,
      granularity: a.granularity,
      wordStaggerMs: a.wordStaggerMs,
      charStaggerMs: a.charStaggerMs,
      maxSpreadMs: a.maxSpreadMs,
      exitPreset: a.exitPreset,
      transition: a.transition,
      overlap: a.overlap ?? 1,
      intensity: a.intensity,
      varyByLength: a.varyByLength ?? true,
    },
    composeLyric(lines, typography),
  );
}
$('td-replay').addEventListener('click', () => {
  if (td.valid) tdShowLyric(td.valid, true);
});
// A prévia muda de tamanho com a janela: reajusta a letra (mesmo cálculo do telão).
new ResizeObserver(() => td.stage.refit()).observe($('td-stage'));

function tdOpen(): void {
  td.selected = status?.theme.id || tdEntries()[0]?.id || '';
  td.dialog.showModal();
  tdRenderList();
  if (td.selected) void tdSelect(td.selected);
}

td.editor.addEventListener('input', () => {
  if (td.timer) clearTimeout(td.timer);
  td.timer = setTimeout(tdValidate, 250);
});
$('open-theme-manager').addEventListener('click', tdOpen);
$('td-close').addEventListener('click', () => td.dialog.close());
td.dialog.addEventListener('close', () => {
  td.engine?.setEnabled(false);
  td.previewKey = '';
  tdSimulateBass(null);
});
$('td-save').addEventListener('click', async () => {
  if (!td.valid) return;
  try {
    const data = await request(td.isNew ? 'theme/import' : 'theme/save', { theme: td.valid });
    const saved = data.theme as ThemeDefinition;
    td.isNew = false;
    td.selected = saved.id;
    td.editor.value = JSON.stringify(saved, null, 2);
    td.msg.textContent = `Salvo: "${saved.name}" (revisão ${saved.version}).`;
    tdValidate();
    tdRenderList();
  } catch (e) {
    td.msg.textContent = '';
    notify((e as Error).message, true);
  }
});
$('td-apply').addEventListener('click', async () => {
  try {
    await request('theme/apply', { id: td.selected });
    td.msg.textContent = 'Aplicado no telão.';
    tdRenderList();
  } catch (e) {
    notify((e as Error).message, true);
  }
});
$('td-new').addEventListener('click', () => {
  // Parte do tema selecionado (ou de um mínimo), com id e nome novos.
  const base = td.valid ?? ({ schemaVersion: 1 } as unknown as ThemeDefinition);
  td.isNew = true;
  td.editor.value = JSON.stringify({ ...base, id: 'meu-tema', name: 'Meu tema', version: 1, description: '' }, null, 2);
  td.msg.textContent = 'Tema novo: ajuste e clique em Salvar.';
  tdValidate();
  tdRenderList();
});
$('td-duplicate').addEventListener('click', async () => {
  try {
    const data = await request('theme/duplicate', { id: td.selected });
    await tdSelect((data.theme as ThemeDefinition).id);
    td.msg.textContent = 'Cópia criada: edite à vontade.';
    tdRenderList();
  } catch (e) {
    notify((e as Error).message, true);
  }
});
$('td-delete').addEventListener('click', async () => {
  const t = tdEntries().find((x) => x.id === td.selected);
  if (!t || !confirm(`Excluir o tema "${t.name}"? Isso não pode ser desfeito.`)) return;
  try {
    await request('theme/delete', { id: t.id });
    td.selected = tdEntries()[0]?.id ?? '';
    tdRenderList();
    if (td.selected) await tdSelect(td.selected);
  } catch (e) {
    notify((e as Error).message, true);
  }
});
$('td-restore').addEventListener('click', async () => {
  const t = tdEntries().find((x) => x.id === td.selected);
  if (!t || !confirm(`Voltar "${t.name}" ao original de fábrica? As suas alterações neste tema serão perdidas.`)) return;
  try {
    await request('theme/restore', { id: t.id });
    await tdSelect(t.id);
    td.msg.textContent = 'Original restaurado.';
    tdRenderList();
  } catch (e) {
    notify((e as Error).message, true);
  }
});
$('td-export').addEventListener('click', () => {
  if (!td.valid) return;
  const blob = new Blob([`${JSON.stringify(td.valid, null, 2)}\n`], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${td.valid.id}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('td-import').addEventListener('click', () => td.file.click());
td.file.addEventListener('change', async () => {
  const f = td.file.files?.[0];
  td.file.value = '';
  if (!f) return;
  if (f.size > 32 * 1024) return notify('Arquivo grande demais para um tema (máx. 32 KB).', true);
  try {
    const data = await request('theme/import', { theme: JSON.parse(await f.text()) });
    const t = data.theme as ThemeDefinition;
    await tdSelect(t.id);
    td.msg.textContent = `Importado como "${t.name}" (id ${t.id}).`;
    tdRenderList();
  } catch (e) {
    notify(`Não foi possível importar: ${(e as Error).message}`, true);
  }
});

// ---------- áudio reativo (Fase 5) ----------

const DYN_TEXT: Record<string, string> = { crescendo: 'crescendo', caindo: 'caindo', estavel: 'estável' };
const SLIDERS = ['sensitivity', 'intensity', 'smoothing', 'limit'] as const;
let sourceOptionsKey = '';

function renderAudio(s: StatusSnapshot): void {
  const a = s.audio;
  if (!a) return;
  const { settings, report } = a;
  const btn = $('toggle-audio');
  btn.textContent = settings.enabled ? 'Áudio reativo: ligado' : 'Áudio reativo: desligado';
  btn.setAttribute('aria-pressed', String(settings.enabled));
  const bl = $('toggle-bassline');
  bl.textContent = settings.bassLine.enabled ? 'Bass: ligado' : 'Bass: desligado';
  const bs = $('bass-style') as HTMLSelectElement;
  if (document.activeElement !== bs) bs.value = settings.bassLine.style;
  bl.setAttribute('aria-pressed', String(settings.bassLine.enabled));

  const st = $('audio-status');
  if (!settings.enabled) st.textContent = 'Desligado. O visual reage à música quando ligado. Só escuta: não altera o som.';
  else if (!report) st.textContent = 'Abra a janela de projeção no PC para capturar o áudio.';
  else if (!report.supported) st.textContent = 'Esta projeção não pode capturar (celular/rede). Use a janela de projeção no PC.';
  else if (report.error && report.retrying) st.textContent = `Problema na captura: ${report.error}. Tentando reconectar sozinho a cada 5 s — confira o cabo ou a placa de áudio.`;
  else if (report.error) st.textContent = `Problema na captura: ${report.error}.`;
  else if (report.needsClick) st.textContent = 'Clique no botão verde "Ativar áudio"/"Capturar som do PC" na janela de projeção.';
  else if (report.running && report.recovered) st.textContent = 'Áudio reconectado sozinho. Capturando áudio.';
  else if (report.running) st.textContent = 'Capturando áudio.';
  else st.textContent = 'Iniciando a captura…';

  // Fonte: dispositivos informados pela projeção + som do PC.
  const select = $('audio-source') as HTMLSelectElement;
  const devices = report?.devices ?? [];
  const key = JSON.stringify(devices) + settings.source.kind + settings.source.deviceId;
  if (key !== sourceOptionsKey && document.activeElement !== select) {
    sourceOptionsKey = key;
    select.replaceChildren();
    const add = (value: string, label: string) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = label;
      select.append(o);
    };
    add('device:default', 'Padrão do Windows (entrada de áudio)');
    for (const d of devices) if (d.id !== 'default') add(`device:${d.id}`, d.label);
    if (settings.source.kind === 'device' && settings.source.deviceId !== 'default' && !devices.some((d) => d.id === settings.source.deviceId)) {
      add(`device:${settings.source.deviceId}`, `${settings.source.label} (não encontrado agora)`);
    }
    add('system', 'Som do PC (compartilhar tela com áudio)');
    select.value = settings.source.kind === 'system' ? 'system' : `device:${settings.source.deviceId}`;
  }

  for (const k of SLIDERS) {
    const input = $(`a-${k}`) as HTMLInputElement;
    if (document.activeElement !== input) input.value = String(settings[k]);
  }
  // Pulso da letra (ideia do operador, 01/12)
  const tp = settings.textPulse;
  if (tp) {
    const tb = $('toggle-textpulse');
    tb.textContent = tp.enabled ? 'Pulso da letra: ligado' : 'Pulso da letra: desligado';
    tb.setAttribute('aria-pressed', String(tp.enabled));
    const ti = $('a-textpulse') as HTMLInputElement;
    if (document.activeElement !== ti) ti.value = String(tp.amount);
    setText('a-textpulse-val', `até ${(tp.amount * 4).toFixed(1).replace('.', ',')}%`);
  }
  const focus = $('audio-focus') as HTMLSelectElement;
  if (document.activeElement !== focus) focus.value = settings.focus;
}

let lastLevels: AudioLevels | null = null;
let lastLevelsAt = 0;

function renderAudioLevels(l: AudioLevels): void {
  lastLevels = l;
  lastLevelsAt = Date.now();
  const pct = (v: number) => `${Math.round(Math.min(1, v * 1.6) * 100)}%`;
  ($('m-drive') as HTMLElement).style.width = `${Math.round(l.drive * 100)}%`;
  ($('m-bass') as HTMLElement).style.width = pct(l.bass);
  ($('m-mid') as HTMLElement).style.width = pct(l.mid);
  ($('m-treble') as HTMLElement).style.width = pct(l.treble);
  $('m-beat').classList.toggle('is-on', l.beat);
  $('m-info').textContent = l.active
    ? `${l.bpm ? `~${l.bpm} BPM · ` : ''}${DYN_TEXT[l.dynamics] ?? ''}${l.highEnergy ? ' · energia alta' : ''}`
    : 'silêncio';
}

// ---------- ponte automática do telão ----------

function renderBridge(s: StatusSnapshot): void {
  const b = s.bridge;
  const on = b?.enabled ?? false;
  // Ligada sem janela do telão aberta: a ponte não age (proteção: o telão nunca fica vazio).
  const waiting = on && s.renderers < 1;
  const btn = $('toggle-bridge');
  btn.textContent = waiting ? 'Ponte ligada — esperando a janela do telão' : on ? 'Ponte automática: ligada' : 'Ponte automática: desligada';
  btn.setAttribute('aria-pressed', String(on));
  btn.dataset.waiting = String(waiting);
  btn.title = on ? 'Parar de ocultar o Holyrics automaticamente' : 'Ocultar o Holyrics automaticamente quando houver música no ar';
  const el = $('bridge-status');
  if (!on || !b) {
    el.textContent = 'Desligada: o telão é controlado só pelo "Ocultar tela" do Holyrics.';
  } else if (waiting) {
    el.textContent = 'Nenhuma janela do telão aberta: o Holyrics continua no telão. Clique em "Abrir telão" (Ao vivo) e deixe a janela em tela cheia no projetor.';
  } else if (b.canWrite === false) {
    el.textContent = 'Token sem a permissão SetDisplaySettings — ative-a no Holyrics (API Server) para a ponte funcionar.';
  } else if (b.error) {
    el.textContent = `Falha ao trocar o telão: ${b.error}. Tentando de novo.`;
  } else {
    const who = b.holyricsHidden === true ? 'motor' : b.holyricsHidden === false ? 'Holyrics' : 'aguardando';
    el.textContent = `Telão agora: ${who}${b.reason ? ` (${b.reason})` : ''}.`;
  }
}

// ---------- prévia tipográfica (Fase 3) ----------

const LAYOUT_TEXT: Record<string, string> = {
  original: 'linhas originais do Holyrics',
  isolated: 'palavra isolada',
  minimal: 'minimalista (uma linha)',
  dominant: 'palavra dominante',
  phrase: 'frase em destaque',
  centered: 'centralizado e equilibrado',
  asymmetric: 'assimétrico',
  blocks: 'em blocos',
};

/** Mostra o que o motor faria com a letra atual, inclusive com o destaque desligado. */
function renderTypographyPreview(s: StatusSnapshot): void {
  const on = s.typography?.emphasis ?? false;
  const btn = $('toggle-emphasis');
  btn.textContent = on ? 'Destaque: ligado' : 'Destaque: desligado';
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? 'Desligar o destaque de palavras no telão' : 'Ligar o destaque de palavras no telão';
  const el = $('typo-preview');
  if (s.display.mode !== 'text' || !s.typography) {
    el.textContent = 'Composição tipográfica: — (nenhuma letra no telão)';
    return;
  }
  const c = composeLyric(s.display.lines, s.typography);
  const words = c.suggestedEmphasis.length ? c.suggestedEmphasis.join(' · ') : 'nenhuma';
  const state = s.typography.emphasis ? 'aplicado no telão' : 'desligado: só prévia';
  el.textContent = `Composição tipográfica: ${LAYOUT_TEXT[c.layout] ?? c.layout} · destaques sugeridos: ${words} (${state}).`;
}

// ---------- renderização do estado ----------

const STATE_LABELS = { DISCONNECTED: 'Desconectado', CONNECTING: 'Conectando', CONNECTED: 'Conectado', PRESENTING: 'Apresentando', TEXT_HIDDEN: 'Letra oculta', BLACK_SCREEN: 'Tela preta', PRESENTATION_ENDED: 'Encerrado', UNKNOWN: 'Indefinido', ERROR: 'Falha' };

const CONN_TEXT: Record<string, string> = {
  DISCONNECTED: 'Desconectado',
  CONNECTING: 'Conectando…',
  ERROR: 'Falha de comunicação',
};

// ---------- Resumo e dispositivo de saída (Fase 7, etapa B) ----------

type SumState = 'ok' | 'warn' | 'error' | 'off' | 'info';

function setSum(id: string, state: SumState, text: string, title = ''): void {
  const el = $(id);
  el.dataset.state = state;
  if (el.dataset.summary !== text) {
    el.dataset.summary = text;
    const separator = text.indexOf(': ');
    const label = document.createElement('span');
    label.className = 'sum-label';
    label.textContent = text.slice(0, separator);
    const value = document.createElement('strong');
    value.className = 'sum-value';
    value.textContent = text.slice(separator + 2);
    el.replaceChildren(label, value);
  }
  el.title = title;
}

/** Faixa do topo: seis indicadores para bater o olho durante o culto (10.1). */
function renderSummary(s: StatusSnapshot): void {
  const c = s.connection;
  const rtt = c.lastRttMs !== null ? ` · ${Math.round(c.lastRttMs)} ms` : '';
  if (!c.active || s.state === 'DISCONNECTED') setSum('sum-holyrics', 'error', 'Holyrics: desconectado');
  else if (s.state === 'ERROR') setSum('sum-holyrics', 'error', `Holyrics: erro${c.consecutiveFailures ? ` (${c.consecutiveFailures} falhas)` : ''}`, c.lastError ?? '');
  else if (s.state === 'CONNECTING') setSum('sum-holyrics', 'warn', 'Holyrics: conectando…');
  else setSum('sum-holyrics', 'ok', `${c.mode === 'simulation' ? 'Simulador' : 'Holyrics'}: conectado${rtt}`);

  const out = s.output;
  const op = s.operation;
  if (s.renderers < 1) setSum('sum-telao', 'error', s.bridge.enabled ? 'Telão: janela fechada — ponte esperando' : 'Telão: janela fechada');
  // Em espera, a janela do motor fica coberta pelo Holyrics e o navegador a vê como oculta: é o normal.
  else if (op?.standby) setSum('sum-telao', 'info', 'Telão: Holyrics (motor em espera)');
  else if (out && !out.visible) setSum('sum-telao', 'error', 'Telão: janela oculta/minimizada');
  else if (op?.black) setSum('sum-telao', 'warn', 'Telão: tela preta');
  else if (out && !out.fullscreen) setSum('sum-telao', 'warn', 'Telão: motor · fora da tela cheia');
  else setSum('sum-telao', 'ok', s.bridge.holyricsHidden ? 'Telão: motor (música)' : 'Telão: motor');

  const th = s.themes.find((t) => t.id === s.theme?.id);
  if (th) setSum('sum-tema', 'ok', `Tema: ${th.name}`);
  else setSum('sum-tema', 'off', `Tema: nenhum${s.graphics?.background ? ` (fundo ${s.graphics.background})` : ''}`);

  const a = s.audio;
  if (!a.settings.enabled) setSum('sum-audio', 'off', 'Áudio: desligado');
  else if (a.report?.running) {
    const bpm = lastLevels && Date.now() - lastLevelsAt < 3000 && lastLevels.bpm ? ` · ${Math.round(lastLevels.bpm)} BPM` : '';
    setSum('sum-audio', 'ok', `Áudio: capturando${bpm}`);
  } else if (a.report?.needsClick) setSum('sum-audio', 'warn', 'Áudio: clique no telão');
  else setSum('sum-audio', 'warn', a.report?.retrying ? 'Áudio: reconectando…' : `Áudio: parado${a.report?.error ? ` (${a.report.error})` : ''}`);

  const fps = s.graphics?.enabled ? s.graphicsReport?.fps ?? null : null;
  if (fps === null) setSum('sum-fps', 'off', s.graphics?.enabled ? 'FPS: —' : 'FPS: fundo desligado');
  else setSum('sum-fps', fps >= 55 ? 'ok' : fps >= 40 ? 'warn' : 'error', `FPS: ${Math.round(fps)}`);

  const lat = s.metrics.find((m) => m.name === 'internal_total');
  if (!lat || lat.last === null) setSum('sum-lat', 'off', 'Latência: —');
  else {
    const v = judgeMetric(lat).verdict;
    const p95 = lat.p95 !== null ? ` (P95 ${Math.round(lat.p95)})` : '';
    setSum('sum-lat', v === 'ok' ? 'ok' : v === 'warn' ? 'warn' : v === 'critical' ? 'error' : 'off', `Latência: ${Math.round(lat.last)} ms${p95}`, 'Tempo interno: da resposta do Holyrics até a letra na tela');
  }
}

function renderOutput(s: StatusSnapshot): void {
  const o = s.output;
  const warn = $('output-warn');
  if (!o) {
    setText('output-info', s.renderers > 0 ? 'aguardando a janela informar…' : 'nenhuma janela de projeção aberta');
    warn.hidden = true;
    return;
  }
  const parts = [`janela ${o.width}×${o.height}`, `tela ${o.screenWidth}×${o.screenHeight}`, o.fullscreen ? 'tela cheia' : 'em janela', o.hz ? `${o.hz} Hz` : 'medindo Hz…'];
  setText('output-info', parts.join(' · '));
  const problems: string[] = [];
  if (!o.visible && s.operation?.standby) {
    // coberta pelo Holyrics (motor em espera): normal, sem aviso
  } else if (!o.visible) problems.push('A janela do telão está oculta ou minimizada: o navegador reduz os quadros. Traga-a de volta.');
  else if (!o.fullscreen && o.visible) problems.push('O telão não está em tela cheia: clique duas vezes na janela do telão (ou tecla F).');
  if (o.hz !== null && o.hz < 50) problems.push(`A tela está a ${o.hz} Hz: animações podem ficar menos suaves.`);
  if (s.renderers > 1) problems.push(`${s.renderers} janelas de projeção abertas: feche as que não estão no telão (cada uma gasta placa de vídeo).`);
  warn.hidden = problems.length === 0;
  warn.textContent = problems.join(' ');
}

// ---------- Animações (Fase 7, etapa D — 10.2) ----------

const animLabel = (p: string) => ENTRY_LABELS[p] ?? p;
/** Multiplicador com vírgula: 1,3×. */
const mult = (v: number) => `${String(Number(v.toFixed(2))).replace('.', ',')}×`;
let animBuilt = false;

/** Monta a lista de animações (uma vez): seletor da letra e o sorteio com "▶". */
function buildAnimations(): void {
  if (animBuilt) return;
  animBuilt = true;
  const entry = $('an-entry') as HTMLSelectElement;
  const opts: [string, string][] = [['tema', 'Usar a do tema'], ['auto', animLabel('auto')], ...ENTRY_PRESET_NAMES.map((p): [string, string] => [p, animLabel(p)])];
  entry.replaceChildren(
    ...opts.map(([v, l]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = l;
      return o;
    }),
  );
  const list = $('an-pool');
  for (const p of ENTRY_PRESET_NAMES) {
    const li = document.createElement('li');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = `an-pool-${p}`;
    box.value = p;
    const label = document.createElement('label');
    label.htmlFor = box.id;
    label.textContent = animLabel(p) + ((HEAVY_ENTRY_PRESETS as readonly string[]).includes(p) ? ' (pesada)' : '');
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'an-play';
    play.title = `Ver "${animLabel(p)}" na prévia`;
    play.setAttribute('aria-label', play.title);
    play.addEventListener('click', () => void control('animation/try', { preset: p }));
    box.addEventListener('change', () => {
      const pool = [...list.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].filter((b) => b.checked).map((b) => b.value);
      if (pool.length === 0) {
        box.checked = true;
        notify('Deixe pelo menos uma animação no sorteio.', true);
        return;
      }
      void control('animation/control', { pool });
    });
    li.append(box, label, play);
    list.append(li);
  }
}

function renderAnimations(s: StatusSnapshot): void {
  const c = s.animationControl;
  if (!c) return;
  buildAnimations();
  const set = (id: string, v: string) => {
    const el = $(id) as HTMLInputElement | HTMLSelectElement;
    if (document.activeElement !== el) el.value = v;
  };
  set('an-entry', c.entry);
  set('an-speed', String(c.speed));
  set('an-intensity', String(c.intensity));
  set('an-rotation', c.rotation);
  setText('an-speed-val', mult(c.speed));
  setText('an-intensity-val', mult(c.intensity));
  ($('an-speed-reset') as HTMLButtonElement).disabled = c.speed === 1;
  ($('an-intensity-reset') as HTMLButtonElement).disabled = c.intensity === 1;
  const an = $('an-animate');
  an.textContent = c.animate ? 'Letra animada: ligada' : 'Letra animada: desligada';
  an.setAttribute('aria-pressed', String(c.animate));
  const hv = $('an-heavy');
  hv.textContent = c.avoidHeavy ? 'Evitar efeitos pesados: ligado' : 'Evitar efeitos pesados: desligado';
  hv.setAttribute('aria-pressed', String(c.avoidHeavy));
  for (const p of ENTRY_PRESET_NAMES) {
    const box = $(`an-pool-${p}`) as HTMLInputElement;
    box.checked = c.pool.includes(p);
    box.disabled = c.avoidHeavy && (HEAVY_ENTRY_PRESETS as readonly string[]).includes(p);
  }
  setText('an-pool-title', `Animações no sorteio (${c.pool.length} de ${ENTRY_PRESET_NAMES.length})`);
  // Resumo do que vai para o telão.
  const theme = s.themes.find((t) => t.id === s.theme?.id);
  const who = c.entry === 'tema' ? `a do tema${theme ? ` ${theme.name}` : ''}` : animLabel(c.entry);
  const parts = [`Letra: ${c.animate ? who : 'sem animação'}`];
  if (c.animate && (c.entry === 'auto' || c.entry === 'tema')) parts.push(`troca ${c.rotation === 'musica' ? 'a cada música' : 'a cada verso'} (se automática)`);
  if (c.speed !== 1) parts.push(`velocidade ${mult(c.speed)}`);
  if (c.intensity !== 1) parts.push(`intensidade ${mult(c.intensity)}`);
  if (c.avoidHeavy) parts.push('sem efeitos pesados');
  setText('an-status', `${parts.join(' · ')}. Vale a partir da próxima letra.`);
}

$('an-entry').addEventListener('change', (e) => void control('animation/control', { entry: (e.target as HTMLSelectElement).value }));
$('an-rotation').addEventListener('change', (e) => void control('animation/control', { rotation: (e.target as HTMLSelectElement).value }));
for (const k of ['speed', 'intensity'] as const) {
  $(`an-${k}`).addEventListener('input', (e) => setText(`an-${k}-val`, mult(Number((e.target as HTMLInputElement).value))));
  $(`an-${k}`).addEventListener('change', (e) => void control('animation/control', { [k]: Number((e.target as HTMLInputElement).value) }));
  $(`an-${k}-reset`).addEventListener('click', () => void control('animation/control', { [k]: 1 }));
}
$('an-animate').addEventListener('click', () => void control('animation/control', { animate: $('an-animate').getAttribute('aria-pressed') !== 'true' }));
$('an-heavy').addEventListener('click', () => void control('animation/control', { avoidHeavy: $('an-heavy').getAttribute('aria-pressed') !== 'true' }));


// ---------- Ao vivo (Fase 7, etapa A) ----------

function renderLive(s: StatusSnapshot): void {
  const op = s.operation;
  if (!op) return;
  const set = (id: string, on: boolean) => $(id).setAttribute('aria-pressed', String(on));
  set('live-emergency', op.emergency);
  set('live-pause', op.paused);
  set('live-audio', s.audio.settings.enabled);
  set('live-hide', op.hidden);
  set('live-black', op.black);
  const back = $('live-holyrics');
  back.setAttribute('aria-pressed', String(op.handedOver));
  $('live-holyrics-label').textContent = op.handedOver ? 'Voltar ao motor' : 'Voltar ao Holyrics';
  back.title = op.handedOver
    ? 'Religa a ponte: a próxima música volta para o motor'
    : 'Desliga a ponte e deixa o Holyrics com o telão (inclusive nas músicas); o motor fica apagado por baixo';
  // Faixa no topo: o que estiver ligado e mudar o telão (para não esquecer ligado).
  const alerts: string[] = [];
  if (op.black) alerts.push('TELA PRETA');
  if (op.emergency) alerts.push('EMERGÊNCIA (preto e branco)');
  if (op.hidden) alerts.push('LETRA OCULTA');
  if (op.paused) alerts.push('efeitos pausados');
  if (op.handedOver) alerts.push('com o Holyrics, inclusive músicas — "Voltar ao motor" desfaz');
  const banner = $('live-banner');
  banner.hidden = alerts.length === 0;
  banner.dataset.level = op.black || op.emergency || op.hidden ? 'alert' : 'info';
  banner.textContent = alerts.length ? `Telão: ${alerts.join(' · ')}` : '';
  setText(
    'live-status',
    op.handedOver
      ? 'Telão com o Holyrics, inclusive nas músicas. Clique em "Voltar ao motor" para desfazer.'
      : op.standby
      ? 'Telão com o Holyrics — motor em espera (apagado). Volta sozinho quando a música entrar.'
      : alerts.length
        ? `Ligado: ${alerts.join(', ')}. Clique de novo para desligar.`
        : 'Tudo normal.',
  );
}

function render(s: StatusSnapshot): void {
  status = s;
  const c = s.connection;
  const badge = $('state-badge');
  badge.textContent = STATE_LABELS[s.state];
  badge.dataset.state = s.state;
  $('mode-badge').hidden = c.mode !== 'simulation';

  if (!formTouched) {
    hostInput.value = c.configured.host;
    portInput.value = String(c.configured.port);
    tokenInput.placeholder = c.tokenConfigured && c.mode === 'real' ? '(token salvo — deixe vazio para manter)' : 'cole o token aqui';
  }

  const connState = !c.active ? 'down' : s.state === 'ERROR' ? 'error' : s.state === 'CONNECTING' ? 'wait' : 'ok';
  $('conn-dot').dataset.state = connState;
  setText(
    'conn-text',
    CONN_TEXT[s.state] ??
      `Conectado a ${c.host}:${c.port}${c.mode === 'simulation' ? ' (simulador)' : ''}${c.consecutiveFailures > 0 ? ` — ${c.consecutiveFailures} falha(s) seguida(s)` : ''}`,
  );
  setText('last-error', c.lastError ?? '—');
  setText('version', c.holyricsVersion ?? '—');
  setText(
    'permissions',
    c.tokenPermissions
      ? `${c.tokenPermissions.join(', ')}${c.missingPermissions?.length ? ` · FALTAM: ${c.missingPermissions.join(', ')}` : ''}`
      : '—',
  );
  setText('modifiers-available', c.modifiersAvailable === null ? '—' : c.modifiersAvailable ? 'sim' : 'não (sem permissão/suporte)');

  const p = s.presentation;
  setText('now-song', p?.name || 'Aguardando apresentação');
  setText('now-slide', p ? `Slide ${p.slideNumber ?? '—'} de ${p.totalSlides ?? '—'}` : '');
  setText('state', s.state);
  setText('pres-name', p ? `${p.type} · ${p.name || '(sem nome)'} · id ${p.id}` : '—');
  setText('pres-slide', p ? `${p.slideNumber ?? '?'} de ${p.totalSlides ?? '?'}` : '—');
  setText('pres-slide-type', p?.slideType ?? '—');
  setText('pres-desc', p?.slideDescription || '—');
  const m = s.modifiers;
  const flag = (v: boolean | null) => (v === null ? '?' : v ? 'LIGADO' : 'desl.');
  setText('modifiers', `${flag(m.wallpaper)} · ${flag(m.blank)} · ${flag(m.black)}`);
  setText('last-update', fmtTime(s.lastUpdateAt));
  setText('rtt', c.lastRttMs === null ? '—' : `${fmtMs(c.lastRttMs)} ms (consulta leve)`);
  setText(
    'load',
    `${s.requests.total} requisições${s.requests.perSecond !== null ? ` · ${s.requests.perSecond.toFixed(1)}/s` : ''} · intervalo ${s.pollIntervalMs} ms`,
  );
  setText('decision', `#${s.lastDisplaySeq} ${s.display.mode} — ${s.display.reason}`);

  setText('raw-text', s.rawText === null ? '—' : s.rawText === '' ? '(vazio)' : s.rawText);
  setText('shown-text', s.display.mode === 'text' ? s.display.lines.join('\n') : `(${s.display.mode === 'black' ? 'tela preta' : 'nada exibido'})`);
  renderTypographyPreview(s);
  renderGraphics(s);
  renderBridge(s);
  renderLive(s);
  renderAnimations(s);
  renderSummary(s);
  renderOutput(s);
  $('transport').hidden = !s.simulation.running;
  renderAudio(s);
  renderThemes(s);
  if (td.dialog.open) tdRenderList();
  renderBackgrounds(s);

  setText('renderers', `${s.renderers} janela(s) de projeção conectada(s)`);
  // Tolerante: servidor antigo (sem 'projection') não pode derrubar o resto da tela.
  renderLan(s.projection ?? { lan: false, urls: [] });
  ($('sim-controls') as HTMLFieldSetElement).disabled = !s.simulation.running;
  ($('sim-faults') as HTMLFieldSetElement).disabled = !s.simulation.running;
  if (s.simulation.faults) {
    for (const input of document.querySelectorAll<HTMLInputElement>('[data-fault]')) {
      const key = input.dataset.fault as keyof typeof s.simulation.faults;
      input.checked = Boolean(s.simulation.faults[key]);
    }
  }
  renderSongs(s.simulation.songs);
  const hookInput = $<HTMLInputElement>('hook-url');
  if (hookInput.value !== s.hook.url) hookInput.value = s.hook.url;
  renderMetrics(s.metrics);
}

let songsKey = '';
function renderSongs(songs: string[]): void {
  const key = songs.join('|');
  if (key === songsKey) return;
  songsKey = key;
  const box = $('sim-songs');
  box.replaceChildren(
    ...songs.map((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.dataset.sim = JSON.stringify({ action: 'present', song: i });
      return b;
    }),
  );
}

const SUMMARY_TEXT: Record<Verdict, string> = {
  ok: 'Situação geral: OK — todas as métricas medidas estão dentro da meta.',
  warn: 'Situação geral: ATENÇÃO — alguma métrica passou da meta, mas ainda é aceitável. Passe o mouse em "Atenção" para ver o motivo.',
  critical: 'Situação geral: CRÍTICO — alguma métrica está fora do aceitável. Passe o mouse em "Crítico" para ver o motivo.',
  nodata: 'Sem medições ainda. Troque alguns slides (ou use a simulação) para gerar dados.',
};

function renderVerdictSummary(verdicts: Verdict[]): void {
  const el = $('metrics-verdict');
  const overall = overallVerdict(verdicts);
  const count = (v: Verdict) => verdicts.filter((x) => x === v).length;
  el.dataset.verdict = overall;
  el.textContent =
    overall === 'nodata'
      ? SUMMARY_TEXT.nodata
      : `${SUMMARY_TEXT[overall]} (${count('ok')} OK · ${count('warn')} atenção · ${count('critical')} crítico)`;
}

function renderMetrics(metrics: MetricSummary[]): void {
  const verdicts: Verdict[] = [];
  const rows = metrics.map((m) => {
    const tr = document.createElement('tr');
    if (m.name.startsWith('sim_')) tr.className = 'is-sim';
    if (m.name === 'internal_total') tr.className = 'is-key';
    const judgement = judgeMetric(m);
    verdicts.push(judgement.verdict);
    const cells = [
      m.label,
      String(m.count),
      fmtMs(m.mean),
      fmtMs(m.median),
      fmtMs(m.p95),
      fmtMs(m.max),
      fmtMs(m.last),
      judgement.goal,
    ];
    cells.forEach((text, i) => {
      const cell = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) cell.setAttribute('scope', 'row');
      cell.textContent = text;
      tr.append(cell);
    });
    const verdictCell = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `verdict verdict--${judgement.verdict}`;
    badge.textContent = VERDICT_TEXT[judgement.verdict];
    badge.title = judgement.reason;
    verdictCell.append(badge);
    tr.append(verdictCell);
    return tr;
  });
  $('metrics').replaceChildren(...rows);
  renderVerdictSummary(verdicts);
}

// ---------- histórico ----------

function renderLogEntry(entry: LogEntry): HTMLLIElement {
  const li = document.createElement('li');
  li.dataset.level = entry.level;
  const time = document.createElement('time');
  time.textContent = fmtTime(entry.at);
  const src = document.createElement('span');
  src.className = 'log__src';
  src.textContent = entry.source;
  const msg = document.createElement('span');
  msg.textContent = entry.message;
  li.append(time, src, msg);
  return li;
}

/** Filtros do histórico (Fase 7, etapa B): por assunto, pela origem de cada evento. */
const LOG_GROUPS: Record<string, readonly string[]> = {
  telao: ['telão', 'projeção', 'fundo'],
  holyrics: ['holyrics', 'apresentação', 'simulador', 'conexão'],
  audio: ['áudio'],
};

function logVisible(entry: LogEntry): boolean {
  if (entry.level === 'debug' && !logDebug.checked) return false;
  const filter = ($('log-filter') as HTMLSelectElement).value;
  if (filter === 'problems') return entry.level === 'warn' || entry.level === 'error';
  const group = LOG_GROUPS[filter];
  return !group || group.includes(entry.source);
}

function addLog(entry: LogEntry): void {
  if (logEntries.some((e) => e.id === entry.id)) return;
  logEntries.push(entry);
  if (logEntries.length > MAX_LOG) logEntries.shift();
  if (!logVisible(entry)) return;
  logList.prepend(renderLogEntry(entry));
  while (logList.children.length > MAX_LOG) logList.lastElementChild?.remove();
}

function rerenderLog(): void {
  const visible = logEntries.filter(logVisible);
  logList.replaceChildren(...visible.reverse().map(renderLogEntry));
}

// ---------- eventos da interface ----------

form.addEventListener('input', () => (formTouched = true));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const token = tokenInput.value;
  void control('connect', { host: hostInput.value.trim(), port: Number(portInput.value), ...(token ? { token } : {}) }).then(() => {
    tokenInput.value = '';
    formTouched = false;
  });
});
$('disconnect').addEventListener('click', () => void control('disconnect'));
// ---------- Lumina Lyrics (Fase 8): monitor do telão, só dentro do app ----------
const lumina = window.luminaApp;
async function refreshAppDisplays(): Promise<void> {
  if (!lumina) return;
  const list = await lumina.listDisplays();
  const select = $('app-display-select') as HTMLSelectElement;
  select.replaceChildren(
    ...list.map((d) => {
      const o = document.createElement('option');
      o.value = String(d.id);
      o.textContent = d.label;
      return o;
    }),
  );
  const current = list.find((d) => d.projection);
  if (current) select.value = String(current.id);
  else {
    // Um monitor só: telão em janela comum (nenhum marcado).
    const o = document.createElement('option');
    o.value = '';
    o.textContent = list.length <= 1 ? 'Um monitor só — telão em janela' : 'Escolha o monitor do projetor';
    select.prepend(o);
    select.value = '';
  }
}
async function refreshAppPrefs(): Promise<void> {
  if (!lumina) return;
  const p = await lumina.getPrefs();
  if (!p) return;
  ($('app-start-min') as HTMLInputElement).checked = p.startMinimized;
  setText('app-data', `Dados do app em ${p.dataDir}. Token ${p.tokenProtected ? 'criptografado pelo Windows' : 'sem criptografia (indisponível neste Windows)'}.`);
  setText('token-hint', p.tokenProtected
    ? 'O token fica salvo só neste computador, criptografado pelo Windows, e nunca é enviado a esta página.'
    : 'O token fica salvo só neste computador e nunca é enviado a esta página.');
}
if (lumina) {
  $('app-prefs').hidden = false;
  void refreshAppPrefs();
  $('app-start-min').addEventListener('change', (e) => void lumina.setStartMinimized((e.target as HTMLInputElement).checked));
  $('app-display').hidden = false;
  $('open-projection').textContent = 'Mostrar telão';
  void refreshAppDisplays();
  lumina.onDisplaysChanged(() => void refreshAppDisplays());
  $('app-display-select').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (v) void lumina.setProjectionDisplay(Number(v)).then(() => refreshAppDisplays());
  });
}

$('open-projection').addEventListener('click', () => {
  if (web) return;
  if (lumina) {
    void lumina.showProjection();
    return;
  }
  const win = window.open('/renderer/', 'projecao', 'popup,width=1280,height=720');
  if (!win) notify('O navegador bloqueou a janela. Permita pop-ups para este endereço.', true);
});
$('sim-start').addEventListener('click', () => void control('sim/start'));
$('sim-stop').addEventListener('click', () => void control('sim/stop'));
document.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-sim]');
  if (target?.dataset.sim) void control('sim/action', JSON.parse(target.dataset.sim) as Record<string, unknown>);
});
for (const input of document.querySelectorAll<HTMLInputElement>('[data-fault]')) {
  input.addEventListener('change', () => {
    void control('sim/action', { action: 'faults', faults: { [input.dataset.fault ?? '']: input.checked } });
  });
}
$<HTMLInputElement>('fault-latency').addEventListener('change', (event) => {
  const value = Math.max(0, Number((event.target as HTMLInputElement).value) || 0);
  void control('sim/action', { action: 'faults', faults: { latencyMs: value } });
});
$('copy-hook').addEventListener('click', () => {
  void navigator.clipboard.writeText($<HTMLInputElement>('hook-url').value).then(
    () => notify('Endereço copiado.'),
    () => notify('Não foi possível copiar.', true),
  );
});
$('metrics-reset').addEventListener('click', () => void control('metrics/reset'));
$('replay-motion').addEventListener('click', () => void control('motion/replay'));
$('toggle-audio').addEventListener('click', () => {
  const on = $('toggle-audio').getAttribute('aria-pressed') === 'true';
  void control('audio/enabled', { enabled: !on });
});
$('toggle-bassline').addEventListener('click', () => {
  const on = $('toggle-bassline').getAttribute('aria-pressed') === 'true';
  void control('audio/bassline', { enabled: !on });
});
$('bass-style').addEventListener('change', (e) => {
  void control('audio/bassline', { style: (e.target as HTMLSelectElement).value });
});
$('audio-focus').addEventListener('change', (e) => {
  void control('audio/settings', { focus: (e.target as HTMLSelectElement).value });
});
$('audio-source').addEventListener('change', () => {
  const select = $('audio-source') as HTMLSelectElement;
  const label = select.selectedOptions[0]?.textContent ?? '';
  if (select.value === 'system') void control('audio/source', { kind: 'system', deviceId: 'default', label });
  else void control('audio/source', { kind: 'device', deviceId: select.value.slice('device:'.length), label });
});
for (const k of SLIDERS) {
  $(`a-${k}`).addEventListener('change', (e) => {
    void control('audio/settings', { [k]: Number((e.target as HTMLInputElement).value) });
  });
}
$('toggle-textpulse').addEventListener('click', () => {
  const on = $('toggle-textpulse').getAttribute('aria-pressed') === 'true';
  void control('audio/settings', { textPulse: { enabled: !on } });
});
$('a-textpulse').addEventListener('input', (e) => {
  setText('a-textpulse-val', `até ${(Number((e.target as HTMLInputElement).value) * 4).toFixed(1).replace('.', ',')}%`);
});
$('a-textpulse').addEventListener('change', (e) => {
  void control('audio/settings', { textPulse: { amount: Number((e.target as HTMLInputElement).value) } });
});
$('toggle-bridge').addEventListener('click', () => {
  const on = $('toggle-bridge').getAttribute('aria-pressed') === 'true';
  void control('bridge/enabled', { enabled: !on });
});
$('toggle-graphics').addEventListener('click', () => {
  // Pela escolha guardada, não pela aparência: em espera o botão aparece desligado, e clicar desliga de vez.
  const on = status?.graphics?.enabled ?? $('toggle-graphics').getAttribute('aria-pressed') === 'true';
  void control('graphics/enabled', { enabled: !on });
});
const LIVE_TOGGLES: Record<string, string> = { 'live-emergency': 'live/emergency', 'live-pause': 'live/pause', 'live-hide': 'live/hide', 'live-black': 'live/black' };
for (const [id, action] of Object.entries(LIVE_TOGGLES)) {
  $(id).addEventListener('click', () => {
    const on = $(id).getAttribute('aria-pressed') === 'true';
    void control(action, { enabled: !on });
  });
}
$('live-audio').addEventListener('click', () => {
  const on = $('live-audio').getAttribute('aria-pressed') === 'true';
  void control('audio/enabled', { enabled: !on });
});
// Prévia leve (Fase 7, etapa B): gradiente parado em vez do motor real; a escolha fica neste navegador.
function applyPreviewLite(lite: boolean): void {
  const btn = $('preview-lite');
  btn.setAttribute('aria-pressed', String(lite));
  btn.textContent = lite ? 'Prévia leve: ligada' : 'Prévia leve: desligada';
  if (web) return;
  const src = lite ? '/renderer/?preview=1&lite=1' : '/renderer/?preview=1';
  const frame = $('preview') as HTMLIFrameElement;
  if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
}
function readPreviewLite(): boolean {
  try {
    return localStorage.getItem('motor.previewLite') === '1';
  } catch {
    return false;
  }
}
applyPreviewLite(readPreviewLite());
$('preview-lite').addEventListener('click', () => {
  const lite = $('preview-lite').getAttribute('aria-pressed') !== 'true';
  try {
    localStorage.setItem('motor.previewLite', lite ? '1' : '0');
  } catch {
    // sem armazenamento: vale só até recarregar
  }
  applyPreviewLite(lite);
});
$('live-holyrics').addEventListener('click', () => {
  const handedOver = $('live-holyrics').getAttribute('aria-pressed') === 'true';
  void control('live/holyrics', { enabled: !handedOver });
});

$('toggle-emphasis').addEventListener('click', () => {
  const on = $('toggle-emphasis').getAttribute('aria-pressed') === 'true';
  void control('typography/emphasis', { enabled: !on });
});
$('metrics-export').addEventListener('click', async () => {
  if (web) { notify(localRequired); return; }
  const res = await fetch('/local/metrics');
  const data: unknown = await res.json();
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), status, ...(data as object) }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `metricas-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
logDebug.addEventListener('change', rerenderLog);
$('log-filter').addEventListener('change', rerenderLog);
$('log-export').addEventListener('click', () => {
  // Exporta o que está na tela (com o filtro escolhido), do mais antigo para o mais novo.
  const level: Record<string, string> = { debug: 'DEBUG', info: 'INFO ', warn: 'AVISO', error: 'ERRO ' };
  const lines = logEntries.filter(logVisible).map((e) => {
    const d = new Date(e.at);
    return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR')} ${level[e.level] ?? e.level} ${e.source}: ${e.message}`;
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' }));
  const now = new Date();
  a.download = `historico-motor-${now.toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('log-clear').addEventListener('click', () => {
  logEntries.length = 0;
  logList.replaceChildren();
});

// ---------- conexão com o servidor local ----------

const socket = new ReconnectingSocket(socketUrl('role=dashboard'), {
  onMessage: (message) => {
    if (message.type === 'status') render(message.status);
    else if (message.type === 'log') addLog(message.entry);
    else if (message.type === 'audio-levels') renderAudioLevels(message.levels);
  },
  onOpen: () => ($('ws-indicator').dataset.state = 'ok'),
  onClose: () => ($('ws-indicator').dataset.state = 'down'),
});
if (web) {
  tokenInput.disabled = true;
  setText('token-hint', 'Configure o token no aplicativo local.');
  void import('./web.ts').then(module => { webControl = module.controlProjection; });
} else {
  socket.start();
  void import('./local-projection-link.ts');
}
