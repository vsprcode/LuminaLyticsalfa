/**
 * Configurações do motor audiorreativo (Fase 5, seção 8.5 do prompt mestre):
 * sensibilidade · intensidade · suavização · faixas de frequência · limite de reação ·
 * ativação e desativação · escolha da fonte de áudio. Mais a "linha bass" (ideia do operador).
 */

export type AudioSourceKind = 'device' | 'system';

/**
 * Foco (decisão do operador, 01/12): todo o visual reage a UMA fonte, para não parecer que tenta
 * acompanhar graves, médios e agudos ao mesmo tempo. Separação por faixa de frequência — não isola
 * o instrumento de verdade (isso exigiria separação por IA).
 */
export type AudioFocus = 'bateria' | 'baixo' | 'guitarra';

export const FOCUS_BANDS: Record<AudioFocus, { fromHz: number; toHz: number; name: string }> = {
  /** Bumbo: batidas secas, o mais preciso para o ritmo. */
  bateria: { fromHz: 40, toHz: 120, name: 'Bateria (bumbo)' },
  /** Contrabaixo: energia contínua dos graves, acompanha as notas. */
  baixo: { fromHz: 40, toHz: 250, name: 'Baixo (contrabaixo)' },
  /** Guitarra: médios; a voz fica na mesma faixa e também move o visual. */
  guitarra: { fromHz: 250, toHz: 2500, name: 'Guitarra (médios)' },
};

export interface AudioSource {
  /** device = entrada/microfone/interface/"Mixagem estéreo"; system = som do PC pelo compartilhamento de tela. */
  kind: AudioSourceKind;
  /** id do dispositivo no navegador ('default' = padrão do Windows). */
  deviceId: string;
  /** Nome mostrado no painel (só informativo). */
  label: string;
}

/** Quanto cada efeito da seção 8.4 reage, 0 a 1. */
export interface AudioTargets {
  light: number;
  particles: number;
  scale: number;
  pulse: number;
  gradient: number;
  animation: number;
  highlight: number;
}

/** Estilos do bass (Fase 6, ideias do operador de 01/12). */
export const BASS_STYLES = ['linha', 'ondas', 'equalizador', 'gravitacional', 'cardiaco'] as const;
export type BassStyle = (typeof BASS_STYLES)[number];

export interface BassLineSettings {
  enabled: boolean;
  /** linha = pulsa; ondas = fios de seda; equalizador = barras espelhadas; gravitacional = anéis para dentro; cardiaco = monitor de batimentos. */
  style: BassStyle;
  color: string;
  /**
   * Altura da linha a partir da base. A ideia original era o meio (0,5), mas no meio ela passa
   * entre as linhas da letra e parece um sublinhado (conferido em 01/12); padrão 0,2, abaixo da letra.
   */
  y: number;
  /** Meia largura máxima (fração da tela). */
  width: number;
  /** Espessura em px a 1080p. */
  thickness: number;
}

export interface AudioSettings {
  enabled: boolean;
  source: AudioSource;
  /** A que o visual reage (padrão: bateria). */
  focus: AudioFocus;
  /** 0,5 a 2: quanto mais alto, mais fácil uma batida ser detectada. */
  sensitivity: number;
  /** 0 a 2: força geral das reações. */
  intensity: number;
  /** 0 a 1: quanto mais alto, mais calmas e lentas as reações. */
  smoothing: number;
  /** Faixas: graves até `bassMaxHz`; agudos a partir de `trebleMinHz`; médios no meio. */
  bassMaxHz: number;
  trebleMinHz: number;
  /** 0 a 1: teto de qualquer reação (protege a legibilidade). */
  limit: number;
  targets: AudioTargets;
  bassLine: BassLineSettings;
  /**
   * Pulso da letra (ideia do operador, 01/12): a estrofe cresce de leve na batida do foco.
   * `amount` 0–1; 1 = no máximo TEXT_PULSE_MAX (4%). Padrão bem mínimo (0,35 ≈ 1,4%) para não cansar.
   */
  textPulse: { enabled: boolean; amount: number };
}

/** Crescimento máximo da letra no pulso (amount = 1, batida mais forte). */
export const TEXT_PULSE_MAX = 0.04;

export const DEFAULT_TARGETS: AudioTargets = { light: 0.8, particles: 0.7, scale: 0.6, pulse: 0.6, gradient: 0.7, animation: 0.3, highlight: 0.6 };

export const DEFAULT_AUDIO: AudioSettings = {
  enabled: false,
  source: { kind: 'device', deviceId: 'default', label: 'Padrão do Windows' },
  focus: 'bateria',
  sensitivity: 1,
  intensity: 1,
  smoothing: 0.5,
  bassMaxHz: 200,
  trebleMinHz: 4000,
  limit: 0.6,
  targets: DEFAULT_TARGETS,
  bassLine: { enabled: false, style: 'linha', color: '#ffffff', y: 0.2, width: 0.32, thickness: 2 },
  textPulse: { enabled: true, amount: 0.35 },
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));
const HEX = /^#?[0-9a-f]{6}$/i;

export function normalizeAudio(raw: unknown, base: AudioSettings = DEFAULT_AUDIO): AudioSettings {
  const r = obj(raw);
  const s = obj(r.source);
  const t = obj(r.targets);
  const b = obj(r.bassLine);
  const tp = obj(r.textPulse);
  const bassMaxHz = num(r.bassMaxHz, base.bassMaxHz, 60, 400);
  const target = (k: keyof AudioTargets) => num(t[k], base.targets[k], 0, 1);
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : base.enabled,
    source: {
      kind: s.kind === 'system' || s.kind === 'device' ? s.kind : base.source.kind,
      deviceId: typeof s.deviceId === 'string' && s.deviceId.length <= 200 ? s.deviceId : base.source.deviceId,
      label: typeof s.label === 'string' ? s.label.slice(0, 100) : base.source.label,
    },
    focus: r.focus === 'bateria' || r.focus === 'baixo' || r.focus === 'guitarra' ? r.focus : base.focus,
    sensitivity: num(r.sensitivity, base.sensitivity, 0.5, 2),
    intensity: num(r.intensity, base.intensity, 0, 2),
    smoothing: num(r.smoothing, base.smoothing, 0, 1),
    bassMaxHz,
    trebleMinHz: num(r.trebleMinHz, base.trebleMinHz, Math.max(1000, bassMaxHz * 4), 12000),
    limit: num(r.limit, base.limit, 0, 1),
    targets: {
      light: target('light'),
      particles: target('particles'),
      scale: target('scale'),
      pulse: target('pulse'),
      gradient: target('gradient'),
      animation: target('animation'),
      highlight: target('highlight'),
    },
    bassLine: {
      enabled: typeof b.enabled === 'boolean' ? b.enabled : base.bassLine.enabled,
      style: (BASS_STYLES as readonly string[]).includes(b.style as string) ? (b.style as BassStyle) : base.bassLine.style,
      color: typeof b.color === 'string' && HEX.test(b.color) ? `#${b.color.replace('#', '').toLowerCase()}` : base.bassLine.color,
      y: num(b.y, base.bassLine.y, 0.05, 0.95),
      width: num(b.width, base.bassLine.width, 0.05, 0.5),
      thickness: num(b.thickness, base.bassLine.thickness, 0.5, 6),
    },
    textPulse: {
      enabled: typeof tp.enabled === 'boolean' ? tp.enabled : base.textPulse.enabled,
      amount: num(tp.amount, base.textPulse.amount, 0, 1),
    },
  };
}
