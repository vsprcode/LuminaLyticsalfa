/**
 * Protocolo interno entre o servidor local, a janela de projeção e o painel.
 * Este arquivo é compartilhado por Node e navegador: não importar nada específico de plataforma.
 */

/** Estados públicos da apresentação (ver docs/arquitetura.md, "Máquina de estados"). */
import type { BackgroundDef, BackgroundLook } from '../engines/graphics/backgrounds.ts';
import type { AudioSettings } from '../engines/audio/settings.ts';

export const APP_STATES = [
  'DISCONNECTED',
  'CONNECTING',
  'CONNECTED',
  'PRESENTING',
  'TEXT_HIDDEN',
  'BLACK_SCREEN',
  'PRESENTATION_ENDED',
  'UNKNOWN',
  'ERROR',
] as const;
export type AppState = (typeof APP_STATES)[number];

/** O que a janela de projeção deve mostrar. */
export type DisplayMode = 'text' | 'clear' | 'black';

export interface DisplayDecision {
  mode: DisplayMode;
  /** Linhas exatamente como serão exibidas (só em mode = 'text'). */
  lines: string[];
  /** Identidade do slide de origem (id da apresentação + número do slide). */
  slideKey: string | null;
  /** Motivo legível da decisão, para diagnóstico. */
  reason: string;
}

export interface DisplayTiming {
  /** Momento em que a mudança foi percebida pelo adaptador (resposta da consulta leve). */
  detectedAt: number;
  /** Fim do processamento (normalização + máquina de estados + montagem do comando). */
  processedAt: number;
  /** Envio pelo WebSocket. */
  sentAt: number;
  /** Envio da consulta que revelou a mudança. */
  pollSentAt: number | null;
  /** Duração da consulta completa (include_slides) feita após detectar a mudança. */
  fullFetchMs: number | null;
}

export interface DisplayCommand {
  /** Sequência monotônica por execução do servidor. */
  seq: number;
  bootId: string;
  decision: DisplayDecision;
  /** Animar a entrada? false quando o texto é idêntico ao anterior e a configuração pede para não reanimar. */
  animate: boolean;
  animation: AnimationSettings;
  /** Composição tipográfica (Fase 3). Ausente em servidores antigos: a projeção usa o padrão. */
  typography?: TypographySettings;
  /** Fundo animado (Fase 4). Ausente em servidores antigos: fundo desligado. */
  graphics?: GraphicsSettings;
  timing: DisplayTiming;
}

/** Motor gráfico (Fase 4). */
export type GraphicsSettings = BackgroundLook & {
  /** Fundo animado ligado (botão do painel, com memória). */
  enabled: boolean;
  /** Fundo escolhido no seletor (id de themes/fundos.json). O servidor preenche a aparência (BackgroundLook) a partir dele. */
  background: string;
  quality: 'auto' | 'high' | 'medium' | 'low';
  /** Velocidade do movimento, 0 a 2. */
  speed: number;
  /** Escurecida atrás da letra, 0 a 1. */
  scrim: number;
};

/** Estado do fundo informado pela projeção (diagnóstico no painel). */
export interface GraphicsReport {
  renderer: 'webgl' | 'fallback' | 'off';
  level: 'high' | 'medium' | 'low';
  fps: number | null;
  error: string | null;
}

/** Motor tipográfico (Fase 3). */
/** Textura da letra (Fase 9): dá grão/pincelada e borda gasta, tirando o aspecto de cor lisa. */
export interface TextTexture {
  /** Grão na letra, 0 a 1 (0 = cor lisa, sem textura). */
  grain: number;
  /** Borda gasta (ar de giz/grunge), 0 a 1. */
  rough: number;
  /** Como o grão se mistura com a cor da letra. */
  blend: 'overlay' | 'multiply' | 'soft-light';
}

export interface TypographySettings {
  /** auto: o motor redistribui as palavras em linhas; keep: mantém as linhas do Holyrics. */
  lineBreaks: 'auto' | 'keep';
  /** Aplicar destaque e hierarquia (palavras de ligação menores). Desligado: só a prévia no painel. */
  emphasis: boolean;
  /** Máximo de palavras destacadas por slide. */
  maxEmphasis: number;
  /** Pontuação mínima para uma palavra ser destacada. */
  minScore: number;
  /** Caracteres por linha desejados ao redistribuir. */
  targetChars: number;
  alwaysEmphasize: string[];
  neverEmphasize: string[];
  /** Layouts opcionais ligados: "asymmetric", "blocks". */
  extraLayouts: string[];
  /** Aparência da letra (vem do tema — Fase 6): família (nome curto de FONT_STACKS), peso, cor, escala e espaçamento. */
  fontFamily: string;
  fontWeight: number;
  textColor: string;
  /** Multiplicador do tamanho máximo da letra (0,8 a 1,3). */
  fontScale: number;
  /** Espaçamento entre letras, em em (−0,02 a 0,15). */
  letterSpacing: number;
  /** Textura da letra (grão, borda gasta, mistura). Ausente = sem textura. */
  texture?: TextTexture;
}

export interface AnimationSettings {
  durationMs: number;
  staggerMs: number;
  exitMs: number;
  /** Preset de entrada (nome) ou "auto" para rotação automática. */
  preset: string;
  /** Animar por linha, por palavra ou por caractere. */
  granularity: 'line' | 'word' | 'char';
  /** Atraso entre palavras no modo por palavra. */
  wordStaggerMs: number;
  /** Atraso entre caracteres no modo por caractere. */
  charStaggerMs: number;
  /** Teto do espalhamento total da entrada (estrofes longas). */
  maxSpreadMs: number;
  /** Saída da letra antiga: nome do preset ou "match" (acompanha a entrada). */
  exitPreset: string;
  /** overlap: a nova entra enquanto a antiga sai; sequential: entra depois. */
  transition: 'overlap' | 'sequential';
  /** No modo overlap: quanto da saída se sobrepõe à entrada (1 = tudo junto, 0 = em sequência). */
  overlap: number;
  /** Força dos efeitos (0 a 2): deslocamento, escala, desfoque. 0 = só opacidade. */
  intensity: number;
  /** No modo por palavra: palavras longas entram um pouco mais devagar. */
  varyByLength: boolean;
  /** Animações do sorteio da rotação automática (Fase 7, etapa D); ausente = lista padrão. */
  autoPool?: string[];
  /** false = letra sem animação (só aparece e some). Ausente = animada. */
  enabled?: boolean;
}

/**
 * Gerenciamento de animações (Fase 7, etapa D — 10.2): escolhas do operador que valem por cima do
 * tema. Trocar de tema não apaga. Salvas em config/local.json.
 */
export interface AnimationControl {
  /** "tema" = a animação do tema; senão o nome de uma animação de entrada pronta (ou "auto"). */
  entry: string;
  /** Multiplicador da velocidade do tema (0,5 a 2; 1 = igual ao tema). */
  speed: number;
  /** Multiplicador da intensidade do tema (0 a 2; 1 = igual ao tema). */
  intensity: number;
  /** Rotação automática: troca a cada verso ou a cada música. */
  rotation: 'verso' | 'musica';
  /** Animações que entram no sorteio da rotação automática. */
  pool: string[];
  /** false = letra sem animação (só aparece e some). */
  animate: boolean;
  /** Tira as animações pesadas (desfoque, espaçamento) — para PC mais fraco. */
  avoidHeavy: boolean;
}

/** Mensagens servidor → cliente. */
export type ServerMessage =
  | { type: 'hello'; bootId: string; role: ClientRole; staleClearMs: number; heartbeatMs: number; now: number }
  /** replay = reenvio do estado atual a um cliente recém-conectado (não gera métricas). */
  | { type: 'display'; command: DisplayCommand; replay: boolean }
  | { type: 'heartbeat'; now: number; state: AppState }
  | { type: 'status'; status: StatusSnapshot }
  | { type: 'log'; entry: LogEntry }
  /**
   * Repetir a entrada da letra atual (botão "Reanimar letra" do painel).
   * Com `typography`: a configuração tipográfica mudou (botão de destaque) e vale a partir de já.
   * Com `animation`: as animações mudaram (troca de tema) e a letra reentra já com elas.
   */
  | { type: 'reanimate'; typography?: TypographySettings; animation?: AnimationSettings }
  /** Resposta à sincronização de relógio: t0 da projeção, t1 do servidor. */
  | { type: 'clock'; t0: number; t1: number }
  /** Configuração do fundo mudou (botão do painel): vale na hora. */
  | { type: 'graphics'; graphics: GraphicsSettings }
  /** Configuração do áudio reativo (Fase 5): enviada ao conectar e a cada mudança. */
  | { type: 'audio'; audio: AudioSettings }
  /** Níveis do áudio ao vivo para o medidor do painel (~10 por segundo, só para o painel). */
  | { type: 'audio-levels'; levels: AudioLevels }
  /** Controles "Ao vivo" (Fase 7, etapa A): enviado ao conectar e a cada mudança. */
  | { type: 'operation'; operation: OperationState };

/**
 * Controles "Ao vivo" (Fase 7, etapa A). Ficam só na memória do servidor: reiniciar volta tudo ao
 * normal (começar um culto com a tela preta "esquecida" seria pior que clicar de novo).
 */
export interface OperationState {
  /** Fundo preto, letra branca em fonte simples, sem animação nem efeitos (10.6). */
  emergency: boolean;
  /** Fundo, partículas e bass congelados; letra entra sem animação. */
  paused: boolean;
  /** Letra oculta; o fundo continua. */
  hidden: boolean;
  /** Tudo preto (vale mais que os outros). */
  black: boolean;
  /**
   * Motor em espera: o telão está com o Holyrics (ponte devolveu, ou o operador clicou em
   * "Voltar ao Holyrics"). O motor escurece e para de desenhar; volta sozinho quando a música entra.
   */
  standby: boolean;
  /** O operador clicou em "Voltar ao Holyrics" (a ponte foi desligada por esse botão). */
  handedOver: boolean;
}

/** Mensagens cliente → servidor. */
export type ClientMessage =
  | { type: 'ack'; ack: RenderAck }
  | { type: 'frames'; report: FrameReport }
  /** Pedido de sincronização de relógio (t0 = hora local da projeção). */
  | { type: 'clock'; t0: number }
  /** Estado do fundo (WebGL, reserva, qualidade, FPS). */
  | { type: 'graphics'; report: GraphicsReport }
  /** Estado da captura de áudio e lista de dispositivos (Fase 5). */
  | { type: 'audio-report'; report: AudioReport }
  /** Níveis ao vivo (~10 por segundo). */
  | { type: 'audio-levels'; levels: AudioLevels }
  /** Dispositivo de saída (Fase 7, etapa B): a tela onde a janela de projeção está. */
  | { type: 'output'; info: OutputInfo };

/** Dispositivo de saída informado pela janela de projeção (10.1). */
export interface OutputInfo {
  /** Tamanho da janela, em pixels reais (já multiplicado pela escala do Windows). */
  width: number;
  height: number;
  /** Resolução da tela onde a janela está. */
  screenWidth: number;
  screenHeight: number;
  /** Tela cheia (pela tecla F do motor ou pelo F11 do navegador). */
  fullscreen: boolean;
  /** Taxa de atualização medida (Hz); null = ainda medindo ou janela oculta. */
  hz: number | null;
  /** Janela visível? Oculta/minimizada = o navegador reduz ou para os quadros. */
  visible: boolean;
}

/** Níveis do áudio ao vivo (medidor do painel). */
export interface AudioLevels {
  active: boolean;
  bass: number;
  mid: number;
  treble: number;
  level: number;
  /** Energia do foco (0 a 1, relativa ao trecho recente). */
  drive: number;
  /** Houve batida nos últimos ~150 ms. */
  beat: boolean;
  bpm: number | null;
  dynamics: 'crescendo' | 'caindo' | 'estavel';
  highEnergy: boolean;
}

/** Resumo de um tema para o painel (miniatura e amostra da letra). */
export interface ThemeSummary {
  id: string;
  /** fabrica = original; modificado = tema de fábrica editado (dá para restaurar); usuario = criado pelo operador. */
  origin: 'fabrica' | 'usuario' | 'modificado';
  name: string;
  description: string;
  version: number;
  /** Fundo de partida do tema. */
  background: string;
  look: BackgroundLook;
  text: { fontFamily: string; fontWeight: number; color: string; letterSpacing: number };
}

/** Estado da captura informado pela janela de projeção. */
export interface AudioReport {
  /** O navegador permite capturar aqui (conexão segura)? */
  supported: boolean;
  running: boolean;
  /** Precisa de um clique na janela de projeção (som do sistema ou áudio pausado pelo navegador). */
  needsClick: boolean;
  error: string | null;
  devices: { id: string; label: string }[];
  /** A captura caiu (cabo, placa USB) e a projeção está tentando de novo sozinha. */
  retrying: boolean;
  /** A captura voltou sozinha depois de cair (some ao trocar a fonte ou desligar). */
  recovered: boolean;
  /** Entrada em uso agora (null = som do PC ou nenhuma). */
  deviceId: string | null;
  /** A entrada salva não existia mais com aquele código e foi achada pelo nome. */
  foundByName: boolean;
}

export type ClientRole = 'renderer' | 'dashboard';

/** Confirmação enviada pela projeção ao iniciar a renderização de um comando. */
export interface RenderAck {
  seq: number;
  receivedAt: number;
  /** Fim do ajuste de fonte e criação da animação. */
  renderStartAt: number;
  /** Primeiro quadro após o início (duplo requestAnimationFrame). */
  firstFrameAt: number;
  layoutMs: number;
  fontSizePx: number | null;
  wrapped: boolean;
  /** Camadas de texto presentes no DOM logo após o comando (diagnóstico de resíduos). */
  layersInDom: number;
  /**
   * Os horários acima já estão no relógio do servidor? false = projeção ainda sem sincronizar
   * (as métricas que comparam os dois relógios são descartadas). Ausente = mesmo computador (versões antigas).
   */
  clockSynced?: boolean;
  /** Diferença de relógio aplicada (diagnóstico). */
  clockOffsetMs?: number;
}

/** Estatística de quadros medida durante uma animação de entrada. */
export interface FrameReport {
  seq: number;
  frames: number;
  avgFps: number;
  worstFrameMs: number;
  /** Quadros acima de 25 ms (abaixo de ~40 FPS). */
  longFrames: number;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  at: number;
  level: LogLevel;
  source: string;
  message: string;
}

export interface MetricSummary {
  name: string;
  label: string;
  count: number;
  mean: number | null;
  median: number | null;
  p95: number | null;
  max: number | null;
  last: number | null;
}

export interface PresentationView {
  id: string;
  type: string;
  name: string;
  slideNumber: number | null;
  totalSlides: number | null;
  slideType: string | null;
  slideDescription: string | null;
}

export interface StatusSnapshot {
  bootId: string;
  state: AppState;
  connection: {
    /** 'real' = Holyrics configurado; 'simulation' = simulador local (resultados NÃO valem como integração real). */
    mode: 'real' | 'simulation';
    /** Endereço do Holyrics real salvo na configuração (mesmo durante a simulação). */
    configured: { host: string; port: number };
    host: string;
    port: number;
    tokenConfigured: boolean;
    active: boolean;
    consecutiveFailures: number;
    lastError: string | null;
    lastSuccessAt: number | null;
    lastRttMs: number | null;
    holyricsVersion: string | null;
    tokenPermissions: string[] | null;
    missingPermissions: string[] | null;
    modifiersAvailable: boolean | null;
  };
  presentation: PresentationView | null;
  modifiers: { wallpaper: boolean | null; blank: boolean | null; black: boolean | null };
  /** Texto exatamente como recebido do Holyrics (cru). */
  rawText: string | null;
  display: DisplayDecision;
  lastDisplaySeq: number;
  lastUpdateAt: number | null;
  renderers: number;
  simulation: { running: boolean; port: number | null; faults: SimulatorFaults | null; songs: string[] };
  hook: { url: string };
  /** Projeção pelo celular: endereços com a chave (o painel é só local). */
  projection: { lan: boolean; urls: string[] };
  /** Configuração tipográfica atual (prévia de destaques no painel). */
  typography: TypographySettings;
  graphics: GraphicsSettings;
  /** Último estado do fundo informado por uma projeção (null se nenhuma informou). */
  graphicsReport: GraphicsReport | null;
  /** Fundos do seletor (miniaturas no painel). */
  backgrounds: BackgroundDef[];
  /** Temas (Fase 6): biblioteca, tema atual e fundo trocado por cima (null = o do tema). */
  themes: ThemeSummary[];
  theme: { id: string; fundo: string | null; problems: { file: string; errors: string[] }[] };
  /** Áudio reativo (Fase 5): configuração e estado da captura na projeção. */
  audio: { settings: AudioSettings; report: AudioReport | null };
  /** Ponte automática do telão (oculta o Holyrics quando há música no ar). */
  bridge: BridgeView;
  /** Controles "Ao vivo" (Fase 7, etapa A). */
  operation: OperationState;
  /** Gerenciamento de animações (Fase 7, etapa D). */
  animationControl: AnimationControl;
  /** Tempos de animação de partida (config/default.json): a prévia do editor de temas usa os mesmos. */
  baseAnimation: AnimationSettings;
  /** Dispositivo de saída (Fase 7, etapa B): a primeira janela de projeção que informou; null = nenhuma. */
  output: OutputInfo | null;
  /** Requisições HTTP enviadas ao Holyrics (ou simulador) desde a conexão — carga gerada pelo polling. */
  requests: { total: number; perSecond: number | null };
  pollIntervalMs: number;
  metrics: MetricSummary[];
}

export interface BridgeView {
  enabled: boolean;
  /** O token tem SetDisplaySettings? null = ainda não se sabe. */
  canWrite: boolean | null;
  /** Holyrics oculto pelo motor agora? null = ainda não definido. */
  holyricsHidden: boolean | null;
  /** Motivo da decisão atual, em português. */
  reason: string | null;
  error: string | null;
}

export interface SimulatorFaults {
  latencyMs: number;
  offline: boolean;
  invalidJson: boolean;
  invalidShape: boolean;
  hang: boolean;
}
