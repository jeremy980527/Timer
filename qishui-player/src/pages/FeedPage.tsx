/** 推薦頁：一首歌一個畫面，滾輪／上下鍵換歌 */
import { useEffect, useRef, useState } from 'react'
import { coverCandidates } from '../api/normalize'
import { Cover, ErrorBox, Spinner } from '../components/common'
import { Icon } from '../components/Icon'
import { LikeButton, Lyrics, PreviewNote } from '../components/Player'
import { useFeed } from '../player/feed'
import { usePlayer } from '../player/playerStore'
import { getOnlyFull, setOnlyFull } from '../player/preview'
import { toast } from '../uiStore'

const WHEEL_COOLDOWN_MS = 800

function OnlyFullToggle() {
  const [on, setOn] = useState(getOnlyFull)
  return (
    <label className="only-full small">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); setOnlyFull(e.target.checked) }} />
      只播完整歌曲（自動略過試聽片段）
    </label>
  )
}

export function FeedPage() {
  const active = usePlayer((s) => s.feed)
  const current = usePlayer((s) => s.current)
  const { loading, error, reasons, start, dislike } = useFeed()
  const lastWheel = useRef(0)

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      if (e.code === 'ArrowDown') void usePlayer.getState().next()
      else if (e.code === 'ArrowUp') void usePlayer.getState().prev()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  if (!active || !current) {
    return (
      <div className="feed-intro">
        <h1>推薦</h1>
        <p className="dim">一次一首，不喜歡就往下滑。你聽多久、有沒有按喜歡，都會影響接下來播什麼。</p>
        {loading ? <Spinner label="正在挑歌" /> : <button className="btn btn-primary" onClick={start}><Icon name="play" size={16} /> 開始推薦</button>}
        <OnlyFullToggle />
        {error && <ErrorBox message={error} onRetry={start} />}
      </div>
    )
  }

  return (
    <div
      className="feed"
      onWheel={(e) => {
        // 歌詞區保留自己的捲動；冷卻時間避免一次滑動連跳好幾首
        if ((e.target as HTMLElement).closest('.np-lyrics') || Math.abs(e.deltaY) < 20) return
        const now = Date.now()
        if (now - lastWheel.current < WHEEL_COOLDOWN_MS) return
        lastWheel.current = now
        void (e.deltaY > 0 ? usePlayer.getState().next() : usePlayer.getState().prev())
      }}
    >
      <div className="np-backdrop" style={{ backgroundImage: coverCandidates(current.coverUrl).map((u) => `url("${u}")`).join(', ') || undefined }} />
      <div className="feed-card" key={current.id}>
        <div className="feed-left">
          <Cover src={current.coverUrl} className="feed-cover" />
          <div className="feed-meta">
            <div>
              <div className="feed-title">{current.name}</div>
              <div className="np-artist">{current.artists.map((a) => a.name).join(' / ')}</div>
            </div>
            <div className="row">
              <button className="icon-btn" aria-label="不喜歡" title="不喜歡，換一首" onClick={() => { void dislike(); toast('會少推薦這類歌') }}>
                <Icon name="close" size={24} />
              </button>
              <LikeButton size={28} />
            </div>
          </div>
          {reasons[current.id] && <div className="feed-reason">{reasons[current.id]}</div>}
          <PreviewNote />
          <OnlyFullToggle />
        </div>
        <Lyrics active />
      </div>
      <button className="feed-next" onClick={() => usePlayer.getState().next()} aria-label="換下一首">
        <Icon name="down" size={22} /> 往下滑換一首
      </button>
      {error && <div className="feed-error small">{error}</div>}
    </div>
  )
}
