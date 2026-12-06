/**
 * Shaders do fundo (WebGL2 / GLSL ES 3.00). Ficam no código (e não em arquivos) para
 * funcionar offline e com a política de segurança da página (sem carregar nada de fora).
 *
 * Camadas do fundo, de baixo para cima:
 * 1. gradiente animado entre a cor de base e a principal (ruído suave, movimento lento);
 * 2. ondulação e uma segunda camada de ruído mais lenta (profundidade / movimento atmosférico);
 * 3. três luzes difusas na cor secundária, em trajetórias lentas;
 * 4. vinheta nas bordas e escurecida suave na faixa central, onde fica a letra (legibilidade);
 * 5. texturas (7.1): granulado de filme ou névoa, quando o fundo pede;
 * 6. pontilhado mínimo contra "degraus" no gradiente.
 * Também da 7.1: movimento de câmera (`uCam`: deriva e zoom lentos) e desfoque controlado
 * (`uBlur`: tira o detalhe fino do ruído e alarga as luzes difusas).
 * `uAurora` (0 a 1) diz quanto das camadas 1–3 aparece: 0 = só a cor de base (ex.: "Poeira dourada").
 * Transição entre fundos (camada 7): `uAlpha` < 1 = esmaecer; `uMask` = 1 revela o fundo novo do
 * centro para fora, com borda orgânica (transição por máscara, 7.4), conforme `uReveal` vai de 0 a 1.
 * Iluminação, partículas e decorativos são outros programas (lighting.ts, particles.ts, decor.ts).
 */

export const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform float uTime;
uniform vec2 uRes;
uniform vec3 uBg;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uSpeed;
uniform float uScrim;
uniform float uAurora;
uniform float uAlpha;
uniform float uReveal;
uniform float uMask;
uniform vec3 uCam;
uniform float uTexKind;
uniform float uTexAmt;
uniform float uBlur;
uniform float uBoost;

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

// Desfoque controlado: as oitavas finas pesam menos conforme uBlur (soma renormalizada).
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    float w = amp * (1.0 - clamp(uBlur, 0.0, 1.0) * float(i) / 3.0);
    v += w * noise(p);
    total += w;
    p *= 2.03;
    amp *= 0.5;
  }
  return v / max(total, 1e-3) * 0.9375;
}

void main() {
  float t = uTime * uSpeed;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y - 0.5);
  vec2 screenP = p;
  // Movimento de câmera: deriva e zoom lentos (uCam = deslocamento x, y e zoom)
  p = (p - uCam.xy) / max(uCam.z, 0.5);

  vec3 col = uBg;
  if (uAurora > 0.001) {
    // 2. ondulação lenta + camada de profundidade
    vec2 q = p;
    q.y += 0.06 * sin(p.x * 2.4 + t * 0.15);
    float far = fbm(q * 0.9 + vec2(t * 0.012, -t * 0.008));
    float near = fbm(q * 1.8 + vec2(-t * 0.03, t * 0.02) + far);

    // 1. gradiente animado
    vec3 aur = mix(uBg, uC1, smoothstep(0.25, 0.95, near) * 0.85);
    aur = mix(aur, uBg, smoothstep(0.55, 0.15, far) * 0.6);

    // 3. luzes difusas
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      vec2 c = vec2(
        0.55 * aspect * sin(t * (0.07 + 0.02 * fi) + fi * 2.1),
        0.32 * cos(t * (0.05 + 0.015 * fi) + fi * 1.3)
      );
      float d = length(p - c);
      aur += uC2 * exp(-d * d * 5.0 * (1.0 - 0.5 * clamp(uBlur, 0.0, 1.0))) * 0.32;
    }
    col = mix(uBg, aur, clamp(uAurora, 0.0, 1.0));
  }

  // Pulsação do fundo pelo áudio (Fase 5): brilho sobe na batida (0 sem áudio).
  col *= 1.0 + clamp(uBoost, 0.0, 0.3);

  // 4. vinheta + escurecida atrás da letra
  col *= 1.0 - 0.45 * dot(screenP, screenP);
  col *= 1.0 - uScrim * 0.45 * exp(-(screenP.y * screenP.y) * 9.0);

  // 5. texturas
  if (uTexKind > 0.5 && uTexAmt > 0.001) {
    if (uTexKind < 1.5) {
      // granulado de filme (muda 24 vezes por segundo)
      col += (hash(gl_FragCoord.xy * 0.5 + floor(uTime * 24.0)) - 0.5) * 0.06 * uTexAmt;
    } else {
      // névoa: nuvem lenta na cor principal
      float n = fbm(p * 3.0 + vec2(t * 0.02, -t * 0.015) + fbm(p * 1.5 - t * 0.01));
      col += uC1 * n * n * 0.35 * uTexAmt;
    }
  }

  // 6. pontilhado contra degraus
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;

  float alpha = clamp(uAlpha, 0.0, 1.0);
  if (uMask > 0.5) {
    // Transição por máscara: revela do centro para fora, com borda orgânica.
    float field = 0.65 * length(screenP) / (0.5 * sqrt(aspect * aspect + 1.0)) + 0.35 * fbm(screenP * 3.0 + 7.0);
    float edge = uReveal * 1.25;
    alpha = 1.0 - smoothstep(edge - 0.12, edge, field);
  }
  outColor = vec4(clamp(col, 0.0, 1.0), alpha);
}
`;
