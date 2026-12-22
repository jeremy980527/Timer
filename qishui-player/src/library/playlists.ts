/**
 * 本地播放清單 CRUD
 */
import type { Track } from '../api/types'
import { db, type LocalPlaylist } from './db'

export async function listPlaylists(): Promise<LocalPlaylist[]> {
  return db.playlists.orderBy('updatedAt').reverse().toArray()
}

export async function getPlaylist(id: number): Promise<LocalPlaylist | undefined> {
  return db.playlists.get(id)
}

export async function createPlaylist(name: string, description = '', tracks: Track[] = []): Promise<number> {
  const now = Date.now()
  const trimmed = name.trim() || '未命名清單'
  return db.playlists.add({ name: trimmed, description, tracks: dedupe(tracks), createdAt: now, updatedAt: now })
}

export async function updatePlaylist(id: number, patch: Partial<Pick<LocalPlaylist, 'name' | 'description'>>): Promise<void> {
  await db.playlists.update(id, { ...patch, updatedAt: Date.now() })
}

export async function deletePlaylist(id: number): Promise<void> {
  await db.playlists.delete(id)
}

/** 加入歌曲（已存在則略過），回傳實際新增的數量 */
export async function addTracks(id: number, tracks: Track[]): Promise<number> {
  return db.transaction('rw', db.playlists, async () => {
    const pl = await db.playlists.get(id)
    if (!pl) throw new Error('清單不存在')
    const existing = new Set(pl.tracks.map((t) => t.id))
    const fresh = dedupe(tracks).filter((t) => !existing.has(t.id))
    if (fresh.length) await db.playlists.update(id, { tracks: [...pl.tracks, ...fresh], updatedAt: Date.now() })
    return fresh.length
  })
}

export async function removeTrack(id: number, trackId: string): Promise<void> {
  await db.transaction('rw', db.playlists, async () => {
    const pl = await db.playlists.get(id)
    if (!pl) return
    await db.playlists.update(id, { tracks: pl.tracks.filter((t) => t.id !== trackId), updatedAt: Date.now() })
  })
}

/** 拖曳排序：把 from 位置的歌移到 to */
export async function moveTrack(id: number, from: number, to: number): Promise<void> {
  await db.transaction('rw', db.playlists, async () => {
    const pl = await db.playlists.get(id)
    if (!pl) return
    const tracks = [...pl.tracks]
    const [item] = tracks.splice(from, 1)
    if (!item) return
    tracks.splice(Math.max(0, Math.min(tracks.length, to)), 0, item)
    await db.playlists.update(id, { tracks, updatedAt: Date.now() })
  })
}

/** 歌曲快照存入時沒有封面的話，之後取得封面時補回所有清單（不影響清單排序） */
export async function fillMissingCover(track: Track): Promise<void> {
  if (!track.coverUrl) return
  const lacks = (t: Track) => t.id === track.id && !t.coverUrl
  await db.playlists
    .filter((p) => p.tracks.some(lacks))
    .modify((p) => {
      p.tracks = p.tracks.map((t) => (lacks(t) ? { ...t, coverUrl: track.coverUrl } : t))
    })
}

function dedupe(tracks: Track[]): Track[] {
  const seen = new Set<string>()
  return tracks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)))
}
