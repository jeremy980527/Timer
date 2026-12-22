/**
 * 相似歌曲：讀取歌曲的公開分享頁，取出頁面本來就附帶的「相關歌曲」與「同歌手歌曲」。
 * qishui-api 的 /song/detail 收到 track_id 時走另一個介面，不含這兩份清單，所以在這裡直接解析分享頁。
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export function parseSimilar(html) {
  const { extractRouterData, findAudioOption, formatSongFromAudioOption } = require('qishui-api/src/routerData.js')
  const data = extractRouterData(html)
  const song = formatSongFromAudioOption(findAudioOption(data), data)
  return { related: song.related_tracks, artist: song.artist_tracks, cover_url: song.cover_url }
}

export async function similarHandler(req, res) {
  const id = String(req.query.track_id || '')
  if (!/^\d+$/.test(id)) return res.status(400).json({ code: 400, message: 'track_id 無效' })
  try {
    const { fetchAllowedText } = require('qishui-api/src/routerData.js')
    const html = await fetchAllowedText(`https://music.douyin.com/qishui/share/track?track_id=${id}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' },
    })
    return res.json({ code: 0, data: parseSimilar(html) })
  } catch (error) {
    return res.status(502).json({ code: 502, message: `相似歌曲讀取失敗：${error.message}` })
  }
}
