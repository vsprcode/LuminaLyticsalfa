/**
 * Bloom (seção 7.3: "Bloom, quando viável"): as partes mais claras (partículas, linha de luz,
 * raios) "vazam" luz em volta.
 *
 * Como: as camadas 1–4 são desenhadas numa textura; dela sai uma cópia em 1/4 da resolução só
 * com o que passa do limiar de brilho, desfocada em dois passes (horizontal e vertical), e somada
 * de volta por cima. Viável = qualidade alta ou média; na baixa fica desligado (custo de 4 passes).
 */
import type { QualityLevel } from './quality.ts';

export function bloomViable(level: QualityLevel, strength: number): boolean {
  return strength > 0.001 && level !== 'low';
}

export const BRIGHT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene;
uniform float uThreshold;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(uThreshold, uThreshold + 0.25, lum);
  outColor = vec4(c * k, 1.0);
}
`;

export const BLUR_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uStep;
void main() {
  // Gaussiano de 9 amostras (pesos normalizados).
  vec3 c = texture(uSrc, vUv).rgb * 0.2270270;
  c += texture(uSrc, vUv + uStep * 1.3846154).rgb * 0.3162162;
  c += texture(uSrc, vUv - uStep * 1.3846154).rgb * 0.3162162;
  c += texture(uSrc, vUv + uStep * 3.2307692).rgb * 0.0702703;
  c += texture(uSrc, vUv - uStep * 3.2307692).rgb * 0.0702703;
  outColor = vec4(c, 1.0);
}
`;

export const COMPOSITE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uStrength;
void main() {
  vec3 c = texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb * uStrength;
  outColor = vec4(min(c, vec3(1.0)), 1.0);
}
`;
