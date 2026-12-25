# Javis Studio 2.0.0-beta.3 交接紀錄

## 2026-12-25 · 分支 `test/coverage-hardening`（補齊高風險邊界與核心視圖測試）

- **Electron IPC 安全邊界抽離與單元測試**：自 `src/main/ipc.ts` 抽離純邏輯 `src/main/ipc-handler.ts`（`createDesktopActionHandler`，支援依賴注入），新增 `tests/ipc.test.mjs` 完整驗證無效視窗、子框架、跨來源、非法 URL 拒絕、`info`／`reveal`／`backup`／`nlm` 對話框選取與取消、未知操作拒絕（`src/main/ipc-handler.ts` 達 100% 行／分支／函式覆蓋）。
- **MCP 工具、Claude CLI 與論文刪除 HTTP 路由測試擴充**：
  - `tests/mcp.test.cjs` 補齊 `ping`、`-32600` 錯誤處理、行程改刪、點子查詢與追加筆記、課程進度與週次修改、專案詳情、稿件待改增查改、以及 `JAVIS_SERVER_FILE` 連接埠解析順序。
  - `tests/claude-cli.test.cjs` 補齊 `research` 模式 `tool_use` 事件、登入錯誤中文提示、無結果錯誤、啟動失敗、中斷取消與 `claudeStatus` 快取／失敗分支（`claude-cli.ts` 行覆蓋 68.84% → 80.93%，分支覆蓋 56.86% → 76.54%）。
  - `tests/paper-discard.test.cjs` 補齊 `POST /api/projects/:pid/papers/:rid/discard` HTTP 路由整合與無效 ID 檢查。
- **React 核心視圖元件測試**：新增 `tests/renderer-views.test.mjs`，以 JSDOM 涵蓋 `ProjectTabs`、`SaveStatus`、`HomeSections`（依專案／狀態／年份／不分組、收合與刪除確認、書櫃與 Skill）、`PaperShelfView`、`CanvasNodes`、`InspectorView`、`ReaderProgressBar`、`ReaderSideView`（pdf／notes／chat）與 `WeekStripView`。
- **P2 覆蓋缺口補齊與測試全量 ESM 化**：
  - 新增 `tests/client-projects.test.mjs`（`web/client/projects.mjs` 達 100% 行／分支／函式覆蓋）；擴充 `tests/skills-nlm-backup.test.mjs`（NLM 邊界錯誤處理）與 `tests/agent.test.mjs`（舊格式停課週與不定期課程 `adhoc`/`sessions`，`schedule.ts` 行覆蓋 87.69% → 96.15%）。
  - 將 `tests/` 內原本 17 個 `.test.cjs` 測試全數轉換為 `.test.mjs`（ESM，保留 `node:fs`／`node:child_process` default import 與 `mock.method` 相容性），目前共 23 個 `.mjs` 測試檔（0 個 `.cjs`）。
- **驗證**：`npm run typecheck`（0 錯誤）、`npm test`（**111/111** 通過，行覆蓋率 51.37% → 54.60%，分支覆蓋率 61.73% → 63.85%）、`npm run build`、`npx playwright test`（**3/3**，0 pageerror）皆通過。

---

## 2026-12-15 · 分支 `feat/paper-delete-grouping`（已合併 `feat/claude-mcp` 與最新 `main` 設計系統）

- **首頁「全部論文」可直接刪除論文**：每列滑過時出現「刪除」，按兩次確認。新增 `POST /api/projects/:pid/papers/:rid/discard`（`src/server/modules/papers/discard.ts`），一次完成拿掉畫布引用、刪除文獻條目、PDF 資料夾移進垃圾桶；任何一步失敗會還原已完成的步驟。原本 `DELETE /papers/:rid` 的搬移邏輯抽成 `trashPaperDir` 共用。
- **全部論文可分組、收合與排序**：新增「依專案／依閱讀狀態／依年份／不分組」，預設依專案；群組標題可點擊收合，收合狀態與分組方式存在 `localStorage`（`pj-hp-group`、`pj-hp-collapsed`）。排序新增「年份（新到舊）」。並已對齊 `main` 的 Morandi Paper 設計系統元件（`SectionHeader`、`Input`、`Select`、`Badge`、`ProgressBar`、`Button`、`Icon`）。
- 驗證：`npm run typecheck`（0 錯誤）、`npm test`（**97/97**）、`npm run build`、`npx playwright test`（**3/3**，0 pageerror）皆通過。
- 尚待：被刪論文目前只能從資料夾 `data/trash/paper-*` 手動找回（30 天後自動清除），還沒有 UI 救回。

---

2026-12-15 · 分支 `feat/claude-mcp`（從 main `c5f196c` 分出）· 加入 Claude 接口（MCP）

## 本輪：Claude 接口（MCP）

- **`mcp/javis-mcp.cjs`**：零依賴 stdio MCP 伺服器，19 個工具（總覽、週行程、行程增改刪、課程進度與週次修改、點子、專案、加入論文、稿件待改、搜尋）。以 App 內建 Electron 執行（`ELECTRON_RUN_AS_NODE=1`），使用者不用裝 Node.js；App 沒開時用 `open -g`（Mac）或直接啟動 exe（Windows）在背景打開。連接埠依序取 `JAVIS_PORT` → `JAVIS_SERVER_FILE`（App 啟動時寫入 `userData/server.json`，結束時刪除）→ 18765。打包時以 `extraResources` 放到 `Resources/mcp/`。
- **`src/server/modules/agent/`**：`/api/agent/*`，寫入在伺服器端逐筆「讀取 → 修改 → 寫回」並用 zod 驗證；`schedule.ts` 移植自 `web/index.html` 的 `weekItems`／`tRange`。
- **`src/server/changes.ts`**：Claude 寫入後經 `GET /api/changes`（SSE）通知畫面重新載入。`GET /api/teaching`、`/api/ideas`、`/api/projects/:pid/ms` 多回傳 `_rev`；畫面帶著比「Claude 最後一次寫入」更舊的 `_rev` 存檔時回 409，畫面重新載入並提醒（`web/index.html` 的 `claudeReload`）。沒帶 `_rev` 的請求維持原行為。`_rev` 不寫進檔案。
- **選單「Claude → 連接 Claude 桌面版…」**（`src/main/desktop.ts`、`src/infrastructure/claude-desktop-config.ts`）：只增改 `mcpServers["javis-studio"]`，先備份為 `claude_desktop_config.json.bak-javis-<時間>`；設定檔壞掉時不修改，改提供「複製設定」。
- **加入論文**：`POST /api/agent/projects/:pid/papers {src}` 沿用 `resolvePdf`／`savePdf`；先建文獻再下載，失敗時刪掉文獻與資料夾；同 arXiv 編號或同網址不重複加入；`pid=inbox` 時自動建立未分專案。畫面收到 `proj:<pid>` 通知後只併入新文獻（不覆蓋畫面上的既有文獻）。不自動翻譯。
- **安全**：本機接口加上 Host 檢查（防 DNS rebinding），沿用原本的 Origin 檢查。

驗證（Linux，Node 24.24、Xvfb）：`npm run typecheck` 0 錯誤；`npm test` **92/92**（新增 `agent`、`mcp`、`claude-desktop-config` 測試）；`npm run build` 成功；`npx playwright test` **3/3**（新增 Claude 接口 E2E：以 Electron Node 模式跑 MCP、畫面即時更新、衝突時不蓋掉 Claude 的修改），0 pageerror。

尚待：Mac／Windows 打包版上實際連接 Claude 桌面版驗收（CI 的打包版 E2E 會跑到 MCP 測試，但腳本路徑用的是 repo 內的 `mcp/`）。

---

# 先前紀錄：2.0.0-beta.1

2026-12-13 · 分支 `feat/v2-typescript`（PR #1 已合併至 main）與 `feat/design-system`（PR #2 已合併至 main） · 完成後端全量 TypeScript 遷移、Morandi Paper 設計系統、核心 React UI 組件庫與互動式組件展示頁

目前可在 Apple Silicon Mac 試用。未合併至 main，也未對外發布。P0 資料一致性、P1 模組拆分、後端全量 TypeScript 遷移與 `electron-vite` 整合、React 頁面遷移及桌面 E2E 均已完成並通過驗證。

## 已完成項目

### P0 · 階段 2，SQLite 與 JSON 資料權責分離（已完成程式與自動化測試）

- `src/infrastructure/database/project-migration.ts` 升級至 `SCHEMA_VERSION = 2`，新增 `storage_meta` 與 `mirror_state`，**正式分離首次匯入（`initialImport`）與日常啟動（`reconcileStartup`）**。
- SQLite 為主權責：**遺失單一 JSON、缺少整個 `tabs/` 或 `refs/` 子目錄、或缺少整個專案目錄時，不再靜默刪除 SQLite 資料**；可從 SQLite 獨立讀回已遷移資料並於寫入時補回副本。
- 離線修改（v1.x、`PJ_STORAGE=json`、降級或交易中斷回復）若 `mtime >= recorded` 會自動併入 SQLite；遇到較舊的過期副本衝突或損壞 JSON 時保留 SQLite 並回報警告。支援 `user_version = 1 → 2` 升級，遇到較新版本 DB（`> 2`）拒絕遷移並安全切回 JSON。
- 垃圾桶還原（`restoreTrash`）改為同時檢查 `projects.exists(pid)` 與磁碟目錄並透過 `storage.importProject(pid)` 原子匯入。
- 尚待手動執行：關閉程式並備份正式研究資料與設定後，於副本執行 `npm run verify:migration -- /path/to/copy/data/projects` 做唯讀演練。`PJ_STORAGE=json` 只切換儲存模式，不會復原資料。

### P1 · 階段 3 至 5，後端模組化、React 遷移與 IPC 邊界

- **階段 3（後端拆分與全量 TypeScript 遷移）**：已將 `src/infrastructure/**/*.ts`（7 個模組）、`src/server/**/*.ts`（12 個模組）與 `main.ts` 全面遷移至 TypeScript，啟用 `strict`、`allowImportingTsExtensions` 與 `erasableSyntaxOnly`：
  - `src/server/modules/manuscripts/routes.ts`（`ms`、`clips`、`synth`、`ms-due`）
  - `src/server/modules/trash/service.ts`（垃圾桶列表、過期清理與安全還原）
  - `src/server/modules/books/routes.ts`（書櫃 CRUD、學習筆記、引用與概念卡）
  - `src/server/modules/teaching/routes.ts`（教學、教材檔案、點子、`linkinfo`）
  - `src/server/modules/skills/routes.ts`（寫作 Skill）
  - `src/server/modules/nlm/routes.ts`（NotebookLM docx/zip 素材包匯出）
  - `src/server/modules/backup/routes.ts`（備份 HTTP 路由）
  - `src/main/index.ts` 直接靜態匯入 `main.ts` 的 `createServerApp`，由 `electron-vite` 將全部後端模組與 Electron 主程式打包為單一 `out/main/index.js`（外部依賴 `hono`、`@hono/node-server`、`pdf-lib`、`zod` 透過 `rollupOptions.external` 維持外部載入），並已自 `electron-builder.yml` 移除舊版 `.cjs` 檔案規則。
  - `npm test` 與 `npm run verify:migration` 直接透過 Node.js 24 原生 TypeScript 執行。
- **階段 4（React 遷移）**：除原有工具列、章節頁籤與儲存狀態外，已從 `web/index.html` 遷移以下所有主要頁面與高互動檢視至 `src/renderer/features/`：
  - `home/ProjectGrid.tsx`（首頁專案卡片與最近刪除區塊）
  - `home/HomeSections.tsx`（首頁全部論文、書櫃、寫作 Skill 區塊）
  - `ideas/IdeasView.tsx`（點子看板與點子詳情頁）
  - `manuscripts/ManuscriptsView.tsx`（稿件版本、討論紀錄與待改清單頁）
  - `submit/SubmitView.tsx`（投稿期刊推薦頁）
  - `papers/PaperShelfView.tsx`（專案內論文書架頁）
  - `teaching/WeekStripView.tsx`、`teaching/TeachingView.tsx`（首頁本週行程、教學總覽、課程詳情與教材清單）
  - `canvas/CanvasNodesView.tsx`、`canvas/InspectorView.tsx`（畫布泡泡節點與右側屬性面板）
  - `reader/ReaderSideView.tsx`（PDF 閱讀器翻譯進度列、原文 PDF 預覽列、筆記清單與 AI 問答側欄）
- **階段 5（IPC 邊界）**：`src/preload/index.ts`、`src/main/ipc.ts` 與 `web/client/projects.mjs` 已新增 `chooseNlm` 原生資料夾選擇 IPC 橋接（沿用同源與 `mainFrame` 檢查），保留瀏覽器與 PDF 串流所需 HTTP 路由。

### 設計系統與共用 UI 組件庫（`feat/design-system`）

- **CSS Design Tokens 與基礎樣式**：新增 `web/styles/tokens.css`（`@layer tokens, base, components;`，系統化莫蘭迪暖紙色盤、語意色、字體、間距、圓角、陰影與 Z-Index，完整保留既有變數別名）與 `web/styles/components.css`，並由 `web/index.html` 載入。
- **核心 React UI 組件庫**：新增 `src/renderer/ui/`（`Button`、`Badge`、`Card`、`ProgressBar`、`SectionHeader`、`EmptyState`、`SegmentedControl`、`Callout`、`Icon`、`Field`、`Input`、`Textarea`、`Select`、`Checkbox`、`cx`）。
- **互動式組件展示頁（Playground）**：新增 `src/renderer/features/design-system/DesignSystemView.tsx`，可由「設定 → 開啟組件展示頁」、URL `?ds=1` / `#design-system` 或 `window.openDesignSystem()` 開啟，支援點擊色票複製 CSS Token 與互動預覽全部組件（含表單與錯誤狀態）。
- **既有視圖全面套用**：重構 `ProjectGrid`、`HomeSections`、`PaperShelfView`、`SubmitView`、`ManuscriptsView`、`IdeasView`、`TeachingView`、`WeekStripView`、`InspectorView`、`ReaderSideView` 與 `CanvasToolbar` 套用設計系統與表單組件，並附設計規範文件 `docs/design-system.md` 與單元測試 `tests/design-system.test.mjs`。

### P1 · 階段 6，桌面 E2E 驗收擴充

- `e2e/desktop.spec.ts` 已擴充涵蓋：PDF 上傳／閱讀狀態／劃線註記、書櫃新增與引用、教學課程與教材檔案上傳、React 稿件建立與版本儲存、React 點子看板與詳情頁、備份快照、垃圾桶刪除與 React UI 救回、以及重啟 Electron 後資料完整讀回。

## 尚待完成事項

- **階段 4 後續整理**：視需要逐步將 `web/index.html` 剩餘互動事件膠水碼、彈窗（Modal）與 pdf.js 逐頁 DOM 渲染進一步模組化。
- **階段 6 真實 AI 驗收**：用非敏感測試文件驗收已登入的 Claude CLI 翻譯、取消、重試與重啟續翻。
- **階段 7–8 跨平台與發布**：
  - 於 Windows x64 實機驗證安裝版及免安裝版的安裝、開啟、儲存、更新、解除安裝與資料保留。
  - 於遠端驗證 `.github/workflows/desktop.yml` 雙平台 CI，正式發布前確認 Mac 簽章與公證（現為 `identity: null`）及 Windows 簽章。

## 重現與驗證

使用 Node.js 24，在新工作目錄執行以下指令（桌面測試需要 GUI）：

```sh
npm ci
npm run build
npm test
npm run test:e2e
npm run package:mac
npm run package:win
```

本輪驗證結果：
- `npm run typecheck`：0 錯誤（涵蓋 `main.ts`、`src/**/*.ts(x)`、`e2e/**/*.ts` 與設定檔）
- `npm test`：**76/76 單元與整合測試通過**（含 `tests/design-system.test.mjs`）
- `npm run build`：Renderer + Electron Main / Preload 建置成功
- `npx playwright test`：**2/2 Electron 桌面 E2E 測試通過（0 pageerror）**

本機安裝包與 SHA256SUMS.txt 在 `release/`，未納入 Git。Apple Silicon Mac 可用下列指令驗證打包版：

```sh
JAVIS_EXECUTABLE="$PWD/release/mac-arm64/Javis Studio.app/Contents/MacOS/Javis Studio" npx --no-install playwright test
```
