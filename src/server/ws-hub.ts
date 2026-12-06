/**
 * Canal WebSocket interno (/ws) entre o servidor, a(s) janela(s) de projeção e o painel.
 * Aceita somente conexões da própria origem local (proteção contra páginas de terceiros no navegador).
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, ClientRole, ServerMessage } from '../shared/protocol.ts';

export interface HubClient {
  ws: WebSocket;
  role: ClientRole;
  /** Pré-visualização no painel: recebe comandos, mas não conta como telão nem envia métricas. */
  preview: boolean;
  alive: boolean;
}

export interface HubOptions {
  isAllowedRequest(req: IncomingMessage): boolean;
  onConnect(client: HubClient): void;
  onMessage(client: HubClient, message: ClientMessage): void;
  onDisconnect(client: HubClient): void;
}

const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

export class WsHub {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  readonly clients = new Set<HubClient>();
  private readonly options: HubOptions;
  private readonly pingTimer: ReturnType<typeof setInterval>;

  constructor(options: HubOptions) {
    this.options = options;
    this.pingTimer = setInterval(() => this.checkAlive(), 5000);
    this.pingTimer.unref();
  }

  /** Retorna true se a requisição de upgrade era para /ws (aceita ou recusada). */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = new URL(req.url ?? '/', 'http://local');
    if (url.pathname !== '/ws') return false;
    if (!this.options.isAllowedRequest(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return true;
    }
    const roleParam = url.searchParams.get('role');
    const role: ClientRole = roleParam === 'renderer' ? 'renderer' : 'dashboard';
    const preview = url.searchParams.get('preview') === '1';
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const client: HubClient = { ws, role, preview, alive: true };
      ws.binaryType = 'nodebuffer';
      ws.on('pong', () => {
        client.alive = true;
      });
      ws.on('message', (data, isBinary) => {
        if (isBinary) return;
        let message: ClientMessage;
        try {
          message = JSON.parse(data.toString()) as ClientMessage;
        } catch {
          return;
        }
        if (message && typeof message === 'object' && typeof message.type === 'string') {
          this.options.onMessage(client, message);
        }
      });
      ws.on('close', () => {
        this.clients.delete(client);
        this.options.onDisconnect(client);
      });
      ws.on('error', () => ws.terminate());
      this.clients.add(client);
      this.options.onConnect(client);
    });
    return true;
  }

  send(client: HubClient, message: ServerMessage): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    // Painéis lentos não podem acumular memória: descarta status se o buffer estiver cheio.
    if ((message.type === 'status' || message.type === 'audio-levels') && client.ws.bufferedAmount > MAX_BUFFERED_BYTES) return;
    client.ws.send(JSON.stringify(message));
  }

  broadcast(role: ClientRole, message: ServerMessage): void {
    const payload = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.role !== role || client.ws.readyState !== WebSocket.OPEN) continue;
      if ((message.type === 'status' || message.type === 'audio-levels') && client.ws.bufferedAmount > MAX_BUFFERED_BYTES) continue;
      client.ws.send(payload);
    }
  }

  count(role: ClientRole, includePreview = false): number {
    let n = 0;
    for (const client of this.clients) if (client.role === role && (includePreview || !client.preview)) n++;
    return n;
  }

  private checkAlive(): void {
    for (const client of this.clients) {
      if (!client.alive) {
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      client.ws.ping();
    }
  }

  async close(): Promise<void> {
    clearInterval(this.pingTimer);
    for (const client of this.clients) client.ws.terminate();
    this.clients.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
