import type { DataConnection, Peer } from 'peerjs';
import { createProjectionHost, isProjectionMessage, type ProjectionMessage } from '../shared/projection-link.ts';
import { ReconnectingSocket, socketUrl } from '../shared/ws-client.ts';

const card = document.querySelector<HTMLElement>('#pair-projection')!;
const start = card.querySelector<HTMLButtonElement>('#pair-start')!;
const status = card.querySelector<HTMLElement>('#pair-status')!;
const visibleCode = card.querySelector<HTMLElement>('#pair-code')!;
const link = card.querySelector<HTMLAnchorElement>('#pair-link')!;
const previewOrigin = 'https://luminalyticsalfa-git-e-5471e7-vesperdistudio-gmailcoms-projects.vercel.app';
let closeSession: (() => void) | undefined;
let active = false;
let generation = 0;
card.hidden = false;

function stop() {
  active = false;
  generation++;
  closeSession?.();
  closeSession = undefined;
  visibleCode.textContent = '';
  link.hidden = true;
  start.textContent = 'Gerar código';
  status.textContent = 'Compartilhamento encerrado.';
}

start.onclick = async () => {
  if (active) { stop(); return; }
  active = true;
  const current = ++generation;
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  status.textContent = 'Preparando o pareamento…';
  start.textContent = 'Encerrar pareamento';
  let peer: Peer;
  try { peer = await createProjectionHost(code); }
  catch { if (current !== generation) return; stop(); status.textContent = 'Não foi possível iniciar o pareamento neste navegador.'; return; }
  if (current !== generation) { peer.destroy(); return; }

  const viewers = new Set<DataConnection>();
  const pending = new Map<DataConnection, ReturnType<typeof setTimeout>>();
  const snapshot = new Map<ProjectionMessage['type'], ProjectionMessage>();
  let announced = false;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  function update() {
    status.textContent = !source.connected ? 'Aguardando conexão com o motor local…'
      : viewers.size ? `Telões conectados: ${viewers.size}.`
      : 'Código pronto. Abra o link ou informe o código no painel web.';
  }
  async function send(viewer: DataConnection, message: ProjectionMessage) {
    try { await viewer.send(message); }
    catch { viewer.close(); }
  }
  const source = new ReconnectingSocket(socketUrl('role=renderer&preview=1'), {
    onMessage(message) {
      if (!isProjectionMessage(message)) return;
      if (message.type === 'hello') snapshot.clear();
      if (message.type !== 'heartbeat' && message.type !== 'reanimate') snapshot.set(message.type, message);
      for (const viewer of viewers) send(viewer, message);
    },
    onOpen: update,
    onClose() {
      snapshot.clear();
      for (const viewer of viewers) viewer.close();
      viewers.clear();
      if (active) update();
    },
  });
  closeSession = () => {
    clearTimeout(reconnect);
    for (const timeout of pending.values()) clearTimeout(timeout);
    source.stop();
    peer.destroy();
  };
  peer.on('open', () => {
    if (!announced) { announced = true; source.start(); }
    visibleCode.textContent = code;
    link.href = `${previewOrigin}/renderer/?ponte=1#codigo=${code}`;
    link.hidden = false;
    update();
  });
  peer.on('connection', viewer => {
    if (pending.size + viewers.size >= 8) { viewer.close(); return; }
    pending.set(viewer, setTimeout(() => viewer.close(), 5000));
    viewer.once('data', data => {
      clearTimeout(pending.get(viewer));
      pending.delete(viewer);
      if (!data || typeof data !== 'object' || !('code' in data) || data.code !== code) {
        viewer.close();
        return;
      }
      viewers.add(viewer);
      for (const type of ['hello', 'graphics', 'operation', 'display'] as const) {
        const message = snapshot.get(type);
        if (message) send(viewer, message);
      }
      update();
    });
    viewer.on('close', () => {
      clearTimeout(pending.get(viewer));
      pending.delete(viewer);
      viewers.delete(viewer);
      if (active) update();
    });
    viewer.on('error', () => viewer.close());
  });
  peer.on('disconnected', () => {
    status.textContent = 'Reconectando ao serviço de pareamento…';
    reconnect = setTimeout(() => { if (active && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000);
  });
  peer.on('error', error => {
    if (error.type === 'peer-unavailable' || error.type === 'disconnected') return;
    stop();
    status.textContent = 'Falha no serviço de pareamento. Gere outro código para tentar novamente.';
  });
};
window.addEventListener('pagehide', stop);
document.querySelector('#panel-exit')?.addEventListener('click', stop);
