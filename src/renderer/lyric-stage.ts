/**
 * Palco da letra: cria, anima e remove camadas de texto.
 *
 * Garantias contra resíduos visuais:
 * - No máximo 2 camadas no DOM: a atual (entrando) e a anterior (saindo).
 * - Ao chegar um novo comando, toda camada que já estava saindo é removida na hora,
 *   e as animações da camada atual são canceladas (timeline.kill) antes da troca.
 * - O texto entra via textContent (nunca innerHTML): conteúdo é sempre texto puro.
 *
 * A animação usa GSAP, isolada aqui atrás de show()/clear() para poder ser trocada no futuro.
 */
import { gsap } from 'gsap';
import {
  entryPreset,
  exitPreset,
  resolveEntryPreset,
  resolveExitPreset,
  type Transition,
} from '../engines/motion/presets.ts';
import {
  MAX_CHAR_TARGETS,
  countGraphemes,
  countWords,
  joinTokens,
  splitGraphemes,
  staggerStepMs,
  tokenizeLine,
  type Granularity,
} from '../engines/motion/tokens.ts';
import { lineText, sameWords, type ComposedLine, type Composition, type LayoutName } from '../engines/typography/compose.ts';
import { planEndMs, planEntry } from '../engines/motion/plan.ts';
import { fitText, type FitResult } from './fit.ts';

export interface ShowOptions {
  animate: boolean;
  durationMs: number;
  staggerMs: number;
  exitMs: number;
  /** Nome do preset de entrada ou "auto". */
  preset: string;
  granularity: Granularity;
  wordStaggerMs: number;
  charStaggerMs: number;
  maxSpreadMs: number;
  /** Saída da letra antiga: nome do preset ou "match" (acompanha a entrada). */
  exitPreset: string;
  /** overlap: entra enquanto a antiga sai; sequential: entra depois que a antiga saiu. */
  transition: Transition;
  /** No modo overlap: fração da saída sobreposta à entrada (1 = juntas, 0 = em sequência). */
  overlap: number;
  /** Força dos efeitos, 0 a 2. */
  intensity: number;
  /** Por palavra: duração proporcional ao tamanho da palavra. */
  varyByLength: boolean;
  /** Animações do sorteio da rotação automática (Fase 7, etapa D); ausente = lista padrão. */
  autoPool?: readonly string[];
}

export interface ShowResult extends FitResult {
  layoutMs: number;
  /** Preset efetivamente usado nesta troca. */
  preset: string;
  /** Modo efetivo (cai para um modo mais simples se a divisão não preservar o texto). */
  granularity: Granularity;
  /** Saída aplicada à letra anterior (null se não havia letra). */
  exitPreset: string | null;
  /** Layout tipográfico efetivo; "original" se a composição não foi usada ou não coube. */
  layout: LayoutName;
}

interface Layer {
  el: HTMLElement;
  block: HTMLElement;
  lines: string[];
  /** Elementos animados: as linhas ou as palavras. */
  targets: HTMLElement[];
  timeline: gsap.core.Timeline | null;
  /** Garante a letra visível mesmo se o navegador parar de entregar quadros (janela encoberta). */
  guard: ReturnType<typeof setTimeout> | null;
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export class LyricStage {
  /** Escala do tamanho máximo da letra (tema — Fase 6). */
  fontScale = 1;

  private readonly stage: HTMLElement;
  private current: Layer | null = null;
  private readonly exiting = new Set<Layer>();
  /** Último preset usado, para a rotação automática não repetir. */
  private lastPreset: string | null = null;
  /** Intensidade aplicada à saída da letra anterior. */
  private exitIntensity = 1;
  /** Chamado quando a animação de entrada termina (para estatística de quadros). */
  onEnterComplete: (() => void) | null = null;

  constructor(stage: HTMLElement) {
    this.stage = stage;
  }

  /** Linhas da letra atual (para "Reanimar letra"). */
  get currentLines(): string[] | null {
    return this.current ? [...this.current.lines] : null;
  }

  get currentText(): string | null {
    return this.current ? this.current.lines.join('\n') : null;
  }

  get layerCount(): number {
    return this.stage.querySelectorAll('.layer').length;
  }

  show(lines: string[], options: ShowOptions, composition: Composition | null = null): ShowResult {
    // O preset da letra nova é escolhido antes, para a saída da antiga poder acompanhá-lo.
    const presetName = resolveEntryPreset(
      options.preset,
      this.lastPreset,
      { lines: lines.length, words: countWords(lines) },
      options.autoPool,
    );
    this.lastPreset = presetName;
    const exitName = resolveExitPreset(options.exitPreset, presetName);
    this.exitIntensity = options.intensity;
    const hadPrevious = this.retireAll(options.exitMs, exitName);

    const el = document.createElement('div');
    el.className = 'layer';
    const block = document.createElement('div');
    block.className = 'block';
    block.lang = 'pt-BR';
    // Composição tipográfica só se as palavras forem exatamente as recebidas.
    const useComposition = composition !== null && sameWords(composition, lines);
    let layoutName: LayoutName = useComposition ? composition.layout : 'original';
    let built = buildLines(block, useComposition ? composition.lines : plainLines(lines), options.granularity);
    el.append(block);
    this.stage.append(el);

    const t0 = performance.now();
    if (layoutName === 'blocks') equalizeLineWidths(block);
    let fit = this.fit(el, block);
    // Seção 6.4: se a composição não couber legível, volta ao texto original.
    if (!fit.fits && useComposition) {
      block.replaceChildren();
      built = buildLines(block, plainLines(lines), options.granularity);
      fit = this.fit(el, block);
      layoutName = 'original';
    }
    const layoutMs = performance.now() - t0;
    const targets = built.targets;
    gsap.set(targets, { autoAlpha: 0 });

    const layer: Layer = { el, block, lines, targets, timeline: null, guard: null };
    this.current = layer;

    const duration = reducedMotion.matches ? Math.min(options.durationMs, 200) : options.durationMs;
    if (options.animate && duration > 0) {
      const rise = this.rise();
      // Quanto a letra nova espera a antiga sair: tudo (sequential) ou a parte não sobreposta (overlap).
      const waitFraction = options.transition === 'sequential' ? 1 : 1 - Math.min(1, Math.max(0, options.overlap));
      const delay = hadPrevious && !reducedMotion.matches ? Math.round(options.exitMs * waitFraction) : 0;
      layer.timeline = gsap.timeline({
        delay: delay / 1000,
        onComplete: () => {
          layer.timeline = null;
          this.onEnterComplete?.();
        },
      });
      const preset = entryPreset(presetName, rise, options.intensity);
      const perItem =
        built.granularity === 'char'
          ? options.charStaggerMs
          : built.granularity === 'word'
            ? options.wordStaggerMs
            : options.staggerMs;
      const step = reducedMotion.matches ? 0 : staggerStepMs(targets.length, perItem, options.maxSpreadMs);
      // Plano por item: cada palavra/linha/caractere com atraso e duração próprios.
      const plan = planEntry(
        targets.map((t) => t.textContent ?? ''),
        preset,
        { durationMs: duration, stepMs: step, varyByLength: built.granularity === 'word' && options.varyByLength },
      );
      plan.forEach((item, i) => {
        layer.timeline?.fromTo(
          targets[i] as HTMLElement,
          item.from,
          { ...item.to, duration: item.durationMs / 1000 },
          item.delayMs / 1000,
        );
      });
      const total = delay + planEndMs(plan);
      layer.guard = setTimeout(() => {
        layer.guard = null;
        if (this.current === layer && layer.timeline && layer.timeline.progress() < 1) layer.timeline.progress(1);
      }, total + 250);
    } else {
      gsap.set(targets, { autoAlpha: 1 });
      this.onEnterComplete?.();
    }

    return {
      ...fit,
      layoutMs,
      preset: presetName,
      granularity: built.granularity,
      exitPreset: hadPrevious ? exitName : null,
      layout: layoutName,
    };
  }

  /** Tela vazia (F8/F9/F10, slide vazio): a letra sai; com "match", sai em fade. */
  clear(exitMs: number, exitSetting = 'match', intensity = 1): void {
    this.exitIntensity = intensity;
    this.retireAll(exitMs, resolveExitPreset(exitSetting, null));
  }

  private rise(): number {
    return reducedMotion.matches ? 0 : Math.round(this.stage.clientHeight * 0.025);
  }

  /** Reajusta a fonte da camada atual (ex.: janela redimensionada), sem reanimar. */
  refit(): void {
    if (this.current) this.fit(this.current.el, this.current.block);
  }

  private fit(el: HTMLElement, block: HTMLElement): FitResult {
    const width = el.clientWidth;
    const height = el.clientHeight;
    const stageHeight = this.stage.clientHeight || height;
    return fitText(block, {
      width,
      height,
      maxPx: Math.max(12, stageHeight * 0.11 * this.fontScale),
      minNoWrapPx: Math.max(10, stageHeight * 0.045),
      minPx: Math.max(8, stageHeight * 0.016),
    });
  }

  /** Tira a letra atual de cena. Devolve true se havia letra. */
  private retireAll(exitMs: number, exitName: string): boolean {
    // Camadas que já estavam saindo são obsoletas: remoção imediata.
    for (const layer of this.exiting) this.destroy(layer);
    this.exiting.clear();

    const layer = this.current;
    this.current = null;
    if (!layer) return false;
    if (layer.guard) clearTimeout(layer.guard);
    layer.guard = null;
    layer.timeline?.kill();
    layer.timeline = null;
    gsap.killTweensOf(layer.targets);

    const duration = reducedMotion.matches ? 0 : exitMs;
    if (duration <= 0) {
      this.destroy(layer);
      return true;
    }
    this.exiting.add(layer);
    layer.timeline = gsap.timeline({
      onComplete: () => {
        this.exiting.delete(layer);
        this.destroy(layer);
      },
    });
    layer.timeline.to(layer.el, { ...exitPreset(exitName, this.rise(), this.exitIntensity).to, duration: duration / 1000 });
    layer.guard = setTimeout(() => {
      layer.guard = null;
      if (this.exiting.delete(layer)) this.destroy(layer);
    }, duration + 250);
    return true;
  }

  private destroy(layer: Layer): void {
    if (layer.guard) clearTimeout(layer.guard);
    layer.guard = null;
    layer.timeline?.kill();
    layer.timeline = null;
    gsap.killTweensOf([layer.el, ...layer.targets]);
    layer.el.remove();
  }
}

/**
 * Layout "em blocos": amplia cada linha até a largura da mais larga (no máximo 1,6×).
 * Mede a largura do conteúdo de cada linha num tamanho de referência e aplica a razão
 * em "em" na própria linha; o ajuste de fonte do bloco vem depois e mantém as proporções.
 */
function equalizeLineWidths(block: HTMLElement): void {
  const lines = Array.from(block.querySelectorAll<HTMLElement>('.line--fill'));
  if (lines.length < 2) return;
  block.classList.add('block--nowrap');
  block.style.fontSize = '100px';
  const range = document.createRange();
  const widths = lines.map((line) => {
    range.selectNodeContents(line);
    return range.getBoundingClientRect().width;
  });
  const widest = Math.max(...widths);
  lines.forEach((line, i) => {
    const w = widths[i]!;
    if (w > 0) line.style.fontSize = `${Math.min(1.6, widest / w).toFixed(3)}em`;
  });
}

/** Linhas sem composição tipográfica: o texto original, palavra por palavra, sem papéis. */
function plainLines(lines: readonly string[]): ComposedLine[] {
  return lines.map((line) => ({
    tokens: tokenizeLine(line).map((t) => ({ text: t.text, word: t.word, role: 'normal' as const })),
  }));
}

const ROLE_CLASS = { minor: 'word--minor', emphasis: 'word--emphasis', normal: '' } as const;

/**
 * Monta as linhas no bloco, conforme o modo:
 * - line: cada linha é um elemento animado;
 * - word: cada palavra vira um <span class="word">; os espaços ficam como texto comum;
 * - char: cada palavra vira um <span class="word"> (nunca quebra no meio) com um
 *   <span class="char"> por grafema dentro.
 * Palavras com papel tipográfico (menor/destaque) recebem uma classe no <span class="word">.
 * Todo texto entra por textContent (nunca HTML). Se a linha montada não for idêntica à
 * esperada, o bloco é refeito com o texto simples: a integridade da letra vale mais que o efeito.
 * O modo por caractere também cai para palavra quando há caracteres demais (desempenho).
 */
function buildLines(
  block: HTMLElement,
  source: readonly ComposedLine[],
  granularity: Granularity,
): { targets: HTMLElement[]; granularity: Granularity } {
  const texts = source.map(lineText);
  let mode: Granularity = granularity;
  if (mode === 'char' && countGraphemes(texts) > MAX_CHAR_TARGETS) mode = 'word';

  const targets: HTMLElement[] = [];
  let intact = true;
  source.forEach((line, li) => {
    const lineEl = document.createElement('div');
    lineEl.className = 'line';
    if (line.align) lineEl.classList.add(`line--${line.align}`);
    if (line.fill) lineEl.classList.add('line--fill');
    const styled = line.tokens.some((t) => t.word && t.role !== 'normal');
    if (mode === 'line' && !styled) {
      lineEl.textContent = texts[li]!;
    } else {
      for (const token of line.tokens) {
        if (!token.word) {
          lineEl.append(document.createTextNode(token.text));
          continue;
        }
        const wordEl = document.createElement('span');
        wordEl.className = 'word';
        if (ROLE_CLASS[token.role]) wordEl.classList.add(ROLE_CLASS[token.role]);
        if (mode === 'char') {
          const chars = splitGraphemes(token.text);
          if (chars.join('') !== token.text) intact = false;
          for (const ch of chars) {
            const charEl = document.createElement('span');
            charEl.className = 'char';
            charEl.textContent = ch;
            wordEl.append(charEl);
            targets.push(charEl);
          }
        } else {
          wordEl.textContent = token.text;
          if (mode === 'word') targets.push(wordEl);
        }
        lineEl.append(wordEl);
      }
    }
    if (mode === 'line') targets.push(lineEl);
    if (lineEl.textContent !== texts[li]) intact = false;
    block.append(lineEl);
  });
  if (intact) return { targets, granularity: mode };

  block.replaceChildren();
  const fallback: HTMLElement[] = [];
  for (const text of texts) {
    const lineEl = document.createElement('div');
    lineEl.className = 'line';
    lineEl.textContent = text;
    block.append(lineEl);
    fallback.push(lineEl);
  }
  return { targets: fallback, granularity: 'line' };
}
