/** 帳號頁：qishui-api 掃碼登入 */
import { useEffect, useState } from 'react'
import { recordEvent } from '../library/preferences'
import { toast } from '../uiStore'
import { useAuth } from '../auth/authStore'
import { Spinner } from '../components/common'
import { Icon } from '../components/Icon'

const STATUS_TEXT: Record<string, string> = {
  idle: '',
  loading: '正在取得 QR Code…',
  new: '請使用已登入的「抖音 APP」掃描 QR Code',
  scanned: '已掃描，請在手機上確認登入',
  confirmed: '登入成功！',
  expired: 'QR Code 已過期',
  refused: '已在手機上拒絕登入',
  unknown: '伺服器回傳了無法辨識的狀態',
  error: '登入失敗',
}

export function AccountPage() {
  const { profile, myPlaylists, myCollection, diag, sessionid, qr, qrStatus, qrError, startQrLogin, stopQrLogin, loginWithSessionId, refreshAccount, logout } = useAuth()
  const [manual, setManual] = useState('')
  const [showManual, setShowManual] = useState(false)

  useEffect(() => {
    if (sessionid && !profile) void refreshAccount()
    return () => stopQrLogin()
  }, [sessionid, profile, refreshAccount, stopQrLogin])

  if (profile) {
    return (
      <div className="page">
        <h1 className="page-title">帳號</h1>
        <div className="profile-card">
          <div className="avatar">{profile.nickname.slice(0, 1)}</div>
          <div>
            <div className="profile-name">{profile.nickname}</div>
            <div className="dim small">ID {profile.id || '—'} {profile.isVip && <span className="badge inline badge-svip">VIP</span>}</div>
          </div>
          <button className="btn btn-ghost" onClick={logout}>登出</button>
        </div>
        <div className="stat-cards" style={{ maxWidth: 520, gridTemplateColumns: 'repeat(2, 1fr)', marginTop: 14 }}>
          <div className="stat-card"><div className="stat-value">{myPlaylists.length}</div><div className="dim small">官方歌單</div></div>
          <div className="stat-card"><div className="stat-value">{myCollection.length}</div><div className="dim small">官方收藏</div></div>
        </div>
        {myCollection.length > 0 && (
          <button
            className="btn btn-primary"
            style={{ marginTop: 14 }}
            onClick={async () => {
              // 把官方收藏標記為「喜歡」，讓本機推薦立刻參考你的口味
              for (const t of myCollection) await recordEvent(t, 'like')
              window.dispatchEvent(new Event('playlists-changed'))
              toast(`已匯入 ${myCollection.length} 首官方收藏到「我喜歡」`)
            }}
          >
            匯入官方收藏，作為推薦依據
          </button>
        )}
        <p className="fine-print">登入後可在「我的音樂 → 官方歌單」查看你的汽水歌單與收藏。登入資訊只保存在本機。</p>
      </div>
    )
  }

  return (
    <div className="page">
      <h1 className="page-title">掃碼登入</h1>
      <p className="dim">登入為選用功能：不登入也能搜尋、播放、使用本地清單與全部音效。</p>
      <div className="qr-box">
        {qr?.qrImage ? (
          <img className={`qr-img ${qrStatus === 'expired' ? 'expired' : ''}`} src={qr.qrImage} alt="登入 QR Code" />
        ) : qrStatus === 'loading' ? (
          <Spinner />
        ) : (
          <div className="qr-placeholder"><Icon name="user" size={48} /></div>
        )}
        <div className={`qr-status s-${qrStatus}`}>{STATUS_TEXT[qrStatus] || qrStatus}</div>
        {qr?.hint && qrStatus === 'new' && <div className="dim small">{qr.hint}</div>}
        {qrError && <div className="error-text small">{qrError}</div>}
        <button className="btn btn-primary" onClick={startQrLogin}>
          {qr ? '重新產生 QR Code' : '產生登入 QR Code'}
        </button>
        {qr?.qrIndexUrl && !qr.qrImage && (
          <a className="small" href={qr.qrIndexUrl} target="_blank" rel="noreferrer">在瀏覽器開啟登入頁</a>
        )}
      </div>
      <button className="btn btn-ghost small" onClick={() => setShowManual(!showManual)}>
        進階：手動輸入 sessionid
      </button>
      {showManual && (
        <form className="new-list inline" onSubmit={(e) => { e.preventDefault(); void loginWithSessionId(manual) }}>
          <input className="input" type="password" placeholder="sessionid" value={manual} onChange={(e) => setManual(e.target.value)} />
          <button className="btn btn-primary" type="submit">登入</button>
        </form>
      )}
      {Object.keys(diag).length > 0 && (
        <details className="diag" open={qrStatus === 'unknown' || qrStatus === 'error'}>
          <summary>登入診斷資訊（token、session 等已遮蔽，可截圖回報）</summary>
          <button
            className="btn btn-ghost small"
            onClick={() => { void navigator.clipboard.writeText(JSON.stringify(diag, null, 2)); toast('已複製診斷資訊') }}
          >
            複製
          </button>
          <pre>{JSON.stringify(diag, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
