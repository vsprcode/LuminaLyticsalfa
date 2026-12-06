/**
 * Camada 2 — Iluminação (Fase 4, seção 7.3 do prompt mestre):
 *   luz ambiente · iluminação radial · luzes direcionais · brilho localizado ·
 *   bloom, quando viável · pulsação luminosa · gradientes reativos.
 *
 * - Desenhada por cima do fundo, somada como luz (mistura aditiva), num passe próprio.
 * - "Brilho localizado": a linha de luz / brilho do chão de onde nascem as partículas
 *   (posição e cor vêm das partículas do fundo; intensidade em `particles.floorGlow`).
 * - "Gradientes reativos": decisão do operador (01/12) — reagem aos acontecimentos do motor
 *   (verso novo acende de leve; letra saindo/F8/F9 acalma). A Fase 5 (áudio) usará o mesmo ponto.
 * - "Bloom, quando viável": só nas qualidades alta e média; desliga sozinho na baixa (bloom.ts).
 * - Legibilidade: toda a luz é atenuada na faixa central, onde fica a letra.
 */
import { isHexColor } from './palette.ts';

export interface LightingSettings {
  /** Luz ambiente: tinge a cena inteira. */
  ambientColor: string;
  ambient: number;
  /** Iluminação radial: luz em círculo a partir de um ponto (x, y em 0–1, y a partir da base). */
  radialColor: string;
  radial: number;
  radialX: number;
  radialY: number;
  radialRadius: number;
  /** Luzes direcionais: feixes vindos de cima, inclinados `raysAngle` graus (0 = de cima para baixo). */
  raysColor: string;
  rays: number;
  raysAngle: number;
  /** Pulsação luminosa: variação da intensidade (0–0,5) e período em segundos. */
  pulse: number;
  pulsePeriod: number;
  /** Gradientes reativos: quanto a luz reage aos acontecimentos (0–1). */
  reactive: number;
  /** Bloom (quando viável): força e limiar de brilho. */
  bloom: number;
  bloomThreshold: number;
}

export const NO_LIGHTING: LightingSettings = {
  ambientColor: '#ffffff',
  ambient: 0,
  radialColor: '#ffffff',
  radial: 0,
  radialX: 0.5,
  radialY: 0.5,
  radialRadius: 0.5,
  raysColor: '#ffffff',
  rays: 0,
  raysAngle: 0,
  pulse: 0,
  pulsePeriod: 8,
  reactive: 0,
  bloom: 0,
  bloomThreshold: 0.6,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  clamp(typeof v === 'number' && Number.isFinite(v) ? v : fallback, lo, hi);
const hex = (v: unknown, fallback: string) => (isHexColor(v) ? `#${v.trim().replace(/^#/, '').toLowerCase()}` : fallback);

/** Limites pensados para a legibilidade: nenhuma luz passa de 0,35 de intensidade. */
export function normalizeLighting(raw: unknown, base: LightingSettings = NO_LIGHTING): LightingSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    ambientColor: hex(r.ambientColor, base.ambientColor),
    ambient: num(r.ambient, base.ambient, 0, 0.2),
    radialColor: hex(r.radialColor, base.radialColor),
    radial: num(r.radial, base.radial, 0, 0.35),
    radialX: num(r.radialX, base.radialX, -0.5, 1.5),
    radialY: num(r.radialY, base.radialY, -0.5, 1.5),
    radialRadius: num(r.radialRadius, base.radialRadius, 0.05, 1.5),
    raysColor: hex(r.raysColor, base.raysColor),
    rays: num(r.rays, base.rays, 0, 0.35),
    raysAngle: num(r.raysAngle, base.raysAngle, -60, 60),
    pulse: num(r.pulse, base.pulse, 0, 0.5),
    pulsePeriod: num(r.pulsePeriod, base.pulsePeriod, 1, 60),
    reactive: num(r.reactive, base.reactive, 0, 1),
    bloom: num(r.bloom, base.bloom, 0, 1.5),
    bloomThreshold: num(r.bloomThreshold, base.bloomThreshold, 0.2, 0.95),
  };
}

/** Fator da pulsação luminosa no tempo t (segundos): 1 ± pulse. */
export function pulseFactor(t: number, pulse: number, periodSec: number): number {
  return 1 + clamp(pulse, 0, 0.5) * Math.sin((2 * Math.PI * t) / Math.max(1, periodSec));
}

/**
 * Envelope dos gradientes reativos: `trigger('text')` acende (sobe em ~0,3 s e apaga em ~2,5 s);
 * `trigger('calm')` acalma rápido. `update(dt)` a cada quadro; `value` de 0 a 1.
 */
export class ReactiveEnvelope {
  private target = 0;
  private level = 0;
  private decayMs = 2500;
  static readonly ATTACK_MS = 300;

  trigger(kind: 'text' | 'calm'): void {
    if (kind === 'text') {
      this.target = 1;
      this.decayMs = 2500;
    } else {
      this.target = 0;
      this.decayMs = 600;
    }
  }

  update(dtMs: number): number {
    const dt = Math.max(0, Math.min(dtMs, 250));
    this.target *= Math.exp(-dt / this.decayMs);
    this.level += (this.target - this.level) * (1 - Math.exp(-dt / (this.target > this.level ? ReactiveEnvelope.ATTACK_MS / 3 : 200)));
    if (this.level < 1e-4) this.level = 0;
    return this.level;
  }

  get value(): number {
    return this.level;
  }
}

export const LIGHT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform float uTime;
uniform vec2 uRes;
uniform float uFade;
uniform float uScrim;
uniform vec3 uAmbColor;
uniform float uAmb;
uniform vec3 uRadColor;
uniform float uRad;
uniform vec2 uRadPos;
uniform float uRadRadius;
uniform vec3 uRayColor;
uniform float uRays;
uniform float uRayAngle;
uniform float uPulse;
uniform float uReact;
uniform vec3 uReactA;
uniform vec3 uReactB;
uniform vec3 uGlowColor;
uniform float uGlow;
uniform float uLineY;
uniform float uSpread;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  float t = uTime;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y - 0.5);
  float react = clamp(uReact, 0.0, 1.0);
  vec3 light = vec3(0.0);
  vec3 local = vec3(0.0); // brilho localizado: fica fora da faixa da letra, sem atenuação (como aprovado em 01/12)

  // Luz ambiente
  light += uAmbColor * uAmb * (0.85 + 0.15 * uPulse);

  // Iluminação radial (acende um pouco com os gradientes reativos)
  if (uRad > 0.001) {
    vec2 c = vec2((uRadPos.x - 0.5) * aspect, uRadPos.y - 0.5);
    float d = length(p - c) / max(uRadRadius, 0.05);
    light += uRadColor * uRad * exp(-d * d) * uPulse * (1.0 + 0.6 * react);
  }

  // Luzes direcionais: feixes vindos de cima (efeito volumétrico simulado)
  if (uRays > 0.001) {
    float a = radians(uRayAngle);
    vec2 src = vec2(sin(a) * 0.9 * aspect, 0.95);
    vec2 v = p - src;
    float ang = atan(v.x, -v.y);
    float s1 = 0.5 + 0.5 * sin(ang * 23.0 + t * 0.21);
    float s2 = 0.5 + 0.5 * sin(ang * 37.0 - t * 0.13 + 1.7);
    float s3 = 0.5 + 0.5 * sin(ang * 11.0 + t * 0.07 + 4.1);
    float streak = s1 * s2 * 0.7 + s3 * 0.3;
    float da = ang - a;
    float cone = exp(-(da * da) / 0.16);
    float fall = exp(-length(v) * 0.9);
    light += uRayColor * uRays * streak * cone * fall * uPulse;
  }

  // Brilho localizado: linha de luz / brilho do chão das partículas
  if (uGlow > 0.001) {
    float haze = 0.8 + 0.2 * noise(vec2(p.x * 3.0 + t * 0.05, t * 0.1));
    if (uSpread >= 0.99) {
      local += uGlowColor * uGlow * 0.3 * exp(-vUv.y * 9.0) * haze;
    } else {
      float dy = vUv.y - uLineY;
      float dx = vUv.x - 0.5;
      float sp = max(uSpread, 0.05);
      float pulse = 0.92 + 0.08 * sin(t * 0.9);
      float a1 = dx / (sp * 0.8);
      float a2 = dx / (sp * 0.9);
      float a3 = dx / (sp * 1.4);
      float a4 = dx / (sp * 0.35);
      float hotCenter = 1.0 + 1.2 * exp(-a4 * a4);
      float lineCore = exp(-(dy * dy) / 0.0000064) * exp(-a1 * a1);
      float glow = exp(-abs(dy) / 0.02) * exp(-a2 * a2) * 0.5 * hotCenter;
      float halo = exp(-(dy * dy) / 0.012) * exp(-a3 * a3) * 0.16 * haze;
      vec3 hot = mix(uGlowColor, vec3(1.0), 0.65);
      local += (hot * lineCore * 1.3 * hotCenter + uGlowColor * (glow * pulse + halo)) * uGlow;
    }
  }

  // Gradientes reativos
  if (react > 0.001) {
    light += mix(uReactA, uReactB, vUv.y) * react * 0.14;
  }

  // Legibilidade: a luz é atenuada na faixa da letra
  float guard = 1.0 - uScrim * 0.55 * exp(-(p.y * p.y) * 9.0);
  outColor = vec4((light * guard + local) * clamp(uFade, 0.0, 1.0), 1.0);
}
`;
