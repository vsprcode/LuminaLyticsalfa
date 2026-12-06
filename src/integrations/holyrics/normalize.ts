/**
 * Validação e normalização das respostas da API do Holyrics.
 * Campos e tipos conforme a documentação oficial (README do API-Server):
 *   GetCurrentPresentation → data: null | { id, type, name, slide_number?, total_slides?, slide_type?, slides? }
 *   slides[]: PresentationSlideInfo { number, text, theme_id, slide_description?, preview? }
 *   GetF8 / GetF9 / GetF10 → data: boolean
 * Qualquer desvio vira HolyricsApiError('invalid_shape') — nunca um palpite.
 */
import type { PresentationView } from '../../shared/protocol.ts';
import type { ScreenModifiers } from '../../core/presentation.ts';
import { HolyricsApiError } from './api-client.ts';

export interface SlideInfo {
  number: number;
  text: string;
  slideDescription: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNumber(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new HolyricsApiError('invalid_shape', `Campo ${field} não é número.`);
  }
  return value;
}

function optionalString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new HolyricsApiError('invalid_shape', `Campo ${field} não é texto.`);
  return value;
}

export function parsePresentation(data: unknown): PresentationView | null {
  if (data === null || data === undefined) return null;
  if (!isRecord(data)) throw new HolyricsApiError('invalid_shape', 'GetCurrentPresentation: "data" não é objeto.');
  const id = data.id;
  if (typeof id !== 'string' && typeof id !== 'number') {
    throw new HolyricsApiError('invalid_shape', 'GetCurrentPresentation: campo "id" ausente.');
  }
  if (typeof data.type !== 'string') {
    throw new HolyricsApiError('invalid_shape', 'GetCurrentPresentation: campo "type" ausente.');
  }
  return {
    id: String(id),
    type: data.type,
    name: optionalString(data.name, 'name') ?? '',
    slideNumber: optionalNumber(data.slide_number, 'slide_number'),
    totalSlides: optionalNumber(data.total_slides, 'total_slides'),
    slideType: optionalString(data.slide_type, 'slide_type'),
    slideDescription: null,
  };
}

/** Lista de slides (presente só quando pedida com include_slides=true). null = ausente. */
export function parseSlides(data: unknown): SlideInfo[] | null {
  if (!isRecord(data) || data.slides === undefined || data.slides === null) return null;
  if (!Array.isArray(data.slides)) throw new HolyricsApiError('invalid_shape', 'Campo "slides" não é lista.');
  return data.slides.map((slide, index) => {
    if (!isRecord(slide)) throw new HolyricsApiError('invalid_shape', `Slide ${index} não é objeto.`);
    const number = optionalNumber(slide.number, `slides[${index}].number`);
    const text = optionalString(slide.text, `slides[${index}].text`);
    return {
      number: number ?? index + 1,
      text: text ?? '',
      slideDescription: optionalString(slide.slide_description, `slides[${index}].slide_description`),
    };
  });
}

export function parseBoolean(data: unknown, action: string): boolean {
  if (typeof data !== 'boolean') throw new HolyricsApiError('invalid_shape', `${action}: "data" não é booleano.`);
  return data;
}

/** Assinatura usada para detectar mudança a partir da consulta leve. */
export function lightSignature(view: PresentationView | null, modifiers: ScreenModifiers): string {
  const m = `${modifiers.wallpaper}|${modifiers.blank}|${modifiers.black}`;
  if (!view) return `none|${m}`;
  return [view.id, view.type, view.slideNumber, view.totalSlides, view.slideType, m].join('|');
}

/** Localiza o texto do slide atual pelo número informado pela própria API. */
export function findCurrentSlide(view: PresentationView, slides: SlideInfo[] | null): SlideInfo | null {
  if (!slides || view.slideNumber === null) return null;
  return slides.find((s) => s.number === view.slideNumber) ?? null;
}
