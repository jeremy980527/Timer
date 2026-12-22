/**
 * 系統媒體控制（Media Session API）
 *
 * Electron / Chromium 會把這些資訊接到作業系統：
 *  - Windows：音量浮窗 / 工作列縮圖的播放控制（SMTC）
 *  - macOS：控制中心「正在播放」、耳機線控
 *  - Linux：MPRIS（GNOME/KDE 通知區）
 * 以及鍵盤上的多媒體鍵。配合 Electron 的 backgroundThrottling: false 實現背景播放。
 */
import { coverCandidates } from '../api/normalize'
import { usePlayer } from './playerStore'

export function initMediaSession() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  const p = () => usePlayer.getState()

  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => void p().togglePlay()],
    ['pause', () => void p().togglePlay()],
    ['previoustrack', () => void p().prev()],
    ['nexttrack', () => void p().next()],
    ['seekto', (d) => d.seekTime !== undefined && p().seek(d.seekTime)],
    ['seekbackward', (d) => p().seek(Math.max(0, p().position - (d.seekOffset || 10)))],
    ['seekforward', (d) => p().seek(p().position + (d.seekOffset || 10))],
  ]
  for (const [action, handler] of handlers) {
    try {
      ms.setActionHandler(action, handler)
    } catch {
      /* 部分平台不支援某些 action */
    }
  }

  let lastTrackId = ''
  usePlayer.subscribe((s) => {
    if (s.current && s.current.id !== lastTrackId) {
      lastTrackId = s.current.id
      ms.metadata = new MediaMetadata({
        title: s.current.name,
        artist: s.current.artists.map((a) => a.name).join(' / '),
        album: s.current.album,
        artwork: coverCandidates(s.current.coverUrl).slice(0, 1).map((src) => ({ src, sizes: '300x300' })),
      })
      document.title = `${s.current.name} - ${s.current.artists[0]?.name ?? ''}`
    }
    ms.playbackState = s.playing ? 'playing' : 'paused'
    if (s.duration > 0 && s.position <= s.duration) {
      try {
        ms.setPositionState({ duration: s.duration, position: s.position, playbackRate: 1 })
      } catch {
        /* ignore */
      }
    }
  })
}
