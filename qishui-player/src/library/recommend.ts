/**
 * 「為你推薦」：先決定去哪裡找歌（候選），再依喜好排序。
 *
 * 候選來源：從收藏／常聽的歌挑幾首當「種子」，找它們的相似歌與同歌手的歌；
 * 另混入少量公開電台的歌，避免越推越窄。還沒有任何喜好時只用電台。
 */
import { recommendCandidates, similarTracks } from '../api/client'
import type { Track } from '../api/types'
import { db, type TrackStat } from './db'
import { personalize } from './preferences'
import { trackWeight, type ScoredTrack } from './scoring'

const SEEDS = 3
const MAX_PER_ARTIST = 3
const RADIO_SHARE = 0.2

/** 從權重最高的 20 首隨機挑種子，所以每次「換一批」結果會不同 */
export function pickSeeds(stats: TrackStat[], random: () => number = Math.random): Track[] {
  return stats
    .filter((s) => (s.liked || s.completes > 0) && trackWeight(s) > 0)
    .sort((a, b) => trackWeight(b) - trackWeight(a))
    .slice(0, 20)
    .map((s) => ({ track: s.track, key: random() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, SEEDS)
    .map((x) => x.track)
}

function limitArtists(list: ScoredTrack[]): ScoredTrack[] {
  const count = new Map<string, number>()
  return list.filter(({ track }) => {
    const artist = track.artists[0]?.name || track.id
    count.set(artist, (count.get(artist) || 0) + 1)
    return count.get(artist)! <= MAX_PER_ARTIST
  })
}

export async function recommendForYou(size = 20): Promise<{ items: ScoredTrack[]; seeds: Track[] }> {
  const stats = await db.trackStats.toArray()
  const seeds = pickSeeds(stats)
  const [similar, radio] = await Promise.all([
    Promise.allSettled(seeds.map((s) => similarTracks(s))),
    recommendCandidates(size).catch((e: Error) => e),
  ])

  // 已收藏的不用再推薦；常跳過的也排除
  const skip = new Set(stats.filter((s) => s.liked || s.skips >= 3).map((s) => s.trackId))
  seeds.forEach((s) => skip.add(s.id))
  const because = new Map<string, string>()
  const pool: Track[] = []
  similar.forEach((r, i) => {
    if (r.status !== 'fulfilled') return
    for (const t of r.value) {
      if (skip.has(t.id) || because.has(t.id)) continue
      because.set(t.id, `因為你喜歡《${seeds[i].name}》`)
      pool.push(t)
    }
  })

  const radioTracks = radio instanceof Error ? [] : radio.filter((t) => !skip.has(t.id) && !because.has(t.id))
  if (!pool.length) {
    if (radio instanceof Error) throw radio
    return { items: (await personalize(radioTracks)).slice(0, size), seeds: [] }
  }
  const main = limitArtists(await personalize(pool))
    .slice(0, Math.ceil(size * (1 - RADIO_SHARE)))
    .map((x) => ({ ...x, reasons: [because.get(x.track.id)!, ...x.reasons] }))
  const explore = (await personalize(radioTracks)).slice(0, Math.floor(size * RADIO_SHARE)).map((x) => ({ ...x, reasons: ['換換口味'] }))
  // 每 4 首相似歌後面插 1 首探索
  const items: ScoredTrack[] = []
  main.forEach((x, i) => {
    items.push(x)
    if (i % 4 === 3 && explore.length) items.push(explore.shift()!)
  })
  return { items: items.concat(explore), seeds }
}
