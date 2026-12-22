/**
 * 喜好記錄系統：把播放行為寫入 IndexedDB，並提供喜好分析與推薦排序
 */
import type { Track } from '../api/types'
import { db, type PlayEventType, type TrackStat } from './db'
import { buildTasteProfile, rankTracks, type ScoredTrack, type TasteProfile } from './scoring'

/** 播放比例低於此值就切歌，視為「跳過」 */
export const SKIP_RATIO = 0.5
/** 播放比例高於此值視為「聽完」 */
export const COMPLETE_RATIO = 0.9

function emptyStat(track: Track): TrackStat {
  return { trackId: track.id, track, plays: 0, completes: 0, skips: 0, liked: 0, lastPlayedAt: 0 }
}

/**
 * 跳過強度：切得越快代表越不喜歡。
 * 10 秒內 = 4（強烈不合）、30 秒內 = 2.5、更晚 = 1.5
 */
export function skipStrength(seconds: number): number {
  return seconds < 10 ? 4 : seconds < 30 ? 2.5 : 1.5
}

export async function recordEvent(track: Track, type: PlayEventType, ratio?: number, seconds = 30): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.events, db.trackStats, async () => {
    const stat = (await db.trackStats.get(track.id)) || emptyStat(track)
    stat.track = track // 更新快照（封面 URL 可能變）
    switch (type) {
      case 'play':
        stat.plays += 1
        stat.lastPlayedAt = now
        break
      case 'complete':
        stat.completes += 1
        break
      case 'skip':
        // 舊資料沒有強度，先以每次 2 分換算
        stat.skipPoints = (stat.skipPoints ?? stat.skips * 2) + skipStrength(seconds)
        stat.skips += 1
        break
      case 'like':
        stat.liked = 1
        stat.disliked = false
        break
      case 'dislike':
        stat.disliked = true
        stat.liked = 0
        break
      case 'unlike':
        stat.liked = 0
        break
    }
    await db.trackStats.put(stat)
    await db.events.add({
      trackId: track.id,
      type,
      at: now,
      ratio,
      artistNames: track.artists.map((a) => a.name),
      genres: stat.manualGenres?.length ? stat.manualGenres : track.genres,
    })
  })
}

/** 根據已播放比例判斷是跳過還是聽完（中間區段不記錄，避免雜訊） */
export async function recordPlaybackEnd(track: Track, ratio: number, endedNaturally: boolean, seconds?: number): Promise<'complete' | 'skip' | null> {
  const type = endedNaturally || ratio >= COMPLETE_RATIO ? 'complete' : ratio < SKIP_RATIO ? 'skip' : null
  if (type) await recordEvent(track, type, ratio, seconds)
  return type
}

export async function toggleLike(track: Track): Promise<boolean> {
  const stat = await db.trackStats.get(track.id)
  const next = !stat?.liked
  await recordEvent(track, next ? 'like' : 'unlike')
  return next
}

/** 整張清單標記為喜歡（已喜歡的略過），讓匯入的歌單成為推薦依據；回傳新增數量 */
export async function likeAll(tracks: Track[]): Promise<number> {
  let added = 0
  for (const t of tracks) {
    if ((await db.trackStats.get(t.id))?.liked) continue
    await recordEvent(t, 'like')
    added += 1
  }
  return added
}

export async function setManualGenres(track: Track, genres: string[]): Promise<void> {
  const stat = (await db.trackStats.get(track.id)) || emptyStat(track)
  stat.manualGenres = genres
  await db.trackStats.put(stat)
}

export async function getStat(trackId: string): Promise<TrackStat | undefined> {
  return db.trackStats.get(trackId)
}

export async function likedTracks(): Promise<Track[]> {
  const rows = await db.trackStats.where('liked').equals(1).toArray()
  return rows.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).map((r) => r.track)
}

export async function recentTracks(limit = 30): Promise<Track[]> {
  const rows = await db.trackStats.orderBy('lastPlayedAt').reverse().limit(limit).toArray()
  return rows.filter((r) => r.lastPlayedAt > 0).map((r) => r.track)
}

export async function getTasteProfile(): Promise<TasteProfile> {
  return buildTasteProfile(await db.trackStats.toArray())
}

export async function personalize(tracks: Track[]): Promise<ScoredTrack[]> {
  const all = await db.trackStats.toArray()
  const profile = buildTasteProfile(all)
  return rankTracks(tracks, profile, new Map(all.map((s) => [s.trackId, s])))
}

export async function clearHistory(): Promise<void> {
  await db.transaction('rw', db.events, db.trackStats, async () => {
    await db.events.clear()
    await db.trackStats.clear()
  })
}
