/**
 * 播放器狀態（zustand）
 *
 * 負責：播放佇列、播放模式、載入歌曲與歌詞、把播放行為寫入喜好系統。
 * 音訊本身由 AudioEngine 處理，這裡只做「控制」與「狀態同步」。
 */
import { create } from 'zustand'
import { diagnoseStream, songDetail, streamUrl } from '../api/client'
import type { LyricLine, Track } from '../api/types'
import { engine } from '../audio/AudioEngine'
import { fillMissingCover } from '../library/playlists'
import { recordEvent, recordPlaybackEnd } from '../library/preferences'
import { parseLyrics } from './lyrics'
import { getOnlyFull, isPreview, rememberPreview } from './preview'

export type PlayMode = 'sequence' | 'repeatOne' | 'shuffle'

interface PlayerState {
  queue: Track[]
  index: number
  current: Track | null
  lyrics: LyricLine[]
  playing: boolean
  loading: boolean
  position: number // 秒
  duration: number // 秒
  volume: number
  mode: PlayMode
  error: string | null
  /** 目前佇列是否為無限延伸的推薦流（見 feed.ts） */
  feed: boolean

  playList(tracks: Track[], startIndex?: number, feed?: boolean): Promise<void>
  playTrack(track: Track): Promise<void>
  playAt(index: number): Promise<void>
  next(auto?: boolean): Promise<void>
  prev(): Promise<void>
  togglePlay(): Promise<void>
  seek(seconds: number): void
  setVolume(v: number): void
  cycleMode(): void
  enqueue(tracks: Track[], playNext?: boolean): void
  removeFromQueue(index: number): void
  clearError(): void
}

const STORAGE_KEY = 'qishui-player:queue'
const MAX_CONSECUTIVE_FAILURES = 3

// 每次載入遞增；非同步回來時若 token 已變，代表使用者已切到別首，丟棄結果
let loadToken = 0
let consecutiveFailures = 0
// 推薦流連續略過的片段數；到上限就停，避免一直對汽水發請求
const MAX_PREVIEW_SKIPS = 10
let previewSkips = 0
// 記錄目前這首是否已經寫過「結束」事件，避免 ended + next 重複記錄
let endRecorded = false
// 這首是否真的播出來過；載入失敗或還沒播就切走，不能算「跳過」
let started = false

/** 使用者對一首歌的反應（給推薦流用） */
type Signal = 'complete' | 'skip' | 'like'
let signalHandler: ((track: Track, signal: Signal) => Promise<void>) | undefined
export const onPlaybackSignal = (fn: typeof signalHandler) => {
  signalHandler = fn
}
export const emitSignal = (track: Track, signal: Signal) => void signalHandler?.(track, signal).catch(() => {})

let feedLoader: (() => Promise<void>) | undefined
export const setFeedLoader = (fn: () => Promise<void>) => {
  feedLoader = fn
}

function restore(): Pick<PlayerState, 'queue' | 'index' | 'volume' | 'mode'> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      queue: Array.isArray(raw.queue) ? raw.queue : [],
      index: typeof raw.index === 'number' ? raw.index : -1,
      volume: typeof raw.volume === 'number' ? raw.volume : 0.8,
      mode: raw.mode || 'sequence',
    }
  } catch {
    return { queue: [], index: -1, volume: 0.8, mode: 'sequence' }
  }
}

const restored = restore()

export const usePlayer = create<PlayerState>((set, get) => {
  /** 切歌前：依已播放比例記錄「跳過」或「聽完」 */
  const finishCurrent = (endedNaturally: boolean) => {
    const { current, position, duration } = get()
    if (!current || endRecorded || !started) return
    endRecorded = true
    const ratio = duration > 0 ? position / duration : 0
    void recordPlaybackEnd(current, ratio, endedNaturally, position)
      .then((signal) => signal && emitSignal(current, signal))
      .catch(() => {})
  }

  const loadIndex = async (index: number, autoplay = true) => {
    const { queue } = get()
    const track = queue[index]
    if (!track) return
    const token = ++loadToken
    endRecorded = false
    started = false
    set({ index, current: track, lyrics: [], loading: true, error: null, position: 0, duration: track.durationMs / 1000 })
    // 先在使用者手勢的同步階段建立 AudioContext（自動播放政策）
    engine.ensureContext()
    try {
      const detail = await songDetail(track.id)
      if (token !== loadToken) return
      if (!detail.audioUrl) throw new Error('此歌曲沒有可播放的音源')
      // 用詳情補齊封面等欄位（搜尋結果有時缺）
      const merged: Track = {
        ...track,
        coverUrl: track.coverUrl || detail.track.coverUrl,
        album: track.album || detail.track.album,
        durationMs: track.durationMs || detail.track.durationMs,
      }
      set({ current: merged, queue: get().queue.map((t) => (t.id === merged.id ? merged : t)), lyrics: parseLyrics(detail.lyricRaw) })
      try {
        await engine.load(streamUrl(detail.audioUrl), autoplay)
      } catch (firstError) {
        if (token !== loadToken) return
        // 第一次失敗：可能是簽名 URL 過期 → 強制重新取得音源再試一次
        const fresh = await songDetail(track.id, true).catch(() => detail)
        if (token !== loadToken) return
        try {
          await engine.load(streamUrl(fresh.audioUrl), autoplay)
        } catch {
          // 仍失敗：檢查代理實際回了什麼，給出看得懂的原因
          throw new Error(await diagnoseStream(fresh.audioUrl, (firstError as Error).message))
        }
      }
      if (token !== loadToken) return
      consecutiveFailures = 0
      if (isPreview(merged.durationMs, engine.audio.duration)) {
        rememberPreview(merged.id)
        if (get().feed && getOnlyFull()) {
          if (previewSkips < MAX_PREVIEW_SKIPS) {
            // 不是使用者跳過的，所以不設 started、不影響喜好
            previewSkips += 1
            engine.pause()
            void get().next(true)
            return
          }
          set({ error: `連續 ${MAX_PREVIEW_SKIPS} 首都只有試聽片段，先播這首` })
        }
      }
      previewSkips = 0
      started = true
      if (!track.coverUrl) void fillMissingCover(merged).catch(() => {})
      if (autoplay) void recordEvent(merged, 'play').catch(() => {})
    } catch (error) {
      if (token !== loadToken) return
      consecutiveFailures += 1
      set({ loading: false, error: `《${track.name}》${(error as Error).message}` })
      // 自動跳到下一首，但連續失敗太多次就停，避免無限迴圈
      if (consecutiveFailures < MAX_CONSECUTIVE_FAILURES && get().queue.length > 1) {
        setTimeout(() => {
          if (token === loadToken) void get().next(true)
        }, 1500)
      }
    }
  }

  // 引擎事件 → 狀態
  engine.setEvents({
    onTime: (position, duration) => set({ position, duration: duration || get().duration }),
    onPlayState: (playing) => set({ playing }),
    onLoading: (loading) => set({ loading }),
    onEnded: () => {
      finishCurrent(true)
      void get().next(true)
    },
    onError: (message) => set({ error: message, loading: false }),
  })

  return {
    ...restored,
    current: restored.queue[restored.index] ?? null,
    lyrics: [],
    playing: false,
    loading: false,
    position: 0,
    duration: 0,
    error: null,
    feed: false,

    async playList(tracks, startIndex = 0, feed = false) {
      if (!tracks.length) return
      finishCurrent(false)
      set({ queue: [...tracks], feed, ...(feed ? { mode: 'sequence' as const } : {}) })
      await loadIndex(Math.max(0, Math.min(startIndex, tracks.length - 1)))
    },

    async playTrack(track) {
      finishCurrent(false)
      const { queue, index } = get()
      const existing = queue.findIndex((t) => t.id === track.id)
      if (existing >= 0) return loadIndex(existing)
      // 插在目前歌曲後面
      const at = index + 1
      const nextQueue = [...queue.slice(0, at), track, ...queue.slice(at)]
      set({ queue: nextQueue })
      await loadIndex(at)
    },

    async playAt(i) {
      finishCurrent(false)
      await loadIndex(i)
    },

    async next(auto = false) {
      const { queue, index, mode } = get()
      if (!queue.length) return
      if (get().feed && !(auto && mode === 'repeatOne')) {
        const from = index
        // 推薦流不回到開頭：後面沒歌就先等補歌，仍沒有就留在原地
        if (index + 1 >= queue.length) await feedLoader?.()
        const now = get()
        if (now.index !== from || now.index + 1 >= now.queue.length) return
        if (!auto) finishCurrent(false)
        return loadIndex(now.index + 1)
      }
      if (!auto) finishCurrent(false)
      if (auto && mode === 'repeatOne') return loadIndex(index)
      let nextIndex: number
      if (mode === 'shuffle' && queue.length > 1) {
        do nextIndex = Math.floor(Math.random() * queue.length)
        while (nextIndex === index)
      } else {
        nextIndex = (index + 1) % queue.length
      }
      await loadIndex(nextIndex)
    },

    async prev() {
      const { queue, index, position } = get()
      if (!queue.length) return
      // 播放超過 3 秒時，「上一首」先回到本曲開頭（與主流播放器一致）
      if (position > 3) {
        engine.seek(0)
        return
      }
      finishCurrent(false)
      await loadIndex((index - 1 + queue.length) % queue.length)
    },

    async togglePlay() {
      const { current, playing } = get()
      if (!current) return
      if (playing) return engine.pause()
      // 啟動後第一次播放（從 localStorage 恢復的佇列）需要先載入
      if (!engine.audio.src) return loadIndex(get().index)
      await engine.play()
    },

    seek(seconds) {
      engine.seek(seconds)
      set({ position: seconds })
    },

    setVolume(v) {
      engine.setVolume(v)
      set({ volume: v })
    },

    cycleMode() {
      const order: PlayMode[] = ['sequence', 'repeatOne', 'shuffle']
      set({ mode: order[(order.indexOf(get().mode) + 1) % order.length] })
    },

    enqueue(tracks, playNext = false) {
      const { queue, index } = get()
      const ids = new Set(queue.map((t) => t.id))
      const fresh = tracks.filter((t) => !ids.has(t.id))
      if (!fresh.length) return
      const nextQueue = playNext ? [...queue.slice(0, index + 1), ...fresh, ...queue.slice(index + 1)] : [...queue, ...fresh]
      set({ queue: nextQueue, index: index < 0 ? 0 : index, current: get().current ?? fresh[0] })
    },

    removeFromQueue(i) {
      const { queue, index } = get()
      if (i === index) return // 正在播放的不移除
      const nextQueue = queue.filter((_, k) => k !== i)
      set({ queue: nextQueue, index: i < index ? index - 1 : index })
    },

    clearError: () => set({ error: null }),
  }
})

// 佇列、音量、模式持久化（節流寫入）
let persistTimer: ReturnType<typeof setTimeout> | undefined
usePlayer.subscribe((s) => {
  clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ queue: s.queue.slice(0, 500), index: s.index, volume: s.volume, mode: s.mode }))
    } catch {
      /* quota */
    }
  }, 400)
})

engine.setVolume(restored.volume)
