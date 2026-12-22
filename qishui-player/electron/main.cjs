/**
 * Electron 主程序
 *
 * - 在同一程序內啟動本地後端（qishui-api + 串流代理 + dist 靜態檔），只綁 127.0.0.1
 * - 視窗載入 http://127.0.0.1:<port>/，前端的 /api、/stream 自然同源
 * - backgroundThrottling: false → 視窗最小化/失焦時音訊與計時器照常運作（背景播放）
 * - 系統媒體控制（通知中心/多媒體鍵）由前端 Media Session API 提供
 */
const { app, BrowserWindow, desktopCapturer, ipcMain, session, shell } = require('electron')
const smtc = require('./smtc.cjs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const DEV = process.env.ELECTRON_DEV === '1'
const PORT = Number(process.env.PLAYER_PORT || 3300)

let win = null
// 擷取系統聲音時是否一併靜音原本的輸出（由畫面上的開關決定）
let loopbackMute = true

async function startBackend() {
  const { createApp } = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'index.js')).href) // Windows 的 C:\ 路徑必須轉成 file:// URL 才能 import
  const server = await createApp({ mock: process.env.QISHUI_MOCK === '1' })
  return new Promise((resolve, reject) => {
    const s = server.listen(PORT, '127.0.0.1', () => resolve(s))
    s.on('error', reject)
  })
}

/**
 * 音效模式：網頁呼叫 getDisplayMedia 時，直接在主程序回應「整個螢幕 + 系統聲音」，
 * 不跳出選擇視窗。Windows 才支援 loopback（擷取系統聲音）。
 */
function setupSystemAudioCapture() {
  ipcMain.handle('loopback-mute', (_event, on) => {
    loopbackMute = Boolean(on)
  })
  ipcMain.handle('smtc-status', () => smtc.status())
  ipcMain.handle('smtc-control', (_event, command) => smtc.control(command))

  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] })
        callback({
          video: sources[0],
          // loopbackWithMute：擷取系統聲音並靜音原本的輸出，避免同時聽到兩份、也避免回授
          audio: process.platform === 'win32' ? (loopbackMute ? 'loopbackWithMute' : 'loopback') : undefined,
        })
      } catch {
        callback({})
      }
    },
    { useSystemPicker: false },
  )
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0c0d11',
    title: '汽水播放器',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  // 外部連結用系統瀏覽器開啟
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  await win.loadURL(DEV ? 'http://127.0.0.1:5173' : `http://127.0.0.1:${PORT}/`)
}

// 單一實例：重複開啟時聚焦現有視窗
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  // 允許不經使用者手勢就恢復播放（例如從系統媒體鍵觸發）
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  app.whenReady().then(async () => {
    if (!DEV) {
      try {
        await startBackend()
      } catch (error) {
        console.error('後端啟動失敗（埠號被占用？可設定 PLAYER_PORT）', error)
      }
    }
    setupSystemAudioCapture()
    await createWindow()
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
  })
  app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
}
