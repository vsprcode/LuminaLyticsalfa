/**
 * Testes de integração SIMULADOS: servidor real + HTTP real + WebSocket real, contra o simulador do Holyrics.
 * Validam o software, não o Holyrics: a integração real continua PENDENTE até rodar com o programa.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_SONGS } from '../src/integrations/simulator/sample-songs.ts';
import { normalizeLyricText } from '../src/core/lyrics-text.ts';
import { control, createTestApp, FakeRenderer, sleep, waitFor } from './helpers.ts';

type Ctx = Awaited<ReturnType<typeof createTestApp>> & { renderer: FakeRenderer };
let ctx: Ctx;

const songText = (song: number, slide: number) => normalizeLyricText(SAMPLE_SONGS[song]!.slides[slide]!.text).text;

beforeEach(async () => {
  const base = await createTestApp();
  const renderer = new FakeRenderer(base.url);
  await renderer.opened;
  ctx = { ...base, renderer };
  await ctx.app.startSimulation();
  await waitFor(() => ctx.renderer.lastText() === songText(0, 0), 3000, 'primeiro slide');
});

afterEach(async () => {
  ctx.renderer.close();
  await ctx.app.close();
});

const mock = () => ctx.app.sim.mock;
const state = () => ctx.app.controller.machine.state;

async function expectText(text: string, label = text): Promise<void> {
  await waitFor(() => ctx.renderer.lastText() === text, 3000, label);
}

describe('funcional (simulado)', () => {
  it('avanço de slide', async () => {
    mock().next();
    await expectText(songText(0, 1));
    expect(state()).toBe('PRESENTING');
  });

  it('retorno ao slide anterior', async () => {
    mock().next();
    await expectText(songText(0, 1));
    mock().previous();
    await expectText(songText(0, 0));
  });

  it('repetição de refrão gera um comando por slide, na ordem', async () => {
    mock().present(0, 2);
    await expectText(songText(0, 2), 'refrão 1');
    mock().present(0, 3);
    await expectText(songText(0, 3), 'verso 2');
    mock().present(0, 4);
    await expectText(songText(0, 4), 'refrão 2');
    const keys = ctx.renderer.commands.map((c) => c.decision.slideKey);
    expect(keys).toContain('sim-aurora#3');
    expect(keys).toContain('sim-aurora#5');
    expect(ctx.renderer.last?.animate).toBe(true);
  });

  it('troca rápida: termina no slide certo, sequência estritamente crescente', async () => {
    for (let i = 0; i < 25; i++) {
      ctx.app.sim.advanceLooping();
      await sleep(3);
    }
    const key = mock().currentSlideKey();
    await waitFor(() => ctx.renderer.last?.decision.slideKey === key || (ctx.renderer.last?.decision.mode === 'clear' && !!key), 3000);
    await sleep(150);
    const seqs = ctx.renderer.commands.map((c) => c.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    const pos = mock().position!;
    const expected = normalizeLyricText(SAMPLE_SONGS[pos.songIndex]!.slides[pos.slideIndex]!.text);
    expect(ctx.app.controller.machine.display.lines).toEqual(expected.lines);
  });

  it('troca de música', async () => {
    mock().nextSong();
    await expectText(songText(1, 0));
    expect(ctx.renderer.last?.decision.slideKey).toBe('sim-caracteres#1');
  });

  it('letra extensa: todas as linhas preservadas', async () => {
    mock().present(3, 0);
    await expectText(songText(3, 0));
    expect(ctx.renderer.last?.decision.lines).toHaveLength(7);
  });

  it('acentuação e caracteres especiais chegam idênticos', async () => {
    for (const slide of [0, 1, 2]) {
      mock().present(1, slide);
      await expectText(songText(1, slide), `caracteres ${slide}`);
    }
  });

  it('tentativa de injeção chega como texto literal (sem interpretação)', async () => {
    mock().present(1, 3);
    await waitFor(() => ctx.renderer.last?.decision.slideKey === 'sim-caracteres#4');
    expect(ctx.renderer.last?.decision.lines).toEqual(['<script>alert("injeção")</script>', '<img src=x onerror=alert(1)> negrito']);
  });

  it('slides consecutivos idênticos: novo comando sem reanimar', async () => {
    mock().present(2, 0);
    await waitFor(() => ctx.renderer.last?.decision.slideKey === 'sim-identicos#1');
    mock().next();
    await waitFor(() => ctx.renderer.last?.decision.slideKey === 'sim-identicos#2');
    expect(ctx.renderer.last?.animate).toBe(false);
    expect(ctx.renderer.lastText()).toBe(songText(2, 0));
  });

  it('slide vazio: tela limpa, estado PRESENTING', async () => {
    mock().present(2, 2);
    await waitFor(() => ctx.renderer.last?.decision.reason === 'slide sem texto');
    expect(ctx.renderer.last?.decision.mode).toBe('clear');
    expect(state()).toBe('PRESENTING');
  });

  it('F9 (tela vazia), F8 (papel de parede) e F10 (tela preta)', async () => {
    mock().setModifier('f9', true);
    await waitFor(() => state() === 'TEXT_HIDDEN' && ctx.renderer.last?.decision.mode === 'clear');
    mock().setModifier('f9', false);
    await expectText(songText(0, 0), 'volta do F9');
    mock().setModifier('f8', true);
    await waitFor(() => state() === 'TEXT_HIDDEN');
    mock().setModifier('f8', false);
    mock().setModifier('f10', true);
    await waitFor(() => state() === 'BLACK_SCREEN' && ctx.renderer.last?.decision.mode === 'black');
    mock().setModifier('f10', false);
    await expectText(songText(0, 0), 'volta do F10');
  });

  it('encerramento da apresentação', async () => {
    mock().close();
    await waitFor(() => state() === 'PRESENTATION_ENDED');
    expect(ctx.renderer.last?.decision.mode).toBe('clear');
  });

  it('texto avulso (type=text) também é exibido', async () => {
    mock().present(4, 0);
    await expectText(songText(4, 0));
  });
});

describe('comunicação (simulado)', () => {
  it('desconexão do Holyrics: ERROR sem apagar de imediato, limpeza por segurança, reconexão automática', async () => {
    mock().setFaults({ offline: true });
    await waitFor(() => state() === 'ERROR', 3000, 'ERROR');
    // Falha ≠ tela vazia: a letra continua até staleClearMs (600 ms no teste).
    expect(ctx.renderer.last?.decision.mode).toBe('text');
    await waitFor(() => ctx.renderer.last?.decision.reason.includes('comunicação perdida') ?? false, 3000, 'limpeza');
    mock().setFaults({ offline: false });
    await waitFor(() => state() === 'PRESENTING', 3000, 'reconexão');
    await expectText(songText(0, 0), 'texto após reconexão');
  });

  it('respostas com JSON inválido contam como falha', async () => {
    mock().setFaults({ invalidJson: true });
    await waitFor(() => state() === 'ERROR');
    expect(ctx.app.controller.machine.lastError).toMatch(/JSON/);
    mock().setFaults({ invalidJson: false });
    await waitFor(() => state() === 'PRESENTING');
  });

  it('respostas fora do formato contam como falha (não como tela vazia)', async () => {
    mock().setFaults({ invalidShape: true });
    await waitFor(() => state() === 'ERROR');
    expect(ctx.app.controller.machine.lastError).toMatch(/campo "id"/);
    mock().setFaults({ invalidShape: false });
    await waitFor(() => state() === 'PRESENTING');
  });

  it('respostas atrasadas além do timeout viram falha; dentro do timeout funcionam', async () => {
    mock().setFaults({ latencyMs: 400 });
    await waitFor(() => state() === 'ERROR', 4000);
    expect(ctx.app.controller.machine.lastError).toMatch(/Tempo esgotado/);
    mock().setFaults({ latencyMs: 40 });
    mock().next();
    await expectText(songText(0, 1), 'com latência 40 ms');
    const rtt = ctx.app.metrics.summaries().find((m) => m.name === 'poll_rtt');
    expect(rtt?.last).toBeGreaterThanOrEqual(40);
  });

  it('Holyrics travado (sem resposta) → timeouts → ERROR', async () => {
    mock().setFaults({ hang: true });
    await waitFor(() => state() === 'ERROR', 4000);
    mock().setFaults({ hang: false });
    await waitFor(() => state() === 'PRESENTING', 4000);
  });

  it('token inválido é recusado e vira ERROR', async () => {
    ctx.app.connect({ host: '127.0.0.1', port: mock().port!, token: 'token-errado' });
    await waitFor(() => state() === 'ERROR');
    expect(ctx.app.controller.machine.lastError).toMatch(/invalid token/);
  });

  it('nenhum comando chega à projeção depois de desconectar (respostas atrasadas descartadas)', async () => {
    mock().setFaults({ latencyMs: 80 });
    await sleep(30);
    mock().next();
    ctx.app.disconnect();
    const count = ctx.renderer.commands.length;
    await sleep(400);
    const after = ctx.renderer.commands.slice(count);
    expect(after.every((c) => c.decision.mode === 'clear')).toBe(true);
    expect(ctx.renderer.last?.decision.reason).toBe('desconectado pelo operador');
  });

  it('nova janela de projeção recebe o estado atual (replay)', async () => {
    const second = new FakeRenderer(ctx.url);
    await second.opened;
    await waitFor(() => second.replays.length === 1);
    expect(second.replays[0]?.decision.lines.join('\n')).toBe(songText(0, 0));
    second.close();
  });

  it('gatilho do Holyrics antecipa a consulta (intervalo longo)', async () => {
    await ctx.app.close();
    const base = await createTestApp({
      holyrics: { pollIntervalMs: 3000, requestTimeoutMs: 300, failureThreshold: 3, maxBackoffMs: 500, pollModifiers: true, fullRefreshMs: 60000 },
    });
    const renderer = new FakeRenderer(base.url);
    await renderer.opened;
    ctx = { ...base, renderer };
    await ctx.app.startSimulation();
    await expectText(songText(0, 0), 'inicial');
    await sleep(100);
    mock().next();
    const t0 = Date.now();
    const res = await fetch(`${ctx.url}/hooks/holyrics?key=chave-de-teste-1234`, { method: 'POST', body: '{"qualquer":"coisa"}' });
    expect(res.status).toBe(204);
    await expectText(songText(0, 1), 'após gatilho');
    expect(Date.now() - t0).toBeLessThan(500);
    await waitFor(() => (ctx.app.metrics.summaries().find((m) => m.name === 'hook_to_frame')?.count ?? 0) > 0);
  });
});

describe('métricas (simulado)', () => {
  it('volta do Holyrics no mesmo slide não gera ponta a ponta falsa (troca antiga)', async () => {
    mock().next();
    await expectText(songText(0, 1));
    await sleep(300);
    ctx.app.metrics.reset();
    mock().setFaults({ offline: true });
    await waitFor(() => ctx.renderer.last?.decision.reason.includes('comunicação perdida') ?? false, 3000, 'limpeza');
    mock().setFaults({ offline: false });
    await expectText(songText(0, 1), 'mesmo slide depois da volta');
    await sleep(150);
    const sim = ctx.app.metrics.summaries().find((m) => m.name === 'sim_e2e');
    // Nenhuma troca nova: a reexibição não pode ser medida a partir da troca de antes da falha.
    expect(sim?.count ?? 0).toBe(0);
    // Uma troca nova depois da volta continua sendo medida normalmente.
    mock().next();
    await expectText(songText(0, 2));
    await waitFor(() => (ctx.app.metrics.summaries().find((m) => m.name === 'sim_e2e')?.count ?? 0) >= 1, 3000, 'medição nova');
    expect(ctx.app.metrics.summaries().find((m) => m.name === 'sim_e2e')?.max ?? 0).toBeLessThan(500);
  });

  it('registra latências internas e a ponta a ponta simulada', async () => {
    for (let i = 0; i < 4; i++) {
      mock().next();
      await sleep(80);
    }
    await waitFor(() => (ctx.app.metrics.summaries().find((m) => m.name === 'internal_total')?.count ?? 0) >= 3);
    const byName = Object.fromEntries(ctx.app.metrics.summaries().map((m) => [m.name, m]));
    for (const name of ['poll_rtt', 'full_fetch', 'processing', 'detect_to_send', 'transport', 'internal_total', 'sim_e2e']) {
      expect(byName[name]?.count, name).toBeGreaterThan(0);
    }
    // Com polling de 20 ms, a ponta a ponta simulada fica abaixo de ~ intervalo + RTTs + processamento.
    expect(byName.sim_e2e?.max).toBeLessThan(500);
  });
});
