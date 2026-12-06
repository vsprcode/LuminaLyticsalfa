/**
 * Cliente HTTP da API Server oficial do Holyrics (rede local).
 *
 * Contrato usado — conforme https://github.com/holyrics/API-Server (README):
 *   POST http://[IP]:[PORT]/api/{action}?token=...
 *   Content-Type: application/json, corpo JSON
 *   Resposta: { "status": "ok", "data": ... }  ou  { "status": "error", "error": ... }
 *
 * O adaptador de slides usa só ações de LEITURA (READ_ONLY_ACTIONS). A única escrita
 * permitida é a da ponte do telão (DISPLAY_ACTIONS), num cliente separado
 * (createDisplayCaller) que só aceita o campo `hide` da tela Público.
 * O token nunca é registrado em log: use redactUrl() para qualquer URL exibida.
 */
import { Agent, request } from 'node:http';
import { nowMs } from '../../shared/clock.ts';

export interface HolyricsEndpoint {
  host: string;
  port: number;
  token: string;
}

/** Ações documentadas e somente-leitura que este software pode chamar. */
export const READ_ONLY_ACTIONS = [
  'GetCurrentPresentation',
  'GetF8',
  'GetF9',
  'GetF10',
  'GetTokenInfo',
  'GetVersion',
  'GetAPIServerInfo',
] as const;
export type ReadOnlyAction = (typeof READ_ONLY_ACTIONS)[number];

/** Permissão obrigatória para a Fase 1. */
export const REQUIRED_PERMISSIONS: readonly ReadOnlyAction[] = ['GetCurrentPresentation'];
/** Opcionais: sem elas o software segue e detecta tela preta/vazia só pelo slide_type. */
export const OPTIONAL_PERMISSIONS: readonly ReadOnlyAction[] = ['GetF8', 'GetF9', 'GetF10'];

export type HolyricsErrorKind = 'timeout' | 'network' | 'http' | 'invalid_json' | 'invalid_shape' | 'api_error' | 'aborted';

export class HolyricsApiError extends Error {
  readonly kind: HolyricsErrorKind;
  readonly httpStatus: number | null;
  readonly apiError: unknown;

  constructor(kind: HolyricsErrorKind, message: string, httpStatus: number | null = null, apiError: unknown = null) {
    super(message);
    this.name = 'HolyricsApiError';
    this.kind = kind;
    this.httpStatus = httpStatus;
    this.apiError = apiError;
  }
}

export interface CallResult {
  data: unknown;
  rttMs: number;
  sentAt: number;
  receivedAt: number;
}

export type ApiCaller = (action: ReadOnlyAction, body: Record<string, unknown>, timeoutMs: number) => Promise<CallResult>;

/**
 * Ações da ponte do telão (aprovada em 01/12/2026). `SetDisplaySettings` é a única escrita do
 * motor no Holyrics, e só é enviada por setPublicScreenHidden() com {"id":"public","hide":...}.
 */
export const DISPLAY_ACTIONS = ['GetDisplaySettings', 'SetDisplaySettings'] as const;
export type DisplayAction = (typeof DISPLAY_ACTIONS)[number];
export type DisplayCaller = (action: DisplayAction, body: Record<string, unknown>, timeoutMs: number) => Promise<CallResult>;

const HOST_PATTERN = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const IPV6_PATTERN = /^\[?[0-9a-fA-F:.]+\]?$/;

/** Valida host (nome ou IP, sem esquema, porta ou caminho) e porta. */
export function validateEndpoint(host: string, port: number): string | null {
  if (typeof host !== 'string' || host.length === 0 || host.length > 253) return 'Endereço vazio ou longo demais.';
  if (!HOST_PATTERN.test(host) && !IPV6_PATTERN.test(host)) {
    return 'Endereço inválido: informe só o IP ou nome do computador (sem http://, porta ou caminho).';
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'Porta inválida (1–65535).';
  return null;
}

export function buildUrl(endpoint: HolyricsEndpoint, action: string): string {
  const host = endpoint.host.includes(':') && !endpoint.host.startsWith('[') ? `[${endpoint.host}]` : endpoint.host;
  return `http://${host}:${endpoint.port}/api/${encodeURIComponent(action)}?token=${encodeURIComponent(endpoint.token)}`;
}

export function redactUrl(url: string): string {
  return url.replace(/([?&](?:token|dtoken)=)[^&]*/gi, '$1***');
}

function describeApiError(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>;
    if (typeof e.message === 'string') return e.message;
    if (typeof e.key === 'string') return e.key;
    try {
      return JSON.stringify(error).slice(0, 200);
    } catch {
      return 'erro desconhecido';
    }
  }
  return 'erro desconhecido';
}

/** Interpreta o envelope { status, data | error } da API. Exportado para testes. */
export function parseEnvelope(text: string): unknown {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HolyricsApiError('invalid_json', 'Resposta do Holyrics não é JSON válido.');
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new HolyricsApiError('invalid_shape', 'Resposta do Holyrics fora do formato esperado (objeto).');
  }
  const env = json as Record<string, unknown>;
  if (env.status === 'ok') return env.data ?? null;
  if (env.status === 'error') {
    throw new HolyricsApiError('api_error', `Holyrics recusou: ${describeApiError(env.error)}`, null, env.error);
  }
  throw new HolyricsApiError('invalid_shape', 'Resposta do Holyrics sem campo "status" reconhecido.');
}

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/**
 * POST com node:http e conexões persistentes (keep-alive).
 * Medido nesta máquina (docs/desempenho.md): mediana 0,5 ms contra 3,3 ms do fetch nativo (undici),
 * com P95 de 0,7 ms contra 12 ms — relevante para a meta de 100 ms.
 */
function postJson(
  agent: Agent,
  url: string,
  payload: string,
  timeoutMs: number,
  action: string,
): Promise<{ status: number; text: string }> {
  return new Promise((resolvePromise, reject) => {
    const signal = AbortSignal.timeout(timeoutMs);
    const req = request(
      url,
      {
        method: 'POST',
        agent,
        signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new HolyricsApiError('invalid_shape', `Resposta grande demais em ${action}.`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', (error) => req.destroy(error));
      },
    );
    req.on('error', (error: Error & { code?: string }) => {
      if (error instanceof HolyricsApiError) return reject(error);
      if (signal.aborted) return reject(new HolyricsApiError('timeout', `Tempo esgotado (${timeoutMs} ms) em ${action}.`));
      reject(new HolyricsApiError('network', `Falha de rede em ${action}${error.code ? ` (${error.code})` : ''}.`));
    });
    req.end(payload);
  });
}

export function createApiCaller(getEndpoint: () => HolyricsEndpoint): ApiCaller {
  return createCaller<ReadOnlyAction>(getEndpoint, READ_ONLY_ACTIONS);
}

/** Cliente separado para a ponte do telão: só aceita DISPLAY_ACTIONS. */
export function createDisplayCaller(getEndpoint: () => HolyricsEndpoint): DisplayCaller {
  return createCaller<DisplayAction>(getEndpoint, DISPLAY_ACTIONS);
}

/** Lê o estado "Ocultar tela" da tela Público. null = resposta sem a tela Público. */
export async function getPublicScreenHidden(caller: DisplayCaller, timeoutMs: number): Promise<boolean | null> {
  const { data } = await caller('GetDisplaySettings', {}, timeoutMs);
  if (!Array.isArray(data)) return null;
  const pub = data.find((d) => d && typeof d === 'object' && (d as Record<string, unknown>).id === 'public') as
    | Record<string, unknown>
    | undefined;
  return pub && typeof pub.hide === 'boolean' ? pub.hide : null;
}

/** Marca/desmarca "Ocultar tela" na tela Público — e nada mais (teste de 01/12: só `hide` muda). */
export async function setPublicScreenHidden(caller: DisplayCaller, hide: boolean, timeoutMs: number): Promise<void> {
  await caller('SetDisplaySettings', { id: 'public', hide: hide === true }, timeoutMs);
}

function createCaller<A extends string>(getEndpoint: () => HolyricsEndpoint, allowed: readonly A[]) {
  const agent = new Agent({ keepAlive: true, keepAliveMsecs: 1000, maxSockets: 8, maxFreeSockets: 8 });
  return async (action: A, body: Record<string, unknown>, timeoutMs: number): Promise<CallResult> => {
    if (!allowed.includes(action)) throw new HolyricsApiError('api_error', `Ação não permitida: ${String(action)}.`);
    const endpoint = getEndpoint();
    const url = buildUrl(endpoint, action);
    const sentAt = nowMs();
    const response = await postJson(agent, url, JSON.stringify(body), timeoutMs, action);
    const text = response.text;
    const receivedAt = nowMs();

    if (response.status < 200 || response.status >= 300) {
      // A API pode devolver o envelope de erro também com status HTTP de erro (ex.: 401 em CheckPermissions).
      try {
        parseEnvelope(text);
      } catch (error) {
        if (error instanceof HolyricsApiError && error.kind === 'api_error') {
          throw new HolyricsApiError('api_error', error.message, response.status, error.apiError);
        }
      }
      throw new HolyricsApiError('http', `HTTP ${response.status} em ${action}.`, response.status);
    }

    const data = parseEnvelope(text);
    return { data, rttMs: receivedAt - sentAt, sentAt, receivedAt };
  };
}
