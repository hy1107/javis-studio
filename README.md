# Paper Javis

用泡泡搭建論文架構的桌面工具：每個論文專案分成章節頁籤，每個頁籤是一張泡泡流程圖（資料來源、處理關卡、模型、產出、決策點）。每個泡泡和連線都可以寫下「為什麼這樣做」的理由，並掛上文獻；最後一鍵匯出結構化 JSON，以及給 LLM 的英文寫作指令。

有 **Mac 版**（Apple 晶片：M1、M2、M3、M4、M5）和 **Windows 版**（Windows 10／11，64 位元）。

- [畫面上的按鈕](#畫面上的按鈕)
- [下載](#下載)
- [Mac 安裝步驟](#mac-安裝步驟)
- [Windows 安裝步驟](#windows-安裝步驟)
- [安裝 Claude Code（AI 功能需要）](#安裝-claude-codeai-功能需要)
- [讀論文（PDF 翻譯閱讀器）](#讀論文pdf-翻譯閱讀器)
- [備份](#備份)
- [更新到新版](#更新到新版)
- [解除安裝](#解除安裝)
- [給開發者：自己打包](#給開發者自己打包)

---

## 畫面上的按鈕

| 按鈕 | 用途 |
| --- | --- |
| 🏠 房子圖示 | 回到主頁（所有專案） |
| 專案名稱 ✎ | 編輯這個專案的資訊：名稱、研究主題、目標期刊、論文語言、引用格式 |
| ⚙ 設定 | Paper Javis 本身的設定：自動備份、Claude Code、使用的模型、資料位置 |
| 📄 論文（專案裡頁籤列最左邊） | 加入論文 PDF、看翻譯進度、打開閱讀器 |
| 匯入專案（主頁） | 只收 `.json` 備份檔：把專案還原回來（加成新專案，不會覆蓋） |
| 匯入流程圖（專案裡） | 把 draw.io 流程圖（`.drawio`、含繪圖資料的 `.png`／`.svg`）或 md 文件轉成泡泡，加到目前的專案 |

## 下載

到這個儲存庫右側的 **Releases**，點最新的版本，在 **Assets** 下載：

| 電腦 | 下載這個檔案 |
| --- | --- |
| Mac（Apple 晶片） | `Paper-Javis-mac.zip` |
| Windows 10／11 | `Paper-Javis-windows.zip` |

> 不確定 Mac 是不是 Apple 晶片：左上角  →「關於這台 Mac」，「晶片」寫 Apple M1／M2／M3／M4／M5 就是。寫 Intel 的話這個版本不能用。

---

## Mac 安裝步驟

1. **解壓縮**：在「下載項目」資料夾雙擊 `Paper-Javis-mac.zip`，會出現 `Paper Javis.app` 和 `安裝說明.txt`。
2. **移到應用程式**：把 `Paper Javis.app` 拖到 Finder 左邊的「應用程式」。
   - 如果已經裝過舊版，先**完全結束**舊版：按 `⌥⌘Esc`，清單裡有 Paper Javis 就選它按「強制結束」，再拖進去選「取代」。專案資料存在別的地方，不會被覆蓋。
   - 打開時如果出現「無法開啟應用程式」，打開「終端機」執行下面第 3 步的 `xattr` 指令，再打開一次。
3. **第一次打開**：在「應用程式」雙擊 Paper Javis。因為這個 app 沒有經過 Apple 公證，第一次會出現「無法打開」或「無法驗證開發者」：
   1. 按「完成」關掉提示。
   2. 打開「系統設定」→「隱私權與安全性」，往下捲到「安全性」。
   3. 會看到「已阻擋 Paper Javis」，按旁邊的「**仍要打開**」，輸入電腦密碼。
   4. 再按一次「打開」。之後就能正常雙擊打開。

   也可以改用終端機（一行）：

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Paper Javis.app"
   ```

4. **放到 Dock**：打開後在 Dock 的圖示上按右鍵 →「選項」→「保留在 Dock 中」。
5. **AI 功能**：照下面的[安裝 Claude Code](#安裝-claude-codeai-功能需要)做一次。

資料存放位置：`~/Library/Application Support/Paper Javis/data`
（選單「資料 → 在 Finder 中顯示資料夾」可以直接打開。）

---

## Windows 安裝步驟

1. **解壓縮**：在 `Paper-Javis-windows.zip` 上按右鍵 →「**解壓縮全部**」→「解壓縮」。
   - 一定要先解壓縮，不能直接在 zip 裡面雙擊執行。
2. **放到固定的位置**：把解壓縮出來的 `Paper Javis` 資料夾整個搬到不會被清掉的地方。建議：
   1. 按 `Win + R`，輸入 `%LOCALAPPDATA%\Programs` 按 Enter（資料夾不存在的話先建一個 `Programs`）。
   2. 把 `Paper Javis` 資料夾整個移進去。
   - 如果已經裝過舊版，先關掉 Paper Javis，再把整個舊資料夾換掉。專案資料存在別的地方，不會被覆蓋。
3. **建立捷徑**：打開 `Paper Javis` 資料夾，在 `Paper Javis.exe` 上按右鍵 →「顯示其他選項」→「傳送到」→「桌面 (建立捷徑)」。
   想放開始功能表的話：右鍵 →「釘選到開始畫面」。
4. **第一次打開**：雙擊桌面捷徑。因為這個程式沒有數位簽章，會出現藍色的「Windows 已保護您的電腦」：
   1. 按「**其他資訊**」。
   2. 按「**仍要執行**」。之後就不會再問。
5. 如果防火牆問要不要允許 Paper Javis 存取網路，可以按「取消」。Paper Javis 只在自己電腦內部（127.0.0.1）通訊，不需要對外開放。
6. **AI 功能**：照下面的[安裝 Claude Code](#安裝-claude-codeai-功能需要)做一次。

資料存放位置：`%APPDATA%\Paper Javis\data`
（選單「資料 → 打開資料夾」可以直接打開。）

---

## 安裝 Claude Code（AI 功能需要）

「AI 建議理由」「md 轉換」「請 Claude 找文獻」都會透過電腦上的 Claude Code 執行，使用你登入的 Claude 訂閱額度，不需要 API key。其他功能不用 Claude Code 也能照常使用。

> Claude Code 需要 Claude 的付費方案（Pro、Max、Team 或 Enterprise）；免費方案不包含 Claude Code。

**Mac**：打開「終端機」（啟動台 → 其他 → 終端機），貼上這行按 Enter：

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

**Windows**：按開始，搜尋「PowerShell」打開，貼上這行按 Enter：

```powershell
irm https://claude.ai/install.ps1 | iex
```

安裝指令執行時不會顯示進度，等它跑完即可。接著：

1. **關掉再重新打開**終端機／PowerShell，輸入 `claude --version`，有出現版本號就是裝好了。
2. 輸入 `claude` 按 Enter，照畫面指示在瀏覽器登入你的 Claude 帳號。登入一次就好，之後可以關掉終端機。
3. 回到 Paper Javis，右上角齒輪「設定」→ Claude Code 顯示「已找到」。如果顯示「沒有找到」，按「重新偵測」，或把 Paper Javis 整個關掉再打開。

詳細說明與疑難排解：<https://code.claude.com/docs/en/setup>

---

## 讀論文（PDF 翻譯閱讀器）

每個專案的文獻庫都可以附上論文 PDF，Paper Javis 會在背景用你的 Claude Code 逐頁翻成繁體中文。

**加入論文**：打開專案後，點頁籤列最左邊的「**📄 論文**」，然後：

- **選擇或拖曳 PDF 檔**：學校圖書館或出版社下載的 PDF，可以一次加好幾篇。在專案裡任何畫面把 PDF 拖進視窗也可以。
- **貼上 arXiv 編號、DOI 或論文網址**：arXiv、OpenReview、ACL Anthology，以及有公開版本的 DOI，都可以直接下載。需要訂閱的論文，請先從學校下載 PDF 再加入。

加入後會自動做這些事：

- 在文獻庫建立一筆文獻，並從論文第一頁補上標題、作者、年份和引用 key。
- 開始全文翻譯。超過 60 頁的論文會先問你，以免一次用掉太多 Claude 額度。

已經在文獻庫裡、還沒有 PDF 的文獻，會列在論文頁下方，按「附上 PDF」即可。主頁的專案卡片也有「📄 論文」按鈕，可以直接進到那個專案的論文頁。

**閱讀器**（論文頁點論文卡片，或在畫布點文獻卡片 →「閱讀論文」）：

- **翻譯**：
  - 逐頁顯示中文翻譯。還沒翻好的頁面可以先看右邊的原文 PDF。
  - 公式、表格會排版好，參考文獻保留原文。
  - 第一次出現的專有名詞會附英文，例如 序列推薦（sequential recommendation）。
- **中英對照**：每段中文下方顯示英文原文。
- **原文 PDF**：右邊的 PDF 會跟著你讀到的頁面切換。
- **劃線和筆記**：選取一段文字，可以用四色螢光筆劃線、加筆記、複製。右邊「筆記」依頁碼整理所有劃線，可以依顏色篩選，點「跳到這裡」回到原文。
- **問 AI**：選取一段文字按「問 AI」，或直接輸入問題。Claude 只根據這篇論文回答，論文沒寫的會直接說沒寫。好的回答可以「存成筆記」。
- **搜尋**：`⌘F`（Windows 用 `Ctrl+F`）同時搜尋原文和譯文，按 Enter 跳到下一個。
- **閱讀狀態**：打開時自動標成「閱讀中」，可以改成「已讀」。閱讀器會記住你讀到哪一頁。文獻庫可以依閱讀狀態篩選，主頁卡片也會顯示已讀幾篇。
- **翻譯控制**：上方進度列可以暫停、繼續，或重試失敗的頁面。

> **翻譯與額度**：每一頁會請 Claude Code 讀一次（一篇 20 頁大約跑 20 次），用的是你 Claude 訂閱的額度。額度用完時翻譯會自動暫停，之後按「再試一次」就會接著翻。翻譯用的模型跟「設定」裡選的一樣，Sonnet 比較快也比較省。關掉 Paper Javis 時沒翻完的論文，下次打開會接著翻。

## 備份

Paper Javis 的專案資料存在你自己的電腦上（位置見上面的安裝步驟），不會上傳到 GitHub。電腦壞掉、遺失或重灌時，沒有備份的專案就找不回來，所以請至少開啟「自動備份」。

### 1. 自動備份（一定要開）

**開啟方式**：右上角齒輪「設定」→「自動備份」→「用這個資料夾開啟自動備份」。開啟時會立刻先備份一次。

預設的備份位置會自動選雲端同步的資料夾，電腦壞掉時還能從雲端拿回來：

| 電腦 | 預設位置 |
| --- | --- |
| Mac，有開 iCloud 雲碟 | iCloud 雲碟 / `Paper Javis 備份` |
| Windows，有裝 iCloud for Windows | iCloudDrive / `Paper Javis 備份` |
| Windows，有 OneDrive | OneDrive / `Paper Javis 備份` |
| 都沒有 | 文件 / `Paper Javis 備份`（只在本機，建議改到雲端或外接硬碟） |

也可以按「選別的資料夾」改放到外接硬碟或其他雲端資料夾。

**資料夾結構**：每個專案有自己的資料夾，用專案名稱命名：

```
Paper Javis 備份/
├─ LLM 增強序列推薦/
│   ├─ LLM 增強序列推薦 2026-12-08 1810.json   ← 專案、劃線、筆記、問答（每天有改才多一份）
│   ├─ LLM 增強序列推薦 2026-12-09 0920.json
│   └─ 論文/                                  ← PDF 和譯文（只存一份，有變才更新）
│       └─ <文獻 id>/original.pdf、pages/
└─ 碩論第二篇/
    └─ 碩論第二篇 2026-12-08 1810.json
```

論文 PDF 每篇約 1～5 MB。100 篇大約 200～500 MB，iCloud 免費的 5 GB 放得下，但要留意其他東西佔用的空間。

還原專案時，Paper Javis 會自動到備份資料夾的「論文」裡把 PDF 和譯文找回來。如果某篇顯示「PDF 不在這台電腦上」，按「從備份資料夾找回」即可。

**怎麼運作**：

- 每天第一次打開 Paper Javis 時檢查一次；一直開著的話每小時檢查一次。
- **有改過的專案才會多存一份**，沒動過的不會重複存。
- 每個專案保留最近 30 份，更舊的自動刪掉。只會刪 Paper Javis 自己產生的備份檔，資料夾裡其他檔案不會動。
- 專案改名時，備份資料夾也會跟著改名。
- 刪除專案時，它的備份不會被刪。
- 新建的專案會在下一次檢查時先備份一份。
- 超過 7 天沒備份或備份失敗時，畫面上方會出現提醒。
- 想馬上存一份：「設定 → 自動備份 → 立即備份」，或主頁卡片「⋯ → 立即備份這個專案」。

**確認備份有上傳到雲端**：

- Mac：Finder 左邊點「iCloud 雲碟」→「Paper Javis 備份」，檔案旁邊沒有雲朵或轉圈圖示就是已上傳。
- iCloud 空間：「系統設定 → 你的名字 → iCloud」可以看到用了多少。免費 5 GB，Paper Javis 的備份很小（每份通常幾十 KB 到幾 MB）。

### 2. 還原

| 情況 | 怎麼做 |
| --- | --- |
| 改壞了，想回到之前某一天 | 主頁專案卡片「⋯ → **歷史版本**」，選一份 →「還原成新專案」。會加成一個新專案，不會覆蓋現在的內容。 |
| 不小心刪掉專案 | 主頁最下方「**最近刪除**」→「救回」（保留 30 天）。 |
| 換電腦、重灌、電腦壞掉 | 在新電腦裝好 Paper Javis，在主頁按右上角「**匯入專案**」，選備份資料夾裡任何一個 `.json` 檔。Mac 和 Windows 的備份檔可以互相匯入。 |

### 3. 再多一層保險（建議）

自動備份是「異地」的那一份；再加上整台電腦的備份，就算雲端帳號出問題也還有一份：

- **Mac**：用外接硬碟開「時光機（Time Machine）」：「系統設定 → 一般 → 時光機」→ 加入備份磁碟。
- **Windows**：用外接硬碟開「檔案歷程記錄」：「控制台 → 系統及安全性 → 檔案歷程記錄」→ 開啟。
  也可以把 `%APPDATA%\Paper Javis\data` 加入要備份的資料夾。

### 4. 手動帶走單一專案

在專案裡點左上角的**專案名稱**（旁邊有鉛筆圖示）→「下載專案檔」，會得到一個 `.json`。在另一台 Paper Javis 的主頁按「匯入專案」選它即可。適合寄給自己或交給別人看。

---

## 更新到新版

1. 到 **Releases** 下載新版的 zip。
2. 關掉 Paper Javis。
3. Mac：把新的 `Paper Javis.app` 拖到「應用程式」選「取代」。
   Windows：把新的 `Paper Javis` 資料夾換掉舊的（桌面捷徑如果失效，重新建立一次）。
4. 打開 Paper Javis，所有專案和設定都還在。

---

## 解除安裝

1. **先確認備份**：「設定 → 自動備份 → 立即備份」，或把資料資料夾複製出來。
2. Mac：把「應用程式」裡的 Paper Javis 丟到垃圾桶。
   Windows：刪掉 `Paper Javis` 資料夾和桌面捷徑。
3. 要連資料一起刪的話，再刪掉資料資料夾：
   - Mac：`~/Library/Application Support/Paper Javis`
   - Windows：`%APPDATA%\Paper Javis`

---

## 給開發者：自己打包

```
main.cjs          Electron 主程式＋本機伺服器（127.0.0.1:18765）、資料存放、Claude Code 呼叫、自動備份
web/index.html    介面（主頁、畫布、文獻庫、閱讀器、匯入匯出）
web/vendor/       離線用的 pdf.js（顯示 PDF）與 KaTeX（顯示公式）
build/pack.cjs    打包
build/seticon.cjs 設定 Windows exe 的圖示與版本資訊
build/icon.icns   Mac 圖示；build/icon.ico Windows 圖示
```

```bash
npm install                          # 執行時需要的 pdf-lib
npm i -D @electron/packager resedit pe-library
node build/pack.cjs darwin arm64     # → out/Paper Javis-darwin-arm64/Paper Javis.app
node build/pack.cjs win32 x64        # → out/Paper Javis-win32-x64/
node build/seticon.cjs "out/Paper Javis-win32-x64/Paper Javis.exe"
```

不經 Electron 直接測試：`PJ_DATA=/tmp/pj node main.cjs 8765`，再打開 <http://127.0.0.1:8765/>。

`.gitignore` 已排除 `data/`、設定檔和備份檔，論文資料不會被提交到這個儲存庫。
