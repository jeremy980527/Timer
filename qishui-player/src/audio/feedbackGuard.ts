/**
 * 回授偵測
 *
 * 擷取系統聲音時，如果處理後的聲音又被自己擷取進來，音量會不斷疊加
 * （嘯叫）。這裡偵測「持續貼近滿刻度」的狀態並要求停止，避免傷害耳朵或喇叭。
 */
export const FEEDBACK_LEVEL = 0.98
export const FEEDBACK_HOLD_MS = 1200

export class FeedbackGuard {
  private hotMs = 0

  /** 傳入目前峰值與距上次的毫秒數；回傳 true 代表偵測到回授，應立即停止 */
  push(level: number, dtMs: number): boolean {
    if (level >= FEEDBACK_LEVEL) {
      this.hotMs += dtMs
      return this.hotMs >= FEEDBACK_HOLD_MS
    }
    // 偶發的瞬間峰值會慢慢扣回，不會誤判
    this.hotMs = Math.max(0, this.hotMs - dtMs)
    return false
  }

  reset() {
    this.hotMs = 0
  }
}
