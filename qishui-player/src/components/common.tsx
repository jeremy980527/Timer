/** 共用小元件：封面、載入、空狀態、錯誤、時間格式 */
import { useState, type ReactNode } from 'react'

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function Cover({ src, alt = '', size, className = '', round }: { src?: string; alt?: string; size?: number; className?: string; round?: boolean }) {
  const [failed, setFailed] = useState(false)
  const style = size ? { width: size, height: size } : undefined
  if (!src || failed) {
    return (
      <div className={`cover cover-fallback ${round ? 'round' : ''} ${className}`} style={style}>
        <svg viewBox="0 0 24 24" width="40%" height="40%" fill="currentColor">
          <path d="M12 3v10.6A4 4 0 1 0 14 17V7h4V3z" />
        </svg>
      </div>
    )
  }
  return <img className={`cover ${round ? 'round' : ''} ${className}`} style={style} src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} referrerPolicy="no-referrer" />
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
