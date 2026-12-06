import { describe, expect, it } from 'vitest';
import { percentile, RingSamples, summarize } from '../src/shared/stats.ts';
import {
  buildUrl,
  HolyricsApiError,
  parseEnvelope,
  redactUrl,
  validateEndpoint,
} from '../src/integrations/holyrics/api-client.ts';
import { findCurrentSlide, parsePresentation, parseSlides } from '../src/integrations/holyrics/normalize.ts';

describe('estatística', () => {
  it('média, mediana, p95 (nearest-rank) e pior valor', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    const s = summarize(values);
    expect(s.mean).toBe(50.5);
    expect(s.median).toBe(50.5);
    expect(s.p95).toBe(95);
    expect(s.max).toBe(100);
    expect(percentile([5], 95)).toBe(5);
    expect(summarize([]).mean).toBeNull();
  });

  it('janela deslizante não cresce além da capacidade', () => {
    const r = new RingSamples(3);
    [1, 2, 3, 4, 5].forEach((v) => r.push(v));
    expect(r.snapshot()).toEqual([3, 4, 5]);
    r.push(Number.NaN);
    expect(r.snapshot()).toEqual([3, 4, 5]);
  });
});

describe('cliente da API', () => {
  it('monta a URL documentada e mascara o token em logs', () => {
    const url = buildUrl({ host: '192.168.0.10', port: 8091, token: 'abc&def' }, 'GetCurrentPresentation');
    expect(url).toBe('http://192.168.0.10:8091/api/GetCurrentPresentation?token=abc%26def');
    expect(redactUrl(url)).toBe('http://192.168.0.10:8091/api/GetCurrentPresentation?token=***');
  });

  it('valida endereço e porta', () => {
    expect(validateEndpoint('127.0.0.1', 8091)).toBeNull();
    expect(validateEndpoint('pc-som', 80)).toBeNull();
    expect(validateEndpoint('http://127.0.0.1', 8091)).not.toBeNull();
    expect(validateEndpoint('1.2.3.4/x', 8091)).not.toBeNull();
    expect(validateEndpoint('127.0.0.1', 0)).not.toBeNull();
    expect(validateEndpoint('127.0.0.1', 70000)).not.toBeNull();
  });

  it('interpreta o envelope { status, data | error }', () => {
    expect(parseEnvelope('{"status":"ok","data":{"a":1}}')).toEqual({ a: 1 });
    expect(parseEnvelope('{"status":"ok","data":null}')).toBeNull();
    expect(() => parseEnvelope('{"status":"error","error":"invalid token"}')).toThrow(/invalid token/);
    const kinds = ['nada', '[]', '{"x":1}'].map((t) => {
      try {
        parseEnvelope(t);
        return 'ok';
      } catch (e) {
        return (e as HolyricsApiError).kind;
      }
    });
    expect(kinds).toEqual(['invalid_json', 'invalid_shape', 'invalid_shape']);
  });

  it('erro em formato de objeto (documentado para a rota web) também é legível', () => {
    expect(() => parseEnvelope('{"status":"error","error":{"code":9,"key":"device_disconnected","message":"Device disconnected"}}')).toThrow(
      /Device disconnected/,
    );
  });
});

describe('normalização de GetCurrentPresentation', () => {
  const sample = {
    id: 'abc123',
    type: 'song',
    name: 'Nome',
    slide_number: 2,
    total_slides: 3,
    slide_type: 'default',
    slides: [
      { number: 1, text: 'Um', theme_id: 't', slide_description: 'Verso' },
      { number: 2, text: 'Dois', theme_id: 't', slide_description: 'Refrão' },
      { number: 3, text: 'Três', theme_id: 't' },
    ],
  };

  it('lê os campos documentados', () => {
    expect(parsePresentation(sample)).toMatchObject({ id: 'abc123', type: 'song', slideNumber: 2, totalSlides: 3, slideType: 'default' });
    expect(parsePresentation(null)).toBeNull();
  });

  it('localiza o slide atual pelo número informado pela API', () => {
    const v = parsePresentation(sample)!;
    expect(findCurrentSlide(v, parseSlides(sample))).toMatchObject({ text: 'Dois', slideDescription: 'Refrão' });
  });

  it('aceita versões antigas sem slide_number (campos v2.20+ opcionais)', () => {
    const v = parsePresentation({ id: 'x', type: 'song', name: '' })!;
    expect(v.slideNumber).toBeNull();
    expect(findCurrentSlide(v, parseSlides(sample))).toBeNull();
  });

  it('rejeita formatos inesperados em vez de adivinhar', () => {
    expect(() => parsePresentation({ unexpected: true })).toThrow(HolyricsApiError);
    expect(() => parsePresentation({ id: 'x', type: 'song', slide_number: '2' })).toThrow(/slide_number/);
    expect(() => parseSlides({ slides: 'não é lista' })).toThrow(/slides/);
  });
});
