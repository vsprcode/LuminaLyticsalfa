/**
 * Motor de temas (Fase 6, seções 9.1 e 9.3 do prompt mestre): formato e validação.
 *
 * Um tema muda a aparência inteira — paleta, tipografia, fundo, iluminação, partículas, animações,
 * transições, layouts, intensidade gráfica e comportamento audiorreativo — sem mexer nos motores.
 * Arquivo JSON com `schemaVersion` (formato) e `version` (revisão do próprio tema).
 * A validação devolve a lista exata do que está errado ("caminho: problema"); nada inválido é aplicado.
 */
import { BASS_STYLES, type AudioFocus, type BassStyle } from '../audio/settings.ts';
import { normalizeLook, type BackgroundLook } from '../graphics/backgrounds.ts';
import { ENTRY_PRESET_NAMES, EXIT_PRESET_NAMES } from '../motion/presets.ts';
import { FONT_KEYS, type FontKey } from './fonts.ts';
import type { TextTexture } from '../../shared/protocol.ts';

export const THEME_SCHEMA_VERSION = 1;

export interface ThemeDefinition {
  schemaVersion: 1;
  id: string;
  name: string;
  /** Revisão do tema (sobe a cada edição). */
  version: number;
  description: string;
  colors: { background: string; primary: string; secondary: string; text: string; accent: string };
  typography: {
    fontFamily: FontKey;
    fontWeight: number;
    fontScale: number;
    letterSpacing: number;
    lineBreaks: 'auto' | 'keep';
    layouts: ('asymmetric' | 'blocks')[];
    texture: TextTexture;
  };
  motion: {
    entry: string;
    granularity: 'line' | 'word' | 'char';
    exit: string;
    transition: 'overlap' | 'sequential';
    /** Força dos efeitos de entrada/saída, 0 a 2. */
    intensity: number;
    /** Velocidade das animações da letra, 0,5 a 2 (2 = duas vezes mais rápido). */
    speed: number;
  };
  graphics: {
    /** Fundo de partida (id de themes/fundos.json); o resto ajusta por cima. */
    background: string;
    /** Intensidade gráfica geral, 0 a 1,5 (luz, partículas, bloom, brilho do destaque, textura). */
    intensity: number;
    /** Ajustes por cima do fundo de partida (mesmos campos de themes/fundos.json). */
    look: Partial<Record<keyof BackgroundLook, unknown>>;
  };
  audio: {
    focus: AudioFocus;
    intensity: number;
    bass: { style: BassStyle; color: string; y: number };
  };
}

export interface ValidationResult {
  ok: boolean;
  theme: ThemeDefinition | null;
  errors: string[];
}

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9-]{1,40}$/;
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** Valida e completa um tema. Campos opcionais ausentes recebem o padrão; campos presentes e errados viram erro. */
export function validateTheme(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, theme: null, errors: ['o tema precisa ser um objeto JSON { ... }'] };
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
  const section = (key: string): Json => {
    const v = raw[key];
    if (v === undefined) return {};
    if (!isObj(v)) {
      err(key, 'precisa ser um objeto { ... }');
      return {};
    }
    return v;
  };
  const str = (o: Json, path: string, key: string, fallback: string, test: (s: string) => boolean, rule: string): string => {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !test(v)) {
      err(`${path}.${key}`, rule);
      return fallback;
    }
    return v;
  };
  const num = (o: Json, path: string, key: string, fallback: number, lo: number, hi: number, int = false): number => {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) {
      err(`${path}.${key}`, `precisa ser um número${int ? ' inteiro' : ''} entre ${lo} e ${hi}`);
      return fallback;
    }
    return v;
  };
  const oneOf = <T extends string>(o: Json, path: string, key: string, fallback: T, list: readonly string[]): T => {
    const v = o[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !list.includes(v)) {
      err(`${path}.${key}`, `precisa ser um de: ${list.join(', ')}`);
      return fallback;
    }
    return v as T;
  };
  const color = (o: Json, path: string, key: string, fallback: string) =>
    str(o, path, key, fallback, (s) => HEX.test(s), 'precisa ser uma cor "#rrggbb"').toLowerCase();

  // Versão do formato
  if (raw.schemaVersion === undefined) err('schemaVersion', `obrigatório (use ${THEME_SCHEMA_VERSION})`);
  else if (raw.schemaVersion !== THEME_SCHEMA_VERSION) {
    err('schemaVersion', `versão ${String(raw.schemaVersion)} não suportada; este motor lê a versão ${THEME_SCHEMA_VERSION}`);
  }
  const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : (err('id', 'obrigatório: letras minúsculas, números e hífen (até 40)'), '');
  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0 && raw.name.length <= 40
      ? raw.name.trim()
      : (err('name', 'obrigatório: texto de até 40 caracteres'), '');
  const version = num(raw, 'tema', 'version', 1, 1, 100000, true);
  const description = raw.description === undefined ? '' : typeof raw.description === 'string' ? raw.description.slice(0, 200) : (err('description', 'precisa ser texto'), '');

  const c = section('colors');
  const colors = {
    background: color(c, 'colors', 'background', '#080b19'),
    primary: color(c, 'colors', 'primary', '#5865d8'),
    secondary: color(c, 'colors', 'secondary', '#873bc4'),
    text: color(c, 'colors', 'text', '#ffffff'),
    accent: color(c, 'colors', 'accent', '#ffffff'),
  };

  const t = section('typography');
  let layouts: ('asymmetric' | 'blocks')[] = [];
  if (t.layouts !== undefined) {
    if (!Array.isArray(t.layouts) || t.layouts.some((x) => x !== 'asymmetric' && x !== 'blocks')) {
      err('typography.layouts', 'precisa ser uma lista com "asymmetric" e/ou "blocks"');
    } else layouts = [...new Set(t.layouts as ('asymmetric' | 'blocks')[])];
  }
  const fontWeight = num(t, 'typography', 'fontWeight', 600, 300, 900);
  const txRaw = isObj(t.texture) ? t.texture : {};
  const typography = {
    fontFamily: oneOf<FontKey>(t, 'typography', 'fontFamily', 'sistema', FONT_KEYS),
    fontWeight: Math.round(fontWeight / 100) * 100,
    fontScale: num(t, 'typography', 'fontScale', 1, 0.8, 1.3),
    letterSpacing: num(t, 'typography', 'letterSpacing', 0, -0.02, 0.15),
    lineBreaks: oneOf<'auto' | 'keep'>(t, 'typography', 'lineBreaks', 'auto', ['auto', 'keep']),
    layouts,
    texture: {
      grain: num(txRaw, 'typography.texture', 'grain', 0, 0, 1),
      rough: num(txRaw, 'typography.texture', 'rough', 0, 0, 1),
      blend: oneOf<'overlay' | 'multiply' | 'soft-light'>(txRaw, 'typography.texture', 'blend', 'overlay', ['overlay', 'multiply', 'soft-light']),
    },
  };

  const m = section('motion');
  const motion = {
    entry: oneOf(m, 'motion', 'entry', 'auto', ['auto', ...ENTRY_PRESET_NAMES]),
    granularity: oneOf<'line' | 'word' | 'char'>(m, 'motion', 'granularity', 'word', ['line', 'word', 'char']),
    exit: oneOf(m, 'motion', 'exit', 'match', ['match', ...EXIT_PRESET_NAMES]),
    transition: oneOf<'overlap' | 'sequential'>(m, 'motion', 'transition', 'overlap', ['overlap', 'sequential']),
    intensity: num(m, 'motion', 'intensity', 1, 0, 2),
    speed: num(m, 'motion', 'speed', 1, 0.5, 2),
  };

  const g = section('graphics');
  const look = g.look === undefined ? {} : isObj(g.look) ? g.look : (err('graphics.look', 'precisa ser um objeto { ... }'), {});
  const LOOK_KEYS = ['aurora', 'palette', 'surface', 'lighting', 'particles', 'decor', 'highlight', 'layers', 'transition', 'image'];
  for (const k of Object.keys(look)) if (!LOOK_KEYS.includes(k)) err(`graphics.look.${k}`, `campo desconhecido (use: ${LOOK_KEYS.join(', ')})`);
  const graphics = {
    background: str(g, 'graphics', 'background', 'violeta', (s) => ID.test(s), 'precisa ser o id de um fundo (ex.: "violeta")'),
    intensity: num(g, 'graphics', 'intensity', 1, 0, 1.5),
    look: look as ThemeDefinition['graphics']['look'],
  };

  const a = section('audio');
  const bassRaw = a.bass === undefined ? {} : isObj(a.bass) ? a.bass : (err('audio.bass', 'precisa ser um objeto { ... }'), {});
  const audio = {
    focus: oneOf<AudioFocus>(a, 'audio', 'focus', 'bateria', ['bateria', 'baixo', 'guitarra']),
    intensity: num(a, 'audio', 'intensity', 1, 0, 2),
    bass: {
      style: oneOf<BassStyle>(bassRaw, 'audio.bass', 'style', 'linha', BASS_STYLES),
      color: color(bassRaw, 'audio.bass', 'color', colors.accent),
      y: num(bassRaw, 'audio.bass', 'y', 0.2, 0.05, 0.95),
    },
  };

  const known = new Set(['schemaVersion', 'id', 'name', 'version', 'description', 'colors', 'typography', 'motion', 'graphics', 'audio']);
  for (const k of Object.keys(raw)) if (!known.has(k)) err(k, 'campo desconhecido');

  if (errors.length > 0) return { ok: false, theme: null, errors };
  return {
    ok: true,
    errors: [],
    theme: { schemaVersion: 1, id, name, version, description, colors, typography, motion, graphics, audio },
  };
}

/** Aparência do fundo resultante do tema: fundo de partida + ajustes + cores do tema + intensidade gráfica. */
export function themeLook(theme: ThemeDefinition, base: BackgroundLook): BackgroundLook {
  const merged = normalizeLook(
    { ...theme.graphics.look, palette: { background: theme.colors.background, primary: theme.colors.primary, secondary: theme.colors.secondary } },
    base,
  );
  return scaleLook(merged, theme.graphics.intensity);
}

/** Intensidade gráfica: escala luz, bloom, partículas, textura e o brilho do destaque (sempre dentro dos limites). */
export function scaleLook(look: BackgroundLook, k: number): BackgroundLook {
  const i = Math.min(1.5, Math.max(0, k));
  if (i === 1) return look;
  const L = look.lighting;
  return normalizeLook(
    {
      lighting: {
        ...L,
        ambient: L.ambient * i,
        radial: L.radial * i,
        rays: L.rays * i,
        pulse: L.pulse * i,
        reactive: L.reactive * i,
        bloom: L.bloom * i,
      },
      particles: { ...look.particles, opacity: look.particles.opacity * Math.min(i, 1), density: look.particles.density * i, floorGlow: look.particles.floorGlow * i },
      surface: { ...look.surface, textureAmount: look.surface.textureAmount * i },
      highlight: { ...look.highlight, glow: look.highlight.glow * i },
      decor: { ...look.decor, line: look.decor.line * Math.min(i, 1), frame: look.decor.frame * Math.min(i, 1) },
    },
    look,
  );
}
