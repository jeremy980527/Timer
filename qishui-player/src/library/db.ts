/**
 * 本地資料庫（IndexedDB，透過 Dexie）
 *
 * 選用 IndexedDB 而非 SQLite：Electron 與瀏覽器都原生支援、不需編譯原生模組，
 * 對個人播放器的資料量（數千首歌、數萬筆播放事件）綽綽有餘，且支援索引查詢。
 */
import Dexie, { type Table } from 'dexie'
import type { Track } from '../api/types'

export interface LocalPlaylist {
  id?: number
  name: string
  description: string
  /** 歌曲以快照方式保存，離線也能顯示清單內容 */
  tracks: Track[]
  createdAt: number
  updatedAt: number
}

export type PlayEventType = 'play' | 'complete' | 'skip' | 'like' | 'unlike' | 'dislike'

export interface PlayEvent {
  id?: number
  trackId: string
  type: PlayEventType
  at: number
  /** 已播放比例（0~1），用於判斷跳過行為 */
  ratio?: number
  artistNames: string[]
  genres: string[]
}

/** 每首歌的累計統計（由事件即時累加，避免每次推薦都重算全部事件） */
export interface TrackStat {
  trackId: string
  track: Track
  plays: number
  completes: number
  skips: number
  /** 跳過的累計強度（越快切掉越高，見 preferences.skipStrength）；舊資料沒有此欄 */
  skipPoints?: number
  disliked?: boolean
  liked: 0 | 1
  lastPlayedAt: number
  /** 使用者手動標記的類型，優先於自動推斷 */
  manualGenres?: string[]
}

export interface KV {
  key: string
  value: unknown
}

class PlayerDB extends Dexie {
  playlists!: Table<LocalPlaylist, number>
  events!: Table<PlayEvent, number>
  trackStats!: Table<TrackStat, string>
  kv!: Table<KV, string>

  constructor() {
    super('qishui-player')
    this.version(1).stores({
      playlists: '++id, name, updatedAt',
      events: '++id, trackId, type, at',
      trackStats: 'trackId, liked, lastPlayedAt, plays',
      kv: 'key',
    })
  }
}

export const db = new PlayerDB()

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key)
  return row ? (row.value as T) : fallback
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value })
}
