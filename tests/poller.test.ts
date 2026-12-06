import { afterEach, describe, expect, it } from 'vitest';
import { nowMs } from '../src/shared/clock.ts';
import { HolyricsApiError, type ApiCaller, type ReadOnlyAction } from '../src/integrations/holyrics/api-client.ts';
import { HolyricsPoller, type PollOutcome, type PollerConfig } from '../src/integrations/holyrics/poller.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: tempo esgotado');
    await sleep(5);
  }
}

interface FakeState {
  slide: number;
  delayMs: number;
  fail: Error | null;
  f8Error: Error | null;
  f9Error?: Error | null;
}

function fakeHolyrics(state: FakeState) {
  const calls: { action: ReadOnlyAction; body: Record<string, unknown> }[] = [];
  let inFlightLight = 0;
  let maxInFlightLight = 0;
  const caller: ApiCaller = async (action, body) => {
    calls.push({ action, body });
    const isLight = action === 'GetCurrentPresentation' && !body.include_slides;
    if (isLight) maxInFlightLight = Math.max(maxInFlightLight, ++inFlightLight);
    const sentAt = nowMs();
    try {
      if (state.delayMs) await sleep(state.delayMs);
      if (state.fail) throw state.fail;
      let data: unknown;
      if (action === 'GetCurrentPresentation') {
        data = {
          id: 's1',
          type: 'song',
          name: 'S',
          slide_number: state.slide,
          total_slides: 3,
          slide_type: 'default',
          ...(body.include_slides
            ? { slides: [1, 2, 3].map((n) => ({ number: n, text: `Texto ${n}`, theme_id: 't' })) }
            : {}),
        };
      } else if (action === 'GetF8') {
        if (state.f8Error) throw state.f8Error;
        data = false;
      } else if (action === 'GetF9' && state.f9Error) {
        throw state.f9Error;
      } else data = false;
      return { data, rttMs: nowMs() - sentAt, sentAt, receivedAt: nowMs() };
    } finally {
      if (isLight) inFlightLight--;
    }
  };
  return {
    caller,
    calls,
    get maxInFlightLight() {
      return maxInFlightLight;
    },
    fullFetches: () => calls.filter((c) => c.action === 'GetCurrentPresentation' && c.body.include_slides).length,
  };
}

const baseConfig: PollerConfig = {
  pollIntervalMs: 5,
  requestTimeoutMs: 200,
  maxBackoffMs: 80,
  pollModifiers: true,
  modifiersEveryNTicks: 1,
  fullRefreshMs: 60000,
};

let poller: HolyricsPoller | null = null;
afterEach(() => poller?.stop());

function makePoller(state: FakeState, config: Partial<PollerConfig> = {}) {
  const fake = fakeHolyrics(state);
  const outcomes: PollOutcome[] = [];
  const notices: string[] = [];
  poller = new HolyricsPoller(fake.caller, { ...baseConfig, ...config }, {
    onOutcome: (o) => outcomes.push(o),
    onNotice: (_l, m) => notices.push(m),
  });
  return { fake, outcomes, notices, poller };
}

describe('HolyricsPoller', () => {
  it('nunca sobrepõe ciclos (no máximo 1 consulta leve em andamento)', async () => {
    const state: FakeState = { slide: 1, delayMs: 12, fail: null, f8Error: null };
    const { fake, outcomes, poller: p } = makePoller(state, { pollIntervalMs: 1 });
    p.start();
    for (let i = 0; i < 10; i++) p.wake(); // wakes em rajada não criam ciclos paralelos
    await waitFor(() => outcomes.length >= 8);
    expect(fake.maxInFlightLight).toBe(1);
  });

  it('consulta completa (include_slides) só quando a assinatura muda', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: null, f8Error: null };
    const { fake, outcomes, poller: p } = makePoller(state);
    p.start();
    await waitFor(() => outcomes.length >= 10);
    expect(fake.fullFetches()).toBe(1);
    const first = outcomes[0];
    expect(first?.ok && first.snapshot.rawText).toBe('Texto 1');
    state.slide = 2;
    await waitFor(() => outcomes.some((o) => o.ok && o.snapshot.rawText === 'Texto 2'));
    expect(fake.fullFetches()).toBe(2);
    const changed = outcomes.filter((o) => o.ok && o.changed).length;
    expect(changed).toBe(2);
  });

  it('revalida o texto periodicamente (fullRefreshMs)', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: null, f8Error: null };
    const { fake, poller: p } = makePoller(state, { fullRefreshMs: 30 });
    p.start();
    await sleep(200);
    expect(fake.fullFetches()).toBeGreaterThanOrEqual(3);
  });

  it('backoff exponencial limitado ao máximo', () => {
    const { poller: p } = makePoller({ slide: 1, delayMs: 0, fail: null, f8Error: null }, { pollIntervalMs: 100, maxBackoffMs: 1000 });
    expect([1, 2, 3, 4, 5].map((n) => p.backoffDelay(n))).toEqual([200, 400, 800, 1000, 1000]);
  });

  it('falhas são reportadas e a reconexão é automática', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: new HolyricsApiError('network', 'recusado'), f8Error: null };
    const { outcomes, poller: p } = makePoller(state);
    p.start();
    await waitFor(() => outcomes.filter((o) => !o.ok).length >= 3);
    const failures = outcomes.filter((o): o is Extract<PollOutcome, { ok: false }> => !o.ok);
    expect(failures.map((f) => f.consecutiveFailures).slice(0, 3)).toEqual([1, 2, 3]);
    state.fail = null;
    await waitFor(() => outcomes.at(-1)?.ok === true);
    expect(p.isRunning).toBe(true);
  });

  it('descarta respostas atrasadas de uma geração anterior (após stop)', async () => {
    const state: FakeState = { slide: 1, delayMs: 60, fail: null, f8Error: null };
    const { outcomes, poller: p } = makePoller(state);
    p.start();
    await sleep(20);
    p.stop();
    await sleep(120);
    expect(outcomes).toHaveLength(0);
  });

  it('wake() antecipa a consulta mesmo com intervalo longo', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: null, f8Error: null };
    const { outcomes, poller: p } = makePoller(state, { pollIntervalMs: 5000 });
    p.start();
    await waitFor(() => outcomes.length === 1);
    state.slide = 3;
    const t0 = Date.now();
    p.wake();
    await waitFor(() => outcomes.length === 2, 500);
    expect(Date.now() - t0).toBeLessThan(200);
    const last = outcomes[1];
    expect(last?.ok && last.trigger).toBe('wake');
    expect(last?.ok && last.snapshot.rawText).toBe('Texto 3');
  });

  it('sem permissão para F8/F9/F10: desativa os modificadores e continua funcionando', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: null, f8Error: new HolyricsApiError('api_error', 'sem permissão') };
    const { fake, outcomes, notices, poller: p } = makePoller(state);
    p.start();
    await waitFor(() => outcomes.length >= 5);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(p.unavailableModifiers).toEqual(['GetF8']);
    expect(p.modifiersAvailable).toBe(true);
    expect(notices.join(' ')).toMatch(/GetF8 indisponível/);
    const callsAfter = fake.calls.slice(-6).filter((c) => c.action === 'GetF8');
    expect(callsAfter).toHaveLength(0);
    expect(fake.calls.some((c) => c.action === 'GetF9')).toBe(true);
  });

  it('GetF9 inexistente (HTTP 404) não derruba a leitura: só F9 é desativada', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: null, f8Error: null, f9Error: new HolyricsApiError('http', 'HTTP 404 em GetF9.', 404) };
    const { outcomes, notices, poller: p } = makePoller(state);
    p.start();
    await waitFor(() => outcomes.length >= 5);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(p.unavailableModifiers).toEqual(['GetF9']);
    expect(notices.join(' ')).toMatch(/GetF9 indisponível/);
  });

  it('timeout de rede conta como falha (não como tela vazia)', async () => {
    const state: FakeState = { slide: 1, delayMs: 0, fail: new HolyricsApiError('timeout', 'tempo esgotado'), f8Error: null };
    const { outcomes, poller: p } = makePoller(state);
    p.start();
    await waitFor(() => outcomes.length >= 1);
    expect(outcomes[0]?.ok).toBe(false);
  });
});
