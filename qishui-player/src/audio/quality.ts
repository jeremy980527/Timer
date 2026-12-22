/**
 * 音質處理模式（對應官方「音質」分頁）
 *
 * 注意：這裡「不會」取得或解鎖任何更高位元率的官方音軌，來源音質取決於
 * qishui-api 回傳的公開音訊。以下模式全部是用戶端的訊號處理，用來
 * 改善有損壓縮音源的聽感：
 *
 *  - 標準        直通，不處理
 *  - 高清修復    高頻激勵器（exciter）：對 6kHz 以上做輕微飽和產生諧波，
 *               補回有損壓縮削掉的「空氣感」與細節
 *  - 智慧響度    慢速 AGC（自動增益）：不同歌曲的響度差異被拉近，切歌不用一直調音量
 *  - 母帶級      三段式多頻段壓縮（Linkwitz-Riley 分頻 200Hz / 3kHz），
 *               各頻段獨立控制動態，聲音更緊實、平衡、「有成品感」
 */
import { biquad, dbToGain, disconnectAll, gain, makeSaturationCurve, type Ctx } from './dsp'
import type { EffectDefinition } from './effects/types'

export const qualityStandard: EffectDefinition = {
  id: 'standard',
  name: '標準',
  description: '原始音源直出，零處理延遲',
  glyph: 'SQ',
  colors: ['#3a3f4b', '#1f232b'],
  params: [],
  create(ctx) {
    const n = gain(ctx)
    return { input: n, output: n, update() {}, dispose: () => n.disconnect() }
  },
}

export const qualityHq: EffectDefinition = {
  id: 'hq',
  name: '高清修復',
  description: '高頻諧波激勵，補回壓縮音源流失的細節與空氣感',
  glyph: 'HQ',
  colors: ['#00b4db', '#0083b0'],
  badge: 'SVIP',
  params: [],
  create(ctx: Ctx) {
    const input = gain(ctx)
    const output = gain(ctx)
    input.connect(output) // 乾聲
    const hp = biquad(ctx, 'highpass', 6000, 0, 0.7)
    const drive = gain(ctx, 4)
    const shaper = ctx.createWaveShaper()
    shaper.curve = makeSaturationCurve(0.6, 0.1)
    shaper.oversample = '4x'
    const hp2 = biquad(ctx, 'highpass', 7000, 0, 0.7) // 只保留新產生的高頻諧波
    const mix = gain(ctx, 0.08)
    const shelf = biquad(ctx, 'highshelf', 12000, 1.5)
    input.connect(hp).connect(drive).connect(shaper).connect(hp2).connect(mix).connect(shelf).connect(output)
    return { input, output, update() {}, dispose: () => disconnectAll(input, output, hp, drive, shaper, hp2, mix, shelf) }
  },
}

export const qualityLoudness: EffectDefinition = {
  id: 'loudness',
  name: '智慧響度',
  description: '自動平衡每首歌的音量，切歌不再忽大忽小',
  glyph: 'LUFS',
  colors: ['#8e2de2', '#4a00e0'],
  params: [],
  create(ctx) {
    const input = gain(ctx)
    const comp = ctx.createDynamicsCompressor()
    // 低門檻、低比例、軟膝、慢速釋放 → 類似 AGC 的整體響度拉平
    comp.threshold.value = -30
    comp.knee.value = 24
    comp.ratio.value = 2.5
    comp.attack.value = 0.08
    comp.release.value = 0.6
    const makeup = gain(ctx, dbToGain(6))
    input.connect(comp).connect(makeup)
    return { input, output: makeup, update() {}, dispose: () => disconnectAll(input, comp, makeup) }
  },
}

/** Linkwitz-Riley 4 階 = 兩個 Butterworth 2 階串接，分頻點相加後振幅平坦 */
function lr4(ctx: Ctx, type: 'lowpass' | 'highpass', freq: number): [BiquadFilterNode, BiquadFilterNode] {
  const a = biquad(ctx, type, freq, 0, Math.SQRT1_2)
  const b = biquad(ctx, type, freq, 0, Math.SQRT1_2)
  a.connect(b)
  return [a, b]
}

export const qualityMaster: EffectDefinition = {
  id: 'master',
  name: '母帶級',
  description: '多頻段動態處理，聲音緊實飽滿、層次分明',
  glyph: 'MQA',
  colors: ['#f7971e', '#ffd200'],
  badge: 'SVIP',
  params: [],
  create(ctx) {
    const input = gain(ctx)
    const output = gain(ctx)
    const nodes: AudioNode[] = [input, output]

    const band = (filters: BiquadFilterNode[][], threshold: number, ratio: number, attack: number, release: number, makeupDb: number) => {
      let last: AudioNode = input
      for (const [a, b] of filters) {
        last.connect(a)
        last = b
        nodes.push(a, b)
      }
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = threshold
      comp.ratio.value = ratio
      comp.attack.value = attack
      comp.release.value = release
      comp.knee.value = 6
      const mk = gain(ctx, dbToGain(makeupDb))
      last.connect(comp).connect(mk).connect(output)
      nodes.push(comp, mk)
    }
    // 低頻 < 200Hz：慢速、較重壓縮 → 低音穩定
    band([lr4(ctx, 'lowpass', 200)], -22, 3, 0.03, 0.25, 3)
    // 中頻 200Hz~3kHz：輕壓縮 → 人聲穩定
    band([lr4(ctx, 'highpass', 200), lr4(ctx, 'lowpass', 3000)], -20, 2, 0.015, 0.15, 2.5)
    // 高頻 > 3kHz：快速 → 控制齒音同時提亮
    band([lr4(ctx, 'highpass', 3000)], -24, 2.5, 0.005, 0.1, 3.5)

    return { input, output, update() {}, dispose: () => disconnectAll(...nodes) }
  },
}

export const QUALITY_MODES: EffectDefinition[] = [qualityStandard, qualityHq, qualityLoudness, qualityMaster]
export const QUALITY_MAP: Record<string, EffectDefinition> = Object.fromEntries(QUALITY_MODES.map((q) => [q.id, q]))
