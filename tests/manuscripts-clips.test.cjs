'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { Readable, Writable } = require('node:stream');
const { createManuscriptHandler } = require('../src/server/modules/manuscripts/routes.cjs');

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'latin1');
const VALID_DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fake-docx-body')]);

function createHarness(t, opts = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-ms-'));
  const projDir = join(root, 'projects');
  const openTmpDir = join(root, 'tmp');
  fs.mkdirSync(projDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const metaByPid = new Map();
  const projects = {
    add(pid, meta = { name: pid }) {
      fs.mkdirSync(join(projDir, pid), { recursive: true });
      metaByPid.set(pid, meta);
    },
    exists(pid) {
      return metaByPid.has(pid);
    },
    getMeta(pid) {
      return metaByPid.get(pid) || null;
    },
  };

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch {
      throw new Error('格式錯誤');
    }
  }

  async function readRaw(req, max) {
    const chunks = [];
    let total = 0;
    for await (const c of req) {
      total += c.length;
      if (total > max) throw new Error('檔案太大');
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  function sendJSON(res, obj, code = 200) {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  }

  function err(res, code, msg) {
    sendJSON(res, { error: msg }, code);
  }

  const handler = createManuscriptHandler({
    projDir,
    projects,
    readBody,
    readRaw,
    sendJSON,
    err,
    tmpDir: openTmpDir,
    parseDocx: opts.parseDocx,
    openFile: opts.openFile,
  });

  async function request(method, urlPath, body) {
    const payload = body === undefined
      ? Buffer.alloc(0)
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(JSON.stringify(body), 'utf8');
    const req = Readable.from(payload.length ? [payload] : []);
    req.method = method;
    req.url = urlPath;

    const chunks = [];
    let statusCode = 200;
    let headers = {};
    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      },
    });
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headers = hdrs;
      return res;
    };

    const done = new Promise((resolve, reject) => {
      res.on('finish', resolve);
      res.on('error', reject);
    });

    const p = urlPath.split('/').filter(Boolean).map(decodeURIComponent);
    const handled = await handler(req, res, p, method);
    if (handled) await done;

    const raw = Buffer.concat(chunks);
    const ct = String(headers['Content-Type'] || '');
    const json = ct.includes('application/json') && raw.length ? JSON.parse(raw.toString('utf8')) : null;
    return { handled, status: statusCode, headers, raw, json };
  }

  return { root, projDir, openTmpDir, projects, request };
}

test('unmatched routes return false', async t => {
  const { projects, request } = createHarness(t);
  projects.add('p1');

  assert.equal((await request('GET', '/api/projects/p1')).handled, false);
  assert.equal((await request('GET', '/api/ideas')).handled, false);
  assert.equal((await request('POST', '/api/ms-due')).handled, false);
  assert.equal((await request('GET', '/api/projects/bad..id/ms')).handled, false);
});

test('manuscripts GET/PUT validation and persistence', async t => {
  const { projects, request } = createHarness(t);

  const missing = await request('GET', '/api/projects/nope/ms');
  assert.equal(missing.handled, true);
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, '沒有這個專案');

  projects.add('p1', { name: '論文 A' });

  const initial = await request('GET', '/api/projects/p1/ms');
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.json, { docs: [], versions: [], meetings: [], todos: [] });

  const invalid = await request('PUT', '/api/projects/p1/ms', { docs: [] });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error, '格式錯誤');

  const put = await request('PUT', '/api/projects/p1/ms', {
    docs: [{ id: 'd1', title: '主稿' }],
    versions: [{ id: 'v1', label: 'v1' }],
    meetings: [{ id: 'm1', note: '討論' }],
    todos: [{ id: 't1', doc: 'd1', text: '補圖', due: '2026-12-20', st: 'todo' }],
    slides: [{ id: 's1' }],
  });
  assert.equal(put.status, 200);
  assert.deepEqual(put.json, { ok: true });

  const loaded = await request('GET', '/api/projects/p1/ms');
  assert.equal(loaded.status, 200);
  assert.equal(loaded.json.docs.length, 1);
  assert.equal(loaded.json.versions.length, 1);
  assert.equal(loaded.json.slides.length, 1);
  assert.equal(typeof loaded.json.updatedAt, 'number');
});

test('manuscripts file upload, download, replace, and delete', async t => {
  const { projDir, projects, request } = createHarness(t);
  projects.add('p1');

  const badUpload = await request('POST', '/api/projects/p1/ms/file/v1', Buffer.from('not-a-doc'));
  assert.equal(badUpload.status, 400);
  assert.match(badUpload.json.error, /Word/);

  const tinyUpload = await request('POST', '/api/projects/p1/ms/file/v1', Buffer.from('hi'));
  assert.equal(tinyUpload.status, 400);

  const pdfUp = await request('POST', '/api/projects/p1/ms/file/v1', VALID_PDF);
  assert.equal(pdfUp.status, 200);
  assert.deepEqual(pdfUp.json, { ext: 'pdf', size: VALID_PDF.length });

  const pdfDown = await request('GET', '/api/projects/p1/ms/file/v1');
  assert.equal(pdfDown.status, 200);
  assert.equal(pdfDown.headers['Content-Type'], 'application/pdf');
  assert.equal(pdfDown.headers['Cache-Control'], 'no-store');
  assert.deepEqual(pdfDown.raw, VALID_PDF);

  // Create a stale parse cache to verify replacement clears it and removes old PDF
  const parseCachePath = join(projDir, 'p1', 'manuscripts', 'v1.parse.json');
  fs.writeFileSync(parseCachePath, '{"v":1}');

  const docxUp = await request('POST', '/api/projects/p1/ms/file/v1', VALID_DOCX);
  assert.equal(docxUp.status, 200);
  assert.deepEqual(docxUp.json, { ext: 'docx', size: VALID_DOCX.length });
  assert.equal(fs.existsSync(join(projDir, 'p1', 'manuscripts', 'v1.pdf')), false);
  assert.equal(fs.existsSync(parseCachePath), false);

  const docxDown = await request('GET', '/api/projects/p1/ms/file/v1');
  assert.equal(docxDown.status, 200);
  assert.equal(
    docxDown.headers['Content-Type'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.deepEqual(docxDown.raw, VALID_DOCX);

  const del = await request('DELETE', '/api/projects/p1/ms/file/v1');
  assert.equal(del.status, 200);
  assert.deepEqual(del.json, { ok: true });

  const afterDel = await request('GET', '/api/projects/p1/ms/file/v1');
  assert.equal(afterDel.status, 404);
  assert.equal(afterDel.json.error, '找不到這個版本的檔案');
});

test('manuscripts parse caches result and handles errors', async t => {
  let parseCalls = 0;
  let shouldThrow = false;
  const { projects, request } = createHarness(t, {
    parseDocx(buf) {
      parseCalls++;
      if (shouldThrow) throw new Error('損毀的壓縮檔');
      return { bytes: buf.length, paras: ['Hello'] };
    },
  });
  projects.add('p1');

  const noFile = await request('GET', '/api/projects/p1/ms/parse/v1');
  assert.equal(noFile.status, 404);
  assert.equal(noFile.json.error, '這個版本沒有 Word 檔');

  await request('POST', '/api/projects/p1/ms/file/v1', VALID_DOCX);

  const first = await request('GET', '/api/projects/p1/ms/parse/v1');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { bytes: VALID_DOCX.length, paras: ['Hello'] });
  assert.equal(parseCalls, 1);

  const cached = await request('GET', '/api/projects/p1/ms/parse/v1');
  assert.equal(cached.status, 200);
  assert.deepEqual(cached.json, { bytes: VALID_DOCX.length, paras: ['Hello'] });
  assert.equal(parseCalls, 1);

  await request('POST', '/api/projects/p1/ms/file/v2', VALID_DOCX);
  shouldThrow = true;
  const failed = await request('GET', '/api/projects/p1/ms/parse/v2');
  assert.equal(failed.status, 400);
  assert.equal(failed.json.error, '讀不出這個 Word 檔：損毀的壓縮檔');
});

test('manuscripts open copies file and invokes openFile', async t => {
  const opened = [];
  const { openTmpDir, projects, request } = createHarness(t, {
    async openFile(dst) {
      opened.push(dst);
      return '';
    },
  });
  projects.add('p1');

  const missing = await request('POST', '/api/projects/p1/ms/open/v1', { name: '初稿' });
  assert.equal(missing.status, 404);

  await request('POST', '/api/projects/p1/ms/file/v1', VALID_PDF);
  const ok = await request('POST', '/api/projects/p1/ms/open/v1', { name: '初稿/v1:測試' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { ok: true });
  assert.equal(opened.length, 1);
  assert.equal(opened[0], join(openTmpDir, 'Javis Studio 稿件', '初稿 v1 測試.pdf'));
  assert.equal(fs.existsSync(opened[0]), true);

  // Non-electron mode (no openFile) returns 400
  const webHarness = createHarness(t);
  webHarness.projects.add('p1');
  await webHarness.request('POST', '/api/projects/p1/ms/file/v1', VALID_PDF);
  const webOpen = await webHarness.request('POST', '/api/projects/p1/ms/open/v1', {});
  assert.equal(webOpen.status, 400);
  assert.equal(webOpen.json.error, '只有桌面版可以直接打開');
});

test('clips upload, list, image stream, metadata update, copy-to, and delete', async t => {
  const { projDir, projects, request } = createHarness(t);
  projects.add('p1');
  projects.add('p2');

  const badImg = await request('POST', '/api/projects/p1/clips', { png: Buffer.from('nope').toString('base64') });
  assert.equal(badImg.status, 400);
  assert.equal(badImg.json.error, '圖片格式錯誤');

  const dataUrl = 'data:image/png;base64,' + VALID_PNG.toString('base64');
  const up1 = await request('POST', '/api/projects/p1/clips', { png: dataUrl, meta: { title: '圖一', page: 2 } });
  assert.equal(up1.status, 200);
  const id1 = up1.json.id;
  assert.match(id1, /^k/);

  // Orphan json without png should be excluded from list
  fs.writeFileSync(join(projDir, 'p1', 'clips', 'orphan.json'), JSON.stringify({ id: 'orphan', at: 9999999999999 }));

  const list = await request('GET', '/api/projects/p1/clips');
  assert.equal(list.status, 200);
  assert.equal(list.json.length, 1);
  assert.equal(list.json[0].id, id1);
  assert.equal(list.json[0].title, '圖一');

  const img = await request('GET', `/api/projects/p1/clips/${id1}.png`);
  assert.equal(img.status, 200);
  assert.equal(img.headers['Content-Type'], 'image/png');
  assert.deepEqual(img.raw, VALID_PNG);

  const upd = await request('PUT', `/api/projects/p1/clips/${id1}`, { title: '圖一修改', id: 'ignored' });
  assert.equal(upd.status, 200);
  const afterUpd = await request('GET', '/api/projects/p1/clips');
  assert.equal(afterUpd.json[0].title, '圖一修改');
  assert.equal(afterUpd.json[0].id, id1);

  const badCopy = await request('POST', `/api/projects/p1/clips/${id1}/copy-to`, { to: 'nonexistent' });
  assert.equal(badCopy.status, 400);
  assert.equal(badCopy.json.error, '請選另一個專案');

  const copied = await request('POST', `/api/projects/p1/clips/${id1}/copy-to`, { to: 'p2' });
  assert.equal(copied.status, 200);
  assert.notEqual(copied.json.id, id1);
  const p2List = await request('GET', '/api/projects/p2/clips');
  assert.equal(p2List.json.length, 1);
  assert.equal(p2List.json[0].title, '圖一修改');

  const del = await request('DELETE', `/api/projects/p1/clips/${id1}`);
  assert.equal(del.status, 200);
  assert.deepEqual(del.json, { ok: true });
  const imgAfterDel = await request('GET', `/api/projects/p1/clips/${id1}.png`);
  assert.equal(imgAfterDel.status, 404);
});

test('synth list, get, put, and delete', async t => {
  const { projects, request } = createHarness(t);
  projects.add('p1');

  const missing = await request('GET', '/api/projects/p1/synth/s1');
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, '找不到這份綜整');

  await request('PUT', '/api/projects/p1/synth/s1', {
    name: '第一份',
    at: 1000,
    scope: 'all',
    papers: ['r1', 'r2'],
    body: '內容 1',
  });
  await request('PUT', '/api/projects/p1/synth/s2', {
    name: '第二份',
    at: 2000,
    scope: 'selected',
    papers: ['r1'],
    body: '內容 2',
  });

  const list = await request('GET', '/api/projects/p1/synth');
  assert.equal(list.status, 200);
  assert.deepEqual(list.json, [
    { id: 's2', name: '第二份', at: 2000, scope: 'selected', keys: 1 },
    { id: 's1', name: '第一份', at: 1000, scope: 'all', keys: 2 },
  ]);

  const single = await request('GET', '/api/projects/p1/synth/s1');
  assert.equal(single.status, 200);
  assert.equal(single.json.id, 's1');
  assert.equal(single.json.body, '內容 1');

  const del = await request('DELETE', '/api/projects/p1/synth/s1');
  assert.equal(del.status, 200);
  assert.deepEqual(del.json, { ok: true });
  assert.equal((await request('GET', '/api/projects/p1/synth/s1')).status, 404);
});

test('ms-due aggregates active due todos across projects', async t => {
  const { projDir, projects, request } = createHarness(t);
  projects.add('p1', { name: '研究一' });
  projects.add('p2', { name: '研究二' });
  fs.mkdirSync(join(projDir, '.hidden'), { recursive: true });

  await request('PUT', '/api/projects/p1/ms', {
    docs: [{ id: 'd1', title: '導論' }],
    versions: [],
    todos: [
      { id: 't1', doc: 'd1', text: '修正引用', sec: '1.1', due: '2026-12-15', st: 'todo' },
      { id: 't2', doc: 'd1', text: '已完成項目', due: '2026-12-16', st: 'done' },
      { id: 't3', doc: 'd1', text: '沒日期', st: 'todo' },
    ],
  });
  await request('PUT', '/api/projects/p2/ms', {
    docs: [],
    versions: [],
    todos: [
      { id: 't4', text: '補實驗表格', due: '2026-12-18', st: 'doing' },
    ],
  });

  const due = await request('GET', '/api/ms-due');
  assert.equal(due.status, 200);
  assert.equal(due.json.length, 2);

  const byId = new Map(due.json.map(item => [item.id, item]));
  assert.deepEqual(byId.get('t1'), {
    pid: 'p1',
    project: '研究一',
    doc: '導論',
    id: 't1',
    text: '修正引用',
    sec: '1.1',
    due: '2026-12-15',
    st: 'todo',
  });
  assert.deepEqual(byId.get('t4'), {
    pid: 'p2',
    project: '研究二',
    doc: '',
    id: 't4',
    text: '補實驗表格',
    sec: '',
    due: '2026-12-18',
    st: 'doing',
  });
});
