/** 加入播放清單對話框、Toast */
import { useEffect, useState } from 'react'
import type { LocalPlaylist } from '../library/db'
import { addTracks, createPlaylist, listPlaylists } from '../library/playlists'
import { usePlayer } from '../player/playerStore'
import { toast, useUI } from '../uiStore'
import { Icon } from './Icon'

export function AddToPlaylistModal() {
  const tracks = useUI((s) => s.addToPlaylist)
  const close = () => useUI.getState().openAddToPlaylist(null)
  const [lists, setLists] = useState<LocalPlaylist[]>([])
  const [newName, setNewName] = useState('')

  useEffect(() => {
    if (tracks) void listPlaylists().then(setLists)
  }, [tracks])

  if (!tracks) return null
  return (
    <div className="modal-layer" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="加入播放清單">
        <div className="sheet-head">
          <span className="sheet-title">加入播放清單（{tracks.length} 首）</span>
          <button className="icon-btn" onClick={close} aria-label="關閉">
            <Icon name="close" />
          </button>
        </div>
        <form
          className="new-list"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!newName.trim()) return
            await createPlaylist(newName, '', tracks)
            toast(`已建立「${newName.trim()}」並加入 ${tracks.length} 首`)
            window.dispatchEvent(new Event('playlists-changed'))
            close()
          }}
        >
          <input className="input" placeholder="新清單名稱" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className="btn btn-primary" type="submit">
            建立並加入
          </button>
        </form>
        <div className="modal-list">
          {lists.map((l) => (
            <button
              key={l.id}
              className="modal-item"
              onClick={async () => {
                const n = await addTracks(l.id!, tracks)
                toast(n ? `已加入「${l.name}」${n} 首` : '歌曲已在清單中')
                window.dispatchEvent(new Event('playlists-changed'))
                close()
              }}
            >
              <span>{l.name}</span>
              <span className="dim small">{l.tracks.length} 首</span>
            </button>
          ))}
          {!lists.length && <div className="dim small pad">還沒有清單，先在上方建立一個吧</div>}
        </div>
      </div>
    </div>
  )
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts)
  const error = usePlayer((s) => s.error)
  const clearError = usePlayer((s) => s.clearError)
  useEffect(() => {
    if (!error) return
    const t = setTimeout(clearError, 4000)
    return () => clearTimeout(t)
  }, [error, clearError])
  return (
    <div className="toasts" aria-live="polite">
      {error && (
        <div className="toast error" onClick={clearError}>
          {error}
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  )
}
