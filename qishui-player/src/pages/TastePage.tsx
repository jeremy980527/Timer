/** 喜好分析：類型分佈、常聽歌手、收藏與跳過統計 */
import { Empty, SectionTitle, Spinner } from '../components/common'
import { GENRES } from '../library/genre'
import { clearHistory, getTasteProfile } from '../library/preferences'
import { toast } from '../uiStore'
import { useAsync } from '../utils/useAsync'

const GENRE_COLORS: Record<string, string> = {
  流行: '#ff5c8a', 搖滾: '#ff8a3d', 電子: '#a26bff', 華語: '#ffd166', 日韓: '#ff9ecd',
  歐美: '#4cc9f0', 'R&B': '#c77dff', 古典: '#90e0ef', 嘻哈: '#06d6a0', 民謠: '#b5e48c',
}

export function TastePage() {
  const { data, loading, reload } = useAsync(() => getTasteProfile(), [])
  if (loading) return <div className="page"><Spinner /></div>
  if (!data || data.totals.plays === 0)
    return (
      <div className="page">
        <h1 className="page-title">喜好分析</h1>
        <Empty title="還沒有足夠的聆聽紀錄">多聽幾首歌，這裡會分析你偏好的類型與歌手，並用來排序推薦</Empty>
      </div>
    )

  const genreTotal = data.genres.reduce((s, g) => s + Math.max(0, g.weight), 0) || 1
  return (
    <div className="page">
      <h1 className="page-title">喜好分析</h1>
      <div className="stat-cards">
        <Stat label="播放次數" value={data.totals.plays} />
        <Stat label="完整聽完" value={data.totals.completes} />
        <Stat label="收藏" value={data.totals.likes} />
        <Stat label="跳過率" value={`${Math.round(data.totals.skipRate * 100)}%`} />
      </div>

      <SectionTitle>音樂類型偏好</SectionTitle>
      <div className="genre-bars">
        {GENRES.map((g) => {
          const entry = data.genres.find((e) => e.name === g)
          const share = entry ? Math.max(0, entry.weight) / genreTotal : 0
          return (
            <div key={g} className="genre-bar">
              <span className="genre-name">{g}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${share * 100}%`, background: GENRE_COLORS[g] }} />
              </div>
              <span className="genre-pct">{Math.round(share * 100)}%</span>
            </div>
          )
        })}
      </div>

      <SectionTitle>常聽歌手</SectionTitle>
      <div className="artist-list">
        {data.artists.filter((a) => a.weight > 0).slice(0, 12).map((a, i) => (
          <div key={a.name} className="artist-item">
            <span className="artist-rank">{i + 1}</span>
            <span className="artist-name">{a.name}</span>
            <div className="bar-track small">
              <div className="bar-fill" style={{ width: `${a.score * 100}%` }} />
            </div>
            <span className="dim small">{a.plays} 次</span>
          </div>
        ))}
      </div>

      <p className="fine-print">
        推薦排序 = 歌手親和度 45% + 類型親和度 35% + 新鮮度 15% + 收藏加成 − 跳過懲罰；近期行為權重較高（半衰期 30 天）。可在歌曲「⋯」選單中手動標記類型。
      </p>
      <button
        className="btn btn-danger"
        onClick={async () => {
          if (!confirm('清除所有聆聽紀錄與收藏？（本地清單不受影響）')) return
          await clearHistory()
          toast('已清除聆聽紀錄')
          reload()
        }}
      >
        清除聆聽紀錄
      </button>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="stat-card">
      <div className="stat-value">{value}</div>
      <div className="dim small">{label}</div>
    </div>
  )
}
