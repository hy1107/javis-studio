import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(__dirname, '../web');

async function waitUntil(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('等待畫面或儲存逾時：' + predicate);
    await delay(20);
  }
}

test('從首頁建立專案，使用 React 工具列新增、復原泡泡並讀回儲存結果', {
  skip: vm.SourceTextModule ? false : '使用 npm test 啟用 VM Modules',
}, async t => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'javis-renderer-'));
  process.env.PJ_DATA = root;
  process.env.PJ_CONF = root;
  const { handle, initializeStorage } = await import('../main.ts');
  const storage = initializeStorage();
  assert.equal(storage.status().mode, 'sqlite');
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: 'http://127.0.0.1:8765/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const { window } = dom;
  t.after(() => {
    window.close();
    storage.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const errors = [];
  window.addEventListener('error', event => errors.push(event.message));
  // jsdom 缺少版面觀測與捲動，測試只檢查 DOM 操作與儲存結果。
  window.IntersectionObserver = window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.CSS = { escape: String };
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollTo = () => {};
  window.fetch = async (url, options = {}) => {
    if (url.startsWith('/api/claude/status')) return Response.json({ found: false });
    const req = Readable.from(options.body ? [Buffer.from(options.body)] : []);
    Object.assign(req, { url, method: options.method || 'GET', headers: {} });
    let response;
    await handle(req, {
      writeHead(code) { this.code = code; },
      end(bytes) { response = new Response(bytes, { status: this.code }); },
    });
    return response;
  };

  const context = dom.getInternalVMContext();
  let main;
  for (const script of window.document.scripts) {
    if (script.type === 'module') {
      main = new vm.SourceTextModule(script.textContent, { context, identifier: path.join(web, 'index.html') });
    } else {
      vm.runInContext(script.textContent, context);
    }
  }
  await main.link((specifier, from) => {
    const identifier = path.resolve(path.dirname(from.identifier), specifier);
    return new vm.SourceTextModule(fs.readFileSync(identifier, 'utf8'), { context, identifier });
  });
  await main.evaluate();
  const find = selector => window.document.querySelector(selector);
  await waitUntil(() => find('#stat').textContent.includes('已連線'));
  find('#newProj').click();
  find('#p-name').value = '畫布測試';
  find('#pf').requestSubmit();
  await waitUntil(() => find('[data-add="data"]') && find('#stat').textContent.includes('已儲存'));
  const projects = await (await window.fetch('/api/projects')).json();
  const project = projects.find(item => item.name === '畫布測試');
  const tabFile = path.join(root, 'projects', project.id, 'tabs', project.tabs[0].id + '.json');
  const count = () => JSON.parse(fs.readFileSync(tabFile, 'utf8')).nodes.length;
  assert.equal(count(), 0);
  find('[data-add="data"]').click();
  await waitUntil(() => count() === 1 && !find('[data-tool="undo"]').disabled);
  find('[data-tool="undo"]').click();
  await waitUntil(() => count() === 0 && find('[data-tool="undo"]').disabled);
  // 切換至 React 稿件頁並建立第一份稿件
  find('[data-tab="@ms"]').click();
  await waitUntil(() => find('[data-ms="doc-new"]'));
  find('[data-ms="doc-new"]').click();
  await waitUntil(() => find('#dfT'));
  find('#dfT').value = '期刊投稿版';
  find('#dfGo').click();
  await waitUntil(() => find('.mschip.on'));
  assert.match(find('.mschip.on').textContent, /期刊投稿版/);
  // 切換至 React 投稿頁
  find('[data-tab="@submit"]').click();
  await waitUntil(() => find('#sNote'));
  assert.match(find('#shelf').textContent, /投稿/);
  // 回到首頁，確認 React 本週行程、ProjectGrid 與 HomeSections 皆正確渲染
  find('#homeBtn').click();
  await waitUntil(() => find('[data-hm="research"]'));
  find('[data-hm="research"]').click();
  await waitUntil(() => find(`.pc[data-open="${project.id}"]`) && find('#bkSec') && find('#hsNew') && find('.hstat'));
  assert.match(find(`.pc[data-open="${project.id}"] h2`).textContent, /畫布測試/);
  assert.match(find('#homeSectionsMount').textContent, /全部論文/);
  assert.match(find('#homeSectionsMount').textContent, /書櫃/);
  assert.match(find('#homeSectionsMount').textContent, /寫作 Skill/);
  // 全部論文：依專案分組、可收合，並可直接刪除
  const seedPaper = (rid, title, year) => {
    const dir = path.join(root, 'projects', project.id, 'papers', rid);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'original.pdf'), '%PDF-1.4');
    fs.writeFileSync(path.join(dir, 'paper.json'), JSON.stringify({ rid, pages: 1, addedAt: 1, meta: { title, year } }));
  };
  seedPaper('rkeep', '保留的論文', '2025');
  seedPaper('rgone', '要刪的論文', '2023');
  find('#homeBtn').click();
  await waitUntil(() => find('[data-hpdel]') && window.document.querySelectorAll('.hpr').length === 2);
  const groupKey = 'p:' + project.id;
  assert.match(find(`[data-hpg="${groupKey}"]`).textContent, /畫布測試.*2 篇/);
  find(`[data-hpg="${groupKey}"]`).click();
  await waitUntil(() => window.document.querySelectorAll('.hpr').length === 0);
  find(`[data-hpg="${groupKey}"]`).click();
  await waitUntil(() => window.document.querySelectorAll('.hpr').length === 2);
  const del = () => find(`[data-hpdel="${project.id}|rgone"]`);
  del().click();
  await waitUntil(() => del() && /確定刪除/.test(del().textContent));
  del().click();
  await waitUntil(() => window.document.querySelectorAll('.hpr').length === 1);
  assert.equal(fs.existsSync(path.join(root, 'projects', project.id, 'papers', 'rgone')), false);
  assert.match(find('.hpr').textContent, /保留的論文/);
  // 在 React 點子看板新增點子並點開 React 點子詳情頁
  await waitUntil(() => find('#idQ'));
  const idInput = find('#idQ');
  idInput.value = '測試新點子';
  idInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await waitUntil(() => find('.idc[data-idea]'));
  assert.match(find('.idc[data-idea]').textContent, /測試新點子/);
  find('.idc[data-idea]').click();
  await waitUntil(() => find('#iT'));
  assert.equal(find('#iT').value, '測試新點子');
  find('[data-ia="back"]').click();
  await waitUntil(() => find('#idQ'));
  await delay(100);
  assert.deepEqual(errors, []);
});

test('apiJ 在桌面模式下透過 window.javis IPC 橋接 info、reveal、chooseBackup 與 chooseNlm', async t => {
  const { apiJ } = await import('../web/client/projects.mjs');
  const prevJavis = globalThis.javis;
  const prevFetch = globalThis.fetch;
  t.after(() => {
    if (prevJavis === undefined) delete globalThis.javis;
    else globalThis.javis = prevJavis;
    globalThis.fetch = prevFetch;
  });

  const calls = [];
  globalThis.javis = {
    info: async () => { calls.push('info'); return { app: 'desktop', dataDir: '/data', canReveal: true }; },
    reveal: async () => { calls.push('reveal'); return { ok: true }; },
    chooseBackup: async () => { calls.push('backup'); return { path: '/bk' }; },
    chooseNlm: async () => { calls.push('nlm'); return { path: '/nlm-dir' }; },
  };
  let lastFetch;
  globalThis.fetch = async (url, opts) => {
    lastFetch = { url, opts };
    return Response.json({ dir: '/nlm-dir', custom: true });
  };

  assert.equal((await apiJ('GET', '/api/info')).app, 'desktop');
  assert.equal((await apiJ('POST', '/api/reveal')).ok, true);
  assert.equal((await apiJ('POST', '/api/backup/choose')).path, '/bk');
  const nlm = await apiJ('POST', '/api/nlm/choose');
  assert.equal(nlm.dir, '/nlm-dir');
  assert.deepEqual(calls, ['info', 'reveal', 'backup', 'nlm']);
  assert.equal(lastFetch.url, '/api/nlm/choose');
  assert.equal(JSON.parse(lastFetch.opts.body).dir, '/nlm-dir');
});
