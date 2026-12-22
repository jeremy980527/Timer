import { SoundPanel } from '../components/SoundPanel'
import { EFFECT_MAP } from '../audio/effects'
import { useSound } from '../audio/soundStore'

export function SoundPage({ tab }: { tab?: 'quality' | 'effect' }) {
  const effectId = useSound((s) => s.effectId)
  return (
    <div className="page">
      <div className="sound-hero">
        <div>
          <h1 className="page-title">音質與音效</h1>
          <p className="dim">目前：{EFFECT_MAP[effectId]?.name ?? '原聲'} · 所有效果皆由本機即時運算，切換無需重新載入</p>
        </div>
        <span className="badge badge-svip big">SVIP 音效</span>
      </div>
      <SoundPanel initialTab={tab} />
    </div>
  )
}
