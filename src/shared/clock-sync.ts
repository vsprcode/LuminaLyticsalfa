/**
 * Sincronização de relógio entre a projeção e o servidor.
 *
 * Quando a projeção roda em outro aparelho (celular), o relógio dele não bate com o do PC.
 * As métricas que comparam horários dos dois lados (envio → recebimento, total interno)
 * ficariam erradas, até negativas. A projeção mede a diferença assim:
 *   t0 = hora local no envio; t1 = hora do servidor ao responder; t2 = hora local na resposta.
 *   diferença ≈ t1 + (t2 − t0)/2 − t2   (supõe ida e volta simétricas)
 * Das últimas amostras, vale a de menor ida e volta: é a menos afetada pela rede.
 * No mesmo computador, a diferença é praticamente zero.
 */

export interface ClockSample {
  offsetMs: number;
  rttMs: number;
}

export function clockSample(t0: number, t1: number, t2: number): ClockSample {
  const rttMs = Math.max(0, t2 - t0);
  return { offsetMs: t1 + rttMs / 2 - t2, rttMs };
}

export class ClockSync {
  private samples: ClockSample[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 8) {
    this.maxSamples = maxSamples;
  }

  /** Registra uma resposta. Ignora valores impossíveis (resposta antes do envio, números inválidos). */
  add(t0: number, t1: number, t2: number): void {
    if (![t0, t1, t2].every(Number.isFinite) || t2 < t0) return;
    this.samples.push(clockSample(t0, t1, t2));
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  reset(): void {
    this.samples = [];
  }

  get synced(): boolean {
    return this.samples.length > 0;
  }

  private best(): ClockSample | null {
    let best: ClockSample | null = null;
    for (const s of this.samples) if (!best || s.rttMs < best.rttMs) best = s;
    return best;
  }

  /** Quanto somar à hora local para obter a hora do servidor. */
  get offsetMs(): number {
    return this.best()?.offsetMs ?? 0;
  }

  get rttMs(): number | null {
    return this.best()?.rttMs ?? null;
  }

  toServer(localMs: number): number {
    return localMs + this.offsetMs;
  }
}
