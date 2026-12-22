/**
 * 本地後端（BFF）
 *
 * - /api/*    → 直接掛載 qishui-api 的 Express app（所有原生路由原封不動）
 * - /stream   → 音訊串流代理：補上 CORS 與 Range 支援，讓前端 Web Audio
 *               (MediaElementAudioSourceNode) 能處理跨網域音訊。
 *               沒有 CORS 的跨網域音訊在 Web Audio 中會被瀏覽器強制靜音。
 * - /         → 正式版時提供 dist/ 靜態檔
 *
 * 啟動：node server/index.js [--mock] [--port 3300]
 *   --mock  不連上游，使用假資料與程式產生的測試音訊（離線開發/測試用）
 */
import express from 'express'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createStreamHandler } from './stream.js'
import { createMockRouter, mockSimilar } from './mock.js'
import { resolveHandler } from './resolve.js'
import { similarHandler } from './similar.js'

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const args = process.argv.slice(2)
const MOCK = args.includes('--mock') || process.env.QISHUI_MOCK === '1'
const portArgIndex = args.indexOf('--port')
const PORT = Number(portArgIndex >= 0 ? args[portArgIndex + 1] : process.env.PLAYER_PORT || 3300)
// 只綁定本機：此服務僅供個人自用，不對外開放
const HOST = process.env.PLAYER_HOST || '127.0.0.1'

export async function createApp({ mock = MOCK } = {}) {
  const app = express()
  app.disable('x-powered-by')

  app.get('/health', (_req, res) => res.json({ ok: true, mock }))

  if (mock) {
    app.use('/api', createMockRouter())
  } else {
    // qishui-api 以 CommonJS 匯出 constructServer()，回傳完整的 Express app，
    // 直接當作子應用掛在 /api 底下。
    const { constructServer } = require('qishui-api/server.js')
    const qishuiApp = await constructServer()
    app.use('/api', qishuiApp)
  }

  // 放在 /api 之外，避免和 qishui-api 的路由混在一起
  app.get('/resolve', mock ? (req, res) => res.json({ code: 0, data: { url: String(req.query.url || '') } }) : resolveHandler)
  app.get('/similar', mock ? mockSimilar : similarHandler)
  app.get('/stream', createStreamHandler({ mock }))

  // 正式版：提供前端靜態檔
  const dist = path.resolve(__dirname, '..', 'dist')
  if (fs.existsSync(dist)) {
    app.use(express.static(dist))
  }

  return app
}

// 直接執行時才啟動（被 Electron 或測試 import 時不自動 listen）
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const app = await createApp()
  app.listen(PORT, HOST, () => {
    console.log(`[qishui-player] backend on http://${HOST}:${PORT}${MOCK ? '  (MOCK 模式)' : ''}`)
  })
}
