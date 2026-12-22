/**
 * 汽水分享連結解析（前端部分）
 *
 * 使用者貼上的常是一整段分享文案，例如：
 *   「我在汽水音樂聽到一首好歌《XXX》https://qishui.douyin.com/s/abc123/ 複製此連結…」
 * 這裡先抽出 URL 或純數字 ID；短連結的轉址解析交給後端 /share/resolve 與 /song/detail。
 */
import type { ShareTarget } from './types'

const URL_RE = /https?:\/\/[^\s"'<>，。！？、]+/i

export function extractUrl(text: string): string {
  const match = URL_RE.exec(text || '')
  return match ? match[0].replace(/[)\]】」』]+$/, '') : ''
}

/** 不需網路即可判斷的情況：長連結帶 track_id / playlist_id，或直接貼 ID */
export function parseShareLocally(text: string): ShareTarget {
  const input = (text || '').trim()
  if (/^\d{10,}$/.test(input)) return { kind: 'track', id: input }
  const url = extractUrl(input)
  if (url) {
    const track = /[?&](?:track_id|trackId)=(\d+)/.exec(url) || /\/track\/(\d+)/.exec(url)
    if (track) return { kind: 'track', id: track[1] }
    const playlist = /[?&](?:playlist_id|playlistId)=(\d+)/.exec(url) || /\/playlist\/(\d+)/.exec(url)
    if (playlist) return { kind: 'playlist', id: playlist[1] }
  }
  return { kind: 'unknown', input: url || input }
}
