# Paper Javis

論文架構泡泡板（macOS 桌面版，Electron）。用泡泡搭建論文流程，每個泡泡與連線都有理由與文獻，一鍵匯出結構化 JSON 與給 LLM 的英文寫作指令。

- `main.cjs`：Electron 主程式＋本機伺服器（127.0.0.1:18765）、資料存放、Claude Code 呼叫、自動備份
- `web/index.html`：介面（主頁、畫布、文獻庫、匯入匯出）
- `build/pack.cjs`：打包，`node build/pack.cjs darwin arm64`

論文資料不在這個儲存庫裡：存在 `~/Library/Application Support/Paper Javis/data`，備份到 iCloud 雲碟的「Paper Javis 備份」。

測試（不經 Electron）：`PJ_DATA=/tmp/pj node main.cjs 8765`，再打開 http://127.0.0.1:8765/
