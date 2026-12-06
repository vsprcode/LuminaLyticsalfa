import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { ClockSync, clockSample } from '../src/shared/clock-sync.ts';
import { judgeMetric, overallVerdict, METRIC_RULES } from '../src/shared/metric-judgement.ts';
import type { MetricSummary, ServerMessage } from '../src/shared/protocol.ts';
import { createTestApp, FakeRenderer, sleep, waitFor } from './helpers.ts';

describe('sincronização de relógio', () => {
  it('celular 240 ms atrasado: a diferença é recuperada', () => {
    // Servidor está 240 ms à frente; ida e volta de 20 ms (10 + 10).
    const t0 = 1000;
    const t1 = 1000 + 10 + 240;
    const t2 = 1020;
    const s = clockSample(t0, t1, t2);
    expect(s.offsetMs).toBe(240);
    expect(s.rttMs).toBe(20);
  });

  it('vale a amostra de menor ida e volta (a menos afetada pela rede)', () => {
    const c = new ClockSync();
    c.add(0, 300, 200); // rede lenta: ida e volta de 200 ms, estimativa ruim
    c.add(1000, 1250, 1010); // rápida: 10 ms
    expect(c.rttMs).toBe(10);
    expect(c.offsetMs).toBe(245);
    expect(c.toServer(5000)).toBe(5245);
  });

  it('sem amostras: não sincronizado e sem correção', () => {
    const c = new ClockSync();
    expect(c.synced).toBe(false);
    expect(c.toServer(123)).toBe(123);
  });

  it('respostas impossíveis são ignoradas', () => {
    const c = new ClockSync();
    c.add(100, 50, 90); // resposta "antes" do envio
    c.add(Number.NaN, 1, 2);
    expect(c.synced).toBe(false);
  });

  it('guarda só as últimas amostras e reinicia ao reconectar', () => {
    const c = new ClockSync(2);
    c.add(0, 5, 2); // rtt 2
    c.add(10, 20, 30); // rtt 20
    c.add(40, 50, 60); // rtt 20; a de rtt 2 sai
    expect(c.rttMs).toBe(20);
    c.reset();
    expect(c.synced).toBe(false);
  });
});

const metric = (name: string, p95: number | null, count = 20, median: number | null = p95): MetricSummary => ({
  name,
  label: name,
  count,
  mean: p95,
  median,
  p95,
  max: p95,
  last: p95,
});

describe('julgamento das métricas (verde, amarelo, vermelho)', () => {
  it('toda métrica do painel tem meta', () => {
    const names = ['poll_rtt', 'full_fetch', 'processing', 'detect_to_send', 'transport', 'layout', 'receive_to_render',
      'render_to_frame', 'internal_total', 'hook_to_frame', 'sim_e2e', 'fps_avg', 'frame_worst'];
    for (const n of names) expect(METRIC_RULES[n], n).toBeDefined();
  });

  it('tempo: menor é melhor, com limites inclusivos', () => {
    expect(judgeMetric(metric('internal_total', 50)).verdict).toBe('ok');
    expect(judgeMetric(metric('internal_total', 50.1)).verdict).toBe('warn');
    expect(judgeMetric(metric('internal_total', 100)).verdict).toBe('warn');
    expect(judgeMetric(metric('internal_total', 140)).verdict).toBe('critical');
  });

  it('FPS: maior é melhor', () => {
    expect(judgeMetric(metric('fps_avg', 90)).verdict).toBe('ok');
    expect(judgeMetric(metric('fps_avg', 50)).verdict).toBe('warn');
    expect(judgeMetric(metric('fps_avg', 30)).verdict).toBe('critical');
  });

  it('os números da tabela do teste em casa (30/11) recebem o julgamento esperado', () => {
    expect(judgeMetric(metric('poll_rtt', 0.99)).verdict).toBe('ok');
    expect(judgeMetric(metric('receive_to_render', 21.8, 10)).verdict).toBe('ok');
    expect(judgeMetric(metric('render_to_frame', 17.5, 10)).verdict).toBe('ok');
    expect(judgeMetric(metric('fps_avg', 91.6, 4)).verdict).toBe('ok');
    // Os negativos daquele dia viram "Atenção: medição inválida", nunca "OK".
    const neg = judgeMetric(metric('transport', -115.55, 10, -243.27));
    expect(neg.verdict).toBe('warn');
    expect(neg.reason).toMatch(/inválida/);
  });

  it('sem dados e poucas amostras são sinalizados', () => {
    expect(judgeMetric(metric('hook_to_frame', null, 0)).verdict).toBe('nodata');
    expect(judgeMetric(metric('fps_avg', 90, 4)).reason).toMatch(/Poucas medições/);
  });

  it('a situação geral é a pior entre as medidas; "sem dados" não piora', () => {
    expect(overallVerdict(['ok', 'nodata', 'ok'])).toBe('ok');
    expect(overallVerdict(['ok', 'warn', 'nodata'])).toBe('warn');
    expect(overallVerdict(['warn', 'critical', 'ok'])).toBe('critical');
    expect(overallVerdict(['nodata'])).toBe('nodata');
  });
});

describe('relógio de ponta a ponta (servidor real)', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | null = null;
  const renderers: FakeRenderer[] = [];

  afterEach(async () => {
    for (const r of renderers.splice(0)) r.close();
    await ctx?.app.close();
    ctx = null;
  });

  it('o servidor responde a hora dele, devolvendo o t0 da projeção', async () => {
    ctx = await createTestApp();
    const r = new FakeRenderer(ctx.url);
    renderers.push(r);
    await r.opened;
    r.ws.send(JSON.stringify({ type: 'clock', t0: 42 }));
    await waitFor(() => r.messages.some((m) => m.type === 'clock'));
    const reply = r.messages.find((m) => m.type === 'clock') as Extract<ServerMessage, { type: 'clock' }>;
    expect(reply.t0).toBe(42);
    expect(reply.t1).toBeGreaterThan(1_000_000_000_000);
  });

  it('respostas limitadas: rajada de pedidos gera poucas respostas', async () => {
    ctx = await createTestApp();
    const r = new FakeRenderer(ctx.url);
    renderers.push(r);
    await r.opened;
    for (let i = 0; i < 50; i++) r.ws.send(JSON.stringify({ type: 'clock', t0: i }));
    await sleep(200);
    expect(r.messages.filter((m) => m.type === 'clock').length).toBeLessThanOrEqual(2);
  });

  it('pré-visualização do painel não recebe resposta de relógio', async () => {
    ctx = await createTestApp();
    const ws = new WebSocket(`${ctx.url.replace('http', 'ws')}/ws?role=renderer&preview=1`, { origin: ctx.url });
    const got: string[] = [];
    ws.on('message', (d) => got.push(JSON.parse(d.toString()).type));
    await new Promise((res) => ws.once('open', res));
    ws.send(JSON.stringify({ type: 'clock', t0: 1 }));
    await sleep(150);
    ws.close();
    expect(got).not.toContain('clock');
  });

  it('projeção sem relógio sincronizado: métricas entre aparelhos são descartadas, as locais não', async () => {
    ctx = await createTestApp();
    const r = new FakeRenderer(ctx.url, { clockSynced: false });
    renderers.push(r);
    await r.opened;
    await ctx.app.startSimulation();
    for (let i = 0; i < 3; i++) {
      ctx.app.sim.mock.next();
      await sleep(80);
    }
    const count = (n: string) => ctx!.app.metrics.summaries().find((m) => m.name === n)?.count ?? 0;
    await waitFor(() => count('layout') >= 2);
    expect(count('transport')).toBe(0);
    expect(count('internal_total')).toBe(0);
    expect(count('sim_e2e')).toBe(0);
    expect(count('render_to_frame')).toBeGreaterThan(0);
  });
});
