/**
 * 預載腳本：只把必要的幾個功能交給網頁，不開放 Node 權限。
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('player', {
  isElectron: true,
  platform: process.platform,
  /** 擷取系統聲音時是否一併靜音原本的輸出 */
  setLoopbackMute: (on) => ipcRenderer.invoke('loopback-mute', Boolean(on)),
  /** 讀取 Windows 系統媒體資訊（官方汽水正在播的歌） */
  nowPlaying: () => ipcRenderer.invoke('smtc-status'),
  /** 控制系統媒體：playpause / next / prev */
  mediaControl: (cmd) => ipcRenderer.invoke('smtc-control', String(cmd)),
})
