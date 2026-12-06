/**
 * Partículas "poeira de luz" (Fase 4, etapa 2; ideias do operador, 01/12/2026).
 *
 * Um só modelo com dois jeitos de usar, conforme o fundo escolhido:
 * - **chão** (`spread >= 1`, `lineY = 0`): nascem na base, espalhadas pela largura toda, sobem e
 *   somem no ar pouco acima da metade;
 * - **horizonte** (`spread < 1`, fundo "Poeira dourada"): nascem numa linha de luz horizontal,
 *   concentradas no centro (nuvem em elipse), a maioria sobe e algumas descem um pouco;
 *   bem mais densas e brilhantes perto da linha.
 * Minúsculas, mas emitem luz: núcleo quase branco de 1–3 px (a 1080p) e halo suave na cor,
 * somados ao fundo (mistura aditiva).
 *
 * Nada roda no processador a cada quadro: a placa de vídeo calcula cada partícula a partir do
 * número dela e do tempo. `particleAt()` é a mesma conta em TypeScript, para os testes.
 * Mantenha as duas iguais.
 */
import type { QualityLevel } from './quality.ts';

export interface ParticleSettings {
  enabled: boolean;
  /** Cor da luz "#rrggbb" (o núcleo tende ao branco). Também é a cor da linha/chão. */
  color: string;
  /** Multiplicador da quantidade, 0 a 3. */
  density: number;
  /** Multiplicador do tamanho, 0,5 a 2 (continuam minúsculas). */
  size: number;
  /** Velocidade, 0,2 a 3. */
  speed: number;
  /** Altura onde as últimas somem, fração do telão a partir da base (0,2 a 1). */
  maxHeight: number;
  /** Brilho da linha de luz (ou do chão), 0 a 1. */
  floorGlow: number;
  /** Altura da linha de onde nascem, a partir da base (0 = chão). */
  lineY: number;
  /** Meia largura da nuvem (0,1 a 1); 1 = largura toda (modo chão). */
  spread: number;
  /** Fração das partículas que descem da linha, 0 a 0,5. */
  downShare: number;
  /** Opacidade geral, 0 a 1 (seção 7.2). */
  opacity: number;
  /** Direção do movimento em graus (90 = para cima, 0 = para a direita), 0 a 180 (seção 7.2). */
  direction: number;
  /** Desfoque de profundidade: partículas menores (mais "longe") ficam mais suaves, 0 a 1 (seção 7.1). */
  depthBlur: number;
}

export const DEFAULT_PARTICLES: ParticleSettings = {
  enabled: false,
  color: '#ffcf7a',
  density: 1,
  size: 1,
  speed: 1,
  maxHeight: 0.6,
  floorGlow: 0.5,
  lineY: 0,
  spread: 1,
  downShare: 0,
  opacity: 1,
  direction: 90,
  depthBlur: 0,
};

/** Quantidade base por nível de qualidade (antes do multiplicador `density`). */
export const PARTICLES_PER_LEVEL: Record<QualityLevel, number> = { high: 320, medium: 200, low: 110 };
export const MAX_PARTICLES = 1000;

export function particleCount(level: QualityLevel, density: number): number {
  const d = Math.min(3, Math.max(0, Number.isFinite(density) ? density : 1));
  return Math.min(MAX_PARTICLES, Math.round(PARTICLES_PER_LEVEL[level] * d));
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/** Mesmo hash do shader (determinístico por partícula e canal). */
export function phash(id: number, k: number): number {
  return fract(Math.sin(id * 12.9898 + k * 78.233) * 43758.5453);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface ParticleSample {
  /** 0 = esquerda, 1 = direita. */
  x: number;
  /** 0 = base do telão, 1 = topo. */
  y: number;
  /** Brilho 0 a 1. */
  alpha: number;
  /** Raio do núcleo em pixels a 1080p. */
  coreRadius: number;
}

type ShapeSettings = Pick<ParticleSettings, 'speed' | 'maxHeight' | 'size' | 'lineY' | 'spread' | 'downShare'> &
  Partial<Pick<ParticleSettings, 'opacity' | 'direction'>>;

/** Estado da partícula `id` no tempo `t` (segundos). Espelha PARTICLE_VERTEX_SHADER. */
export function particleAt(id: number, t: number, s: ShapeSettings): ParticleSample {
  const r1 = phash(id, 1);
  const r2 = phash(id, 2);
  const r3 = phash(id, 3);
  const r4 = phash(id, 4);
  const r5 = phash(id, 5);
  const r6 = phash(id, 6);
  const r7 = phash(id, 7);
  const speed = clamp(s.speed, 0.2, 3);
  const maxH = clamp(s.maxHeight, 0.2, 1);
  const lineY = clamp(s.lineY, 0, 0.8);
  const spread = clamp(s.spread, 0.1, 1);
  const centered = spread < 0.99 ? 1 : 0;
  const tri = r4 + r6 - 1; // -1..1, mais provável perto de 0 (centro)
  const baseX = centered ? 0.5 + tri * spread : r4;
  const edge = centered ? clamp(1 - tri * tri, 0, 1) : 1; // elipse: menos altura nas pontas
  const down = r7 < clamp(s.downShare, 0, 0.5) ? 1 : 0;
  const life = (7 + 7 * r1) / speed;
  const phase = fract(t / life + r2);
  const rise = Math.max(maxH - lineY, 0.05);
  // r3³ (chão) ou r3² (horizonte) puxa o percurso para curto: bem mais partículas perto da linha/chão.
  const skew = centered ? r3 * r3 : r3 * r3 * r3;
  const travel = down ? 0.12 * edge * (0.15 + 0.85 * r3 * r3) : rise * Math.sqrt(edge) * (0.12 + 0.88 * skew);
  const y0 = lineY - 0.01 + r1 * 0.012;
  // Direção (7.2): 90° = para cima (vertical pura, como aprovado); quem desce vai no sentido oposto.
  const dir = (clamp(s.direction ?? 90, 0, 180) * Math.PI) / 180;
  const sign = down ? -1 : 1;
  const y = y0 + sign * phase * travel * Math.sin(dir);
  const x = fract(baseX + sign * phase * travel * Math.cos(dir) + 0.02 * Math.sin(t * (0.25 + 0.35 * r5) + r1 * 6.2831));
  const fadeIn = smoothstep(0, 0.08, phase);
  const fadeOut = 1 - smoothstep(0.45, 1, phase);
  const twinkle = 0.7 + 0.3 * Math.sin(t * (1.3 + 2.2 * r5) + r2 * 20);
  const bright = 0.45 + 0.55 * r1;
  const ceiling = 1 - smoothstep(maxH * 0.75, maxH, y);
  const shape = centered ? (0.35 + 0.65 * edge) * (0.6 + 0.8 * Math.exp(-Math.abs(y - lineY) * 10)) : 1;
  const alpha = Math.max(0, fadeIn * fadeOut * twinkle * bright * ceiling * shape) * clamp(s.opacity ?? 1, 0, 1);
  const coreRadius = clamp(s.size, 0.5, 2) * (0.6 + 0.9 * r5);
  return { x, y, alpha, coreRadius };
}

export const PARTICLE_VERTEX_SHADER = `#version 300 es
precision highp float;
uniform float uTime;
uniform vec2 uRes;
uniform float uPSpeed;
uniform float uMaxH;
uniform float uPSize;
uniform float uScrim;
uniform float uLineY;
uniform float uSpread;
uniform float uDown;
uniform float uOpacity;
uniform float uDir;
uniform float uDepthBlur;
uniform vec2 uCam;
out float vAlpha;
out float vCoreFrac;
out float vSoft;

float phash(float id, float k) {
  return fract(sin(id * 12.9898 + k * 78.233) * 43758.5453);
}

void main() {
  float id = float(gl_VertexID);
  float r1 = phash(id, 1.0);
  float r2 = phash(id, 2.0);
  float r3 = phash(id, 3.0);
  float r4 = phash(id, 4.0);
  float r5 = phash(id, 5.0);
  float r6 = phash(id, 6.0);
  float r7 = phash(id, 7.0);
  float speed = clamp(uPSpeed, 0.2, 3.0);
  float maxH = clamp(uMaxH, 0.2, 1.0);
  float lineY = clamp(uLineY, 0.0, 0.8);
  float spread = clamp(uSpread, 0.1, 1.0);
  float centered = spread < 0.99 ? 1.0 : 0.0;
  float tri = r4 + r6 - 1.0;
  float baseX = centered > 0.5 ? 0.5 + tri * spread : r4;
  float edge = centered > 0.5 ? clamp(1.0 - tri * tri, 0.0, 1.0) : 1.0;
  float down = r7 < clamp(uDown, 0.0, 0.5) ? 1.0 : 0.0;
  float life = (7.0 + 7.0 * r1) / speed;
  float phase = fract(uTime / life + r2);
  float rise = max(maxH - lineY, 0.05);
  float skew = centered > 0.5 ? r3 * r3 : r3 * r3 * r3;
  float travel = down > 0.5
    ? 0.12 * edge * (0.15 + 0.85 * r3 * r3)
    : rise * sqrt(edge) * (0.12 + 0.88 * skew);
  float y0 = lineY - 0.01 + r1 * 0.012;
  float dir = radians(clamp(uDir, 0.0, 180.0));
  float sgn = down > 0.5 ? -1.0 : 1.0;
  float y = y0 + sgn * phase * travel * sin(dir);
  float x = fract(baseX + sgn * phase * travel * cos(dir) + 0.02 * sin(uTime * (0.25 + 0.35 * r5) + r1 * 6.2831));
  float fadeIn = smoothstep(0.0, 0.08, phase);
  float fadeOut = 1.0 - smoothstep(0.45, 1.0, phase);
  float twinkle = 0.7 + 0.3 * sin(uTime * (1.3 + 2.2 * r5) + r2 * 20.0);
  float bright = 0.45 + 0.55 * r1;
  float ceiling = 1.0 - smoothstep(maxH * 0.75, maxH, y);
  float shape = centered > 0.5 ? (0.35 + 0.65 * edge) * (0.6 + 0.8 * exp(-abs(y - lineY) * 10.0)) : 1.0;
  // Mais fracas na faixa central, atrás da letra.
  float dy = (y - 0.5) * 3.0;
  float behindText = 1.0 - uScrim * 0.45 * exp(-dy * dy);
  vAlpha = max(0.0, fadeIn * fadeOut * twinkle * bright * ceiling * shape * behindText) * clamp(uOpacity, 0.0, 1.0);
  // Desfoque de profundidade (7.1): as menores (mais longe) ficam mais suaves.
  vSoft = clamp(uDepthBlur, 0.0, 1.0) * (1.0 - r5);
  // Movimento de câmera (7.1): paralaxe — as mais próximas (maiores) se deslocam mais.
  x += uCam.x * (0.3 + 0.7 * r5);
  y += uCam.y * (0.3 + 0.7 * r5);

  float scale = uRes.y / 1080.0;
  float core = clamp(uPSize, 0.5, 2.0) * (0.6 + 0.9 * r5) * scale;
  core = max(core, 0.75);
  float sprite = max(core * 11.0, 5.0);
  vCoreFrac = core / sprite;
  gl_PointSize = sprite;
  gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const PARTICLE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec3 uPColor;
uniform float uFade;
in float vAlpha;
in float vCoreFrac;
in float vSoft;
out vec4 outColor;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  // Núcleo: ponto de luz quase branco. Halo: brilho suave na cor, some na borda do sprite.
  float c = vCoreFrac * 2.0 * (1.0 + vSoft * 2.5);
  float core = exp(-(d * d) / max(c * c, 1e-4)) / (1.0 + vSoft * 2.0);
  float halo = exp(-d * 3.2) * (1.0 - d) * 0.6;
  vec3 col = mix(uPColor, vec3(1.0), core * 0.6) * core * 1.6 + uPColor * halo;
  outColor = vec4(col * vAlpha * uFade, 1.0);
}
`;
