/**
 * Configuração: config/default.json (versionado) + config/local.json (local, ignorado pelo git).
 * local.json guarda endereço/token do Holyrics e a chave do gatilho. O token nunca sai do servidor.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isEntryPresetSetting, isExitPresetSetting, normalizeAnimationControl } from '../engines/motion/presets.ts';
import type { AnimationControl, AnimationSettings, GraphicsSettings, TextTexture, TypographySettings } from '../shared/protocol.ts';
import { DEFAULT_BACKGROUND_ID, normalizeLook } from '../engines/graphics/backgrounds.ts';
import { normalizeAudio, type AudioSettings } from '../engines/audio/settings.ts';
import { FONT_STACKS } from '../engines/themes/fonts.ts';

export interface AppConfig {
  server: { host: string; port: number };
  holyrics: {
    host: string;
    port: number;
    token: string;
    pollIntervalMs: number;
    requestTimeoutMs: number;
    maxBackoffMs: number;
    failureThreshold: number;
    pollModifiers: boolean;
    modifiersEveryNTicks: number;
    fullRefreshMs: number;
    /** Ponte automática do telão (ver docs/decisions/ponte-holyrics.md). */
    screenBridge: { enabled: boolean; unhideDelayMs: number; retryMs: number };
  };
  display: {
    staleClearMs: number;
    heartbeatMs: number;
    reanimateIdenticalText: boolean;
    animation: AnimationSettings;
    /** Gerenciamento de animações (Fase 7, etapa D): escolhas do operador por cima do tema. */
    animationControl: AnimationControl;
    typography: TypographySettings;
    graphics: GraphicsSettings;
  };
  simulator: { port: number };
  hook: { key: string };
  projection: { lan: boolean };
  /** Áudio reativo (Fase 5). */
  audio: AudioSettings;
  /** Tema escolhido (Fase 6). id vazio = sem tema; `fundo` = fundo trocado por cima do tema (null = o do tema). */
  theme: { id: string; fundo: string | null };
}

type Json = Record<string, unknown>;

function isRecord(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(base: Json, over: Json): Json {
  const out: Json = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isRecord(v) && isRecord(base[k]) ? deepMerge(base[k] as Json, v) : v;
  }
  return out;
}

function readJson(path: string): Json {
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${path}: o conteúdo deve ser um objeto JSON.`);
  return parsed;
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Número fracionário (sem arredondar), limitado a [min, max]. */
function normalizeTexture(raw: unknown): TextTexture {
  const t = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const blend = t.blend === 'multiply' || t.blend === 'soft-light' ? t.blend : 'overlay';
  return { grain: frac(t.grain, 0, 0, 1), rough: frac(t.rough, 0, 0, 1), blend };
}

function frac(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Lista de palavras da configuração: só textos curtos, no máximo 200. */
function words(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && x.length <= 40)
    .slice(0, 200);
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function normalizeConfig(raw: Json): AppConfig {
  const s = (raw.server ?? {}) as Json;
  const h = (raw.holyrics ?? {}) as Json;
  const d = (raw.display ?? {}) as Json;
  const a = (d.animation ?? {}) as Json;
  const ty = (d.typography ?? {}) as Json;
  const gr = (d.graphics ?? {}) as Json;
  const sim = (raw.simulator ?? {}) as Json;
  const sb = (h.screenBridge ?? {}) as Json;
  const hook = (raw.hook ?? {}) as Json;
  const proj = (raw.projection ?? {}) as Json;
  const th = (raw.theme ?? {}) as Json;
  return {
    // Porta 0 = porta livre escolhida pelo sistema (usado nos testes).
    server: { host: str(s.host, '127.0.0.1'), port: num(s.port, 4777, 0, 65535) },
    holyrics: {
      host: str(h.host, '127.0.0.1'),
      port: num(h.port, 8091, 1, 65535),
      token: str(h.token, ''),
      pollIntervalMs: num(h.pollIntervalMs, 50, 20, 5000),
      requestTimeoutMs: num(h.requestTimeoutMs, 800, 100, 10000),
      maxBackoffMs: num(h.maxBackoffMs, 3000, 200, 60000),
      failureThreshold: num(h.failureThreshold, 3, 1, 50),
      pollModifiers: bool(h.pollModifiers, true),
      modifiersEveryNTicks: num(h.modifiersEveryNTicks, 2, 1, 100),
      fullRefreshMs: num(h.fullRefreshMs, 5000, 500, 600000),
      screenBridge: {
        enabled: bool(sb.enabled, false),
        unhideDelayMs: num(sb.unhideDelayMs, 500, 0, 10000),
        retryMs: num(sb.retryMs, 3000, 500, 60000),
      },
    },
    display: {
      staleClearMs: num(d.staleClearMs, 6000, 500, 600000),
      heartbeatMs: num(d.heartbeatMs, 1000, 200, 10000),
      reanimateIdenticalText: bool(d.reanimateIdenticalText, false),
      animation: {
        durationMs: num(a.durationMs, 450, 0, 5000),
        staggerMs: num(a.staggerMs, 60, 0, 1000),
        exitMs: num(a.exitMs, 160, 0, 2000),
        preset: isEntryPresetSetting(str(a.preset, '')) ? str(a.preset, '') : 'auto',
        granularity: a.granularity === 'line' || a.granularity === 'char' ? a.granularity : 'word',
        wordStaggerMs: num(a.wordStaggerMs, 35, 0, 1000),
        charStaggerMs: num(a.charStaggerMs, 18, 0, 1000),
        maxSpreadMs: num(a.maxSpreadMs, 900, 0, 5000),
        exitPreset: isExitPresetSetting(str(a.exitPreset, '')) ? str(a.exitPreset, '') : 'match',
        transition: a.transition === 'sequential' ? 'sequential' : 'overlap',
        overlap: frac(a.overlap, 1, 0, 1),
        intensity: frac(a.intensity, 1, 0, 2),
        varyByLength: bool(a.varyByLength, true),
      },
      animationControl: normalizeAnimationControl(d.animationControl),
      typography: {
        lineBreaks: ty.lineBreaks === 'keep' ? 'keep' : 'auto',
        emphasis: bool(ty.emphasis, false),
        maxEmphasis: num(ty.maxEmphasis, 2, 0, 3),
        minScore: num(ty.minScore, 6, 0, 100),
        targetChars: num(ty.targetChars, 24, 8, 80),
        alwaysEmphasize: words(ty.alwaysEmphasize),
        neverEmphasize: words(ty.neverEmphasize),
        extraLayouts: words(ty.extraLayouts).filter((x) => x === 'asymmetric' || x === 'blocks'),
        fontFamily: typeof ty.fontFamily === 'string' && ty.fontFamily in FONT_STACKS ? ty.fontFamily : 'sistema',
        fontWeight: Math.round(num(ty.fontWeight, 600, 300, 900) / 100) * 100,
        textColor: typeof ty.textColor === 'string' && /^#[0-9a-f]{6}$/i.test(ty.textColor) ? ty.textColor.toLowerCase() : '#ffffff',
        fontScale: frac(ty.fontScale, 1, 0.8, 1.3),
        letterSpacing: frac(ty.letterSpacing, 0, -0.02, 0.15),
        texture: normalizeTexture(ty.texture),
      },
      graphics: {
        enabled: bool(gr.enabled, false),
        background: typeof gr.background === 'string' && /^[a-z0-9-]{1,40}$/.test(gr.background) ? gr.background : DEFAULT_BACKGROUND_ID,
        quality: gr.quality === 'high' || gr.quality === 'medium' || gr.quality === 'low' ? gr.quality : 'auto',
        speed: frac(gr.speed, 1, 0, 2),
        scrim: frac(gr.scrim, 0.5, 0, 1),
        // Aparência (cores, luz, partículas, camadas): preenchida pelo fundo escolhido
        // (themes/fundos.json) quando o servidor sobe.
        ...normalizeLook(gr),
      },
    },
    simulator: { port: num(sim.port, 18091, 0, 65535) },
    hook: { key: str(hook.key, '') },
    projection: { lan: bool(proj.lan, false) },
    audio: normalizeAudio(raw.audio),
    theme: {
      id: typeof th.id === 'string' && /^[a-z0-9-]{0,40}$/.test(th.id) ? th.id : '',
      fundo: typeof th.fundo === 'string' && /^[a-z0-9-]{1,40}$/.test(th.fundo) ? th.fundo : null,
    },
  };
}

/**
 * Proteção do token (Fase 8, 11.4: "não armazenar credenciais em texto aberto"). No app Lumina Lyrics
 * é o próprio Windows que criptografa (preso ao usuário do Windows). Sem ela (modo navegador), o
 * token fica como antes.
 */
export interface SecretCodec {
  encrypt(plain: string): string;
  decrypt(sealed: string): string;
}

export class ConfigStore {
  readonly dir: string;
  config: AppConfig;
  private readonly secrets: SecretCodec | null;
  /** Avisos para o registro (ex.: token criptografado por outro usuário do Windows). */
  readonly notes: string[] = [];

  /**
   * `dir` = onde fica o local.json (dados do operador). `defaultsDir` = onde fica o default.json
   * (vem com o programa; no app instalado, os dois lugares são diferentes — Fase 8).
   */
  constructor(dir: string, overrides: Json = {}, defaultsDir: string = dir, secrets: SecretCodec | null = null) {
    this.dir = dir;
    this.secrets = secrets;
    const local = readJson(join(dir, 'local.json'));
    const h = isRecord(local.holyrics) ? (local.holyrics as Json) : {};
    let plainTokenOnDisk = false;
    if (secrets) {
      if (typeof h.tokenEnc === 'string' && h.tokenEnc) {
        try {
          h.token = secrets.decrypt(h.tokenEnc);
        } catch {
          // Criptografado em outro usuário/computador: não dá para ler. Pede de novo no painel.
          h.token = '';
          this.notes.push('O token salvo foi criptografado em outro usuário do Windows: digite o token de novo no painel.');
        }
      } else if (typeof h.token === 'string' && h.token) {
        plainTokenOnDisk = true;
      }
    }
    const merged = deepMerge(deepMerge(readJson(join(defaultsDir, 'default.json')), local), overrides);
    this.config = normalizeConfig(merged);
    if (!this.config.hook.key) this.config.hook.key = randomBytes(16).toString('hex');
    // Primeira abertura no app com token em texto: grava já criptografado (e apaga o texto).
    if (plainTokenOnDisk || !local.hook || !isRecord(local.hook) || !(local.hook as Json).key) this.persistLocal();
    if (plainTokenOnDisk) this.notes.push('Token do Holyrics agora guardado criptografado pelo Windows.');
  }

  /** Grava somente os campos locais (endereço, token, chave do gatilho, ponte, destaque, fundo e áudio reativo). */
  persistLocal(): void {
    const path = join(this.dir, 'local.json');
    let current: Json = {};
    try {
      current = readJson(path);
    } catch {
      current = {};
    }
    const next = deepMerge(current, {
      holyrics: {
        host: this.config.holyrics.host,
        port: this.config.holyrics.port,
        token: this.config.holyrics.token,
        screenBridge: { enabled: this.config.holyrics.screenBridge.enabled },
      },
      hook: { key: this.config.hook.key },
      display: {
        typography: { emphasis: this.config.display.typography.emphasis },
        animationControl: this.config.display.animationControl,
        graphics: { enabled: this.config.display.graphics.enabled, background: this.config.display.graphics.background },
      },
      // Áudio reativo: todas as escolhas do operador (fonte, sensibilidade, linha bass...).
      audio: this.config.audio,
      theme: this.config.theme,
    });
    if (this.secrets) {
      // Nunca o token em texto: só a versão criptografada (vazia = sem token).
      const hol = next.holyrics as Json;
      const token = this.config.holyrics.token;
      delete hol.token;
      if (token) hol.tokenEnc = this.secrets.encrypt(token);
      else delete hol.tokenEnc;
    }
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, path);
  }
}

export function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}
