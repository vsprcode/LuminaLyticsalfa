/**
 * Camada 4 — Elementos decorativos (seção 7.5): linha fina horizontal e cantoneiras de moldura.
 * Discretos e fora da faixa da letra por padrão. A linha pode, na Fase 5, reagir aos graves
 * (ideia do operador, 01/12 — "linha que funciona como um bass").
 */
import { isHexColor } from './palette.ts';

export interface DecorSettings {
  color: string;
  /** Linha fina: opacidade (0 = sem linha), altura a partir da base, meia largura e espessura em px a 1080p. */
  line: number;
  lineY: number;
  lineWidth: number;
  lineThickness: number;
  /** Cantoneiras: opacidade (0 = sem moldura), recuo da borda (fração da altura) e comprimento do braço. */
  frame: number;
  frameInset: number;
  frameLength: number;
}

export const NO_DECOR: DecorSettings = {
  color: '#ffffff',
  line: 0,
  lineY: 0.18,
  lineWidth: 0.3,
  lineThickness: 1.5,
  frame: 0,
  frameInset: 0.06,
  frameLength: 0.08,
};

const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

export function normalizeDecor(raw: unknown, base: DecorSettings = NO_DECOR): DecorSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    color: isHexColor(r.color) ? `#${(r.color as string).trim().replace(/^#/, '').toLowerCase()}` : base.color,
    line: num(r.line, base.line, 0, 0.8),
    lineY: num(r.lineY, base.lineY, 0, 1),
    lineWidth: num(r.lineWidth, base.lineWidth, 0.02, 0.5),
    lineThickness: num(r.lineThickness, base.lineThickness, 0.5, 6),
    frame: num(r.frame, base.frame, 0, 0.8),
    frameInset: num(r.frameInset, base.frameInset, 0.01, 0.2),
    frameLength: num(r.frameLength, base.frameLength, 0.02, 0.3),
  };
}

export function hasDecor(d: DecorSettings): boolean {
  return d.line > 0.001 || d.frame > 0.001;
}

export const DECOR_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uRes;
uniform vec3 uDecColor;
uniform float uFade;
uniform float uPulse;
uniform float uLine;
uniform float uLineY;
uniform float uLineW;
uniform float uLineThick;
uniform float uFrame;
uniform float uFrameInset;
uniform float uFrameLen;

void main() {
  float scale = uRes.y / 1080.0;
  vec2 px = vUv * uRes;
  float a = 0.0;

  // Linha fina: some suavemente nas pontas
  if (uLine > 0.001) {
    float th = max(uLineThick * scale, 0.75);
    float dy = abs(px.y - uLineY * uRes.y);
    float body = 1.0 - smoothstep(th * 0.5, th * 0.5 + 1.0, dy);
    float dx = abs(vUv.x - 0.5);
    float ends = 1.0 - smoothstep(uLineW * 0.6, uLineW, dx);
    a += body * ends * uLine * uPulse;
  }

  // Cantoneiras de moldura
  if (uFrame > 0.001) {
    float th = max(1.5 * scale, 0.75);
    vec2 half_ = uRes * 0.5;
    vec2 q = abs(px - half_);
    float inset = uFrameInset * uRes.y;
    float len = uFrameLen * uRes.y;
    vec2 corner = half_ - vec2(inset);
    float hx = step(corner.x - len, q.x) * step(q.x, corner.x);
    float hy = 1.0 - smoothstep(th * 0.5, th * 0.5 + 1.0, abs(q.y - corner.y));
    float vy = step(corner.y - len, q.y) * step(q.y, corner.y);
    float vx = 1.0 - smoothstep(th * 0.5, th * 0.5 + 1.0, abs(q.x - corner.x));
    a += max(hx * hy, vx * vy) * uFrame;
  }

  outColor = vec4(uDecColor * clamp(a, 0.0, 1.0) * clamp(uFade, 0.0, 1.0), 1.0);
}
`;
