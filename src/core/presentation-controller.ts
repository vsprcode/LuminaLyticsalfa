/**
 * Controlador da apresentação: recebe resultados do adaptador, roda a máquina de estados,
 * decide o que exibir e gera comandos numerados para a projeção. Independente de plataforma.
 */
import { nowMs } from '../shared/clock.ts';
import type { AnimationSettings, GraphicsSettings, TypographySettings, DisplayCommand, RenderAck, FrameReport } from '../shared/protocol.ts';
import type { PollOutcome } from '../integrations/holyrics/poller.ts';
import type { MetricsRecorder } from './metrics.ts';
import {
  initialMachineState,
  reduce,
  sameDecision,
  sameVisual,
  type MachineConfig,
  type MachineEvent,
  type MachineState,
} from './state-machine.ts';

export interface ControllerConfig extends MachineConfig {
  reanimateIdenticalText: boolean;
  animation: AnimationSettings;
  typography: TypographySettings;
  graphics: GraphicsSettings;
}

export interface ControllerCallbacks {
  /** Entrega o comando ao transporte (que preenche timing.sentAt). */
  dispatch(command: DisplayCommand): void;
  log(level: 'info' | 'warn' | 'error' | 'debug', message: string): void;
  /**
   * Usado só no modo simulação: quando o slide de origem mudou no simulador.
   * Só vale uma mudança posterior a `notBefore` (detecção da exibição anterior): uma mudança mais
   * antiga não causou esta exibição (ex.: simulação reiniciada mostrando o mesmo slide).
   */
  sourceChangedAt?(slideKey: string | null, detectedAt: number, notBefore: number): number | null;
}

interface CommandContext {
  command: DisplayCommand;
  wakeAt: number | null;
  acked: boolean;
  /** Detecção da exibição anterior: limite inferior para a mudança que causou esta. */
  prevDetectedAt: number;
}

const MAX_TRACKED_COMMANDS = 64;

export class PresentationController {
  private config: ControllerConfig;
  private readonly callbacks: ControllerCallbacks;
  private readonly metrics: MetricsRecorder;
  readonly bootId: string;

  machine: MachineState = initialMachineState();
  lastCommand: DisplayCommand | null = null;
  lastUpdateAt: number | null = null;
  private seq = 0;
  private readonly recent = new Map<number, CommandContext>();

  constructor(config: ControllerConfig, bootId: string, metrics: MetricsRecorder, callbacks: ControllerCallbacks) {
    this.config = config;
    this.bootId = bootId;
    this.metrics = metrics;
    this.callbacks = callbacks;
    this.lastCommand = this.buildCommand(this.machine, nowMs(), null, null, null, false);
  }

  updateConfig(config: ControllerConfig): void {
    this.config = config;
  }

  get lastSeq(): number {
    return this.seq;
  }

  connect(): void {
    this.apply({ type: 'CONNECT', at: nowMs() });
  }

  disconnect(): void {
    this.apply({ type: 'DISCONNECT', at: nowMs() });
  }

  tick(): void {
    this.apply({ type: 'TICK', at: nowMs() });
  }

  handleOutcome(outcome: PollOutcome): void {
    if (outcome.ok) {
      this.metrics.record('poll_rtt', outcome.pollRttMs);
      if (outcome.fullFetchMs !== null) this.metrics.record('full_fetch', outcome.fullFetchMs);
      this.apply(
        { type: 'POLL_OK', at: outcome.detectedAt, snapshot: outcome.snapshot },
        outcome.detectedAt,
        outcome.pollSentAt,
        outcome.fullFetchMs,
        outcome.wakeAt,
      );
    } else {
      this.apply({ type: 'POLL_FAIL', at: outcome.at, error: outcome.error.message });
    }
  }

  private apply(
    event: MachineEvent,
    detectedAt: number = nowMs(),
    pollSentAt: number | null = null,
    fullFetchMs: number | null = null,
    wakeAt: number | null = null,
  ): void {
    const startedAt = nowMs();
    const prev = this.machine;
    const next = reduce(prev, event, this.config);
    this.machine = next;
    if (event.type === 'POLL_OK') this.lastUpdateAt = event.at;

    if (prev.state !== next.state) {
      const level = next.state === 'ERROR' ? 'error' : 'info';
      const detail = next.state === 'ERROR' && next.lastError ? ` (${next.lastError})` : '';
      this.callbacks.log(level, `Estado: ${prev.state} → ${next.state}${detail}`);
    }

    if (sameDecision(prev.display, next.display)) return;

    const animate =
      next.display.mode === 'text' && (this.config.reanimateIdenticalText || !sameVisual(prev.display, next.display));
    const command = this.buildCommand(next, detectedAt, pollSentAt, fullFetchMs, wakeAt, animate);
    command.timing.processedAt = nowMs();
    this.metrics.record('processing', command.timing.processedAt - startedAt);
    const prevDetectedAt = this.lastCommand?.timing.detectedAt ?? 0;
    this.lastCommand = command;

    this.recent.set(command.seq, { command, wakeAt, acked: false, prevDetectedAt });
    if (this.recent.size > MAX_TRACKED_COMMANDS) {
      const oldest = this.recent.keys().next().value;
      if (oldest !== undefined) this.recent.delete(oldest);
    }

    this.callbacks.dispatch(command);
    if (command.timing.sentAt > 0) this.metrics.record('detect_to_send', command.timing.sentAt - detectedAt);
    this.callbacks.log(
      'debug',
      `Exibição #${command.seq}: ${next.display.mode}${next.display.slideKey ? ` [${next.display.slideKey}]` : ''} — ${next.display.reason}`,
    );
  }

  private buildCommand(
    machine: MachineState,
    detectedAt: number,
    pollSentAt: number | null,
    fullFetchMs: number | null,
    _wakeAt: number | null,
    animate: boolean,
  ): DisplayCommand {
    return {
      seq: ++this.seq,
      bootId: this.bootId,
      decision: machine.display,
      animate,
      animation: this.config.animation,
      typography: this.config.typography,
      graphics: this.config.graphics,
      timing: { detectedAt, processedAt: detectedAt, sentAt: 0, pollSentAt, fullFetchMs },
    };
  }

  /** Confirmação da projeção: fecha as métricas do comando (só a primeira confirmação conta). */
  handleAck(ack: RenderAck): void {
    const ctx = this.recent.get(ack.seq);
    if (!ctx || ctx.acked) return;
    ctx.acked = true;
    const t = ctx.command.timing;
    // Métricas no relógio da própria projeção: sempre válidas.
    this.metrics.record('layout', ack.layoutMs);
    this.metrics.record('receive_to_render', ack.renderStartAt - ack.receivedAt);
    this.metrics.record('render_to_frame', ack.firstFrameAt - ack.renderStartAt);
    // Métricas que comparam o relógio do servidor com o da projeção: só com relógios sincronizados.
    if (ack.clockSynced !== false) {
      if (t.sentAt > 0) this.metrics.record('transport', ack.receivedAt - t.sentAt);
      this.metrics.record('internal_total', ack.firstFrameAt - t.detectedAt);
      if (ctx.wakeAt !== null) this.metrics.record('hook_to_frame', ack.firstFrameAt - ctx.wakeAt);
      const simAt = this.callbacks.sourceChangedAt?.(ctx.command.decision.slideKey, t.detectedAt, ctx.prevDetectedAt) ?? null;
      if (simAt !== null) this.metrics.record('sim_e2e', ack.firstFrameAt - simAt);
    }
    if (ack.layersInDom > 2) {
      this.callbacks.log('warn', `Projeção com ${ack.layersInDom} camadas de texto no DOM (esperado ≤ 2).`);
    }
  }

  handleFrames(report: FrameReport): void {
    if (report.frames < 2) return;
    this.metrics.record('fps_avg', report.avgFps);
    this.metrics.record('frame_worst', report.worstFrameMs);
  }
}
