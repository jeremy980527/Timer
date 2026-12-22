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

/**
 * 輪詢節奏：上一次查完才排下一次（不重疊）。查太密會被汽水限流（錯誤碼 7），
 * 限流期間連「已確認」都收不到，所以被限流時要拉長間隔，仍不行就停下來。
 */
const POLL_MS = 5000
const RATE_LIMITED = 7
const RATE_LIMIT_WAITS_MS = [20000, 40000]

let pollTimer: ReturnType<typeof setTimeout> | undefined
// 每次開始/停止都遞增；進行中的查詢回來時若已過期就丟棄結果
let pollRun = 0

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
    const run = pollRun
    try {
      const qr = await createQrLogin()
      if (run !== pollRun) return
      set({ qr, qrStatus: 'new', diag: { '1_取得QR': qr.debug } })
      let errors = 0
      let rateLimits = 0

      const schedule = (ms: number) => {
        pollTimer = setTimeout(poll, ms)
      }
      const fail = (message: string) => {
        get().stopQrLogin()
        set({ qrStatus: 'error', qrError: message })
      }
      const poll = async () => {
        try {
          const { status, sessionid, detail, errorCode, debug } = await pollQrLogin(qr.token)
          if (run !== pollRun) return
          errors = 0
          set({ diag: { ...get().diag, '2_狀態查詢': debug } })

          if (errorCode === RATE_LIMITED) {
            const wait = RATE_LIMIT_WAITS_MS[rateLimits]
            rateLimits += 1
            if (!wait) return fail('汽水伺服器暫時限制查詢（訪問太頻繁）。請等 30 分鐘以上再產生新的 QR Code，先不要重複嘗試')
            set({ qrError: `汽水伺服器要求放慢查詢，${wait / 1000} 秒後自動再查，請不要重新產生 QR Code` })
            return schedule(wait)
          }

          set({ qrStatus: status, qrError: status === 'unknown' ? `汽水伺服器回應：${detail}` : '' })
          if (status === 'confirmed') {
            get().stopQrLogin()
            if (!sessionid) return set({ qrStatus: 'error', qrError: '手機已確認，但汽水伺服器沒有回傳登入憑證' })
            return await get().loginWithSessionId(sessionid)
          }
          if (status === 'expired' || status === 'refused') return get().stopQrLogin()
          schedule(POLL_MS)
        } catch (error) {
          if (run !== pollRun) return
          errors += 1
          set({ diag: { ...get().diag, '2_狀態查詢錯誤': errorDiag(error) } })
          if (errors >= 3) return fail(`登入狀態查詢失敗（${(error as Error).message}），請稍後再試`)
          set({ qrError: (error as Error).message })
          schedule(POLL_MS)
        }
      }
      schedule(POLL_MS)
    } catch (error) {
      if (run !== pollRun) return
      set({ qrStatus: 'error', qrError: (error as Error).message, diag: { '1_取得QR錯誤': errorDiag(error) } })
    }
  },

  stopQrLogin() {
    pollRun += 1
    clearTimeout(pollTimer)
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
