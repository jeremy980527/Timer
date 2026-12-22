/** 底部播放列、全螢幕播放頁、歌詞、頻譜、播放佇列 */
import { useEffect, useRef, useState } from 'react'
import { coverCandidates } from '../api/normalize'
import { engine } from '../audio/AudioEngine'
import { EFFECT_MAP } from '../audio/effects'
import { useSound } from '../audio/soundStore'
import { getStat, toggleLike } from '../library/preferences'
import { findActiveLine } from '../player/lyrics'
import { isPreview } from '../player/preview'
import { emitSignal, usePlayer, type PlayMode } from '../player/playerStore'
import { toast, useUI } from '../uiStore'
import { Cover, formatTime } from './common'
import { Icon } from './Icon'
import { SoundPanel } from './SoundPanel'

const MODE_LABEL: Record<PlayMode, string> = { sequence: '列表循環', repeatOne: '單曲循環', shuffle: '隨機播放' }

/* ------------------------------------------------------------ 共用控制 */

function useLiked(trackId?: string) {
  const [liked, setLiked] = useState(false)
  useEffect(() => {
    if (!trackId) return
    const refresh = () => void getStat(trackId).then((s) => setLiked(Boolean(s?.liked)))
    refresh()
    // 畫面上可能同時有多個愛心，任一個改變都要同步
    window.addEventListener('likes-changed', refresh)
    return () => window.removeEventListener('likes-changed', refresh)
  }, [trackId])
  return [liked, setLiked] as const
}

export function LikeButton({ size = 20 }: { size?: number }) {
  const current = usePlayer((s) => s.current)
  const [liked, setLiked] = useLiked(current?.id)
  if (!current) return null
  return (
    <button
      className={`icon-btn like ${liked ? 'on' : ''}`}
      aria-label={liked ? '取消喜歡' : '喜歡'}
      onClick={async (e) => {
        e.stopPropagation()
        const v = await toggleLike(current)
        setLiked(v)
        window.dispatchEvent(new Event('likes-changed'))
        if (v) emitSignal(current, 'like')
        toast(v ? '已加入我喜歡' : '已取消喜歡')
      }}
    >
      <Icon name="heart" size={size} />
    </button>
  )
}

function Transport({ big = false }: { big?: boolean }) {
  const playing = usePlayer((s) => s.playing)
  const loading = usePlayer((s) => s.loading)
  const mode = usePlayer((s) => s.mode)
  const { togglePlay, next, prev, cycleMode } = usePlayer.getState()
  return (
    <div className={`transport ${big ? 'big' : ''}`}>
      <button className="icon-btn" onClick={cycleMode} title={MODE_LABEL[mode]} aria-label={MODE_LABEL[mode]}>
        <Icon name={mode} size={big ? 22 : 18} />
      </button>
      <button className="icon-btn" onClick={() => prev()} aria-label="上一首">
        <Icon name="prev" size={big ? 30 : 22} />
      </button>
      <button className={`play-btn ${loading ? 'loading' : ''}`} onClick={() => togglePlay()} aria-label={playing ? '暫停' : '播放'}>
        <Icon name={playing ? 'pause' : 'play'} size={big ? 34 : 22} />
      </button>
      <button className="icon-btn" onClick={() => next()} aria-label="下一首">
        <Icon name="next" size={big ? 30 : 22} />
      </button>
      <LikeButton size={big ? 22 : 18} />
    </div>
  )
}

function ProgressBar() {
  const position = usePlayer((s) => s.position)
  const duration = usePlayer((s) => s.duration)
  const seek = usePlayer((s) => s.seek)
  const [drag, setDrag] = useState<number | null>(null)
  const value = drag ?? position
  const pct = duration ? (value / duration) * 100 : 0
  return (
    <div className="progress">
      <span className="time">{formatTime(value)}</span>
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.1}
        value={value}
        aria-label="播放進度"
        style={{ ['--fill' as string]: `${pct}%` }}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => {
          if (drag !== null) seek(drag)
          setDrag(null)
        }}
        onKeyUp={() => {
          if (drag !== null) seek(drag)
          setDrag(null)
        }}
      />
      <span className="time">{formatTime(duration)}</span>
    </div>
  )
}

function VolumeControl() {
  const volume = usePlayer((s) => s.volume)
  const setVolume = usePlayer((s) => s.setVolume)
  return (
    <div className="volume">
      <Icon name="volume" size={18} />
      <input type="range" min={0} max={1} step={0.01} value={volume} aria-label="音量" style={{ ['--fill' as string]: `${volume * 100}%` }} onChange={(e) => setVolume(Number(e.target.value))} />
    </div>
  )
}

function EffectChip() {
  const effectId = useSound((s) => s.effectId)
  const setSheet = useUI((s) => s.setSoundSheet)
  const def = EFFECT_MAP[effectId]
  const active = effectId !== 'original'
  return (
    <button className={`effect-chip ${active ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); setSheet(true) }} aria-label="音效設定">
      <Icon name="sparkle" size={14} />
      {active ? def?.name : '音效'}
    </button>
  )
}

/* ------------------------------------------------------------ 底部播放列 */

export function PlayerBar() {
  const current = usePlayer((s) => s.current)
  const setNowPlaying = useUI((s) => s.setNowPlaying)
  const setQueue = useUI((s) => s.setQueue)
  if (!current) return <div className="player-bar empty-bar">挑一首歌開始吧 ♪</div>
  return (
    <div className="player-bar">
      <div className="pb-left" onClick={() => setNowPlaying(true)} role="button" aria-label="開啟播放頁">
        <Cover src={current.coverUrl} size={52} className="pb-cover" />
        <div className="pb-meta">
          <div className="pb-title">{current.name}</div>
          <div className="pb-artist">{current.artists.map((a) => a.name).join(' / ')}</div>
        </div>
      </div>
      <div className="pb-center">
        <Transport />
        <ProgressBar />
      </div>
      <div className="pb-right">
        <EffectChip />
        <VolumeControl />
        <button className="icon-btn" onClick={() => setQueue(true)} aria-label="播放佇列">
          <Icon name="queue" />
        </button>
      </div>
    </div>
  )
}

/** 音源明顯短於歌曲長度 → 是官方公開的試聽片段，講清楚並提供前往官方的連結 */
export function PreviewNote() {
  const current = usePlayer((s) => s.current)
  const duration = usePlayer((s) => s.duration)
  const position = usePlayer((s) => s.position)
  if (!current || !position || !isPreview(current.durationMs, duration)) return null
  return (
    <div className="preview-note small">
      試聽片段 {formatTime(duration)}（完整 {formatTime(current.durationMs / 1000)}）
      <a href={`https://music.douyin.com/qishui/share/track?track_id=${encodeURIComponent(current.id)}`} target="_blank" rel="noreferrer">在汽水開啟</a>
    </div>
  )
}

/* ------------------------------------------------------------ 全螢幕播放頁 */

export function NowPlaying() {
  const open = useUI((s) => s.nowPlayingOpen)
  const setOpen = useUI((s) => s.setNowPlaying)
  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const openAdd = useUI((s) => s.openAddToPlaylist)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  return (
    <div className={`now-playing ${open ? 'open' : ''}`} aria-hidden={!open}>
      {current && (
        <>
          <div className="np-backdrop" style={{ backgroundImage: coverCandidates(current.coverUrl).map((u) => `url("${u}")`).join(", ") || undefined }} />
          <div className="np-header">
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="收起">
              <Icon name="down" size={28} />
            </button>
            <div className="np-header-title">正在播放</div>
            <button className="icon-btn" onClick={() => openAdd([current])} aria-label="加入清單">
              <Icon name="plus" size={24} />
            </button>
          </div>
          <div className="np-body">
            <div className="np-left">
              <div className={`np-disc ${playing ? 'spinning' : ''}`}>
                <Cover src={current.coverUrl} className="np-cover" />
              </div>
              <div className="np-title">{current.name}</div>
              <div className="np-artist">{current.artists.map((a) => a.name).join(' / ')}</div>
              <PreviewNote />
              <Spectrum active={open} />
            </div>
            <Lyrics active={open} />
          </div>
          <div className="np-controls">
            <ProgressBar />
            <div className="np-control-row">
              <EffectChip />
              <Transport big />
              <VolumeControl />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export function Lyrics({ active }: { active: boolean }) {
  const lyrics = usePlayer((s) => s.lyrics)
  const position = usePlayer((s) => s.position)
  const seek = usePlayer((s) => s.seek)
  const loading = usePlayer((s) => s.loading)
  const ref = useRef<HTMLDivElement>(null)
  const [userScrolling, setUserScrolling] = useState(false)
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // 提前 0.25 秒切換，視覺上與歌聲更同步
  const activeIndex = findActiveLine(lyrics, position * 1000 + 250)

  useEffect(() => {
    if (!active || userScrolling || !ref.current) return
    const el = ref.current.querySelector<HTMLElement>(`[data-line="${activeIndex}"]`)
    if (el) ref.current.scrollTo({ top: el.offsetTop - ref.current.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' })
  }, [activeIndex, active, userScrolling])

  if (!lyrics.length) return <div className="np-lyrics empty-lyrics">{loading ? '歌詞載入中…' : '暫無歌詞，請靜心聆聽'}</div>
  const timed = lyrics[0].timeMs >= 0
  return (
    <div
      className="np-lyrics"
      ref={ref}
      onWheel={() => {
        setUserScrolling(true)
        clearTimeout(scrollTimer.current)
        scrollTimer.current = setTimeout(() => setUserScrolling(false), 3000)
      }}
    >
      <div className="lyric-pad" />
      {lyrics.map((l, i) => (
        <p
          key={i}
          data-line={i}
          className={`lyric-line ${i === activeIndex ? 'active' : ''} ${i < activeIndex ? 'past' : ''}`}
          onClick={() => timed && seek(l.timeMs / 1000)}
        >
          {l.text}
        </p>
      ))}
      <div className="lyric-pad" />
    </div>
  )
}

/** 即時頻譜（讀取 AnalyserNode，反映音效處理後的聲音） */
function Spectrum({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!active) return
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    const data = new Uint8Array(engine.frequencyBinCount)
    const BARS = 48
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const w = (canvas.width = canvas.clientWidth * devicePixelRatio)
      const h = (canvas.height = canvas.clientHeight * devicePixelRatio)
      g.clearRect(0, 0, w, h)
      if (!engine.getFrequencyData(data)) return
      const grad = g.createLinearGradient(0, h, 0, 0)
      grad.addColorStop(0, 'rgba(255,92,138,0.9)')
      grad.addColorStop(1, 'rgba(120,110,255,0.9)')
      g.fillStyle = grad
      const bw = w / BARS
      for (let i = 0; i < BARS; i += 1) {
        // 對數頻率分佈：低頻佔較多長條，較符合人耳
        const idx = Math.floor((Math.pow(i / BARS, 2) * data.length) / 1.6)
        const v = data[idx] / 255
        const bh = Math.max(2 * devicePixelRatio, v * h)
        g.beginPath()
        g.roundRect(i * bw + bw * 0.2, h - bh, bw * 0.6, bh, bw * 0.3)
        g.fill()
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [active])
  return <canvas className="spectrum" ref={ref} />
}

/* ------------------------------------------------------------ 浮層 */

export function SoundSheet() {
  const open = useUI((s) => s.soundSheetOpen)
  const setOpen = useUI((s) => s.setSoundSheet)
  return (
    <div className={`sheet-layer ${open ? 'open' : ''}`} onClick={() => setOpen(false)} aria-hidden={!open}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <span className="sheet-title">音質與音效</span>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="關閉">
            <Icon name="close" />
          </button>
        </div>
        {open && <SoundPanel compact />}
      </div>
    </div>
  )
}

export function QueuePanel() {
  const open = useUI((s) => s.queueOpen)
  const setOpen = useUI((s) => s.setQueue)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const { playAt, removeFromQueue } = usePlayer.getState()
  return (
    <div className={`drawer-layer ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span className="sheet-title">播放佇列 · {queue.length}</span>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="關閉">
            <Icon name="close" />
          </button>
        </div>
        <div className="queue-list">
          {queue.map((t, i) => (
            <div key={`${t.id}-${i}`} className={`queue-row ${i === index ? 'active' : ''}`}>
              <div className="queue-meta" onClick={() => playAt(i)}>
                <div className="track-name">{t.name}</div>
                <div className="track-sub">{t.artists.map((a) => a.name).join(' / ')}</div>
              </div>
              {i !== index && (
                <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label="移除">
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
