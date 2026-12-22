/**
 * 端對端測試（MOCK 後端 + 真實 Chromium Web Audio）
 *
 * 1. DSP 驗證：每個音效/音質用 OfflineAudioContext 渲染測試訊號，量測
 *    低頻能量、Side/Mid 比例、殘響尾音、黑膠底噪等，確認效果「真的有作用」。
 * 2. UI 流程：搜尋 → 播放 → 即時切換全部音效（播放不中斷）→ 音質切換
 *    → 建立清單 → 收藏 → 喜好分析 → 分享連結 → 掃碼登入。
 *
 * 執行：npm run build && npm run test:e2e   （需要 Playwright + Chromium）
 */
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server/index.js'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SHOTS = process.env.SHOTS_DIR || path.join(__dirname, '..', 'test-results')
mkdirSync(SHOTS, { recursive: true })

// E2E_PART=dsp 或 ui 只跑其中一部分（兩者互不相依，可同時執行）；預設全跑
const PART = process.env.E2E_PART || 'all'
let failures = 0
const check = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`)
  if (!cond) failures += 1
}

const app = await createApp({ mock: true })
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s))
})
const base = `http://127.0.0.1:${server.address().port}`

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2 })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))
page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()))

try {
  await page.goto(base)
  await page.waitForFunction(() => window.__qishui)

  /* ================================================================ DSP */
  if (PART !== 'ui') {
  console.log('\n[DSP] 離線渲染每個音效')
  const dsp = await page.evaluate(async () => {
    const { EFFECT_MAP, QUALITY_MAP, defaultParams } = window.__qishui
    const SR = 44100
    const LEN = SR * 3

    // 測試訊號：0~2 秒有聲，2~3 秒靜音（量殘響尾音）
    //  center：1kHz「人聲」+ 60Hz 低音（L=R）；side：左右獨立雜訊（寬伴奏）
    function makeInput(ctx, { centerOnly = false, silent = false } = {}) {
      const buf = ctx.createBuffer(2, LEN, SR)
      const L = buf.getChannelData(0)
      const R = buf.getChannelData(1)
      let s1 = 1, s2 = 7
      const rnd = (s) => ((s = (s * 16807) % 2147483647), s)
      for (let i = 0; i < SR * 2 && !silent; i += 1) {
        const t = i / SR
        const c = 0.25 * Math.sin(2 * Math.PI * 1000 * t) + 0.25 * Math.sin(2 * Math.PI * 60 * t)
        s1 = rnd(s1); s2 = rnd(s2)
        const nL = centerOnly ? 0 : (s1 / 2147483647 - 0.5) * 0.3
        const nR = centerOnly ? 0 : (s2 / 2147483647 - 0.5) * 0.3
        L[i] = c + nL
        R[i] = c + nR
      }
      return buf
    }

    async function render(def, opts = {}) {
      const ctx = new OfflineAudioContext(2, LEN, SR)
      const src = ctx.createBufferSource()
      src.buffer = makeInput(ctx, opts)
      const inst = def.create(ctx, defaultParams(def))
      inst.setPlaying?.(opts.playing ?? true)
      src.connect(inst.input)
      inst.output.connect(ctx.destination)
      src.start()
      const out = await ctx.startRendering()
      inst.dispose()
      return analyse(out)
    }

    function analyse(buf) {
      const L = buf.getChannelData(0)
      const R = buf.getChannelData(1)
      let mid = 0, side = 0, peak = 0, tail = 0, nan = false, low = 0, high = 0
      let lpL = 0, hpPrev = 0, hpOut = 0
      const env = []
      let envAcc = 0
      const a = 1 - Math.exp((-2 * Math.PI * 150) / SR) // 150Hz 一階低通
      const h = Math.exp((-2 * Math.PI * 4000) / SR) // 4kHz 一階高通
      for (let i = 0; i < L.length; i += 1) {
        const l = L[i], r = R[i]
        if (!Number.isFinite(l) || !Number.isFinite(r)) nan = true
        const m = (l + r) / 2, s = (l - r) / 2
        peak = Math.max(peak, Math.abs(l), Math.abs(r))
        if (i < SR * 2) {
          mid += m * m; side += s * s
          lpL += a * (m - lpL); low += lpL * lpL
          hpOut = h * (hpOut + m - hpPrev); hpPrev = m; high += hpOut * hpOut
          envAcc += m * m
          if (i % 441 === 440) { env.push(Math.sqrt(envAcc / 441)); envAcc = 0 }
        } else if (i > SR * 2.15) {
          tail += l * l + r * r
        }
      }
      const n = SR * 2
      // 包絡變異係數：量「律動呼吸」(pumping) 的強度；只取 0.2s 之後避開起音
      const e = env.slice(20)
      const mean = e.reduce((x, y) => x + y, 0) / e.length
      const cv = Math.sqrt(e.reduce((x, y) => x + (y - mean) ** 2, 0) / e.length) / (mean || 1)
      return { rms: Math.sqrt((mid + side) / n), sideMid: side / (mid || 1e-12), lowRatio: low / (mid || 1e-12), highRatio: high / (mid || 1e-12), tail: Math.sqrt(tail / (SR * 0.85)), peak, nan, cv }
    }

    const results = {}
    for (const [id, def] of Object.entries(EFFECT_MAP)) {
      results[id] = {
        normal: await render(def),
        center: await render(def, { centerOnly: true }),
        silentPlaying: await render(def, { silent: true, playing: true }),
        silentPaused: await render(def, { silent: true, playing: false }),
      }
    }
    const quality = {}
    for (const [id, def] of Object.entries(QUALITY_MAP)) quality[id] = await render(def)
    return { results, quality }
  })

  const o = dsp.results.original
  const fmt = (x) => Number(x.toFixed(4))
  for (const [id, r] of Object.entries(dsp.results)) {
    console.log(`  ${id.padEnd(12)} rms=${fmt(r.normal.rms)} peak=${fmt(r.normal.peak)} side/mid=${fmt(r.normal.sideMid)} centerSide=${fmt(r.center.sideMid)} low=${fmt(r.normal.lowRatio)} high=${fmt(r.normal.highRatio)} tail=${fmt(r.normal.tail)} cv=${fmt(r.normal.cv)} noise=${fmt(r.silentPlaying.rms)}`)
    check(!r.normal.nan && r.normal.rms > 0.05, `${id}: 輸出有效且非靜音`)
    check(r.normal.peak < 3, `${id}: 峰值在合理範圍（限幅器前 < 3）`)
  }
  const e = dsp.results
  check(e.superBass.normal.lowRatio > o.normal.lowRatio * 1.5, '超重低音：低頻能量比原聲高 50% 以上')
  check(e.clearVocal.normal.sideMid < o.normal.sideMid * 0.4, '清澈人聲：Side（伴奏）相對 Mid（人聲）明顯降低')
  check(e.surround360.center.sideMid > 0.05, '360 環繞：純中置訊號被旋轉出明顯的立體聲成分')
  check(e.threeD.normal.sideMid > o.normal.sideMid * 1.3, '3D 音效：聲場寬度（Side/Mid）明顯增加')
  check(e.hifiLive.normal.tail > o.normal.tail + 0.01, 'HIFI 現場：訊號停止後仍有殘響尾音')
  check(e.electro.normal.cv > o.normal.cv * 1.5, '動感電音：音量隨節拍「呼吸」起伏')
  check(e.electro.normal.lowRatio > o.normal.lowRatio, '動感電音：鼓點低頻增強')
  check(e.rock.normal.highRatio > o.normal.highRatio * 1.1, '搖滾音效：高頻咬勁/諧波增加')
  check(e.vinyl.silentPlaying.rms > 0.003, '復古唱片：播放中有黑膠底噪')
  check(e.vinyl.silentPaused.rms < e.vinyl.silentPlaying.rms * 0.1, '復古唱片：暫停時底噪淡出')
  check(e.vinyl.normal.highRatio < o.normal.highRatio, '復古唱片：高頻被柔化（溫暖濾鏡）')
  check(e.original.normal.sideMid === o.normal.sideMid && Math.abs(e.original.normal.rms - o.normal.rms) < 1e-9, '原聲：完全直通')
  for (const [id, q] of Object.entries(dsp.quality)) {
    console.log(`  quality:${id.padEnd(9)} rms=${fmt(q.rms)} peak=${fmt(q.peak)} high=${fmt(q.highRatio)}`)
    check(!q.nan && q.rms > 0.05 && q.peak < 3, `音質 ${id}: 輸出有效`)
  }
  check(dsp.quality.hq.highRatio > dsp.quality.standard.highRatio, '高清修復：高頻細節增加')
  check(dsp.quality.loudness.rms > dsp.quality.standard.rms, '智慧響度：響度提升')

  }

  /* ================================================================ UI */
  if (PART !== 'dsp') {
  console.log('\n[UI] 播放流程')
  await page.screenshot({ path: path.join(SHOTS, '01-home.png') })

  await page.click('.nav-item:has-text("搜尋")')
  await page.fill('.search-input', 'night')
  await page.press('.search-input', 'Enter')
  await page.waitForSelector('.track-row')
  check((await page.locator('.track-row').count()) > 0, '搜尋有結果')
  await page.click('.track-row >> nth=0 >> .track-meta')
  await page.waitForFunction(() => window.__qishui.engine.audio.currentTime > 0.5, null, { timeout: 15000 })
  const st = await page.evaluate(() => window.__qishui.engine.debugState())
  check(st.contextState === 'running' && st.hasSource, `音訊經過 Web Audio 圖播放（context=${st.contextState}）`)

  // 頻譜有資料 → 聲音確實流經處理鏈
  const hasSignal = await page.evaluate(async () => {
    const eng = window.__qishui.engine
    const arr = new Uint8Array(eng.frequencyBinCount)
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 50))
      eng.getFrequencyData(arr)
      if (arr.some((v) => v > 0)) return true
    }
    return false
  })
  check(hasSignal, '分析器收到訊號（處理鏈有聲音輸出）')

  console.log('\n[UI] 即時切換音效')
  await page.click('.effect-chip')
  await page.waitForSelector('.sheet-layer.open .effect-card')
  const ids = await page.$$eval('.sheet-layer.open .effect-card', (els) => els.map((e) => e.dataset.effect))
  check(ids.length === 9, `音效卡片共 9 張（原聲 + 8 種）`)
  let stalled = false
  for (const id of [...ids.slice(1), 'original']) {
    const before = await page.evaluate(() => window.__qishui.engine.audio.currentTime)
    await page.click(`.sheet-layer.open .effect-card[data-effect="${id}"]`)
    await page.waitForTimeout(350)
    const after = await page.evaluate(() => ({ t: window.__qishui.engine.audio.currentTime, paused: window.__qishui.engine.audio.paused, s: window.__qishui.engine.debugState() }))
    const selected = await page.$eval(`.sheet-layer.open .effect-card[data-effect="${id}"]`, (el) => el.classList.contains('selected'))
    if (after.paused || after.t <= before) stalled = true
    check(after.s.effect === id && selected, `切換到 ${id}：引擎已套用、卡片顯示選中`)
    if (id === 'surround360') await page.screenshot({ path: path.join(SHOTS, '03-effect-sheet.png') })
  }
  check(!stalled, '切換音效過程播放未中斷')

  // 參數微調
  await page.click('.sheet-layer.open .effect-card[data-effect="superBass"]')
  await page.waitForSelector('.sheet-layer.open .param-row input')
  await page.$eval('.sheet-layer.open .param-row input', (el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, '12')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const savedParams = await page.evaluate(() => JSON.parse(localStorage.getItem('qishui-player:sound')).paramsByEffect.superBass)
  check(savedParams?.bass === 12, '參數微調已即時套用並保存')

  // 音質分頁
  await page.click('.sheet-layer.open .sound-tab:has-text("音質")')
  await page.click('.sheet-layer.open .quality-card[data-quality="master"]')
  await page.waitForTimeout(400)
  check((await page.evaluate(() => window.__qishui.engine.debugState().quality)) === 'master', '音質切換為母帶級')
  await page.waitForSelector('.source-info b:has-text("kbps")', { timeout: 5000 }).catch(() => {})
  await page.screenshot({ path: path.join(SHOTS, '04-quality-tab.png') })
  await page.click('.sheet-layer.open .sheet-head .icon-btn')

  // 播放頁
  await page.click('.pb-left')
  await page.waitForTimeout(1500)
  check((await page.locator('.lyric-line').count()) > 3, '播放頁顯示歌詞')
  check((await page.locator('.lyric-line.active').count()) === 1, '歌詞同步高亮')
  await page.screenshot({ path: path.join(SHOTS, '02-now-playing.png') })
  await page.keyboard.press('Escape')

  // 下一首 / 跳過紀錄
  await page.click('.player-bar [aria-label="下一首"]')
  await page.waitForTimeout(800)

  console.log('\n[UI] 清單 / 喜好 / 分享 / 登入')
  await page.click('.track-row >> nth=0 >> [aria-label="更多"]')
  await page.click('.menu button:has-text("加入播放清單")')
  await page.fill('.modal .input', '測試清單')
  await page.click('.modal button:has-text("建立並加入")')
  await page.click('.player-bar .like')
  await page.click('.nav-item:has-text("我的音樂")')
  await page.waitForSelector('.local-list:has-text("測試清單")')
  check(true, '本地清單建立成功')
  await page.click('.local-list:has-text("測試清單")')
  await page.waitForSelector('.track-row')
  check((await page.locator('.track-row').count()) === 1, '清單內有 1 首歌')
  await page.screenshot({ path: path.join(SHOTS, '05-local-playlist.png') })

  await page.click('.nav-item:has-text("喜好分析")')
  await page.waitForSelector('.stat-card')
  const plays = await page.textContent('.stat-card >> nth=0 >> .stat-value')
  check(Number(plays) >= 2, `喜好分析記錄到播放次數（${plays}）`)
  await page.screenshot({ path: path.join(SHOTS, '06-taste.png') })

  await page.click('.nav-item:has-text("發現")')
  await page.waitForSelector('.note-chip:has-text("因為你喜歡")', { timeout: 8000 })
  check(true, '收藏後，為你推薦改從喜歡的歌找相似歌曲')
  await page.click('.track-row >> nth=0 >> [aria-label="更多"]')
  await page.click('.menu button:has-text("找相似歌曲")')
  await page.waitForSelector('h2:has-text("相似的歌")')
  await page.waitForSelector('.track-row')
  check(true, '可從任一首歌找相似歌曲')
  await page.click('.nav-item:has-text("發現")')
  await page.fill('.share-input', '分享給你 https://music.douyin.com/qishui/share/track?track_id=mock7003 快聽')
  await page.click('.share-box button')
  await page.waitForFunction(() => window.__qishui.usePlayer.getState().current?.id === 'mock7003', null, { timeout: 8000 })
  check(true, '分享連結解析並播放')

  console.log('\n[UI] 推薦流')
  await page.click('.nav-item:has-text("推薦")')
  await page.click('button:has-text("開始推薦")')
  await page.waitForSelector('.feed-card')
  const cur = () => page.evaluate(() => { const s = window.__qishui.usePlayer.getState(); return { id: s.current?.id, t: s.position, index: s.index, left: s.queue.length - s.index - 1, dup: new Set(s.queue.map((x) => x.id)).size !== s.queue.length } })
  await page.waitForFunction(() => window.__qishui.usePlayer.getState().position > 1, null, { timeout: 8000 })
  await page.waitForTimeout(600)
  await page.screenshot({ path: path.join(SHOTS, '08-feed.png') })
  const a = await cur()
  await page.hover('.feed-cover')
  await page.mouse.wheel(0, 200)
  await page.mouse.wheel(0, 200) // 冷卻時間內的第二下不應再跳
  await page.waitForFunction((i) => window.__qishui.usePlayer.getState().index > i, a.index)
  await page.waitForFunction(() => window.__qishui.usePlayer.getState().position > 0.3, null, { timeout: 8000 })
  const b = await cur()
  check(b.index === a.index + 1 && b.id !== a.id, '滾輪往下換一首，且一次只換一首')
  await page.click('.feed .like')
  await page.waitForFunction(() => { const s = window.__qishui.usePlayer.getState(); return s.queue.length - s.index > 1 })
  await page.waitForSelector('.player-bar .like.on')
  check(true, '推薦頁按喜歡，播放列的愛心同步')
  await page.click('.feed [aria-label="不喜歡"]')
  await page.waitForFunction((i) => window.__qishui.usePlayer.getState().index > i, b.index, { timeout: 8000 })
  check(!(await cur()).dup, '不喜歡會換下一首，推薦流沒有重複歌曲')

  // 測試音訊長 30 秒：標示 200 秒的歌即為「試聽片段」
  const playTwo = () => page.evaluate(() => {
    const mk = (id, durationMs) => ({ id, name: id, artists: [], album: '', coverUrl: '', durationMs, genres: [] })
    void window.__qishui.usePlayer.getState().playList([mk('mock7014', 200000), mk('mock7015', 30000)], 0, true)
  })
  await playTwo()
  await page.waitForFunction(() => { const s = window.__qishui.usePlayer.getState(); return s.current?.id === 'mock7015' && s.position > 0.2 }, null, { timeout: 8000 })
  check(true, '推薦流自動略過試聽片段')
  await page.click('.feed .only-full input')
  await playTwo()
  await page.waitForSelector('.feed .preview-note', { timeout: 8000 })
  check((await cur()).id === 'mock7014', '關閉「只播完整歌曲」後會播片段並標示')

  await page.click('.nav-item:has-text("帳號")')
  await page.click('button:has-text("產生登入 QR Code")')
  await page.waitForSelector('.profile-name', { timeout: 30000 })
  check((await page.textContent('.profile-name')).includes('MOCK'), '掃碼登入流程完成並取得帳號資訊')
  await page.click('.nav-item:has-text("音質音效")')
  await page.waitForSelector('.effect-card')
  await page.screenshot({ path: path.join(SHOTS, '07-sound-page.png') })

  }

  console.log('\n[UI] 音效模式')
  await page.click('.nav-item:has-text("音效模式")')
  await page.waitForSelector('.mode-card')
  const ext = await page.evaluate(async () => {
    const eng = window.__qishui.engine
    const ctx = eng.ensureContext()
    // 以 440Hz 正弦波模擬「擷取到的系統聲音」
    const osc = ctx.createOscillator()
    const dest = ctx.createMediaStreamDestination()
    osc.connect(dest)
    osc.start()
    eng.attachStream(dest.stream)
    const wasPaused = eng.audio.paused
    const external = eng.externalActive
    await new Promise((r) => setTimeout(r, 400))
    const level = eng.getLevel()
    eng.detachStream()
    osc.stop()
    return { level, wasPaused, external, after: eng.externalActive }
  })
  check(ext.external && ext.wasPaused, '音效模式：接上外部音源時，內建播放會暫停')
  check(ext.level > 0.01, `音效模式：外部音源有通過音效鏈輸出（峰值 ${ext.level.toFixed(3)}）`)
  check(!ext.after, '音效模式：停止後回到內建播放')
  await page.screenshot({ path: path.join(SHOTS, '09-effects-mode.png') })

  check(pageErrors.length === 0, `頁面沒有 JS 錯誤${pageErrors.length ? '：' + pageErrors.join(' | ') : ''}`)
} catch (error) {
  failures += 1
  console.error(error)
  await page.screenshot({ path: path.join(SHOTS, 'failure.png') }).catch(() => {})
} finally {
  await browser.close()
  server.close()
}

console.log(failures ? `\n${failures} 項失敗` : '\n全部通過')
process.exit(failures ? 1 : 0)
