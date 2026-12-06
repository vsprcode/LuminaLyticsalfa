/**
 * Fundo "tinta que reage ao som" (Fase 9): a detecção de batida e o relógio da tinta.
 * Silêncio = parado; batida = respingo; o relógio só anda com som.
 */
import { describe, expect, it } from 'vitest';
import { PaintReactor, PAINT_MAX_HITS, PAINT_REFRACTORY, PAINT_FRAGMENT_SHADER } from '../src/engines/graphics/paint-reactive.ts';

describe('PaintReactor', () => {
  it('silêncio: nada se move e o relógio não anda', () => {
    const r = new PaintReactor();
    let t = 0;
    for (let i = 0; i < 60; i++) { r.update(16, 0, false, 0, t); t += 0.016; }
    expect(r.hits().length).toBe(0);
    expect(r.clock).toBe(0);
    expect(r.level).toBe(0);
  });

  it('uma batida detectada gera um respingo e faz o relógio andar', () => {
    const r = new PaintReactor();
    r.update(16, 0, false, 0, 0);
    r.update(16, 0.8, true, 0.8, 0.1);   // batida real do foco → respingo
    expect(r.hits().length).toBe(1);
    const c0 = r.clock;
    r.update(16, 0.3, false, 0.0, 0.12); // ainda há energia recente → relógio anda
    expect(r.clock).toBeGreaterThan(c0);
  });

  it('salto de subida do drive também dispara (sem batida marcada)', () => {
    const r = new PaintReactor();
    r.update(16, 0.0, false, 0, 0);      // drive baixo: rearma
    r.update(16, 0.9, false, 0, 0.2);    // sobe acima do limiar → respingo, mesmo sem beat
    expect(r.hits().length).toBe(1);
  });

  it('respeita o tempo mínimo entre batidas (não metralha)', () => {
    const r = new PaintReactor();
    let t = 0;
    // o drive sobe e desce rápido todo quadro; só deve disparar a cada PAINT_REFRACTORY
    for (let i = 0; i < 40; i++) {
      const drive = i % 2 === 0 ? 0.9 : 0.0;   // energia do foco sobe e desce
      r.update(16, drive, false, 0, t); t += 0.016;
    }
    expect(r.hits().length).toBeLessThanOrEqual(Math.ceil(0.64 / PAINT_REFRACTORY) + 1);
    expect(r.hits().length).toBeGreaterThan(1);
  });

  it('mantém no máximo PAINT_MAX_HITS respingos vivos', () => {
    const r = new PaintReactor();
    let t = 0;
    for (let i = 0; i < 60; i++) {
      r.update(16, 0.9, true, 0.9, t); t += PAINT_REFRACTORY + 0.02;   // batida
      r.update(16, 0.0, false, 0.0, t); t += 0.02;                     // solta (rearma)
    }
    expect(r.hits().length).toBeLessThanOrEqual(PAINT_MAX_HITS);
  });

  it('depois do som parar, a tinta assenta e então congela', () => {
    const r = new PaintReactor();
    r.update(16, 0.9, true, 0.9, 0.1);
    let t = 0.1, moving = true, frozenAt = 0;
    for (let i = 0; i < 400; i++) {
      t += 0.016;
      moving = r.update(16, 0, false, 0, t);
      if (!moving) { frozenAt = t; break; }
    }
    expect(moving).toBe(false);
    expect(frozenAt).toBeGreaterThan(0.1);   // ainda assentou por um tempo
    const c = r.clock;
    r.update(16, 0, false, 0, t + 1);        // mais silêncio: relógio não anda
    expect(r.clock).toBe(c);
  });

  it('fill preenche idade/força/posição e sementes', () => {
    const r = new PaintReactor();
    r.update(16, 0.8, true, 0.9, 1.0);
    const ages = new Float32Array(PAINT_MAX_HITS * 4);
    const seeds = new Float32Array(PAINT_MAX_HITS);
    r.fill(1.5, ages, seeds);
    expect(ages[0]!).toBeCloseTo(0.5, 5);     // idade = time - t
    expect(ages[1]!).toBeGreaterThan(0);      // força
    expect(Math.abs(ages[2]!)).toBeLessThanOrEqual(1);  // x
    expect(Math.abs(ages[3]!)).toBeLessThanOrEqual(1);  // y
  });
});


describe('shader de tinta — blindagem', () => {
  it('prende a cor final na faixa 0..1 e zera NaN (nenhuma placa estoura em branco/preto)', () => {
    expect(PAINT_FRAGMENT_SHADER).toContain('clamp(col, 0.0, 1.0)');
    expect(PAINT_FRAGMENT_SHADER).toContain('notEqual(col,col)');
  });

  it('é SEM textura: a imagem fica numa camada de HTML (imune à captura de tela)', () => {
    expect(PAINT_FRAGMENT_SHADER).not.toContain('sampler2D');
    expect(PAINT_FRAGMENT_SHADER).not.toContain('uImg');
    expect(PAINT_FRAGMENT_SHADER).toContain('uCol1'); // respingos em cores da paleta
  });
});

describe('PaintReactor.motion (animação da imagem por CSS)', () => {
  it('silêncio: sem pulo nem brilho', () => {
    const r = new PaintReactor();
    const m = r.motion(5);
    expect(m.punch).toBe(0);
    expect(m.flash).toBe(0);
  });

  it('logo após uma batida: há pulo e brilho', () => {
    const r = new PaintReactor();
    r.update(16, 0.9, true, 0.9, 1.0);
    const m = r.motion(1.05);
    expect(m.punch).toBeGreaterThan(0);
    expect(m.flash).toBeGreaterThan(0);
  });
});
