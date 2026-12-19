# Javis Studio 設計系統（Morandi Paper）

本文件說明 Javis Studio 的專屬設計系統架構、Design Tokens 與共用 React UI 組件庫，旨在維持「沉靜研究筆記本」的莫蘭迪暖紙視覺語言，並提升後續功能開發效率。

## 1. 檔案架構

- **CSS Design Tokens**：[web/styles/tokens.css](file:///Users/wudongru/javis-studio/web/styles/tokens.css)
  - 使用 `@layer tokens, base, components;` 明確控管層疊順序。
  - 分為 Tier 1 Primitive Palette（色階）與 Tier 2 Semantic Tokens（表面、邊框、文字、強調、狀態、泡泡五色、字體、間距、圓角、陰影、Z-Index、動效）。
  - 完整保留既有短變數別名（`--bg`、`--p1`、`--p2`、`--ln`、`--ln2`、`--ink`、`--mute`、`--dim`、`--acc`、`--btn`、`--ok`、`--warn`、`--bad` 等），確保 `web/index.html` 100% 向下相容。
- **基礎組件樣式**：[web/styles/components.css](file:///Users/wudongru/javis-studio/web/styles/components.css)
  - 以 `:where(.ds-*)` 定義低特異度基礎樣式，避免與頁面專屬排版衝突。
- **React UI 組件庫**：[src/renderer/ui/index.ts](file:///Users/wudongru/javis-studio/src/renderer/ui/index.ts)
- **互動式組件展示頁（Playground）**：[src/renderer/features/design-system/DesignSystemView.tsx](file:///Users/wudongru/javis-studio/src/renderer/features/design-system/DesignSystemView.tsx)

## 2. 如何開啟互動式組件展示頁

在應用程式中可透過以下任一方式開啟 Design System Playground（可檢視色票、點擊複製 `var(--token)` 並互動測試所有組件）：

1. 點擊右上角「**設定**」→ 底部「**設計系統（Design System）**」→「**開啟組件展示頁**」。
2. 在瀏覽器網址加上 `?ds=1` 或 `#design-system`。
3. 於開發者主控台執行 `window.openDesignSystem()`。

## 3. 核心 Design Tokens 速查

| 類別 | 常用 Token | 用途 |
| --- | --- | --- |
| 表面 | `--surface-canvas` / `--surface-raised` / `--surface-subtle` / `--surface-input` | 暖紙底、卡片面、次要底、輸入框底 |
| 邊框 | `--border-subtle` / `--border-default` / `--border-strong` | 卡片淡框、按鈕邊框、懸停強調框 |
| 文字 | `--text-strong` / `--text-primary` / `--text-secondary` / `--text-muted` | 標題、正文、說明、弱化字 |
| 品牌 | `--accent` / `--accent-bg` / `--accent-border` / `--action-primary-bg` | 陶土強調色、主操作藍灰按鈕 |
| 狀態 | `--status-ok*` / `--status-warn*` / `--status-bad*` / `--status-info*` / `--status-mauve*` | 各狀態前景、淺底、邊框三元組 |
| 字體 | `--font-serif` / `--font-sans` / `--font-mono` | Noto Serif TC、Noto Sans TC、等寬字體 |
| 圓角 | `--radius-xs` (4px) ～ `--radius-2xl` (16px) / `--radius-pill` (999px) | 輸入框、卡片、徽章圓角 |
| 陰影 | `--shadow-xs` / `--shadow-sm` / `--shadow-md` / `--shadow-lg` | 暖墨色調階層陰影 |

## 4. 共用 React UI 組件一覽

一律從 `../../ui/index.ts`（或相對路徑的 `src/renderer/ui/index.ts`）匯入：

```tsx
import {
  Button,
  Badge,
  Card,
  ProgressBar,
  SectionHeader,
  EmptyState,
  SegmentedControl,
  Callout,
  Icon,
  Field,
  Input,
  Textarea,
  Select,
  Checkbox,
} from '../../ui/index.ts';
```

- **`Button`**：`variant?: 'default' | 'primary' | 'ghost' | 'danger'`，`size?: 'md' | 'sm' | 'xs' | 'icon'`，`active?: boolean`。保留完整 `<button>` 原生與 `data-*` 屬性。
- **`Badge`**：`tone?: 'neutral' | 'outline' | 'accent' | 'accent-solid' | 'info' | 'success' | 'warn' | 'danger' | 'mauve' | 'dark'`，`size?: 'sm' | 'md'`。
- **`Card`**：`as?: 'article' | 'div' | 'section'`，`padding?: 'sm' | 'md' | 'lg'`，`interactive?: boolean`，`highlighted?: boolean`，`dashed?: boolean`。
- **`ProgressBar`**：支援單段 `value`（0–100）或多段 `segments`，`size?: 'sm' | 'md'`，`label?: string`。
- **`SectionHeader`**：`level?: 'page' | 'section' | 'sub'`，`title`、`count`、`description`、`actions`。
- **`EmptyState`**：`variant?: 'boxed' | 'inline'`，`title`、`description`、`actions`。
- **`SegmentedControl`**：`variant?: 'buttons' | 'pill'`，`size?: 'md' | 'sm'`，`options`（支援 `dataAttrs` 相容事件委派）、`value`、`onChange`。
- **`Callout`**：`tone?: 'warn' | 'success' | 'info' | 'danger'`。
- **`Icon`**：統一 1.8px 線條 SVG 圖示（`paper`、`folder`、`home`、`edit`、`settings`、`plus`、`close`、`check`、`book`、`palette`、`copy`、`trash`、`external`），預設 `aria-hidden="true"`，傳入 `label` 自動轉為 `role="img"`。
- **`Field`**：標準表單欄位容器，支援 `label`、`htmlFor`、`hint`、`error`（`role="alert"`）、`required`、`compact`。
- **`Input`**：單行文字與搜尋輸入，支援 `inputSize?: 'md' | 'sm'`、`variant?: 'default' | 'underline'`、`mono?: boolean`、`invalid?: boolean`。
- **`Textarea`**：多行文字輸入，支援 `textareaSize?: 'md' | 'sm'`、`mono?: boolean`（如 LaTeX 公式）、`invalid?: boolean`。
- **`Select`**：下拉選單，支援 `selectSize?: 'md' | 'sm'`、`autoWidth?: boolean`、`invalid?: boolean`，可傳 `options` 陣列或自訂 `<option>` 子節點。
- **`Checkbox`**：勾選框元件，內建 `<label>` 包覆，支援 `label`、`description`、`compact?: boolean`。

## 5. 開發規範

- **禁止在元件內硬編碼色碼**：新樣式請優先使用 `tokens.css` 的語意變數（如 `var(--surface-raised)`、`var(--status-ok-bg)`）。
- **優先複用 `src/renderer/ui/`**：建立新功能頁面時，按鈕、徽章、卡片、區塊標題、進度條、空狀態與提示框皆直接採用共用組件。
- **保留事件委派相容**：在 `web/index.html` 仍使用全域事件委派的區塊，直接將 `data-*` 傳遞給組件 props 即可。
