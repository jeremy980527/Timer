import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Track } from '../src/api/types'
// @ts-expect-error 後端為純 JS，沒有型別宣告
import { parseSimilar } from '../server/similar.js'

const api = vi.hoisted(() => ({ similarTracks: vi.fn(), recommendCandidates: vi.fn() }))
vi.mock('../src/api/client', () => api)
const { db } = await import('../src/library/db')
const { likeAll } = await import('../src/library/preferences')
const { recommendForYou } = await import('../src/library/recommend')

const t = (id: string, artist = id): Track => ({ id, name: id, artists: [{ id: artist, name: artist }], album: '', coverUrl: '', durationMs: 0, genres: [] })
beforeEach(async () => {
  await db.trackStats.clear()
  api.recommendCandidates.mockResolvedValue([t('r1'), t('r2')])
  api.similarTracks.mockResolvedValue([])
})

it('recommends songs similar to liked ones, capped per artist, without liked songs', async () => {
  expect(await likeAll([t('seed')])).toBe(1)
  expect(await likeAll([t('seed')])).toBe(0)
  api.similarTracks.mockResolvedValue([t('seed'), ...['1', '2', '3', '4', '5'].map((n) => t(`a${n}`, 'A')), t('b')])
  const { items, seeds } = await recommendForYou(10)
  const ids = items.map((x) => x.track.id)
  expect(seeds.map((s) => s.id)).toEqual(['seed'])
  expect(ids).not.toContain('seed')
  expect(ids.filter((i) => i.startsWith('a'))).toHaveLength(3)
  expect(ids).toEqual(expect.arrayContaining(['b', 'r1']))
  expect(items[0].reasons[0]).toBe('因為你喜歡《seed》')
})

it('falls back to radio with no likes or when similar lookups fail', async () => {
  expect((await recommendForYou()).items.map((x) => x.track.id)).toEqual(['r1', 'r2'])
  await likeAll([t('seed')])
  api.similarTracks.mockRejectedValue(new Error('x'))
  expect((await recommendForYou()).items).toHaveLength(2)
})

it('reads related and artist tracks from a share page', () => {
  const opt = { trackName: 'S', relatedTracks: [{ track: { id: 1, name: 'R' } }], artistTracks: [{ track: { id: 2, name: 'A' } }] }
  const html = `<script>window._ROUTER_DATA = ${JSON.stringify({ loaderData: { track_page: { audioWithLyricsOption: opt } } })}</script>`
  const r = parseSimilar(html)
  expect([r.related[0].id, r.artist[0].id]).toEqual(['1', '2'])
})

it('uses the focus song as a seed and prefers songs not heard recently', async () => {
  const { recordEvent } = await import('../src/library/preferences')
  await recordEvent(t('heard'), 'play')
  api.similarTracks.mockResolvedValue([t('heard'), t('queued'), t('fresh')])
  const ids = (await recommendForYou(10, { focus: t('focus'), exclude: ['queued'], freshOnly: true })).items.map((x) => x.track.id)
  expect(api.similarTracks).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'focus' }))
  expect(ids).toContain('fresh')
  expect(ids).not.toContain('heard')
  expect(ids).not.toContain('queued')
})
