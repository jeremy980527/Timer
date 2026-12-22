/**
 * 復古唱片
 *
 * 模擬黑膠唱盤 + 老式放大器的聲音特徵：
 *  1. 頻寬限制：高通 40Hz（唱盤低頻滾降）＋ 低通 6~12kHz（老唱片高頻不足）
 *  2. 溫暖濾鏡：200Hz 棚架提升、3kHz 微降 → 「暖、圓、不刺」
 *  3. 磁帶/真空管飽和：非對稱 tanh 曲線，加入偶次諧波
 *  4. Wow & Flutter：用 LFO 微幅調變 DelayNode 的延遲時間 → 音高輕微飄移
 *     （wow 0.5Hz 慢速起伏、flutter 6Hz 快速顫動），模擬轉盤轉速不穩
 *  5. 聲場收窄：老唱片立體聲分離度較低
 *  6. 黑膠底噪：程式產生的嘶聲 + 爆裂聲 + 轉盤隆隆聲，循環播放，
 *     只在播放中出現（暫停時淡出）
 */
import {
  biquad,
  createMidSide,
  disconnectAll,
  gain,
  makeSaturationCurve,
  makeVinylNoiseBuffer,
  smoothSet,
} from '../dsp'
import type { EffectDefinition, EffectParams } from './types'

export const vinyl: EffectDefinition = {
  id: 'vinyl',
  name: '復古唱片',
  description: '黑膠沙沙聲與溫暖類比音色，重溫老唱機時光',
  glyph: 'LP',
  colors: ['#c79081', '#5d4037'],
  badge: 'SVIP',
  params: [
    { key: 'noise', label: '黑膠雜音', min: 0, max: 1, step: 0.01, default: 0.45 },
    { key: 'warmth', label: '溫暖度', min: 0, max: 1, step: 0.01, default: 0.6 },
    { key: 'wow', label: '轉速飄移', min: 0, max: 1, step: 0.01, default: 0.35 },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    const output = gain(ctx)

    // 1~2 頻寬與溫暖 EQ
    const hp = biquad(ctx, 'highpass', 40, 0, 0.6)
    const lp = biquad(ctx, 'lowpass', 9000, 0, 0.6)
    const warm = biquad(ctx, 'lowshelf', 200, 0)
    const soften = biquad(ctx, 'peaking', 3000, 0, 0.8)

    // 3 飽和
    const shaper = ctx.createWaveShaper()
    shaper.curve = makeSaturationCurve(0.25, 0.2)
    shaper.oversample = '2x'

    // 4 Wow & Flutter
    const delay = ctx.createDelay(0.05)
    delay.delayTime.value = 0.01
    const wowLfo = ctx.createOscillator()
    wowLfo.frequency.value = 0.55
    const wowDepth = gain(ctx, 0)
    const flutterLfo = ctx.createOscillator()
    flutterLfo.frequency.value = 6.2
    const flutterDepth = gain(ctx, 0)
    wowLfo.connect(wowDepth).connect(delay.delayTime)
    flutterLfo.connect(flutterDepth).connect(delay.delayTime)
    wowLfo.start()
    flutterLfo.start()

    // 5 聲場收窄
    const ms = createMidSide(ctx)
    const sideGain = gain(ctx)
    ms.side.connect(sideGain)
    const narrowed = ms.decode(ms.mid, sideGain)

    const trim = gain(ctx)
    input.connect(hp).connect(lp).connect(warm).connect(soften).connect(shaper).connect(delay).connect(ms.input)
    narrowed.connect(trim).connect(output)

    // 6 黑膠底噪（循環）
    const noiseSrc = ctx.createBufferSource()
    noiseSrc.buffer = makeVinylNoiseBuffer(ctx)
    noiseSrc.loop = true
    const noiseTone = biquad(ctx, 'bandpass', 2500, 0, 0.4)
    const noiseLevel = gain(ctx, 0)
    const noiseGate = gain(ctx, 0) // 播放狀態閘門
    noiseSrc.connect(noiseTone).connect(noiseLevel).connect(noiseGate).connect(output)
    noiseSrc.start()

    const update = (p: EffectParams) => {
      smoothSet(lp.frequency, 12000 - p.warmth * 6500, ctx)
      smoothSet(warm.gain, p.warmth * 4.5, ctx)
      smoothSet(soften.gain, -p.warmth * 2.5, ctx)
      smoothSet(wowDepth.gain, p.wow * 0.0018, ctx)
      smoothSet(flutterDepth.gain, p.wow * 0.00018, ctx)
      smoothSet(sideGain.gain, 0.75 - p.warmth * 0.25, ctx)
      smoothSet(noiseLevel.gain, p.noise * 0.8, ctx) // 預設約 -45 dBFS：聽得到但不搶戲
      smoothSet(trim.gain, 1 - p.warmth * 0.1, ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      setPlaying(playing: boolean) {
        smoothSet(noiseGate.gain, playing ? 1 : 0, ctx, 0.08)
      },
      dispose() {
        for (const s of [wowLfo, flutterLfo, noiseSrc]) {
          try {
            s.stop()
          } catch {
            /* noop */
          }
        }
        disconnectAll(input, output, hp, lp, warm, soften, shaper, delay, wowLfo, wowDepth, flutterLfo, flutterDepth, sideGain, narrowed, trim, noiseSrc, noiseTone, noiseLevel, noiseGate, ...ms.nodes)
      },
    }
  },
}
