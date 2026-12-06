import { Peer, type DataConnection } from 'peerjs';
import type { ServerMessage } from './protocol.ts';

export const pairingCodePattern = /^[a-f0-9]{32}$/;
export type ProjectionMessage = Extract<ServerMessage, { type: 'hello' | 'display' | 'graphics' | 'operation' | 'reanimate' | 'heartbeat' }>;

export function isProjectionMessage(data: unknown): data is ProjectionMessage {
  if (!data || typeof data !== 'object' || !('type' in data)) return false;
  switch (data.type) {
    case 'hello': return 'bootId' in data && typeof data.bootId === 'string';
    case 'display':
      if (!('command' in data)) return false;
      const command = data.command as Extract<ServerMessage, { type: 'display' }>['command'] | null;
      return Boolean(command?.animation && Number.isSafeInteger(command.seq) &&
        ['text', 'clear', 'black'].includes(command.decision?.mode) &&
        Array.isArray(command.decision.lines) && command.decision.lines.every(line => typeof line === 'string'));
    case 'graphics': return 'graphics' in data && Boolean(data.graphics);
    case 'operation': return 'operation' in data && Boolean(data.operation);
    case 'heartbeat':
    case 'reanimate': return true;
    default: return false;
  }
}

async function peerId(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return 'lumina-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

const options = {
  host: '0.peerjs.com', secure: true, port: 443,
  config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
};

export async function createProjectionHost(code: string) {
  return new Peer(await peerId(code), options);
}

export async function watchProjection(
  code: string,
  receive: (message: ProjectionMessage) => void,
  status: (value: 'connecting' | 'connected' | 'disconnected') => void,
): Promise<() => void> {
  const target = await peerId(code);
  const peer = new Peer(options);
  let connection: DataConnection | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let timeout: ReturnType<typeof setTimeout>;
  let stopped = false;

  function reconnect() {
    if (stopped) return;
    clearTimeout(timeout);
    clearTimeout(retry);
    status('disconnected');
    retry = setTimeout(() => {
      if (peer.destroyed) return;
      if (peer.disconnected) peer.reconnect();
      else if (peer.open) connect();
    }, 2500);
  }

  function connect() {
    clearTimeout(retry);
    clearTimeout(timeout);
    const previous = connection;
    connection = undefined;
    previous?.close();
    status('connecting');
    const next = peer.connect(target, { reliable: true, serialization: 'json' });
    connection = next;
    timeout = setTimeout(reconnect, 12000);
    next.on('open', () => { if (connection === next) void next.send({ code }); });
    next.on('data', data => {
      if (connection !== next || !isProjectionMessage(data)) return;
      clearTimeout(timeout);
      timeout = setTimeout(reconnect, 8000);
      status('connected');
      receive(data);
    });
    next.on('error', () => { if (connection === next) reconnect(); });
    next.on('close', () => { if (connection === next) reconnect(); });
  }

  status('connecting');
  peer.on('open', connect);
  peer.on('disconnected', reconnect);
  peer.on('error', reconnect);
  return () => {
    stopped = true;
    clearTimeout(timeout);
    clearTimeout(retry);
    peer.destroy();
  };
}
