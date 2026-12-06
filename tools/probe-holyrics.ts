/**
 * Sonda de validação com o HOLYRICS REAL — somente leitura.
 *
 *   node tools/probe-holyrics.ts --host=127.0.0.1 --port=8091 --token=SEU_TOKEN
 *   node tools/probe-holyrics.ts --watch            (registra cada mudança enquanto você opera o Holyrics)
 *   node tools/probe-holyrics.ts --bench [--pid=N]  (mede RTT e, com --pid, a CPU do Holyrics por intervalo)
 *
 * Sem --token, usa HOLYRICS_TOKEN ou config/local.json. O token nunca é impresso.
 * Usa apenas ações de leitura documentadas (READ_ONLY_ACTIONS). Não altera nada no Holyrics.
 * Respostas cruas são salvas em docs/validation/raw/ (ignorado pelo git).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { summarize } from '../src/shared/stats.ts';
import { createApiCaller, HolyricsApiError, type ReadOnlyAction } from '../src/integrations/holyrics/api-client.ts';
import { findCurrentSlide, lightSignature, parsePresentation, parseSlides } from '../src/integrations/holyrics/normalize.ts';

const root = resolve(import.meta.dirname, '..');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const flag = (name: string) => process.argv.includes(`--${name}`);

let local: { holyrics?: { host?: string; port?: number; token?: string } } = {};
const localPath = join(root, 'config', 'local.json');
if (existsSync(localPath)) local = JSON.parse(readFileSync(localPath, 'utf8')) as typeof local;

const host = arg('host') ?? local.holyrics?.host ?? '127.0.0.1';
const port = Number(arg('port') ?? local.holyrics?.port ?? 8091);
const token = arg('token') ?? process.env.HOLYRICS_TOKEN ?? local.holyrics?.token ?? '';
const timeoutMs = Number(arg('timeout') ?? 1500);
const call = createApiCaller(() => ({ host, port, token }));

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const rawDir = join(root, 'docs', 'validation', 'raw');
mkdirSync(rawDir, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shape(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1), `…${value.length} itens`] : [];
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, depth > 3 ? typeof v : shape(v, depth + 1)]));
  }
  return value === null ? 'null' : typeof value;
}

async function tryCall(action: ReadOnlyAction, body: Record<string, unknown> = {}) {
  try {
    const r = await call(action, body, timeoutMs);
    writeFileSync(join(rawDir, `${stamp}-${action}${body.include_slides ? '-slides' : ''}.json`), JSON.stringify(r.data, null, 2));
    console.log(`✔ ${action}${body.include_slides ? ' (include_slides)' : ''}  ${r.rttMs.toFixed(1)} ms`);
    console.log('  estrutura:', JSON.stringify(shape(r.data)));
    return r.data;
  } catch (e) {
    const err = e as HolyricsApiError;
    console.log(`✘ ${action}: [${err.kind ?? 'erro'}] ${err.message}`);
    return undefined;
  }
}

console.log(`Holyrics em ${host}:${port} · token ${token ? 'informado' : 'AUSENTE'} · timeout ${timeoutMs} ms\n`);

if (!flag('watch') && !flag('bench')) {
  await tryCall('GetTokenInfo');
  await tryCall('GetVersion');
  await tryCall('GetAPIServerInfo');
  const light = await tryCall('GetCurrentPresentation');
  const full = await tryCall('GetCurrentPresentation', { include_slides: true });
  await tryCall('GetF8');
  await tryCall('GetF9');
  await tryCall('GetF10');
  if (full) {
    try {
      const view = parsePresentation(full);
      const slide = view ? findCurrentSlide(view, parseSlides(full)) : null;
      console.log('\nInterpretação pelo adaptador:', JSON.stringify({ view, slideAtual: slide }, null, 2));
    } catch (e) {
      console.log('\n⚠ O adaptador NÃO reconheceu o formato:', (e as Error).message);
    }
  } else if (light === null) {
    console.log('\nNenhuma apresentação ativa. Abra uma música no Holyrics e rode de novo.');
  }
  console.log(`\nRespostas cruas salvas em ${rawDir}`);
}

if (flag('watch')) {
  const logFile = join(root, 'docs', 'validation', `watch-${stamp}.log`);
  console.log(`Observando mudanças (50 ms). Opere o Holyrics: avance, volte, troque de música, F8/F9/F10, encerre.`);
  console.log(`Registro em ${logFile}. Ctrl+C para sair.\n`);
  let last = '';
  for (;;) {
    try {
      const [p, f8, f9, f10] = await Promise.all([
        call('GetCurrentPresentation', {}, timeoutMs),
        call('GetF8', {}, timeoutMs).then((r) => r.data as boolean).catch(() => null),
        call('GetF9', {}, timeoutMs).then((r) => r.data as boolean).catch(() => null),
        call('GetF10', {}, timeoutMs).then((r) => r.data as boolean).catch(() => null),
      ]);
      const view = parsePresentation(p.data);
      const sig = lightSignature(view, { wallpaper: f8, blank: f9, black: f10 });
      if (sig !== last) {
        last = sig;
        let text = '';
        if (view) {
          const full = await call('GetCurrentPresentation', { include_slides: true }, timeoutMs);
          text = findCurrentSlide(view, parseSlides(full.data))?.text ?? '(sem texto na API)';
        }
        const line = `${new Date().toISOString()} rtt=${p.rttMs.toFixed(1)}ms ${sig} :: ${JSON.stringify(text)}`;
        console.log(line);
        appendFileSync(logFile, `${line}\n`);
      }
    } catch (e) {
      const line = `${new Date().toISOString()} ERRO ${(e as Error).message}`;
      console.log(line);
      appendFileSync(logFile, `${line}\n`);
      await sleep(500);
    }
    await sleep(50);
  }
}

if (flag('bench')) {
  const pid = arg('pid');
  const cpuSeconds = (): number | null => {
    if (!pid) return null;
    try {
      return Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).CPU`]).toString().trim().replace(',', '.'));
    } catch {
      return null;
    }
  };
  const results: Record<string, unknown>[] = [];
  for (const interval of [200, 100, 50]) {
    const rtts: number[] = [];
    let errors = 0;
    let requests = 0;
    let tick = 0;
    const cpu0 = cpuSeconds();
    const t0 = Date.now();
    while (Date.now() - t0 < 20_000) {
      const withMods = tick++ % 2 === 0;
      try {
        const calls: Promise<unknown>[] = [call('GetCurrentPresentation', {}, timeoutMs).then((r) => rtts.push(r.rttMs))];
        if (withMods) for (const a of ['GetF8', 'GetF9', 'GetF10'] as const) calls.push(call(a, {}, timeoutMs));
        requests += calls.length;
        await Promise.all(calls);
      } catch {
        errors++;
      }
      await sleep(interval);
    }
    const cpu1 = cpuSeconds();
    const s = summarize(rtts);
    const row = {
      intervaloMs: interval,
      reqPorSeg: +(requests / 20).toFixed(1),
      rttMediana: s.median?.toFixed(2),
      rttP95: s.p95?.toFixed(2),
      rttPior: s.max?.toFixed(2),
      erros: errors,
      cpuHolyricsPct: cpu0 !== null && cpu1 !== null ? +(((cpu1 - cpu0) / 20) * 100).toFixed(1) : 'informe --pid',
    };
    results.push(row);
    console.log(row);
  }
  const out = join(root, 'docs', 'validation', `bench-${stamp}.json`);
  writeFileSync(out, JSON.stringify({ host, port, results }, null, 2));
  console.log(`\nSalvo em ${out}`);
}
