import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const root = resolve(import.meta.dirname, 'src');

// Front-end multipágina: painel de diagnóstico + janela de projeção.
// Tudo é empacotado localmente (GSAP incluso): nenhuma requisição externa em tempo de execução.
export default defineConfig(({ mode }) => ({
  plugins: [
    tailwindcss(),
    {
      name: 'lumina-web-preview',
      transformIndexHtml: {
        order: 'pre',
        handler(html, { path }) {
          return mode === 'web' && path === '/dashboard/index.html'
            ? html.replace(' src="/renderer/?preview=1"', ' hidden')
            : html;
        },
      },
    },
  ],
  root,
  base: '/',
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        dashboard: resolve(root, 'dashboard/index.html'),
        renderer: resolve(root, 'renderer/index.html'),
      },
    },
  },
  test: {
    root: import.meta.dirname,
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
}));
