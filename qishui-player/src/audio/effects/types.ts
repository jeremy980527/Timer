/**
 * 音效模組介面
 *
 * 每個音效是一個「工廠」：create() 建立一組 Web Audio 節點，
 * 對外只暴露 input / output，引擎負責把它插進訊號鏈並做交叉淡化切換。
 */
import type { Ctx } from '../dsp'

export type EffectParams = Record<string, number>

export interface ParamSpec {
  key: string
  label: string
  min: number
  max: number
  step: number
  default: number
  unit?: string
}

export interface EffectInstance {
  input: AudioNode
  output: AudioNode
  /** 即時更新參數（需平滑過渡，不可重建節點造成斷音） */
  update(params: EffectParams): void
  /** 播放/暫停通知（例如黑膠雜訊只在播放時出現） */
  setPlaying?(playing: boolean): void
  /** 停止振盪器、中斷所有連線 */
  dispose(): void
}

export interface EffectDefinition {
  id: string
  name: string
  /** 卡片上的簡短說明 */
  description: string
  /** 卡片圖示文字 */
  glyph: string
  /** 卡片漸層色 [起, 迄] */
  colors: [string, string]
  /** 純裝飾的標籤（不做任何權限檢查） */
  badge?: 'SVIP' | 'NEW' | 'HOT'
  /** 建議搭配耳機 */
  headphones?: boolean
  params: ParamSpec[]
  create(ctx: Ctx, params: EffectParams): EffectInstance
}

export function defaultParams(def: Pick<EffectDefinition, 'params'>): EffectParams {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]))
}
