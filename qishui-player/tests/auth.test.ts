import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ poll: vi.fn() }))
vi.mock('../src/api/client', () => ({
  ApiError: Error,
  redactForDiagnostics: (v: unknown) => v,
  createQrLogin: async () => ({ token: 't', qrImage: '', qrIndexUrl: '', hint: '' }),
  pollQrLogin: api.poll,
  fetchProfile: async () => ({ id: '1', nickname: '小明', isVip: false }),
  fetchMyPlaylists: async () => [],
  fetchMyCollection: async () => [],
  fetchAccountDebug: async () => ({}),
}))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
const { useAuth } = await import('../src/auth/authStore')

const reply = (status: string, errorCode = 0, sessionid = '') => ({ status, errorCode, sessionid, detail: '', debug: {} })
beforeEach(() => { vi.useFakeTimers(); api.poll.mockReset(); useAuth.getState().logout() })
afterEach(() => { useAuth.getState().stopQrLogin(); vi.useRealTimers() })

it('backs off when rate limited, then completes the login', async () => {
  api.poll.mockResolvedValueOnce(reply('unknown', 7)).mockResolvedValueOnce(reply('confirmed', 0, 'sid'))
  await useAuth.getState().startQrLogin()
  await vi.advanceTimersByTimeAsync(5000)
  await vi.advanceTimersByTimeAsync(19000)
  expect(api.poll).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(useAuth.getState().profile?.nickname).toBe('小明')
})

it('stops polling when still rate limited after backing off', async () => {
  api.poll.mockResolvedValue(reply('unknown', 7))
  await useAuth.getState().startQrLogin()
  await vi.advanceTimersByTimeAsync(600000)
  expect(api.poll).toHaveBeenCalledTimes(3)
  expect(useAuth.getState().qrStatus).toBe('error')
})

it('never overlaps slow polls and ignores results after stopping', async () => {
  let resolve!: (v: unknown) => void
  api.poll.mockImplementation(() => new Promise((r) => { resolve = r }))
  await useAuth.getState().startQrLogin()
  await vi.advanceTimersByTimeAsync(60000)
  expect(api.poll).toHaveBeenCalledTimes(1)
  useAuth.getState().stopQrLogin()
  resolve(reply('confirmed', 0, 'sid'))
  await vi.advanceTimersByTimeAsync(60000)
  expect(useAuth.getState().profile).toBeNull()
  expect(api.poll).toHaveBeenCalledTimes(1)
})
