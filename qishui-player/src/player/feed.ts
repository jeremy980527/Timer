/**
 * 推薦流：一次一首、無限延伸的播放佇列
 *
 * - 快播完時依最新喜好補歌（每批少量，讓剛剛的反應很快生效）
 * - 按喜歡：丟掉後面排好的歌，改以這首為種子重新找
 * - 秒切／不喜歡：把後面排好的、同樣不合口味的歌移除
 */
import { create } from 'zustand'
import type { Track } from '../api/types'
import { recordEvent, personalize } from '../library/preferences'
import { recommendForYou } from '../library/recommend'
import { getOnlyFull, knownPreviews } from './preview'
import { onPlaybackSignal, setFeedLoader, usePlayer } from './playerStore'

const BATCH = 6
const KEEP_AHEAD = 2

interface FeedState {
  loading: boolean
  error: string
  /** 每首歌的推薦理由 */
  reasons: Record<string, string>
  start(): Promise<void>
  dislike(): Promise<void>
}

/** 最近一首聽完或喜歡的歌，下一批優先找與它相似的 */
let focus: Track | undefined
let pending: Promise<void> | null = null

async function fetchBatch(exclude: Track[]): Promise<Track[]> {
  const { items } = await recommendForYou(BATCH, { focus, exclude: [...exclude.map((t) => t.id), ...(getOnlyFull() ? knownPreviews() : [])], freshOnly: true })
  useFeed.setState((s) => ({ reasons: { ...s.reasons, ...Object.fromEntries(items.map((x) => [x.track.id, x.reasons[0] || ''])) } }))
  return items.map((x) => x.track)
}

/** 補歌；同時間只跑一個 */
function extend(): Promise<void> {
  pending ??= (async () => {
    try {
      const tracks = await fetchBatch(usePlayer.getState().queue)
      if (usePlayer.getState().feed) usePlayer.getState().enqueue(tracks)
      useFeed.setState({ error: tracks.length ? '' : '暫時找不到新的歌' })
    } catch (error) {
      useFeed.setState({ error: (error as Error).message })
    } finally {
      pending = null
    }
  })()
  return pending
}

function trimUpcoming(keep: (t: Track, i: number) => boolean) {
  const { queue, index } = usePlayer.getState()
  usePlayer.setState({ queue: [...queue.slice(0, index + 1), ...queue.slice(index + 1).filter(keep)] })
}

const upcoming = () => {
  const { queue, index } = usePlayer.getState()
  return queue.slice(index + 1)
}

export const useFeed = create<FeedState>((set) => ({
  loading: false,
  error: '',
  reasons: {},

  async start() {
    set({ loading: true, error: '', reasons: {} })
    focus = undefined
    try {
      const tracks = await fetchBatch([])
      if (!tracks.length) return set({ error: '暫時找不到新的歌，請稍後再試' })
      void usePlayer.getState().playList(tracks, 0, true)
    } catch (error) {
      set({ error: (error as Error).message })
    } finally {
      set({ loading: false })
    }
  },

  async dislike() {
    const { current, next } = usePlayer.getState()
    if (!current) return
    await recordEvent(current, 'dislike')
    await dropUnwanted()
    await next()
  },
}))

async function dropUnwanted() {
  const bad = new Set((await personalize(upcoming())).filter((x) => x.score < 0).map((x) => x.track.id))
  if (bad.size) trimUpcoming((t) => !bad.has(t.id))
}

setFeedLoader(extend)

onPlaybackSignal(async (track, signal) => {
  if (!usePlayer.getState().feed) return
  if (signal === 'complete' || signal === 'like') focus = track
  if (signal === 'like') trimUpcoming((_, i) => i < 1)
  if (signal === 'skip') await dropUnwanted()
  if (upcoming().length <= KEEP_AHEAD) await extend()
})

// 切歌後檢查存量
let lastIndex = -1
usePlayer.subscribe((s) => {
  if (!s.feed || s.index === lastIndex) return
  lastIndex = s.index
  if (upcoming().length <= KEEP_AHEAD) void extend()
})
