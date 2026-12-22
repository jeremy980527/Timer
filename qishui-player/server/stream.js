/**
 * 音訊串流代理
 *
 * 前端用 <audio crossOrigin="anonymous" src="/stream?url=..."> 播放，
 * 這裡轉發 Range 請求到上游 CDN，並補上 CORS header。
 * 只允許汽水 / 抖音相關 CDN 網域，避免變成開放代理。
 */
import { Readable } from 'node:stream'
import { renderMockTrackWav } from './mockAudio.js'

const ALLOWED_HOST_SUFFIXES = (
  process.env.QISHUI_DOWNLOAD_ALLOWED_HOSTS ||
  'douyin.com,qishui.com,douyinvod.com,bytedance.com,bytedance.net,byted.org,bytecdn.cn,bytecdntp.com,snssdk.com,douyinpic.com,bytednsdoc.com'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

export function isAllowedStreamHost(hostname) {
  return ALLOWED_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))
}

/**
 * 部分 video_model 的 main_url 是 base64 編碼，這裡統一解成 http(s) URL。
 */
export function decodeMaybeBase64Url(input) {
  const value = String(input || '').trim()
  if (/^https?:\/\//i.test(value) || value.startsWith('mock://')) return value
  try {
    const decoded = Buffer.from(value, 'base64').toString('utf8')
    if (/^https?:\/\//i.test(decoded)) return decoded
  } catch {
    /* ignore */
  }
  return value
}

const PASS_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']

export function createStreamHandler({ mock = false } = {}) {
  return async function streamHandler(req, res) {
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')

    const target = decodeMaybeBase64Url(req.query.url)
    if (!target) return res.status(400).json({ message: 'url 不能為空' })

    // --- MOCK：程式產生的測試音訊 ---
    if (target.startsWith('mock://')) {
      if (!mock) return res.status(400).json({ message: '非 mock 模式' })
      const id = target.replace('mock://track/', '')
      return sendBufferWithRange(req, res, renderMockTrackWav(id), 'audio/wav')
    }

    let url
    try {
      url = new URL(target)
    } catch {
      return res.status(400).json({ message: 'url 無效' })
    }

    // 手動跟隨轉址，每一跳都重新檢查網域
    for (let hop = 0; hop < 5; hop += 1) {
      if (!['http:', 'https:'].includes(url.protocol) || !isAllowedStreamHost(url.hostname)) {
        return res.status(403).json({ message: `不允許的串流網域：${url.hostname}` })
      }
      const controller = new AbortController()
      req.on('close', () => controller.abort())
      let upstream
      try {
        upstream = await fetch(url, {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            ...(req.headers.range ? { Range: req.headers.range } : {}),
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            Referer: 'https://music.douyin.com/',
          },
        })
      } catch (error) {
        if (controller.signal.aborted) return
        return res.status(502).json({ message: `上游串流失敗：${error.message}` })
      }

      if (upstream.status >= 300 && upstream.status < 400 && upstream.headers.get('location')) {
        url = new URL(upstream.headers.get('location'), url)
        continue
      }

      res.status(upstream.status)
      for (const name of PASS_HEADERS) {
        const value = upstream.headers.get(name)
        if (value) res.set(name, value)
      }
      if (!upstream.headers.get('accept-ranges')) res.set('Accept-Ranges', 'bytes')
      if (!upstream.body) return res.end()
      const body = Readable.fromWeb(upstream.body)
      body.on('error', () => res.destroy())
      body.pipe(res)
      return
    }
    return res.status(508).json({ message: '轉址次數過多' })
  }
}

/** 對記憶體中的 Buffer 實作 HTTP Range（206 Partial Content），讓 <audio> 可以拖動進度 */
function sendBufferWithRange(req, res, buffer, contentType) {
  const total = buffer.length
  res.set('Content-Type', contentType)
  res.set('Accept-Ranges', 'bytes')
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
  if (!range) {
    res.set('Content-Length', String(total))
    return res.end(buffer)
  }
  let start = range[1] ? Number(range[1]) : 0
  let end = range[2] ? Number(range[2]) : total - 1
  if (!range[1] && range[2]) {
    start = total - Number(range[2])
    end = total - 1
  }
  if (start >= total || start > end) {
    res.set('Content-Range', `bytes */${total}`)
    return res.status(416).end()
  }
  end = Math.min(end, total - 1)
  res.status(206)
  res.set('Content-Range', `bytes ${start}-${end}/${total}`)
  res.set('Content-Length', String(end - start + 1))
  return res.end(buffer.subarray(start, end + 1))
}
