/**
 * Máquina de estados da apresentação — função pura (sem relógio, sem E/S).
 *
 * Princípios:
 * - Falha de comunicação NUNCA é interpretada como tela vazia: enquanto a falha durar,
 *   a decisão de exibição anterior é mantida...
 * - ...mas só até `staleClearMs` desde a última resposta válida. Depois disso a letra é
 *   retirada por segurança, para não ficar indefinidamente no telão (estado ERROR continua visível no painel).
 * - Estados só são inferidos a partir de campos documentados da API; o que não for reconhecido vira UNKNOWN
 *   e não exibe texto.
 */
import type { AppState, DisplayDecision } from '../shared/protocol.ts';
import { normalizeLyricText } from './lyrics-text.ts';
import { TEXT_PRESENTATION_TYPES, type PresentationSnapshot } from './presentation.ts';

export interface MachineConfig {
  /** Falhas consecutivas até declarar ERROR. */
  failureThreshold: number;
  /** Tempo sem resposta válida após o qual a letra é retirada da tela. */
  staleClearMs: number;
}

export interface MachineState {
  state: AppState;
  active: boolean;
  hadPresentation: boolean;
  consecutiveFailures: number;
  lastSuccessAt: number | null;
  lastError: string | null;
  snapshot: PresentationSnapshot | null;
  display: DisplayDecision;
}

export type MachineEvent =
  | { type: 'CONNECT'; at: number }
  | { type: 'DISCONNECT'; at: number }
  | { type: 'POLL_OK'; at: number; snapshot: PresentationSnapshot }
  | { type: 'POLL_FAIL'; at: number; error: string }
  | { type: 'TICK'; at: number };

export function clearDecision(reason: string): DisplayDecision {
  return { mode: 'clear', lines: [], slideKey: null, reason };
}

export function initialMachineState(): MachineState {
  return {
    state: 'DISCONNECTED',
    active: false,
    hadPresentation: false,
    consecutiveFailures: 0,
    lastSuccessAt: null,
    lastError: null,
    snapshot: null,
    display: clearDecision('desconectado'),
  };
}

export interface Classification {
  state: AppState;
  display: DisplayDecision;
}

/** Converte um retrato da apresentação em estado + decisão de exibição. */
export function classify(snapshot: PresentationSnapshot, hadPresentation: boolean): Classification {
  const p = snapshot.presentation;
  const m = snapshot.modifiers;
  const black = (reason: string): Classification => ({
    state: 'BLACK_SCREEN',
    display: { mode: 'black', lines: [], slideKey: null, reason },
  });
  const hidden = (reason: string, state: AppState = 'TEXT_HIDDEN'): Classification => ({
    state,
    display: clearDecision(reason),
  });

  if (m.black === true) return black('F10 — tela preta');

  if (p === null) {
    return hidden('nenhuma apresentação ativa', hadPresentation ? 'PRESENTATION_ENDED' : 'CONNECTED');
  }

  switch (p.slideType) {
    case null:
    case 'default':
      break;
    case 'black':
      return black('slide do tipo black');
    case 'blank':
      return hidden('slide do tipo blank');
    case 'wallpaper':
      return hidden('slide do tipo wallpaper');
    case 'final_slide':
      return hidden('slide final');
    default:
      return hidden(`slide_type não reconhecido: ${p.slideType}`, 'UNKNOWN');
  }

  if (m.blank === true) return hidden('F9 — tela vazia');
  if (m.wallpaper === true) return hidden('F8 — papel de parede');

  if (!TEXT_PRESENTATION_TYPES.has(p.type)) return hidden(`apresentação sem texto (${p.type})`);
  if (!snapshot.textAvailable) return hidden('texto do slide indisponível na API', 'UNKNOWN');

  const slideKey = `${p.id}#${p.slideNumber ?? '?'}`;
  const normalized = normalizeLyricText(snapshot.rawText);
  if (normalized.lines.length === 0) {
    return { state: 'PRESENTING', display: { mode: 'clear', lines: [], slideKey, reason: 'slide sem texto' } };
  }
  return {
    state: 'PRESENTING',
    display: { mode: 'text', lines: normalized.lines, slideKey, reason: 'slide em apresentação' },
  };
}

export function reduce(state: MachineState, event: MachineEvent, config: MachineConfig): MachineState {
  switch (event.type) {
    case 'CONNECT':
      return {
        ...initialMachineState(),
        active: true,
        state: 'CONNECTING',
        display: clearDecision('conectando'),
      };

    case 'DISCONNECT':
      return { ...initialMachineState(), display: clearDecision('desconectado pelo operador') };

    case 'POLL_OK': {
      if (!state.active) return state;
      const { state: appState, display } = classify(event.snapshot, state.hadPresentation);
      return {
        ...state,
        state: appState,
        hadPresentation: state.hadPresentation || event.snapshot.presentation !== null,
        consecutiveFailures: 0,
        lastSuccessAt: event.at,
        lastError: null,
        snapshot: event.snapshot,
        display,
      };
    }

    case 'POLL_FAIL': {
      if (!state.active) return state;
      const failures = state.consecutiveFailures + 1;
      return {
        ...state,
        consecutiveFailures: failures,
        lastError: event.error,
        state: failures >= config.failureThreshold ? 'ERROR' : state.state,
      };
    }

    case 'TICK': {
      if (!state.active || state.consecutiveFailures === 0) return state;
      if (state.display.mode !== 'text') return state;
      const reference = state.lastSuccessAt ?? event.at;
      if (event.at - reference < config.staleClearMs) return state;
      return {
        ...state,
        display: clearDecision('comunicação perdida — letra retirada por segurança'),
      };
    }
  }
}

/** Duas decisões produzem a mesma imagem na tela? */
export function sameVisual(a: DisplayDecision, b: DisplayDecision): boolean {
  if (a.mode !== b.mode) return false;
  if (a.lines.length !== b.lines.length) return false;
  return a.lines.every((line, i) => line === b.lines[i]);
}

/** Duas decisões são idênticas, inclusive a origem (slide)? */
export function sameDecision(a: DisplayDecision, b: DisplayDecision): boolean {
  return sameVisual(a, b) && a.slideKey === b.slideKey;
}
