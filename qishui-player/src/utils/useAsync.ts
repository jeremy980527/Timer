import { useCallback, useEffect, useRef, useState } from 'react'

/** 簡易非同步資料 hook：處理 loading / error / 重新整理，並忽略過期回應 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)

  const run = useCallback(() => {
    const id = ++seq.current
    setLoading(true)
    setError(null)
    fn()
      .then((v) => id === seq.current && setData(v))
      .catch((e: Error) => id === seq.current && setError(e.message))
      .finally(() => id === seq.current && setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(run, [run])
  return { data, error, loading, reload: run, setData }
}

/** 監聽本地清單變動事件（新增/刪除歌曲後各頁自動刷新） */
export function usePlaylistsVersion() {
  const [v, setV] = useState(0)
  useEffect(() => {
    const on = () => setV((x) => x + 1)
    window.addEventListener('playlists-changed', on)
    return () => window.removeEventListener('playlists-changed', on)
  }, [])
  return v
}
