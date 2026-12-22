/**
 * MOCK 版 qishui-api：回傳與真實 API 相同外形（{ code, message, data }）的假資料。
 * 用於離線開發、UI 測試與自動化測試；音訊由 mockAudio.js 即時產生。
 */
import express from 'express'

const ARTISTS = [
  { id: 'a1', name: '林夏', genre: '華語' },
  { id: 'a2', name: 'Neon Pulse', genre: '電子' },
  { id: 'a3', name: 'さくらバンド', genre: '日韓' },
  { id: 'a4', name: 'The Iron Roads', genre: '搖滾' },
  { id: 'a5', name: 'Velvet Soul', genre: 'R&B' },
  { id: 'a6', name: '周遠', genre: '流行' },
  { id: 'a7', name: 'Orchestra Nova', genre: '古典' },
  { id: 'a8', name: 'Maya Stone', genre: '歐美' },
]

const TITLES = [
  '夏夜的風', 'Midnight Drive', '桜の約束', 'Highway Fire', 'Slow Burn', '城市日記', 'Nocturne in Blue', 'Golden Hour',
  '海邊的信', 'Bassline Theory', '星降る夜に', 'Thunder Road Kids', 'Satin Sheets', '晚安練習曲', 'Adagio Lights', 'Paper Planes',
]

const HUES = [210, 280, 340, 20, 140, 45, 190, 300]

function cover(seed, label = '') {
  const hue = HUES[seed % HUES.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,25%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="150" cy="150" r="70" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="10"/><text x="150" y="285" font-size="22" text-anchor="middle" fill="rgba(255,255,255,.8)" font-family="sans-serif">${label}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export const MOCK_TRACKS = TITLES.map((name, i) => {
  const artist = ARTISTS[i % ARTISTS.length]
  return {
    id: `mock${7000 + i}`,
    name,
    duration: 30000,
    media_type: 'track',
    album: { id: `al${i}`, name: `${name} (Single)`, cover_url: cover(i, artist.name) },
    artists: [{ id: artist.id, name: artist.name, avatar_url: '' }],
    stats: {},
    raw: { tags: [{ name: artist.genre }] },
  }
})

const PLAYLISTS = [
  { id: 'pl1', title: '深夜華語精選', description: '溫柔的華語流行', tracks: [0, 5, 8, 13, 15] },
  { id: 'pl2', title: '電子能量站', description: '節奏感十足的電子樂', tracks: [1, 9, 4, 12] },
  { id: 'pl3', title: '日系午後', description: 'J-Pop / City Pop', tracks: [2, 10, 6] },
  { id: 'pl4', title: '搖滾不死', description: '大聲放就對了', tracks: [3, 11, 7, 1] },
].map((p, i) => ({ ...p, cover_url: cover(i + 3, p.title), count_tracks: p.tracks.length }))

function lrcFor(track) {
  const lines = ['♪ 前奏 ♪', `${track.name}`, '讓旋律帶我離開這座城市', '把心事交給夜空', '每一個音符都在發光', '我們在副歌裡相遇', '一起唱到天亮', '♪ 間奏 ♪', '再一次 讓聲音包圍我', '這是只屬於我們的歌', '♪ 尾奏 ♪']
  return lines.map((text, i) => `[00:${String(i * 2.6 < 10 ? '0' : '') + (i * 2.6).toFixed(2)}]${text}`).join('\n')
}

const ok = (data) => ({ code: 0, message: 'success', data, trace_id: 'mock' })
const findTrack = (id) => MOCK_TRACKS.find((t) => t.id === String(id))

/** 模擬分享頁附帶的相關歌曲 */
export function mockSimilar(req, res) {
  const i = MOCK_TRACKS.findIndex((t) => t.id === String(req.query.track_id))
  res.json(ok({ related: MOCK_TRACKS.filter((_, k) => k !== i && k % 2 === i % 2), artist: MOCK_TRACKS.filter((t, k) => k !== i && t.artists[0].id === MOCK_TRACKS[i]?.artists[0].id) }))
}

export function createMockRouter() {
  const router = express.Router()
  router.use(express.json())

  // 模擬網路延遲，讓 loading 狀態可以被看到
  router.use((_req, _res, next) => setTimeout(next, 120))

  const handleSearch = (req, res) => {
    const kw = String(req.query.keywords || req.body?.keywords || '').toLowerCase()
    const tracks = MOCK_TRACKS.filter((t) => !kw || t.name.toLowerCase().includes(kw) || t.artists[0].name.toLowerCase().includes(kw))
    const playlists = PLAYLISTS.filter((p) => !kw || p.title.toLowerCase().includes(kw))
    res.json(ok({ tracks: tracks.length ? tracks : MOCK_TRACKS.slice(0, 6), playlists, videos: [] }))
  }
  router.all('/search/mixed', handleSearch)
  router.all('/search', handleSearch)
  router.all('/search/playlist', (req, res) => res.json(ok({ playlists: PLAYLISTS })))

  router.all('/song/detail', (req, res) => {
    const id = String(req.query.track_id || req.query.url || '').replace(/\D*?(mock\d+).*/, '$1')
    const t = findTrack(id) || MOCK_TRACKS[0]
    res.json(ok({
      track_id: t.id,
      name: t.name,
      artists: t.artists,
      album: t.album,
      cover_url: t.album.cover_url,
      duration: t.duration,
      audio_url: `mock://track/${t.id}`,
      lyric: lrcFor(t),
      related_tracks: MOCK_TRACKS.filter((x) => x.id !== t.id).slice(0, 5),
    }))
  })

  router.all('/lyric', (req, res) => {
    const t = findTrack(req.query.track_id) || MOCK_TRACKS[0]
    res.json(ok({ lrc: lrcFor(t), lines: [] }))
  })

  router.all('/recommend/playlist', (_req, res) => res.json(ok({ playlists: PLAYLISTS, has_more: false })))

  router.all('/playlist/detail', (req, res) => {
    const p = PLAYLISTS.find((x) => x.id === String(req.query.playlist_id)) || PLAYLISTS[0]
    res.json(ok({
      playlist: { id: p.id, title: p.title, description: p.description, cover_url: p.cover_url, count_tracks: p.count_tracks },
      media_resources: p.tracks.map((i) => ({ id: MOCK_TRACKS[i].id, type: 'track', track: MOCK_TRACKS[i] })),
    }))
  })

  router.all('/radio/list', (_req, res) => res.json(ok({ radios: [{ id: 'r1', name: '每日推薦電台' }] })))
  router.all('/radio/tracks', (_req, res) =>
    res.json(ok({ tracks: [...MOCK_TRACKS].sort(() => Math.random() - 0.5).slice(0, 10) })),
  )

  router.all('/share/resolve', (req, res) => {
    const input = String(req.query.url || req.body?.url || '')
    const track = /mock\d+/.exec(input)?.[0] || /track_id=(\d+)/.exec(input)?.[1] || ''
    const playlist = /pl\d+/.exec(input)?.[0] || /playlist_id=(\d+)/.exec(input)?.[1] || ''
    const types = [track && 'track', playlist && 'playlist'].filter(Boolean)
    res.json(ok({ input, ids: { track_id: track, playlist_id: playlist, video_id: '' }, resource_types: types, primary_type: types[0] || '' }))
  })

  // --- 掃碼登入模擬：輪詢 3 次後自動確認 ---
  const qrPolls = new Map()
  router.get('/auth/qrcode', (_req, res) => {
    const token = `tok${Date.now()}`
    qrPolls.set(token, 0)
    res.json(ok({ token, qrcode: cover(1, 'MOCK QR').replace('data:image/svg+xml;utf8,', 'data:image/svg+xml;utf8,'), expire_time: 120, copywriting: '請使用抖音 APP 掃碼（MOCK）' }))
  })
  router.post('/auth/qrcode/status', (req, res) => {
    const token = req.body?.token
    const count = (qrPolls.get(token) ?? 0) + 1
    qrPolls.set(token, count)
    const status = count < 2 ? 'new' : count < 3 ? 'scanned' : 'confirmed'
    res.json(ok({ status, auth: { sessionid: status === 'confirmed' ? 'mock-session' : '' } }))
  })
  router.post('/auth/me', (_req, res) => res.json(ok({ profile: { id: 'u1', nickname: '自用帳號（MOCK）', is_vip: false } })))
  router.post('/me/playlists', (_req, res) => res.json(ok({ playlists: PLAYLISTS.slice(0, 2), total_num: 2 })))
  router.post('/me/collection/mixed', (_req, res) =>
    res.json(ok({ mixed_collections: MOCK_TRACKS.slice(0, 5).map((t) => ({ item_type: 'track', track: t })), total_num: 5 })),
  )

  router.use((req, res) => res.status(404).json({ code: 40400, message: `MOCK 未實作：${req.path}` }))
  return router
}
