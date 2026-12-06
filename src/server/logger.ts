/**
 * Registro de eventos: memória (histórico para o painel) + console + destinos extras (arquivo, Fase 7).
 * Toda mensagem passa por redact() para nunca expor tokens.
 */
import type { LogEntry, LogLevel } from '../shared/protocol.ts';
import { redactUrl } from '../integrations/holyrics/api-client.ts';

export class Logger {
  private readonly entries: LogEntry[] = [];
  private nextId = 1;
  private readonly capacity: number;
  private readonly secrets = new Set<string>();
  private listener: ((entry: LogEntry) => void) | null = null;
  private readonly sinks: ((entry: LogEntry) => void)[] = [];
  consoleLevel: LogLevel | 'silent';

  constructor(capacity = 500, consoleLevel: LogLevel | 'silent' = 'info') {
    this.capacity = capacity;
    this.consoleLevel = consoleLevel;
  }

  /** Registra um valor secreto para ser mascarado em qualquer mensagem. */
  addSecret(value: string): void {
    if (value && value.length >= 3) this.secrets.add(value);
  }

  onEntry(listener: (entry: LogEntry) => void): void {
    this.listener = listener;
  }

  /** Destino extra (ex.: arquivo). Recebe as entradas já mascaradas. */
  addSink(sink: (entry: LogEntry) => void): void {
    this.sinks.push(sink);
  }

  redact(message: string): string {
    let out = redactUrl(message);
    for (const secret of this.secrets) out = out.split(secret).join('***');
    return out;
  }

  log(level: LogLevel, source: string, message: string): LogEntry {
    const entry: LogEntry = { id: this.nextId++, at: Date.now(), level, source, message: this.redact(message) };
    this.entries.push(entry);
    if (this.entries.length > this.capacity) this.entries.shift();
    this.toConsole(entry);
    this.listener?.(entry);
    for (const sink of this.sinks) sink(entry);
    return entry;
  }

  recent(limit = 200): LogEntry[] {
    return this.entries.slice(-limit);
  }

  private toConsole(entry: LogEntry): void {
    const order: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
    if (this.consoleLevel === 'silent' || order[entry.level] < order[this.consoleLevel]) return;
    const time = new Date(entry.at).toISOString().slice(11, 23);
    const line = `${time} [${entry.level}] ${entry.source}: ${entry.message}`;
    if (entry.level === 'error') console.error(line);
    else if (entry.level === 'warn') console.warn(line);
    else console.log(line);
  }
}
