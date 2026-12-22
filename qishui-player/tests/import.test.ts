import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error 後端為純 JS，沒有型別宣告
import { expandShareUrl } from '../server/resolve.js'
import { fullPlaylist, resolveShare, songDetail } from '../src/api/client'

afterEach(() => vi.unstubAllGlobals())
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } })
const json = (data: unknown) => new Response(JSON.stringify({ code: 0, data }))

it('follows a playlist short link and rejects foreign hosts', async () => {
  const long = 'https://music.douyin.com/qishui/share/playlist?playlist_id=7096700219496368135'
  expect(await expandShareUrl('https://qishui.douyin.com/s/abc/', async () => redirect(long))).toBe(long)
  await expect(expandShareUrl('https://evil.example/', async () => redirect(long))).rejects.toThrow()
  await expect(expandShareUrl('https://qishui.douyin.com/s/abc/', async () => redirect('http://127.0.0.1/'))).rejects.toThrow()
})

it('resolves share text with a short link to a playlist', async () => {
  vi.stubGlobal('fetch', async () => json({ url: 'https://music.douyin.com/qishui/share/playlist?playlist_id=70967' }))
  expect(await resolveShare('我的歌單 https://qishui.douyin.com/s/abc/ 快聽')).toEqual({ kind: 'playlist', id: '70967' })
})

it('loads every playlist page and stops on a repeating cursor', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const cursor = new URL(url, 'http://x').searchParams.get('cursor') || ''
    calls.push(cursor)
    const id = cursor === '' ? '1' : '2'
    return json({ playlist: { id: 'p', title: 'P' }, media_resources: [{ track: { id, name: id } }], next_cursor: 'c' })
  })
  expect((await fullPlaylist('p')).tracks.map((t) => t.id)).toEqual(['1', '2'])
  expect(calls).toEqual(['', 'c', 'c'])
})

it('reads the cover and duration nested in the track_id response', async () => {
  vi.stubGlobal('fetch', async () => json({
    track_id: '501', name: 'Left Aloned', artists: [{ name: 'MIKS' }], album: { id: '9', name: 'A' }, audio_url: 'x', lyric: '',
    raw: { seo_track: { track: { id: '501', duration: 122000, album: { url_cover: { urls: ['https://p3-luna.douyinpic.com/img/'], uri: 'tos-cn/abc' } } } } },
  }))
  const { track } = await songDetail('501')
  expect(track).toMatchObject({ coverUrl: 'https://p3-luna.douyinpic.com/img/tos-cn/abc', durationMs: 122000, album: 'A' })
})

it('falls back to the share page cover', async () => {
  vi.stubGlobal('fetch', async (url: string) => json(url.startsWith('/similar') ? { cover_url: 'https://p3.douyinpic.com/c.jpg' } : { track_id: '502', name: 'S' }))
  expect((await songDetail('502')).track.coverUrl).toBe('https://p3.douyinpic.com/c.jpg')
})
