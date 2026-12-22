/** App 內部統一使用的資料模型（與 qishui-api 原始回應解耦） */

export interface Artist {
  id: string
  name: string
}

export interface Track {
  id: string
  name: string
  artists: Artist[]
  album: string
  coverUrl: string
  /** 毫秒 */
  durationMs: number
  /** 從原始資料推斷出的類型標籤（流行、搖滾…），可能為空 */
  genres: string[]
}

export interface PlaylistSummary {
  id: string
  title: string
  description: string
  coverUrl: string
  trackCount: number | null
}

export interface PlaylistDetail extends PlaylistSummary {
  tracks: Track[]
  nextCursor: string
}

export interface SongDetail {
  track: Track
  /** 可播放的音訊 URL（原始上游 URL，播放時會經過 /stream 代理） */
  audioUrl: string
  lyricRaw: string
  related: Track[]
}

export interface LyricLine {
  timeMs: number
  text: string
}

export interface SearchResult {
  tracks: Track[]
  playlists: PlaylistSummary[]
}

export type ShareTarget =
  | { kind: 'track'; id: string }
  | { kind: 'playlist'; id: string }
  | { kind: 'unknown'; input: string }

export interface QrLoginTicket {
  token: string
  /** 可直接放進 <img src> 的 QR 圖（data URL 或 http URL） */
  qrImage: string
  /** 若上游只給 URL（需自行產生 QR），放在這裡 */
  qrIndexUrl: string
  hint: string
  /** 遮蔽後的上游原始回應（診斷用） */
  debug?: unknown
}

export type QrStatus = 'new' | 'scanned' | 'confirmed' | 'expired' | 'refused' | 'unknown'

export interface Profile {
  id: string
  nickname: string
  isVip: boolean
}
