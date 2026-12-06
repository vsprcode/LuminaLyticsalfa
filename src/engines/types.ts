/**
 * PONTOS DE EXTENSÃO dos motores futuros (Fase 2+). Somente contratos — nada aqui é implementado na Fase 1.
 *
 * Regra que todos os motores devem respeitar: a letra exibida é exatamente `LyricFrame.lines`.
 * Motores podem decidir COMO mostrar (layout, movimento, fundo), nunca O QUE mostrar.
 * Se um motor falhar ou atrasar, a projeção deve cair para o caminho simples da Fase 1 (texto branco sobre preto).
 */
import type { DisplayDecision } from '../shared/protocol.ts';

/** Entrada comum a todos os motores: um comando de exibição já validado. */
export interface LyricFrame {
  seq: number;
  decision: DisplayDecision;
  /** Metadados opcionais vindos do Holyrics (ex.: descrição do slide, BPM da música). */
  meta?: { slideDescription?: string | null; bpm?: number | null; songId?: string | null };
}

export interface Box {
  width: number;
  height: number;
}

/** Motor tipográfico: composição das linhas (tamanhos, destaques, quebras) dentro de uma área. */
export interface TypographyEngine {
  readonly id: string;
  layout(frame: LyricFrame, area: Box): TypographyLayout;
}

export interface TypographyLayout {
  fontSizePx: number;
  /** Uma entrada por linha da letra, na mesma ordem e com o mesmo texto. */
  lines: { text: string; emphasis?: { start: number; end: number }[] }[];
}

/** Motor de movimento: animações de entrada/saída. Deve aceitar cancelamento imediato. */
export interface MotionEngine {
  readonly id: string;
  enter(target: HTMLElement, layout: TypographyLayout): { cancel(): void; finished: Promise<void> };
  exit(target: HTMLElement): { cancel(): void; finished: Promise<void> };
  cancelAll(): void;
}

/** Motor gráfico (fundos, partículas, shaders — ex.: Three.js/WebGL). */
export interface GraphicsEngine {
  readonly id: string;
  mount(canvas: HTMLCanvasElement): void;
  onFrame(frame: LyricFrame): void;
  setQuality(level: 'low' | 'medium' | 'high'): void;
  dispose(): void;
}

/** Análise de áudio em tempo real (Web Audio API). */
export interface AudioAnalyzer {
  start(deviceId?: string): Promise<void>;
  stop(): void;
  /** Energia por banda, normalizada 0..1. */
  readonly bands: Float32Array;
  onBeat?: (strength: number) => void;
}

/** Tema reutilizável (JSON em /themes). Versionado para migrações futuras. */
export interface ThemeDefinition {
  schemaVersion: 1;
  id: string;
  name: string;
  typography: { fontFamily: string; fontWeight: number; color: string; lineHeight: number };
  motion: { engine: string; params: Record<string, number | string | boolean> };
  background: { engine: string; params: Record<string, number | string | boolean> };
}
