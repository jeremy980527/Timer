/**
 * 音色類音效：超重低音、清澈人聲、動感電音、搖滾音效
 */
import { biquad, createMidSide, dbToGain, disconnectAll, gain, makeSaturationCurve, smoothSet, type Ctx } from '../dsp'
import type { EffectDefinition, EffectInstance, EffectParams } from './types'

/* ===================================================================== *
 * 超重低音
 *
 * 兩條並行路徑：
 *  A. 主路徑：低頻棚架（lowshelf）直接提升低頻 + 中低頻 (~300Hz) 微降避免混濁
 *  B. 心理聲學低音：把低頻抽出來過飽和曲線產生「諧波」，再用高通只留下諧波。
 *     小喇叭/耳機播不出 40Hz，但大腦聽到 80/120Hz 諧波會「腦補」出基頻，
 *     低音聽起來更下潛、更有衝擊感。
 * 最後經壓縮器控制動態，避免低頻把整體推到削波。
 * ===================================================================== */
export const superBass: EffectDefinition = {
  id: 'superBass',
  name: '超重低音',
  description: '強勁下潛的低頻與衝擊力，鼓點更有力',
  glyph: 'BASS',
  colors: ['#ff416c', '#7a1cac'],
  badge: 'SVIP',
  params: [
    { key: 'bass', label: '低音增益', min: 0, max: 14, step: 0.5, default: 8, unit: 'dB' },
    { key: 'freq', label: '低音頻點', min: 40, max: 140, step: 1, default: 75, unit: 'Hz' },
    { key: 'punch', label: '衝擊感', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  create(ctx: Ctx, params: EffectParams): EffectInstance {
    const input = gain(ctx)
    const output = gain(ctx)

    // A. 主路徑
    const shelf = biquad(ctx, 'lowshelf', params.freq, params.bass)
    const sub = biquad(ctx, 'peaking', params.freq * 0.7, params.bass * 0.35, 1.2)
    const mud = biquad(ctx, 'peaking', 320, -1.5, 1)
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.knee.value = 8
    comp.ratio.value = 3
    comp.attack.value = 0.02
    comp.release.value = 0.2
    const trim = gain(ctx)
    input.connect(shelf).connect(sub).connect(mud).connect(comp).connect(trim).connect(output)

    // B. 諧波產生
    const bassLp = biquad(ctx, 'lowpass', params.freq * 1.4, 0, 0.9)
    const shaper = ctx.createWaveShaper()
    shaper.curve = makeSaturationCurve(0.7, 0.15)
    shaper.oversample = '4x'
    const harmHp = biquad(ctx, 'highpass', params.freq * 1.2, 0, 0.8)
    const harmLp = biquad(ctx, 'lowpass', 900)
    const harmGain = gain(ctx)
    input.connect(bassLp).connect(shaper).connect(harmHp).connect(harmLp).connect(harmGain).connect(comp)

    const update = (p: EffectParams) => {
      smoothSet(shelf.frequency, p.freq, ctx)
      smoothSet(shelf.gain, p.bass, ctx)
      smoothSet(sub.frequency, p.freq * 0.7, ctx)
      smoothSet(sub.gain, p.bass * 0.35, ctx)
      smoothSet(bassLp.frequency, p.freq * 1.4, ctx)
      smoothSet(harmHp.frequency, p.freq * 1.2, ctx)
      smoothSet(harmGain.gain, p.punch * 0.45, ctx)
      // 增益補償：低音拉越高，整體略降，保持響度一致
      smoothSet(trim.gain, dbToGain(-p.bass * 0.3), ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose: () => disconnectAll(input, output, shelf, sub, mud, comp, trim, bassLp, shaper, harmHp, harmLp, harmGain),
    }
  },
}

/* ===================================================================== *
 * 清澈人聲
 *
 * 原理：流行音樂混音時主唱幾乎都在正中央（Mid），伴奏、和聲、殘響
 * 分布在兩側（Side）。用 Mid/Side 矩陣拆開：
 *   - Mid：衰減大鼓/貝斯所在的低頻、削減 300Hz 混濁、提升 1k~3k 人聲
 *          辨識度與 10k 齒音空氣感
 *   - Side：依「伴奏削弱」比例降低
 * 解碼回立體聲後，人聲明顯往前站、伴奏退後。
 * ===================================================================== */
export const clearVocal: EffectDefinition = {
  id: 'clearVocal',
  name: '清澈人聲',
  description: '突出人聲細節、削弱伴奏，歌聲更清晰透亮',
  glyph: 'VOX',
  colors: ['#43e97b', '#38a3d1'],
  badge: 'SVIP',
  params: [
    { key: 'vocal', label: '人聲突出', min: 0, max: 12, step: 0.5, default: 6, unit: 'dB' },
    { key: 'reduce', label: '伴奏削弱', min: 0, max: 1, step: 0.01, default: 0.55 },
    { key: 'air', label: '空氣感', min: 0, max: 8, step: 0.5, default: 2.5, unit: 'dB' },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    const output = gain(ctx)
    const ms = createMidSide(ctx)
    input.connect(ms.input)

    // Mid 處理鏈
    const lowCut = biquad(ctx, 'lowshelf', 140, 0)
    const mud = biquad(ctx, 'peaking', 300, -2.5, 1)
    const body = biquad(ctx, 'peaking', 1000, 0, 0.8)
    const presence = biquad(ctx, 'peaking', 2800, 0, 1)
    const air = biquad(ctx, 'highshelf', 9500, 0)
    ms.mid.connect(lowCut).connect(mud).connect(body).connect(presence).connect(air)

    // Side 處理
    const sideGain = gain(ctx)
    ms.side.connect(sideGain)

    const decoded = ms.decode(air, sideGain)
    const trim = gain(ctx)
    decoded.connect(trim).connect(output)

    const update = (p: EffectParams) => {
      smoothSet(lowCut.gain, -p.reduce * 9, ctx)
      smoothSet(body.gain, p.vocal * 0.35, ctx)
      smoothSet(presence.gain, p.vocal * 0.7, ctx)
      smoothSet(air.gain, p.air, ctx)
      smoothSet(sideGain.gain, 1 - p.reduce * 0.85, ctx)
      smoothSet(trim.gain, dbToGain(-p.vocal * 0.25), ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose: () => disconnectAll(input, output, lowCut, mud, body, presence, air, sideGain, decoded, trim, ...ms.nodes),
    }
  },
}

/* ===================================================================== *
 * 動感電音
 *
 *  1. 「V 型」EQ：強化 60Hz 底鼓、挖掉 500Hz 中頻、提亮 8kHz
 *  2. Pumping（側鏈壓縮感）：用與 BPM 同步的鋸齒波 LFO 調變增益，
 *     每拍開頭音量下沉、隨即回升，重現 EDM 經典的「呼吸」律動
 *  3. Side 擴寬 + 壓縮器讓整體更緊實、更有能量
 * ===================================================================== */
export const electro: EffectDefinition = {
  id: 'electro',
  name: '動感電音',
  description: '強化節拍與律動呼吸感，瞬間點燃派對氣氛',
  glyph: 'EDM',
  colors: ['#f953c6', '#5b2cff'],
  badge: 'SVIP',
  params: [
    { key: 'bass', label: '鼓點強度', min: 0, max: 12, step: 0.5, default: 7, unit: 'dB' },
    { key: 'sparkle', label: '高頻亮度', min: 0, max: 10, step: 0.5, default: 5, unit: 'dB' },
    { key: 'pump', label: '律動呼吸', min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: 'bpm', label: '節拍速度', min: 80, max: 160, step: 1, default: 124, unit: 'BPM' },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    const output = gain(ctx)

    const kick = biquad(ctx, 'peaking', 60, 0, 1.1)
    const scoop = biquad(ctx, 'peaking', 500, -3, 0.8)
    const sparkle = biquad(ctx, 'highshelf', 8000, 0)

    const ms = createMidSide(ctx)
    const sideGain = gain(ctx, 1.35)
    ms.side.connect(sideGain)
    const widened = ms.decode(ms.mid, sideGain)

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -18
    comp.ratio.value = 4
    comp.attack.value = 0.005
    comp.release.value = 0.12
    comp.knee.value = 6

    // Pump：pumpGain.gain = 基準值 + LFO × 深度
    const pumpGain = gain(ctx)
    const lfo = ctx.createOscillator()
    lfo.type = 'sawtooth' // 由 -1 爬升到 1：拍首最低、拍尾最高
    const lfoDepth = gain(ctx, 0)
    lfo.connect(lfoDepth).connect(pumpGain.gain)
    lfo.start()

    const trim = gain(ctx)
    input.connect(kick).connect(scoop).connect(sparkle).connect(ms.input)
    widened.connect(comp).connect(pumpGain).connect(trim).connect(output)

    const update = (p: EffectParams) => {
      smoothSet(kick.gain, p.bass, ctx)
      smoothSet(sparkle.gain, p.sparkle, ctx)
      smoothSet(lfo.frequency, p.bpm / 60, ctx, 0.05)
      const depth = p.pump * 0.35
      smoothSet(lfoDepth.gain, depth, ctx)
      smoothSet(pumpGain.gain, 1 - depth, ctx) // 基準下移，峰值不超過 1
      smoothSet(trim.gain, dbToGain(1.5 + p.pump * 2 - p.bass * 0.15), ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose() {
        try {
          lfo.stop()
        } catch {
          /* noop */
        }
        disconnectAll(input, output, kick, scoop, sparkle, sideGain, widened, comp, pumpGain, lfo, lfoDepth, trim, ...ms.nodes)
      },
    }
  },
}

/* ===================================================================== *
 * 搖滾音效
 *
 *  1. 搖滾 EQ：100Hz 底鼓/貝斯厚度、400Hz 去紙箱聲、2.5kHz 吉他與人聲咬勁、
 *     6kHz 鈸片亮度
 *  2. 並行飽和（parallel saturation）：乾聲 + 過驅動訊號混合，
 *     增加諧波密度與「破音」質感又不失清晰
 *  3. 中速壓縮讓鼓組更有打擊感
 * ===================================================================== */
export const rock: EffectDefinition = {
  id: 'rock',
  name: '搖滾音效',
  description: '厚實鼓組與吉他咬勁，充滿力量的搖滾現場',
  glyph: 'ROCK',
  colors: ['#f12711', '#f5af19'],
  badge: 'SVIP',
  params: [
    { key: 'drive', label: '失真驅動', min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: 'low', label: '低頻厚度', min: 0, max: 10, step: 0.5, default: 4, unit: 'dB' },
    { key: 'presence', label: '吉他咬勁', min: 0, max: 10, step: 0.5, default: 4, unit: 'dB' },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    const output = gain(ctx)

    const low = biquad(ctx, 'peaking', 100, 0, 0.9)
    const boxy = biquad(ctx, 'peaking', 400, -2.5, 1)
    const bite = biquad(ctx, 'peaking', 2500, 0, 1)
    const cymbal = biquad(ctx, 'highshelf', 6000, 0)
    const eqOut = gain(ctx)
    input.connect(low).connect(boxy).connect(bite).connect(cymbal).connect(eqOut)

    // 並行飽和
    const preDrive = gain(ctx)
    const shaper = ctx.createWaveShaper()
    shaper.oversample = '4x'
    const driveTone = biquad(ctx, 'lowpass', 7000) // 削掉失真產生的刺耳高頻
    const driveGain = gain(ctx)
    eqOut.connect(preDrive).connect(shaper).connect(driveTone).connect(driveGain)

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.ratio.value = 4
    comp.attack.value = 0.01
    comp.release.value = 0.15
    const trim = gain(ctx)
    eqOut.connect(comp)
    driveGain.connect(comp)
    comp.connect(trim).connect(output)

    let lastDrive = -1
    const update = (p: EffectParams) => {
      smoothSet(low.gain, p.low, ctx)
      smoothSet(bite.gain, p.presence, ctx)
      smoothSet(cymbal.gain, p.presence * 0.6, ctx)
      if (Math.abs(p.drive - lastDrive) > 0.01) {
        shaper.curve = makeSaturationCurve(0.3 + p.drive * 0.7, 0.05)
        lastDrive = p.drive
      }
      smoothSet(preDrive.gain, 1 + p.drive * 2, ctx)
      smoothSet(driveGain.gain, p.drive * 0.45, ctx)
      smoothSet(trim.gain, dbToGain(2 - p.low * 0.2), ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose: () => disconnectAll(input, output, low, boxy, bite, cymbal, eqOut, preDrive, shaper, driveTone, driveGain, comp, trim),
    }
  },
}
