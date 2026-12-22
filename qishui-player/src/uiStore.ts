/**
 * 簡易路由 + 全域 UI 狀態（不引入 react-router，維持依賴精簡）
 */
import { create } from 'zustand'
import type { Track } from './api/types'

export type Route =
  | { name: 'home' }
  | { name: 'feed' }
  | { name: 'search'; q?: string }
  | { name: 'playlist'; id: string }
  | { name: 'local'; id: number }
  | { name: 'similar'; track: Track }
  | { name: 'library' }
  | { name: 'taste' }
  | { name: 'sound'; tab?: 'quality' | 'effect' }
  | { name: 'effectsMode' }
  | { name: 'account' }

interface Toast {
  id: number
  text: string
}

interface UIState {
  route: Route
  history: Route[]
  nowPlayingOpen: boolean
  soundSheetOpen: boolean
  queueOpen: boolean
  addToPlaylist: Track[] | null
  toasts: Toast[]
  navigate(route: Route): void
  back(): void
  setNowPlaying(open: boolean): void
  setSoundSheet(open: boolean): void
  setQueue(open: boolean): void
  openAddToPlaylist(tracks: Track[] | null): void
  toast(text: string): void
}

let toastId = 0

export const useUI = create<UIState>((set, get) => ({
  route: { name: 'home' },
  history: [],
  nowPlayingOpen: false,
  soundSheetOpen: false,
  queueOpen: false,
  addToPlaylist: null,
  toasts: [],
  navigate(route) {
    set({ history: [...get().history.slice(-30), get().route], route, nowPlayingOpen: false })
  },
  back() {
    const history = [...get().history]
    const prev = history.pop()
    if (prev) set({ route: prev, history })
  },
  setNowPlaying: (open) => set({ nowPlayingOpen: open }),
  setSoundSheet: (open) => set({ soundSheetOpen: open }),
  setQueue: (open) => set({ queueOpen: open }),
  openAddToPlaylist: (tracks) => set({ addToPlaylist: tracks }),
  toast(text) {
    const id = ++toastId
    set({ toasts: [...get().toasts, { id, text }] })
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 2600)
  },
}))

export const toast = (text: string) => useUI.getState().toast(text)
