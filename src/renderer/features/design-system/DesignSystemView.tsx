import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Icon,
  Input,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  Select,
  Textarea,
  type BadgeTone,
  type IconName,
} from '../../ui/index.ts';

export interface DesignSystemViewProps {
  onClose: () => void;
}

const COLOR_GROUPS: Array<{
  title: string;
  items: Array<{ name: string; token: string }>;
}> = [
  {
    title: '紙面與邊框（Surfaces & Borders）',
    items: [
      { name: '暖紙底', token: '--surface-canvas' },
      { name: '卡片面', token: '--surface-raised' },
      { name: '次要底', token: '--surface-subtle' },
      { name: '輸入底', token: '--surface-input' },
      { name: '淡邊框', token: '--border-subtle' },
      { name: '預設邊框', token: '--border-default' },
      { name: '深邊框', token: '--border-strong' },
    ],
  },
  {
    title: '文字與品牌（Ink & Brand）',
    items: [
      { name: '標題墨色', token: '--text-strong' },
      { name: '主要文字', token: '--text-primary' },
      { name: '次要文字', token: '--text-secondary' },
      { name: '弱化文字', token: '--text-muted' },
      { name: '強調陶土', token: '--accent' },
      { name: '強調淺底', token: '--accent-bg' },
      { name: '主按鈕藍灰', token: '--action-primary-bg' },
    ],
  },
  {
    title: '語意狀態（Semantic Status）',
    items: [
      { name: '成功 / 完成', token: '--status-ok' },
      { name: '成功淺底', token: '--status-ok-bg' },
      { name: '提醒 / 草稿', token: '--status-warn' },
      { name: '提醒淺底', token: '--status-warn-bg' },
      { name: '警示 / 刪除', token: '--status-bad' },
      { name: '警示淺底', token: '--status-bad-bg' },
      { name: '資訊 / 引用', token: '--status-info' },
      { name: '資訊淺底', token: '--status-info-bg' },
    ],
  },
  {
    title: '畫布泡泡五色（Bubble Palette）',
    items: [
      { name: '資料來源', token: '--bubble-data' },
      { name: '處理步驟', token: '--bubble-process' },
      { name: '模型方法', token: '--bubble-model' },
      { name: '輸出結果', token: '--bubble-output' },
      { name: '判斷決策', token: '--bubble-decision' },
    ],
  },
];

const BADGE_TONES: Array<{ tone: BadgeTone; label: string }> = [
  { tone: 'neutral', label: '中性標籤' },
  { tone: 'outline', label: '外框標籤' },
  { tone: 'accent', label: '強調狀態' },
  { tone: 'accent-solid', label: '目標期刊' },
  { tone: 'info', label: 'SSCI / 資訊' },
  { tone: 'success', label: '已完成 / Q1' },
  { tone: 'warn', label: '待確認 / 進行中' },
  { tone: 'danger', label: '逾期 / 警告' },
  { tone: 'mauve', label: '分類標籤' },
  { tone: 'dark', label: 'v3 版本號' },
];

const ALL_ICONS: IconName[] = [
  'paper',
  'folder',
  'home',
  'edit',
  'settings',
  'plus',
  'close',
  'check',
  'book',
  'palette',
  'copy',
  'trash',
  'external',
];

export function DesignSystemView({ onClose }: DesignSystemViewProps) {
  const [segMode, setSegMode] = useState<'all' | 'reading' | 'done'>('reading');
  const [pillMode, setPillMode] = useState<'research' | 'teach'>('research');
  const [sampleTitle, setSampleTitle] = useState('Attention-Guided Session Recommendation');
  const [sampleStage, setSampleStage] = useState('reading');
  const [sampleChecked, setSampleChecked] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copyToken = (token: string) => {
    const text = `var(${token})`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setToast(`已複製 ${text}`);
    window.setTimeout(() => setToast(prev => (prev === `已複製 ${text}` ? null : prev)), 1800);
  };

  return (
    <div className="ds-pg-overlay" role="dialog" aria-modal="true" aria-label="Javis Studio 設計系統">
      <header className="ds-pg-topbar">
        <Icon name="palette" size={20} style={{ color: 'var(--accent)' }} />
        <h1>Javis Studio Design System</h1>
        <Badge tone="accent">Morandi Paper</Badge>
        <span className="hint" style={{ flex: 1 }}>
          點擊任意色票可複製 CSS Token；所有元件皆定義於 src/renderer/ui/ 與 web/styles/
        </span>
        <Button variant="primary" size="sm" onClick={onClose}>
          <Icon name="close" size={14} />
          關閉預覽
        </Button>
      </header>

      <main className="ds-pg-body">
        {/* 1. Colors */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="色彩系統（Color Tokens）"
            description="沿用莫蘭迪暖紙基調，所有元件透過語意變數引用，點擊即可複製 var(--token)。"
          />
          {COLOR_GROUPS.map(group => (
            <div key={group.title} style={{ display: 'grid', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {group.title}
              </div>
              <div className="ds-pg-swatches">
                {group.items.map(item => (
                  <button
                    key={item.token}
                    type="button"
                    className="ds-pg-swatch"
                    onClick={() => copyToken(item.token)}
                    title={`點擊複製 var(${item.token})`}
                  >
                    <span
                      className="ds-pg-swatch__chip"
                      style={{ background: `var(${item.token})` }}
                    />
                    <span className="ds-pg-swatch__name">{item.name}</span>
                    <span className="ds-pg-swatch__var">{item.token}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* 2. Typography */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="字體與排版（Typography）"
            description="標題採 Noto Serif TC 呈現紙本溫潤感，正文採 Noto Sans TC，代碼與版本號採等寬字體。"
          />
          <Card padding="md" style={{ display: 'grid', gap: 10 }}>
            <div style={{ font: '700 var(--text-3xl)/1.2 var(--font-serif)' }}>
              頁面主標題（28px · Noto Serif TC Bold）
            </div>
            <div style={{ font: '700 var(--text-2xl)/1.25 var(--font-serif)' }}>
              區塊標題（22px · Noto Serif TC Bold）
            </div>
            <div style={{ font: '600 var(--text-lg)/1.35 var(--font-serif)' }}>
              卡片與子區塊標題（16px · Noto Serif TC SemiBold）
            </div>
            <div style={{ fontSize: 'var(--text-body)', color: 'var(--text-primary)' }}>
              正文內文（15px · Noto Sans TC Regular）：適合長時間研究閱讀與論文架構規劃。
            </div>
            <div style={{ fontSize: 'var(--text-md)', color: 'var(--text-secondary)' }}>
              說明與輔助文字（13px · --text-secondary）：用於欄位提示、統計摘要與日期資訊。
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-md)', color: 'var(--accent)' }}>
              v3 · Smith2025 · var(--accent)（等寬字體）
            </div>
          </Card>
        </section>

        {/* 3. Buttons */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="按鈕（Button）"
            description="統一支援 default / primary / ghost / danger 四種語意變體與 md / sm / xs / icon 尺寸。"
          />
          <div className="ds-pg-demo">
            <Button variant="primary">主要操作</Button>
            <Button>預設按鈕</Button>
            <Button variant="ghost">次要幽靈</Button>
            <Button variant="danger">危險操作</Button>
            <Button variant="primary" disabled>
              停用狀態
            </Button>
            <Button variant="primary" size="sm">
              <Icon name="plus" size={14} />
              小型按鈕
            </Button>
            <Button size="xs">極小按鈕</Button>
            <Button variant="ghost" size="icon" aria-label="設定">
              <Icon name="settings" size={16} />
            </Button>
          </div>
        </section>

        {/* 4. Badges */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="徽章與標籤（Badge）"
            description="整合全站 10+ 種分散的標籤樣式（書架狀態、期刊分區、稿件階段、分類與待辦）。"
          />
          <div className="ds-pg-demo">
            {BADGE_TONES.map(b => (
              <Badge key={b.tone} tone={b.tone}>
                {b.label}
              </Badge>
            ))}
          </div>
        </section>

        {/* 5. Segmented Control */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="分段切換（SegmentedControl）"
            description="提供按鈕群組（buttons）與膠囊切換（pill）兩種模式。"
          />
          <div className="ds-pg-demo" style={{ gap: 20 }}>
            <SegmentedControl
              ariaLabel="閱讀狀態篩選"
              value={segMode}
              onChange={setSegMode}
              options={[
                { value: 'all', label: '全部（12）' },
                { value: 'reading', label: '閱讀中（5）' },
                { value: 'done', label: '已讀（7）' },
              ]}
            />
            <SegmentedControl
              variant="pill"
              ariaLabel="模式切換"
              value={pillMode}
              onChange={setPillMode}
              options={[
                { value: 'research', label: '研究' },
                { value: 'teach', label: '教學' },
              ]}
            />
          </div>
        </section>

        {/* 6. Form Controls */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="表單輸入（Field, Input, Select, Textarea, Checkbox）"
            description="統一欄位標籤、輸入框尺寸、等寬公式輸入、下拉選單、勾選框與錯誤提示狀態。"
          />
          <Card padding="md" style={{ display: 'grid', gap: 14 }}>
            <div className="grid2">
              <Field label="研究題目" htmlFor="pg-title" required hint="支援即時輸入與必填標示">
                <Input
                  id="pg-title"
                  value={sampleTitle}
                  onChange={e => setSampleTitle(e.target.value)}
                  placeholder="輸入論文或點子標題"
                />
              </Field>
              <Field label="閱讀狀態" htmlFor="pg-stage" hint="提供 options 陣列或自訂 children">
                <Select
                  id="pg-stage"
                  value={sampleStage}
                  onChange={e => setSampleStage(e.target.value)}
                  options={[
                    { value: 'unread', label: '未讀' },
                    { value: 'reading', label: '閱讀中' },
                    { value: 'read', label: '已讀' },
                  ]}
                />
              </Field>
            </div>
            <div className="grid2">
              <Field label="工具列搜尋與小型篩選" htmlFor="pg-search" compact>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Input id="pg-search" type="search" inputSize="sm" placeholder="搜尋標題、作者…" style={{ flex: 1, minWidth: 160 }} />
                  <Select
                    aria-label="排序"
                    selectSize="sm"
                    autoWidth
                    defaultValue="opened"
                    options={[
                      { value: 'opened', label: '最近打開' },
                      { value: 'added', label: '最近加入' },
                    ]}
                  />
                </div>
              </Field>
              <Field label="驗證錯誤範例" htmlFor="pg-err" compact error="請輸入有效的 DOI 或網址">
                <Input id="pg-err" invalid defaultValue="not-a-valid-url" />
              </Field>
            </div>
            <Field label="公式（LaTeX 等寬輸入）" htmlFor="pg-fx" compact>
              <Textarea
                id="pg-fx"
                mono
                rows={2}
                defaultValue="\\hat{y}_{u,i} = \\sigma(e_u^\\top e_i + b_i)"
              />
            </Field>
            <Checkbox
              compact
              checked={sampleChecked}
              onChange={e => setSampleChecked(e.target.checked)}
              label="同時包含在寫作指令中"
              description="勾選後會將此段備註附帶至匯出的 LLM 提示詞。"
            />
          </Card>
        </section>

        {/* 7. Cards & Progress */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="卡片與進度條（Card & ProgressBar）"
            description="統一卡片邊框、圓角、互動懸停陰影，以及單段／多段進度條。"
          />
          <div className="ds-pg-grid">
            <Card interactive padding="lg" style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 17 }}>互動卡片</strong>
                <Badge tone="success">進行中</Badge>
              </div>
              <span className="hint">可點擊的專案、論文或課程卡片，具備一致的懸停陰影。</span>
              <ProgressBar
                size="md"
                segments={[
                  { value: 55, tone: 'ok' },
                  { value: 25, tone: 'warn' },
                ]}
                label="80%"
              />
            </Card>
            <Card highlighted padding="md" style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 17 }}>重點標示卡片</strong>
                <Badge tone="accent-solid">目標期刊</Badge>
              </div>
              <span className="hint">用於目標期刊或選取中項目，使用 --accent 強調外框。</span>
              <ProgressBar value={68} label="已翻譯 68%" />
            </Card>
            <Card dashed padding="md" style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 17 }}>虛線次要卡片</strong>
              <span className="hint">用於討論紀錄、草稿或次要補充區塊。</span>
              <ProgressBar value={35} tone="accent" label="35%" />
            </Card>
          </div>
        </section>

        {/* 7. Callout & EmptyState */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="提示框與空狀態（Callout & EmptyState）"
          />
          <div style={{ display: 'grid', gap: 10 }}>
            <Callout tone="success">
              目標期刊：<b>Information &amp; Management</b>　目前文獻庫已引用 4 篇。
            </Callout>
            <Callout tone="warn">
              提醒：尚未設定自動備份資料夾，建議在設定中指定本機同步目錄。
            </Callout>
            <Callout tone="info">
              小提示：拖曳 PDF 至視窗任意處即可加入研究素材。
            </Callout>
            <Callout tone="danger">
              無法連線至 Claude CLI，請確認已登入後重試。
            </Callout>
          </div>
          <EmptyState
            variant="boxed"
            title="還沒有任何項目"
            description="這是標準的盒狀空狀態元件，提供明確標題、簡短說明與主要行動按鈕。"
            actions={
              <>
                <Button variant="primary">建立新項目</Button>
                <Button>載入範例</Button>
              </>
            }
          />
        </section>

        {/* 8. Icons */}
        <section className="ds-pg-section">
          <SectionHeader
            level="section"
            title="圖示集（Icon）"
            description="統一線條粗細（1.8px）、currentColor 繼承與無障礙屬性。"
          />
          <div className="ds-pg-demo" style={{ gap: 16 }}>
            {ALL_ICONS.map(name => (
              <div
                key={name}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 10px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--surface-canvas)',
                  fontSize: 12,
                  fontFamily: 'var(--font-mono)',
                }}
              >
                <Icon name={name} size={16} />
                <span>{name}</span>
              </div>
            ))}
          </div>
        </section>
      </main>

      {toast && (
        <div className="ds-pg-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export function createDesignSystemRenderer() {
  let host: HTMLElement | null = null;
  let root: Root | null = null;

  const close = () => {
    if (root) {
      root.unmount();
      root = null;
    }
    if (host) {
      host.remove();
      host = null;
    }
  };

  const open = () => {
    if (!host) {
      host = document.createElement('div');
      host.id = 'dsPlaygroundHost';
      document.body.appendChild(host);
      root = createRoot(host);
    }
    flushSync(() => {
      root?.render(<DesignSystemView onClose={close} />);
    });
  };

  return { open, close };
}
