/**
 * 短連結解析：跟隨汽水／抖音分享短連結的轉址，回傳最終網址。
 * qishui-api 的 /share/resolve 只解析網址文字、不跟隨轉址，短連結必須先在這裡展開。
 * 每一跳都檢查網域，避免變成開放代理。
 */
const SHARE_HOSTS = ['douyin.com', 'qishui.com']
const isShareHost = (h) => SHARE_HOSTS.some((s) => h === s || h.endsWith(`.${s}`))
const HAS_ID = /(?:track_id|trackId|playlist_id|playlistId)=\d+|\/(?:track|playlist)\/\d+/

export async function expandShareUrl(input, fetchImpl = fetch) {
  let url = new URL(input)
  for (let hop = 0; hop < 6; hop += 1) {
    if (!['http:', 'https:'].includes(url.protocol) || !isShareHost(url.hostname)) throw new Error('只支援汽水／抖音的分享連結')
    if (HAS_ID.test(url.href)) return url.href
    const res = await fetchImpl(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' },
    })
    await res.body?.cancel()
    const location = res.headers.get('location')
    if (res.status < 300 || res.status >= 400 || !location) return url.href
    url = new URL(location, url)
  }
  throw new Error('轉址次數過多')
}

export async function resolveHandler(req, res) {
  try {
    res.json({ code: 0, data: { url: await expandShareUrl(String(req.query.url || '')) } })
  } catch (error) {
    res.status(400).json({ code: 400, message: `分享連結解析失敗：${error.message}` })
  }
}
