/**
 * Catálogo de fundos do telão (seletor de fundos — antecipação das Fases 6 e 7, aprovada em 01/12/2026).
 *
 * Cada fundo descreve as camadas da seção 7.5 (layers.ts): fundo (cores, "aurora", superfície),
 * iluminação, partículas, elementos decorativos e efeitos de destaque, e como ele entra (transição).
 * O catálogo fica em `themes/fundos.json`; se o arquivo faltar ou estiver inválido, valem os
 * fundos embutidos abaixo. Campos ausentes num fundo = desligados (o visual aprovado não muda).
 */
import { normalizeDecor, NO_DECOR, type DecorSettings } from './decor.ts';
import { normalizeLayers, DEFAULT_LAYERS, type LayerToggles } from './layers.ts';
import { normalizeLighting, NO_LIGHTING, type LightingSettings } from './lighting.ts';
import { DEFAULT_PALETTE, isHexColor, type Palette } from './palette.ts';
import { DEFAULT_PARTICLES, type ParticleSettings } from './particles.ts';

/** Camada 1 além das cores (seção 7.1): texturas, movimento de câmera, desfoque controlado. */
export interface SurfaceSettings {
  texture: 'none' | 'grain' | 'nevoa';
  textureAmount: number;
  /** Movimento de câmera: deriva e zoom lentos, 0 a 1. */
  camera: number;
  /** Desfoque controlado do fundo, 0 a 1. */
  blur: number;
}

/** Camada 6 — efeitos de destaque: brilho nas palavras de destaque. */
export interface HighlightSettings {
  color: string;
  /** Intensidade do brilho, 0 a 1 (0 = sem efeito). */
  glow: number;
}

/** Tudo o que define a aparência de um fundo (camadas 1–4, 6 e a transição de entrada). */
export interface BackgroundLook {
  /** Quanto do fundo animado "aurora" aparece, 0 a 1 (0 = só a cor de base). */
  aurora: number;
  palette: Palette;
  surface: SurfaceSettings;
  lighting: LightingSettings;
  particles: ParticleSettings;
  decor: DecorSettings;
  highlight: HighlightSettings;
  layers: LayerToggles;
  /** Camada 7: como este fundo entra — máscara (revela do centro, borda orgânica) ou esmaecer. */
  transition: 'mascara' | 'esmaecer';
  /**
   * Modo "tinta que reage ao som" (Fase 9): quando presente, o fundo é esta IMAGEM animada pelo
   * áudio (paint-reactive.ts), no lugar da aurora/partículas. `src` é servido pelo motor
   * (ex.: /imagens/<id>.jpg) ou vem dos dados do operador. Ausente = fundo procedural normal.
   */
  image?: PaintImage;
}

export interface PaintImage {
  src: string;
  /** Força geral da reação, 0 a 2 (1 = padrão). */
  react: number;
  /** Quantidade de respingo, 0 a 2. */
  splatter: number;
  /** Quanto a tinta escorre a cada batida, 0 a 2. */
  drift: number;
}

export const DEFAULT_PAINT: Omit<PaintImage, 'src'> = { react: 1, splatter: 1, drift: 1 };

export interface BackgroundDef extends BackgroundLook {
  id: string;
  name: string;
}

export const NO_SURFACE: SurfaceSettings = { texture: 'none', textureAmount: 0, camera: 0, blur: 0 };
export const NO_HIGHLIGHT: HighlightSettings = { color: '#ffffff', glow: 0 };
const NO_PARTICLES: ParticleSettings = { ...DEFAULT_PARTICLES, enabled: false };

export const DEFAULT_LOOK: BackgroundLook = {
  aurora: 1,
  palette: { ...DEFAULT_PALETTE },
  surface: NO_SURFACE,
  lighting: NO_LIGHTING,
  particles: NO_PARTICLES,
  decor: NO_DECOR,
  highlight: NO_HIGHLIGHT,
  layers: DEFAULT_LAYERS,
  transition: 'mascara',
};

const look = (id: string, name: string, patch: Partial<BackgroundLook>): BackgroundDef => ({ id, name, ...DEFAULT_LOOK, ...patch });

/** Fundos embutidos (os mesmos do `themes/fundos.json` de fábrica). */
export const BUILTIN_BACKGROUNDS: BackgroundDef[] = [
  look('violeta', 'Violeta', {}),
  look('poeira-dourada', 'Poeira dourada', {
    aurora: 0,
    palette: { background: '#0b0b0c', primary: '#141210', secondary: '#1c160c' },
    particles: {
      ...DEFAULT_PARTICLES,
      enabled: true,
      color: '#ffc85a',
      density: 2.5,
      size: 1,
      speed: 0.8,
      maxHeight: 0.62,
      floorGlow: 1,
      lineY: 0.26,
      spread: 0.42,
      downShare: 0.25,
    },
  }),
  look('azul-profundo', 'Azul profundo', { palette: { background: '#050a18', primary: '#2456c9', secondary: '#1aa3d9' } }),
  look('ambar', 'Âmbar', { palette: { background: '#120a04', primary: '#b8641c', secondary: '#d39a2c' } }),
  look('verde-agua', 'Verde-água', { palette: { background: '#04110f', primary: '#1b8f86', secondary: '#2bb3a0' } }),
  look('grafite', 'Grafite', { palette: { background: '#0a0b0d', primary: '#3d4350', secondary: '#5a6170' } }),
  // Demonstração da etapa 3 (7.1 a 7.5): luz de palco, poeira diagonal, textura e câmera.
  // Sem moldura nem linha: o operador achou que tiravam a beleza do fundo (01/12).
  look('palco', 'Palco', {
    aurora: 0.35,
    palette: { background: '#07070c', primary: '#26244a', secondary: '#3a2f6b' },
    surface: { texture: 'grain', textureAmount: 0.5, camera: 0.6, blur: 0.4 },
    lighting: {
      ...NO_LIGHTING,
      ambientColor: '#6a5cff',
      ambient: 0.03,
      radialColor: '#7c6cff',
      radial: 0.18,
      radialX: 0.5,
      radialY: 0.55,
      radialRadius: 0.55,
      raysColor: '#cfd6ff',
      rays: 0.22,
      raysAngle: 18,
      pulse: 0.12,
      pulsePeriod: 7,
      reactive: 0.8,
      bloom: 0.9,
      bloomThreshold: 0.5,
    },
    particles: {
      ...DEFAULT_PARTICLES,
      enabled: true,
      color: '#dfe4ff',
      density: 0.8,
      size: 1,
      speed: 0.6,
      maxHeight: 1,
      floorGlow: 0,
      opacity: 0.8,
      direction: 70,
      depthBlur: 0.7,
    },
    highlight: { color: '#b9b2ff', glow: 0.6 },
  }),

  look('tinta-neon', 'Tinta neon', {
    aurora: 0,
    palette: { background: '#0e1420', primary: '#16c0d8', secondary: '#e81f74' },
    layers: { iluminacao: false, particulas: false, decorativos: false, destaque: true },
    image: { src: '/imagens/tinta-neon.jpg', react: 1, splatter: 1, drift: 1 },
  }),
];

export const DEFAULT_BACKGROUND_ID = 'violeta';

type Json = Record<string, unknown>;
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));
const hex = (v: unknown, fallback: string) => (isHexColor(v) ? `#${v.trim().replace(/^#/, '').toLowerCase()}` : fallback);
const ID = /^[a-z0-9-]{1,40}$/;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});

export function normalizeParticles(raw: unknown, base: ParticleSettings = DEFAULT_PARTICLES): ParticleSettings {
  const p = obj(raw);
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : base.enabled,
    color: hex(p.color, base.color),
    density: num(p.density, base.density, 0, 3),
    size: num(p.size, base.size, 0.5, 2),
    speed: num(p.speed, base.speed, 0.2, 3),
    maxHeight: num(p.maxHeight, base.maxHeight, 0.2, 1),
    floorGlow: num(p.floorGlow, base.floorGlow, 0, 1),
    lineY: num(p.lineY, base.lineY, 0, 0.8),
    spread: num(p.spread, base.spread, 0.1, 1),
    downShare: num(p.downShare, base.downShare, 0, 0.5),
    opacity: num(p.opacity, base.opacity, 0, 1),
    direction: num(p.direction, base.direction, 0, 180),
    depthBlur: num(p.depthBlur, base.depthBlur, 0, 1),
  };
}

export function normalizeSurface(raw: unknown, base: SurfaceSettings = NO_SURFACE): SurfaceSettings {
  const s = obj(raw);
  return {
    texture: s.texture === 'grain' || s.texture === 'nevoa' || s.texture === 'none' ? s.texture : base.texture,
    textureAmount: num(s.textureAmount, base.textureAmount, 0, 1),
    camera: num(s.camera, base.camera, 0, 1),
    blur: num(s.blur, base.blur, 0, 1),
  };
}

export function normalizeHighlight(raw: unknown, base: HighlightSettings = NO_HIGHLIGHT): HighlightSettings {
  const h = obj(raw);
  return { color: hex(h.color, base.color), glow: num(h.glow, base.glow, 0, 1) };
}

/** Aparência completa a partir do JSON; campos ausentes = desligados. */

/** Valida o campo `image` de um fundo (modo tinta). Só caminhos /imagens/<arquivo> seguros. */
function normalizeImage(raw: unknown): PaintImage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Json;
  const src = typeof r.src === 'string' ? r.src : '';
  if (!/^\/imagens\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(src)) return undefined;
  const clampP = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(2, Math.max(0, v)) : d);
  return { src, react: clampP(r.react, 1), splatter: clampP(r.splatter, 1), drift: clampP(r.drift, 1) };
}

export function normalizeLook(raw: unknown, base: BackgroundLook = DEFAULT_LOOK): BackgroundLook {
  const b = obj(raw);
  const pal = obj(b.palette);
  return {
    aurora: num(b.aurora, base.aurora, 0, 1),
    palette: {
      background: hex(pal.background, base.palette.background),
      primary: hex(pal.primary, base.palette.primary),
      secondary: hex(pal.secondary, base.palette.secondary),
    },
    surface: normalizeSurface(b.surface, base.surface),
    lighting: normalizeLighting(b.lighting, base.lighting),
    particles: normalizeParticles(b.particles, base.particles),
    decor: normalizeDecor(b.decor, base.decor),
    highlight: normalizeHighlight(b.highlight, base.highlight),
    layers: normalizeLayers(b.layers, base.layers),
    transition: b.transition === 'esmaecer' || b.transition === 'mascara' ? b.transition : base.transition,
    ...paintField(normalizeImage(b.image) ?? base.image),
  };
}

/** Inclui `image` no look só quando há imagem (fundos normais não ganham a chave). */
function paintField(image: PaintImage | undefined): { image?: PaintImage } {
  return image ? { image } : {};
}

/** Só a aparência (sem id/nome), para enviar à projeção e às miniaturas. */
export function lookOf(def: BackgroundLook): BackgroundLook {
  return {
    aurora: def.aurora,
    palette: { ...def.palette },
    surface: { ...def.surface },
    lighting: { ...def.lighting },
    particles: { ...def.particles },
    decor: { ...def.decor },
    highlight: { ...def.highlight },
    layers: { ...def.layers },
    transition: def.transition,
    ...(def.image ? { image: { ...def.image } } : {}),
  };
}

/** Valida um fundo vindo do JSON. null = descartado (sem id válido ou sem nome). */
export function normalizeBackground(raw: unknown): BackgroundDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Json;
  if (typeof b.id !== 'string' || !ID.test(b.id)) return null;
  if (typeof b.name !== 'string' || !b.name.trim()) return null;
  return { id: b.id, name: b.name.trim().slice(0, 40), ...normalizeLook(b) };
}

/** Catálogo a partir do conteúdo de `themes/fundos.json` (ids repetidos: vale o primeiro; máx. 24). */
export function parseCatalog(raw: unknown): BackgroundDef[] | null {
  const list = raw && typeof raw === 'object' ? (raw as Json).backgrounds : null;
  if (!Array.isArray(list)) return null;
  const seen = new Set<string>();
  const out: BackgroundDef[] = [];
  for (const item of list) {
    const def = normalizeBackground(item);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    out.push(def);
    if (out.length >= 24) break;
  }
  return out.length > 0 ? out : null;
}

export function findBackground(catalog: readonly BackgroundDef[], id: string): BackgroundDef {
  return catalog.find((b) => b.id === id) ?? catalog.find((b) => b.id === DEFAULT_BACKGROUND_ID) ?? catalog[0] ?? BUILTIN_BACKGROUNDS[0]!;
}
