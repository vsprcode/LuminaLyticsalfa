/**
 * Compila o processo principal e o preload do Lumina Lyrics (Fase 8) para dist-desktop/.
 * - main.mjs: o app (Electron, ESM), com o servidor do motor junto; dependências do Node (ws)
 *   ficam de fora e vêm de node_modules.
 * - preload.cjs: precisa ser CommonJS (preload em sandbox).
 * Uso: node tools/build-desktop.ts  (o "npm run app" já chama).
 */
import { build } from 'vite';
import { builtinModules } from 'node:module';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const nodeExternals = ['electron', 'ws', 'vite', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)];

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  build: {
    ssr: resolve(root, 'src/desktop/main.ts'),
    outDir: resolve(root, 'dist-desktop'),
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: true,
    rollupOptions: { external: nodeExternals, output: { format: 'es', entryFileNames: 'main.mjs' } },
  },
});

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  build: {
    ssr: resolve(root, 'src/desktop/preload.ts'),
    outDir: resolve(root, 'dist-desktop'),
    emptyOutDir: false,
    target: 'node22',
    minify: false,
    rollupOptions: { external: ['electron'], output: { format: 'cjs', entryFileNames: 'preload.cjs' } },
  },
});

console.log('  Lumina Lyrics: dist-desktop/main.mjs e preload.cjs prontos.');
