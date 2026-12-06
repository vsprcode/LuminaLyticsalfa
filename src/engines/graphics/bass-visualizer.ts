/**
 * Estilos do bass (Fase 6, etapa B — ideias do operador de 01/12, com imagens de referência):
 * - **ondas**: uma linha que atravessa o telão emitindo ondas sonoras — vários fios finos, como
 *   seda, ondulando com o espectro (graves no centro, agudos nas pontas), nas cores do tema;
 * - **equalizador**: barras verticais espelhadas crescendo de uma linha de luz, mais altas no
 *   centro (graves), com brilho;
 * - **gravitacional**: um círculo que, a cada batida do foco, solta anéis que se contraem para o
 *   centro (ondas gravitacionais "para dentro").
 * - **cardiaco**: monitor de batimentos (pedido do operador, 01/12): um cursor varre a tela da
 *   esquerda para a direita e cada batida do foco desenha um complexo P-QRS-T do eletrocardiograma,
 *   com o rastro apagando atrás e uma faixa apagada logo à frente do cursor, como nos monitores.
 * A "linha" (que pulsa) continua em decor.ts. Todos ficam na camada 4 (decorativos), somados como luz,
 * e são atenuados na faixa da letra (legibilidade).
 */
import { BASS_BANDS } from '../audio/analysis.ts';

export const MAX_RINGS = 6;

/** Mesma escala das 32 faixas (analysis.ts → logBands): 40 Hz no centro, 12 kHz nas pontas. */
export const BANDS_FROM_HZ = 40;
export const BANDS_TO_HZ = 12000;

/**
 * Onde o instrumento do foco fica no desenho (0 = centro, 1 = ponta), para destacar a região dele
 * no equalizador e nas ondas (pedido do operador, 01/12: "a bateria pulsa no meio, o baixo dos lados,
 * a guitarra nas pontas").
 */
export function focusSpan(fromHz: number, toHz: number): [number, number] {
  const f = (hz: number) => Math.min(1, Math.max(0, Math.log(hz / BANDS_FROM_HZ) / Math.log(BANDS_TO_HZ / BANDS_FROM_HZ)));
  return [f(fromHz), f(toHz)];
}
export const RING_SECONDS = 1.1;

/** Linha do tempo dos anéis do estilo gravitacional: um anel novo a cada batida (subida brusca da energia). */
export class RingSpawner {
  private readonly starts: number[] = [];
  private last = 0;

  /** `energy` 0–1 a cada quadro; `t` em segundos. Devolve os inícios (s) dos anéis vivos. */
  update(energy: number, t: number): number[] {
    if (energy - this.last > 0.25 && energy > 0.45) {
      this.starts.push(t);
      if (this.starts.length > MAX_RINGS) this.starts.shift();
    }
    this.last = energy;
    while (this.starts.length && t - this.starts[0]! > RING_SECONDS) this.starts.shift();
    return this.starts;
  }
}

/** Cardíaco: segundos que o cursor leva para atravessar a tela, e batidas guardadas (uma varredura). */
export const SWEEP_SECONDS = 3;
export const MAX_BEATS = 8;
/** Intervalo mínimo entre dois complexos (s): evita picos encavalados (≈ 240 BPM no máximo). */
export const HEART_REFRACTORY = 0.25;

export interface HeartBeat {
  t: number;
  amp: number;
}

/**
 * Batidas do estilo cardíaco: mesma regra de disparo dos anéis (subida brusca da energia do foco),
 * com período refratário, como um coração. Cada batida guarda a força (energia no disparo).
 */
export class HeartTrace {
  private readonly beats: HeartBeat[] = [];
  private last = 0;

  update(energy: number, t: number): HeartBeat[] {
    const prev = this.beats[this.beats.length - 1];
    if (energy - this.last > 0.25 && energy > 0.45 && (!prev || t - prev.t >= HEART_REFRACTORY)) {
      this.beats.push({ t, amp: Math.min(1, energy) });
      if (this.beats.length > MAX_BEATS) this.beats.shift();
    }
    this.last = energy;
    while (this.beats.length && t - this.beats[0]!.t > SWEEP_SECONDS) this.beats.shift();
    return this.beats;
  }
}

/** Posição do cursor (0 = esquerda, 1 = direita) no instante t. */
export function sweepPhase(t: number): number {
  const p = (t / SWEEP_SECONDS) % 1;
  return p < 0 ? p + 1 : p;
}

/**
 * Forma de um batimento (espelho da função ecg() do shader), `dt` em segundos a partir do pico R.
 * Soma de gaussianas: P (onda pequena antes), Q (pequena descida), R (pico), S (descida), T (onda depois).
 */
export function ecgWave(dt: number): number {
  const g = (c: number, w: number) => Math.exp(-(((dt - c) / w) ** 2));
  return 0.12 * g(-0.16, 0.035) - 0.15 * g(-0.03, 0.012) + g(0, 0.012) - 0.28 * g(0.03, 0.014) + 0.25 * g(0.22, 0.05);
}

/**
 * Altura efetiva do bass. O gravitacional precisa de espaço para os anéis (nascem com 2,2× o raio):
 * abaixo de 0,36 ele seria cortado pela borda de baixo (teste do operador, 01/12) — sobe até caber.
 */
export const GRAVITY_MIN_Y = 0.36;
export function bassY(style: string, y: number): number {
  return style === 'gravitacional' ? Math.max(y, GRAVITY_MIN_Y) : y;
}

/** Progresso de um anel: 0 = nasceu (raio maior), 1 = chegou ao círculo. Ease-in (acelera ao cair). */
export function ringRadius(age: number, base: number): number {
  const p = Math.min(1, Math.max(0, age / RING_SECONDS));
  return base * (2.2 - 1.2 * p * p);
}

export const BASS_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uStyle;      // 1 = ondas, 2 = equalizador, 3 = gravitacional, 4 = cardiaco
uniform float uBands[${BASS_BANDS}];
uniform float uEnergy;     // 0–1 (foco + batida)
uniform vec3 uColorA;      // cor do bass
uniform vec3 uColorB;      // cor secundária do fundo
uniform float uY;          // altura (0 = base)
uniform float uWidth;      // meia largura (fração da tela)
uniform float uFade;
uniform float uRings[${MAX_RINGS}]; // idade (s) de cada anel; < 0 = sem anel
uniform vec2 uFocus;       // região do instrumento do foco (0 = centro, 1 = ponta)
uniform float uBeats[${MAX_BEATS}];   // cardíaco: idade (s) de cada batida; < 0 = sem batida
uniform float uBeatAmp[${MAX_BEATS}]; // cardíaco: força de cada batida (0–1)
uniform float uSweep;      // cardíaco: posição do cursor (0–1)

float sq(float x) {
  return x * x;
}

float band(float f) {
  // f de 0 a 1 → interpola entre as faixas
  float x = clamp(f, 0.0, 1.0) * float(${BASS_BANDS - 1});
  int i = int(floor(x));
  int j = min(i + 1, ${BASS_BANDS - 1});
  return mix(uBands[i], uBands[j], fract(x));
}

/** 1 dentro da região do foco, 0 fora (bordas suaves). */
float inFocus(float f) {
  return smoothstep(uFocus.x - 0.05, uFocus.x + 0.01, f) * (1.0 - smoothstep(uFocus.y - 0.01, uFocus.y + 0.05, f));
}

float gs(float x, float c, float w) {
  return exp(-sq((x - c) / w));
}

/** Um batimento, dt em segundos a partir do pico R (igual a ecgWave() em TypeScript). */
float ecg(float dt) {
  return 0.12 * gs(dt, -0.16, 0.035) - 0.15 * gs(dt, -0.03, 0.012) + gs(dt, 0.0, 0.012)
    - 0.28 * gs(dt, 0.03, 0.014) + 0.25 * gs(dt, 0.22, 0.05);
}

/** Altura do traço do monitor no ponto xn (0–1 ao longo da linha). */
float heartTrace(float xn) {
  float ageX = fract(uSweep - xn) * ${SWEEP_SECONDS.toFixed(1)}; // há quanto tempo o cursor passou aqui
  float y = 0.0;
  for (int i = 0; i < ${MAX_BEATS}; i++) {
    float a = uBeats[i];
    if (a < 0.0) continue;
    y += ecg(a - ageX) * (0.5 + 0.5 * uBeatAmp[i]);
  }
  return y * 0.085;
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  float px = 1.0 / uRes.y; // 1 pixel em unidades de altura
  vec3 col = vec3(0.0);

  if (uStyle < 1.5) {
    // ---------- ondas: fios de seda ----------
    float dx = (vUv.x - 0.5) / max(uWidth, 0.05);
    float env = 1.0 - smoothstep(0.65, 1.0, abs(dx));
    // Cada ponto da linha mostra a sua faixa (graves no centro, agudos nas pontas), com contraste,
    // para dar para "ler" os instrumentos como no equalizador.
    float ax = abs(dx);
    float a = band(ax);
    float focusW = inFocus(ax);
    float h = (0.012 + 0.2 * a * a * 1.6) * (0.55 + 0.45 * uEnergy) * env * (0.7 + 0.5 * focusW);
    float dy = vUv.y - uY;
    if (abs(dy) < h + 0.04 && env > 0.0) {
      for (int s = 0; s < 9; s++) {
        float fs = float(s);
        float k = 9.0 + fs * 1.1;
        float ph = fs * 0.7 + uTime * (0.45 + 0.08 * fs);
        float y = h * sin(dx * k + ph) * (0.55 + 0.45 * sin(dx * 2.3 - uTime * 0.4 + fs));
        float d = abs(dy - y);
        float line = exp(-(d * d) / (1.2 * px * px)) + 0.25 * exp(-(d * d) / (36.0 * px * px));
        vec3 c = mix(uColorA, uColorB, clamp(0.5 + 0.5 * dx + fs * 0.04, 0.0, 1.0));
        c = mix(c, mix(uColorA, vec3(1.0), 0.35), focusW * 0.6);
        col += c * line * (0.35 + 0.08 * fs);
      }
      col *= env * (0.5 + 0.7 * uEnergy) * mix(0.45, 1.25, focusW);
    }
  } else if (uStyle < 2.5) {
    // ---------- equalizador: barras espelhadas ----------
    float dx = (vUv.x - 0.5) / max(uWidth, 0.05);
    float ax = abs(dx);
    if (ax < 1.0) {
      float slots = 36.0;
      float slot = floor(ax * slots);
      float inSlot = fract(ax * slots);
      float bar = 1.0 - smoothstep(0.28, 0.36, abs(inSlot - 0.5));
      float v = band(slot / slots);
      float h = (0.01 + 0.22 * max(v, 0.0) * sqrt(max(v, 0.0))) * (0.6 + 0.4 * uEnergy) * (1.0 - 0.5 * ax);
      float dy = abs(vUv.y - uY);
      float body = bar * (1.0 - smoothstep(h - 2.0 * px, h, dy));
      float tip = 1.0 - dy / max(h, px);
      // Região do instrumento do foco: mais brilhante e quente; o resto, mais suave.
      float fw = inFocus(slot / slots);
      vec3 c = mix(uColorA, uColorB, ax * 0.6);
      c = mix(c, mix(uColorA, vec3(1.0), 0.35), fw * 0.6);
      float k = mix(0.45, 1.25, fw);
      col += c * body * (0.35 + 0.65 * tip) * k;
      col += c * bar * exp(-dy / max(h, px) * 2.5) * 0.15 * k; // brilho em volta da barra
    }
    // linha de luz no centro
    float ly = abs(vUv.y - uY);
    float hot = exp(-sq((vUv.x - 0.5) / max(uWidth * 0.6, 0.05)));
    col += mix(uColorA, vec3(1.0), 0.5) * exp(-(ly * ly) / (2.0 * px * px)) * (0.4 + 0.6 * uEnergy) * hot;
    col += uColorA * exp(-ly / (0.012 + 0.02 * uEnergy)) * 0.35 * hot;
  } else if (uStyle < 3.5) {
    // ---------- gravitacional: anéis que caem para o centro ----------
    vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y - uY);
    float r = length(p);
    float R = 0.14 * (1.0 + 0.12 * uEnergy);
    float core = exp(-sq((r - R) / (2.5 * px))) + 0.35 * exp(-abs(r - R) / 0.02);
    float inner = exp(-r * r / (R * R)) * 0.18 * (0.4 + 0.6 * uEnergy);
    col += mix(uColorA, vec3(1.0), 0.3) * core * (0.45 + 0.55 * uEnergy) + uColorB * inner;
    for (int i = 0; i < ${MAX_RINGS}; i++) {
      float age = uRings[i];
      if (age < 0.0) continue;
      float q = clamp(age / ${RING_SECONDS.toFixed(2)}, 0.0, 1.0);
      float rr = R * (2.2 - 1.2 * q * q);
      float w = (1.5 + 3.0 * (1.0 - q)) * px;
      float ring = exp(-sq((r - rr) / w)) + 0.3 * exp(-abs(r - rr) / (0.015 * (1.0 - q) + 0.004));
      col += mix(uColorB, uColorA, q) * ring * (1.0 - q) * 0.9;
    }
  } else {
    // ---------- cardiaco: monitor de batimentos ----------
    float x0 = 0.5 - uWidth;
    float xn = (vUv.x - x0) / max(2.0 * uWidth, 0.05);
    float dy = vUv.y - uY;
    if (xn > 0.0 && xn < 1.0 && abs(dy) < 0.16) {
      // Nas subidas íngremes (pico R) o traço ocupa uma coluna inteira de pixels: mede a distância até
      // a faixa vertical [menor, maior] que ele cobre nesta coluna, assim o pico fica contínuo e fino.
      float e = 0.5 / (uRes.x * 2.0 * uWidth); // meio pixel ao longo da linha
      float yl = heartTrace(xn - e);
      float yr = heartTrace(xn + e);
      float y = 0.5 * (yl + yr);
      float d = max(0.0, max(min(yl, yr) - dy, dy - max(yl, yr))) * uRes.y; // distância em pixels
      float age = fract(uSweep - xn);
      // rastro apagando atrás do cursor; faixa escura logo à frente dele (o "apagador")
      float trail = exp(-age * 1.6) * (1.0 - smoothstep(0.9, 0.96, age));
      float edge = smoothstep(0.0, 0.03, xn) * (1.0 - smoothstep(0.97, 1.0, xn));
      float line = exp(-d * d / 1.6) + 0.28 * exp(-d / 7.0);
      vec3 c = mix(uColorA, vec3(1.0), 0.25 * exp(-d * d / 0.8));
      col += c * line * trail * edge * 1.1;
      // cabeça do cursor: ponto brilhante
      float hx = (xn - uSweep) * 2.0 * uWidth * aspect;
      float hd = length(vec2(hx, dy - y));
      col += mix(uColorA, vec3(1.0), 0.5) * (exp(-hd * hd / sq(3.0 * px)) + 0.35 * exp(-hd / (0.012 + 0.01 * uEnergy))) * edge;
    }
  }

  // Legibilidade: atenuado na faixa da letra.
  float ty = (vUv.y - 0.5) * 4.0;
  float guard = 1.0 - 0.55 * exp(-ty * ty);
  outColor = vec4(col * guard * clamp(uFade, 0.0, 1.0), 1.0);
}
`;
