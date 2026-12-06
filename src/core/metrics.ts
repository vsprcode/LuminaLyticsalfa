import type { MetricSummary } from '../shared/protocol.ts';
import { RingSamples } from '../shared/stats.ts';

/**
 * Métricas registradas. Os nomes que começam com "sim_" vêm exclusivamente do modo de simulação
 * e NUNCA devem ser apresentados como latência real do Holyrics.
 */
export const METRIC_LABELS = {
  poll_rtt: 'Comunicação: consulta leve (ida e volta)',
  full_fetch: 'Comunicação: consulta completa após mudança',
  processing: 'Processamento interno (normalização + estados)',
  detect_to_send: 'Detecção → envio à projeção',
  transport: 'Envio → recebimento na projeção (WebSocket)',
  layout: 'Ajuste automático da fonte',
  receive_to_render: 'Recebimento → início da renderização',
  render_to_frame: 'Início da renderização → primeiro quadro',
  internal_total: 'TOTAL INTERNO: detecção → primeiro quadro',
  hook_to_frame: 'Gatilho do Holyrics recebido → primeiro quadro',
  sim_e2e: 'SIMULADO: troca no simulador → primeiro quadro',
  fps_avg: 'FPS médio durante a animação de entrada',
  frame_worst: 'Pior intervalo entre quadros na animação (ms)',
} as const;

export type MetricName = keyof typeof METRIC_LABELS;

export class MetricsRecorder {
  private readonly samples = new Map<MetricName, RingSamples>();
  private readonly capacity: number;

  constructor(capacity = 1000) {
    this.capacity = capacity;
  }

  record(name: MetricName, value: number | null | undefined): void {
    if (value == null || !Number.isFinite(value)) return;
    let ring = this.samples.get(name);
    if (!ring) {
      ring = new RingSamples(this.capacity);
      this.samples.set(name, ring);
    }
    ring.push(value);
  }

  reset(): void {
    this.samples.clear();
  }

  summaries(): MetricSummary[] {
    return (Object.keys(METRIC_LABELS) as MetricName[]).map((name) => {
      const s = this.samples.get(name)?.summary();
      return {
        name,
        label: METRIC_LABELS[name],
        count: s?.count ?? 0,
        mean: s?.mean ?? null,
        median: s?.median ?? null,
        p95: s?.p95 ?? null,
        max: s?.max ?? null,
        last: s?.last ?? null,
      };
    });
  }

  raw(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const [name, ring] of this.samples) out[name] = ring.snapshot();
    return out;
  }
}
