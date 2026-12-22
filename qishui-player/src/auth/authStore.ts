/**
 * 帳號狀態（qishui-api 掃碼登入）
 *
 * 流程：/auth/qrcode 取得 QR 與 token → 每 2 秒輪詢 /auth/qrcode/status
 *       → confirmed 時取得 sessionid → 存在本機 → 用於 /auth/me、/me/playlists…
 * 未登入時所有本地功能（播放、清單、音效）照常可用。
 * sessionid 只存在本機 localStorage，不會傳到 qishui-api 以外的地方。
 */
import { create } from 'zustand'
import { ApiError, redactForDiagnostics, createQrLogin, fetchAccountDebug, fetchMyCollection, fetchMyPlaylists, fetchProfile, pollQrLogin } from '../api/client'
import type { PlaylistSummary, Profile, QrLoginTicket, QrStatus, Track } from '../api/types'

interface AuthState {
  sessionid: string
  profile: Profile | null
  qr: QrLoginTicket | null
  qrStatus: QrStatus | 'idle' | 'loading' | 'error'
  qrError: string
  /** 登入診斷：各步驟的上游回應（已遮蔽敏感值） */
  diag: Record<string, unknown>
  myPlaylists: PlaylistSummary[]
  myCollection: Track[]
  startQrLogin(): Promise<void>
  stopQrLogin(): void
  loginWithSessionId(sessionid: string): Promise<void>
  refreshAccount(): Promise<void>
  logout(): void
}

const KEY = 'qishui-player:session'
function errorDiag(error: unknown) {
  const e = error as ApiError
  return { message: e?.message, code: e?.code, upstream: redactForDiagnostics(e?.details) }
}

let pollTimer: ReturnType<typeof setInterval> | undefined

export const useAuth = create<AuthState>((set, get) => ({
  sessionid: localStorage.getItem(KEY) || '',
  profile: null,
  qr: null,
  qrStatus: 'idle',
  qrError: '',
  diag: {},
  myPlaylists: [],
  myCollection: [],

  async startQrLogin() {
    get().stopQrLogin()
    set({ qrStatus: 'loading', qrError: '', qr: null, diag: {} })
    try {
      const qr = await createQrLogin()
      set({ qr, qrStatus: 'new', diag: { '1_取得QR': qr.debug } })
      let errors = 0
      pollTimer = setInterval(async () => {
        try {
          const { status, sessionid, detail, debug } = await pollQrLogin(qr.token)
          errors = 0
          set({ diag: { ...get().diag, '2_狀態查詢': debug } })
          set({ qrStatus: status, qrError: status === 'unknown' ? `汽水伺服器回應：${detail}` : '' })
          if (status === 'confirmed') {
            get().stopQrLogin()
            if (!sessionid) {
              set({ qrStatus: 'error', qrError: '已確認但未取得 sessionid，可改用手動輸入' })
              return
            }
            await get().loginWithSessionId(sessionid)
          } else if (status === 'expired' || status === 'refused') {
            get().stopQrLogin()
          }
        } catch (error) {
          // 上游狀態查詢連續失敗就停止輪詢，避免一直打失敗的請求
          errors += 1
          set({ diag: { ...get().diag, '2_狀態查詢錯誤': errorDiag(error) } })
          if (errors >= 3) {
            get().stopQrLogin()
            set({ qrStatus: 'error', qrError: `登入狀態查詢失敗（${(error as Error).message}），上游掃碼登入可能暫時不可用，可改用手動輸入 sessionid` })
          } else {
            set({ qrError: (error as Error).message })
          }
        }
      }, 2000)
    } catch (error) {
      set({ qrStatus: 'error', qrError: (error as Error).message, diag: { '1_取得QR錯誤': errorDiag(error) } })
    }
  },

  stopQrLogin() {
    clearInterval(pollTimer)
    pollTimer = undefined
  },

  async loginWithSessionId(sessionid) {
    const value = sessionid.trim()
    if (!value) return
    localStorage.setItem(KEY, value)
    set({ sessionid: value })
    await get().refreshAccount()
  },

  async refreshAccount() {
    const { sessionid } = get()
    if (!sessionid) return
    try {
      const [profileRes, playlists, collection] = await Promise.allSettled([
        fetchProfile(sessionid),
        fetchMyPlaylists(sessionid),
        fetchMyCollection(sessionid),
      ])
      const profile = profileRes.status === 'fulfilled' ? profileRes.value : null
      const myPlaylists = playlists.status === 'fulfilled' ? playlists.value : []
      const myCollection = collection.status === 'fulfilled' ? collection.value : []
      // 驗證 sessionid 是否真的有效：拿不到暱稱/ID，也拿不到任何歌單或收藏 → 視為無效
      const valid = Boolean(profile && (profile.nickname || profile.id)) || myPlaylists.length > 0 || myCollection.length > 0
      set({
        diag: {
          ...get().diag,
          '3_帳號資訊': profileRes.status === 'fulfilled' ? profileRes.value : errorDiag(profileRes.reason),
          '3_官方歌單': playlists.status === 'fulfilled' ? `${playlists.value.length} 個` : errorDiag(playlists.reason),
          '3_官方收藏': collection.status === 'fulfilled' ? `${collection.value.length} 首` : errorDiag(collection.reason),
        },
      })
      if (!valid) {
        // 失敗時抓上游原始回應，方便判斷原因
        const raw = await fetchAccountDebug(sessionid).catch(() => ({}))
        set({ diag: { ...get().diag, '4_上游原始回應': raw } })
        localStorage.removeItem(KEY)
        const reason = profileRes.status === 'rejected' ? `（${(profileRes.reason as Error).message}）` : ''
        set({ sessionid: '', profile: null, myPlaylists: [], myCollection: [], qrStatus: 'error', qrError: `這組 sessionid 無法取得汽水帳號資料${reason}，可能已失效，或與汽水音樂帳號不通用` })
        return
      }
      set({ profile: { id: profile?.id || '', nickname: profile?.nickname || '汽水用戶', isVip: profile?.isVip || false }, myPlaylists, myCollection })
    } catch (error) {
      set({ qrError: `帳號資訊讀取失敗：${(error as Error).message}` })
    }
  },

  logout() {
    get().stopQrLogin()
    localStorage.removeItem(KEY)
    set({ sessionid: '', profile: null, myPlaylists: [], myCollection: [], qr: null, qrStatus: 'idle' })
  },
}))
