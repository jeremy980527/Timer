/**
 * 音樂類型推斷
 *
 * 汽水 API 不保證回傳曲風欄位，因此採「多來源、由強到弱」的策略：
 *  1. 原始資料中的 genre / tags / style 欄位（若有，最可信）
 *  2. 歌名 / 專輯 / 歌手的關鍵字（如 Remix → 電子、Symphony → 古典）
 *  3. 文字語系判斷地區（假名/韓文 → 日韓，純拉丁字母 → 歐美，中文 → 華語）
 * 使用者也可以在 UI 手動標記，手動標記會覆蓋推斷（見 preferences.ts）。
 */

export const GENRES = ['流行', '搖滾', '電子', '華語', '日韓', '歐美', 'R&B', '古典', '嘻哈', '民謠'] as const
export type Genre = (typeof GENRES)[number]

/** 上游可能出現的英文/簡體標籤 → App 類型 */
const TAG_MAP: Record<string, Genre> = {
  pop: '流行', 流行: '流行',
  rock: '搖滾', 摇滚: '搖滾', 搖滾: '搖滾', metal: '搖滾', punk: '搖滾',
  electronic: '電子', edm: '電子', 电子: '電子', 電子: '電子', house: '電子', techno: '電子', dance: '電子',
  'c-pop': '華語', mandopop: '華語', 华语: '華語', 華語: '華語', 国语: '華語', 粤语: '華語',
  'j-pop': '日韓', 'k-pop': '日韓', 日语: '日韓', 韩语: '日韓', 日韓: '日韓', 日韩: '日韓', anime: '日韓', 动漫: '日韓',
  欧美: '歐美', 歐美: '歐美', western: '歐美', 英语: '歐美',
  'r&b': 'R&B', rnb: 'R&B', soul: 'R&B', 'r&b/soul': 'R&B',
  classical: '古典', 古典: '古典', 'classical music': '古典', 交响: '古典', 钢琴: '古典',
  'hip-hop': '嘻哈', hiphop: '嘻哈', rap: '嘻哈', 说唱: '嘻哈', 嘻哈: '嘻哈',
  folk: '民謠', 民谣: '民謠', 民謠: '民謠',
}

const KEYWORD_RULES: [RegExp, Genre][] = [
  [/\b(remix|edm|bass ?boost|dj|club|house|techno|trance|dubstep)\b|电音|電音|dj版/i, '電子'],
  [/\b(rock|metal|punk|grunge)\b|搖滾|摇滚/i, '搖滾'],
  [/\b(symphony|sonata|concerto|nocturne|adagio|op\.\s?\d+|bwv|etude|prelude|orchestra)\b|交響|交响|協奏|奏鳴/i, '古典'],
  [/\b(r&b|rnb|soul)\b/i, 'R&B'],
  [/\b(rap|hip[- ]?hop|trap|freestyle)\b|說唱|说唱|饒舌/i, '嘻哈'],
  [/\b(folk|acoustic)\b|民謠|民谣/i, '民謠'],
]

interface GenreSource {
  raw?: unknown
  name?: string
  album?: string
  artists?: string[]
}

function collectRawTags(raw: unknown): string[] {
  const out: string[] = []
  const visit = (value: unknown, depth: number) => {
    if (!value || depth > 3) return
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach((v) => visit(v, depth + 1))
    else if (typeof value === 'object') {
      const obj = value as Record<string, unknown>
      if (typeof obj.name === 'string') out.push(obj.name)
      if (typeof obj.tag_name === 'string') out.push(obj.tag_name)
    }
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    for (const key of ['genre', 'genres', 'tags', 'tag_list', 'style', 'styles', 'song_tags', 'language']) visit(obj[key], 0)
  }
  return out
}

export function inferGenres(src: GenreSource): string[] {
  const result = new Set<string>()

  for (const tag of collectRawTags(src.raw)) {
    const g = TAG_MAP[tag.trim().toLowerCase()]
    if (g) result.add(g)
  }

  const text = [src.name, src.album, ...(src.artists || [])].filter(Boolean).join(' ')
  for (const [re, g] of KEYWORD_RULES) if (re.test(text)) result.add(g)

  // 地區（語系）判斷
  if (![...result].some((g) => g === '華語' || g === '日韓' || g === '歐美')) {
    if (/[\u3040-\u30ff\uac00-\ud7af]/.test(text)) result.add('日韓')
    else if (/[\u4e00-\u9fff]/.test(text)) result.add('華語')
    else if (/[a-z]/i.test(text)) result.add('歐美')
  }
  return [...result]
}
