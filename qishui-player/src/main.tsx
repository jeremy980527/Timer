import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './audio/soundStore' // 啟動時把保存的音效設定交給引擎
import { engine } from './audio/AudioEngine'
import { EFFECT_MAP, defaultParams } from './audio/effects'
import { QUALITY_MAP } from './audio/quality'
import { initMediaSession } from './player/mediaSession'
import { usePlayer } from './player/playerStore'
import './styles/app.css'

initMediaSession()

// 除錯/自動化測試用（個人自用，無安全疑慮）
;(window as unknown as Record<string, unknown>).__qishui = { engine, usePlayer, EFFECT_MAP, QUALITY_MAP, defaultParams }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
