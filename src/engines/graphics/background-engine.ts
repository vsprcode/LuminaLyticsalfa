/**
 * Motor gráfico (Fase 4): implementa o contrato GraphicsEngine (types.ts).
 *
 * Desenha as camadas 1 a 4 da seção 7.5 no canvas atrás da letra, nesta ordem (WEBGL_LAYERS):
 *   1. Fundo (shaders.ts) — cores, "aurora", texturas, movimento de câmera, desfoque controlado;
 *   2. Iluminação (lighting.ts) — ambiente, radial, raios, brilho localizado, pulsação, reativa;
 *   3. Partículas (particles.ts);
 *   4. Elementos decorativos (decor.ts).
 * Depois, quando viável, o bloom (bloom.ts) por cima das quatro. A letra (5), o destaque (6) e
 * as transições da letra (7) ficam no DOM/motor de animações; a transição entre fundos (7)
 * é feita aqui, por máscara ou esmaecimento.
 *
 * - Cada camada tem seu programa; se o de uma camada falhar, ela fica de fora e o resto segue
 *   (o erro aparece no painel). Se o do fundo falhar, cai na reserva em CSS.
 * - Qualidade adaptativa pelo FPS; abaixo do nível mais baixo, reserva. Bloom só em alta/média.
 * - Para de desenhar quando invisível (F10, página oculta, desligado).
 * - Perda do contexto WebGL: cai na reserva e tenta voltar.
 * - `renderStill()`: um quadro parado (miniaturas do painel). `react()`: gradientes reativos.
 * - `setAudio()` (Fase 5, seção 8.4): o áudio modula luz, partículas (movimento e escala),
 *   pulsação do fundo, gradientes, velocidade das animações e a "linha bass". O tempo do fundo e
 *   o das partículas avançam por relógios próprios, para a velocidade mudar sem saltos.
 */
import { DEFAULT_LOOK, type BackgroundLook } from './backgrounds.ts';
import { BLUR_FRAGMENT_SHADER, BRIGHT_FRAGMENT_SHADER, COMPOSITE_FRAGMENT_SHADER, bloomViable } from './bloom.ts';
import { DECOR_FRAGMENT_SHADER, hasDecor, type DecorSettings } from './decor.ts';
import { NO_MODULATION, type AudioModulation } from '../audio/reactions.ts';
import type { BassLineSettings } from '../audio/settings.ts';
import { BASS_BANDS } from '../audio/analysis.ts';
import { BASS_FRAGMENT_SHADER, HeartTrace, MAX_BEATS, MAX_RINGS, RingSpawner, bassY, focusSpan, sweepPhase } from './bass-visualizer.ts';
import { WEBGL_LAYERS } from './layers.ts';
import { LIGHT_FRAGMENT_SHADER, ReactiveEnvelope, pulseFactor } from './lighting.ts';
import { hexToRgb, isHexColor, rgbToHex, safePalette, type Palette, type Rgb } from './palette.ts';
import { PARTICLE_FRAGMENT_SHADER, PARTICLE_VERTEX_SHADER, particleCount } from './particles.ts';
import { AdaptiveQuality, fallbackRetryDelay, FpsMeter, renderSize, type QualityLevel, type QualityMode } from './quality.ts';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders.ts';
import { PAINT_FRAGMENT_SHADER, PAINT_MAX_HITS, PAINT_U, PaintReactor, type PaintHit } from './paint-reactive.ts';

export interface BackgroundStatus {
  /** webgl = desenhando com a placa de vídeo; fallback = gradiente estático; off = desligado. */
  renderer: 'webgl' | 'fallback' | 'off';
  level: QualityLevel;
  /** FPS do fundo no último segundo (null se não está desenhando). */
  fps: number | null;
  /** Motivo da reserva ou erro de uma camada (curto). */
  error: string | null;
}

/** Estado interno do fundo de tinta, só para o diagnóstico de uma tecla no telão. */
export interface PaintDebug {
  renderer: 'webgl' | 'fallback' | 'off';
  level: QualityLevel;
  fps: number | null;
  canvasW: number;
  canvasH: number;
  image: string | null;
  paintReady: boolean;
  paintFailed: boolean;
  texW: number;
  texH: number;
  clock: number;
  level2: number;
  drive: number;
  beat: boolean;
}

export interface BackgroundOptions {
  quality: QualityMode;
  /** Velocidade do movimento, 0 a 2. */
  speed: number;
  /** Escurecida atrás da letra, 0 a 1. */
  scrim: number;
  /** Aparência do fundo escolhido (camadas). Ausente = padrão (Violeta). */
  look?: BackgroundLook;
  /** Fundo escolhido; mudar o id dispara a transição (camada 7). */
  backgroundId?: string;
  /** Limite de quadros por segundo (prévia do painel: 30, para não pesar no PC do telão). */
  maxFps?: number;
}

export const TRANSITION_MS = 900;

/** Deriva e zoom lentos da câmera (7.1). Mesma conta usada no fundo e na paralaxe das partículas. */
export function cameraAt(t: number, amount: number): { x: number; y: number; zoom: number } {
  const a = Math.min(1, Math.max(0, amount));
  return {
    x: a * 0.05 * Math.sin(t * 0.031),
    y: a * 0.03 * Math.sin(t * 0.023 + 1),
    zoom: 1 + a * 0.04 * Math.sin(t * 0.017),
  };
}

type Loc = WebGLUniformLocation | null;
interface Program<K extends string> {
  program: WebGLProgram;
  u: Record<K, Loc>;
}

const BG_U = [
  'uTime', 'uRes', 'uBg', 'uC1', 'uC2', 'uSpeed', 'uScrim', 'uAurora', 'uAlpha', 'uReveal', 'uMask', 'uCam', 'uTexKind', 'uTexAmt', 'uBlur',
  'uBoost',
] as const;
const LIGHT_U = [
  'uTime', 'uRes', 'uFade', 'uScrim', 'uAmbColor', 'uAmb', 'uRadColor', 'uRad', 'uRadPos', 'uRadRadius', 'uRayColor', 'uRays', 'uRayAngle',
  'uPulse', 'uReact', 'uReactA', 'uReactB', 'uGlowColor', 'uGlow', 'uLineY', 'uSpread',
] as const;
const PART_U = [
  'uTime', 'uRes', 'uPSpeed', 'uMaxH', 'uPSize', 'uScrim', 'uPColor', 'uLineY', 'uSpread', 'uDown', 'uFade', 'uOpacity', 'uDir', 'uDepthBlur', 'uCam',
] as const;
const DECOR_U = [
  'uRes', 'uDecColor', 'uFade', 'uPulse', 'uLine', 'uLineY', 'uLineW', 'uLineThick', 'uFrame', 'uFrameInset', 'uFrameLen',
] as const;
const BASS_U = ['uRes', 'uTime', 'uStyle', 'uBands', 'uEnergy', 'uColorA', 'uColorB', 'uY', 'uWidth', 'uFade', 'uRings', 'uFocus', 'uBeats', 'uBeatAmp', 'uSweep'] as const;
const BRIGHT_U = ['uScene', 'uThreshold'] as const;

const BLUR_U = ['uSrc', 'uStep'] as const;
const COMP_U = ['uScene', 'uBloom', 'uStrength'] as const;

/** Variáveis que o motor envia a cada programa (os testes conferem que estão declaradas nos shaders). */
export const SHADER_UNIFORMS = { fundo: BG_U, iluminacao: LIGHT_U, particulas: PART_U, decorativos: DECOR_U, bass: BASS_U, bright: BRIGHT_U, blur: BLUR_U, composite: COMP_U, tinta: PAINT_U };

interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

const rgb = (hex: string, fallback: string): Rgb => hexToRgb(isHexColor(hex) ? hex : fallback);

/** Hash 0..1 estável para posicionar e variar os respingos (SVG). */
function splatHash(n: number): number {
  const x = Math.sin(n * 91.73 + 13.1) * 43758.5453;
  return x - Math.floor(x);
}

export class BackgroundEngine {
  readonly id = 'webgl-background';
  private canvas: HTMLCanvasElement | null = null;
  private host: HTMLElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private emptyVao: WebGLVertexArrayObject | null = null;
  private bg: Program<(typeof BG_U)[number]> | null = null;
  private light: Program<(typeof LIGHT_U)[number]> | null = null;
  private part: Program<(typeof PART_U)[number]> | null = null;
  private decor: Program<(typeof DECOR_U)[number]> | null = null;
  private bass: Program<(typeof BASS_U)[number]> | null = null;
  // Fundo "tinta que reage ao som" (Fase 9).
  private paint: Program<(typeof PAINT_U)[number]> | null = null;
  private readonly paintReactor = new PaintReactor();
  private readonly paintAges = new Float32Array(PAINT_MAX_HITS * 4);
  private readonly paintSeeds = new Float32Array(PAINT_MAX_HITS);
  /** Fundo de tinta: a IMAGEM agora é uma camada de HTML (fora do WebGL), imune à captura de tela;
   *  o WebGL só desenha os respingos (sem textura) e o bass por cima dela. */
  private paintLayer: HTMLDivElement | null = null;
  private paintImg: HTMLImageElement | null = null;
  private paintDisp: SVGElement | null = null;
  // Equalizador do bass em HTML (barras), na frente da imagem — imune à captura.
  private bassLayer: HTMLDivElement | null = null;
  private bassBars: HTMLDivElement[] = [];
  // Respingos de tinta em SVG, na frente da imagem — imunes à captura.
  private splatLayer: SVGElement | null = null;
  private readonly splatSeen = new Set<number>();
  private paintImgSrc = '';
  private paintReady = false; // a imagem (DOM) carregou
  private paintFailed = false; // a imagem (DOM) falhou ao carregar
  private paintTexW = 0; // tamanho natural da imagem (diagnóstico)
  private paintTexH = 0;
  private bands: Float32Array<ArrayBufferLike> = new Float32Array(BASS_BANDS);
  /** Região do foco no desenho do bass (0 = centro, 1 = ponta). Sem foco: tudo igual. */
  private focus: [number, number] = [0, 1];
  private paused = false;
  private readonly rings = new RingSpawner();
  private readonly ringAges = new Float32Array(MAX_RINGS);
  private readonly heart = new HeartTrace();
  private readonly beatAges = new Float32Array(MAX_BEATS);
  private readonly beatAmps = new Float32Array(MAX_BEATS);
  private bright: Program<(typeof BRIGHT_U)[number]> | null = null;
  private blur: Program<(typeof BLUR_U)[number]> | null = null;
  private comp: Program<(typeof COMP_U)[number]> | null = null;
  private scene: Target | null = null;
  private bloomA: Target | null = null;
  private bloomB: Target | null = null;
  private layerErrors: string[] = [];
  private previous: BackgroundLook | null = null;
  /** Como o fundo novo entra (definido pelo fundo que está entrando). */
  private previousTransition: BackgroundLook['transition'] = 'mascara';
  private transitionStart = 0;
  private readonly envelope = new ReactiveEnvelope();
  private lastFrameAt = 0;
  private audio: AudioModulation = NO_MODULATION;
  private bassLine: BassLineSettings | null = null;
  /** Relógios (s): fundo e partículas aceleram com o áudio sem saltar de posição. */
  private fundoClock = 0;
  private particleClock = 0;
  private raf = 0;
  private enabled = false;
  private visible = true;
  private quality: AdaptiveQuality;
  private options: BackgroundOptions;
  private status: BackgroundStatus = { renderer: 'off', level: 'high', fps: null, error: null };
  private readonly meter = new FpsMeter();
  /** Caiu na reserva por FPS baixo: tenta o WebGL de novo sozinho (nunca fica preso na reserva). */
  private fpsFallback = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private readonly startedAt = performance.now();
  onStatus: ((s: BackgroundStatus) => void) | null = null;

  constructor(options: BackgroundOptions) {
    this.options = options;
    this.quality = new AdaptiveQuality(options.quality);
  }

  /** Liga a tela de desenho. `host` recebe a classe de reserva (gradiente em CSS). */
  mount(canvas: HTMLCanvasElement, host: HTMLElement): void {
    this.canvas = canvas;
    this.host = host;
    this.ensurePaintLayer();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.teardownGl();
      this.toFallback('contexto WebGL perdido');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (!this.initGl()) return;
      this.setStatus({ renderer: 'webgl', error: this.layerError() });
      this.update();
    });
    document.addEventListener('visibilitychange', () => this.update());
  }

  configure(options: BackgroundOptions): void {
    const qualityChanged = options.quality !== this.options.quality;
    const changedBackground =
      options.backgroundId !== undefined && this.options.backgroundId !== undefined && options.backgroundId !== this.options.backgroundId;
    if (changedBackground && this.raf) {
      this.previous = this.look();
      this.previousTransition = (options.look ?? DEFAULT_LOOK).transition;
      this.transitionStart = performance.now();
    }
    this.options = options;
    if (qualityChanged) this.quality = new AdaptiveQuality(options.quality);
    this.applyFallbackColors();
    // Na reserva por FPS, trocar tema/fundo/qualidade é uma boa hora de tentar o WebGL de novo.
    if (this.fpsFallback && (qualityChanged || changedBackground || options.look !== undefined)) this.retryWebgl();
    this.update();
  }

  /** Gradientes reativos (7.3): 'text' = entrou um verso; 'calm' = letra saiu / F8 / F9. */
  react(kind: 'text' | 'calm'): void {
    this.envelope.trigger(kind);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.update();
  }

  /**
   * Pausar efeitos (Fase 7, etapa A): o laço de desenho para e o último quadro fica no telão;
   * ao voltar, os relógios continuam de onde pararam (sem salto).
   */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.update();
  }

  /** false em F10 (tela preta). */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.update();
  }

  /** Desenha um quadro parado no tempo `timeSec` (miniaturas). Não liga o laço de animação. */
  renderStill(timeSec = 8): boolean {
    if (!this.gl && !this.initGl()) return false;
    this.fundoClock = timeSec;
    this.particleClock = timeSec;
    this.lastFrameAt = 0;
    this.draw(this.startedAt + timeSec * 1000, true);
    return true;
  }

  /**
   * Reação ao áudio (Fase 5). `bassLine` = configuração do bass (null = desligado);
   * `bands` = espectro em 32 faixas (estilos ondas e equalizador).
   */
  setAudio(
    mod: AudioModulation,
    bassLine: BassLineSettings | null,
    bands?: Float32Array<ArrayBufferLike>,
    focusBand?: { fromHz: number; toHz: number },
  ): void {
    this.audio = mod;
    this.bassLine = bassLine;
    if (bands) this.bands = bands;
    this.focus = focusBand ? focusSpan(focusBand.fromHz, focusBand.toHz) : [0, 1];
  }

  get currentStatus(): BackgroundStatus {
    return { ...this.status };
  }

  /** Estado interno do fundo de tinta, para o diagnóstico de uma tecla no telão. Só leitura. */
  debugInfo(): PaintDebug {
    const c = this.canvas;
    const look = this.look();
    return {
      renderer: this.status.renderer,
      level: this.quality.level,
      fps: this.status.fps,
      canvasW: c?.width ?? 0,
      canvasH: c?.height ?? 0,
      image: look.image ? look.image.src : null,
      paintReady: this.paintReady,
      paintFailed: this.paintFailed,
      texW: this.paintTexW,
      texH: this.paintTexH,
      clock: Math.round(this.paintReactor.clock * 100) / 100,
      level2: Math.round(this.paintReactor.level * 100) / 100,
      drive: Math.round(this.audio.focusDrive * 100) / 100,
      beat: this.audio.beat,
    };
  }

  dispose(): void {
    this.clearRetry();
    this.stop();
    this.teardownGl();
  }

  private look(): BackgroundLook {
    return this.options.look ?? DEFAULT_LOOK;
  }

  // ---------- estado ----------

  /** Fundo de tinta (Fase 9): a imagem É o fundo do slide, então aparece mesmo com o "Fundo animado"
   *  desligado — aí fica parada (sem reação); ligada, reage ao som. */
  private hasImageLook(): boolean {
    return !!this.look().image;
  }

  private update(): void {
    const canvas = this.canvas;
    const host = this.host;
    if (!canvas || !host) return;
    // "Ativo" = o operador ligou o fundo animado OU é um tema de imagem (a imagem é o fundo).
    const active = this.enabled || this.hasImageLook();
    const show = active && this.visible;
    canvas.classList.toggle('bg--visible', show && this.status.renderer === 'webgl');
    host.classList.toggle('stage--fallback-bg', show && this.status.renderer === 'fallback');
    host.classList.toggle('stage--graphics', show);
    if (!active) {
      this.stop();
      this.setStatus({ renderer: 'off', fps: null });
      return;
    }
    if (this.status.renderer === 'off') {
      if (!this.gl && !this.initGl()) return;
      this.setStatus({ renderer: 'webgl', error: this.statusError() });
      canvas.classList.toggle('bg--visible', show);
    }
    const canDraw = show && !this.paused && !document.hidden && this.status.renderer === 'webgl';
    // Tema de imagem com o fundo animado DESLIGADO: desenha a imagem parada uma vez (sem laço).
    if (canDraw && !this.enabled && this.hasImageLook()) {
      this.stop();
      this.draw(performance.now(), true);
    } else if (canDraw) this.start();
    else this.stop();
  }

  private setStatus(patch: Partial<BackgroundStatus>): void {
    this.status = { ...this.status, ...patch, level: this.quality.level };
    this.onStatus?.(this.currentStatus);
  }

  private layerError(): string | null {
    return this.layerErrors.length ? this.layerErrors.join('; ') : null;
  }

  /** Nota do fundo de tinta (carregando/erro) + erros de camada, para o painel. */
  private statusError(): string | null {
    if (this.look().image) {
      if (this.paintFailed) return `tinta: a imagem não carregou (${this.look().image!.src})`;
      if (!this.paintReady) return 'tinta: carregando a imagem…';
    }
    return this.layerError();
  }

  private toFallback(reason: string): void {
    this.stop();
    this.applyFallbackColors();
    this.setStatus({ renderer: 'fallback', fps: null, error: reason });
    this.update();
  }

  private applyFallbackColors(): void {
    const host = this.host;
    if (!host) return;
    const p = safePalette(this.look().palette);
    host.style.setProperty('--bg-base', rgbToHex(p.background));
    host.style.setProperty('--bg-c1', rgbToHex(p.primary));
    host.style.setProperty('--bg-c2', rgbToHex(p.secondary));
  }

  // ---------- WebGL ----------

  private initGl(): boolean {
    const canvas = this.canvas;
    if (!canvas) return false;
    // alpha:true — nos temas de IMAGEM o canvas fica transparente para a imagem (camada de HTML)
    // aparecer atrás; o WebGL só desenha respingos e bass por cima. Nos temas por código, o fundo
    // opaco cobre tudo, então continua idêntico. premultipliedAlpha:false = compomos com alpha reto.
    // Sem preserveDrawingBuffer: o telão não é mais filmado (a captura filma a janelinha invisível).
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, powerPreference: 'default' });
    if (!gl) {
      this.toFallback('WebGL2 indisponível neste navegador/placa');
      return false;
    }
    const bg = buildProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER, BG_U);
    if (typeof bg === 'string') {
      this.toFallback(bg);
      return false;
    }
    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    // aPos fica no local 0 em todos os programas de tela cheia (bindAttribLocation em buildProgram).
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.emptyVao = gl.createVertexArray();
    this.gl = gl;
    this.bg = bg;
    this.layerErrors = [];
    const optional = <K extends string>(name: string, vs: string, fs: string, names: readonly K[]): Program<K> | null => {
      const p = buildProgram(gl, vs, fs, names);
      if (typeof p === 'string') {
        this.layerErrors.push(`${name} desligada (${p})`);
        return null;
      }
      return p;
    };
    this.light = optional('iluminação', VERTEX_SHADER, LIGHT_FRAGMENT_SHADER, LIGHT_U);
    this.part = optional('partículas', PARTICLE_VERTEX_SHADER, PARTICLE_FRAGMENT_SHADER, PART_U);
    this.decor = optional('decorativos', VERTEX_SHADER, DECOR_FRAGMENT_SHADER, DECOR_U);
    this.bass = optional('bass', VERTEX_SHADER, BASS_FRAGMENT_SHADER, BASS_U);
    // Programa dos respingos (sem textura): a imagem é a camada de HTML, não entra no WebGL.
    this.paint = optional('tinta', VERTEX_SHADER, PAINT_FRAGMENT_SHADER, PAINT_U);
    this.bright = optional('bloom', VERTEX_SHADER, BRIGHT_FRAGMENT_SHADER, BRIGHT_U);
    this.blur = this.bright ? optional('bloom', VERTEX_SHADER, BLUR_FRAGMENT_SHADER, BLUR_U) : null;
    this.comp = this.blur ? optional('bloom', VERTEX_SHADER, COMPOSITE_FRAGMENT_SHADER, COMP_U) : null;
    return true;
  }

  private teardownGl(): void {
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      for (const p of [this.bg, this.light, this.part, this.decor, this.bass, this.paint, this.bright, this.blur, this.comp]) if (p) gl.deleteProgram(p.program);
      for (const t of [this.scene, this.bloomA, this.bloomB]) if (t) deleteTarget(gl, t);
    }
    this.gl = null;
    this.bg = this.light = this.part = this.decor = this.bass = null;
    this.paint = null;
    this.bright = this.blur = this.comp = null;
    this.scene = this.bloomA = this.bloomB = null;
    this.quadVao = this.emptyVao = null;
  }

  private start(): void {
    if (this.raf) return;
    this.meter.reset(performance.now());
    this.lastFrameAt = 0;
    let lastDrawAt = 0;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const max = this.options.maxFps;
      if (max && now - lastDrawAt < 1000 / max - 2) return;
      lastDrawAt = now;
      this.draw(now);
      this.measure(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private draw(now: number, still = false): void {
    const gl = this.gl;
    const canvas = this.canvas;
    if (!gl || !canvas || !this.bg) return;
    const dpr = window.devicePixelRatio || 1;
    const size = renderSize(canvas.clientWidth * dpr, canvas.clientHeight * dpr, this.quality.level);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const time = (now - this.startedAt) / 1000;
    const dt = this.lastFrameAt ? Math.min(now - this.lastFrameAt, 100) : 16;
    this.lastFrameAt = now;
    const a = this.audio;
    if (!still) {
      const speed = Math.min(2, Math.max(0, this.options.speed));
      this.fundoClock += (dt / 1000) * speed * (1 + 0.6 * a.animation);
      this.particleClock += (dt / 1000) * (1 + 2.5 * a.particles);
    }
    const react = Math.max(this.envelope.update(dt), a.gradient);

    // Fundo de tinta (Fase 9): a imagem é carregada sempre (miniatura inclusive); o reator (batidas)
    // só avança ao vivo, para o silêncio ficar parado.
    const painting = !!this.look().image;
    if (painting) {
      this.ensurePaintDom(this.look().image!.src);
      if (!still && this.enabled) {
        this.paintReactor.update(dt, a.focusDrive, a.beat, a.pulse, time);
      }
      // A imagem (camada de HTML) reage por CSS: pulo/tremor/brilho a partir do reator.
      this.drivePaintDom(time, Math.max(0, this.look().image!.react), still);
      // Equalizador do bass em HTML, na frente da imagem.
      if (!still && this.enabled) this.updateBassDom(this.look());
      else this.hideBassDom();
      // Respingos de tinta (SVG) a cada batida detectada pelo reator.
      if (!still && this.enabled) this.syncSplatters(time, this.look());
      // Informa o painel se a imagem ainda não apareceu (ajuda a diagnosticar).
      const note = this.statusError();
      if (note !== this.status.error && this.status.renderer === 'webgl') this.setStatus({ error: note });
    } else {
      this.hidePaintDom();
      this.hideBassDom();
    }

    const current = this.look();
    let k = 1;
    if (this.previous) {
      k = Math.min(1, Math.max(0, (now - this.transitionStart) / TRANSITION_MS));
      if (k >= 1) this.previous = null;
    }
    const e = k * k * (3 - 2 * k);

    // Bloom (quando viável): desenha as camadas numa textura e soma o brilho desfocado por cima.
    const bloom = Math.max(current.lighting.bloom * (current.layers.iluminacao ? 1 : 0), 0);
    const useBloom = bloomViable(this.quality.level, bloom) && !!this.comp;
    const W = canvas.width;
    const H = canvas.height;
    if (useBloom) {
      this.scene = ensureTarget(gl, this.scene, W, H);
      this.bloomA = ensureTarget(gl, this.bloomA, Math.max(1, W >> 2), Math.max(1, H >> 2));
      this.bloomB = ensureTarget(gl, this.bloomB, Math.max(1, W >> 2), Math.max(1, H >> 2));
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // Em tema de imagem, limpa TRANSPARENTE (a imagem é a camada de HTML atrás); nos demais,
      // o fundo opaco cobre tudo logo em seguida, então a cor da limpeza não aparece.
      gl.clearColor(0, 0, 0, this.look().image ? 0 : 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.viewport(0, 0, W, H);

    if (this.previous) {
      // Camada 7: o fundo antigo fica inteiro embaixo; o novo entra por máscara ou esmaecendo.
      // Luz, partículas e decorativos do antigo somem enquanto os do novo surgem.
      const mask = this.previousTransition === 'mascara' ? 1 : 0;
      this.drawLook(gl, W, H, this.previous, time, 1, 1 - e, 1, 0, react);
      this.drawLook(gl, W, H, current, time, mask ? 1 : e, e, k, mask, react);
    } else {
      this.drawLook(gl, W, H, current, time, 1, 1, 1, 0, react);
    }

    if (useBloom) this.applyBloom(gl, W, H, bloom, current.lighting.bloomThreshold);
    gl.bindVertexArray(null);
  }

  /**
   * Camadas 1–4 de um fundo, na ordem da 7.5. `fundoAlpha` = opacidade da camada 1;
   * `fade` = opacidade das camadas 2–4; `reveal`/`mask` = entrada do fundo por máscara.
   */
  private drawLook(
    gl: WebGL2RenderingContext,
    W: number,
    H: number,
    look: BackgroundLook,
    time: number,
    fundoAlpha: number,
    fade: number,
    reveal: number,
    mask: number,
    react: number,
  ): void {
    // O fundo anda no seu relógio (velocidade × áudio); `uSpeed` = 1 porque o relógio já inclui a velocidade.
    const t = this.fundoClock;
    const cam = cameraAt(t, look.surface.camera);
    const pulse = pulseFactor(time, look.lighting.pulse, look.lighting.pulsePeriod) * (1 + 0.6 * this.audio.light);
    for (const layer of WEBGL_LAYERS) {
      if (layer === 'fundo') this.drawFundo(gl, W, H, look, t, fundoAlpha, reveal, mask, cam);
      // Modo tinta (imagem): só o fundo e o bass; luz, partículas e decor ficam desligados.
      else if (look.image && layer !== 'decorativos') { /* pulado no modo tinta */ }
      else if (layer === 'iluminacao' && look.layers.iluminacao) this.drawLight(gl, W, H, look, time, fade, pulse, react);
      else if (layer === 'particulas' && look.layers.particulas) this.drawParticles(gl, W, H, look, this.particleClock, fade, cam);
      else if (layer === 'decorativos') {
        if (!look.image && look.layers.decorativos) this.drawDecor(gl, W, H, look.decor, fade, pulse, 1 + 0.5 * this.audio.scale);
        // Bass: nos temas de imagem, a imagem fica NA FRENTE do canvas, então o bass ficaria escondido
        // — por ora não desenha (volta quando resolvermos mostrar a imagem E o bass juntos).
        if (!look.image) {
          if (this.bassLine?.style === 'linha') this.drawDecor(gl, W, H, bassLineDecor(this.bassLine, this.audio.bassLine), fade, 1, 1);
          else if (this.bassLine) this.drawBass(gl, W, H, look, time, fade);
        }
      }
    }
  }

  private drawFundo(
    gl: WebGL2RenderingContext,
    W: number,
    H: number,
    look: BackgroundLook,
    time: number,
    alpha: number,
    reveal: number,
    mask: number,
    cam: { x: number; y: number; zoom: number },
  ): void {
    if (look.image) {
      // A imagem é a camada de HTML atrás do canvas. Aqui no WebGL, só os respingos (sem textura),
      // sobre o canvas transparente, QUANDO a imagem já apareceu. Enquanto carrega (ou se falhou),
      // desenha o fundo base do tema, para nunca ficar preto.
      // Imagem na frente do canvas: quando ela já apareceu, não há o que desenhar no canvas (ficaria
      // escondido). Enquanto carrega, mostra o fundo base (a camada da imagem ainda está invisível).
      if (!this.paintReady) this.drawBaseFallback(gl, W, H, look, time);
      return;
    }
    const { program, u } = this.bg!;
    const p = safePalette(look.palette as Palette);
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    const blend = alpha < 1 || (mask > 0 && reveal < 1);
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // mantém alpha=1 (opaco) com alpha:true
    }
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform3fv(u.uBg, p.background);
    gl.uniform3fv(u.uC1, p.primary);
    gl.uniform3fv(u.uC2, p.secondary);
    gl.uniform1f(u.uSpeed, 1);
    gl.uniform1f(u.uScrim, Math.min(1, Math.max(0, this.options.scrim)));
    gl.uniform1f(u.uAurora, Math.min(1, Math.max(0, look.aurora)));
    gl.uniform1f(u.uBoost, 0.25 * this.audio.pulse);
    gl.uniform1f(u.uAlpha, mask > 0 ? 1 : alpha);
    gl.uniform1f(u.uReveal, reveal);
    gl.uniform1f(u.uMask, mask);
    gl.uniform3f(u.uCam, cam.x, cam.y, cam.zoom);
    gl.uniform1f(u.uTexKind, look.surface.texture === 'grain' ? 1 : look.surface.texture === 'nevoa' ? 2 : 0);
    gl.uniform1f(u.uTexAmt, look.surface.textureAmount);
    gl.uniform1f(u.uBlur, look.surface.blur);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (blend) gl.disable(gl.BLEND);
  }

  /** Respingos do fundo de tinta: desenha SÓ as gotas (sem textura) em cores da paleta, sobre o
   *  canvas transparente — a imagem aparece atrás (camada de HTML). Imune à captura de tela. */
  private drawSplatter(gl: WebGL2RenderingContext, W: number, H: number, look: BackgroundLook, time: number): void {
    const { program, u } = this.paint!;
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uSplatter, Math.max(0, look.image!.splatter));
    const pal = safePalette(look.palette as Palette);
    gl.uniform3fv(u.uCol1, pal.primary);
    gl.uniform3fv(u.uCol2, pal.secondary);
    // Terceira cor: a primária puxada para o claro (respingos de "destaque" molhado).
    gl.uniform3f(
      u.uCol3,
      Math.min(1, pal.primary[0]! * 0.5 + 0.55),
      Math.min(1, pal.primary[1]! * 0.5 + 0.55),
      Math.min(1, pal.primary[2]! * 0.5 + 0.55),
    );
    this.paintReactor.fill(time, this.paintAges, this.paintSeeds);
    gl.uniform4fv(u.uHit, this.paintAges);
    gl.uniform1fv(u.uSeed, this.paintSeeds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  /** Imagem (DOM) falhou ao carregar: desenha o fundo base do tema no WebGL, para não ficar preto. */
  private drawBaseFallback(gl: WebGL2RenderingContext, W: number, H: number, look: BackgroundLook, time: number): void {
    const { program, u } = this.bg!;
    const pal = safePalette(look.palette as Palette);
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform3fv(u.uBg, pal.background);
    gl.uniform3fv(u.uC1, pal.primary);
    gl.uniform3fv(u.uC2, pal.secondary);
    gl.uniform1f(u.uSpeed, 1);
    gl.uniform1f(u.uScrim, Math.min(1, Math.max(0, this.options.scrim)));
    gl.uniform1f(u.uAurora, 0.25);
    gl.uniform1f(u.uBoost, 0);
    gl.uniform1f(u.uAlpha, 1);
    gl.uniform1f(u.uReveal, 1);
    gl.uniform1f(u.uMask, 0);
    gl.uniform3fv(u.uCam, [0, 0, 0]);
    gl.uniform1f(u.uTexKind, 0);
    gl.uniform1f(u.uTexAmt, 0);
    gl.uniform1f(u.uBlur, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Onde as camadas de HTML (imagem/onda, equalizador, respingos) são penduradas: o container do
   *  canvas (telão: o palco; miniatura: a .thumb-media), para ficarem do tamanho do canvas e serem
   *  recortadas por ele — não vazam para o painel. */
  private layerHost(): HTMLElement {
    return (this.canvas?.parentElement as HTMLElement | null) ?? this.host!;
  }

  /** Cria a camada de HTML do fundo de tinta, NA FRENTE do canvas: um <img> com a imagem e um
   *  filtro SVG de ONDA (distorção por pixel). Fica na frente porque a transparência do canvas WebGL
   *  não funciona nesta placa (o canvas opaco cobria a imagem). A letra (z-index 1) continua por cima.
   *  O ruído do filtro é gerado UMA vez; o motor anima só a intensidade por quadro — leve. */
  private ensurePaintLayer(): void {
    if (this.paintLayer || !this.host || typeof document === 'undefined') return;
    const layer = document.createElement('div');
    layer.className = 'paint-bg';
    layer.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.className = 'paint-bg__img';
    img.alt = '';
    layer.appendChild(img);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    (svg as SVGElement).style.position = 'absolute';
    const defs = document.createElementNS(NS, 'defs');
    const filter = document.createElementNS(NS, 'filter');
    filter.setAttribute('id', 'paint-wave');
    filter.setAttribute('x', '-8%');
    filter.setAttribute('y', '-8%');
    filter.setAttribute('width', '116%');
    filter.setAttribute('height', '116%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const turb = document.createElementNS(NS, 'feTurbulence');
    turb.setAttribute('type', 'fractalNoise');
    turb.setAttribute('baseFrequency', '0.011 0.017');
    turb.setAttribute('numOctaves', '2');
    turb.setAttribute('seed', '7');
    turb.setAttribute('stitchTiles', 'stitch');
    turb.setAttribute('result', 'n');
    const disp = document.createElementNS(NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 'n');
    disp.setAttribute('scale', '0');
    disp.setAttribute('xChannelSelector', 'R');
    disp.setAttribute('yChannelSelector', 'G');
    filter.appendChild(turb);
    filter.appendChild(disp);
    defs.appendChild(filter);
    svg.appendChild(defs);
    layer.appendChild(svg);
    this.layerHost().appendChild(layer); // no container do canvas (telão: palco; miniatura: .thumb-media)
    this.paintLayer = layer;
    this.paintImg = img;
    this.paintDisp = disp as SVGElement;
  }

  /** Aponta o <img> da camada para a imagem do tema (uma vez por src) e detecta carga/erro. */
  private ensurePaintDom(src: string): void {
    this.ensurePaintLayer();
    const img = this.paintImg;
    if (!img || src === this.paintImgSrc) return;
    this.paintImgSrc = src;
    this.paintReady = false;
    this.paintFailed = false;
    img.onload = () => {
      if (this.paintImgSrc !== src) return;
      this.paintReady = true;
      this.paintFailed = false;
      this.paintTexW = img.naturalWidth || 0;
      this.paintTexH = img.naturalHeight || 0;
      this.update();
    };
    img.onerror = () => {
      if (this.paintImgSrc === src) {
        this.paintFailed = true;
        this.update();
      }
    };
    img.src = src;
  }

  /** Anima a imagem por CSS + a ONDA (filtro SVG) a partir do reator: a onda ondula por pixel e
   *  salta na batida; a imagem pulsa e tem um brilho. Silêncio / miniatura / fundo animado desligado
   *  = onda bem leve e imagem parada. Só muda o 'scale' do filtro por quadro (barato). */
  private drivePaintDom(time: number, react: number, still: boolean): void {
    const layer = this.paintLayer;
    const img = this.paintImg;
    if (!layer || !img) return;
    layer.classList.toggle('paint-bg--visible', this.paintReady);
    if (still || !this.enabled) {
      img.style.transform = 'scale(1.06)';
      img.style.filter = 'url(#paint-wave) brightness(1)';
      this.paintDisp?.setAttribute('scale', '6');
      return;
    }
    const m = this.paintReactor.motion(time);
    const punch = Math.min(1.3, m.punch) * react;
    // Onda: intensidade = base (parada) + salto na batida. Só o 'scale' do filtro muda.
    this.paintDisp?.setAttribute('scale', (8 + 42 * punch).toFixed(1));
    // Pulo + deriva lenta + brilho por CSS (GPU, barato). O tremor fino fica por conta da onda.
    const dx = m.driftX * 0.6 * react;
    const dy = m.driftY * 0.6 * react;
    img.style.transform = `translate3d(${dx.toFixed(2)}%, ${dy.toFixed(2)}%, 0) scale(${(1.06 + 0.035 * punch).toFixed(3)})`;
    img.style.filter = `url(#paint-wave) brightness(${(1 + 0.18 * m.flash * react).toFixed(3)})`;
  }

  /** Esconde a camada da imagem (tema sem imagem) e esquece o src, para recarregar se voltar. */
  private hidePaintDom(): void {
    const layer = this.paintLayer;
    if (!layer) return;
    layer.classList.remove('paint-bg--visible');
    if (this.paintImgSrc) {
      this.paintImgSrc = '';
      if (this.paintImg) {
        this.paintImg.removeAttribute('src');
        this.paintImg.style.transform = '';
        this.paintImg.style.filter = '';
      }
    }
  }

  /** Cria o equalizador do bass em HTML (barras), NA FRENTE da imagem — imune à captura e sem
   *  depender da transparência do WebGL. Barras espelhadas: graves no centro, agudos nas pontas. */
  private ensureBassLayer(): void {
    if (this.bassLayer || !this.host || typeof document === 'undefined') return;
    const layer = document.createElement('div');
    layer.className = 'bass-dom';
    layer.setAttribute('aria-hidden', 'true');
    const bars: HTMLDivElement[] = [];
    for (let i = 0; i < 63; i++) {
      const bar = document.createElement('div');
      bar.className = 'bass-dom__bar';
      layer.appendChild(bar);
      bars.push(bar);
    }
    this.layerHost().appendChild(layer); // no container do canvas, na frente da imagem
    this.bassLayer = layer;
    this.bassBars = bars;
  }

  /** Atualiza as barras do equalizador HTML a partir do espectro (this.bands). Só no estilo
   *  'equalizador' por ora (os outros estilos virão depois). Graves no centro (mais altas). */
  private updateBassDom(look: BackgroundLook): void {
    const bl = this.bassLine;
    if (!bl || bl.style !== 'equalizador') {
      this.hideBassDom();
      return;
    }
    this.ensureBassLayer();
    const layer = this.bassLayer;
    if (!layer) return;
    layer.classList.add('bass-dom--visible');
    layer.style.bottom = `${(Math.min(0.95, Math.max(0.05, bl.y)) * 100).toFixed(1)}%`;
    const pal = safePalette(look.palette as Palette);
    layer.style.setProperty('--bass-c1', isHexColor(bl.color) ? bl.color : rgbToHex(pal.primary));
    layer.style.setProperty('--bass-c2', rgbToHex(pal.secondary));
    const bars = this.bassBars;
    const center = (bars.length - 1) / 2;
    const n = this.bands.length;
    const boost = 1 + 0.8 * this.audio.bassLine;
    for (let i = 0; i < bars.length; i++) {
      const band = Math.min(n - 1, Math.round(Math.abs(i - center)));
      const v = Math.max(0.03, Math.min(1, (this.bands[band] ?? 0) * boost));
      const bar = bars[i]!;
      bar.style.transform = `scaleY(${v.toFixed(3)})`;
      bar.style.opacity = (0.3 + 0.7 * v).toFixed(2);
    }
  }

  /** Esconde o equalizador HTML (tema sem imagem, ou fundo animado desligado). */
  private hideBassDom(): void {
    if (this.bassLayer) this.bassLayer.classList.remove('bass-dom--visible');
  }

  /** Camada SVG dos respingos, NA FRENTE da imagem. Um filtro de ruído (gerado uma vez) deixa as
   *  bordas orgânicas (cara de tinta de verdade, não bolinha). A letra (z-index 1) fica por cima. */
  private ensureSplatterLayer(): void {
    if (this.splatLayer || !this.host || typeof document === 'undefined') return;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'splat-layer');
    svg.setAttribute('viewBox', '0 0 160 90');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const defs = document.createElementNS(NS, 'defs');
    const filter = document.createElementNS(NS, 'filter');
    filter.setAttribute('id', 'splat-rough');
    filter.setAttribute('x', '-40%');
    filter.setAttribute('y', '-40%');
    filter.setAttribute('width', '180%');
    filter.setAttribute('height', '180%');
    const turb = document.createElementNS(NS, 'feTurbulence');
    turb.setAttribute('type', 'fractalNoise');
    turb.setAttribute('baseFrequency', '0.16');
    turb.setAttribute('numOctaves', '2');
    turb.setAttribute('seed', '11');
    turb.setAttribute('result', 'n');
    const disp = document.createElementNS(NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 'n');
    disp.setAttribute('scale', '2.2');
    filter.appendChild(turb);
    filter.appendChild(disp);
    defs.appendChild(filter);
    svg.appendChild(defs);
    this.layerHost().appendChild(svg); // no container do canvas
    this.splatLayer = svg;
  }

  /** Para cada batida nova do reator, cria um respingo em SVG; cada um some sozinho (animação CSS).
   *  Limita o total vivo e limpa as chaves antigas. */
  private syncSplatters(time: number, look: BackgroundLook): void {
    this.ensureSplatterLayer();
    const svg = this.splatLayer;
    if (!svg) return;
    for (const h of this.paintReactor.hits()) {
      if (this.splatSeen.has(h.t)) continue;
      this.splatSeen.add(h.t);
      if (svg.childElementCount < 16) this.spawnSplatter(h, look);
    }
    if (this.splatSeen.size > 64) {
      for (const t of this.splatSeen) if (t < time - 5) this.splatSeen.delete(t);
    }
  }

  private spawnSplatter(h: PaintHit, look: BackgroundLook): void {
    const svg = this.splatLayer;
    if (!svg || typeof document === 'undefined') return;
    const NS = 'http://www.w3.org/2000/svg';
    const pal = safePalette(look.palette as Palette);
    const cols = [rgbToHex(pal.primary), rgbToHex(pal.secondary), '#ffffff'];
    const col = cols[Math.floor(splatHash(h.seed) * 3) % 3]!;
    const cx = Math.min(150, Math.max(10, 80 + h.x * 120));
    const cy = Math.min(82, Math.max(8, 45 - h.y * 60));
    const amp = Math.max(0.3, h.amp);
    const base = 1.6 + 3.0 * amp; // raio base (unidades do viewBox 160x90)
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'splat');
    g.setAttribute('filter', 'url(#splat-rough)');
    const circle = (x: number, y: number, r: number): void => {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', x.toFixed(2));
      c.setAttribute('cy', y.toFixed(2));
      c.setAttribute('r', Math.max(0.4, r).toFixed(2));
      c.setAttribute('fill', col);
      g.appendChild(c);
    };
    circle(cx, cy, base); // corpo
    const drops = 6 + Math.floor(splatHash(h.seed * 1.7) * 7);
    for (let i = 0; i < drops; i++) {
      const a = splatHash(h.seed + i * 3.1) * 6.2832;
      const d = base * (0.7 + 3.4 * splatHash(h.seed + i * 1.9) * splatHash(h.seed + i * 1.9));
      const r = base * (0.12 + 0.42 * splatHash(h.seed + i * 2.7));
      circle(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r);
    }
    g.addEventListener('animationend', () => g.remove());
    svg.appendChild(g);
  }

  private drawLight(gl: WebGL2RenderingContext, W: number, H: number, look: BackgroundLook, time: number, fade: number, pulse: number, react: number): void {
    const L = look.lighting;
    const ps = look.particles;
    const al = this.audio.light;
    const glow = (ps.enabled ? ps.floorGlow : 0) * (1 + 0.8 * al);
    // Áudio (8.4 "intensidade da iluminação"): reforça as luzes do fundo e, se ele não tiver
    // luz própria, acende uma luz ambiente na cor secundária.
    const ambient = L.ambient + 0.06 * al;
    const reactive = Math.max(L.reactive, this.audio.gradient > 0 ? 1 : 0);
    const any = ambient + L.radial + L.rays + glow + reactive * react > 0.001;
    if (!this.light || !any || fade <= 0.001) return;
    const { program, u } = this.light;
    const p = safePalette(look.palette);
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE); // luz somada
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uScrim, Math.min(1, Math.max(0, this.options.scrim)));
    gl.uniform3fv(u.uAmbColor, L.ambient > 0 ? rgb(L.ambientColor, '#ffffff') : ps.enabled && look.aurora < 0.5 ? rgb(ps.color, '#ffffff') : p.secondary);
    gl.uniform1f(u.uAmb, ambient);
    gl.uniform3fv(u.uRadColor, rgb(L.radialColor, '#ffffff'));
    gl.uniform1f(u.uRad, L.radial * (1 + al));
    gl.uniform2f(u.uRadPos, L.radialX, L.radialY);
    gl.uniform1f(u.uRadRadius, L.radialRadius);
    gl.uniform3fv(u.uRayColor, rgb(L.raysColor, '#ffffff'));
    gl.uniform1f(u.uRays, L.rays * (1 + al));
    gl.uniform1f(u.uRayAngle, L.raysAngle);
    gl.uniform1f(u.uPulse, pulse);
    gl.uniform1f(u.uReact, react * reactive);
    gl.uniform3fv(u.uReactA, p.primary);
    gl.uniform3fv(u.uReactB, p.secondary);
    gl.uniform3fv(u.uGlowColor, rgb(ps.color, '#ffcf7a'));
    gl.uniform1f(u.uGlow, glow);
    gl.uniform1f(u.uLineY, ps.lineY);
    gl.uniform1f(u.uSpread, ps.spread);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private drawParticles(
    gl: WebGL2RenderingContext,
    W: number,
    H: number,
    look: BackgroundLook,
    time: number,
    fade: number,
    cam: { x: number; y: number },
  ): void {
    const ps = look.particles;
    const count = ps.enabled && fade > 0.001 ? particleCount(this.quality.level, ps.density) : 0;
    if (count === 0 || !this.part) return;
    const { program, u } = this.part;
    gl.useProgram(program);
    gl.bindVertexArray(this.emptyVao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE); // luz somada ao fundo
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uPSpeed, ps.speed);
    gl.uniform1f(u.uMaxH, ps.maxHeight);
    gl.uniform1f(u.uPSize, ps.size * (1 + 0.35 * this.audio.scale));
    gl.uniform1f(u.uScrim, Math.min(1, Math.max(0, this.options.scrim)));
    gl.uniform3fv(u.uPColor, rgb(ps.color, '#ffcf7a'));
    gl.uniform1f(u.uLineY, ps.lineY);
    gl.uniform1f(u.uSpread, ps.spread);
    gl.uniform1f(u.uDown, ps.downShare);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uOpacity, Math.min(1, ps.opacity * (1 + 0.4 * this.audio.particles)));
    gl.uniform1f(u.uDir, ps.direction);
    gl.uniform1f(u.uDepthBlur, ps.depthBlur);
    gl.uniform2f(u.uCam, -cam.x * 0.5, -cam.y * 0.5);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
  }

  private drawDecor(gl: WebGL2RenderingContext, W: number, H: number, d: DecorSettings, fade: number, pulse: number, scale: number): void {
    if (!this.decor || !hasDecor(d) || fade <= 0.001) return;
    const { program, u } = this.decor;
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform3fv(u.uDecColor, rgb(d.color, '#ffffff'));
    gl.uniform1f(u.uFade, fade);
    gl.uniform1f(u.uPulse, pulse);
    gl.uniform1f(u.uLine, d.line);
    gl.uniform1f(u.uLineY, d.lineY);
    gl.uniform1f(u.uLineW, d.lineWidth * scale);
    gl.uniform1f(u.uLineThick, d.lineThickness * scale);
    gl.uniform1f(u.uFrame, d.frame);
    gl.uniform1f(u.uFrameInset, d.frameInset);
    gl.uniform1f(u.uFrameLen, d.frameLength * scale);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private drawBass(gl: WebGL2RenderingContext, W: number, H: number, look: BackgroundLook, time: number, fade: number): void {
    const b = this.bassLine;
    if (!b || !this.bass || fade <= 0.001) return;
    const { program, u } = this.bass;
    const energy = this.audio.bassLine;
    const starts = b.style === 'gravitacional' ? this.rings.update(energy, time) : [];
    for (let i = 0; i < MAX_RINGS; i++) this.ringAges[i] = i < starts.length ? time - starts[i]! : -1;
    const beats = b.style === 'cardiaco' ? this.heart.update(energy, time) : [];
    for (let i = 0; i < MAX_BEATS; i++) {
      this.beatAges[i] = i < beats.length ? time - beats[i]!.t : -1;
      this.beatAmps[i] = i < beats.length ? beats[i]!.amp : 0;
    }
    const style = b.style === 'ondas' ? 1 : b.style === 'equalizador' ? 2 : b.style === 'gravitacional' ? 3 : 4;
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uStyle, style);
    gl.uniform1fv(u.uBands, this.bands);
    gl.uniform1f(u.uEnergy, energy);
    gl.uniform3fv(u.uColorA, rgb(b.color, '#ffffff'));
    gl.uniform3fv(u.uColorB, safePalette(look.palette).secondary);
    gl.uniform1f(u.uY, bassY(b.style, b.y));
    gl.uniform1f(u.uWidth, b.style === 'ondas' ? 0.48 : 0.42);
    gl.uniform1f(u.uFade, fade);
    gl.uniform1fv(u.uRings, this.ringAges);
    gl.uniform2f(u.uFocus, this.focus[0], this.focus[1]);
    gl.uniform1fv(u.uBeats, this.beatAges);
    gl.uniform1fv(u.uBeatAmp, this.beatAmps);
    gl.uniform1f(u.uSweep, sweepPhase(time));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private applyBloom(gl: WebGL2RenderingContext, W: number, H: number, strength: number, threshold: number): void {
    const scene = this.scene!;
    const A = this.bloomA!;
    const Bt = this.bloomB!;
    gl.bindVertexArray(this.quadVao);
    // 1. só o que é claro, em 1/4 da resolução
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fbo);
    gl.viewport(0, 0, A.w, A.h);
    gl.useProgram(this.bright!.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(this.bright!.u.uScene, 0);
    gl.uniform1f(this.bright!.u.uThreshold, threshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. desfoque horizontal e vertical
    gl.useProgram(this.blur!.program);
    gl.uniform1i(this.blur!.u.uSrc, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, Bt.fbo);
    gl.bindTexture(gl.TEXTURE_2D, A.tex);
    gl.uniform2f(this.blur!.u.uStep, 1 / A.w, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fbo);
    gl.bindTexture(gl.TEXTURE_2D, Bt.tex);
    gl.uniform2f(this.blur!.u.uStep, 0, 1 / A.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 3. junta na tela
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.comp!.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, A.tex);
    gl.uniform1i(this.comp!.u.uScene, 0);
    gl.uniform1i(this.comp!.u.uBloom, 1);
    gl.uniform1f(this.comp!.u.uStrength, strength);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  private measure(now: number): void {
    const fps = this.meter.frame(now);
    if (fps === null) return;
    const decision = this.quality.report(fps);
    if (decision.fallback) {
      this.teardownGl();
      this.toFallback(`FPS baixo mesmo na qualidade mínima (${Math.round(fps)} FPS)`);
      this.fpsFallback = true;
      this.scheduleRetry();
      return;
    }
    if (this.status.renderer === 'webgl' && this.retryAttempt > 0 && fps >= 50) this.retryAttempt = 0; // voltou bem
    this.setStatus({ fps: Math.round(fps), error: this.statusError() });
  }

  private scheduleRetry(): void {
    this.clearRetry();
    const delay = fallbackRetryDelay(this.retryAttempt);
    this.retryAttempt++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.retryWebgl();
    }, delay);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** Sai da reserva por FPS e tenta o WebGL de novo (qualidade volta a se ajustar do zero). */
  private retryWebgl(): void {
    if (!this.fpsFallback) return;
    this.clearRetry();
    this.fpsFallback = false;
    this.quality = new AdaptiveQuality(this.options.quality);
    this.setStatus({ renderer: 'off', fps: null, error: null });
    this.update();
  }
}

/**
 * Linha bass: com graves fortes ela se alonga, engrossa e brilha; sem graves fica um fio discreto.
 * `energy` 0 a 1 (reactions.ts). Brilho máximo 0,7, para não competir com a letra.
 */
export function bassLineDecor(b: BassLineSettings, energy: number): DecorSettings {
  const e = Math.min(1, Math.max(0, energy));
  return {
    color: b.color,
    line: 0.12 + 0.58 * e,
    lineY: b.y,
    lineWidth: b.width * (0.3 + 0.7 * e),
    lineThickness: b.thickness * (1 + 1.5 * e),
    frame: 0,
    frameInset: 0.06,
    frameLength: 0.08,
  };
}

function ensureTarget(gl: WebGL2RenderingContext, t: Target | null, w: number, h: number): Target {
  if (t && t.w === w && t.h === h) return t;
  if (t) deleteTarget(gl, t);
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { fbo, tex, w, h };
}

function deleteTarget(gl: WebGL2RenderingContext, t: Target): void {
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | string {
  const shader = gl.createShader(type);
  if (!shader) return 'falha ao criar shader';
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'sem detalhes';
    gl.deleteShader(shader);
    return `erro no shader: ${log.slice(0, 200)}`;
  }
  return shader;
}

/** Programa pronto com as variáveis localizadas, ou o texto do erro (compilação/ligação). */
function buildProgram<K extends string>(gl: WebGL2RenderingContext, vertex: string, fragment: string, names: readonly K[]): Program<K> | string {
  const vs = compile(gl, gl.VERTEX_SHADER, vertex);
  if (typeof vs === 'string') return vs;
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
  if (typeof fs === 'string') return fs;
  const program = gl.createProgram();
  if (!program) return 'falha ao criar programa';
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'sem detalhes';
    return `erro ao ligar o shader: ${log.slice(0, 200)}`;
  }
  const u = {} as Record<K, Loc>;
  for (const n of names) u[n] = gl.getUniformLocation(program, n);
  return { program, u };
}
