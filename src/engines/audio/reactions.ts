/**
 * Reação visual (Fase 5, seção 8.4): transforma o estado do áudio em modulações para o visual —
 * intensidade da iluminação · movimento de partículas · escala de elementos gráficos ·
 * pulsação do fundo · intensidade de gradientes · velocidade de animações · efeitos de destaque.
 *
 * Cada reação = alvo (0–1, quanto aquele efeito reage) × intensidade geral, e nunca passa do
 * limite de reação (`limit`), que protege a legibilidade. Sem som, tudo volta a 0.
 */
import type { AudioState } from './beats.ts';
import type { AudioSettings } from './settings.ts';

export interface AudioModulation {
  /** Reforço de cada efeito, 0 a `limit`. */
  light: number;
  particles: number;
  scale: number;
  pulse: number;
  gradient: number;
  animation: number;
  highlight: number;
  /** Linha bass: energia dos graves com a batida, 0 a 1 (só se a linha estiver ligada). */
  bassLine: number;
  /** Pulso da letra, 0 a 1 (já multiplicado pela quantidade escolhida; 0 se desligado). */
  text: number;
  /** Energia do instrumento em foco (drive), normalizada pelos últimos ~4 s, 0 a 1. */
  focusDrive: number;
  /** Batida do foco detectada neste quadro (gatilho seco, ex.: respingo de tinta). */
  beat: boolean;
}

export const NO_MODULATION: AudioModulation = { light: 0, particles: 0, scale: 0, pulse: 0, gradient: 0, animation: 0, highlight: 0, bassLine: 0, text: 0, focusDrive: 0, beat: false };

/**
 * Uma só fonte de movimento (o FOCO): `hit` = batida do foco (pulsação), `drive` = energia do foco.
 * Bateria: só pela batida (seco e preciso). Baixo e guitarra: pela energia (acompanha as notas).
 */
export function computeReactions(state: AudioState, s: AudioSettings): AudioModulation {
  if (!s.enabled || !state.active) return NO_MODULATION;
  const cap = Math.min(1, Math.max(0, s.limit));
  const k = Math.min(2, Math.max(0, s.intensity));
  const lim = (v: number) => Math.min(cap, Math.max(0, v * k));
  const t = s.targets;
  // Bateria: só a batida move o visual (a energia dos graves também sobe com voz grave).
  const w = s.focus === 'bateria' ? 1 : 0.25; // peso da batida
  const v = w * state.pulse + (1 - w) * state.drive;
  const boost = state.highEnergy ? 1.15 : 1;
  return {
    light: lim(t.light * v * boost),
    particles: lim(t.particles * v),
    scale: lim(t.scale * v),
    pulse: lim(t.pulse * v),
    gradient: lim(t.gradient * v * boost),
    animation: lim(t.animation * (s.focus === 'bateria' ? state.pulse : state.drive)),
    highlight: lim(t.highlight * v),
    bassLine: s.bassLine.enabled ? Math.min(1, Math.max(0, v * Math.max(k, 0.5))) : 0,
    // Pulso da letra: segue a batida do foco; a quantidade (bem pequena por padrão) decide o tamanho.
    text: s.textPulse.enabled ? Math.min(1, Math.max(0, v * k)) * s.textPulse.amount : 0,
    // Entregues "crus" para o fundo de tinta reagir ao instrumento (sem o pulse suavizado).
    focusDrive: state.drive,
    beat: state.beat,
  };
}
