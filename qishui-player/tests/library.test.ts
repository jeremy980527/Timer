import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/library/db'
import { addTracks, createPlaylist, deletePlaylist, fillMissingCover, getPlaylist, listPlaylists, moveTrack, removeTrack, updatePlaylist } from '../src/library/playlists'
import { getTasteProfile, likedTracks, personalize, recordEvent, recordPlaybackEnd, setManualGenres, toggleLike } from '../src/library/preferences'
import type { Track } from '../src/api/types'

const t = (id: string, artist = 'A', genres = ['流行']): Track => ({ id, name: id, artists: [{ id: artist, name: artist }], album: '', coverUrl: '', durationMs: 1000, genres })

beforeEach(async () => {
  await Promise.all([db.playlists.clear(), db.events.clear(), db.trackStats.clear()])
})

describe('local playlists', () => {
  it('creates, edits, adds (deduped), reorders, removes and deletes', async () => {
    const id = await createPlaylist('  我的歌單 ', 'desc', [t('1'), t('1')])
    expect((await getPlaylist(id))!.tracks.map((x) => x.id)).toEqual(['1'])
    expect(await addTracks(id, [t('1'), t('2'), t('3')])).toBe(2)
    await moveTrack(id, 2, 0)
    expect((await getPlaylist(id))!.tracks.map((x) => x.id)).toEqual(['3', '1', '2'])
    await removeTrack(id, '1')
    await updatePlaylist(id, { name: '改名' })
    const pl = (await getPlaylist(id))!
    expect(pl.name).toBe('改名')
    expect(pl.tracks.map((x) => x.id)).toEqual(['3', '2'])
    await createPlaylist('')
    expect((await listPlaylists()).map((p) => p.name)).toContain('未命名清單')
    await deletePlaylist(id)
    expect(await getPlaylist(id)).toBeUndefined()
  })
})

describe('preferences', () => {
  it('records play/skip/complete/like and classifies playback end', async () => {
    const a = t('a', 'Rocker', ['搖滾'])
    await recordEvent(a, 'play')
    await recordPlaybackEnd(a, 0.95, false)
    await recordEvent(a, 'play')
    await recordPlaybackEnd(a, 0.1, false) // skip
    await recordEvent(a, 'play')
    await recordPlaybackEnd(a, 0.7, false) // 中段切歌：不記錄
    expect(await toggleLike(a)).toBe(true)
    const s = (await db.trackStats.get('a'))!
    expect(s).toMatchObject({ plays: 3, completes: 1, skips: 1, liked: 1 })
    expect((await likedTracks()).map((x) => x.id)).toEqual(['a'])
    expect(await db.events.count()).toBe(6)
  })

  it('manual genres override inferred ones in profile and ranking', async () => {
    const a = t('a', 'X', ['流行'])
    await recordEvent(a, 'play')
    await setManualGenres(a, ['古典'])
    const profile = await getTasteProfile()
    expect(profile.genres.map((g) => g.name)).toEqual(['古典'])
    const ranked = await personalize([t('n1', 'Y', ['流行']), t('n2', 'Z', ['古典'])])
    expect(ranked[0].track.id).toBe('n2')
  })
})

it('fills a missing cover in saved playlists without replacing existing ones', async () => {
  const id = await createPlaylist('p', '', [t('1'), { ...t('2'), coverUrl: 'old' }])
  await fillMissingCover({ ...t('1'), coverUrl: 'new' })
  await fillMissingCover({ ...t('2'), coverUrl: 'new' })
  expect((await getPlaylist(id))!.tracks.map((x) => x.coverUrl)).toEqual(['new', 'old'])
})
