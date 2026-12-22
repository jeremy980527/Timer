/** 搜尋頁：歌曲 / 歌單 */
import { useEffect, useState } from 'react'
import { search, searchPlaylists } from '../api/client'
import type { PlaylistSummary, Track } from '../api/types'
import { Empty, ErrorBox, Spinner } from '../components/common'
import { Icon } from '../components/Icon'
import { TrackList } from '../components/TrackList'
import { usePlayer } from '../player/playerStore'
import { useUI } from '../uiStore'
import { PlaylistGrid } from './HomePage'

const HISTORY_KEY = 'qishui-player:search-history'

export function SearchPage({ initial = '' }: { initial?: string }) {
  const [q, setQ] = useState(initial)
  const [tab, setTab] = useState<'tracks' | 'playlists'>('tracks')
  const [result, setResult] = useState<{ tracks: Track[]; playlists: PlaylistSummary[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>(() => JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'))
  const navigate = useUI((s) => s.navigate)
  const openAdd = useUI((s) => s.openAddToPlaylist)
  const playList = usePlayer((s) => s.playList)

  const run = async (keyword: string) => {
    const kw = keyword.trim()
    if (!kw) return
    setLoading(true)
    setError(null)
    const nextHistory = [kw, ...history.filter((h) => h !== kw)].slice(0, 12)
    setHistory(nextHistory)
    localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory))
    try {
      const res = await search(kw)
      // 混合搜尋沒有歌單時，再單獨查一次歌單
      if (!res.playlists.length) res.playlists = await searchPlaylists(kw).catch(() => [])
      setResult(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (initial) void run(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])

  return (
    <div className="page">
      <form className="search-bar" onSubmit={(e) => { e.preventDefault(); void run(q) }}>
        <Icon name="search" className="dim" />
        <input autoFocus className="search-input" placeholder="搜尋歌曲、歌手、歌單" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="清除">
            <Icon name="close" size={16} />
          </button>
        )}
      </form>

      {!result && !loading && history.length > 0 && (
        <div className="history">
          <div className="dim small">搜尋紀錄</div>
          <div className="chips">
            {history.map((h) => (
              <button key={h} className="chip" onClick={() => { setQ(h); void run(h) }}>
                {h}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading && <Spinner label="搜尋中" />}
      {error && <ErrorBox message={error} onRetry={() => run(q)} />}

      {result && !loading && (
        <>
          <div className="tabs">
            <button className={`tab ${tab === 'tracks' ? 'on' : ''}`} onClick={() => setTab('tracks')}>
              歌曲 {result.tracks.length}
            </button>
            <button className={`tab ${tab === 'playlists' ? 'on' : ''}`} onClick={() => setTab('playlists')}>
              歌單 {result.playlists.length}
            </button>
            {tab === 'tracks' && result.tracks.length > 0 && (
              <div className="tabs-actions">
                <button className="btn btn-ghost small" onClick={() => openAdd(result.tracks)}>
                  <Icon name="plus" size={14} /> 全部加入清單
                </button>
                <button className="btn btn-primary small" onClick={() => playList(result.tracks)}>
                  <Icon name="play" size={14} /> 播放全部
                </button>
              </div>
            )}
          </div>
          {tab === 'tracks' ? (
            result.tracks.length ? <TrackList tracks={result.tracks} /> : <Empty title="找不到相關歌曲" />
          ) : (
            <PlaylistGrid items={result.playlists} onOpen={(p) => navigate({ name: 'playlist', id: p.id })} />
          )}
        </>
      )}
    </div>
  )
}
