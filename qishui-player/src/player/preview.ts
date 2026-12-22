/**
 * 試聽片段判斷與「只播完整歌曲」設定
 *
 * 音源實際長度要載入後才知道，所以播過的片段會記下來，之後推薦就不再選到。
 */
const KNOWN_KEY = 'qishui-player:previews'
const SETTING_KEY = 'qishui-player:only-full'
const MAX_KNOWN = 3000

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 空間不足時不影響播放 */
  }
}

/** 音源比歌曲短 5 秒以上視為片段；不知道歌曲長度時不判定 */
export function isPreview(trackMs: number, audioSeconds: number): boolean {
  return trackMs > 0 && Number.isFinite(audioSeconds) && audioSeconds > 0 && trackMs / 1000 - audioSeconds >= 5
}

export const knownPreviews = (): string[] => read<string[]>(KNOWN_KEY, [])
export function rememberPreview(id: string) {
  const known = knownPreviews()
  if (!known.includes(id)) write(KNOWN_KEY, [...known, id].slice(-MAX_KNOWN))
}

export const getOnlyFull = (): boolean => read(SETTING_KEY, true)
export const setOnlyFull = (on: boolean) => write(SETTING_KEY, on)
