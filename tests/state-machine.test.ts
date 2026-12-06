import { describe, expect, it } from 'vitest';
import type { PresentationView } from '../src/shared/protocol.ts';
import { UNKNOWN_MODIFIERS, type PresentationSnapshot } from '../src/core/presentation.ts';
import { classify, initialMachineState, reduce, type MachineState } from '../src/core/state-machine.ts';

const config = { failureThreshold: 3, staleClearMs: 1000 };

function view(partial: Partial<PresentationView> = {}): PresentationView {
  return {
    id: 'song1',
    type: 'song',
    name: 'Música',
    slideNumber: 1,
    totalSlides: 4,
    slideType: 'default',
    slideDescription: null,
    ...partial,
  };
}

function snap(partial: Partial<PresentationSnapshot> = {}): PresentationSnapshot {
  return { presentation: view(), modifiers: UNKNOWN_MODIFIERS, rawText: 'Linha A\nLinha B', textAvailable: true, ...partial };
}

function connected(): MachineState {
  return reduce(initialMachineState(), { type: 'CONNECT', at: 0 }, config);
}

describe('classify', () => {
  it('slide com texto → PRESENTING exibindo as linhas', () => {
    const c = classify(snap(), false);
    expect(c.state).toBe('PRESENTING');
    expect(c.display).toMatchObject({ mode: 'text', lines: ['Linha A', 'Linha B'], slideKey: 'song1#1' });
  });

  it('F10 tem prioridade e gera BLACK_SCREEN', () => {
    const c = classify(snap({ modifiers: { wallpaper: true, blank: true, black: true } }), false);
    expect(c.state).toBe('BLACK_SCREEN');
    expect(c.display.mode).toBe('black');
  });

  it('F9 e F8 ocultam o texto (TEXT_HIDDEN)', () => {
    expect(classify(snap({ modifiers: { wallpaper: false, blank: true, black: false } }), false).state).toBe('TEXT_HIDDEN');
    expect(classify(snap({ modifiers: { wallpaper: true, blank: false, black: false } }), false).state).toBe('TEXT_HIDDEN');
  });

  it('slide_type documentados: black, blank, wallpaper, final_slide', () => {
    expect(classify(snap({ presentation: view({ slideType: 'black' }) }), false).state).toBe('BLACK_SCREEN');
    for (const t of ['blank', 'wallpaper', 'final_slide']) {
      const c = classify(snap({ presentation: view({ slideType: t }) }), false);
      expect(c.state).toBe('TEXT_HIDDEN');
      expect(c.display.mode).toBe('clear');
    }
  });

  it('slide_type desconhecido → UNKNOWN sem texto', () => {
    const c = classify(snap({ presentation: view({ slideType: 'futuro' }) }), false);
    expect(c.state).toBe('UNKNOWN');
    expect(c.display.mode).toBe('clear');
  });

  it('sem apresentação: CONNECTED antes de qualquer apresentação, PRESENTATION_ENDED depois', () => {
    expect(classify(snap({ presentation: null }), false).state).toBe('CONNECTED');
    expect(classify(snap({ presentation: null }), true).state).toBe('PRESENTATION_ENDED');
  });

  it('apresentação sem texto (imagem/áudio) oculta a letra', () => {
    expect(classify(snap({ presentation: view({ type: 'image' }) }), false).state).toBe('TEXT_HIDDEN');
  });

  it('texto indisponível na API (ex.: versículo) → UNKNOWN sem exibir nada', () => {
    const c = classify(snap({ presentation: view({ type: 'verse' }), textAvailable: false, rawText: null }), false);
    expect(c.state).toBe('UNKNOWN');
    expect(c.display.mode).toBe('clear');
  });

  it('slide vazio legítimo → PRESENTING com tela limpa', () => {
    const c = classify(snap({ rawText: '' }), false);
    expect(c.state).toBe('PRESENTING');
    expect(c.display).toMatchObject({ mode: 'clear', reason: 'slide sem texto' });
  });
});

describe('reduce', () => {
  it('CONNECT → CONNECTING; POLL_OK → estado classificado', () => {
    let s = connected();
    expect(s.state).toBe('CONNECTING');
    s = reduce(s, { type: 'POLL_OK', at: 10, snapshot: snap() }, config);
    expect(s.state).toBe('PRESENTING');
    expect(s.lastSuccessAt).toBe(10);
  });

  it('falha de comunicação NÃO apaga a letra nem vira "tela vazia"', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    s = reduce(s, { type: 'POLL_FAIL', at: 100, error: 'timeout' }, config);
    expect(s.state).toBe('PRESENTING');
    expect(s.display.mode).toBe('text');
    s = reduce(s, { type: 'POLL_FAIL', at: 200, error: 'timeout' }, config);
    s = reduce(s, { type: 'POLL_FAIL', at: 300, error: 'timeout' }, config);
    expect(s.state).toBe('ERROR');
    expect(s.display.mode).toBe('text');
  });

  it('letra antiga é retirada por segurança após staleClearMs sem resposta válida', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    s = reduce(s, { type: 'POLL_FAIL', at: 100, error: 'x' }, config);
    s = reduce(s, { type: 'TICK', at: 900 }, config);
    expect(s.display.mode).toBe('text');
    s = reduce(s, { type: 'TICK', at: 1000 }, config);
    expect(s.display.mode).toBe('clear');
    expect(s.display.reason).toMatch(/comunicação perdida/);
  });

  it('TICK não limpa nada enquanto a comunicação está saudável', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    s = reduce(s, { type: 'TICK', at: 999999 }, config);
    expect(s.display.mode).toBe('text');
  });

  it('recuperação após ERROR volta ao estado real', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    for (let i = 1; i <= 3; i++) s = reduce(s, { type: 'POLL_FAIL', at: i, error: 'x' }, config);
    expect(s.state).toBe('ERROR');
    s = reduce(s, { type: 'POLL_OK', at: 50, snapshot: snap() }, config);
    expect(s.state).toBe('PRESENTING');
    expect(s.consecutiveFailures).toBe(0);
  });

  it('DISCONNECT limpa a tela e ignora resultados posteriores', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    s = reduce(s, { type: 'DISCONNECT', at: 1 }, config);
    expect(s.state).toBe('DISCONNECTED');
    expect(s.display.mode).toBe('clear');
    s = reduce(s, { type: 'POLL_OK', at: 2, snapshot: snap() }, config);
    expect(s.state).toBe('DISCONNECTED');
  });

  it('encerramento da apresentação → PRESENTATION_ENDED', () => {
    let s = reduce(connected(), { type: 'POLL_OK', at: 0, snapshot: snap() }, config);
    s = reduce(s, { type: 'POLL_OK', at: 1, snapshot: snap({ presentation: null, rawText: null, textAvailable: false }) }, config);
    expect(s.state).toBe('PRESENTATION_ENDED');
    expect(s.display.mode).toBe('clear');
  });
});
