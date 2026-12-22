/**
 * 音質 / 音效選擇面板（仿官方 SVIP 音效頁）
 *
 * - 「音質」「音效」兩個分頁
 * - 卡片式選擇、即時切換、選中狀態發光外框 + 勾選
 * - SVIP 標籤純屬裝飾，不做任何權限檢查（所有效果皆為本機 Web Audio 處理）
 * - 選中音效可展開參數微調；音效分頁底部附 10 段 EQ
 */
import { useEffect, useState } from 'react'
import { engine, EQ_BANDS } from '../audio/AudioEngine'
import { EFFECTS, EFFECT_MAP, type EffectDefinition } from '../audio/effects'
import { QUALITY_MODES } from '../audio/quality'
import { EQ_PRESETS, paramsFor, useSound } from '../audio/soundStore'
import { usePlayer } from '../player/playerStore'
import { Icon } from './Icon'

type Tab = 'quality' | 'effect'

export function SoundPanel({ initialTab = 'effect', compact = false }: { initialTab?: Tab; compact?: boolean }) {
  const [tab, setTab] = useState<Tab>(initialTab)
  return (
    <div className={`sound-panel ${compact ? 'compact' : ''}`}>
      <div className="sound-tabs" role="tablist">
        {(['quality', 'effect'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`sound-tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {t === 'quality' ? '音質' : '音效'}
          </button>
        ))}
        <span className={`sound-tab-ink ${tab}`} />
      </div>
      {tab === 'effect' ? <EffectTab /> : <QualityTab />}
    </div>
  )
}

/* ------------------------------------------------------------------ 音效 */

function EffectTab() {
  const effectId = useSound((s) => s.effectId)
  const setEffect = useSound((s) => s.setEffect)
  const current = EFFECT_MAP[effectId]

  return (
    <div className="tab-body">
      <div className="effect-grid">
        {EFFECTS.map((e) => (
          <EffectCard key={e.id} def={e} selected={effectId === e.id} onSelect={() => setEffect(e.id)} />
        ))}
      </div>
      {current && current.params.length > 0 && <ParamEditor def={current} />}
      <EqEditor />
    </div>
  )
}

function EffectCard({ def, selected, onSelect }: { def: EffectDefinition; selected: boolean; onSelect: () => void }) {
  return (
    <button
      className={`effect-card ${selected ? 'selected' : ''}`}
      style={{ ['--c1' as string]: def.colors[0], ['--c2' as string]: def.colors[1] }}
      onClick={onSelect}
      aria-pressed={selected}
      data-effect={def.id}
    >
      <div className="effect-art">
        <span className="effect-glyph">{def.glyph}</span>
        {selected && def.id !== 'original' && (
          <span className="effect-wave" aria-hidden>
            <i /><i /><i /><i /><i />
          </span>
        )}
      </div>
      {def.badge && <span className={`badge badge-${def.badge.toLowerCase()}`}>{def.badge}</span>}
      <div className="effect-info">
        <div className="effect-name">
          {def.name}
          {def.headphones && <Icon name="headphones" size={13} className="dim" />}
        </div>
        <div className="effect-desc">{def.description}</div>
      </div>
      {selected && (
        <span className="check" aria-hidden>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>
        </span>
      )}
    </button>
  )
}

function ParamEditor({ def }: { def: EffectDefinition }) {
  const paramsByEffect = useSound((s) => s.paramsByEffect)
  const setParam = useSound((s) => s.setParam)
  const reset = useSound((s) => s.resetParams)
  const params = paramsFor(def.id, paramsByEffect)

  return (
    <div className="param-editor">
      <div className="param-head">
        <span>
          <Icon name="sliders" size={16} /> {def.name} · 參數微調
        </span>
        <button className="btn btn-ghost small" onClick={reset}>
          恢復預設
        </button>
      </div>
      {def.headphones && <div className="hint">建議佩戴耳機以獲得完整的空間效果</div>}
      {def.params.map((p) => (
        <label key={p.key} className="param-row">
          <span className="param-label">{p.label}</span>
          <input
            type="range"
            min={p.min}
            max={p.max}
            step={p.step}
            value={params[p.key]}
            onChange={(e) => setParam(p.key, Number(e.target.value))}
            style={{ ['--fill' as string]: `${((params[p.key] - p.min) / (p.max - p.min)) * 100}%` }}
          />
          <span className="param-value">
            {p.max <= 1 && !p.unit ? `${Math.round(params[p.key] * 100)}%` : `${+params[p.key].toFixed(2)}${p.unit ? ` ${p.unit}` : ''}`}
          </span>
        </label>
      ))}
    </div>
  )
}

function EqEditor() {
  const eq = useSound((s) => s.eq)
  const setBand = useSound((s) => s.setEqBand)
  const setPreset = useSound((s) => s.setEqPreset)
  const [open, setOpen] = useState(false)
  const activePreset = EQ_PRESETS.find((p) => p.gains.every((g, i) => g === eq[i]))?.name

  return (
    <div className="eq-editor">
      <button className="param-head clickable" onClick={() => setOpen(!open)}>
        <span>
          <Icon name="chart" size={16} /> 自訂均衡器 <span className="dim small">{activePreset || '自訂'}</span>
        </span>
        <Icon name={open ? 'up' : 'down'} size={18} />
      </button>
      {open && (
        <>
          <div className="chips">
            {EQ_PRESETS.map((p) => (
              <button key={p.name} className={`chip ${activePreset === p.name ? 'on' : ''}`} onClick={() => setPreset(p.gains)}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="eq-bands">
            {EQ_BANDS.map((f, i) => (
              <div key={f} className="eq-band">
                <span className="eq-db">{eq[i] > 0 ? `+${eq[i]}` : eq[i]}</span>
                <input
                  type="range"
                  className="vertical"
                  min={-12}
                  max={12}
                  step={1}
                  value={eq[i]}
                  onChange={(e) => setBand(i, Number(e.target.value))}
                  aria-label={`${f}Hz`}
                />
                <span className="eq-freq">{f >= 1000 ? `${f / 1000}k` : f}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ 音質 */

function QualityTab() {
  const qualityId = useSound((s) => s.qualityId)
  const setQuality = useSound((s) => s.setQuality)

  return (
    <div className="tab-body">
      <div className="quality-list">
        {QUALITY_MODES.map((q) => (
          <button
            key={q.id}
            className={`quality-card ${qualityId === q.id ? 'selected' : ''}`}
            style={{ ['--c1' as string]: q.colors[0], ['--c2' as string]: q.colors[1] }}
            onClick={() => setQuality(q.id)}
            aria-pressed={qualityId === q.id}
            data-quality={q.id}
          >
            <span className="quality-glyph">{q.glyph}</span>
            <span className="quality-info">
              <span className="quality-name">
                {q.name}
                {q.badge && <span className={`badge inline badge-${q.badge.toLowerCase()}`}>{q.badge}</span>}
              </span>
              <span className="quality-desc">{q.description}</span>
            </span>
            <span className={`radio ${qualityId === q.id ? 'on' : ''}`} />
          </button>
        ))}
      </div>
      <SourceInfo />
      <p className="fine-print">
        音質模式為本機訊號處理，用來改善聽感；實際來源音軌由 qishui-api 回傳的公開音訊決定，本程式不會取得或解鎖任何付費音軌。
      </p>
    </div>
  )
}

/** 顯示目前音源資訊：檔案大小推估的位元率、輸出取樣率 */
function SourceInfo() {
  const duration = usePlayer((s) => s.duration)
  const current = usePlayer((s) => s.current)
  const [info, setInfo] = useState<{ kbps: number; type: string } | null>(null)

  useEffect(() => {
    setInfo(null)
    const src = engine.audio.currentSrc || engine.audio.src
    if (!src || !duration) return
    const controller = new AbortController()
    // 只要 1 byte，從 Content-Range 取得檔案總大小
    fetch(src, { headers: { Range: 'bytes=0-0' }, signal: controller.signal })
      .then((res) => {
        const total = Number(/\/(\d+)/.exec(res.headers.get('content-range') || '')?.[1] || res.headers.get('content-length') || 0)
        const type = (res.headers.get('content-type') || '').replace('audio/', '').toUpperCase()
        if (total > 1) setInfo({ kbps: Math.round((total * 8) / duration / 1000), type })
        void res.body?.cancel()
      })
      .catch(() => {})
    return () => controller.abort()
  }, [current?.id, duration])

  return (
    <div className="source-info">
      <div>
        <span className="dim">目前音源</span>
        <b>{info ? `${info.type || '音訊'} · 約 ${info.kbps} kbps` : current ? '分析中…' : '尚未播放'}</b>
      </div>
      <div>
        <span className="dim">輸出取樣率</span>
        <b>{engine.sampleRate ? `${(engine.sampleRate / 1000).toFixed(1)} kHz` : '—'}</b>
      </div>
      <div>
        <span className="dim">處理引擎</span>
        <b>{engine.processingAvailable ? 'Web Audio（32-bit float）' : '待播放時啟用'}</b>
      </div>
    </div>
  )
}
