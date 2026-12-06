/**
 * Simulador do Holyrics para desenvolvimento e testes sem o programa real.
 *
 * Implementa APENAS o subconjunto documentado da API Server usado pelo adaptador
 * (POST /api/{action}?token=..., envelope { status, data }), com os formatos do README oficial.
 * Não reproduz comportamentos não documentados — por isso testes contra o simulador
 * NÃO substituem a validação com o Holyrics real.
 *
 * Também injeta falhas: latência, queda (offline), JSON inválido, formato inválido e travamento.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { nowMs } from '../../shared/clock.ts';
import type { SimulatorFaults } from '../../shared/protocol.ts';
import { SAMPLE_SONGS, type MockSong } from './sample-songs.ts';

export const MOCK_TOKEN = 'simulador';

export interface MockPosition {
  songIndex: number;
  slideIndex: number;
}

export const NO_FAULTS: SimulatorFaults = { latencyMs: 0, offline: false, invalidJson: false, invalidShape: false, hang: false };

export class MockHolyrics {
  readonly token: string;
  songs: MockSong[];
  position: MockPosition | null = null;
  slideTypeOverride: string | null = null;
  modifiers = { f8: false, f9: false, f10: false };
  /** "Ocultar tela" da tela Público (ponte do telão). */
  publicHidden = false;
  /** Quantas vezes SetDisplaySettings foi chamado (para testes da ponte). */
  displayWrites = 0;
  faults: SimulatorFaults = { ...NO_FAULTS };
  requestCount = 0;
  /** Momento da última mudança para cada slideKey ("id#número"), para medir a latência simulada ponta a ponta. */
  readonly changeTimes = new Map<string, number>();
  /** Instante da última mudança de qualquer tipo. */
  lastChangeAt = 0;

  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  private readonly hanging = new Set<ServerResponse>();

  constructor(token = MOCK_TOKEN, songs: MockSong[] = SAMPLE_SONGS) {
    this.token = token;
    this.songs = songs;
  }

  get port(): number | null {
    const address = this.server?.address();
    return address && typeof address === 'object' ? address.port : null;
  }

  async start(port: number, host = '127.0.0.1'): Promise<number> {
    if (this.server) return this.port ?? port;
    const server = createServer((req, res) => this.handle(req, res));
    server.keepAliveTimeout = 5000;
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.server = server;
    return this.port ?? port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    for (const res of this.hanging) res.destroy();
    this.hanging.clear();
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // ---------- controle da "apresentação" ----------

  private markChange(): void {
    const at = nowMs();
    this.lastChangeAt = at;
    const key = this.currentSlideKey();
    if (key) this.changeTimes.set(key, at);
    if (this.changeTimes.size > 500) {
      const first = this.changeTimes.keys().next().value;
      if (first !== undefined) this.changeTimes.delete(first);
    }
  }

  currentSlideKey(): string | null {
    if (!this.position) return null;
    const song = this.songs[this.position.songIndex];
    return song ? `${song.id}#${this.position.slideIndex + 1}` : null;
  }

  present(songIndex: number, slideIndex = 0): void {
    const song = this.songs[songIndex];
    if (!song) throw new Error(`Música ${songIndex} inexistente no simulador.`);
    this.position = { songIndex, slideIndex: Math.min(Math.max(0, slideIndex), song.slides.length - 1) };
    this.slideTypeOverride = null;
    this.markChange();
  }

  next(): void {
    if (!this.position) return this.present(0, 0);
    const song = this.songs[this.position.songIndex];
    if (!song) return;
    if (this.position.slideIndex < song.slides.length - 1) {
      this.position = { ...this.position, slideIndex: this.position.slideIndex + 1 };
      this.slideTypeOverride = null;
      this.markChange();
    }
  }

  previous(): void {
    if (!this.position || this.position.slideIndex === 0) return;
    this.position = { ...this.position, slideIndex: this.position.slideIndex - 1 };
    this.slideTypeOverride = null;
    this.markChange();
  }

  nextSong(): void {
    const index = this.position ? (this.position.songIndex + 1) % this.songs.length : 0;
    this.present(index, 0);
  }

  close(): void {
    this.position = null;
    this.slideTypeOverride = null;
    this.markChange();
  }

  setModifier(key: 'f8' | 'f9' | 'f10', value: boolean): void {
    this.modifiers = { ...this.modifiers, [key]: value };
    this.markChange();
  }

  setSlideType(slideType: string | null): void {
    this.slideTypeOverride = slideType;
    this.markChange();
  }

  setFaults(faults: Partial<SimulatorFaults>): void {
    this.faults = { ...this.faults, ...faults };
    if (!this.faults.hang) {
      for (const res of this.hanging) res.destroy();
      this.hanging.clear();
    }
  }

  // ---------- respostas no formato documentado ----------

  currentPresentation(includeSlides: boolean): Record<string, unknown> | null {
    if (!this.position) return null;
    const song = this.songs[this.position.songIndex];
    if (!song) return null;
    const data: Record<string, unknown> = {
      id: song.id,
      type: song.type ?? 'song',
      name: song.name,
      slide_number: this.position.slideIndex + 1,
      total_slides: song.slides.length,
      slide_type: this.slideTypeOverride ?? 'default',
    };
    if (includeSlides && song.type !== 'verse') {
      data.slides = song.slides.map((slide, i) => ({
        number: i + 1,
        text: slide.text,
        theme_id: 'sim-theme',
        ...((song.type ?? 'song') === 'song' ? { slide_description: slide.description ?? '' } : {}),
      }));
    }
    return data;
  }

  private respond(action: string, body: Record<string, unknown>): unknown {
    switch (action) {
      case 'GetCurrentPresentation':
        if (this.faults.invalidShape) return { status: 'ok', data: { unexpected: true } };
        return { status: 'ok', data: this.currentPresentation(body.include_slides === true) };
      case 'GetF8':
        return { status: 'ok', data: this.modifiers.f8 };
      case 'GetF9':
        return { status: 'ok', data: this.modifiers.f9 };
      case 'GetF10':
        return { status: 'ok', data: this.modifiers.f10 };
      case 'GetTokenInfo':
        return {
          status: 'ok',
          data: {
            version: '0.0.0-simulador',
            permissions: 'GetCurrentPresentation,GetF8,GetF9,GetF10,GetTokenInfo,GetDisplaySettings,SetDisplaySettings',
          },
        };
      case 'GetDisplaySettings':
        return {
          status: 'ok',
          data: [
            { id: 'public', name: 'Público', hide: this.publicHidden },
            { id: 'return', name: 'Retorno', hide: false },
          ],
        };
      case 'SetDisplaySettings': {
        if (body.id !== 'public' || typeof body.hide !== 'boolean') return { status: 'error', error: 'parâmetros inválidos' };
        this.displayWrites++;
        this.publicHidden = body.hide;
        return { status: 'ok' };
      }
      default:
        return { status: 'error', error: `ação não suportada pelo simulador: ${action}` };
    }
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    this.requestCount++;
    if (this.faults.offline) {
      req.socket.destroy();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://simulador');
    const match = /^\/api\/([A-Za-z0-9_]+)$/.exec(url.pathname);
    if (req.method !== 'POST' || !match) {
      res.writeHead(404).end();
      return;
    }
    const action = match[1] ?? '';
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      raw += chunk;
      if (raw.length > 65536) req.destroy();
    });
    req.on('end', () => {
      if (this.faults.hang) {
        this.hanging.add(res);
        res.on('close', () => this.hanging.delete(res));
        return;
      }
      const send = () => {
        if (res.destroyed) return;
        if (url.searchParams.get('token') !== this.token) {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 'error', error: 'invalid token' }));
          return;
        }
        if (this.faults.invalidJson) {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok","data":');
          return;
        }
        let body: Record<string, unknown> = {};
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : {};
          if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
        } catch {
          body = {};
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(this.respond(action, body)));
      };
      if (this.faults.latencyMs > 0) setTimeout(send, this.faults.latencyMs);
      else send();
    });
  }
}
