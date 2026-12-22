/** Electron 主程序提供的橋接（瀏覽器中執行時為 undefined） */
export interface NowPlaying {
  title: string
  artist: string
  album: string
  app: string
  /** Playing / Paused / Stopped */
  status: string
}

export type MediaCommand = 'playpause' | 'next' | 'prev'

interface PlayerBridge {
  isElectron: boolean
  platform: string
  setLoopbackMute(on: boolean): Promise<void>
  nowPlaying(): Promise<NowPlaying | null>
  mediaControl(cmd: MediaCommand): Promise<boolean>
}

export const bridge = (globalThis as unknown as { player?: PlayerBridge }).player
/** 只有 Windows 桌面版支援擷取系統聲音 */
export const canCaptureSystemAudio = Boolean(bridge?.isElectron && bridge.platform === 'win32')
