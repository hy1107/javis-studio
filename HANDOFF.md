# Javis Studio 2.0.0-beta.1 交接紀錄

2026-12-13 · 分支 `refactor/sqlite-migration-check` · 最新進度已推進至 `f5cb69b`

目前可在 Apple Silicon Mac 試用。未合併至 main，也未對外發布。P0 資料一致性與大部分 P1 模組拆分、React 頁面遷移及桌面 E2E 已完成並通過驗證。

## 已完成項目

### P0 · 階段 2，SQLite 與 JSON 資料權責分離（已完成程式與自動化測試）

- `src/infrastructure/database/project-migration.cjs` 升級至 `SCHEMA_VERSION = 2`，新增 `storage_meta` 與 `mirror_state`，**正式分離首次匯入（`initialImport`）與日常啟動（`reconcileStartup`）**。
- SQLite 為主權責：**遺失單一 JSON、缺少整個 `tabs/` 或 `refs/` 子目錄、或缺少整個專案目錄時，不再靜默刪除 SQLite 資料**；可從 SQLite 獨立讀回已遷移資料並於寫入時補回副本。
- 離線修改（v1.x、`PJ_STORAGE=json`、降級或交易中斷回復）若 `mtime >= recorded` 會自動併入 SQLite；遇到較舊的過期副本衝突或損壞 JSON 時保留 SQLite 並回報警告。支援 `user_version = 1 → 2` 升級，遇到較新版本 DB（`> 2`）拒絕遷移並安全切回 JSON。
- 垃圾桶還原（`restoreTrash`）改為同時檢查 `projects.exists(pid)` 與磁碟目錄並透過 `storage.importProject(pid)` 原子匯入。
- 尚待手動執行：關閉程式並備份正式研究資料與設定後，於副本執行 `npm run verify:migration -- /path/to/copy/data/projects` 做唯讀演練。`PJ_STORAGE=json` 只切換儲存模式，不會復原資料。

### P1 · 階段 3 至 5，後端模組化、React 遷移與 IPC 邊界

- **階段 3（後端拆分）**：已從 `main.cjs` 抽出 7 個通過 `checkJs` + `strict` 型別檢查的領域模組並補齊單元測試：
  - `src/server/modules/manuscripts/routes.cjs`（`ms`、`clips`、`synth`、`ms-due`）
  - `src/server/modules/trash/service.cjs`（垃圾桶列表、過期清理與安全還原）
  - `src/server/modules/books/routes.cjs`（書櫃 CRUD、學習筆記、引用與概念卡）
  - `src/server/modules/teaching/routes.cjs`（教學、教材檔案、點子、`linkinfo`）
  - `src/server/modules/skills/routes.cjs`（寫作 Skill）
  - `src/server/modules/nlm/routes.cjs`（NotebookLM docx/zip 素材包匯出）
  - `src/server/modules/backup/routes.cjs`（備份 HTTP 路由）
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
- `npm run typecheck`：0 錯誤
- `npm test`：**74/74 單元與整合測試通過**
- `npm run build`：Renderer + Electron Main/Preload 建置成功
- `npx playwright test`：**2/2 Electron 桌面 E2E 測試通過（0 pageerror）**

本機安裝包與 SHA256SUMS.txt 在 `release/`，未納入 Git。Apple Silicon Mac 可用下列指令驗證打包版：

```sh
JAVIS_EXECUTABLE="$PWD/release/mac-arm64/Javis Studio.app/Contents/MacOS/Javis Studio" npx --no-install playwright test
```
