/** 歌曲清單（搜尋結果、歌單、本地清單共用） */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Track } from '../api/types'
import { GENRES } from '../library/genre'
import { setManualGenres, toggleLike, getStat } from '../library/preferences'
import { usePlayer } from '../player/playerStore'
import { toast, useUI } from '../uiStore'
import { Cover, formatTime } from './common'
import { Icon } from './Icon'

interface Props {
  tracks: Track[]
  /** 額外的列動作（例如本地清單的刪除/排序） */
  renderExtra?: (track: Track, index: number) => ReactNode
  /** 每列的附註（例如推薦理由） */
  notes?: Record<string, string>
}

export function TrackList({ tracks, renderExtra, notes }: Props) {
  const currentId = usePlayer((s) => s.current?.id)
  const playing = usePlayer((s) => s.playing)
  const playList = usePlayer((s) => s.playList)

  return (
    <div className="track-list" role="list">
      {tracks.map((t, i) => (
        <div
          key={`${t.id}-${i}`}
          role="listitem"
          className={`track-row ${currentId === t.id ? 'active' : ''}`}
          onDoubleClick={() => playList(tracks, i)}
        >
          <button className="track-index" onClick={() => playList(tracks, i)} aria-label={`播放 ${t.name}`}>
            {currentId === t.id && playing ? <span className="eq-bars"><i /><i /><i /></span> : <span className="num">{i + 1}</span>}
            <Icon name="play" size={16} className="hover-play" />
          </button>
          <Cover src={t.coverUrl} size={44} />
          <div className="track-meta" onClick={() => playList(tracks, i)}>
            <div className="track-name">{t.name}</div>
            <div className="track-sub">
              {t.artists.map((a) => a.name).join(' / ') || '未知歌手'}
              {t.album && <span className="dim"> · {t.album}</span>}
              {notes?.[t.id] && <span className="note-chip">{notes[t.id]}</span>}
            </div>
          </div>
          <div className="track-duration">{t.durationMs ? formatTime(t.durationMs / 1000) : ''}</div>
          {renderExtra?.(t, i)}
          <TrackMenu track={t} />
        </div>
      ))}
    </div>
  )
}

/** 每首歌的「更多」選單：下一首播放、加入清單、收藏、標記類型 */
export function TrackMenu({ track }: { track: Track }) {
  const [open, setOpen] = useState(false)
  const [showGenres, setShowGenres] = useState(false)
  const [liked, setLiked] = useState(false)
  const [manual, setManual] = useState<string[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const enqueue = usePlayer((s) => s.enqueue)
  const openAdd = useUI((s) => s.openAddToPlaylist)
  const navigate = useUI((s) => s.navigate)

  useEffect(() => {
    if (!open) return
    void getStat(track.id).then((s) => {
      setLiked(Boolean(s?.liked))
      setManual(s?.manualGenres || [])
    })
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open, track.id])

  const genres = manual.length ? manual : track.genres

  return (
    <div className="menu-anchor" ref={ref}>
      <button className="icon-btn" aria-label="更多" onClick={() => { setOpen(!open); setShowGenres(false) }}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="menu">
          {!showGenres ? (
            <>
              <button onClick={() => { enqueue([track], true); toast('已加入下一首播放'); setOpen(false) }}>
                <Icon name="queue" size={16} /> 下一首播放
              </button>
              <button onClick={() => { setOpen(false); navigate({ name: 'similar', track }) }}>
                <Icon name="sparkle" size={16} /> 找相似歌曲
              </button>
              <button onClick={() => { openAdd([track]); setOpen(false) }}>
                <Icon name="plus" size={16} /> 加入播放清單
              </button>
              <button onClick={async () => { const v = await toggleLike(track); setLiked(v); toast(v ? '已加入我喜歡' : '已取消喜歡'); setOpen(false) }}>
                <Icon name="heart" size={16} /> {liked ? '取消喜歡' : '喜歡'}
              </button>
              <button onClick={() => setShowGenres(true)}>
                <Icon name="edit" size={16} /> 標記類型 <span className="dim small">{genres.join('、')}</span>
              </button>
            </>
          ) : (
            <div className="genre-picker">
              <div className="small dim">選擇此歌曲的類型（影響推薦）</div>
              <div className="chips">
                {GENRES.map((g) => (
                  <button
                    key={g}
                    className={`chip ${genres.includes(g) ? 'on' : ''}`}
                    onClick={async () => {
                      const next = genres.includes(g) ? genres.filter((x) => x !== g) : [...genres, g]
                      setManual(next)
                      await setManualGenres(track, next)
                    }}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
