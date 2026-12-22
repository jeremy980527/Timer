/**
 * 音質 / 音效設定狀態：同步到 AudioEngine 並持久化到 localStorage
 */
import { create } from 'zustand'
import { engine, EQ_BANDS } from './AudioEngine'
import { EFFECT_MAP, defaultParams, type EffectParams } from './effects'
import { QUALITY_MAP } from './quality'

interface SoundState {
  effectId: string
  /** 每個音效各自保存微調過的參數 */
  paramsByEffect: Record<string, EffectParams>
  qualityId: string
  eq: number[]
  setEffect(id: string): void
  setParam(key: string, value: number): void
  resetParams(): void
  setQuality(id: string): void
  setEqBand(index: number, db: number): void
  setEqPreset(gains: number[]): void
}

const KEY = 'qishui-player:sound'

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      effectId: EFFECT_MAP[raw.effectId] ? raw.effectId : 'original',
      paramsByEffect: raw.paramsByEffect && typeof raw.paramsByEffect === 'object' ? raw.paramsByEffect : {},
      qualityId: QUALITY_MAP[raw.qualityId] ? raw.qualityId : 'standard',
      eq: Array.isArray(raw.eq) && raw.eq.length === EQ_BANDS.length ? raw.eq : EQ_BANDS.map(() => 0),
    }
  } catch {
    return { effectId: 'original', paramsByEffect: {}, qualityId: 'standard', eq: EQ_BANDS.map(() => 0) }
  }
}

/** 取得某音效目前參數（未調整過的鍵補預設值，確保新增參數時舊設定仍可用） */
export function paramsFor(id: string, paramsByEffect: Record<string, EffectParams>): EffectParams {
  const def = EFFECT_MAP[id]
  return def ? { ...defaultParams(def), ...(paramsByEffect[id] || {}) } : {}
}

const initial = load()

export const useSound = create<SoundState>((set, get) => ({
  ...initial,

  setEffect(id) {
    if (!EFFECT_MAP[id] || id === get().effectId) return
    engine.setEffect(id, paramsFor(id, get().paramsByEffect))
    set({ effectId: id })
  },

  setParam(key, value) {
    const { effectId, paramsByEffect } = get()
    const next = { ...paramsFor(effectId, paramsByEffect), [key]: value }
    engine.updateEffectParams(next)
    set({ paramsByEffect: { ...paramsByEffect, [effectId]: next } })
  },

  resetParams() {
    const { effectId, paramsByEffect } = get()
    const def = EFFECT_MAP[effectId]
    if (!def) return
    const next = defaultParams(def)
    engine.updateEffectParams(next)
    set({ paramsByEffect: { ...paramsByEffect, [effectId]: next } })
  },

  setQuality(id) {
    if (!QUALITY_MAP[id] || id === get().qualityId) return
    engine.setQuality(id)
    set({ qualityId: id })
  },

  setEqBand(index, db) {
    const eq = [...get().eq]
    eq[index] = db
    engine.setEq(eq)
    set({ eq })
  },

  setEqPreset(gains) {
    engine.setEq(gains)
    set({ eq: [...gains] })
  },
}))

// 啟動時把保存的設定交給引擎（引擎會在 AudioContext 建立時套用）
engine.setQuality(initial.qualityId)
engine.setEffect(initial.effectId, paramsFor(initial.effectId, initial.paramsByEffect))
engine.setEq(initial.eq)

useSound.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ effectId: s.effectId, paramsByEffect: s.paramsByEffect, qualityId: s.qualityId, eq: s.eq }))
  } catch {
    /* ignore */
  }
})

export const EQ_PRESETS: { name: string; gains: number[] }[] = [
  { name: '平直', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: '流行', gains: [-1, 1, 3, 4, 2, 0, -1, -1, 1, 2] },
  { name: '搖滾', gains: [4, 3, 1, -1, -2, 1, 3, 4, 4, 4] },
  { name: '爵士', gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { name: '古典', gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  { name: '人聲', gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
  { name: '重低音', gains: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0] },
]
