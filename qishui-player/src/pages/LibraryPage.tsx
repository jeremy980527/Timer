/** 我的音樂：本地清單、我喜歡、官方歌單/收藏（登入後） */
import { useState } from 'react'
import { useAuth } from '../auth/authStore'
import { Cover, Empty, SectionTitle } from '../components/common'
import { Icon } from '../components/Icon'
import { TrackList } from '../components/TrackList'
import { createPlaylist, listPlaylists } from '../library/playlists'
import { likedTracks } from '../library/preferences'
import { usePlayer } from '../player/playerStore'
import { useUI } from '../uiStore'
import { useAsync, usePlaylistsVersion } from '../utils/useAsync'
import { PlaylistGrid } from './HomePage'

export function LibraryPage() {
  const version = usePlaylistsVersion()
  const lists = useAsync(() => listPlaylists(), [version])
  const liked = useAsync(() => likedTracks(), [version])
  const navigate = useUI((s) => s.navigate)
  const playList = usePlayer((s) => s.playList)
  const { profile, myPlaylists, myCollection } = useAuth()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [tab, setTab] = useState<'local' | 'liked' | 'official'>('local')

  return (
    <div className="page">
      <h1 className="page-title">我的音樂</h1>
      <div className="tabs">
        <button className={`tab ${tab === 'local' ? 'on' : ''}`} onClick={() => setTab('local')}>本地清單</button>
        <button className={`tab ${tab === 'liked' ? 'on' : ''}`} onClick={() => setTab('liked')}>我喜歡 {liked.data?.length ?? ''}</button>
        <button className={`tab ${tab === 'official' ? 'on' : ''}`} onClick={() => setTab('official')}>官方歌單</button>
      </div>

      {tab === 'local' && (
        <>
          <div className="local-lists">
            <button className="local-list new" onClick={() => setCreating(true)}>
              <span className="local-list-icon"><Icon name="plus" size={28} /></span>
              <span>新建清單</span>
            </button>
            {(lists.data || []).map((l) => (
              <button key={l.id} className="local-list" onClick={() => navigate({ name: 'local', id: l.id! })}>
                <Cover src={l.tracks[0]?.coverUrl} className="local-list-cover" />
                <span className="local-list-name">{l.name}</span>
                <span className="dim small">{l.tracks.length} 首</span>
              </button>
            ))}
          </div>
          {creating && (
            <form
              className="new-list inline"
              onSubmit={async (e) => {
                e.preventDefault()
                const id = await createPlaylist(name)
                setName('')
                setCreating(false)
                window.dispatchEvent(new Event('playlists-changed'))
                navigate({ name: 'local', id })
              }}
            >
              <input className="input" autoFocus placeholder="清單名稱" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-primary" type="submit">建立</button>
              <button className="btn btn-ghost" type="button" onClick={() => setCreating(false)}>取消</button>
            </form>
          )}
        </>
      )}

      {tab === 'liked' &&
        (liked.data?.length ? (
          <>
            <SectionTitle action={<button className="btn btn-primary small" onClick={() => playList(liked.data!)}><Icon name="play" size={14} /> 播放全部</button>}>
              我喜歡的音樂
            </SectionTitle>
            <TrackList tracks={liked.data} />
          </>
        ) : (
          <Empty title="還沒有喜歡的歌">點擊播放列的 ♥ 即可收藏</Empty>
        ))}

      {tab === 'official' &&
        (profile ? (
          <>
            <SectionTitle>{profile.nickname} 的歌單</SectionTitle>
            <PlaylistGrid items={myPlaylists} onOpen={(p) => navigate({ name: 'playlist', id: p.id })} />
            {myCollection.length > 0 && (
              <>
                <SectionTitle>官方收藏</SectionTitle>
                <TrackList tracks={myCollection} />
              </>
            )}
          </>
        ) : (
          <Empty title="登入後可查看官方歌單與收藏">
            <button className="btn btn-primary" onClick={() => navigate({ name: 'account' })}>前往掃碼登入</button>
          </Empty>
        ))}
    </div>
  )
}
