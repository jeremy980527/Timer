/**
 * 音效註冊表：UI 依此順序顯示卡片
 */
import { gain } from '../dsp'
import { hifiLive, surround360, threeD } from './spatial'
import { clearVocal, electro, rock, superBass } from './tonal'
import type { EffectDefinition } from './types'
import { vinyl } from './vinyl'

/** 原聲：直通，不做任何處理 */
export const original: EffectDefinition = {
  id: 'original',
  name: '原聲',
  description: '關閉音效，聆聽原汁原味的錄音',
  glyph: 'OFF',
  colors: ['#3a3f4b', '#1f232b'],
  params: [],
  create(ctx) {
    const node = gain(ctx)
    return { input: node, output: node, update() {}, dispose: () => node.disconnect() }
  },
}

export const EFFECTS: EffectDefinition[] = [original, surround360, superBass, clearVocal, threeD, hifiLive, electro, rock, vinyl]

export const EFFECT_MAP: Record<string, EffectDefinition> = Object.fromEntries(EFFECTS.map((e) => [e.id, e]))

export * from './types'
