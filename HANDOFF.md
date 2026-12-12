# Javis Studio 2.0.0-beta.1 交接紀錄

2026-12-13 · 分支 `refactor/sqlite-migration-check` · 上一筆提交 `771d81c`

目前可在 Apple Silicon Mac 試用。八階段改造尚未結案，未合併至 main，也未對外發布。建議先處理資料一致性，再擴大介面重構。

## 優先接手事項

### P0 · 階段 2，確認 SQLite 與 JSON 的資料權責

- `src/infrastructure/database/sqlite-projects.cjs` 處理專案、頁籤及文獻。寫入順序為 SQLite 交易、JSON 副本、提交交易。資料庫失敗時會切回 JSON。
- `project-migration.cjs` 每次啟動仍會依 JSON 同步。**移除 JSON 頁籤或文獻會被視為刪除，請勿清理原始檔。** PDF、筆記、譯文、教學、稿件等仍依賴原資料夾。
- 正式切換前，先用完整資料副本驗證。決定舊版離線修改、遺失檔案與衝突的處理方式，將首次匯入與日常啟動分開。補測交易中斷、缺少整個子目錄、還原同 ID 專案與跨版本回復。驗收時需能從 SQLite 獨立讀回已遷移資料，且遺失副本不會造成靜默刪除。
- 尚未使用正式研究資料驗證。先關閉程式並備份整個使用者資料目錄與設定。用 `npm run verify:migration -- /path/to/copy/data/projects` 做唯讀演練。需要退回時，保留現況並另行還原完整副本。`PJ_STORAGE=json` 只切換儲存模式，不會復原資料。

### P1 · 階段 3 至 5，逐步拆分程式

- TypeScript 已涵蓋 `src/main/` 的桌面生命週期、選單、視窗與 IPC。逐一從 `main.cjs` 抽出稿件、教學、書櫃及備份等業務邏輯，先為舊行為補測。現有型別檢查未涵蓋整份 main.cjs。
- React 已涵蓋工具列、章節頁籤及儲存狀態。從 `web/index.html` 逐頁遷移畫布、首頁、閱讀器、稿件與教學。保留鍵盤操作、拖曳、復原、自動儲存和切頁行為。
- `src/preload/index.ts` 與 `src/main/ipc.ts` 已支援資料位置、顯示資料夾和選擇備份位置。繼續整理共用狀態與桌面權限邊界，保留瀏覽器與 PDF 串流所需 HTTP 路由。前端模組放在 `web/client/`，放回 /api/ 會造成 404。

### P1 · 階段 6 至 8，驗收與發布

- 擴充 `e2e/desktop.spec.ts`，涵蓋 PDF 閱讀與註記、書櫃、教材、稿件版本、匯入匯出、垃圾桶和備份還原。另用非敏感測試文件驗收已登入的 Claude CLI 翻譯、取消、重試與重啟續翻。現有模擬測試不能證明實際 AI 服務可用。
- Windows x64 安裝版及免安裝版已從 Mac 交叉建置。需在 Windows 分別驗證安裝、開啟、儲存、更新、解除安裝與資料保留。
- `.github/workflows/desktop.yml` 已配置雙平台工作和產物上傳，尚未在遠端驗證。正式發布前確認 CI、Mac 簽章與公證、Windows 簽章。現有 Mac 設定為 `identity: null`。測試包均未正式簽章。

## 重現與驗證

階段 1 已導入 Electron Vite 與 Electron Builder。使用 Node.js 24，在新工作目錄執行以下指令。初次安裝及打包需網路，桌面測試需要 GUI。

```sh
npm ci
npm run build
npm test
npm run test:e2e
npm run package:mac
npm run package:win
```

上一輪 42 項自動化測試、型別檢查、Mac 打包版 Playwright 測試與 DMG 校驗通過。桌面測試使用隔離目錄，驗證教學及研究切換、建立專案、畫布新增節點、論文／投稿／稿件頁面切換、讀回備份及重啟。頁面切換僅確認畫面可進入。

本機安裝包與 SHA256SUMS.txt 在 `release/`，未納入 Git。Apple Silicon Mac 可用下列指令驗證打包版。

```sh
JAVIS_EXECUTABLE="$PWD/release/mac-arm64/Javis Studio.app/Contents/MacOS/Javis Studio" npx --no-install playwright test
```
