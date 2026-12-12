const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Readable } = require('node:stream');

const root = mkdtempSync(join(tmpdir(), 'javis-projects-'));
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PJ_DATA = join(root, 'data');
process.env.PJ_CONF = root;
const { handle } = require('../main.cjs');

async function request(method, url, body, expectedStatus = 200) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body ?? {}));
  const req = Readable.from(body === undefined ? [] : [payload]);
  Object.assign(req, { method, url, headers: {} });
  let status;
  let result;
  await handle(req, {
    writeHead(code) { status = code; },
    end(buffer) { result = JSON.parse(buffer.toString()); },
  });
  assert.equal(status, expectedStatus, method + ' ' + url);
  return result;
}

test('專案、章節與文獻寫入後可讀回，刪除章節保留文獻', async () => {
  const url = '/api/projects/demo';
  const meta = { id: 'demo', name: '研究計畫' };
  const tab = { id: 'method', nodes: [{ id: 'model', refs: ['paper'] }], edges: [] };
  const ref = { id: 'paper', title: '測試文獻' };

  await request('PUT', url + '/meta', meta);
  await request('PUT', url + '/tabs/method', tab);
  await request('PUT', url + '/refs/paper', ref);
  const savedTab = join(process.env.PJ_DATA, 'projects/demo/tabs/method.json');
  assert.deepEqual(JSON.parse(readFileSync(savedTab, 'utf8')), tab);
  assert.deepEqual(await request('GET', url), {
    meta, tabs: { method: tab }, refs: { paper: ref },
  });

  await request('DELETE', url + '/tabs/method');
  assert.deepEqual(await request('GET', url), {
    meta, tabs: {}, refs: { paper: ref },
  });
});

test('不存在的專案無法新增章節或文獻', async () => {
  await request('PUT', '/api/projects/missing/tabs/a', {}, 404);
  await request('PUT', '/api/projects/missing/refs/b', {}, 404);
  await request('GET', '/api/projects/missing', undefined, 404);
});

test('舊專案缺少文獻目錄時仍可讀取，略過暫存檔與損壞的章節', async () => {
  const directory = join(process.env.PJ_DATA, 'projects/legacy');
  mkdirSync(join(directory, 'tabs'), { recursive: true });
  const meta = { name: '舊專案', custom: { version: 1 } };
  const tab = { nodes: [], edges: [] };
  writeFileSync(join(directory, 'meta.json'), JSON.stringify(meta));
  writeFileSync(join(directory, 'tabs/first.json'), JSON.stringify(tab));
  writeFileSync(join(directory, 'tabs/.tmp-copy.json'), '{}');
  writeFileSync(join(directory, 'tabs/broken.json'), '{');

  const projects = await request('GET', '/api/projects');
  assert.deepEqual(projects.find(project => project.id === 'legacy'), { ...meta, id: 'legacy' });
  assert.deepEqual(await request('GET', '/api/projects/legacy'), {
    meta, tabs: { first: tab }, refs: {},
  });
});

test('還原專案時保留同 ID 的新專案', async () => {
  const url = '/api/projects/reused';
  await request('PUT', url + '/meta', { name: '舊版' });
  await request('PUT', url + '/refs/source', { title: '已存文獻' });
  await request('DELETE', url);
  await request('GET', url, undefined, 404);
  const trash = await request('GET', '/api/trash');
  const entry = trash.find(item => item.pid === 'reused');
  assert.ok(entry);
  await request('PUT', url + '/meta', { name: '新版' });
  const restored = await request('POST', '/api/trash/' + entry.id + '/restore');
  assert.notEqual(restored.pid, 'reused');
  const project = await request('GET', '/api/projects/' + restored.pid);
  assert.equal(project.meta.name, '舊版');
  assert.equal(project.refs.source.title, '已存文獻');
  assert.equal((await request('GET', url)).meta.name, '新版');
});

test('上傳 PDF 取得頁數與作者，無效檔案不覆蓋原稿', async () => {
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle('Reading research papers');
  doc.setAuthor('Alice, Bob and Claire');
  doc.addPage();
  doc.addPage();
  const bytes = Buffer.from(await doc.save());
  const url = '/api/projects/research';
  await request('PUT', url + '/meta', { name: '閱讀' });
  const upload = url + '/papers/article/pdf?name=article.pdf';
  const result = await request('POST', upload, bytes);
  assert.equal(result.pages, 2);
  assert.deepEqual(result.found, { title: 'Reading research papers', authors: 'Alice; Bob; Claire' });
  await request('POST', upload, Buffer.from('invalid data'), 400);
  const original = join(process.env.PJ_DATA, 'projects/research/papers/article/original.pdf');
  assert.deepEqual(readFileSync(original), bytes);
});

test('翻譯失敗三次後停止，自訂重試成功後不重翻已完成頁面', async t => {
  const { PDFDocument } = require('pdf-lib');
  const { setImmediate: nextTurn } = require('node:timers/promises');
  const claude = require('../src/infrastructure/ai/claude-cli.cjs');
  let attempts = 0;
  t.mock.method(claude, 'runClaude', async (prompt, mode, model, emit) => {
    attempts++;
    const text = attempts <= 3 ? 'invalid' : JSON.stringify({ blocks: [{ k: 'p', zh: '譯文' }] });
    emit({ t: 'done', text });
  });
  const doc = await PDFDocument.create();
  doc.addPage();
  const project = '/api/projects/translation';
  const paper = project + '/papers/example';
  await request('PUT', project + '/meta', { name: '翻譯' });
  await request('POST', paper + '/pdf', Buffer.from(await doc.save()));

  async function translate(action) {
    let summary = await request('POST', paper + '/translate', { action });
    const deadline = Date.now() + 5000;
    while (summary.trans.state === 'running' && Date.now() < deadline) {
      await nextTurn();
      summary = await request('GET', paper);
    }
    return summary.trans;
  }

  const first = await translate('start');
  assert.equal(first.state, 'partial');
  assert.deepEqual(first.failed, [1]);
  assert.equal(attempts, 3);
  assert.equal((await translate('retry')).state, 'done');
  assert.equal((await translate('start')).state, 'done');
  assert.equal(attempts, 4);
});

test('專案 API 拒絕無效 ID、錯誤 JSON 與非物件內容，原始資料保留', async () => {
  const url = '/api/projects/validation';
  await request('PUT', url + '/meta', { name: '原始資料' });
  for (const invalid of [[], 'text', Buffer.from('null'), Buffer.from('{')]) {
    const result = await request('PUT', url + '/meta', invalid, 400);
    assert.equal(result.error, '格式錯誤');
  }
  await request('PUT', url + '/tabs/invalid.id', {}, 404);
  await request('PUT', url + '/refs/a', [], 400);
  await request('PUT', url + '/other/item', {}, 404);
  const project = await request('GET', url);
  assert.equal(project.meta.name, '原始資料');
  assert.deepEqual(project.tabs, {});
  assert.deepEqual(project.refs, {});
});

test('專案路徑決定 ID，保留自訂欄位並提供首頁統計', async () => {
  const url = '/api/projects/stats-test';
  const custom = { tags: ['研究'], nested: { enabled: true } };
  await request('PUT', url + '/meta', { id: 'wrong', custom });
  await request('PUT', url + '/tabs/t1', { nodes: [{ id: 'n1' }], custom });
  await request('PUT', url + '/refs/r1', { id: 'wrong', custom });
  const data = await request('GET', url + '/');
  assert.deepEqual(data.meta, { id: 'stats-test', custom });
  assert.deepEqual(data.refs.r1, { id: 'r1', custom });
  assert.deepEqual(data.tabs.t1.custom, custom);
  const list = await request('GET', '/api/projects?stats');
  const { stats } = list.find(item => item.id === 'stats-test');
  assert.equal(stats.nodes, 1);
  assert.equal(stats.refs, 1);
  await request('DELETE', url + '/refs/r1');
  assert.deepEqual((await request('GET', url)).refs, {});
});

test('備份保留綜整變更、略過未變內容，並能讀回歷史版本', async () => {
  const url = '/api/projects/history';
  const dir = join(root, 'backups');
  await request('PUT', url + '/meta', { name: '歷史記錄' });
  const settings = await request('POST', '/api/backup/set', { dir, enabled: true, keep: 1 });
  assert.equal(settings.keep, 3);
  assert.equal(settings.lastError, '');
  const history = '/api/backup/history/history';
  const first = await request('GET', history);
  assert.equal(first.files.length, 1);
  await request('POST', '/api/backup/now', {});
  assert.equal((await request('GET', history)).files.length, 1);
  await request('PUT', url + '/synth/summary', { title: '研究比較' });
  await request('POST', '/api/backup/now', {});
  const updated = await request('GET', history);
  assert.equal(updated.files.length, 2);
  const added = updated.files.find(item => item.file !== first.files[0].file);
  const snapshot = await request('GET', '/api/backup/file/history/' + encodeURIComponent(added.file));
  assert.equal(snapshot.schema, 'paper-javis-project-backup/v1');
  assert.equal(snapshot.synth.summary.title, '研究比較');
  await request('POST', '/api/backup/set', { dir: 'relative' }, 400);
  assert.equal((await request('GET', '/api/backup')).dir, dir);
});

test('論文閱讀紀錄、劃線、問答和擷取資料可讀回，錯誤請求不清空筆記', async () => {
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage();
  const project = '/api/projects/reader';
  const paper = project + '/papers/example';
  await request('PUT', project + '/meta', { name: '閱讀器' });
  await request('POST', paper + '/pdf', Buffer.from(await doc.save()));
  await request('PUT', paper + '/state', { status: 'reading', opened: true, lastPage: 1 });
  const notes = { highlights: [{ page: 1, text: '重要段落' }] };
  await request('PUT', paper + '/notes', notes);
  await request('PUT', paper + '/notes', { highlights: null }, 400);
  await request('PUT', paper + '/chat', { msgs: Array.from({ length: 201 }, (_, i) => i) });
  await request('PUT', paper + '/extract', { question: '研究問題' });
  const data = await request('GET', paper);
  assert.equal(data.status, 'reading');
  const home = await request('GET', '/api/papers');
  assert.ok(home.find(item => item.pid === 'reader' && item.rid === 'example').openedAt > 0);
  assert.deepEqual(data.notes, notes);
  assert.equal(data.chat.msgs.length, 200);
  assert.equal(data.chat.msgs[0], 1);
  assert.equal(data.extract.question, '研究問題');
  assert.deepEqual(await request('GET', paper + '/extract'), data.extract);
  const papers = await request('GET', project + '/papers');
  assert.equal(papers.example.status, 'reading');
  await request('DELETE', paper);
  assert.equal(await request('GET', paper), null);
  await request('PUT', paper + '/state', { status: 'read' }, 404);
});

test('跨專案複製時解決文獻 ID 和引用代號衝突，保留雙方原稿', async () => {
  const source = '/api/projects/from';
  const destination = '/api/projects/to';
  for (const url of [source, destination]) {
    await request('PUT', url + '/meta', { name: url });
    await request('PUT', url + '/refs/ref', { key: 'article', title: url });
  }
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage();
  const article = source + '/papers/ref';
  await request('POST', article + '/pdf', Buffer.from(await doc.save()));
  const notes = { highlights: [{ text: '註記' }] };
  await request('PUT', article + '/notes', notes);
  const { rid } = await request('POST', article + '/copy-to', { to: 'to' });
  assert.notEqual(rid, 'ref');
  const { refs } = await request('GET', destination);
  assert.equal(refs.ref.title, destination);
  assert.equal(refs[rid].key, 'article_2');
  assert.equal(refs[rid].title, source);
  assert.deepEqual((await request('GET', destination + '/papers/' + rid)).notes, notes);
  assert.deepEqual((await request('GET', article)).notes, notes);
});

test('書櫃更新書目後，可引用到專案並將概念卡加入指定章節', async () => {
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage();
  const { rid } = await request('POST', '/api/books/add?name=book.pdf', Buffer.from(await doc.save()));
  const book = '/api/books/' + rid;
  await request('PUT', book + '/study', { info: { title: '研究設計', authors: 'A. Lee' } });
  const project = '/api/projects/citing';
  await request('PUT', project + '/meta', { name: '研究' });
  await request('PUT', project + '/tabs/first', { nodes: [], edges: [] });
  const { id } = await request('POST', book + '/cite', { pid: 'citing' });
  await request('POST', '/api/books/tocanvas', { pid: 'citing', tid: 'first', text: '觀念' });
  const data = await request('GET', project);
  assert.equal(data.refs[id].title, '研究設計');
  assert.equal(data.tabs.first.notes[0].text, '觀念');
  assert.equal(data.tabs.first.notes[0].ai, true);
  await request('DELETE', book);
  assert.equal((await request('GET', project)).refs[id].title, '研究設計');
});

test('複製最後一步寫入失敗時回滾，新一次操作能沿用原文獻 ID', async t => {
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage();
  const source = '/api/projects/original';
  const destination = '/api/projects/retrycopy';
  await request('PUT', source + '/meta', { name: '起點' });
  await request('PUT', destination + '/meta', { name: '終點' });
  await request('PUT', source + '/refs/item', { key: 'item' });
  const paper = source + '/papers/item';
  await request('POST', paper + '/pdf', Buffer.from(await doc.save()));
  const fs = require('node:fs');
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === join(process.env.PJ_DATA, 'projects/retrycopy/meta.json')) throw new Error('測試寫入失敗');
    return rename(from, to);
  });
  await request('POST', paper + '/copy-to', { to: 'retrycopy' }, 400);
  fault.mock.restore();
  assert.deepEqual((await request('GET', destination)).refs, {});
  assert.equal(await request('GET', destination + '/papers/item'), null);
  const copy = await request('POST', paper + '/copy-to', { to: 'retrycopy' });
  assert.equal(copy.rid, 'item');
});
