/** 發現頁：分享連結解析、個人化推薦、推薦歌單、最近播放 */
import { useState } from 'react'
import { playlistDetail, recommendCandidates, recommendPlaylists, resolveShare, songDetail } from '../api/client'
import type { PlaylistSummary } from '../api/types'
import { Cover, Empty, ErrorBox, SectionTitle, Spinner } from '../components/common'
import { Icon } from '../components/Icon'
import { TrackList } from '../components/TrackList'
import { personalize, recentTracks } from '../library/preferences'
import { usePlayer } from '../player/playerStore'
import { toast, useUI } from '../uiStore'
import { useAsync } from '../utils/useAsync'

function greeting() {
  const h = new Date().getHours()
  return h < 5 ? '夜深了' : h < 11 ? '早安' : h < 14 ? '午安' : h < 18 ? '下午好' : '晚上好'
}

export function HomePage() {
  const navigate = useUI((s) => s.navigate)
  const playList = usePlayer((s) => s.playList)

  // 推薦：電台歌曲（失敗時改用推薦歌單內的歌）→ 依本地喜好重新排序
  const forYou = useAsync(async () => {
    const tracks = await recommendCandidates(20)
    return personalize(tracks)
  }, [])
  const playlists = useAsync(() => recommendPlaylists(12), [])
  const recent = useAsync(() => recentTracks(10), [])

  return (
    <div className="page">
      <header className="hero">
        <div>
          <div className="hero-hi">{greeting()} 👋</div>
          <h1>今天想聽點什麼？</h1>
        </div>
      </header>

      <ShareLinkBox />

      <SectionTitle
        action={
          <div className="row gap">
            {forYou.data?.length ? (
              <button className="btn btn-primary small" onClick={() => playList(forYou.data!.map((x) => x.track))}>
                <Icon name="play" size={14} /> 全部播放
              </button>
            ) : null}
            <button className="icon-btn" onClick={forYou.reload} aria-label="換一批">
              <Icon name="refresh" size={18} />
            </button>
          </div>
        }
      >
        為你推薦 <span className="dim small">依你的聆聽喜好排序</span>
      </SectionTitle>
      {forYou.loading ? (
        <Spinner />
      ) : forYou.error ? (
        <ErrorBox message={forYou.error} onRetry={forYou.reload} />
      ) : (
        <TrackList
          tracks={(forYou.data || []).slice(0, 10).map((x) => x.track)}
          notes={Object.fromEntries((forYou.data || []).filter((x) => x.reasons.length).map((x) => [x.track.id, x.reasons[0]]))}
        />
      )}

      <SectionTitle>推薦歌單</SectionTitle>
      {playlists.loading ? (
        <Spinner />
      ) : playlists.error ? (
        <ErrorBox message={playlists.error} onRetry={playlists.reload} />
      ) : (
        <PlaylistGrid items={playlists.data || []} onOpen={(p) => navigate({ name: 'playlist', id: p.id })} />
      )}

      {recent.data && recent.data.length > 0 && (
        <>
          <SectionTitle>最近播放</SectionTitle>
          <TrackList tracks={recent.data} />
        </>
      )}
    </div>
  )
}

export function PlaylistGrid({ items, onOpen }: { items: PlaylistSummary[]; onOpen: (p: PlaylistSummary) => void }) {
  if (!items.length) return <Empty title="沒有歌單" />
  return (
    <div className="card-grid">
      {items.map((p) => (
        <button key={p.id} className="pl-card" onClick={() => onOpen(p)}>
          <div className="pl-cover-wrap">
            <Cover src={p.coverUrl} className="pl-cover" />
            <span className="pl-play">
              <Icon name="play" size={18} />
            </span>
          </div>
          <div className="pl-title">{p.title}</div>
          {p.trackCount != null && <div className="dim small">{p.trackCount} 首</div>}
        </button>
      ))}
    </div>
  )
}

/** 貼上汽水分享連結（或整段分享文案）→ 解析並播放 / 開啟歌單 */
function ShareLinkBox() {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useUI((s) => s.navigate)
  const playTrack = usePlayer((s) => s.playTrack)

  const submit = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      const target = await resolveShare(text)
      if (target.kind === 'track') {
        const detail = await songDetail(target.id)
        await playTrack(detail.track)
        toast(`開始播放《${detail.track.name}》`)
      } else if (target.kind === 'playlist') {
        await playlistDetail(target.id) // 先驗證可讀取
        navigate({ name: 'playlist', id: target.id })
      } else {
        toast('無法辨識這個連結')
      }
      setText('')
    } catch (error) {
      toast(`解析失敗：${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="share-box" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Icon name="link" size={18} className="dim" />
      <input className="share-input" placeholder="貼上汽水音樂分享連結或分享文字，直接播放" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn btn-primary small" disabled={busy || !text.trim()}>
        {busy ? '解析中…' : '解析'}
      </button>
    </form>
  )
}
