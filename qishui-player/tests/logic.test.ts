import { describe, expect, it } from 'vitest'
import { findActiveLine, parseLyrics } from '../src/player/lyrics'
import { extractUrl, parseShareLocally } from '../src/api/shareLink'
import { inferGenres } from '../src/library/genre'
import { fixCoverUrl, normalizeTrack, normalizeTracks } from '../src/api/normalize'
import { buildTasteProfile, rankTracks, scoreTrack } from '../src/library/scoring'
import type { Track } from '../src/api/types'
import type { TrackStat } from '../src/library/db'

describe('lyrics', () => {
  it('parses LRC with multiple tags and metadata', () => {
    const lines = parseLyrics('[ti:Song]\n[00:01.50]第一句\n[00:10.00][00:30.00]副歌\n[00:05.2]第二句')
    expect(lines.map((l) => [l.timeMs, l.text])).toEqual([
      [1500, '第一句'],
      [5200, '第二句'],
      [10000, '副歌'],
      [30000, '副歌'],
    ])
  })
  it('parses KRC-like word timing', () => {
    const lines = parseLyrics('[1000,2000]<0,500,0>你<500,500,0>好\n[3000,1000]<0,300,0>嗨')
    expect(lines).toEqual([{ timeMs: 1000, text: '你好' }, { timeMs: 3000, text: '嗨' }])
  })
  it('parses JSON sentences', () => {
    const lines = parseLyrics(JSON.stringify([{ startMs: 200, words: [{ text: 'a' }, { text: 'b' }] }]))
    expect(lines).toEqual([{ timeMs: 200, text: 'ab' }])
  })
  it('keeps plain text lyrics untimed', () => {
    expect(parseLyrics('line1\nline2').every((l) => l.timeMs === -1)).toBe(true)
  })
  it('finds active line by binary search', () => {
    const lines = parseLyrics('[00:01.00]a\n[00:02.00]b\n[00:03.00]c')
    expect(findActiveLine(lines, 500)).toBe(-1)
    expect(findActiveLine(lines, 2000)).toBe(1)
    expect(findActiveLine(lines, 99999)).toBe(2)
  })
})

describe('share link', () => {
  it('extracts url from share text', () => {
    expect(extractUrl('我在汽水音樂聽《夏夜》https://qishui.douyin.com/s/iAbCd12/ 複製此連結')).toBe('https://qishui.douyin.com/s/iAbCd12/')
  })
  it('parses long links and raw ids locally', () => {
    expect(parseShareLocally('https://music.douyin.com/qishui/share/track?track_id=7079108541549643812&x=1')).toEqual({ kind: 'track', id: '7079108541549643812' })
    expect(parseShareLocally('https://music.douyin.com/qishui/share/playlist?playlist_id=7096700219496368135')).toEqual({ kind: 'playlist', id: '7096700219496368135' })
    expect(parseShareLocally('7079108541549643812')).toEqual({ kind: 'track', id: '7079108541549643812' })
    expect(parseShareLocally('看看 https://qishui.douyin.com/s/abc/').kind).toBe('unknown')
  })
})

describe('genre inference', () => {
  it('uses raw tags first', () => {
    expect(inferGenres({ raw: { tags: [{ name: 'Rock' }] }, name: 'x' })).toContain('搖滾')
  })
  it('falls back to keywords and script detection', () => {
    expect(inferGenres({ name: 'Summer (DJ Remix)' })).toEqual(expect.arrayContaining(['電子', '歐美']))
    expect(inferGenres({ name: '桜の約束' })).toContain('日韓')
    expect(inferGenres({ name: '夏夜的風' })).toContain('華語')
    expect(inferGenres({ name: 'Nocturne Op. 9' })).toContain('古典')
  })
})

describe('normalize', () => {
  it('normalizes qishui-api track shape', () => {
    const t = normalizeTrack({ id: '1', name: 'Song', duration: 1000, album: { name: 'A', cover_url: 'https://p3.douyinpic.com/img/x~tplv-abc' }, artists: [{ id: '9', name: '歌手' }] })
    expect(t).toMatchObject({ id: '1', name: 'Song', album: 'A', durationMs: 1000, artists: [{ id: '9', name: '歌手' }] })
    expect(t!.coverUrl).toBe('https://p3.douyinpic.com/img/x~tplv-abc:300:300.jpg')
  })
  it('unwraps feed items and dedupes', () => {
    const list = normalizeTracks([{ track: { id: '1', name: 'a' } }, { id: '1', name: 'a' }, { id: '2', name: 'b' }, null])
    expect(list.map((t) => t.id)).toEqual(['1', '2'])
  })
  it('keeps data urls untouched', () => {
    expect(fixCoverUrl('data:image/png;base64,xx')).toBe('data:image/png;base64,xx')
  })
})

const mk = (id: string, artist: string, genres: string[]): Track => ({ id, name: id, artists: [{ id: artist, name: artist }], album: '', coverUrl: '', durationMs: 0, genres })
const stat = (track: Track, p: Partial<TrackStat>): TrackStat => ({ trackId: track.id, track, plays: 0, completes: 0, skips: 0, liked: 0, lastPlayedAt: 0, ...p })

describe('taste scoring', () => {
  const now = Date.UTC(2026, 0, 1)
  const day = 86400000
  const rockA = mk('r1', 'RockBand', ['搖滾'])
  const popB = mk('p1', 'PopStar', ['流行'])
  const stats = [
    stat(rockA, { plays: 10, completes: 9, liked: 1, lastPlayedAt: now - day }),
    stat(popB, { plays: 6, skips: 5, lastPlayedAt: now - day }),
  ]

  it('weights likes/completes up and skips down', () => {
    const profile = buildTasteProfile(stats, now)
    expect(profile.genres[0].name).toBe('搖滾')
    expect(profile.artists[0].name).toBe('RockBand')
    expect(profile.artists[0].score).toBe(1)
    expect(profile.totals).toMatchObject({ plays: 16, skips: 5, likes: 1 })
  })

  it('decays old activity', () => {
    const fresh = buildTasteProfile([stat(rockA, { plays: 5, lastPlayedAt: now })], now)
    const old = buildTasteProfile([stat(rockA, { plays: 5, lastPlayedAt: now - 60 * day })], now)
    expect(old.genres[0].weight).toBeCloseTo(fresh.genres[0].weight / 4, 5)
  })

  it('ranks preferred artist/genre first and penalises skipped tracks', () => {
    const profile = buildTasteProfile(stats, now)
    const candidates = [mk('n1', 'Unknown', ['古典']), popB, mk('n2', 'RockBand', ['搖滾'])]
    const ranked = rankTracks(candidates, profile, new Map(stats.map((s) => [s.trackId, s])), now)
    expect(ranked[0].track.id).toBe('n2')
    expect(ranked[ranked.length - 1].track.id).toBe('p1')
    expect(scoreTrack(popB, profile, stats[1], now).reasons).toContain('常跳過')
  })
})

import { coverCandidates } from '../src/api/normalize'
describe('cover candidates', () => {
  it('adds image template suffixes to bare douyinpic paths', () => {
    const c = coverCandidates('https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/abc')
    expect(c[0]).toBe('https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/abc~c5_300x300.jpg')
    expect(c[c.length - 1]).toBe('https://p3-luna.douyinpic.com/img/tos-cn-v-2774c002/abc')
  })
  it('keeps complete urls as-is', () => {
    expect(coverCandidates('https://x.douyinpic.com/a~c5_300x300.jpg')).toEqual(['https://x.douyinpic.com/a~c5_300x300.jpg'])
    expect(coverCandidates('')).toEqual([])
  })
})

import { isPreview } from '../src/player/preview'
it('detects preview clips only when the full length is known', () => {
  expect(isPreview(147000, 60)).toBe(true)
  expect(isPreview(122000, 121.8)).toBe(false)
  expect(isPreview(0, 60)).toBe(false)
  expect(isPreview(147000, NaN)).toBe(false)
})

import { FeedbackGuard, FEEDBACK_HOLD_MS } from '../src/audio/feedbackGuard'
describe('feedback guard', () => {
  it('trips only after the level stays pinned, and recovers from brief peaks', () => {
    const g = new FeedbackGuard()
    for (let t = 100; t < FEEDBACK_HOLD_MS; t += 100) expect(g.push(1, 100)).toBe(false)
    expect(g.push(1, 100)).toBe(true)
    const g2 = new FeedbackGuard()
    for (let i = 0; i < 100; i += 1) {
      expect(g2.push(1, 100)).toBe(false) // 短暫爆音
      expect(g2.push(0.4, 900)).toBe(false) // 隨即回落
    }
  })
})
