/**
 * Telão coberto não é placa lenta (teste do operador, 01/12): o fundo caiu no modo reserva
 * com "1 FPS" porque o Windows parou de desenhar a janela coberta pelo Holyrics.
 */
import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, fallbackRetryDelay, FpsMeter, STALL_MS, WARMUP_MS } from '../src/engines/graphics/quality.ts';

/** Desenha quadros a `fps` de `from` até `to` (ms) e devolve as medições fechadas. */
function run(meter: FpsMeter, from: number, to: number, fps: number): number[] {
  const out: number[] = [];
  for (let t = from; t <= to; t += 1000 / fps) {
    const r = meter.frame(t);
    if (r !== null) out.push(r);
  }
  return out;
}

describe('medidor de FPS', () => {
  it('desenho contínuo a 60 FPS mede ~60 (depois do aquecimento)', () => {
    const m = new FpsMeter();
    m.reset(0);
    const got = run(m, 0, 5000, 60);
    expect(got.length).toBeGreaterThanOrEqual(2);
    for (const fps of got) expect(fps).toBeGreaterThan(58);
  });

  it('janela coberta (1 quadro por segundo) não vira medição', () => {
    const m = new FpsMeter();
    m.reset(0);
    run(m, 0, 3000, 60);
    expect(run(m, 4000, 12000, 1)).toEqual([]); // parado: nada medido
    // voltou a desenhar: mede de novo normal
    const back = run(m, 12000 + 1000 / 60, 15000, 60);
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((f) => f > 58)).toBe(true);
  });

  it('o aquecimento ao (re)começar não conta', () => {
    const m = new FpsMeter();
    m.reset(0);
    expect(run(m, 0, WARMUP_MS - 50, 5)).toEqual([]);
  });

  it('placa lenta de verdade (desenho contínuo, só que devagar) ainda é medida', () => {
    const m = new FpsMeter();
    m.reset(0);
    const got = run(m, 0, 6000, 20); // 50 ms entre quadros < STALL_MS
    expect(1000 / 20).toBeLessThan(STALL_MS);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((f) => f < 25)).toBe(true);
    // e a qualidade adaptativa ainda desce até a reserva com isso
    const q = new AdaptiveQuality('auto');
    let fallback = false;
    for (let i = 0; i < 12; i++) fallback = q.report(20).fallback || fallback;
    expect(fallback).toBe(true);
  });

  it('reserva por FPS tenta de novo: 30 s, 60 s, 2 min, 4 min, teto de 5 min', () => {
    expect([0, 1, 2, 3, 4, 9].map(fallbackRetryDelay)).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000]);
  });
});
