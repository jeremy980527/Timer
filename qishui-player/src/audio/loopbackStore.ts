/**
 * 音效模式：擷取系統（或單一應用程式）的聲音，送進本機音效鏈再輸出。
 *
 * 用途：官方汽水播放完整歌曲，這裡只負責 360 環繞、超重低音等音效與 EQ。
 * 不解密、不錄音、不存檔，只即時處理正在播放的聲音。
 */
import { create } from 'zustand'
import { bridge } from '../player/desktop'
import { engine } from './AudioEngine'
import { FeedbackGuard } from './feedbackGuard'

interface LoopbackState {
  active: boolean
  starting: boolean
  error: string
  /** 擷取時一併靜音系統原本的聲音，只聽處理後的版本 */
  muteSystem: boolean
  outputDeviceId: string
  outputs: { id: string; label: string }[]
  start(): Promise<void>
  stop(reason?: string): void
  setMuteSystem(on: boolean): void
  setOutput(id: string): Promise<void>
  loadOutputs(): Promise<void>
}

const MUTE_KEY = 'qishui-player:loopback-mute'
const guard = new FeedbackGuard()
let raf = 0
let lastTick = 0

export const useLoopback = create<LoopbackState>((set, get) => ({
  active: false,
  starting: false,
  error: '',
  muteSystem: localStorage.getItem(MUTE_KEY) !== '0',
  outputDeviceId: '',
  outputs: [],

  async start() {
    if (get().active || get().starting) return
    set({ starting: true, error: '' })
    try {
      // 告訴 Electron 這次要不要靜音系統原聲
      await bridge?.setLoopbackMute(get().muteSystem)
      // Electron 會在主程序直接回應來源，不會跳出選擇視窗
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      // 只要聲音，畫面立刻關掉（不會錄到螢幕）
      stream.getVideoTracks().forEach((t) => t.stop())
      const audio = stream.getAudioTracks()[0]
      if (!audio) throw new Error('沒有取得系統聲音。Windows 以外的系統無法擷取，請改用虛擬音源線')
      engine.attachStream(stream) // 會自動暫停內建播放
      audio.addEventListener('ended', () => get().stop('系統聲音來源已結束'))
      guard.reset()
      lastTick = performance.now()
      const tick = () => {
        raf = requestAnimationFrame(tick)
        const now = performance.now()
        const dt = now - lastTick
        lastTick = now
        if (guard.push(engine.getLevel(), dt)) {
          get().stop('偵測到聲音回授（處理後的聲音又被擷取進來），已自動停止。請勾選「同時靜音系統原聲」，或把輸出改到另一個裝置')
        }
      }
      raf = requestAnimationFrame(tick)
      set({ active: true })
      void get().loadOutputs()
    } catch (error) {
      const err = error as Error
      const aborted = err.name === 'NotAllowedError'
      set({ error: aborted ? '已取消擷取系統聲音' : `無法啟動音效模式：${err.message}` })
    } finally {
      set({ starting: false })
    }
  },

  stop(reason = '') {
    cancelAnimationFrame(raf)
    raf = 0
    engine.detachStream()
    set({ active: false, error: reason })
  },

  setMuteSystem(on) {
    localStorage.setItem(MUTE_KEY, on ? '1' : '0')
    set({ muteSystem: on })
  },

  async setOutput(id) {
    const ok = await engine.setOutputDevice(id)
    set({ outputDeviceId: ok ? id : get().outputDeviceId, error: ok ? '' : '這台電腦不支援切換輸出裝置' })
  },

  async loadOutputs() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      set({
        outputs: devices
          .filter((d) => d.kind === 'audiooutput')
          .map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' ? '系統預設' : `輸出裝置 ${i + 1}`) })),
      })
    } catch {
      /* 沒有權限時維持空清單 */
    }
  },
}))
