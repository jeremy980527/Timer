/**
 * 喜好分析與個人化排序（純函式，不依賴資料庫，方便單元測試）
 *
 * 每首歌的「喜好權重」：
 *   w = (plays × 1 + completes × 1.5 + liked × 6 − 跳過強度 − 不喜歡 × 8) × 時間衰減
 *   時間衰減 = 0.5 ^ (距上次播放天數 / 半衰期 30 天)
 * 再把權重分攤給該曲的歌手與類型，得到歌手親和度、類型親和度（正規化到 0~1）。
 *
 * 候選歌曲排序分數：
 *   score = 0.45 × 歌手親和度 + 0.35 × 類型親和度 + 0.15 × 新鮮度 + 喜歡加成 − 跳過懲罰
 */
import type { Track } from '../api/types'
import type { TrackStat } from './db'

export interface AffinityEntry {
  name: string
  score: number // −1~1，最喜歡者為 1，負值代表常被跳過
  weight: number // 原始權重
  plays: number
}

export interface TasteProfile {
  genres: AffinityEntry[]
  artists: AffinityEntry[]
  totals: { plays: number; completes: number; skips: number; likes: number; skipRate: number }
}

const HALF_LIFE_DAYS = 30
const DAY = 86400000

export function trackWeight(stat: TrackStat, now = Date.now()): number {
  const base = stat.plays + stat.completes * 1.5 + stat.liked * 6 - (stat.skipPoints ?? stat.skips * 2) - (stat.disliked ? 8 : 0)
  const ageDays = stat.lastPlayedAt ? Math.max(0, (now - stat.lastPlayedAt) / DAY) : 0
  return base * 0.5 ** (ageDays / HALF_LIFE_DAYS)
}

export function genresOf(stat: Pick<TrackStat, 'manualGenres' | 'track'>): string[] {
  return stat.manualGenres?.length ? stat.manualGenres : stat.track.genres || []
}

function toEntries(map: Map<string, { weight: number; plays: number }>): AffinityEntry[] {
  const list = [...map.entries()].map(([name, v]) => ({ name, ...v }))
  const max = Math.max(0, ...list.map((e) => e.weight))
  // 負值以絕對值最大者正規化，讓少量的跳過不會被放大成強烈反感
  const scale = Math.max(max, 4, ...list.map((e) => -e.weight))
  return list
    .map((e) => ({ name: e.name, weight: e.weight, plays: e.plays, score: e.weight > 0 ? e.weight / max : e.weight / scale }))
    .sort((a, b) => b.weight - a.weight)
}

export function buildTasteProfile(stats: TrackStat[], now = Date.now()): TasteProfile {
  const genreMap = new Map<string, { weight: number; plays: number }>()
  const artistMap = new Map<string, { weight: number; plays: number }>()
  const totals = { plays: 0, completes: 0, skips: 0, likes: 0, skipRate: 0 }

  for (const stat of stats) {
    totals.plays += stat.plays
    totals.completes += stat.completes
    totals.skips += stat.skips
    totals.likes += stat.liked
    const w = trackWeight(stat, now)
    const genres = genresOf(stat)
    // 一首歌有多個類型/歌手時平均分攤，避免標籤多的歌被過度放大
    for (const g of genres) {
      const e = genreMap.get(g) || { weight: 0, plays: 0 }
      e.weight += w / genres.length
      e.plays += stat.plays
      genreMap.set(g, e)
    }
    const artists = stat.track.artists.map((a) => a.name).filter(Boolean)
    for (const a of artists) {
      const e = artistMap.get(a) || { weight: 0, plays: 0 }
      e.weight += w / artists.length
      e.plays += stat.plays
      artistMap.set(a, e)
    }
  }
  totals.skipRate = totals.plays ? totals.skips / totals.plays : 0
  return { genres: toEntries(genreMap), artists: toEntries(artistMap), totals }
}

export interface ScoredTrack {
  track: Track
  score: number
  reasons: string[]
}

export function scoreTrack(track: Track, profile: TasteProfile, stat?: TrackStat, now = Date.now()): ScoredTrack {
  const reasons: string[] = []
  const artistScores = track.artists.map((a) => profile.artists.find((e) => e.name === a.name)?.score ?? 0)
  const artistScore = artistScores.length ? Math.max(...artistScores) : 0
  const genres = stat ? genresOf(stat) : track.genres
  const genreScore = genres.length
    ? genres.reduce((sum, g) => sum + (profile.genres.find((e) => e.name === g)?.score ?? 0), 0) / genres.length
    : 0
  if (artistScore > 0.3) reasons.push('常聽歌手')
  if (genreScore > 0.4) reasons.push(`偏好類型：${genres.join('/')}`)

  // 新鮮度：沒聽過 = 1；剛聽過 → 0，7 天內線性回升
  let novelty = 1
  if (stat?.lastPlayedAt) novelty = Math.min(1, (now - stat.lastPlayedAt) / (7 * DAY))

  let bonus = 0
  let penalty = 0
  if (stat) {
    if (stat.liked) {
      bonus += 0.15
      reasons.push('已收藏')
    }
    const skipRate = stat.plays ? stat.skips / stat.plays : 0
    penalty = skipRate * 0.4 + (stat.skips >= 3 ? 0.2 : 0)
    if (penalty > 0.2) reasons.push('常跳過')
  }
  const score = 0.45 * artistScore + 0.35 * genreScore + 0.15 * novelty + bonus - penalty
  return { track, score, reasons }
}

/** 依喜好排序候選歌曲（分數相同時保持原順序） */
export function rankTracks(tracks: Track[], profile: TasteProfile, stats: Map<string, TrackStat>, now = Date.now()): ScoredTrack[] {
  return tracks
    .map((t, index) => ({ ...scoreTrack(t, profile, stats.get(t.id), now), index }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ index: _index, ...rest }) => rest)
}
