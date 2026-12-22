/**
 * 歌詞解析：支援
 *  1. 標準 LRC：[mm:ss.xx]歌詞（可一行多時間標籤）
 *  2. 逐字/KRC 類格式：[startMs,durationMs]<0,200,0>字<200,150,0>字…
 *  3. JSON 句子陣列：[{ startMs, text | words }]
 * 回傳依時間排序的行陣列；無時間資訊時回傳 timeMs = -1 的純文字行。
 */
import type { LyricLine } from '../api/types'

const LRC_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const KRC_LINE = /^\[(\d+),(\d+)\](.*)$/

export function parseLyrics(raw: string): LyricLine[] {
  const text = (raw || '').trim()
  if (!text) return []

  // JSON 格式
  if (text.startsWith('[{') || text.startsWith('{')) {
    try {
      const json = JSON.parse(text)
      const sentences = Array.isArray(json) ? json : json.sentences || []
      const lines = sentences
        .map((s: { startMs?: number; startTime?: number; text?: string; words?: { text?: string }[] }) => ({
          timeMs: Number(s.startMs ?? s.startTime ?? 0),
          text: String(s.text ?? (s.words || []).map((w) => w.text || '').join('')).trim(),
        }))
        .filter((l: LyricLine) => l.text)
      if (lines.length) return lines.sort((a: LyricLine, b: LyricLine) => a.timeMs - b.timeMs)
    } catch {
      /* 不是 JSON，繼續 */
    }
  }

  const out: LyricLine[] = []
  let plain = true
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    const krc = KRC_LINE.exec(line)
    if (krc) {
      plain = false
      const content = krc[3].replace(/<\d+,\d+(?:,\d+)?>/g, '').trim()
      if (content) out.push({ timeMs: Number(krc[1]), text: content })
      continue
    }

    LRC_TAG.lastIndex = 0
    const times: number[] = []
    let m: RegExpExecArray | null
    let lastIndex = 0
    while ((m = LRC_TAG.exec(line))) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0
      times.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + frac)
      lastIndex = LRC_TAG.lastIndex
    }
    if (times.length) {
      plain = false
      const content = line.slice(lastIndex).replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim()
      if (content) for (const t of times) out.push({ timeMs: t, text: content })
      continue
    }
    // [ti:xxx] 這類 metadata 標籤略過
    if (/^\[[a-z]+:.*\]$/i.test(line)) continue
    out.push({ timeMs: -1, text: line })
  }

  if (plain) return out
  return out.filter((l) => l.timeMs >= 0).sort((a, b) => a.timeMs - b.timeMs)
}

/** 二分搜尋目前應高亮的行索引（-1 表示尚未到第一行） */
export function findActiveLine(lines: LyricLine[], positionMs: number): number {
  if (!lines.length || lines[0].timeMs < 0) return -1
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].timeMs <= positionMs) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}
