/**
 * 透過 PowerShell 讀取 / 控制 Windows 系統媒體（SMTC）。
 * 失敗時一律回傳 null，不影響其他功能。
 */
const { execFile } = require('node:child_process')
const path = require('node:path')

const SCRIPT = path.join(__dirname, 'smtc.ps1')
const TIMEOUT_MS = 6000

function run(action) {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Action', action],
      { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 1 << 20 },
      (error, stdout) => {
        if (error) return resolve(null)
        try {
          const parsed = JSON.parse(String(stdout).trim() || '{}')
          resolve(parsed && typeof parsed === 'object' ? parsed : null)
        } catch {
          resolve(null)
        }
      },
    )
  })
}

// 狀態查詢節流：UI 每 3 秒問一次，這裡最多 2 秒跑一次 PowerShell
let cache = { at: 0, value: null }
async function status() {
  if (Date.now() - cache.at < 2000) return cache.value
  const value = await run('status')
  cache = { at: Date.now(), value: value && value.title ? value : null }
  return cache.value
}

async function control(command) {
  if (!['playpause', 'next', 'prev'].includes(command)) return false
  cache = { at: 0, value: null }
  const result = await run(command)
  return Boolean(result && result.ok)
}

module.exports = { status, control }
