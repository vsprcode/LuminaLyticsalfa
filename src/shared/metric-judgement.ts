/**
 * Julgamento automático das métricas do painel de desempenho: OK, Atenção ou Crítico.
 *
 * Base do julgamento: o P95 (95% das medições ficam abaixo). A média esconde picos,
 * e um pico de atraso é justamente o que o público percebe.
 * Metas da seção 3.1 do prompt: atualização em até 100 ms e 60 FPS. As etapas internas
 * usam limites técnicos (1 quadro = 16,7 ms a 60 FPS), mostrados na coluna "Meta".
 */
import type { MetricSummary } from './protocol.ts';

export type Verdict = 'ok' | 'warn' | 'critical' | 'nodata';

interface Rule {
  better: 'lower' | 'higher';
  /** Limite do OK (inclusive). */
  ok: number;
  /** Limite da Atenção (inclusive); além dele, Crítico. */
  warn: number;
  unit: 'ms' | 'FPS';
  goal: string;
}

export const METRIC_RULES: Record<string, Rule> = {
  poll_rtt: { better: 'lower', ok: 20, warn: 50, unit: 'ms', goal: '≤ 20 ms' },
  full_fetch: { better: 'lower', ok: 30, warn: 80, unit: 'ms', goal: '≤ 30 ms' },
  processing: { better: 'lower', ok: 5, warn: 15, unit: 'ms', goal: '≤ 5 ms' },
  detect_to_send: { better: 'lower', ok: 5, warn: 15, unit: 'ms', goal: '≤ 5 ms' },
  transport: { better: 'lower', ok: 20, warn: 50, unit: 'ms', goal: '≤ 20 ms (Wi-Fi: até 50)' },
  layout: { better: 'lower', ok: 16, warn: 33, unit: 'ms', goal: '≤ 16 ms (1 quadro)' },
  receive_to_render: { better: 'lower', ok: 25, warn: 50, unit: 'ms', goal: '≤ 25 ms' },
  render_to_frame: { better: 'lower', ok: 34, warn: 50, unit: 'ms', goal: '≤ 34 ms (2 quadros)' },
  internal_total: { better: 'lower', ok: 50, warn: 100, unit: 'ms', goal: '≤ 50 ms (+ detecção = 100 ms)' },
  hook_to_frame: { better: 'lower', ok: 100, warn: 150, unit: 'ms', goal: '≤ 100 ms' },
  sim_e2e: { better: 'lower', ok: 100, warn: 150, unit: 'ms', goal: '≤ 100 ms' },
  fps_avg: { better: 'higher', ok: 58, warn: 45, unit: 'FPS', goal: '≥ 60 FPS' },
  frame_worst: { better: 'lower', ok: 34, warn: 50, unit: 'ms', goal: '≤ 34 ms (2 quadros)' },
};

/** Abaixo disso o resultado é mostrado, mas marcado como pouco confiável. */
export const MIN_SAMPLES = 5;

export interface Judgement {
  verdict: Verdict;
  goal: string;
  reason: string;
}

const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1));

export function judgeMetric(m: MetricSummary): Judgement {
  const rule = METRIC_RULES[m.name];
  if (!rule) return { verdict: 'nodata', goal: '—', reason: 'Sem meta definida.' };
  if (m.count === 0 || m.p95 === null) return { verdict: 'nodata', goal: rule.goal, reason: 'Sem medições ainda.' };

  const few = m.count < MIN_SAMPLES ? ` Poucas medições (${m.count}); repita o teste para confirmar.` : '';
  // Tempo negativo é impossível: indica relógios fora de sincronia, não velocidade.
  if (rule.unit === 'ms' && (m.p95 < -1 || (m.median !== null && m.median < -1))) {
    return {
      verdict: 'warn',
      goal: rule.goal,
      reason: 'Valor negativo: medição inválida (relógios de aparelhos diferentes fora de sincronia).',
    };
  }

  const v = m.p95;
  let verdict: Verdict;
  if (rule.better === 'lower') verdict = v <= rule.ok ? 'ok' : v <= rule.warn ? 'warn' : 'critical';
  else verdict = v >= rule.ok ? 'ok' : v >= rule.warn ? 'warn' : 'critical';
  return { verdict, goal: rule.goal, reason: `P95 = ${fmt(v)} ${rule.unit}; meta ${rule.goal}.${few}` };
}

const RANK: Record<Verdict, number> = { nodata: 0, ok: 1, warn: 2, critical: 3 };

export function overallVerdict(verdicts: readonly Verdict[]): Verdict {
  let worst: Verdict = 'nodata';
  for (const v of verdicts) if (RANK[v] > RANK[worst]) worst = v;
  return worst;
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  ok: 'OK',
  warn: 'Atenção',
  critical: 'Crítico',
  nodata: 'Sem dados',
};
