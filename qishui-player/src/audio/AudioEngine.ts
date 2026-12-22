/**
 * 音訊引擎
 *
 * 訊號鏈：
 *
 *   <audio> ─► MediaElementSource ─► 輸入級(強制立體聲, -2dB 預留空間)
 *        ─► [音質插槽] ─► [音效插槽] ─► 10 段 EQ ─► 限幅器 ─► 音量 ─► 分析器 ─► 喇叭
 *
 * 「插槽」(Slot) 負責即時切換：新舊兩組節點並聯，用等功率曲線在 150ms 內
 * 交叉淡化，淡化完成後才拆除舊節點 → 切換音效時音樂不中斷、不爆音。
 *
 * 穩定性優先：若瀏覽器不支援或 AudioContext 建立失敗，<audio> 仍可直接播放（無音效）。
 */
import { biquad, dbToGain, disconnectAll, gain, smoothSet } from './dsp'
import { EFFECT_MAP, original, type EffectDefinition, type EffectInstance, type EffectParams } from './effects'
import { QUALITY_MAP, qualityStandard } from './quality'

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

const FADE_S = 0.15

function equalPowerCurve(fadeIn: boolean, from = fadeIn ? 0 : 1): Float32Array<ArrayBuffer> {
  const n = 64
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1)
    curve[i] = fadeIn ? Math.sin((t * Math.PI) / 2) : from * Math.cos((t * Math.PI) / 2)
  }
  return curve
}

interface SlotEntry {
  def: EffectDefinition
  inst: EffectInstance
  fader: GainNode
}

/** 可熱插拔的處理插槽 */
class Slot {
  current: SlotEntry | null = null
  private playing = false

  constructor(
    private ctx: AudioContext,
    private input: AudioNode,
    private output: AudioNode,
  ) {}

  set(def: EffectDefinition, params: EffectParams) {
    const { ctx } = this
    const inst = def.create(ctx, params)
    const fader = gain(ctx, 0)
    this.input.connect(inst.input)
    inst.output.connect(fader)
    fader.connect(this.output)
    inst.setPlaying?.(this.playing)

    const now = ctx.currentTime
    const old = this.current
    if (!old) {
      fader.gain.value = 1 // 第一次建立不需淡入
    } else {
      fader.gain.setValueCurveAtTime(equalPowerCurve(true), now, FADE_S)
      const from = old.fader.gain.value
      old.fader.gain.cancelScheduledValues(now)
      try {
        old.fader.gain.setValueCurveAtTime(equalPowerCurve(false, from), now, FADE_S)
      } catch {
        // 快速連續切換時，前一段淡入曲線可能仍在進行而無法重疊排程 → 改用指數趨近
        old.fader.gain.setTargetAtTime(0, now, FADE_S / 4)
      }
      // 淡出完成後拆除；Context 暫停時 currentTime 不前進，用 setTimeout 確保最終會回收
      setTimeout(() => {
        try {
          this.input.disconnect(old.inst.input)
        } catch {
          /* already gone */
        }
        old.inst.dispose()
        old.fader.disconnect()
      }, FADE_S * 1000 + 100)
    }
    this.current = { def, inst, fader }
  }

  update(params: EffectParams) {
    this.current?.inst.update(params)
  }

  setPlaying(playing: boolean) {
    this.playing = playing
    this.current?.inst.setPlaying?.(playing)
  }
}

export interface EngineEvents {
  onTime?(currentS: number, durationS: number): void
  onPlayState?(playing: boolean): void
  onEnded?(): void
  onError?(message: string): void
  onLoading?(loading: boolean): void
}

export class AudioEngine {
  readonly audio: HTMLAudioElement
  private ctx: AudioContext | null = null
  private source: MediaElementAudioSourceNode | null = null
  /** 訊號鏈入口：內建 <audio> 或外部音源（系統聲音）都接在這裡 */
  private inputStage: GainNode | null = null
  private externalSource: MediaStreamAudioSourceNode | null = null
  private externalStream: MediaStream | null = null
  private levelBuf: Uint8Array<ArrayBuffer> | null = null
  private qualitySlot: Slot | null = null
  private effectSlot: Slot | null = null
  private eqFilters: BiquadFilterNode[] = []
  private volumeNode: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private events: EngineEvents = {}

  // 在 Context 建立前先記住設定，建立後一次套用
  private pending = {
    effect: original as EffectDefinition,
    effectParams: {} as EffectParams,
    quality: qualityStandard as EffectDefinition,
    eq: EQ_BANDS.map(() => 0),
    volume: 0.8,
  }

  constructor() {
    this.audio = new Audio()
    this.audio.crossOrigin = 'anonymous' // 必要：否則 Web Audio 取不到跨網域音訊樣本
    this.audio.preload = 'auto'
    this.bindMediaEvents()
  }

  setEvents(events: EngineEvents) {
    this.events = events
  }

  /** Web Audio 是否可用（建立失敗時退回純 <audio> 播放） */
  get processingAvailable() {
    return this.ctx !== null
  }

  get sampleRate() {
    return this.ctx?.sampleRate ?? 0
  }

  /**
   * 建立 AudioContext 與訊號鏈。必須在使用者手勢（點擊播放）中呼叫，
   * 否則瀏覽器自動播放政策會讓 Context 停在 suspended。
   */
  ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return this.ctx
    }
    try {
      // interactive：擷取系統聲音時延遲較低；一般播放也沒有副作用
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      const source = ctx.createMediaElementSource(this.audio)

      const inputStage = gain(ctx, dbToGain(-2))
      inputStage.channelCount = 2
      inputStage.channelCountMode = 'explicit'
      inputStage.channelInterpretation = 'speakers'

      const qualityOut = gain(ctx)
      const effectOut = gain(ctx)

      this.eqFilters = EQ_BANDS.map((f, i) =>
        biquad(ctx, i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking', f, 0, 1.1),
      )

      // 限幅器：音效疊加後可能超過 0dBFS，最後一道防線避免削波破音
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -1.5
      limiter.knee.value = 0
      limiter.ratio.value = 20
      limiter.attack.value = 0.002
      limiter.release.value = 0.1

      const volume = gain(ctx, this.pending.volume)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.78

      source.connect(inputStage)
      let last: AudioNode = effectOut
      for (const f of this.eqFilters) {
        last.connect(f)
        last = f
      }
      last.connect(limiter).connect(volume).connect(analyser).connect(ctx.destination)

      this.ctx = ctx
      this.source = source
      this.inputStage = inputStage
      this.volumeNode = volume
      this.analyser = analyser
      this.qualitySlot = new Slot(ctx, inputStage, qualityOut)
      this.effectSlot = new Slot(ctx, qualityOut, effectOut)

      // 原本 <audio>.volume 控制音量；改由 GainNode 控制，元素音量固定 1
      this.audio.volume = 1
      this.qualitySlot.set(this.pending.quality, {})
      this.effectSlot.set(this.pending.effect, this.pending.effectParams)
      this.setEq(this.pending.eq)
      this.effectSlot.setPlaying(!this.audio.paused)
      return ctx
    } catch (error) {
      console.warn('[AudioEngine] Web Audio 不可用，退回原生播放', error)
      this.events.onError?.('音效引擎初始化失敗，已改用原生播放（無音效）')
      return null
    }
  }

  /* ------------------------------------------------- 外部音源（音效模式） */

  get externalActive() {
    return this.externalSource !== null
  }

  /**
   * 改用外部音源（例如 Windows 擷取到的系統／應用程式聲音）。
   * 內建播放會暫停，音質與音效鏈維持不變。
   */
  attachStream(stream: MediaStream) {
    const ctx = this.ensureContext()
    if (!ctx || !this.inputStage) throw new Error('音訊引擎無法啟動，這台電腦可能不支援 Web Audio')
    if (!stream.getAudioTracks().length) throw new Error('這個來源沒有聲音軌')
    this.detachStream()
    this.audio.pause()
    try {
      this.source?.disconnect(this.inputStage)
    } catch {
      /* 尚未連接 */
    }
    const node = ctx.createMediaStreamSource(stream)
    node.connect(this.inputStage)
    this.externalSource = node
    this.externalStream = stream
    this.effectSlot?.setPlaying(true)
  }

  /** 結束外部音源，接回內建播放 */
  detachStream() {
    if (!this.externalSource) return
    disconnectAll(this.externalSource)
    this.externalStream?.getTracks().forEach((t) => t.stop())
    this.externalSource = null
    this.externalStream = null
    if (this.source && this.inputStage) this.source.connect(this.inputStage)
    this.effectSlot?.setPlaying(!this.audio.paused)
  }

  /** 目前輸出的峰值電平 0~1（用於偵測回授） */
  getLevel(): number {
    if (!this.analyser) return 0
    this.levelBuf ??= new Uint8Array(this.analyser.fftSize)
    this.analyser.getByteTimeDomainData(this.levelBuf)
    let peak = 0
    for (const v of this.levelBuf) peak = Math.max(peak, Math.abs(v - 128) / 128)
    return peak
  }

  /** 指定輸出裝置（Chromium 110+）；回傳是否成功 */
  async setOutputDevice(deviceId: string): Promise<boolean> {
    const ctx = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!ctx?.setSinkId) return false
    try {
      await ctx.setSinkId(deviceId)
      return true
    } catch {
      return false
    }
  }

  /* ----------------------------------------------------------- 播放控制 */

  /** 載入中由呼叫端處理錯誤，元素的 error 事件不重複回報 */
  private loadingSource = false

  /**
   * 載入並（可選）播放。失敗時拋出錯誤，讓播放器決定重試或跳歌。
   */
  async load(url: string, autoplay = true) {
    this.loadingSource = true
    try {
      this.audio.src = url
      this.audio.load()
      if (!autoplay) return
      this.ensureContext()
      try {
        await this.audio.play()
      } catch (error) {
        if ((error as DOMException).name !== 'AbortError') throw error
      }
    } finally {
      this.loadingSource = false
    }
  }

  async play() {
    this.ensureContext()
    try {
      await this.audio.play()
    } catch (error) {
      const err = error as DOMException
      if (err.name !== 'AbortError') this.events.onError?.(`播放失敗：${err.message}`)
    }
  }

  pause() {
    this.audio.pause()
  }

  seek(seconds: number) {
    if (Number.isFinite(seconds)) this.audio.currentTime = Math.max(0, seconds)
  }

  setVolume(v: number) {
    const value = Math.max(0, Math.min(1, v))
    this.pending.volume = value
    if (this.ctx && this.volumeNode) smoothSet(this.volumeNode.gain, value * value, this.ctx) // 平方曲線較符合聽感
    else this.audio.volume = value
  }

  /* ----------------------------------------------------------- 音效控制 */

  setEffect(id: string, params: EffectParams) {
    const def = EFFECT_MAP[id] || original
    this.pending.effect = def
    this.pending.effectParams = params
    this.effectSlot?.set(def, params)
  }

  updateEffectParams(params: EffectParams) {
    this.pending.effectParams = params
    this.effectSlot?.update(params)
  }

  setQuality(id: string) {
    const def = QUALITY_MAP[id] || qualityStandard
    this.pending.quality = def
    this.qualitySlot?.set(def, {})
  }

  setEq(gainsDb: number[]) {
    this.pending.eq = [...gainsDb]
    if (!this.ctx) return
    this.eqFilters.forEach((f, i) => smoothSet(f.gain, gainsDb[i] ?? 0, this.ctx!))
  }

  /** 頻譜資料（0~255），供視覺化使用 */
  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false
    this.analyser.getByteFrequencyData(target)
    return true
  }

  get frequencyBinCount() {
    return this.analyser?.frequencyBinCount ?? 512
  }

  /* ----------------------------------------------------------- 事件 */

  private bindMediaEvents() {
    const a = this.audio
    a.addEventListener('timeupdate', () => this.events.onTime?.(a.currentTime, a.duration || 0))
    a.addEventListener('durationchange', () => this.events.onTime?.(a.currentTime, a.duration || 0))
    a.addEventListener('play', () => {
      this.effectSlot?.setPlaying(true)
      this.events.onPlayState?.(true)
    })
    a.addEventListener('pause', () => {
      this.effectSlot?.setPlaying(false)
      this.events.onPlayState?.(false)
    })
    a.addEventListener('ended', () => this.events.onEnded?.())
    a.addEventListener('waiting', () => this.events.onLoading?.(true))
    a.addEventListener('canplay', () => this.events.onLoading?.(false))
    a.addEventListener('playing', () => this.events.onLoading?.(false))
    a.addEventListener('error', () => {
      if (!a.src || this.loadingSource) return
      const code = a.error?.code
      const msg = code === 4 ? '音源格式不支援或連結已失效' : code === 2 ? '網路錯誤，音訊載入中斷' : '音訊載入失敗'
      this.events.onError?.(msg)
    })
  }

  /** 測試/除錯用：目前插槽中的音效與音質 id */
  debugState() {
    return {
      effect: this.effectSlot?.current?.def.id ?? this.pending.effect.id,
      quality: this.qualitySlot?.current?.def.id ?? this.pending.quality.id,
      contextState: this.ctx?.state ?? 'none',
      hasSource: Boolean(this.source),
    }
  }
}

/** 全域單例：整個 App 只能有一個 MediaElementSource 綁定同一個 <audio> */
export const engine = new AudioEngine()
