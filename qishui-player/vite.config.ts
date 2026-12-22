import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 開發時把 /api、/stream 代理到本地後端（server/index.js，預設 3300 埠）
const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:3300'

export default defineConfig({
  plugins: [react()],
  base: './', // Electron 以 file:// 載入 dist 時需要相對路徑
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': BACKEND,
      '/stream': BACKEND,
      '/resolve': BACKEND,
      '/similar': BACKEND,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
