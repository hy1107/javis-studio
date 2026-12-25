import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { JSDOM } from 'jsdom';

async function withDom(t, fn) {
  const dom = new JSDOM('<!doctype html><html><body><div id="mount"></div><div id="stat-host">載入中</div></body></html>', {
    url: 'http://127.0.0.1:8765/',
  });
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'SVGElement', 'Element', 'Node'];
  const prev = Object.fromEntries(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const k of keys) {
    Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
  }
  t.after(() => {
    dom.window.close();
    for (const k of keys) {
      if (prev[k]) Object.defineProperty(globalThis, k, prev[k]);
      else delete globalThis[k];
    }
  });
  const mod = await import(new URL('../web/generated/canvas-toolbar.mjs', import.meta.url).href);
  return fn(dom, mod);
}

describe('React 核心功能視圖元件測試', () => {
  test('ProjectTabs 與 SaveStatus 正確呈現一般專案、未分專案、點子模式與儲存狀態', async t => {
    await withDom(t, async (dom, mod) => {
      const mount = dom.window.document.getElementById('mount');
      const renderTabs = mod.mountTabs(mount);

      // 未分專案（inbox）：只顯示論文頁籤與篇數
      renderTabs({
        meta: { inbox: true, tabs: [] },
        current: '',
        view: 'papers',
        local: true,
        count: 5,
        statuses: { plan: '規劃中' },
      });
      assert.equal(mount.querySelectorAll('[data-tab]').length, 1);
      assert.match(mount.querySelector('[data-tab="@papers"]').textContent, /論文.*5/);

      // 一般專案：超過 3 個章節顯示「所有頁籤」按鈕與關閉鈕
      renderTabs({
        meta: {
          submit: { target: 'IEEE TKDE' },
          tabs: [
            { id: 't1', name: '緒論', sec: '1', status: 'done' },
            { id: 't2', name: '方法', sec: '2', status: 'plan' },
            { id: 't3', name: '實驗', sec: '3', status: 'ready' },
            { id: 't4', name: '結論', sec: '4', status: 'plan' },
          ],
        },
        current: 't2',
        view: 'canvas',
        local: true,
        count: 2,
        statuses: { plan: '規劃中', ready: '撰寫中', done: '已完成' },
      });
      assert.ok(mount.querySelector('[data-tab="@submit"]').title.includes('IEEE TKDE'));
      assert.ok(mount.querySelector('[data-tab="t2"].on'));
      assert.ok(mount.querySelector('#tabAll'));
      assert.equal(mount.querySelectorAll('[data-tclose]').length, 4);

      // 點子模式：顯示「回到點子」，不顯示新增頁籤
      renderTabs({
        meta: { idea: true, tabs: [{ id: 't1', name: '脈絡' }] },
        current: 't1',
        view: 'canvas',
        local: true,
        count: 0,
        statuses: { plan: '規劃中' },
      });
      assert.ok(mount.querySelector('[data-tab="@idea"]'));
      assert.equal(mount.querySelector('[data-tab="+"]'), null);
      renderTabs(null);

      // SaveStatus 動態更新
      const statHost = dom.window.document.getElementById('stat-host');
      const setStatus = mod.mountSaveStatus(statHost);
      assert.equal(statHost.querySelector('#stat').textContent, '載入中');
      setStatus('已儲存', 'ok');
      await new Promise(r => setTimeout(r, 10));
      assert.equal(statHost.querySelector('#stat').textContent, '已儲存');
      assert.ok(statHost.querySelector('#stat').classList.contains('ok'));
    });
  });

  test('HomeSections 正確渲染全部論文分組（依專案／狀態／年份／不分組）、收合、刪除確認、書櫃與 Skill', async t => {
    await withDom(t, (dom, mod) => {
      const mount = dom.window.document.getElementById('mount');
      const renderHomeSections = mod.createHomeSectionsRenderer();
      const samplePapers = [
        { pid: 'p1', rid: 'r1', title: '論文甲', project: '專案 A', year: '2025', status: 'reading', trans: { state: 'done', target: 4, targetDone: 4 } },
        { pid: 'p2', rid: 'r2', title: '論文乙', project: '專案 B', year: '2023', status: 'unread', trans: { state: 'idle' } },
        { pid: 'p1', rid: 'r3', title: '論文丙', project: '專案 A', year: '', status: 'read', trans: { state: 'done', target: 2, targetDone: 2 } },
      ];
      const baseProps = (group, collapsed = [], deleting = '') => ({
        papers: {
          all: samplePapers,
          filtered: samplePapers,
          projects: [['p1', '專案 A'], ['p2', '專案 B']],
          query: '',
          projectFilter: 'all',
          statusFilter: 'all',
          sort: 'year',
          group,
          collapsed,
          deleting,
          statusLabels: { reading: '閱讀中', unread: '未讀', read: '已讀' },
          transLabel: p => (p.trans.state === 'done' ? '已翻譯' : '未翻譯'),
          truncate: text => text,
        },
        books: {
          booksProjectId: '_books',
          all: [{ rid: 'b1', title: '深度學習', authors: 'Goodfellow', year: '2016', hasPdf: true, book: { shelf: 'reading', lists: ['經典'] } }],
          filtered: [{ rid: 'b1', title: '深度學習', authors: 'Goodfellow', year: '2016', hasPdf: true, book: { shelf: 'reading', lists: ['經典'] } }],
          lists: ['經典'],
          query: '',
          listFilter: 'all',
          statusFilter: 'all',
          shelfLabels: { reading: '閱讀中', done: '已讀完' },
          weeklyMinutes: 45,
          streakDays: 3,
          dueCount: 2,
          totalCards: 10,
          dueByBook: { b1: 2 },
          progressOf: () => ({ pc: 50, txt: '50%' }),
          truncate: text => text,
        },
        skills: {
          items: [{ id: 'sk1', name: '摘要精煉', content: 'body', updatedAt: Date.now(), usedBy: ['專案 A'], bodyLength: 120 }],
          formatWhen: () => '剛剛',
        },
      });

      // 依專案分組 + 刪除第二次確認
      renderHomeSections(mount, baseProps('project', [], 'p1|r1'));
      assert.equal(mount.querySelectorAll('[data-hpg]').length, 2);
      assert.match(mount.querySelector('[data-hpdel="p1|r1"]').textContent, /確定刪除/);
      assert.match(mount.textContent, /深度學習/);
      assert.match(mount.textContent, /摘要精煉/);

      // 依閱讀狀態分組 + 收合其中一組
      renderHomeSections(mount, baseProps('status', ['s:reading']));
      assert.equal(mount.querySelectorAll('[data-hpg]').length, 3);
      assert.equal(mount.querySelectorAll('.hpr').length, 2);

      // 依年份分組（含沒有年份）
      renderHomeSections(mount, baseProps('year'));
      const yearHeaders = [...mount.querySelectorAll('[data-hpg]')].map(el => el.textContent);
      assert.ok(yearHeaders.some(t => t.includes('2025')));
      assert.ok(yearHeaders.some(t => t.includes('沒有年份')));

      // 不分組
      renderHomeSections(mount, baseProps('none'));
      assert.equal(mount.querySelectorAll('[data-hpg]').length, 0);
      assert.equal(mount.querySelectorAll('.hpr').length, 3);
      renderHomeSections(null, null);
    });
  });

  test('PaperShelfView、CanvasNodes、InspectorView、ReaderSideView 與 WeekStripView 正常渲染', async t => {
    await withDom(t, (dom, mod) => {
      const mount = dom.window.document.getElementById('mount');

      // 1. PaperShelfView
      const renderShelf = mod.createPaperShelfRenderer();
      renderShelf(mount, {
        inbox: false,
        totalWithPdf: 1,
        counts: { unread: 0, reading: 1, read: 0 },
        activeFilter: 'all',
        catBarHtml: '<div class="catbar">NLP</div>',
        cards: [{
          id: 'r1', title: 'Attention Is All You Need', key: 'vaswani2017',
          authors: 'Vaswani et al.', year: '2017', statusHtml: '<span>閱讀中</span>',
          categories: ['NLP'], progressPct: 60, transLabel: '翻譯中 60%',
        }],
        synthListHtml: '',
        noPdfItems: [{ id: 'r2', title: '尚未上傳 PDF 的文獻', meta: '2024' }],
      });
      assert.match(mount.textContent, /Attention Is All You Need/);
      assert.match(mount.textContent, /尚未上傳 PDF 的文獻/);
      renderShelf(null, null);

      // 2. CanvasNodes
      const nodesHost = dom.window.document.createElement('div');
      dom.window.document.body.appendChild(nodesHost);
      const renderNodes = mod.mountCanvasNodes(nodesHost);
      renderNodes({
        nodes: [{
          id: 'n1', typeKey: 'method', typeName: '方法', title: '核心演算法',
          detail: '詳述步驟', figure: 'Fig. 1', statusKey: 'done', statusLabel: '已完成',
          hasFormula: true, refCount: 3, selected: true, x: 100, y: 120, w: 260,
        }],
      });
      const bubble = nodesHost.querySelector('.bub.t-method.sel');
      assert.ok(bubble);
      assert.match(bubble.textContent, /核心演算法/);
      assert.match(bubble.textContent, /公式/);
      assert.match(bubble.textContent, /文獻 3/);
      renderNodes(null);

      // 3. InspectorView（empty / multi / note / refCard / refLink）
      const inspHost = dom.window.document.createElement('div');
      dom.window.document.body.appendChild(inspHost);
      const renderInspector = mod.mountInspector(inspHost);
      renderInspector({ mode: 'empty' });
      assert.match(inspHost.textContent, /建立或選擇一個論文專案/);
      renderInspector({ mode: 'multi', nodeCount: 2, noteCount: 1 });
      assert.match(inspHost.textContent, /2/);
      renderInspector({
        mode: 'note', id: 'nt1', todo: true, text: '補齊參考文獻', done: false,
        size: 'm', color: 0, ai: false, sizes: [['m', '中']], colors: [{ n: '黃', bg: '#fff', bd: '#ccc' }],
      });
      assert.ok(inspHost.querySelector('input[type="checkbox"]'));
      renderInspector({
        mode: 'refCard', id: 'r1', title: 'TALLRec', keyLabel: 'bao2023', metaLine: '2023',
        note: '重要', targets: [{ k: 'n', id: 'n1', name: '方法' }], local: true, hasPdf: true, hasCustomPos: false,
      });
      assert.match(inspHost.textContent, /TALLRec/);
      renderInspector({
        mode: 'refLink', id: 'rl1', refKey: 'bao2023', refTitle: 'TALLRec',
        targetKind: 'n', targetId: 'n1', targetName: '方法',
      });
      assert.match(inspHost.textContent, /bao2023/);

      // 4. ReaderProgressBar & ReaderSideView（pdf / notes / chat）
      const renderProgress = mod.createReaderProgressRenderer();
      renderProgress(mount, {
        pages: 10, progressPct: 50, transLabel: '翻譯中 5/10', state: 'running',
        doneCount: 5, targetCount: 10, hasFailed: false, errorText: '',
        rangeMode: 'all', rangePages: '1-10',
      });
      assert.match(mount.textContent, /暫停翻譯/);
      renderProgress(mount, {
        pages: 10, progressPct: 50, transLabel: '翻譯中 5/10', state: 'error',
        doneCount: 5, targetCount: 10, hasFailed: true, errorText: '第 6 頁逾時',
        rangeMode: 'all', rangePages: '1-10',
      });
      assert.match(mount.textContent, /第 6 頁逾時/);
      assert.match(mount.textContent, /再試一次/);
      renderProgress(null, null);

      const renderSide = mod.createReaderSideRenderer();
      renderSide(mount, { mode: 'pdf', page: 2, totalPages: 10, hasPdf: true, hasPdfJs: true });
      assert.ok(mount.textContent.includes('2'));
      renderSide(mount, {
        mode: 'notes', isBook: false, hasCurrentChapter: false, scope: 'all',
        multiGroup: false, allCollapsed: false, totalHighlights: 1, allCount: 1,
        filter: 'all', colorFilters: [{ index: 0, label: '黃', count: 1 }],
        noteCount: 1, stickyCount: 0,
        cards: [{
          id: 'h1', page: 2, color: 0, text: '關鍵句子', note: '值得引用',
          groupTitle: null, showGroupHeader: false, groupCollapsed: false, groupCount: 1,
        }],
      });
      assert.match(mount.textContent, /關鍵句子/);
      renderSide(mount, {
        mode: 'chat', isBook: false, busy: false, hasClaude: true,
        quote: { page: 2, text: '引用段落' },
        messages: [
          { role: 'u', page: 2, text: '這段在說什麼？' },
          { role: 'a', text: '主要介紹架構。', aiHtml: '<p>主要介紹架構。</p>' },
        ],
      });
      assert.match(mount.textContent, /引用段落/);
      assert.match(mount.textContent, /主要介紹架構/);
      renderSide(null, null);

      // 5. WeekStripView
      const renderWeek = mod.createWeekStripRenderer();
      renderWeek(mount, {
        rangeText: '12/21 – 12/27',
        isCurrentWeek: false,
        isDashboard: false,
        collapsed: false,
        chips: [
          { key: 'd1', kind: 'due', id: 'td1', label: '12/26', text: '修訂草稿', title: '稿件待改' },
          { key: 'e1', kind: 'event', id: 'ev1', label: '週五', text: '研討會' },
        ],
        gridHtml: '<div class="wkgrid">grid</div>',
      });
      assert.ok(mount.querySelector('[data-wk="0"]'));
      assert.ok(mount.querySelector('[data-wkd="td1"]'));
      assert.ok(mount.querySelector('[data-tev="ev1"]'));
      renderWeek(null, null);
    });
  });
});
