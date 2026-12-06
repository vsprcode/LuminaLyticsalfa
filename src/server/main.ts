/**
 * Ponto de entrada do servidor local.
 *   npm start     → serve o front-end compilado (dist/)
 *   npm run dev   → serve o front-end pelo Vite (recarga automática)
 * Opções: --dev, --sim (inicia já no modo simulação), --port=N
 */
import { resolve } from 'node:path';
import { startServer } from './bootstrap.ts';

const root = resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2);
const dev = args.includes('--dev');
const startSim = args.includes('--sim');
const portArg = args.find((a) => a.startsWith('--port='));

const overrides: Record<string, unknown> = {};
if (portArg) overrides.server = { port: Number(portArg.split('=')[1]) };

// No terminal, programa e dados ficam na mesma pasta (a do projeto).
const { app, url } = await startServer({ paths: { appDir: root, dataDir: root }, dev, overrides, autoConnect: !startSim });
console.log('');
console.log(`  Painel do operador:     ${url}/dashboard/`);
console.log(`  Janela de projeção:     ${url}/renderer/`);
console.log(`  Modo:                   ${dev ? 'desenvolvimento (Vite)' : 'produção (dist/)'}`);
console.log(`  Histórico em arquivo:   logs/ (últimos 14 dias)`);
console.log('');

if (startSim) await app.startSimulation();

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.log(`\nEncerrando (${signal})...`);
  await app.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// Windows: fechar a janela do terminal no X gera SIGHUP (o sistema encerra o Node ~10 s depois).
// Assim o motor ainda devolve o telão ao Holyrics.
process.on('SIGHUP', () => void shutdown('SIGHUP'));
