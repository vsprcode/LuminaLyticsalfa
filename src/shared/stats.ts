/** Estatísticas descritivas simples para as métricas de latência. */

export interface Summary {
  count: number;
  mean: number | null;
  median: number | null;
  p95: number | null;
  max: number | null;
  last: number | null;
}

/** Percentil pelo método "nearest-rank" (valor realmente observado, sem interpolação). */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index] ?? null;
}

export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) {
    return { count: 0, mean: null, median: null, p95: null, max: null, last: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0);
  return {
    count: sorted.length,
    mean: total / sorted.length,
    median,
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1] ?? null,
    last: values[values.length - 1] ?? null,
  };
}

/** Janela deslizante de amostras com tamanho fixo (não cresce indefinidamente). */
export class RingSamples {
  readonly capacity: number;
  private values: number[] = [];

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  push(value: number): void {
    if (!Number.isFinite(value)) return;
    this.values.push(value);
    if (this.values.length > this.capacity) this.values.shift();
  }

  clear(): void {
    this.values = [];
  }

  snapshot(): number[] {
    return [...this.values];
  }

  summary(): Summary {
    return summarize(this.values);
  }
}
