import { join, resolve } from 'node:path';
import WebSocket from 'ws';
import { nowMs } from '../src/shared/clock.ts';
import type { DisplayCommand, ServerMessage } from '../src/shared/protocol.ts';
import { App } from '../src/server/app.ts';
import { normalizeConfig } from '../src/server/config.ts';
import { Logger } from '../src/server/logger.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(predicate: () => boolean, timeoutMs = 3000, label = 'condição'): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`waitFor(${label}): tempo esgotado`);
    await sleep(5);
  }
}

export const ROOT = resolve(import.meta.dirname, '..');

export async function createTestApp(
  overrides: Record<string, unknown> = {},
  appOptions: { lanAddresses?: () => string[]; persist?: () => void; themes?: import('../src/server/themes.ts').ThemeLibrary; themeStore?: import('../src/server/theme-store.ts').ThemeStore } = {},
) {
  const config = normalizeConfig({
    server: { host: '127.0.0.1', port: 0 },
    holyrics: {
      host: '127.0.0.1',
      port: 8091,
      token: '',
      pollIntervalMs: 20,
      requestTimeoutMs: 150,
      maxBackoffMs: 200,
      failureThreshold: 3,
      pollModifiers: true,
      fullRefreshMs: 5000,
    },
    display: { staleClearMs: 600, heartbeatMs: 200, reanimateIdenticalText: false, animation: { durationMs: 450, staggerMs: 60, exitMs: 160, preset: 'slide-up', granularity: 'line', wordStaggerMs: 35, charStaggerMs: 18, maxSpreadMs: 900, exitPreset: 'match', transition: 'overlap', overlap: 1, intensity: 1, varyByLength: true } },
    simulator: { port: 0 },
    hook: { key: 'chave-de-teste-1234' },
    ...overrides,
  });
  const logger = new Logger(500, 'silent');
  const app = new App({ config, logger, distDir: join(ROOT, 'dist'), ...appOptions });
  const { url, port } = await app.listen();
  return { app, url, port, logger, config };
}

/** Projeção falsa: conecta como a janela real, guarda os comandos e confirma cada um (como o navegador faria). */
export class FakeRenderer {
  readonly commands: DisplayCommand[] = [];
  readonly replays: DisplayCommand[] = [];
  readonly messages: ServerMessage[] = [];
  readonly ws: WebSocket;
  readonly opened: Promise<void>;

  constructor(url: string, options: { ack?: boolean; origin?: string; clockSynced?: boolean } = {}) {
    const wsUrl = `${url.replace('http', 'ws')}/ws?role=renderer`;
    this.ws = new WebSocket(wsUrl, { origin: options.origin ?? url });
    this.opened = new Promise((resolvePromise, reject) => {
      this.ws.once('open', () => resolvePromise());
      this.ws.once('error', reject);
      this.ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    });
    this.ws.on('message', (data) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      this.messages.push(message);
      if (message.type !== 'display') return;
      if (message.replay) {
        this.replays.push(message.command);
        return;
      }
      this.commands.push(message.command);
      if (options.ack !== false) {
        const receivedAt = nowMs();
        this.ws.send(
          JSON.stringify({
            type: 'ack',
            ack: {
              seq: message.command.seq,
              receivedAt,
              renderStartAt: receivedAt + 1,
              firstFrameAt: receivedAt + 2,
              layoutMs: 1,
              fontSizePx: 64,
              wrapped: false,
              layersInDom: 1,
              ...(options.clockSynced === undefined ? {} : { clockSynced: options.clockSynced }),
            },
          }),
        );
      }
    });
  }

  get last(): DisplayCommand | undefined {
    return this.commands.at(-1);
  }

  lastText(): string | null {
    const last = this.last;
    return last && last.decision.mode === 'text' ? last.decision.lines.join('\n') : null;
  }

  close(): void {
    this.ws.close();
  }
}

export async function control(url: string, action: string, body: Record<string, unknown> = {}, origin = url) {
  const res = await fetch(`${url}/control/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
