/**
 * Fundo "tinta que reage ao som" (Fase 9 — pedido do operador, 02/12).
 *
 * Em vez de desenhar o fundo por código, este modo usa uma IMAGEM (uma arte de tinta) e a anima
 * conforme o instrumento em foco:
 * - cada batida faz a "pele" vibrar (onda que corre), a tinta "levantar" no ponto da batida e
 *   um estouro de respingos (gotas de vários tamanhos, com pernas, na cor da própria imagem);
 * - enquanto há som, a tinta escorre de leve; no SILÊNCIO o fundo fica totalmente parado.
 *
 * A reação vem do áudio reativo (o mesmo "foco": bateria, baixo ou guitarra). A detecção de
 * batida e o "relógio da tinta" (que só anda com som) ficam em `PaintReactor`, sem WebGL, para
 * poderem ser testados. O desenho fica no shader abaixo, usado pelo BackgroundEngine quando o
 * fundo do tema tem uma imagem.
 */

/** Máximo de batidas vivas ao mesmo tempo no shader (uHit[]). */
export const PAINT_MAX_HITS = 8;
/** Tempo mínimo entre duas batidas (s): evita "metralhar" respingo. */
export const PAINT_REFRACTORY = 0.11;
/** Depois da última batida, a tinta ainda assenta por este tempo (s) e então congela. */
export const PAINT_SETTLE = 2.2;
/** Abaixo disto, é silêncio: o fundo congela (nem o relógio anda). */
export const SOUND_EPS = 0.004;
/** Schmitt do drive: rearma abaixo de LO e dispara um respingo ao subir acima de HI. */
export const PAINT_ARM_LO = 0.3;
export const PAINT_ARM_HI = 0.52;

/** Escalares de animação da imagem (fundo de tinta) por CSS. */
export interface PaintMotion {
  /** Pulo/escala na batida, 0 a ~1,3. */
  punch: number;
  /** Brilho na batida, 0 a 1. */
  flash: number;
  /** Tremor rápido (−punch..+punch). */
  shakeX: number;
  shakeY: number;
  /** Deriva lenta pelo relógio (−1..1). */
  driftX: number;
  driftY: number;
}

export interface PaintHit {
  /** Instante em que a batida ocorreu (s, no relógio do motor). */
  t: number;
  /** Força, 0 a 1. */
  amp: number;
  /** Posição do impacto, em coordenadas centradas e com aspecto corrigido (x), y de -0,5 a 0,5. */
  x: number;
  y: number;
  /** Semente estável dos respingos daquela batida. */
  seed: number;
}

/** Uniformes que o shader de tinta usa (lista para buildProgram). */
export const PAINT_U = ['uRes', 'uHit', 'uSeed', 'uSplatter', 'uCol1', 'uCol2', 'uCol3'] as const;

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Detecta batidas a partir da energia do foco e mantém a lista de respingos vivos, além do
 * "relógio da tinta" (uClock) e do nível (uLevel), que só avançam quando há som.
 *
 * `energy` 0 a 1 = energia do foco (a mesma que move o bass). `pulse` 0 a 1 = pico da batida.
 * Nada aqui desenha; o BackgroundEngine lê `hits`, `clock` e `level` e passa ao shader.
 */
export class PaintReactor {
  private readonly live: PaintHit[] = [];
  /** Schmitt: só dispara um respingo novo depois que o drive caiu abaixo de PAINT_ARM_LO. */
  private armed = true;
  private lastBeatT = -1e9;
  private counter = 0;
  /** Relógio da tinta: só anda com som (deforma a imagem de leve ao longo da música). */
  clock = 0;
  /** Nível suavizado do som sustentado, 0 a ~1 (tremor sutil enquanto toca). */
  level = 0;

  /** Avança o tempo. `dt` em ms. Devolve true se há movimento (som recente), false se congelado. */
  update(dt: number, drive: number, beat: boolean, pulse: number, time: number): boolean {
    const d = clamp01(drive);
    const p = clamp01(pulse);
    // Nível: segue a energia do foco (drive); sobe rápido e desce em ~0,3 s (tremor não pisca).
    const fall = Math.exp(-dt / 300);
    this.level = Math.max(d, this.level * fall);
    // Dispara um respingo na batida DETECTADA ou num salto de subida da energia do foco
    // (schmitt: só rearma depois de o drive cair), respeitando o tempo mínimo. Assim a tinta reage
    // a cada batida a música inteira, sem depender do `pulse` já suavizado — que afrouxava quando a
    // música saía da introdução e os respingos sumiam.
    if (d < PAINT_ARM_LO) this.armed = true;
    const swing = this.armed && d > PAINT_ARM_HI;
    if ((beat || swing) && time - this.lastBeatT >= PAINT_REFRACTORY) {
      this.spawn(time, Math.max(d, p, 0.15));
      this.lastBeatT = time;
      this.armed = false;
    }
    // O relógio da tinta avança proporcional ao som (silêncio absoluto = parado).
    const sound = Math.max(this.level, this.recentHitEnergy(time));
    if (sound > SOUND_EPS) this.clock += (dt / 1000) * sound * 0.6;
    // Descarta batidas velhas (já assentaram).
    while (this.live.length && time - this.live[0]!.t > PAINT_SETTLE + 1.2) this.live.shift();
    return sound > SOUND_EPS || time - this.lastBeatT < PAINT_SETTLE + 1.2;
  }

  private spawn(time: number, amp: number): void {
    const i = this.counter++;
    const ang = hash(i * 1.7 + 3) * Math.PI * 2;
    // Impacto espalhado pela tela, um pouco mais perto do centro (onde a letra não está nas bordas).
    const rad = 0.12 + 0.34 * hash(i * 2.3 + 9);
    this.live.push({
      t: time,
      amp: clamp01(amp),
      x: Math.cos(ang) * rad * 1.4,
      y: Math.sin(ang) * rad,
      seed: hash(i * 5.1 + 17) * 100,
    });
    if (this.live.length > PAINT_MAX_HITS) this.live.shift();
  }

  /** Energia "sentida" das batidas recentes (mantém o relógio andando logo após cada batida). */
  private recentHitEnergy(time: number): number {
    let s = 0;
    for (const h of this.live) {
      const age = time - h.t;
      if (age >= 0 && age < 1.5) s = Math.max(s, h.amp * Math.exp(-age * 2.2));
    }
    return s;
  }

  /** As batidas vivas, da mais nova para a mais velha, no máximo PAINT_MAX_HITS. */
  hits(): PaintHit[] {
    return this.live.slice(-PAINT_MAX_HITS).reverse();
  }

  /** Preenche os arrays de uniformes (idade, força, x, y) e as sementes. `time` = relógio atual. */
  fill(time: number, ages: Float32Array, seeds: Float32Array): void {
    ages.fill(0);
    seeds.fill(0);
    const hs = this.hits();
    for (let i = 0; i < hs.length && i < PAINT_MAX_HITS; i++) {
      const h = hs[i]!;
      ages[i * 4] = time - h.t;
      ages[i * 4 + 1] = h.amp;
      ages[i * 4 + 2] = h.x;
      ages[i * 4 + 3] = h.y;
      seeds[i] = h.seed;
    }
  }

  /** Escalares para animar a IMAGEM por CSS (a imagem agora é uma camada de HTML, fora do WebGL):
   *  pulo/brilho que saltam na batida e decaem, tremor rápido no pulo e uma deriva lenta pelo relógio
   *  (só anda com som). Silêncio = tudo perto de 0. */
  motion(time: number): PaintMotion {
    let punch = 0;
    let flash = 0;
    for (const h of this.live) {
      const age = time - h.t;
      if (age < 0) continue;
      punch += h.amp * Math.exp(-age * 5.5);
      flash += h.amp * Math.exp(-age * 8);
    }
    if (punch > 1.3) punch = 1.3;
    if (flash > 1) flash = 1;
    return {
      punch,
      flash,
      shakeX: Math.sin(time * 92) * punch,
      shakeY: Math.cos(time * 78) * punch,
      driftX: Math.sin(this.clock * 0.55),
      driftY: Math.cos(this.clock * 0.47),
    };
  }

  reset(): void {
    this.live.length = 0;
    this.armed = true;
    this.lastBeatT = -1e9;
    this.clock = 0;
    this.level = 0;
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ---------------------------------------------------------------------------
// Shader: anima a imagem (uImg) conforme as batidas. Mesmo VERTEX_SHADER de tela cheia.
// ---------------------------------------------------------------------------

export const PAINT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform vec4 uHit[8];     // idade, forca, x, y (coord. centrada, aspecto corrigido)
uniform float uSeed[8];
uniform float uSplatter;  // quantidade de respingo, ~0..2
uniform vec3 uCol1;       // cores da paleta do tema para os respingos
uniform vec3 uCol2;
uniform vec3 uCol3;

float h11(float n){ return fract(sin(n)*43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float segDist(vec2 p, vec2 a, vec2 b, out float t){
  vec2 pa=p-a, ba=b-a; t=clamp(dot(pa,ba)/max(dot(ba,ba),1e-6),0.,1.);
  return length(pa-ba*t);
}
float drop(vec2 d, float rad, float seed){
  float a=atan(d.y,d.x);
  float wob=0.20*sin(a*2.+seed*7.)+0.12*sin(a*5.+seed*3.1)+0.07*sin(a*9.+seed*1.7)+0.04*sin(a*17.+seed);
  return 1.-smoothstep(rad*(1.+wob)*0.80, rad*(1.+wob), length(d));
}
// uma gota de respingo: corpo irregular + pernas curtas que afinam + gota na ponta
float drip(vec2 d, float rad, float seed, float grow, float life){
  float cov=drop(d, rad*(0.7+0.4*life), seed);
  for(int i=0;i<4;i++){
    float fi=seed+float(i)*3.1;
    float ang=h11(fi)*6.2832;
    vec2 dir=vec2(cos(ang),sin(ang));
    float len=rad*(0.6+1.4*h11(fi*1.7)*h11(fi*1.7))*grow;
    float t; float dl=segDist(d, vec2(0.), dir*len, t);
    float w=rad*(0.22+0.12*h11(fi*2.3))*(1.-0.9*t);
    float leg=(1.-smoothstep(w*0.6,w,dl))*step(0.02,len);
    leg*=smoothstep(0.3,0.5, vnoise(vec2(t*len*120.+fi*20., fi)));
    cov=max(cov, leg);
    cov=max(cov, drop(d-dir*len, rad*(0.10+0.14*h11(fi*3.7))*life, fi));
  }
  return clamp(cov,0.,1.);
}
vec3 pick(float s){
  float r=h11(s*2.7);
  return r<0.40 ? uCol1 : (r<0.72 ? uCol2 : uCol3);
}

// Desenha SO os respingos, sobre fundo TRANSPARENTE (a imagem fica atras, em HTML). As gotas pegam
// cores da paleta do tema e somem (alpha->0) conforme envelhecem. Sem textura: imune a captura.
void main(){
  float asp=uRes.x/uRes.y;
  vec2 p=(vUv-0.5)*vec2(asp,1.);
  vec3 col=vec3(0.);
  float a=0.;
  for(int k=0;k<8;k++){
    vec4 H=uHit[k]; float age=H.x, s=H.y; if(s<=0.||age>3.2) continue;
    vec2 c=H.zw; float sd=uSeed[k];
    float life=1.-smoothstep(1.8,3.2,age);
    float grow=1.-exp(-age*6.5);
    float base=(0.004+0.006*h11(sd))*sqrt(s)*(0.5+0.9*max(uSplatter,0.));
    for(int j=0;j<16;j++){
      float fj=sd*1.7+float(j)*4.13;
      float h1=h11(fj), h2=h11(fj*1.9), h3=h11(fj*3.3);
      float ang=h1*6.2832;
      float dist=(0.015+0.22*h2*h2)*sqrt(s)*grow*(1.1-h3*0.5);
      vec2 ctr=c+vec2(cos(ang),sin(ang))*dist;
      float rad=base*(0.28+2.2*h3*h3*h3);
      vec2 d=p-ctr;
      if(dot(d,d) > (rad*6.+0.02)*(rad*6.+0.02)) continue;
      float cov=drip(d, rad, fj, grow, life)*life;
      vec3 sc=pick(fj);
      col=mix(col, sc, cov);
      a=max(a, cov);
    }
  }
  // Blindagem: nenhuma placa estoura em branco/preto. NaN/Inf viram 0; faixa 0..1.
  bvec3 bad=notEqual(col,col);
  col=mix(col, vec3(0.), vec3(bad));
  col=clamp(col, 0.0, 1.0);
  fragColor=vec4(col, clamp(a,0.,1.));
}`;
