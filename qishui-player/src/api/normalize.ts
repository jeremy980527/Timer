/**
 * 把 qishui-api 的回應（欄位命名與巢狀結構不一）轉成 App 內部模型。
 * 上游格式隨版本可能變動，因此所有欄位都做寬鬆取值。
 */
import type { PlaylistSummary, Track } from './types'
import { inferGenres } from '../library/genre'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any

export function pickUrl(value: Any): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return pickUrl(value[0])
  if (Array.isArray(value.urls) && value.urls.length) return `${value.urls[0] || ''}${value.uri || ''}`
  return value.url || value.uri || ''
}

/** 汽水封面 URL 常為模板（含 ~tplv-...），補上尺寸後綴讓它能直接載入 */
export function fixCoverUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('data:')) return url
  if (/~tplv-[^/]+$/.test(url) && !/\.(jpe?g|png|webp|image)$/i.test(url)) return `${url}:300:300.jpg`
  return url
}

/**
 * 封面候選網址（依序嘗試，載入失敗就換下一個）。
 * 汽水圖片 CDN（douyinpic）的 urls[0] + uri 是「原圖路徑」，通常必須加上
 * 「~處理模板.副檔名」才會回傳圖片；不同資源可用的模板不同，所以多試幾種。
 */
export function coverCandidates(url: string): string[] {
  if (!url) return []
  if (url.startsWith('data:')) return [url]
  // 已含模板與副檔名 → 直接用
  if (/~[^/]+\.(jpe?g|png|webp|image|heic)(\?.*)?$/i.test(url)) return [url]
  // 只有模板沒有尺寸/副檔名
  if (/~tplv-[^/]+$/.test(url)) return [`${url}:300:300.jpg`, `${url}.jpg`, url]
  if (url.includes('~')) return [url]
  return [
    `${url}~c5_300x300.jpg`,
    `${url}~tplv-luna-shrink:300:300.jpg`,
    `${url}~tplv-obj.jpg`,
    url,
  ]
}

export function normalizeTrack(input: Any): Track | null {
  if (!input || typeof input !== 'object') return null
  // 支援 normalizeTrack 輸出、上游原始 track、song/detail 輸出等多種外形
  const raw = input.raw && typeof input.raw === 'object' ? input.raw : input
  const id = String(input.id ?? input.track_id ?? raw.id ?? '')
  if (!id) return null
  const album = input.album ?? raw.album ?? {}
  const artistsSrc: Any[] = Array.isArray(input.artists) ? input.artists : Array.isArray(raw.artists) ? raw.artists : []
  const artists = artistsSrc
    .map((a) => ({ id: String(a?.id ?? ''), name: String(a?.name || a?.simple_display_name || a?.user_info?.nickname || '') }))
    .filter((a) => a.name)
  if (!artists.length && input.artist_name) artists.push({ id: '', name: String(input.artist_name) })
  const coverUrl = fixCoverUrl(
    input.cover_url || album.cover_url || pickUrl(album.url_cover) || pickUrl(raw.album?.url_cover) || '',
  )
  const name = String(input.name || input.trackName || raw.name || '')
  const albumName = String(album.name || '')
  return {
    id,
    name,
    artists,
    album: albumName,
    coverUrl,
    durationMs: Number(input.duration ?? input.duration_ms ?? raw.duration ?? 0) || 0,
    genres: inferGenres({ raw, name, album: albumName, artists: artists.map((a) => a.name) }),
  }
}

export function normalizeTracks(list: Any): Track[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: Track[] = []
  for (const item of list) {
    // feed item 外層包裝：{ track: {...} }
    const t = normalizeTrack(item?.track && typeof item.track === 'object' ? item.track : item)
    if (t && !seen.has(t.id)) {
      seen.add(t.id)
      out.push(t)
    }
  }
  return out
}

export function normalizePlaylist(input: Any): PlaylistSummary | null {
  if (!input || typeof input !== 'object') return null
  const id = String(input.id ?? '')
  if (!id) return null
  return {
    id,
    title: String(input.title || input.name || ''),
    description: String(input.description || ''),
    coverUrl: fixCoverUrl(input.cover_url || pickUrl(input.url_cover) || ''),
    trackCount: input.count_tracks ?? input.track_count ?? null,
  }
}

export function normalizePlaylists(list: Any): PlaylistSummary[] {
  return Array.isArray(list) ? (list.map(normalizePlaylist).filter(Boolean) as PlaylistSummary[]) : []
}
