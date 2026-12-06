/**
 * Relógio de alta resolução em milissegundos desde a época Unix.
 * Usa performance.timeOrigin + performance.now(), disponível em Node e no navegador.
 * No mesmo computador, os valores são comparáveis entre processos (erro na ordem de 1 ms).
 * Com a projeção em outro aparelho (celular), os relógios diferem: a projeção corrige os horários
 * com a sincronização de shared/clock-sync.ts antes de enviá-los (ver docs/desempenho.md).
 */
export function nowMs(): number {
  return performance.timeOrigin + performance.now();
}
