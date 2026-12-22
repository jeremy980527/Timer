/**
 * 音效模式：讓官方汽水（或任何程式）播放完整歌曲，本機只負責音效處理。
 */
import { useEffect, useState } from 'react'
import { useLoopback } from '../audio/loopbackStore'
import { Icon } from '../components/Icon'
import { SoundPanel } from '../components/SoundPanel'
import { bridge, canCaptureSystemAudio, type NowPlaying } from '../player/desktop'

const POLL_MS = 3000

export function EffectsModePage() {
  const { active, starting, error, muteSystem, outputs, outputDeviceId, start, stop, setMuteSystem, setOutput, loadOutputs } = useLoopback()

  useEffect(() => {
    void loadOutputs()
  }, [loadOutputs])

  return (
    <div className="page">
      <div className="sound-hero">
        <div>
          <h1 className="page-title">音效模式</h1>
          <p className="dim">
            讓官方汽水播放完整歌曲，這裡即時套用 360 環繞、超重低音等音效與等化器。只處理正在播放的聲音，不錄音、不存檔。
          </p>
        </div>
        <span className={`live-dot ${active ? 'on' : ''}`}>{active ? '處理中' : '未啟動'}</span>
      </div>

      <div className="mode-card">
        <button className={`btn ${active ? 'btn-danger' : 'btn-primary'}`} onClick={() => (active ? stop() : start())} disabled={starting}>
          <Icon name={active ? 'close' : 'cast'} size={16} /> {starting ? '啟動中…' : active ? '停止音效模式' : '開始擷取系統聲音'}
        </button>
        <label className="only-full small">
          <input type="checkbox" checked={muteSystem} onChange={(e) => setMuteSystem(e.target.checked)} disabled={active} />
          同時靜音系統原聲（建議開啟，只聽處理後的聲音）
        </label>
        {outputs.length > 1 && (
          <label className="only-full small">
            輸出裝置
            <select className="input" value={outputDeviceId} onChange={(e) => void setOutput(e.target.value)}>
              <option value="">系統預設</option>
              {outputs.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
        )}
        {error && <div className="error-text small">{error}</div>}
        {!canCaptureSystemAudio && (
          <div className="hint">
            擷取系統聲音只有 Windows 桌面版支援。其他環境請改用虛擬音源線（VB-CABLE）：把汽水的輸出設成 CABLE Input，再於此選擇對應的輸入。
          </div>
        )}
      </div>

      {active && <NowPlayingCard />}

      <div className="section-title">
        <h2>音效設定</h2>
      </div>
      <SoundPanel compact />

      <ol className="fine-print steps">
        <li>按上面的「開始擷取系統聲音」。</li>
        <li>打開官方汽水，正常播放歌曲。</li>
        <li>回到這裡挑音效；調整會即時生效。</li>
        <li>若聽到兩份聲音或嘯叫，請確認已勾選「同時靜音系統原聲」。偵測到回授時會自動停止。</li>
      </ol>
    </div>
  )
}

/** 顯示 Windows 系統媒體資訊（官方汽水正在播的歌），並可直接控制 */
function NowPlayingCard() {
  const [info, setInfo] = useState<NowPlaying | null>(null)
  const [supported, setSupported] = useState(true)

  useEffect(() => {
    const api = bridge
    if (!api?.nowPlaying) return setSupported(false)
    let stopped = false
    const poll = async () => {
      const value = await api.nowPlaying().catch(() => null)
      if (stopped) return
      setInfo(value)
      if (!value) setSupported(false)
    }
    void poll()
    const timer = setInterval(poll, POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [])

  if (!supported) return null
  return (
    <div className="mode-card now-playing-card">
      <div>
        <div className="dim small">系統正在播放{info?.app ? ` · ${info.app.replace(/!.*$/, '')}` : ''}</div>
        <div className="pb-title">{info?.title || '—'}</div>
        <div className="pb-artist">{[info?.artist, info?.album].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="row gap">
        {([['prev', 'prev', '上一首'], ['playpause', info?.status === 'Playing' ? 'pause' : 'play', '播放／暫停'], ['next', 'next', '下一首']] as const).map(
          ([cmd, icon, label]) => (
            <button key={cmd} className="icon-btn" aria-label={label} title={label} onClick={() => void bridge?.mediaControl(cmd)}>
              <Icon name={icon} size={22} />
            </button>
          ),
        )}
      </div>
    </div>
  )
}
