/**
 * Lumina Lyrics (Fase 8, etapa A): regras puras do aplicativo — qual monitor recebe o telão e quais
 * endereços e chamadas são confiáveis. Sem Electron aqui, para dar para testar.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** O que o app precisa saber de um monitor (subconjunto do Display do Electron). */
export interface DisplayLike {
  id: number;
  bounds: Rect;
  label?: string;
  scaleFactor?: number;
}

export type PickReason = 'salvo' | 'externo' | 'unico';

/**
 * Monitor do telão:
 * 1. o escolhido pelo operador, se estiver conectado;
 * 2. senão, o primeiro monitor que não é o principal (o projetor, na igreja);
 * 3. com um monitor só (em casa): nenhum — o telão abre em janela comum, sem tela cheia,
 *    para não cobrir o painel e o Holyrics.
 */
export function pickProjectionDisplay(
  displays: readonly DisplayLike[],
  primaryId: number,
  savedId: number | null,
): { display: DisplayLike | null; reason: PickReason } {
  const saved = savedId !== null ? displays.find((d) => d.id === savedId) : undefined;
  if (saved) return { display: saved, reason: 'salvo' };
  const external = displays.filter((d) => d.id !== primaryId);
  if (external.length > 0) {
    // Mais de um externo: o maior (projetor costuma ser o de maior área).
    const best = [...external].sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height)[0]!;
    return { display: best, reason: 'externo' };
  }
  return { display: null, reason: 'unico' };
}

/** Monitores para o seletor do painel. */
export interface DisplayChoice {
  id: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
  projection: boolean;
}

export function describeDisplays(displays: readonly DisplayLike[], primaryId: number, projectionId: number | null): DisplayChoice[] {
  return displays.map((d, i) => {
    const scale = d.scaleFactor ?? 1;
    const width = Math.round(d.bounds.width * scale);
    const height = Math.round(d.bounds.height * scale);
    const name = d.label && d.label.trim() ? d.label.trim().slice(0, 60) : `Monitor ${i + 1}`;
    return {
      id: d.id,
      label: `${name} — ${width}×${height}${d.id === primaryId ? ' (principal)' : ''}`,
      width,
      height,
      primary: d.id === primaryId,
      projection: d.id === projectionId,
    };
  });
}

/** O endereço é do próprio motor (mesma origem do servidor local)? */
export function isTrustedUrl(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/** Página do motor: 'painel', 'telao' ou null (qualquer outra coisa). */
export function pageOf(url: string, origin: string): 'painel' | 'telao' | null {
  if (!isTrustedUrl(url, origin)) return null;
  const path = new URL(url).pathname;
  if (path.startsWith('/dashboard')) return 'painel';
  if (path.startsWith('/renderer')) return 'telao';
  return null;
}

/** Id de monitor vindo do painel: número inteiro de um monitor conectado. */
export function validDisplayId(value: unknown, displays: readonly DisplayLike[]): number | null {
  return typeof value === 'number' && Number.isInteger(value) && displays.some((d) => d.id === value) ? value : null;
}

/** Preferências do app guardadas em config/desktop.json. */
export interface DesktopPrefs {
  projectionDisplayId: number | null;
  /** 11.3: abrir com o painel minimizado (o telão abre normalmente no projetor). */
  startMinimized: boolean;
}

export function normalizePrefs(raw: unknown): DesktopPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = r.projectionDisplayId;
  return {
    projectionDisplayId: typeof id === 'number' && Number.isInteger(id) ? id : null,
    startMinimized: r.startMinimized === true,
  };
}
