/**
 * Web Audio DSP 工具
 *
 * 所有殘響脈衝響應（IR）、雜訊與失真曲線皆以程式產生，不需任何外部音檔。
 */

export type Ctx = BaseAudioContext

/* ---------------------------------------------------------------- 小工具 */

export const dbToGain = (db: number) => 10 ** (db / 20)

/** 平滑設定 AudioParam，避免切換參數時產生爆音（zipper noise） */
export function smoothSet(param: AudioParam, value: number, ctx: Ctx, timeConstant = 0.03) {
  const now = ctx.currentTime
  param.cancelScheduledValues(now)
  param.setTargetAtTime(value, now, timeConstant)
}

export function gain(ctx: Ctx, value = 1): GainNode {
  const g = ctx.createGain()
  g.gain.value = value
  return g
}

export function biquad(ctx: Ctx, type: BiquadFilterType, frequency: number, gainDb = 0, Q = 0.707): BiquadFilterNode {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = frequency
  f.gain.value = gainDb
  f.Q.value = Q
  return f
}

/** 依序串接節點，回傳 [第一個, 最後一個] */
export function chain(...nodes: AudioNode[]): [AudioNode, AudioNode] {
  for (let i = 0; i < nodes.length - 1; i += 1) nodes[i].connect(nodes[i + 1])
  return [nodes[0], nodes[nodes.length - 1]]
}

/** 安全中斷連線（重複 disconnect 不會丟錯） */
export function disconnectAll(...nodes: (AudioNode | undefined | null)[]) {
  for (const n of nodes) {
    try {
      n?.disconnect()
    } catch {
      /* already disconnected */
    }
  }
}

/* -------------------------------------------------------- 立體聲 Mid/Side */

/**
 * Mid/Side 編解碼矩陣
 *   編碼：M = (L+R)/2，S = (L−R)/2
 *   解碼：L = M + S，R = M − S
 * 人聲、貝斯、大鼓通常在 Mid；和聲、殘響、寬廣的伴奏多在 Side。
 * 呼叫端在 mid / side 之後自由插入處理，最後接到 decode() 回傳的 output。
 */
export interface MidSide {
  input: GainNode
  mid: GainNode
  side: GainNode
  /** 把處理後的 mid/side 節點解碼回立體聲 */
  decode(midOut: AudioNode, sideOut: AudioNode): AudioNode
  nodes: AudioNode[]
}

export function createMidSide(ctx: Ctx): MidSide {
  const input = gain(ctx)
  input.channelCount = 2
  input.channelCountMode = 'explicit'
  input.channelInterpretation = 'speakers' // 單聲道來源會自動升混為 L=R

  const splitter = ctx.createChannelSplitter(2)
  const mid = gain(ctx, 0.5)
  const side = gain(ctx, 0.5)
  const invR = gain(ctx, -0.5)
  const sideSum = gain(ctx, 1)
  for (const n of [mid, side, invR, sideSum]) {
    n.channelCount = 1
    n.channelCountMode = 'explicit'
  }
  input.connect(splitter)
  splitter.connect(mid, 0)
  splitter.connect(mid, 1)
  splitter.connect(side, 0)
  splitter.connect(invR, 1)
  invR.connect(sideSum)
  side.connect(sideSum)

  const nodes: AudioNode[] = [input, splitter, mid, side, invR, sideSum]

  return {
    input,
    mid,
    // side 對外輸出的是 sideSum（已包含 −R），呼叫端從這裡接
    side: sideSum,
    nodes,
    decode(midOut: AudioNode, sideOut: AudioNode) {
      const merger = ctx.createChannelMerger(2)
      const invSide = gain(ctx, -1)
      midOut.connect(merger, 0, 0)
      midOut.connect(merger, 0, 1)
      sideOut.connect(merger, 0, 0)
      sideOut.connect(invSide)
      invSide.connect(merger, 0, 1)
      nodes.push(merger, invSide)
      return merger
    },
  }
}

/* -------------------------------------------------------------- 殘響 IR */

export interface ImpulseOptions {
  /** 殘響長度（秒），約等於 RT60 */
  duration: number
  /** 衰減曲線指數，越大衰減越快 */
  decay?: number
  /** 預延遲（秒） */
  preDelay?: number
  /** 高頻阻尼 0~1：越大高頻衰減越快（模擬空氣與牆面吸音） */
  damping?: number
  /** 早期反射數量 */
  earlyReflections?: number
  seed?: number
}

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) / 4294967296) * 2 - 1
  }
}

/**
 * 產生立體聲殘響脈衝響應：
 *  - 左右聲道使用不同的雜訊種子 → 去相關，形成寬廣的空間感
 *  - 時變一階低通 → 越晚的殘響越悶（模擬高頻吸收）
 *  - 前段加入稀疏的早期反射脈衝 → 提供房間大小的線索
 */
export function makeImpulseResponse(ctx: Ctx, opts: ImpulseOptions): AudioBuffer {
  const { duration, decay = 3, preDelay = 0.01, damping = 0.5, earlyReflections = 8, seed = 1234 } = opts
  const rate = ctx.sampleRate
  const length = Math.max(1, Math.floor(rate * (duration + preDelay)))
  const buffer = ctx.createBuffer(2, length, rate)
  const pre = Math.floor(rate * preDelay)

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch)
    const rand = rng(seed + ch * 7919)
    let lp = 0
    for (let i = pre; i < length; i += 1) {
      const t = (i - pre) / (length - pre)
      const env = (1 - t) ** decay
      // 阻尼係數隨時間增加：開頭明亮，尾端暗
      const coeff = 1 - Math.min(0.97, damping * t * 0.95 + 0.02)
      lp += coeff * (rand() - lp)
      data[i] = lp * env
    }
    // 早期反射
    for (let k = 0; k < earlyReflections; k += 1) {
      const pos = pre + Math.floor(rate * (0.004 + Math.abs(rand()) * 0.06))
      if (pos < length) data[pos] += rand() * 0.6 * (1 - k / earlyReflections)
    }
    // 正規化，讓不同長度的 IR 輸出音量接近
    let energy = 0
    for (let i = 0; i < length; i += 1) energy += data[i] * data[i]
    const norm = energy > 0 ? 1 / Math.sqrt(energy) : 1
    for (let i = 0; i < length; i += 1) data[i] *= norm * 0.9
  }
  return buffer
}

/* -------------------------------------------------------------- 失真曲線 */

/**
 * 軟削波（tanh）飽和曲線：amount 0~1。
 * 產生偶/奇次諧波 → 溫暖、厚實（類比磁帶/真空管感）。
 * asymmetry > 0 時加入偶次諧波，更像磁帶。
 */
export function makeSaturationCurve(amount: number, asymmetry = 0, samples = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples)
  const k = 1 + amount * 12
  const norm = Math.tanh(k)
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1
    const y = Math.tanh(k * (x + asymmetry * x * x)) / norm
    curve[i] = y
  }
  return curve
}

/* -------------------------------------------------------------- 黑膠雜訊 */

/**
 * 黑膠底噪：嘶聲（粉紅雜訊）+ 隨機爆裂聲（crackle）+ 轉盤低頻隆隆聲。
 * 產生數秒後循環播放；長度取非整數秒避免聽出規律。
 */
export function makeVinylNoiseBuffer(ctx: Ctx, seconds = 7.3, seed = 42): AudioBuffer {
  const rate = ctx.sampleRate
  const length = Math.floor(rate * seconds)
  const buffer = ctx.createBuffer(2, length, rate)
  const rotation = 33.333 / 60 // 每秒轉數（33⅓ RPM）
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch)
    const rand = rng(seed + ch * 31)
    // Paul Kellet 粉紅雜訊濾波器狀態
    let b0 = 0
    let b1 = 0
    let b2 = 0
    for (let i = 0; i < length; i += 1) {
      const white = rand()
      b0 = 0.99765 * b0 + white * 0.099046
      b1 = 0.963 * b1 + white * 0.2965164
      b2 = 0.57 * b2 + white * 1.0526913
      const pink = (b0 + b1 + b2 + white * 0.1848) * 0.05
      const t = i / rate
      const rumble = Math.sin(2 * Math.PI * rotation * t) * 0.02 + Math.sin(2 * Math.PI * 18 * t) * 0.006
      data[i] = pink * 0.35 + rumble
    }
    // crackle：稀疏、短促、帶衰減的脈衝
    const pops = Math.floor(seconds * 9)
    for (let p = 0; p < pops; p += 1) {
      const pos = Math.floor(((rand() + 1) / 2) * (length - 200))
      const amp = (0.25 + Math.abs(rand()) * 0.75) * (Math.abs(rand()) > 0.92 ? 1 : 0.35)
      const len = 20 + Math.floor(Math.abs(rand()) * 120)
      for (let j = 0; j < len; j += 1) data[pos + j] += rand() * amp * Math.exp(-j / (len / 4))
    }
  }
  return buffer
}

/** 產生 cosine 波形（用於讓 Oscillator 輸出與 sine 正交的 cos，驅動 360 旋轉） */
export function cosineWave(ctx: Ctx): PeriodicWave {
  // real[1]=1 → cos(ωt)
  return ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]), { disableNormalization: true })
}
