/**
 * Teste de execução prolongada (SIMULADO).
 *   node tools/soak.ts --minutes=10
 * Sobe o servidor + simulador + uma projeção falsa via WebSocket, troca slides continuamente,
 * injeta quedas periódicas do "Holyrics" e mede memória, erros e consistência final.
 * Resultado salvo em docs/validation/soak-<data>.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';
import { nowMs } from '../src/shared/clock.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { normalizeLyricText } from '../src/core/lyrics-text.ts';
import { App } from '../src/server/app.ts';
import { normalizeConfig } from '../src/server/config.ts';
import { Logger } from '../src/server/logger.ts';

const root = resolve(import.meta.dirname, '..');
const minutes = Number(process.argv.find((a) => a.startsWith('--minutes='))?.split('=')[1] ?? 5);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const config = normalizeConfig({
  server: { host: '127.0.0.1', port: 0 },
  holyrics: { pollIntervalMs: 50, requestTimeoutMs: 800, maxBackoffMs: 3000, failureThreshold: 3, pollModifiers: true, modifiersEveryNTicks: 2 },
  display: { staleClearMs: 6000, heartbeatMs: 1000 },
  simulator: { port: 0 },
  hook: { key: 'soak' },
});
const logger = new Logger(2000, 'warn');
const app = new App({ config, logger });
const { url } = await app.listen();

let lastSeq = 0;
let outOfOrder = 0;
let commands = 0;
let lastLines: string[] = [];
const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?role=renderer`, { origin: url });
ws.on('message', (data) => {
  const msg = JSON.parse(data.toString()) as ServerMessage;
  if (msg.type !== 'display' || msg.replay) return;
  if (msg.command.seq <= lastSeq) outOfOrder++;
  lastSeq = msg.command.seq;
  commands++;
  lastLines = msg.command.decision.lines;
  const t = nowMs();
  ws.send(
    JSON.stringify({
      type: 'ack',
      ack: { seq: msg.command.seq, receivedAt: t, renderStartAt: t, firstFrameAt: t, layoutMs: 0, fontSizePx: 0, wrapped: false, layersInDom: 1 },
    }),
  );
});
await new Promise((r) => ws.once('open', r));
await app.startSimulation();
app.sim.run({ action: 'autoplay', intervalMs: 250 });

const memory: { atSec: number; heapMB: number; rssMB: number }[] = [];
const started = Date.now();
const endAt = started + minutes * 60_000;
let outages = 0;
let nextOutage = started + 30_000;
console.log(`Soak de ${minutes} min iniciado em ${url}`);

while (Date.now() < endAt) {
  await sleep(1000);
  const now = Date.now();
  if (now >= nextOutage) {
    outages++;
    app.sim.mock.setFaults({ offline: true });
    await sleep(2000);
    app.sim.mock.setFaults({ offline: false });
    nextOutage = now + 30_000;
  }
  if ((now - started) % 10_000 < 1000) {
    const m = process.memoryUsage();
    memory.push({ atSec: Math.round((now - started) / 1000), heapMB: +(m.heapUsed / 1e6).toFixed(1), rssMB: +(m.rss / 1e6).toFixed(1) });
  }
}

app.sim.run({ action: 'autoplay', intervalMs: 0 });
await sleep(1500);
const pos = app.sim.mock.position;
const expected = pos ? normalizeLyricText(app.sim.mock.songs[pos.songIndex]?.slides[pos.slideIndex]?.text).lines : [];
const finalConsistent =
  app.controller.machine.display.mode !== 'text' ? true : JSON.stringify(lastLines) === JSON.stringify(expected);
const errors = logger.recent(2000).filter((e) => e.level === 'error' && !e.message.includes('Estado:'));
const summary = {
  kind: 'SIMULADO',
  minutes,
  commands,
  outOfOrder,
  outages,
  finalState: app.controller.machine.state,
  finalConsistent,
  unexpectedErrors: errors.length,
  heapFirstMB: memory[0]?.heapMB ?? null,
  heapLastMB: memory.at(-1)?.heapMB ?? null,
  heapMaxMB: Math.max(...memory.map((m) => m.heapMB)),
  requests: app.status().requests,
  metrics: app.metrics.summaries().filter((m) => m.count > 0),
  memory,
};
mkdirSync(join(root, 'docs', 'validation'), { recursive: true });
const file = join(root, 'docs', 'validation', `soak-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, memory: undefined, metrics: undefined }, null, 2));
console.log(`Salvo em ${file}`);
ws.close();
await app.close();
process.exit(outOfOrder === 0 && finalConsistent ? 0 : 1);
