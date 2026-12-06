/**
 * Histórico em arquivo (Fase 7, etapa B — aprovado pelo operador em 01/12): um arquivo por dia em
 * logs/AAAA-MM-DD.log, guardando os últimos 14 dias, para investigar problemas depois do culto.
 *
 * - Recebe as entradas já mascaradas pelo Logger (o token nunca chega aqui).
 * - Só grava info, aviso e erro (os detalhes de cada comando, nível debug, ficam só na memória).
 * - Falha ao gravar nunca derruba o motor: o histórico em arquivo é um extra.
 */
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { LogEntry } from '../shared/protocol.ts';

export const LOG_KEEP_DAYS = 14;
const FILE_RE = /^(\d{4})-(\d{2})-(\d{2})\.log$/;

/** Data local no formato AAAA-MM-DD (o dia do culto, não o dia em UTC). */
export function localDay(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Linha do arquivo: hora local, nível, origem e mensagem (quebras de linha viram espaço). */
export function formatLine(entry: LogEntry): string {
  const d = new Date(entry.at);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
  const level = { debug: 'DEBUG', info: 'INFO ', warn: 'AVISO', error: 'ERRO ' }[entry.level];
  return `${time} ${level} ${entry.source}: ${entry.message.replace(/\r?\n/g, ' ')}\n`;
}

/** Arquivos a apagar: os com data anterior aos últimos `keepDays` dias (só os do próprio motor). */
export function filesToPrune(names: string[], today: string, keepDays = LOG_KEEP_DAYS): string[] {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const limit = localDay(new Date(y, m - 1, d - (keepDays - 1)).getTime());
  return names.filter((n) => FILE_RE.test(n) && n.slice(0, 10) < limit);
}

export class LogFile {
  private readonly dir: string;
  private readonly keepDays: number;
  private day = '';
  private failed = false;

  constructor(dir: string, keepDays = LOG_KEEP_DAYS) {
    this.dir = dir;
    this.keepDays = keepDays;
  }

  write(entry: LogEntry): void {
    if (entry.level === 'debug' || this.failed) return;
    try {
      const day = localDay(entry.at);
      if (day !== this.day) {
        mkdirSync(this.dir, { recursive: true });
        this.day = day;
        this.prune(day);
      }
      appendFileSync(join(this.dir, `${day}.log`), formatLine(entry), 'utf8');
    } catch (error) {
      // Disco cheio, pasta sem permissão...: avisa uma vez no terminal e segue sem arquivo.
      this.failed = true;
      console.warn(`  Aviso: não foi possível gravar o histórico em ${this.dir} (${(error as Error).message}). Seguindo sem arquivo.`);
    }
  }

  private prune(today: string): void {
    try {
      for (const name of filesToPrune(readdirSync(this.dir), today, this.keepDays)) unlinkSync(join(this.dir, name));
    } catch {
      // Limpeza é opcional.
    }
  }
}
