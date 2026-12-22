/**
 * MOCK 模式的測試音訊產生器
 *
 * 產生一段具備「中置人聲旋律 + 低音 + 寬立體聲和弦 + 左右聲道打擊」的 WAV，
 * 讓清澈人聲、360 環繞、超重低音等音效在離線時也能聽出差異。
 */
const SAMPLE_RATE = 44100
const DURATION_S = 30
const cache = new Map()

function hashSeed(text) {
  let h = 2166136261
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

function mulberry32(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12)

export function renderMockTrackWav(id) {
  if (cache.has(id)) return cache.get(id)
  const rand = mulberry32(hashSeed(id))
  const root = 45 + Math.floor(rand() * 10) // A2 附近隨機調性
  const bpm = 90 + Math.floor(rand() * 50)
  const beat = 60 / bpm
  const progression = [0, 5, 7, 3].map((d) => root + d) // i-iv-v-III 類進行
  const melodyScale = [0, 2, 3, 5, 7, 8, 10, 12]
  const melody = Array.from({ length: 64 }, () => melodyScale[Math.floor(rand() * melodyScale.length)])

  const n = SAMPLE_RATE * DURATION_S
  const L = new Float32Array(n)
  const R = new Float32Array(n)
  let noiseState = hashSeed(id + 'n')

  for (let i = 0; i < n; i += 1) {
    const t = i / SAMPLE_RATE
    const beatPos = t / beat
    const bar = Math.floor(beatPos / 4)
    const chordRoot = progression[bar % progression.length]
    const inBeat = beatPos % 1

    // Kick（中置）：指數下滑的正弦
    const kickEnv = Math.exp(-inBeat * beat * 18)
    const kick = Math.sin(2 * Math.PI * (45 + 90 * kickEnv) * inBeat * beat) * kickEnv * 0.55

    // Bass（中置）：根音 8 分音符
    const bassHz = midiToHz(chordRoot - 12)
    const bassEnv = Math.exp(-((beatPos * 2) % 1) * 3)
    const bass = Math.tanh(2 * Math.sin(2 * Math.PI * bassHz * t)) * 0.22 * bassEnv

    // Pad（寬立體聲）：左右聲道微失諧
    let padL = 0
    let padR = 0
    for (const interval of [12, 15, 19]) {
      const hz = midiToHz(chordRoot + interval)
      padL += Math.sin(2 * Math.PI * hz * 0.997 * t)
      padR += Math.sin(2 * Math.PI * hz * 1.003 * t + 0.7)
    }
    padL *= 0.045
    padR *= 0.045

    // 「人聲」旋律（中置）：帶顫音與泛音的主旋律
    const noteIdx = Math.floor(beatPos) % melody.length
    const noteHz = midiToHz(root + 24 + melody[noteIdx]) * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t))
    const noteEnv = Math.min(1, inBeat * 20) * Math.exp(-inBeat * 1.5)
    const phase = 2 * Math.PI * noteHz * t
    const vocal = (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase)) * 0.12 * noteEnv

    // Hi-hat：交替左右聲道的高頻雜訊
    noiseState = (Math.imul(noiseState, 1664525) + 1013904223) >>> 0
    const noise = noiseState / 2147483648 - 1
    const hatPos = (beatPos * 2) % 1
    const hat = noise * Math.exp(-hatPos * beat * 60) * 0.08
    const hatLeft = Math.floor(beatPos * 2) % 2 === 0

    const center = kick + bass + vocal
    L[i] = center + padL + (hatLeft ? hat : hat * 0.2)
    R[i] = center + padR + (hatLeft ? hat * 0.2 : hat)
  }

  // 淡入淡出
  const fade = SAMPLE_RATE * 0.5
  for (let i = 0; i < fade; i += 1) {
    const g = i / fade
    L[i] *= g
    R[i] *= g
    L[n - 1 - i] *= g
    R[n - 1 - i] *= g
  }

  const buffer = encodeWav16([L, R], SAMPLE_RATE)
  if (cache.size > 8) cache.delete(cache.keys().next().value)
  cache.set(id, buffer)
  return buffer
}

function encodeWav16(channels, sampleRate) {
  const numCh = channels.length
  const len = channels[0].length
  const dataSize = len * numCh * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(numCh, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * numCh * 2, 28)
  buf.writeUInt16LE(numCh * 2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  let offset = 44
  for (let i = 0; i < len; i += 1) {
    for (let c = 0; c < numCh; c += 1) {
      const s = Math.max(-1, Math.min(1, channels[c][i]))
      buf.writeInt16LE(Math.round(s * 32767), offset)
      offset += 2
    }
  }
  return buf
}
