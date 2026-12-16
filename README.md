# 資產管理儀表板

個人投資組合追蹤桌面應用程式，以五桶資產配置框架為核心設計。資料完全存放在本機，不經過任何雲端服務。

> 這是[一個工程師的財務自白](https://www.youtube.com/@luge.finance)播客系列的配套工具，EP17 有完整示範。

---

## 下載安裝

| 平台 | 版本 | 下載 |
|------|------|------|
| Windows 10 / 11 | v1.2.0 | [asset-dashboard_1.2.0_x64-setup.exe](https://github.com/Shiauka/asset-dashboard-tauri/releases/download/v1.2.0/asset-dashboard_1.2.0_x64-setup.exe) |
| macOS（Apple 晶片） | v1.2.0 | [asset-dashboard_1.2.0_aarch64.dmg](https://github.com/Shiauka/asset-dashboard-tauri/releases/download/v1.2.0/asset-dashboard_1.2.0_aarch64.dmg) |

所有版本：[Releases 頁面](https://github.com/Shiauka/asset-dashboard-tauri/releases)

> Mac 版第一次開啟如果被擋下，請到「系統設定 → 隱私權與安全性」按「仍要打開」。Intel Mac 與 Linux 使用者請參考下方[自行編譯](#自行編譯)章節。

---

## 功能

| 分頁 | 說明 |
|------|------|
| 資產分布 | 圓餅圖顯示資產桶配置現況，點擊可展開個股明細；條形圖比對目標比例 vs 實際比例。資產桶可自訂：新增／刪除／改名／改色／排序，預設五桶、用不到的桶可刪掉（不會留空桶） |
| 資產走勢 | 以本機 JSON 快照繪製歷史資產曲線 |
| 績效分析 | 時間加權報酬率（TWR）計算，區隔投入資金與投資報酬；報酬率同時顯示**損益金額**（期末資產−期初資產−當期淨存入），含累計 / 今年 / 近一年，以及各年度、各月度的損益金額 |
| 退休規劃 | 設定目標金額、退休年齡、月投入，自動計算達成進度與所需年化報酬率，含退休軌跡圖；年度／月度里程碑以「**計畫 vs 實際**」呈現（計畫值錨定開始追蹤日，對照實際快照算出領先/落後計畫的金額） |
| 再平衡分析 | 計算各標的缺口（萬元 / 股數），支援台幣 / 美金帳戶分開檢視；偏離警示門檻可自訂（預設 5%，依個人風險偏好調整）；新資金分配助手可選擇「另外從防禦桶提領」一筆金額併入分配池（內部重新分配，不虛增總資產，低於防禦桶目標時會自動優先補回） |
| 防禦桶階梯 | 股市從高點下跌時，依你自訂的跌幅階梯動用防禦桶加碼股票，漲回後再依自訂規則換回；可自動或手動選階，只調整目標比例並在再平衡分頁給買賣建議，不會自動動帳（預設關閉） |
| 持倉明細 | 管理股票與現金帳戶，自訂目標配置比例；可切換「損益視圖」——顯示每檔持倉的均攤成本（WAC）、未實現損益金額與損益百分比 |
| 交易紀錄 | 買入、賣出、現金轉帳、**股息收入**完整記錄，支援編輯與刪除（自動回溯調整歷史快照） |

**其他功能：**
- 總資產同時顯示台幣與折合美元，並按計價幣別拆分「台幣資產 / 美元資產」（原值加總，非全資產折算）
- 啟動時自動從 Yahoo Finance 抓取最新報價與 USD/TWD 匯率
- 隱藏金額模式（一鍵模糊所有數字）
- 資料以每日 JSON 快照格式存放在自訂根目錄
- **稅務紀錄**：績效分析頁顯示已實現損益與股息收入，按年度匯整，附賣出明細（均攤成本、賣出價、損益金額）
- **TWR 歷史匯率修正**：每次存快照時記錄當時 USD/TWD 匯率，TWR 計算以存入當下的匯率換算 USD 現金流；升級前的舊快照無歷史匯率記錄，自動以當前匯率近似
- **緊急備用金**：指定一筆固定金額（例如 100 萬）與它實際存放的現金帳戶，這筆錢不參與配置比例計算——其他資產的目標 % 加總仍是 100%，不必因為備用金而每次重算比例。比例的分母改用「可配置資產」（總資產 − 已到位的備用金），現金桶現值同步扣除；總資產卡片仍顯示完整淨值，績效與退休進度不受影響。認列帳戶餘額不足時自動縮到實際金額並顯示缺口

---

## 五桶框架

| 桶子 | 預設標的 | 目標比例 |
|------|---------|---------|
| 核心桶 | 0050 / VOO | 35% |
| 攻擊桶 | 00631L / QQQ | 30% |
| 全球分散桶 | VEA / VWO | 15% |
| 另類資產桶 | IBIT / IAU | 5% |
| 現金防禦桶 | SGOV / 台幣活存 | 15% |

標的和比例可在持倉明細分頁自由調整。

---

## 技術架構

- **前端**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Recharts + Radix UI
- **後端**：Tauri v2（Rust）— 負責檔案讀寫、報價抓取、歷史快照回溯更新
- **資料儲存**：本機 JSON 檔，存放在使用者指定的根目錄（月份化快照 `snapshots/YYYY-MM.json` + 共用交易記錄 `transactions.json`）

---

## 自行編譯

### 前置需求

所有平台都需要：

- **Node.js 18+**：https://nodejs.org/
- **Rust**：https://rustup.rs/（安裝後執行 `rustup update stable`）

---

#### Windows

1. **Microsoft C++ Build Tools**
   安裝 [Visual Studio Build Tools 2022](https://visualstudio.microsoft.com/visual-cpp-build-tools/)，勾選「C++ 桌面開發」工作負載。

2. **WebView2 Runtime**
   Windows 10（2004 後）和 Windows 11 已內建，若沒有請至 [Microsoft 官網](https://developer.microsoft.com/microsoft-edge/webview2/) 下載 Evergreen Bootstrapper。

3. **Node.js**：建議用 [nvm-windows](https://github.com/coreybutler/nvm-windows) 管理版本。

#### macOS

```bash
# 安裝 Xcode Command Line Tools
xcode-select --install
```

#### Linux（Ubuntu / Debian）

```bash
sudo apt update
sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  build-essential \
  curl \
  wget \
  file \
  libxdo-dev \
  libssl-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev
```

其他發行版請參考 [Tauri 官方文件](https://v2.tauri.app/start/prerequisites/)。

---

### 編譯步驟

```bash
# 1. clone 專案
git clone https://github.com/Shiauka/asset-dashboard-tauri.git
cd asset-dashboard-tauri

# 2. 安裝前端相依套件
npm install

# 3-A. 開發模式（開啟 Tauri 視窗，支援 hot-reload）
npm run dev

# 3-B. 打包成安裝程式
npm run build
```

第一次執行 `npm run build` 時，Cargo 需要下載並編譯 Rust 依賴，大約需要 5–15 分鐘（視網速與 CPU 而定），之後增量編譯會快很多。

**編譯產出位置：**

| 平台 | 產出路徑 | 檔案類型 |
|------|---------|---------|
| Windows | `src-tauri/target/release/bundle/nsis/` | `.exe` 安裝程式 |
| Windows | `src-tauri/target/release/bundle/msi/` | `.msi` 安裝程式 |
| macOS | `src-tauri/target/release/bundle/dmg/` | `.dmg` |
| Linux | `src-tauri/target/release/bundle/deb/` | `.deb` |
| Linux | `src-tauri/target/release/bundle/appimage/` | `.AppImage` |

---

### 僅跑前端（瀏覽器模式）

不需要 Rust 環境，適合只想看 UI 的情況：

```bash
npm install
npm run vite:dev
# 開啟 http://localhost:1420/?demo 可使用示範資料
```

> 注意：瀏覽器模式下報價抓取、本機檔案讀寫等功能無法使用（需要 Tauri 後端）。

---

## 測試（回歸測試）

以 [Vitest](https://vitest.dev) 守護核心計算與資料相容性，**每次 release 前必跑**（`npm run build` 會透過 `prebuild` 自動先跑，測試沒過就不編譯）。

```bash
npm test            # 跑全部測試（CI / release 用）
npm run test:watch  # 開發時監看模式
npm run test:update # 計算邏輯「刻意」改動、確認新結果正確後，更新 golden 快照
```

涵蓋範圍：

- **`calc.test.ts` — 計算金標準回歸**：對 5 組決定性資料（含 3 年 904 筆快照 / 36 個月、現金流落在無快照日、跨年、單一快照等邊界），對 TWR、分類、再平衡、新資金分配、所需報酬率等全部計算做 snapshot 比對。任何輸出變動都會被測出來；若是預期內的改動，用 `npm run test:update` 更新快照。
- **`store.test.ts` — 資料相容性 / 備份還原**：用合成 fixtures 涵蓋舊版資料格式（舊 retirement 結構、缺 `transactions`/`snapshots`/`target_pct` 等欄位、壞 JSON），驗證 `loadState` 正確遷移、不遺失資料、不誤清空；以及 `save → load` 還原無損。
- **`features.test.ts` — 新功能正確性**：涵蓋均攤成本 WAC 計算（加權、手續費、部分賣出）、股息交易 apply / reverse / 快照回推、稅務損益 by-year 統計、TWR 歷史匯率方向性驗證；以及 `new_position` 重複建立同一標的的股數累計回歸測試（v0.5.1 修正）。

> ⚠️ 改動 `calc.ts` 的計算邏輯後，務必先跑 `npm test`。若快照測試失敗但你確定新數字正確，才用 `test:update` 更新；否則代表不小心改壞了既有計算。

---

## 資料儲存說明

第一次啟動後，點擊工具列的 📁 圖示，設定「根目錄」路徑（例如 `C:\Users\你的帳號\Documents\AssetDB`）。

之後新增交易、修改持倉或設定、更新報價、切回視窗時都會自動存檔，在根目錄寫入以下檔案：

| 檔案 / 資料夾 | 說明 |
|------|------|
| `snapshots/YYYY-MM.json` | 月份化持倉快照（單檔存該月所有日期的 map，含持股、現金、匯率、退休設定）|
| `transactions.json` | 所有交易記錄（全域共用，不隨日期重複）|
| `sync.json` | 與帳務管家雙向 sync 的 ID 清單，防止重複匯入（只在有使用帳務管家時出現）|
| `snapshots/backup/` | 每個月快照的「上一版」，覆蓋前自動保留 |
| `backup/daily/YYYY-MM-DD/` | 每天第一次開啟或存檔時的整份資料備份，保留最近 14 天 |
| `backup/corrupt/` | 讀不懂的損毀檔案會先搬到這裡保存，絕不直接刪除或覆蓋 |

再次開啟 app 時，自動讀取最新快照與交易記錄，重建歷史走勢圖。

### 資料保護

- **不會寫壞檔案**：所有寫入都是「先寫暫存檔、完成後才替換」；一次要改多個檔案時會先記錄在 `.journal.json`，中途被關掉或當機，下次開啟會自動補完。
- **檔案壞掉會自動修復或停止寫入**：快照檔損毀時會從 `snapshots/backup/` 或每日備份自動修復並提示；無法修復時畫面頂端會顯示紅色說明，並**停止所有儲存**，不會用不完整的資料覆蓋。
- **找不到資料夾**（隨身碟沒插、雲端未同步、資料夾改名）時會明確提示並停止讀寫，不會自己建一個空資料夾。
- **同一時間只能開一個視窗**；若資料夾被其他程式改過，存檔前會發現並請你重新載入，不會互相覆蓋。
- 手動救回資料：關閉程式後，從 `backup/daily/` 找最近日期的同名檔案複製回原位置即可。

所有資料保留在本機，不上傳任何伺服器。

---

## License

MIT
