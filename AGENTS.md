# AGENTS.md — Javis Studio 2.0 開發協作規範

本文件定義 AI Agent 與開發者在本專案協作時的技術約束、架構紅線與交付流程。

## 1. 專案架構與啟動

- **桌面主程式**：`src/main/`、`src/preload/`（由 `electron-vite` 打包至 `out/main/index.js`、`out/preload/index.js`）
- **本機後端**：`main.ts`、`src/server/**/*.ts`、`src/infrastructure/**/*.ts`（打包進 `out/main/index.js`，亦可由 Node.js 24 直接執行）
- **前端介面**：`src/renderer/features/**/*.tsx`（由 Vite 編譯至 `web/generated/`）＋ `web/`
- **常用指令**：
  - `npm run typecheck` — TypeScript 嚴格檢查（`tsc --noEmit`）
  - `npm test` — 單元與整合測試（Node.js 24 原生執行 `.ts`）
  - `npm run build` — 完整建置（typecheck + renderer + electron-vite）
  - `npx playwright test` — Electron 桌面版 E2E 驗收
  - `npm start` / `npm run dev` — 桌面版啟動／開發模式
  - `node main.ts 8765` — 本機網頁版啟動（支援 `PJ_DATA=/tmp/pj` 隔離資料）

## 2. 語言與風格

- 對話回覆、使用者介面文案、錯誤訊息與交接文件一律使用**繁體中文（台灣用語）**。
- 保持回覆簡潔，直接說明做了什麼、驗證結果與下一步。

## 3. 技術與架構紅線（必守）

1. **Node.js 24 原生 TypeScript 相容**
   - 嚴格遵守 `tsconfig.json`：`strict: true`、`allowImportingTsExtensions: true`、`erasableSyntaxOnly: true`。
   - 禁止使用不可擦除語法（`enum`、`namespace`、建構子參數屬性等）；純型別匯入使用 `import type`。
   - 模組內部相對匯入必須保留明確 `.ts` 副檔名（例如 `import { readJSON } from './json-files.ts'`）。
2. **測試 Mock 相容性**
   - `node:fs`、`node:child_process` 等 Node 內建模組一律使用 default import（`import fs from 'node:fs'`），避免解構匯入導致 `node:test` 的 `mock.method(fs, ...)` 失效。
   - 需於整合測試中 mock 的內部服務（如 `claude.runClaude`）應透過可替換物件屬性呼叫。
3. **Electron 與 Node 雙模式隔離**
   - `main.ts` 透過 `createServerApp(electron)` 注入 Electron API，避免在未取得 `requestSingleInstanceLock()` 前執行初始化副作用。
   - 靜態資源與資料路徑在 Electron 模式以 `app.getAppPath()` / `app.getPath('userData')` 計算，不得假設 `__dirname` 等於專案根目錄（打包後位於 `out/main/`）。
   - `electron.vite.config.ts` 維持 `import type { UserConfig } from 'vite'` 與 `rollupOptions.external`，避免引入 `electron-vite` 型別觸發 `@swc/core` 缺檔錯誤。
4. **SQLite 資料一致性紅線**
   - SQLite（`SCHEMA_VERSION = 2`）為主權責：**不得因遺失 JSON 檔案或子目錄而靜默刪除 SQLite 資料**。
   - 任何遷移、寫入或垃圾桶還原邏輯皆須維持交易原子性與失敗回滾，並附對應測試。
5. **IPC 安全邊界**
   - 桌面原生操作（選資料夾、開檔、顯示目錄）走 `window.javis` IPC，必須保留 `mainFrame` 與同源（`127.0.0.1:<port>`）檢查。

## 4. 開發流程與協作規則

1. **漸進式里程碑與自動提交**
   - 將大任務拆分為可獨立驗證的里程碑；每完成一個里程碑，依序執行：
     `npm run typecheck` → `npm test` → `npm run build`
   - 全部通過後直接 `git commit`（採 Conventional Commits，如 `feat(...)`、`refactor(...)`、`fix(...)`、`docs:`），不需中途暫停詢問是否提交。
2. **派發 Subagents 前先詢問**
   - 需要啟用 subagents 平行處理或委派任務前，必須先向使用者說明用途並取得同意。
3. **任務收尾驗收**
   - 涉及 Electron 主程式、IPC、儲存層或核心 UI 的改動，收尾前必須跑一次 `npx playwright test` 確認桌面版正常啟動、核心流程通過且 `0 pageerror`。
   - 同步更新 `HANDOFF.md` 紀錄最新分支、進度與驗證結果。
4. **Git 分支衛生**
   - 所有開發於功能分支進行，不直接改動或推送 `main`。
   - 僅使用 `git branch -d` 清理已確認合併的中繼分支；未經明確要求不得 `force-push` 或修改遠端歷史。
