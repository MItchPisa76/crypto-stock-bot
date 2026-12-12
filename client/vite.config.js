import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The root package.json is the single source of truth for the version.
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  // plugins keep their dashboard parts in ../src/plugins/*/ui (client/src/pluginUi.js): let Vite read them,
  // and resolve their React imports from client/node_modules like the rest of the dashboard
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    fs: { allow: ['..'] },
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000'
    }
  },
  build: {
    outDir: 'dist'
  }
})
