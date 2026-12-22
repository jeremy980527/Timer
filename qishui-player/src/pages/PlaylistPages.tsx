/** 線上歌單詳情頁 / 本地清單編輯頁 */
import { useState } from 'react'
import { fullPlaylist, similarTracks } from '../api/client'
import { Cover, Empty, ErrorBox, SectionTitle, Spinner } from '../components/common'
import { Icon } from '../components/Icon'
import { TrackList } from '../components/TrackList'
import { createPlaylist, deletePlaylist, getPlaylist, moveTrack, removeTrack, updatePlaylist } from '../library/playlists'
import { likeAll } from '../library/preferences'
import type { Track } from '../api/types'
import { usePlayer } from '../player/playerStore'
import { toast, useUI } from '../uiStore'
import { useAsync, usePlaylistsVersion } from '../utils/useAsync'

export function RemotePlaylistPage({ id }: { id: string }) {
  const { data, error, loading, reload } = useAsync(() => fullPlaylist(id), [id])
  const playList = usePlayer((s) => s.playList)
  const openAdd = useUI((s) => s.openAddToPlaylist)
  if (loading) return <div className="page"><Spinner label="載入歌單" /></div>
  if (error || !data) return <div className="page"><ErrorBox message={error || '載入失敗'} onRetry={reload} /></div>
  return (
    <div className="page">
      <div className="pl-header">
        <Cover src={data.coverUrl || data.tracks[0]?.coverUrl} className="pl-header-cover" />
        <div className="pl-header-info">
          <div className="dim small">歌單</div>
          <h1>{data.title || '歌單'}</h1>
          {data.description && <p className="dim clamp-2">{data.description}</p>}
          <div className="row gap">
            <button className="btn btn-primary" onClick={() => playList(data.tracks)} disabled={!data.tracks.length}>
              <Icon name="play" size={16} /> 播放全部
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                await createPlaylist(data.title || '匯入的歌單', data.description, data.tracks)
                window.dispatchEvent(new Event('playlists-changed'))
                toast('已複製為本地清單')
              }}
            >
              複製到本地
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                const n = await likeAll(data.tracks)
                toast(n ? `已把 ${n} 首加入我喜歡，推薦會參考這些歌` : '這些歌都已經是喜歡')
              }}
            >
              <Icon name="heart" size={16} /> 全部設為喜歡
            </button>
            <button className="btn btn-ghost" onClick={() => openAdd(data.tracks)}>
              <Icon name="plus" size={16} /> 加入清單
            </button>
          </div>
        </div>
      </div>
      {data.tracks.length ? <TrackList tracks={data.tracks} /> : <Empty title="歌單是空的" />}
    </div>
  )
}

export function SimilarPage({ track }: { track: Track }) {
  const { data, error, loading, reload } = useAsync(() => similarTracks(track), [track.id])
  const playList = usePlayer((s) => s.playList)
  return (
    <div className="page">
      <SectionTitle
        action={data?.length ? <button className="btn btn-primary small" onClick={() => playList(data)}><Icon name="play" size={14} /> 播放全部</button> : null}
      >
        與《{track.name}》相似的歌
      </SectionTitle>
      {loading ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : data?.length ? <TrackList tracks={data} /> : <Empty title="找不到相似歌曲" />}
    </div>
  )
}

export function LocalPlaylistPage({ id }: { id: number }) {
  const version = usePlaylistsVersion()
  const { data, loading, reload } = useAsync(() => getPlaylist(id), [id, version])
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const playList = usePlayer((s) => s.playList)
  const navigate = useUI((s) => s.navigate)

  if (loading && !data) return <div className="page"><Spinner /></div>
  if (!data) return <div className="page"><Empty title="清單不存在" /></div>

  const changed = () => {
    window.dispatchEvent(new Event('playlists-changed'))
    reload()
  }

  return (
    <div className="page">
      <div className="pl-header">
        <Cover src={data.tracks[0]?.coverUrl} className="pl-header-cover" />
        <div className="pl-header-info">
          <div className="dim small">本地清單 · {data.tracks.length} 首</div>
          {editing ? (
            <form
              className="edit-form"
              onSubmit={async (e) => {
                e.preventDefault()
                await updatePlaylist(id, { name: name.trim() || data.name, description: desc })
                setEditing(false)
                changed()
              }}
            >
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="清單名稱" autoFocus />
              <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="描述（選填）" />
              <div className="row gap">
                <button className="btn btn-primary small" type="submit">儲存</button>
                <button className="btn btn-ghost small" type="button" onClick={() => setEditing(false)}>取消</button>
              </div>
            </form>
          ) : (
            <>
              <h1>{data.name}</h1>
              {data.description && <p className="dim">{data.description}</p>}
            </>
          )}
          {!editing && (
            <div className="row gap">
              <button className="btn btn-primary" onClick={() => playList(data.tracks)} disabled={!data.tracks.length}>
                <Icon name="play" size={16} /> 播放全部
              </button>
              <button className="btn btn-ghost" onClick={() => { setName(data.name); setDesc(data.description); setEditing(true) }}>
                <Icon name="edit" size={16} /> 編輯
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  if (!confirm(`確定刪除「${data.name}」？此操作無法復原。`)) return
                  await deletePlaylist(id)
                  window.dispatchEvent(new Event('playlists-changed'))
                  toast('已刪除清單')
                  navigate({ name: 'library' })
                }}
              >
                <Icon name="trash" size={16} /> 刪除
              </button>
            </div>
          )}
        </div>
      </div>
      {data.tracks.length ? (
        <TrackList
          tracks={data.tracks}
          renderExtra={(t, i) => (
            <div className="row-actions">
              <button className="icon-btn" disabled={i === 0} onClick={async () => { await moveTrack(id, i, i - 1); changed() }} aria-label="上移">
                <Icon name="up" size={16} />
              </button>
              <button className="icon-btn" disabled={i === data.tracks.length - 1} onClick={async () => { await moveTrack(id, i, i + 1); changed() }} aria-label="下移">
                <Icon name="down" size={16} />
              </button>
              <button className="icon-btn" onClick={async () => { await removeTrack(id, t.id); changed(); toast('已移除') }} aria-label="從清單移除">
                <Icon name="trash" size={16} />
              </button>
            </div>
          )}
        />
      ) : (
        <Empty title="清單還是空的">在搜尋結果或推薦歌曲的「⋯」選單中選擇「加入播放清單」</Empty>
      )}
    </div>
  )
}
