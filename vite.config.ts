import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'

// Serve only: a build never includes the fake API, whatever mode it runs in.
const demo: Plugin = {
  name: 'arcrelay-demo',
  apply: 'serve',
  transformIndexHtml: () => [
    { tag: 'script', attrs: { type: 'module', src: '/src/renderer/demo/fakeElectron.ts' } },
  ],
}

export default defineConfig(({ mode }) => ({
  // file:// protocol requires relative asset paths for packaged Electron app
  base: './',
  // Electron always loads port 5173 in development, so demo mode must never take it.
  server: mode === 'demo' ? { port: 5273, strictPort: true } : undefined,
  plugins: [
    react(),
    ...(mode === 'demo'
      ? [demo]
      : [
          electron([
            {
              entry: 'src/main/main.ts',
              vite: {
                build: {
                  outDir: 'dist-electron',
                  // Native module: bundling it breaks loading of its .node file.
                  rollupOptions: { external: ['better-sqlite3'] },
                },
              },
            },
            {
              entry: 'src/preload/preload.ts',
              onstart(options) {
                options.reload()
              },
              vite: {
                build: { outDir: 'dist-electron' },
              },
            },
          ]),
          renderer(),
        ]),
  ],
}))
