import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('CSS design tokens 與 components 檔案結構完整並保留向下相容別名', () => {
  const tokensCss = fs.readFileSync(path.join(root, 'web/styles/tokens.css'), 'utf8');
  const componentsCss = fs.readFileSync(path.join(root, 'web/styles/components.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');

  assert.match(tokensCss, /@layer\s+tokens,\s*base,\s*components;/);
  for (const legacyVar of [
    '--bg:', '--p1:', '--p2:', '--ln:', '--ln2:', '--ink:', '--mute:', '--dim:',
    '--acc:', '--btn:', '--ok:', '--warn:', '--bad:',
  ]) {
    assert.ok(tokensCss.includes(legacyVar), `tokens.css 應保留相容別名 ${legacyVar}`);
  }

  for (const primitiveClass of [
    '.ds-btn', '.ds-badge', '.ds-card', '.ds-progress',
    '.ds-section-header', '.ds-empty', '.ds-seg', '.ds-callout', '.ds-icon',
    '.ds-field', '.ds-input', '.ds-textarea', '.ds-select', '.ds-checkbox',
  ]) {
    assert.ok(componentsCss.includes(primitiveClass), `components.css 應定義 ${primitiveClass}`);
  }

  assert.ok(indexHtml.includes('/styles/tokens.css'), 'index.html 應載入 tokens.css');
  assert.ok(indexHtml.includes('/styles/components.css'), 'index.html 應載入 components.css');
});

test('Design System Playground 與重構後的視圖正確渲染核心組件', async t => {
  const dom = new JSDOM('<!doctype html><html><body><div id="mount"></div></body></html>', {
    url: 'http://127.0.0.1:8765/',
  });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavigator = globalThis.navigator;
  const prevHTMLElement = globalThis.HTMLElement;

  Object.defineProperty(globalThis, 'window', { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  Object.defineProperty(globalThis, 'HTMLElement', { value: dom.window.HTMLElement, configurable: true });

  t.after(() => {
    dom.window.close();
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: prevDocument, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: prevNavigator, configurable: true });
    Object.defineProperty(globalThis, 'HTMLElement', { value: prevHTMLElement, configurable: true });
  });

  const bundleUrl = new URL('../web/generated/canvas-toolbar.mjs', import.meta.url);
  const mod = await import(bundleUrl.href);

  // 1. Playground 開啟、互動與關閉
  const pg = mod.createDesignSystemRenderer();
  pg.open();
  const overlay = dom.window.document.querySelector('.ds-pg-overlay');
  assert.ok(overlay, 'Playground 應掛載 .ds-pg-overlay');
  assert.ok(overlay.querySelectorAll('.ds-pg-swatch').length >= 20, '應展示完整色彩 Token 色票');
  assert.ok(overlay.querySelector('.ds-btn--primary'), '應展示主按鈕');
  assert.ok(overlay.querySelector('.ds-badge--accent-solid'), '應展示徽章變體');
  assert.ok(overlay.querySelector('.ds-callout--success'), '應展示提示框');
  assert.ok(overlay.querySelector('.ds-empty--boxed'), '應展示盒狀空狀態');
  assert.ok(overlay.querySelector('.ds-progress__track'), '應展示進度條');
  assert.ok(overlay.querySelector('.ds-field__label'), '應展示表單欄位標籤');
  assert.ok(overlay.querySelector('.ds-input[aria-invalid="true"]'), '應展示驗證錯誤輸入框');
  assert.ok(overlay.querySelector('.ds-field__error[role="alert"]'), '應展示無障礙錯誤訊息');
  assert.ok(overlay.querySelector('.ds-select'), '應展示下拉選單');
  assert.ok(overlay.querySelector('.ds-textarea--mono'), '應展示等寬多行輸入');
  assert.ok(overlay.querySelector('.ds-checkbox input[type="checkbox"]'), '應展示勾選框');

  pg.close();
  assert.equal(dom.window.document.querySelector('.ds-pg-overlay'), null, '關閉後應卸載 Playground');

  // 2. ProjectGrid 空狀態與專案卡片
  const mount = dom.window.document.getElementById('mount');
  const renderGrid = mod.createHomeProjectGridRenderer();
  renderGrid(mount, {
    projects: [],
    stats: {},
    backup: null,
    local: true,
    formatWhen: () => '剛剛',
  });
  assert.ok(mount.querySelector('.ds-empty--boxed'), '空專案清單應渲染 EmptyState');

  renderGrid(mount, {
    projects: [{ id: 'p1', name: '論文 A', tabs: [{ id: 't1' }] }],
    stats: { p1: { tabs: 1, nodes: 4, refs: 2, todo: 3, papers: 2, read: 1, status: { done: 1, ready: 0, plan: 0 } } },
    backup: null,
    local: true,
    formatWhen: () => '剛剛',
  });
  assert.ok(mount.querySelector('.ds-card--interactive'), '專案卡片應套用 Card interactive');
  assert.ok(mount.querySelector('.ds-progress--md'), '專案進度條應套用 ProgressBar');
  assert.ok(mount.querySelector('.ds-badge--accent'), '待辦數量應套用 Badge');
  assert.ok(mount.querySelector('.ds-icon'), '論文按鈕應套用 Icon');
  renderGrid(null, null);

  // 3. SubmitView 目標期刊與徽章
  const renderSubmit = mod.createSubmitRenderer();
  renderSubmit(mount, {
    note: '',
    targetName: 'Information & Management',
    targetCitedCount: 3,
    hasClaude: true,
    updatedWhen: '剛剛',
    journals: [
      { name: 'Information & Management', index: 'SSCI', quartile: 'Q1', jif: '9.9', verified: false },
    ],
    citedCounts: [3],
    safeURL: u => u || '',
    mjlURL: () => 'https://mjl.clarivate.com/',
  });
  assert.ok(mount.querySelector('.ds-callout--success'), '目標期刊提示應套用 Callout');
  assert.ok(mount.querySelector('.ds-card--highlighted'), '目標期刊卡片應套用 Card highlighted');
  assert.ok(mount.querySelector('.ds-badge--accent-solid'), '目標期刊徽章應套用 Badge accent-solid');
  assert.ok(mount.querySelector('.ds-badge--success'), 'Q1 徽章應套用 Badge success');
  assert.ok(mount.querySelector('#sNote.ds-textarea'), '投稿偏好輸入框應套用 Textarea');
  renderSubmit(null, null);
});
