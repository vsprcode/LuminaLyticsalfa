/**
 * Biblioteca de presets de movimento (Fase 2).
 *
 * Funções puras: devolvem só as propriedades que o GSAP deve aplicar. Não tocam no DOM,
 * então são testáveis sem navegador. Presets com filtro CSS (blur) são marcados como
 * `heavy` e ficam fora da rotação automática, por custarem mais para a renderização.
 */

import type { AnimationControl, AnimationSettings } from '../../shared/protocol.ts';

export type MotionVars = Record<string, string | number>;

export interface MotionPreset {
  name: string;
  /** Propriedades iniciais, aplicadas antes da entrada. */
  from: MotionVars;
  /** Propriedades finais, com o easing. */
  to: MotionVars;
  heavy: boolean;
}

export const ENTRY_PRESET_NAMES = [
  'slide-up',
  'slide-down',
  'slide-left',
  'slide-right',
  'fade',
  'scale-in',
  'zoom-in',
  'mask-reveal',
  'tracking-in',
  'blur-reveal',
] as const;
export type EntryPresetName = (typeof ENTRY_PRESET_NAMES)[number];

export const EXIT_PRESET_NAMES = [
  'fade-out',
  'slide-out',
  'slide-out-down',
  'slide-out-left',
  'slide-out-right',
  'scale-out',
  'blur-out',
  'dissolve',
] as const;
export type ExitPresetName = (typeof EXIT_PRESET_NAMES)[number];

export const TRANSITIONS = ['overlap', 'sequential'] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** Preset usado hoje na projeção. Mantém o visual da Fase 1. */
export const DEFAULT_ENTRY_PRESET: EntryPresetName = 'slide-up';
export const DEFAULT_EXIT_PRESET: ExitPresetName = 'fade-out';

/** Pool da rotação automática: sem os presets pesados (blur). */
export const AUTO_ENTRY_POOL: readonly EntryPresetName[] = [
  'slide-up',
  'slide-down',
  'slide-left',
  'slide-right',
  'fade',
  'scale-in',
  'zoom-in',
  'mask-reveal',
];

/** Presets pesados (filtro CSS ou espaçamento que muda o layout a cada quadro): "Evitar efeitos pesados". */
export const HEAVY_ENTRY_PRESETS: readonly EntryPresetName[] = ['tracking-in', 'blur-reveal'];
export const HEAVY_EXIT_PRESETS: readonly ExitPresetName[] = ['blur-out'];

/**
 * Saída coerente com a entrada ("empurrão"): a letra antiga sai no mesmo sentido
 * em que a nova se move. Ex.: a nova sobe (slide-up) → a antiga sai por cima (slide-out).
 */
const MATCHED_EXIT: Record<EntryPresetName, ExitPresetName> = {
  'slide-up': 'slide-out',
  'slide-down': 'slide-out-down',
  'slide-left': 'slide-out-left',
  'slide-right': 'slide-out-right',
  fade: 'fade-out',
  'scale-in': 'scale-out',
  'zoom-in': 'scale-out',
  'mask-reveal': 'fade-out',
  'tracking-in': 'fade-out',
  'blur-reveal': 'blur-out',
};

function make(name: string, from: MotionVars, to: MotionVars, heavy = false): MotionPreset {
  return { name, from, to, heavy };
}

/** Negativo sem produzir -0 (que o teste e o GSAP tratariam como valor diferente de 0). */
function neg(n: number): number {
  return n === 0 ? 0 : -n;
}

/** Arredonda para evitar valores como 0.9200000001 nas propriedades. */
function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Preset de entrada. `rise` é o deslocamento em pixels (0 quando o sistema pede movimento reduzido).
 * `intensity` (0 a 2, padrão 1) amplia ou suaviza deslocamento, escala, desfoque e espaçamento;
 * com 0, só a opacidade muda.
 */
export function entryPreset(name: string, rise: number, intensity = 1): MotionPreset {
  const k = Math.max(0, intensity);
  rise = Math.round(rise * k);
  switch (name) {
    case 'slide-up':
      return make(name, { autoAlpha: 0, y: rise }, { autoAlpha: 1, y: 0, ease: 'power2.out' });
    case 'slide-down':
      return make(name, { autoAlpha: 0, y: neg(rise) }, { autoAlpha: 1, y: 0, ease: 'power2.out' });
    case 'slide-left':
      return make(name, { autoAlpha: 0, x: rise }, { autoAlpha: 1, x: 0, ease: 'power2.out' });
    case 'slide-right':
      return make(name, { autoAlpha: 0, x: neg(rise) }, { autoAlpha: 1, x: 0, ease: 'power2.out' });
    case 'fade':
      return make(name, { autoAlpha: 0 }, { autoAlpha: 1, ease: 'power1.out' });
    case 'scale-in':
      return make(name, { autoAlpha: 0, scale: round3(1 - 0.08 * k) }, { autoAlpha: 1, scale: 1, ease: 'power2.out' });
    case 'zoom-in':
      return make(name, { autoAlpha: 0, scale: round3(Math.max(0.1, 1 - 0.3 * k)) }, { autoAlpha: 1, scale: 1, ease: 'power3.out' });
    case 'mask-reveal':
      // Descobre da esquerda para a direita. clip-path não muda o layout.
      return make(
        name,
        { autoAlpha: 0, clipPath: 'inset(0% 100% 0% 0%)' },
        { autoAlpha: 1, clipPath: 'inset(0% 0% 0% 0%)', ease: 'power2.inOut' },
      );
    case 'tracking-in':
      // Transição tipográfica: o espaçamento entre letras se abre até o normal.
      // Começa mais apertado (nunca mais largo) para não estourar a área segura.
      // Muda o layout a cada quadro: pesado, fora da rotação automática.
      return make(
        name,
        { autoAlpha: 0, letterSpacing: `${round3(-0.08 * k)}em` },
        { autoAlpha: 1, letterSpacing: '0em', ease: 'power2.out' },
        true,
      );
    case 'blur-reveal':
      return make(
        name,
        { autoAlpha: 0, filter: `blur(${round3(12 * k)}px)` },
        { autoAlpha: 1, filter: 'blur(0px)', ease: 'power2.out' },
        true,
      );
    default:
      throw new Error(`Preset de entrada desconhecido: ${name}`);
  }
}

/** Preset de saída. Não tem `from`: a saída parte do estado atual. */
export function exitPreset(name: string, rise: number, intensity = 1): MotionPreset {
  const k = Math.max(0, intensity);
  rise = Math.round(rise * k);
  switch (name) {
    case 'fade-out':
      return make(name, {}, { autoAlpha: 0, ease: 'power1.out' });
    case 'slide-out':
      return make(name, {}, { autoAlpha: 0, y: neg(rise), ease: 'power2.in' });
    case 'slide-out-down':
      return make(name, {}, { autoAlpha: 0, y: rise, ease: 'power2.in' });
    case 'slide-out-left':
      return make(name, {}, { autoAlpha: 0, x: neg(rise), ease: 'power2.in' });
    case 'slide-out-right':
      return make(name, {}, { autoAlpha: 0, x: rise, ease: 'power2.in' });
    case 'scale-out':
      return make(name, {}, { autoAlpha: 0, scale: round3(1 + 0.08 * k), ease: 'power2.in' });
    case 'blur-out':
      return make(name, {}, { autoAlpha: 0, filter: `blur(${round3(12 * k)}px)`, ease: 'power2.in' }, true);
    case 'dissolve':
      return make(name, {}, { autoAlpha: 0, ease: 'sine.inOut' });
    default:
      throw new Error(`Preset de saída desconhecido: ${name}`);
  }
}

/**
 * Escolhe o próximo preset da rotação automática, sem repetir o anterior.
 * A escolha depende só do número de palavras e linhas, então é previsível e testável.
 */
export function chooseEntryPreset(
  previous: string | null,
  shape: { lines: number; words: number },
  pool: readonly EntryPresetName[] = AUTO_ENTRY_POOL,
): EntryPresetName {
  if (pool.length === 0) throw new Error('Pool de presets vazio');
  let index = (shape.words * 31 + shape.lines * 7) % pool.length;
  if (pool[index] === previous && pool.length > 1) index = (index + 1) % pool.length;
  return pool[index] as EntryPresetName;
}

/** Valor aceito na configuração: um nome de preset de entrada ou "auto" (rotação automática). */
export function isEntryPresetSetting(value: string): boolean {
  return value === 'auto' || (ENTRY_PRESET_NAMES as readonly string[]).includes(value);
}

/** Resolve a configuração para o preset desta troca de slide. Valor inválido cai no padrão. */
export function resolveEntryPreset(
  setting: string,
  previous: string | null,
  shape: { lines: number; words: number },
  /** Animações que entram no sorteio (Fase 7, etapa D); vazio ou ausente = a lista padrão. */
  pool?: readonly string[],
): EntryPresetName {
  if (setting === 'auto') {
    const valid = (pool ?? []).filter((p): p is EntryPresetName => (ENTRY_PRESET_NAMES as readonly string[]).includes(p));
    return chooseEntryPreset(previous, shape, valid.length > 0 ? valid : AUTO_ENTRY_POOL);
  }
  if ((ENTRY_PRESET_NAMES as readonly string[]).includes(setting)) return setting as EntryPresetName;
  return DEFAULT_ENTRY_PRESET;
}

/** Valor aceito na configuração: um nome de preset de saída ou "match" (acompanha a entrada). */
export function isExitPresetSetting(value: string): boolean {
  return value === 'match' || (EXIT_PRESET_NAMES as readonly string[]).includes(value);
}

export function matchExitPreset(entry: string): ExitPresetName {
  return MATCHED_EXIT[entry as EntryPresetName] ?? DEFAULT_EXIT_PRESET;
}

/** Resolve a saída da letra antiga. `entry` é o preset da letra nova (null em tela vazia). */
export function resolveExitPreset(setting: string, entry: string | null): ExitPresetName {
  if (setting === 'match') return entry ? matchExitPreset(entry) : DEFAULT_EXIT_PRESET;
  if ((EXIT_PRESET_NAMES as readonly string[]).includes(setting)) return setting as ExitPresetName;
  return DEFAULT_EXIT_PRESET;
}

// ---------- Gerenciamento de animações (Fase 7, etapa D — 10.2) ----------
// Escolhas do operador que valem por cima do tema. Funções puras (testáveis).


export const DEFAULT_ANIMATION_CONTROL: AnimationControl = {
  entry: 'tema',
  speed: 1,
  intensity: 1,
  rotation: 'verso',
  pool: [...AUTO_ENTRY_POOL],
  animate: true,
  avoidHeavy: false,
};

const clampNum = (v: unknown, fallback: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

export function normalizeAnimationControl(raw: unknown, base: AnimationControl = DEFAULT_ANIMATION_CONTROL): AnimationControl {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const entry = typeof r.entry === 'string' && (r.entry === 'tema' || isEntryPresetSetting(r.entry)) ? r.entry : base.entry;
  let pool = base.pool;
  if (Array.isArray(r.pool)) {
    pool = [...new Set(r.pool.filter((p): p is string => typeof p === 'string' && (ENTRY_PRESET_NAMES as readonly string[]).includes(p)))];
  }
  return {
    entry,
    speed: clampNum(r.speed, base.speed, 0.5, 2),
    intensity: clampNum(r.intensity, base.intensity, 0, 2),
    rotation: r.rotation === 'verso' || r.rotation === 'musica' ? r.rotation : base.rotation,
    pool,
    animate: typeof r.animate === 'boolean' ? r.animate : base.animate,
    avoidHeavy: typeof r.avoidHeavy === 'boolean' ? r.avoidHeavy : base.avoidHeavy,
  };
}

/** Lista efetiva do sorteio (sem as pesadas, se pedido). Vazia = cai na lista padrão. */
export function effectivePool(c: AnimationControl): string[] {
  const pool = c.avoidHeavy ? c.pool.filter((p) => !(HEAVY_ENTRY_PRESETS as readonly string[]).includes(p)) : c.pool;
  if (pool.length > 0) return pool;
  return AUTO_ENTRY_POOL.filter((p) => !c.avoidHeavy || !(HEAVY_ENTRY_PRESETS as readonly string[]).includes(p));
}

/** Sorteia a animação de uma música nova (sem repetir a da música anterior, se der). */
export function pickSongPreset(pool: readonly string[], previous: string | null, random: () => number = Math.random): string {
  const options = pool.length > 1 ? pool.filter((p) => p !== previous) : pool;
  const list = options.length > 0 ? options : [...AUTO_ENTRY_POOL];
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}

/**
 * Animação que vai para o telão: a do tema com as escolhas do operador por cima.
 * `songPreset` = animação sorteada para a música atual (rotação "a cada música").
 */
export function applyAnimationControl(theme: AnimationSettings, c: AnimationControl, songPreset: string | null): AnimationSettings {
  const speed = clampNum(c.speed, 1, 0.5, 2);
  const ms = (v: number) => Math.round(v / speed);
  let preset = c.entry === 'tema' ? theme.preset : c.entry;
  if (c.avoidHeavy && (HEAVY_ENTRY_PRESETS as readonly string[]).includes(preset)) preset = 'fade';
  if (preset === 'auto' && c.rotation === 'musica' && songPreset) preset = songPreset;
  let exitPreset = theme.exitPreset;
  if (c.avoidHeavy && (HEAVY_EXIT_PRESETS as readonly string[]).includes(exitPreset)) exitPreset = 'fade-out';
  return {
    ...theme,
    preset,
    exitPreset,
    durationMs: ms(theme.durationMs),
    staggerMs: ms(theme.staggerMs),
    exitMs: ms(theme.exitMs),
    wordStaggerMs: ms(theme.wordStaggerMs),
    charStaggerMs: ms(theme.charStaggerMs),
    maxSpreadMs: ms(theme.maxSpreadMs),
    intensity: clampNum(theme.intensity * c.intensity, 1, 0, 2),
    autoPool: effectivePool(c),
    enabled: c.animate,
  };
}
