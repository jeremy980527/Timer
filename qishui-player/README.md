# 汽水播放器（個人自用）

以 [qishui-api](https://github.com/guowenye/qishui-api) 為資料來源的桌面音樂播放器。
**Electron + React + TypeScript + Web Audio API**，重點在用戶端即時運算的「音質 / 音效」系統。

> ⚠️ 僅供個人自用，不上架、不公開分享。本程式不破解 SVIP、不取得或解鎖付費音軌；
> 所有音效都是本機 Web Audio 訊號處理，SVIP 標籤純屬介面裝飾。

![音效面板](docs/screenshots/03-effect-sheet.png)

| 播放頁 | 音質分頁 | 喜好分析 |
|---|---|---|
| ![](docs/screenshots/02-now-playing.png) | ![](docs/screenshots/04-quality-tab.png) | ![](docs/screenshots/06-taste.png) |

## 快速開始

```bash
cd qishui-player
npm install

# 方式 A：桌面 App（推薦）— 內建後端，一個指令啟動
npm start                 # = 建置前端 + 啟動 Electron

# 方式 B：瀏覽器開發模式（熱更新）
npm run dev               # 後端 127.0.0.1:3300 + Vite 127.0.0.1:5173
npm run electron:dev      # 同上，再用 Electron 開啟

# 離線 / 不連上游：假資料 + 程式產生的測試音訊
npm run dev:mock
```

需求：Node.js ≥ 18。`npm install` 會從 GitHub 安裝 qishui-api（已鎖定 commit）。
若上游搜尋需要簽名 header，可在 `qishui-player/.env` 設定 `QISHUI_X_HELIOS`、`QISHUI_X_MEDUSA`（見 qishui-api README）。

## 架構

```
┌──────────────────────── Electron（或瀏覽器）────────────────────────┐
│ React UI ──► zustand stores ──► AudioEngine (Web Audio 圖)          │
│   │              │  playerStore / soundStore / authStore             │
│   │              └► IndexedDB (Dexie)：本地清單、播放事件、喜好統計    │
│   └ fetch /api/*, <audio src="/stream?url=…">                        │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ 同源 HTTP（只綁 127.0.0.1）
┌───────────────────────────────▼─────────────────────────────────────┐
│ server/index.js（本地 BFF）                                          │
│   /api/*   → 直接掛載 qishui-api 的 Express app                       │
│   /stream  → 音訊代理：補 CORS + Range（Web Audio 處理跨網域音訊必需）  │
│   /        → dist/ 靜態檔                                            │
└──────────────────────────────────────────────────────────────────────┘
```

為什麼需要 `/stream`：`MediaElementAudioSourceNode` 讀取沒有 CORS header 的跨網域音訊時，
瀏覽器會強制輸出靜音，音效就無法運作。代理只允許汽水/抖音 CDN 網域，避免變成開放代理。

### 資料夾結構

```
qishui-player/
├─ electron/main.cjs          Electron 主程序（啟動內建後端、背景播放設定）
├─ server/
│  ├─ index.js                本地後端：掛載 qishui-api、/stream、靜態檔
│  ├─ stream.js               音訊串流代理（Range、網域白名單、base64 URL 解碼）
│  ├─ mock.js / mockAudio.js  離線假資料與測試音訊產生器
├─ src/
│  ├─ api/                    qishui-api 封裝
│  │  ├─ client.ts            所有 API 呼叫、錯誤/逾時處理、歌曲詳情快取
│  │  ├─ normalize.ts         上游回應 → App 模型
│  │  ├─ shareLink.ts         分享連結/分享文案解析
│  │  └─ types.ts
│  ├─ audio/                  ★ 音質 / 音效系統
│  │  ├─ AudioEngine.ts       訊號鏈、熱插拔插槽（交叉淡化）、EQ、限幅器
│  │  ├─ dsp.ts               Mid/Side 矩陣、程式產生殘響 IR、飽和曲線、黑膠雜訊
│  │  ├─ quality.ts           音質模式（標準/高清修復/智慧響度/母帶級）
│  │  ├─ soundStore.ts        設定狀態與持久化、EQ 預設
│  │  └─ effects/             8 種音效（spatial.ts / tonal.ts / vinyl.ts）
│  ├─ player/                 播放佇列、歌詞解析、系統媒體控制
│  ├─ library/                IndexedDB、本地清單、喜好記錄、推薦排序、類型推斷
│  ├─ auth/authStore.ts       掃碼登入流程
│  ├─ components/ pages/      UI
│  └─ styles/app.css          深色主題
└─ tests/
   ├─ logic.test.ts           歌詞、分享連結、類型推斷、正規化、推薦排序
   ├─ library.test.ts         本地清單 CRUD、喜好記錄（fake-indexeddb）
   └─ e2e.mjs                 Chromium 實測：DSP 量測 + 完整 UI 流程
```

## 音效模式（搭配官方汽水）

部分歌曲的公開音源只有試聽片段。「音效模式」改由官方汽水播放完整歌曲，本機只做音效處理：

```
官方汽水（完整音訊）→ Windows 系統聲音擷取 → 本機音效鏈 → 耳機
```

- Electron 主程序以 `setDisplayMediaRequestHandler` 回應 `audio: 'loopbackWithMute'`（Windows），
  擷取系統聲音並靜音原本輸出，不需要安裝虛擬音源線；畫面軌取得後立即關閉，不會錄到螢幕。
- 擷取到的 `MediaStream` 接上與一般播放相同的音效鏈（`AudioEngine.attachStream`），8 種音效與 EQ 皆可即時切換。
- 內建回授偵測（`audio/feedbackGuard.ts`）：輸出持續貼近滿刻度 1.2 秒就自動停止，避免嘯叫。
- 可選擇輸出裝置（`AudioContext.setSinkId`）。
- Windows 系統媒體（SMTC）資訊透過 PowerShell 讀取（`electron/smtc.ps1`），顯示官方汽水正在播的歌並可控制上一首／播放／下一首。
- 只即時處理正在播放的聲音，不解密、不錄音、不存檔。

## 音效系統

訊號鏈：

```
<audio> → MediaElementSource → 輸入級(強制立體聲, −2dB)
       → [音質插槽] → [音效插槽] → 10 段 EQ → 限幅器(−1.5dBFS) → 音量 → 分析器 → 輸出
```

**即時切換**：「插槽」切換時新舊兩組節點並聯，以等功率曲線在 150ms 內交叉淡化，
完成後才拆掉舊節點 → 音樂不中斷、不爆音。參數微調用 `setTargetAtTime` 平滑過渡；
所有 LFO（360 旋轉、電音律動、黑膠轉速飄移）都是 `OscillatorNode` 直接驅動 `AudioParam`，
在音訊執行緒運行，不受 UI 卡頓影響。

| 音效 | 處理方式 | 可調參數 |
|---|---|---|
| 360 環繞 | 降混單聲道 → HRTF Panner，由 sin/cos 正交振盪器驅動繞頭旋轉；保留部分立體乾聲；小房間殘響 | 旋轉速度、環繞強度、空間感 |
| 超重低音 | lowshelf + 次低頻 peaking；並行「心理聲學低音」：抽低頻 → 飽和產生諧波 → 高通只留諧波；壓縮器控動態 | 低音增益、頻點、衝擊感 |
| 清澈人聲 | Mid/Side 拆分：Mid 削低頻與 300Hz 混濁、提升 1k/2.8k 與空氣感；Side（伴奏）衰減 | 人聲突出、伴奏削弱、空氣感 |
| 3D 音效 | L/R 各自進 HRTF 放在前方 ±角度略高處（耳機外化）；Side 擴寬 + Haas 延遲；早期反射 | 立體深度、聲像角度、距離感 |
| HIFI 現場 | 預延遲 + 程式產生的大廳殘響（去相關、高頻隨時間衰減）；乾聲空氣感與擴寬 | 現場感、場館大小、清晰度 |
| 動感電音 | V 型 EQ；與 BPM 同步的鋸齒 LFO 調變增益（側鏈 pumping）；擴寬 + 壓縮 | 鼓點、高頻亮度、律動呼吸、BPM |
| 搖滾音效 | 搖滾 EQ（100/400/2.5k/6k）；並行 tanh 飽和；中速壓縮 | 失真驅動、低頻厚度、吉他咬勁 |
| 復古唱片 | 頻寬限制 + 溫暖 EQ；非對稱磁帶飽和；DelayNode 調變模擬 wow/flutter；聲場收窄；程式產生的嘶聲/爆裂/隆隆聲（只在播放時出現） | 黑膠雜音、溫暖度、轉速飄移 |

音質分頁：**標準**（直通）、**高清修復**（高頻諧波激勵）、**智慧響度**（慢速 AGC）、
**母帶級**（Linkwitz-Riley 三頻段壓縮）。另顯示目前音源推估位元率與輸出取樣率。
來源音軌本身由 qishui-api 回傳的公開音訊決定。

所有 IR、雜訊皆以程式產生，不需任何音檔資源。

## 喜好與推薦

- 事件：`play`、`complete`（聽過 90% 或自然結束）、`skip`（不到 50% 就切歌）、`like`
- 類型推斷：上游 tag 欄位 → 歌名/專輯關鍵字 → 文字語系；可在歌曲「⋯」手動標記（優先）
- 「推薦」頁：一次一首的無限推薦流（`src/player/feed.ts`），依即時反應補歌
- 跳過強度：10 秒內 4、30 秒內 2.5、更晚 1.5；「不喜歡」8
- 每首權重 = (播放 + 1.5×聽完 + 6×收藏 − 跳過強度 − 不喜歡) × 0.5^(距今天數/30)，分攤到歌手與類型
- 推薦分數 = 0.45×歌手親和 + 0.35×類型親和 + 0.15×新鮮度 + 收藏加成 − 跳過懲罰
- 「發現 → 為你推薦」從收藏／常聽的歌挑種子，讀公開分享頁的相關歌曲當候選，再依此排序；混入約 20% 電台歌曲。沒有喜好紀錄時只用電台

## 其他功能

- 搜尋（歌曲/歌單、搜尋紀錄）、推薦歌單、歌單詳情、複製為本地清單
- 分享連結：可直接貼整段分享文案；長連結本地解析，短連結交給後端跟隨轉址
- 歌詞：LRC / 逐字 KRC 類 / JSON 句子，二分搜尋同步高亮、點行跳轉
- 播放模式：列表循環 / 單曲循環 / 隨機；佇列管理；啟動時恢復佇列
- 背景播放 + 系統媒體控制（Media Session：Windows SMTC、macOS 控制中心、Linux MPRIS、多媒體鍵）
- 快捷鍵：空白鍵播放/暫停、←/→ 快退快進 5 秒、Alt+←/→ 上下首
- 掃碼登入（需用已登入的抖音 App 掃），也可手動輸入 sessionid；只存本機
- 穩定性：載入 token 防競態、失效音源自動跳下一首（連續 3 次失敗即停止）、Web Audio 不可用時退回原生播放

## 測試

```bash
npm test                          # 18 個單元測試
npm run build && npm run test:e2e # 需 Playwright（npm i -D playwright && npx playwright install chromium）
```

E2E 會在真實 Chromium 中用 OfflineAudioContext 渲染每個音效並量測：低頻能量、Side/Mid 比例、
殘響尾音、包絡起伏、底噪等，確認每個音效都真的有作用；再走一遍搜尋→播放→切換全部音效（檢查播放不中斷）→
音質→清單→收藏→喜好→分享→登入的完整流程。

## 已知限制

- 部分歌曲的公開音源只有約 60 秒試聽片段，介面會標示；完整版需在汽水官方播放。
- 上游可用性取決於 qishui-api 與汽水服務本身；搜尋/曲目詳情可能需要簽名 header（見 qishui-api 說明）。
- HRTF 空間類音效（360、3D）需戴耳機才有完整效果。
- 音效模式的系統聲音擷取僅 Windows 桌面版支援；其他環境需改用虛擬音源線（VB-CABLE）。
- 本地資料存在 IndexedDB（Electron 的使用者資料夾內）；移除 App 資料即清空。
