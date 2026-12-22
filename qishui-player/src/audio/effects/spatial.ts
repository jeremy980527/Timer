/**
 * 空間類音效：360 環繞、3D 音效、HIFI 現場
 */
import {
  biquad,
  cosineWave,
  createMidSide,
  disconnectAll,
  gain,
  makeImpulseResponse,
  smoothSet,
  type Ctx,
} from '../dsp'
import type { EffectDefinition, EffectInstance, EffectParams } from './types'

/* ===================================================================== *
 * 360 環繞
 *
 * 原理（經典「8D 音樂」做法）：
 *  1. 把立體聲降混成單聲道，當成一個虛擬音源，放進 HRTF（頭部相關傳輸函數）
 *     PannerNode，讓它以聽者為圓心繞圈旋轉（前 → 右 → 後 → 左）。
 *     旋轉由兩個「互為正交」的低頻振盪器（sin / cos）直接驅動 Panner 的
 *     positionX / positionZ AudioParam —— 全部在音訊執行緒完成，不佔主執行緒、
 *     不會因 UI 卡頓而跳動。
 *     （注意：不能把 L、R 當兩個相對的音源一起轉 —— 人聲等中置內容 L=R，
 *      兩個鏡像位置的音源會互相抵消，聽不出旋轉。）
 *  2. 保留部分原始立體聲乾聲，維持清晰度與伴奏寬度。
 *  3. 疊加小房間殘響，增加包圍感。
 * ===================================================================== */
export const surround360: EffectDefinition = {
  id: 'surround360',
  name: '360 環繞',
  description: '聲音環繞頭部旋轉，打造全方位沉浸聲場',
  glyph: '360°',
  colors: ['#7b5cff', '#2fd2ff'],
  badge: 'SVIP',
  headphones: true,
  params: [
    { key: 'speed', label: '旋轉速度', min: 0.02, max: 0.5, step: 0.01, default: 0.1, unit: 'Hz' },
    { key: 'width', label: '環繞強度', min: 0, max: 1, step: 0.01, default: 0.75 },
    { key: 'space', label: '空間感', min: 0, max: 1, step: 0.01, default: 0.3 },
  ],
  create(ctx: Ctx, params: EffectParams): EffectInstance {
    const RADIUS = 1.6
    const input = gain(ctx)
    input.channelCount = 2
    input.channelCountMode = 'explicit'
    const output = gain(ctx)

    // 乾聲（原始立體聲）
    const dry = gain(ctx)
    input.connect(dry).connect(output)

    // 降混為單聲道 → 旋轉的 HRTF 音源
    const mono = gain(ctx)
    mono.channelCount = 1
    mono.channelCountMode = 'explicit'
    mono.channelInterpretation = 'speakers' // L/R 平均降混
    const panner = ctx.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = 1
    panner.rolloffFactor = 0.3
    panner.positionY.value = 0
    const wet = gain(ctx)
    input.connect(mono).connect(panner).connect(wet).connect(output)

    // 正交振盪器：x = R·sinθ、z = −R·cosθ（θ=0 時在正前方，順時針繞行）
    const sinOsc = ctx.createOscillator()
    sinOsc.type = 'sine'
    const cosOsc = ctx.createOscillator()
    cosOsc.setPeriodicWave(cosineWave(ctx))
    const modX = gain(ctx, RADIUS)
    const modZ = gain(ctx, -RADIUS)
    panner.positionX.value = 0 // 由振盪器完全接管
    panner.positionZ.value = 0
    sinOsc.connect(modX).connect(panner.positionX)
    cosOsc.connect(modZ).connect(panner.positionZ)
    sinOsc.start()
    cosOsc.start()

    // 小房間殘響
    const reverb = ctx.createConvolver()
    reverb.buffer = makeImpulseResponse(ctx, { duration: 1.4, decay: 3.2, preDelay: 0.015, damping: 0.6, seed: 360 })
    const reverbGain = gain(ctx)
    wet.connect(reverb).connect(reverbGain).connect(output)

    const update = (p: EffectParams) => {
      smoothSet(sinOsc.frequency, p.speed, ctx, 0.2)
      smoothSet(cosOsc.frequency, p.speed, ctx, 0.2)
      // HRTF 會讓音量略降，給予補償
      smoothSet(wet.gain, p.width * 1.3, ctx)
      smoothSet(dry.gain, 1 - p.width * 0.75, ctx)
      smoothSet(reverbGain.gain, p.space * 0.55, ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose() {
        try {
          sinOsc.stop()
          cosOsc.stop()
        } catch {
          /* noop */
        }
        disconnectAll(input, output, dry, mono, panner, wet, sinOsc, cosOsc, modX, modZ, reverb, reverbGain)
      },
    }
  },
}

/* ===================================================================== *
 * 3D 音效
 *
 * 原理（耳機外化 externalization）：
 *  1. 左右聲道各自進 HRTF Panner，放在前方 ±55°、略高於耳朵的位置，
 *     模擬「兩顆喇叭擺在前方」，聲音從腦中移到頭外。
 *  2. Mid/Side 擴寬：Side 加大並延遲數毫秒（Haas 效應）增加深度。
 *  3. 短早期反射殘響提供距離感。
 * ===================================================================== */
export const threeD: EffectDefinition = {
  id: 'threeD',
  name: '3D 音效',
  description: '立體定位聲像，聲音從耳機外的空間傳來',
  glyph: '3D',
  colors: ['#00c6a7', '#1e6fff'],
  badge: 'SVIP',
  headphones: true,
  params: [
    { key: 'depth', label: '立體深度', min: 0, max: 1, step: 0.01, default: 0.65 },
    { key: 'angle', label: '聲像角度', min: 20, max: 90, step: 1, default: 55, unit: '°' },
    { key: 'distance', label: '距離感', min: 0, max: 1, step: 0.01, default: 0.35 },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    input.channelCount = 2
    input.channelCountMode = 'explicit'
    const output = gain(ctx)

    // (1) HRTF 虛擬喇叭
    const splitter = ctx.createChannelSplitter(2)
    input.connect(splitter)
    const mk = () => {
      const p = ctx.createPanner()
      p.panningModel = 'HRTF'
      p.distanceModel = 'linear'
      p.refDistance = 1
      p.maxDistance = 100
      p.rolloffFactor = 0
      return p
    }
    const pL = mk()
    const pR = mk()
    splitter.connect(pL, 0)
    splitter.connect(pR, 1)
    const hrtfGain = gain(ctx)
    pL.connect(hrtfGain)
    pR.connect(hrtfGain)
    hrtfGain.connect(output)

    // (2) Mid/Side 擴寬 + Haas 延遲
    const ms = createMidSide(ctx)
    input.connect(ms.input)
    const sideGain = gain(ctx)
    const sideDelay = ctx.createDelay(0.05)
    sideDelay.delayTime.value = 0.008
    const sideHp = biquad(ctx, 'highpass', 180) // 低頻不擴寬，避免相位問題讓低音變虛
    ms.side.connect(sideHp).connect(sideDelay).connect(sideGain)
    const midGain = gain(ctx)
    ms.mid.connect(midGain)
    const msOut = ms.decode(midGain, sideGain)
    const widenGain = gain(ctx)
    msOut.connect(widenGain).connect(output)

    // (3) 早期反射
    const er = ctx.createConvolver()
    er.buffer = makeImpulseResponse(ctx, { duration: 0.45, decay: 4, preDelay: 0.008, damping: 0.4, earlyReflections: 16, seed: 3 })
    const erGain = gain(ctx)
    input.connect(er).connect(erGain).connect(output)

    const update = (p: EffectParams) => {
      const rad = (p.angle * Math.PI) / 180
      // 前方為 -Z；略高於耳朵 (y=0.25)
      pL.positionX.value = -Math.sin(rad)
      pL.positionZ.value = -Math.cos(rad)
      pL.positionY.value = 0.25
      pR.positionX.value = Math.sin(rad)
      pR.positionZ.value = -Math.cos(rad)
      pR.positionY.value = 0.25
      smoothSet(hrtfGain.gain, 0.35 + p.depth * 0.6, ctx)
      smoothSet(widenGain.gain, 0.9 - p.depth * 0.45, ctx)
      smoothSet(sideGain.gain, 1 + p.depth * 1.4, ctx)
      smoothSet(erGain.gain, p.distance * 0.6, ctx)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose: () => disconnectAll(input, output, splitter, pL, pR, hrtfGain, sideGain, sideDelay, sideHp, midGain, msOut, widenGain, er, erGain, ...ms.nodes),
    }
  },
}

/* ===================================================================== *
 * HIFI 現場
 *
 * 原理：模擬音樂廳 —— 預延遲 + 程式產生的大廳殘響（左右去相關、
 * 高頻隨時間衰減），殘響聲先經過低通（大廳空氣吸收）；
 * 乾聲則加一點「空氣感」高頻棚架與輕微擴寬，讓樂器像在舞台上展開。
 * ===================================================================== */
export const hifiLive: EffectDefinition = {
  id: 'hifiLive',
  name: 'HIFI 現場',
  description: '音樂廳級殘響與舞台寬度，彷彿置身演唱會現場',
  glyph: 'LIVE',
  colors: ['#ffb347', '#ff5e62'],
  badge: 'SVIP',
  params: [
    { key: 'hall', label: '現場感', min: 0, max: 1, step: 0.01, default: 0.4 },
    { key: 'size', label: '場館大小', min: 1, max: 4, step: 0.1, default: 2.4, unit: 's' },
    { key: 'clarity', label: '清晰度', min: 0, max: 6, step: 0.5, default: 2, unit: 'dB' },
  ],
  create(ctx, params) {
    const input = gain(ctx)
    input.channelCount = 2
    input.channelCountMode = 'explicit'
    const output = gain(ctx)

    // 乾聲：空氣感 + 輕微擴寬
    const air = biquad(ctx, 'highshelf', 9000, params.clarity)
    const presence = biquad(ctx, 'peaking', 3200, params.clarity * 0.4, 0.9)
    const ms = createMidSide(ctx)
    const sideG = gain(ctx, 1.15)
    ms.side.connect(sideG)
    const dryOut = ms.decode(ms.mid, sideG)
    const dryGain = gain(ctx)
    input.connect(air).connect(presence).connect(ms.input)
    dryOut.connect(dryGain).connect(output)

    // 殘響
    const preDelay = ctx.createDelay(0.2)
    preDelay.delayTime.value = 0.028
    const conv = ctx.createConvolver()
    let currentSize = -1
    const setSize = (size: number) => {
      if (Math.abs(size - currentSize) < 0.05) return
      currentSize = size
      conv.buffer = makeImpulseResponse(ctx, { duration: size, decay: 2.6, preDelay: 0, damping: 0.55, earlyReflections: 12, seed: 2024 })
    }
    setSize(params.size)
    const wetLp = biquad(ctx, 'lowpass', 8500)
    const wetHp = biquad(ctx, 'highpass', 150) // 殘響低頻太多會糊
    const wetGain = gain(ctx)
    input.connect(preDelay).connect(conv).connect(wetHp).connect(wetLp).connect(wetGain).connect(output)

    // IR 重新產生成本較高 → 拖動「場館大小」時做 debounce
    let sizeTimer: ReturnType<typeof setTimeout> | undefined
    const update = (p: EffectParams) => {
      smoothSet(air.gain, p.clarity, ctx)
      smoothSet(presence.gain, p.clarity * 0.4, ctx)
      smoothSet(wetGain.gain, p.hall * 0.9, ctx)
      smoothSet(dryGain.gain, 1 - p.hall * 0.3, ctx)
      clearTimeout(sizeTimer)
      sizeTimer = setTimeout(() => setSize(p.size), 150)
    }
    update(params)

    return {
      input,
      output,
      update,
      dispose() {
        clearTimeout(sizeTimer)
        disconnectAll(input, output, air, presence, sideG, dryOut, dryGain, preDelay, conv, wetLp, wetHp, wetGain, ...ms.nodes)
      },
    }
  },
}
