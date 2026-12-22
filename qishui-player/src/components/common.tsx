/** 共用小元件：封面、載入、空狀態、錯誤、時間格式 */
import { useEffect, useState, type ReactNode } from 'react'
import { coverCandidates } from '../api/normalize'

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function Cover({ src, alt = '', size, className = '', round }: { src?: string; alt?: string; size?: number; className?: string; round?: boolean }) {
  // 依序嘗試候選網址，全部失敗才顯示預設圖
  const candidates = coverCandidates(src || '')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => setAttempt(0), [src])
  const style = size ? { width: size, height: size } : undefined
  if (attempt >= candidates.length) {
    return (
      <div className={`cover cover-fallback ${round ? 'round' : ''} ${className}`} style={style}>
        <svg viewBox="0 0 24 24" width="40%" height="40%" fill="currentColor">
          <path d="M12 3v10.6A4 4 0 1 0 14 17V7h4V3z" />
        </svg>
      </div>
    )
  }
  return <img className={`cover ${round ? 'round' : ''} ${className}`} style={style} src={candidates[attempt]} alt={alt} loading="lazy" onError={() => setAttempt((n) => n + 1)} referrerPolicy="no-referrer" />
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap">
      <div className="spinner" />
      {label && <span>{label}</span>}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box">
      <span>{message}</span>
      {onRetry && (
        <button className="btn btn-ghost" onClick={onRetry}>
          重試
        </button>
      )}
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{children}</h2>
      {action}
    </div>
  )
}
