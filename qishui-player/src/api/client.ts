/**
 * qishui-api 封裝
 *
 * 所有請求走同源的 /api（開發時由 Vite 代理，Electron 正式版由內建後端提供），
 * 統一處理 { code, message, data } 外形、逾時與錯誤訊息。
 */
import { normalizePlaylist, normalizePlaylists, normalizeTrack, normalizeTracks } from './normalize'
import { parseShareLocally, extractUrl } from './shareLink'
import type {
  PlaylistDetail,
  PlaylistSummary,
  Profile,
  QrLoginTicket,
  QrStatus,
  SearchResult,
  ShareTarget,
  SongDetail,
  Track,
} from './types'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any

export class ApiError extends Error {
  constructor(message: string, public code?: number, public details?: unknown) {
    super(message)
  }
}

/**
 * 診斷用：遮蔽 token / session / ticket 等敏感值，讓使用者可以安心截圖。
 */
export function redactForDiagnostics(value: unknown, depth = 0): unknown {
  if (depth > 6) return '…'
  if (typeof value === 'string') {
    return value
      .replace(/([?&](?:token|ticket|sessionid|session_id|code)=)[^&#]+/gi, '$1***')
      .slice(0, 600)
  }
  if (Array.isArray(value)) return value.slice(0, 10).map((v) => redactForDiagnostics(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (/token|session|ticket|cookie|passport|sid|qrcode$/i.test(k) && typeof v === 'string') out[k] = v ? `***（${v.length} 字元）` : ''
      else out[k] = redactForDiagnostics(v, depth + 1)
    }
    return out
  }
  return value
}

const API_BASE = '/api'
const TIMEOUT_MS = 20000

async function request<T = Any>(path: string, opts: { query?: Record<string, Any>; body?: Record<string, Any>; base?: string } = {}): Promise<T> {
  const qs = opts.query
    ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()
    : ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${opts.base ?? API_BASE}${path}${qs}`, {
      method: opts.body ? 'POST' : 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    })
    let json: Any = null
    try {
      json = await res.json()
    } catch {
      throw new ApiError(`後端回應格式錯誤（HTTP ${res.status}）`)
    }
    if (!res.ok || (json && typeof json.code === 'number' && json.code !== 0)) {
      throw new ApiError(json?.message || `HTTP ${res.status}`, json?.code, json?.data)
    }
    return (json?.data ?? json) as T
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw new ApiError('請求逾時，請確認 qishui-api 是否在執行')
    if (error instanceof ApiError) throw error
    throw new ApiError(`無法連線到後端：${(error as Error).message}`)
  } finally {
    clearTimeout(timer)
  }
}

/* ------------------------------ 搜尋 / 探索 ------------------------------ */

export async function search(keywords: string): Promise<SearchResult> {
  const data = await request('/search/mixed', { query: { keywords, count: 30 } })
  return { tracks: normalizeTracks(data.tracks), playlists: normalizePlaylists(data.playlists) }
}

export async function searchPlaylists(keywords: string): Promise<PlaylistSummary[]> {
  const data = await request('/search/playlist', { query: { keywords } })
  return normalizePlaylists(data.playlists)
}

export async function recommendPlaylists(count = 12): Promise<PlaylistSummary[]> {
  const data = await request('/recommend/playlist', { query: { count } })
  return normalizePlaylists(data.playlists)
}

export async function playlistDetail(id: string, cursor = ''): Promise<PlaylistDetail> {
  const data = await request('/playlist/detail', { query: { playlist_id: id, cursor, count: 50 } })
  const summary = normalizePlaylist(data.playlist) || { id, title: '', description: '', coverUrl: '', trackCount: null }
  return { ...summary, tracks: normalizeTracks(data.media_resources), nextCursor: data.next_cursor || '' }
}

// qishui-api README 範例中的電台 ID，發現頁沒有回傳電台時當備援
const FALLBACK_RADIO_ID = '676100069'

/** 依 next_cursor 抓完整張歌單（上限 40 頁；沒有新歌就停，避免游標重複造成無限迴圈） */
export async function fullPlaylist(id: string): Promise<PlaylistDetail> {
  const first = await playlistDetail(id)
  const tracks = new Map(first.tracks.map((t) => [t.id, t]))
  let cursor = first.nextCursor
  for (let page = 1; cursor && page < 40; page += 1) {
    const next = await playlistDetail(id, cursor)
    const before = tracks.size
    for (const t of next.tracks) tracks.set(t.id, t)
    if (tracks.size === before) break
    cursor = next.nextCursor
  }
  return { ...first, tracks: [...tracks.values()], nextCursor: '' }
}

export async function radioTracks(radioId?: string, count = 15): Promise<Track[]> {
  let id = radioId
  if (!id) {
    try {
      const list = await request('/radio/list')
      const radios: Any[] = Array.isArray(list) ? list : list.radios || list.list || []
      id = radios.find((r) => r?.id)?.id
    } catch {
      /* 改用備援 */
    }
  }
  const data = await request('/radio/tracks', { query: { radio_id: id || FALLBACK_RADIO_ID, count } })
  const items = Array.isArray(data) ? data : data.items || data.tracks || data.media_resources || []
  return normalizeTracks(items)
}

/**
 * 推薦候選歌曲：優先用電台；電台失敗或沒歌時，改從推薦歌單抓歌，
 * 確保「為你推薦」總是有內容可以依喜好排序。
 */
export async function recommendCandidates(count = 20): Promise<Track[]> {
  try {
    const tracks = await radioTracks(undefined, count)
    if (tracks.length) return tracks
  } catch {
    /* 改用歌單 */
  }
  const playlists = await recommendPlaylists(6)
  const details = await Promise.allSettled(playlists.slice(0, 3).map((p) => playlistDetail(p.id)))
  const pool = details.flatMap((d) => (d.status === 'fulfilled' ? d.value.tracks.slice(0, 10) : []))
  if (!pool.length) throw new ApiError('暫時取不到推薦歌曲')
  const seen = new Set<string>()
  return pool.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true))).slice(0, count)
}

/** 與某首歌相似的歌：公開分享頁附帶的相關歌曲在前、同歌手歌曲在後 */
export async function similarTracks(track: Track): Promise<Track[]> {
  const data = await request('/similar', { query: { track_id: track.id }, base: '' })
  return normalizeTracks([...(data.related || []), ...(data.artist || [])]).filter((t) => t.id !== track.id)
}

/* ------------------------------ 歌曲 / 歌詞 ------------------------------ */

// 音訊 URL 帶簽名會過期，快取 20 分鐘即可
const songCache = new Map<string, { at: number; value: SongDetail }>()
const SONG_TTL = 20 * 60 * 1000

/** 備援封面：從公開分享頁取得；最多等 3 秒，避免拖慢播放 */
async function shareCover(id: string): Promise<string> {
  const lookup = request('/similar', { query: { track_id: id }, base: '' }).then((d) => String(d.cover_url || '')).catch(() => '')
  return Promise.race([lookup, new Promise<string>((r) => setTimeout(() => r(''), 3000))])
}

export async function songDetail(trackIdOrUrl: string, force = false): Promise<SongDetail> {
  const cached = songCache.get(trackIdOrUrl)
  if (!force && cached && Date.now() - cached.at < SONG_TTL) return cached.value
  const isUrl = /^https?:\/\//.test(trackIdOrUrl)
  const data = await request('/song/detail', { query: isUrl ? { url: trackIdOrUrl } : { track_id: trackIdOrUrl } })
  // 用 track_id 查詢時，qishui-api 整理後的欄位不含封面與長度；完整資料在 raw.seo_track.track
  const seo = data.raw?.seo_track?.track
  const track = normalizeTrack({ ...data, id: data.track_id, duration: data.duration || seo?.duration, raw: seo || data.raw })
  if (!track) throw new ApiError('解析歌曲失敗')
  if (!track.coverUrl) track.coverUrl = await shareCover(track.id)
  const lyricRaw = typeof data.lyric === 'string' ? data.lyric : data.lyrics?.lrc || data.lyric?.content || ''
  const value: SongDetail = {
    track,
    audioUrl: data.audio_url || '',
    lyricRaw,
    related: normalizeTracks(data.related_tracks),
  }
  songCache.set(trackIdOrUrl, { at: Date.now(), value })
  if (isUrl) songCache.set(track.id, { at: Date.now(), value })
  return value
}

export async function lyric(trackId: string): Promise<string> {
  const data = await request('/lyric', { query: { track_id: trackId } })
  return data.lrc || ''
}

/** 把上游音訊 URL 轉成經過本地代理的同源 URL（Web Audio 處理需要 CORS） */
export function streamUrl(audioUrl: string): string {
  return `/stream?url=${encodeURIComponent(audioUrl)}`
}

/**
 * 播放失敗時檢查音源：代理錯誤、非音訊內容、或加密音軌（MP4 的 enca/encv 樣本描述）。
 * 加密音軌需要官方授權金鑰才能解碼，本程式不處理，只回報原因。
 */
export async function diagnoseStream(audioUrl: string, fallback: string): Promise<string> {
  try {
    const res = await fetch(streamUrl(audioUrl), { headers: { Range: 'bytes=0-65535' } })
    const type = res.headers.get('content-type') || ''
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      return `音源無法取得（HTTP ${res.status}${body?.message ? `：${body.message}` : ''}）`
    }
    const head = new Uint8Array(await res.arrayBuffer())
    const text = new TextDecoder('latin1').decode(head)
    if (type.includes('json') || type.startsWith('text/')) return '音源回傳的不是音訊（可能已失效），請稍後再試'
    if (text.includes('enca') || text.includes('encv') || text.includes('sinf')) return '此歌曲的公開音源是加密格式，無法播放'
    return `音源格式無法解碼（${type || '未知格式'}）`
  } catch {
    return fallback
  }
}

/* ------------------------------ 分享連結 ------------------------------ */

export async function resolveShare(text: string): Promise<ShareTarget> {
  const local = parseShareLocally(text)
  if (local.kind !== 'unknown') return local
  const url = extractUrl(text) || text.trim()
  if (!url) return local
  // 短連結：後端跟隨轉址取得長連結，再從中取出歌曲或歌單 ID
  if (/^https?:/.test(url)) {
    const data = await request('/resolve', { query: { url }, base: '' }).catch(() => null)
    const expanded = parseShareLocally(data?.url || '')
    if (expanded.kind !== 'unknown') return expanded
  }
  try {
    const data = await request('/share/resolve', { query: { url } })
    if (data.ids?.track_id) return { kind: 'track', id: String(data.ids.track_id) }
    if (data.ids?.playlist_id) return { kind: 'playlist', id: String(data.ids.playlist_id) }
  } catch {
    /* 轉用 song/detail 嘗試 */
  }
  // 短連結無法離線判斷時，song/detail 會跟隨轉址解析分享頁
  const song = await songDetail(url)
  return { kind: 'track', id: song.track.id }
}

/* ------------------------------ 掃碼登入 / 帳號 ------------------------------ */

/** 上游文案是 JSON 字串且含 [color=red] 標記，轉成純文字 */
function parseQrHint(raw: unknown): string {
  const fallback = '請使用已登入的抖音 APP 掃碼'
  if (!raw) return fallback
  let text = String(raw)
  try {
    const obj = JSON.parse(text)
    text = [obj.title, obj.desc].filter(Boolean).join('：') || fallback
  } catch {
    /* 不是 JSON，直接用 */
  }
  return text.replace(/\[\/?[a-z]*(=[^\]]*)?\]/gi, '')
}

export async function createQrLogin(): Promise<QrLoginTicket> {
  const data = await request('/auth/qrcode')
  const qr = String(data.qrcode || '')
  return {
    token: String(data.token || ''),
    // 上游 qrcode 通常是 base64 PNG（不含前綴）
    qrImage: !qr ? '' : /^(data:|https?:)/.test(qr) ? qr : `data:image/png;base64,${qr}`,
    qrIndexUrl: String(data.qrcode_index_url || ''),
    hint: parseQrHint(data.copywriting),
    debug: redactForDiagnostics(data),
  }
}

export async function pollQrLogin(token: string): Promise<{ status: QrStatus; sessionid: string; detail: string; errorCode: number; debug: unknown }> {
  const data = await request('/auth/qrcode/status', { body: { token } })
  const raw = String(data.status || '')
  const map: Record<string, QrStatus> = { new: 'new', '1': 'new', scanned: 'scanned', '2': 'scanned', confirmed: 'confirmed', '3': 'confirmed', expired: 'expired', '5': 'expired', refuse: 'refused', '4': 'refused' }
  // 認不得的狀態不能藏起來：把上游的狀態、錯誤碼與說明組成文字交給 UI
  const errorCode = Number(data.error_code || data.data?.error_code || 0)
  const description = String(data.data?.description || data.description || '')
  const detail = [`狀態「${raw || '空白'}」`, errorCode ? `錯誤碼 ${errorCode}` : '', description].filter(Boolean).join('，')
  return { status: map[raw] || 'unknown', sessionid: String(data.auth?.sessionid || ''), detail, errorCode, debug: redactForDiagnostics(data) }
}

/** 在巢狀物件中找第一個符合鍵名的字串/數字值（最多 5 層） */
function deepFind(obj: Any, keys: string[], depth = 0): string {
  if (!obj || typeof obj !== 'object' || depth > 5) return ''
  for (const k of keys) {
    const v = obj[k]
    if ((typeof v === 'string' && v) || typeof v === 'number') return String(v)
  }
  for (const v of Object.values(obj)) {
    const found = deepFind(v, keys, depth + 1)
    if (found) return found
  }
  return ''
}

export async function fetchProfile(sessionid: string): Promise<Profile> {
  const data = await request('/auth/me', { body: { sessionid } })
  const p = data.profile || {}
  // 上游欄位位置不固定，找不到時往原始回應深層搜尋
  const upstream = data.upstream || p.raw || {}
  const nickname = String(p.nickname || deepFind(upstream, ['nickname', 'nick_name', 'display_name']) || '')
  const id = String(p.id || deepFind(upstream, ['user_id', 'uid', 'id']) || '')
  return { id, nickname, isVip: Boolean(p.is_vip) }
}

/** 診斷用：取回三個帳號介面的上游原始回應（已遮蔽敏感值） */
export async function fetchAccountDebug(sessionid: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  for (const [label, path] of [['auth_me', '/auth/me'], ['me_playlists', '/me/playlists'], ['me_collection', '/me/collection/mixed']] as const) {
    try {
      const data = await request(path, { body: { sessionid } })
      out[label] = redactForDiagnostics(data?.upstream ?? data)
    } catch (error) {
      const e = error as ApiError
      out[label] = { message: e.message, code: e.code, upstream: redactForDiagnostics(e.details) }
    }
  }
  return out
}

export async function fetchMyPlaylists(sessionid: string): Promise<PlaylistSummary[]> {
  const data = await request('/me/playlists', { body: { sessionid } })
  return normalizePlaylists(data.playlists)
}

export async function fetchMyCollection(sessionid: string): Promise<Track[]> {
  const data = await request('/me/collection/mixed', { body: { sessionid } })
  const list: Any[] = Array.isArray(data.mixed_collections) ? data.mixed_collections : []
  return normalizeTracks(list.filter((x) => x.track).map((x) => x.track))
}
