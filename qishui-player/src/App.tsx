/** App 外框：側邊導覽 + 內容區 + 底部播放列 + 各種浮層 */
import { useEffect } from 'react'
import { useAuth } from './auth/authStore'
import { Icon } from './components/Icon'
import { AddToPlaylistModal, Toasts } from './components/Overlays'
import { NowPlaying, PlayerBar, QueuePanel, SoundSheet } from './components/Player'
import { AccountPage } from './pages/AccountPage'
import { FeedPage } from './pages/FeedPage'
import { EffectsModePage } from './pages/EffectsModePage'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { LocalPlaylistPage, RemotePlaylistPage, SimilarPage } from './pages/PlaylistPages'
import { SearchPage } from './pages/SearchPage'
import { SoundPage } from './pages/SoundPage'
import { TastePage } from './pages/TastePage'
import { usePlayer } from './player/playerStore'
import { useUI, type Route } from './uiStore'

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: { name: 'feed' }, label: '推薦', icon: 'headphones' },
  { route: { name: 'home' }, label: '發現', icon: 'home' },
  { route: { name: 'search' }, label: '搜尋', icon: 'search' },
  { route: { name: 'library' }, label: '我的音樂', icon: 'library' },
  { route: { name: 'taste' }, label: '喜好分析', icon: 'chart' },
  { route: { name: 'sound' }, label: '音質音效', icon: 'sliders' },
  { route: { name: 'effectsMode' }, label: '音效模式', icon: 'cast' },
  { route: { name: 'account' }, label: '帳號', icon: 'user' },
]

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'feed':
      return <FeedPage />
    case 'home':
      return <HomePage />
    case 'search':
      return <SearchPage initial={route.q} />
    case 'playlist':
      return <RemotePlaylistPage id={route.id} />
    case 'local':
      return <LocalPlaylistPage id={route.id} />
    case 'similar':
      return <SimilarPage track={route.track} />
    case 'library':
      return <LibraryPage />
    case 'taste':
      return <TastePage />
    case 'effectsMode':
      return <EffectsModePage />
    case 'sound':
      return <SoundPage tab={route.tab} />
    case 'account':
      return <AccountPage />
  }
}

export default function App() {
  const route = useUI((s) => s.route)
  const history = useUI((s) => s.history)
  const { navigate, back } = useUI.getState()
  const profile = useAuth((s) => s.profile)

  useEffect(() => {
    if (useAuth.getState().sessionid) void useAuth.getState().refreshAccount()
    // 空白鍵播放/暫停、左右鍵快轉（輸入框內不攔截）
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const p = usePlayer.getState()
      if (e.code === 'Space') {
        e.preventDefault()
        void p.togglePlay()
      } else if (e.code === 'ArrowRight' && e.altKey) void p.next()
      else if (e.code === 'ArrowLeft' && e.altKey) void p.prev()
      else if (e.code === 'ArrowRight') p.seek(p.position + 5)
      else if (e.code === 'ArrowLeft') p.seek(Math.max(0, p.position - 5))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-logo">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 3v10.6A4 4 0 1 0 14 17V7h4V3z" /></svg>
          </span>
          <span className="brand-name">汽水播放器</span>
        </div>
        <nav>
          {NAV.map((n) => (
            <button key={n.route.name} className={`nav-item ${route.name === n.route.name ? 'on' : ''}`} onClick={() => navigate(n.route)}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          {profile ? <span className="dim small">已登入：{profile.nickname}</span> : <span className="dim small">未登入 · 本地模式</span>}
        </div>
      </aside>
      <main className="content">
        {history.length > 0 && (
          <button className="back-btn" onClick={back} aria-label="返回">
            <Icon name="back" />
          </button>
        )}
        <div key={JSON.stringify(route)} className="page-anim">
          <Page route={route} />
        </div>
      </main>
      <PlayerBar />
      <NowPlaying />
      <SoundSheet />
      <QueuePanel />
      <AddToPlaylistModal />
      <Toasts />
    </div>
  )
}
