/**
 * Aplicação de um tema (Fase 6, seção 9.5): traduz o tema em parâmetros dos motores — sem que os
 * motores saibam o que é um tema (independência, 9.1). Cálculo puro (testável).
 */
import type { AudioSettings } from '../audio/settings.ts';
import { findBackground, type BackgroundDef, type BackgroundLook } from '../graphics/backgrounds.ts';
import type { AnimationSettings, TypographySettings } from '../../shared/protocol.ts';
import { themeLook, type ThemeDefinition } from './schema.ts';

export interface ResolvedTheme {
  typography: Pick<TypographySettings, 'fontFamily' | 'fontWeight' | 'textColor' | 'fontScale' | 'letterSpacing' | 'lineBreaks' | 'extraLayouts' | 'texture'>;
  animation: Pick<
    AnimationSettings,
    'preset' | 'granularity' | 'exitPreset' | 'transition' | 'intensity' | 'durationMs' | 'staggerMs' | 'exitMs' | 'wordStaggerMs' | 'charStaggerMs' | 'maxSpreadMs'
  >;
  background: string;
  look: BackgroundLook;
  audio: Pick<AudioSettings, 'focus' | 'intensity'> & { bass: Pick<AudioSettings['bassLine'], 'style' | 'color' | 'y'> };
}

/** `baseAnimation` = tempos de config/default.json (a velocidade do tema divide esses tempos). */
export function resolveTheme(theme: ThemeDefinition, baseAnimation: AnimationSettings, fundos: readonly BackgroundDef[]): ResolvedTheme {
  const speed = Math.min(2, Math.max(0.5, theme.motion.speed));
  const ms = (v: number) => Math.round(v / speed);
  const base = findBackground(fundos, theme.graphics.background);
  return {
    typography: {
      fontFamily: theme.typography.fontFamily,
      fontWeight: theme.typography.fontWeight,
      textColor: theme.colors.text,
      fontScale: theme.typography.fontScale,
      letterSpacing: theme.typography.letterSpacing,
      lineBreaks: theme.typography.lineBreaks,
      extraLayouts: [...theme.typography.layouts],
      texture: theme.typography.texture,
    },
    animation: {
      preset: theme.motion.entry,
      granularity: theme.motion.granularity,
      exitPreset: theme.motion.exit,
      transition: theme.motion.transition,
      intensity: theme.motion.intensity,
      durationMs: ms(baseAnimation.durationMs),
      staggerMs: ms(baseAnimation.staggerMs),
      exitMs: ms(baseAnimation.exitMs),
      wordStaggerMs: ms(baseAnimation.wordStaggerMs),
      charStaggerMs: ms(baseAnimation.charStaggerMs),
      maxSpreadMs: ms(baseAnimation.maxSpreadMs),
    },
    background: base.id,
    look: themeLook(theme, base),
    audio: { focus: theme.audio.focus, intensity: theme.audio.intensity, bass: { ...theme.audio.bass } },
  };
}
