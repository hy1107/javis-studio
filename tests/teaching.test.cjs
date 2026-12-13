'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { Readable, Writable } = require('node:stream');
const { createTeachingHandler } = require('../src/server/modules/teaching/routes.cjs');

function setupDir(t) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'javis-teaching-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeReq(method, url, body) {
  const buf = body === undefined
    ? Buffer.alloc(0)
    : Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
  const req = Readable.from(buf.length ? [buf] : []);
  req.method = method;
  req.url = url;
  req.headers = {};
  return req;
}

function makeRes() {
  const chunks = [];
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const res = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
  });
  res.statusCode = 200;
  res.headers = {};
  res.writeHead = (code, headers = {}) => {
    res.statusCode = code;
    res.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    return res;
  };
  res.on('finish', () => resolveDone());
  res.bodyBuffer = async () => {
    await done;
    return Buffer.concat(chunks);
  };
  res.bodyJSON = async () => JSON.parse((await res.bodyBuffer()).toString('utf8'));
  return res;
}

function createDeps(dataDir, overrides = {}) {
  const sendJSON = (res, obj, code = 200) => {
    const b = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
    res.end(b);
  };
  const err = (res, code, msg) => sendJSON(res, { error: msg }, code);
  const readBody = req => new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('格式錯誤'));
      }
    });
    req.on('error', reject);
  });
  const readRaw = (req, max) => new Promise((resolve, reject) => {
    let n = 0;
    const chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > max) {
        reject(new Error('檔案太大'));
        req.destroy();
      } else {
        chunks.push(c);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
  return { dataDir, readBody, readRaw, sendJSON, err, ...overrides };
}

async function dispatch(handler, method, rawUrl, body) {
  const u = new URL(rawUrl, 'http://127.0.0.1');
  const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const req = makeReq(method, rawUrl, body);
  const res = makeRes();
  const handled = await handler(req, res, u, p, method);
  return { handled, res };
}

function makeStreamResponse(text, headers = {}, ok = true) {
  const bytes = Buffer.from(text, 'utf8');
  let sent = false;
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok,
    headers: { get: name => headerMap.get(name.toLowerCase()) ?? null },
    body: {
      getReader() {
        return {
          async read() {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: bytes };
          },
          cancel() { return Promise.resolve(); },
        };
      },
    },
    async json() { return JSON.parse(text); },
  };
}

test('ideas GET/PUT: 預設空清單、儲存並讀回、驗證格式錯誤', async t => {
  const dataDir = setupDir(t);
  const handler = createTeachingHandler(createDeps(dataDir));

  const getEmpty = await dispatch(handler, 'GET', '/api/ideas');
  assert.equal(getEmpty.handled, true);
  assert.equal(getEmpty.res.statusCode, 200);
  assert.deepEqual(await getEmpty.res.bodyJSON(), { ideas: [] });

  const badPut = await dispatch(handler, 'PUT', '/api/ideas', { ideas: 'not-an-array' });
  assert.equal(badPut.handled, true);
  assert.equal(badPut.res.statusCode, 400);
  assert.deepEqual(await badPut.res.bodyJSON(), { error: '格式錯誤' });

  const badJson = await dispatch(handler, 'PUT', '/api/ideas', '{bad');
  assert.equal(badJson.handled, true);
  assert.equal(badJson.res.statusCode, 400);
  assert.deepEqual(await badJson.res.bodyJSON(), { error: '格式錯誤' });

  const putOk = await dispatch(handler, 'PUT', '/api/ideas', { ideas: [{ id: 'i1', title: '新研究點子' }] });
  assert.equal(putOk.handled, true);
  assert.equal(putOk.res.statusCode, 200);
  assert.deepEqual(await putOk.res.bodyJSON(), { ok: true });

  const getSaved = await dispatch(handler, 'GET', '/api/ideas');
  const saved = await getSaved.res.bodyJSON();
  assert.deepEqual(saved.ideas, [{ id: 'i1', title: '新研究點子' }]);
  assert.equal(typeof saved.updatedAt, 'number');

  const unhandled = await dispatch(handler, 'POST', '/api/ideas', {});
  assert.equal(unhandled.handled, false);
});

test('teaching GET/PUT: 預設空結構、儲存與欄位補齊、驗證格式錯誤', async t => {
  const dataDir = setupDir(t);
  const handler = createTeachingHandler(createDeps(dataDir));

  const getEmpty = await dispatch(handler, 'GET', '/api/teaching');
  assert.equal(getEmpty.handled, true);
  assert.equal(getEmpty.res.statusCode, 200);
  assert.deepEqual(await getEmpty.res.bodyJSON(), { schools: [], terms: [], courses: [], events: [] });

  const missingCourses = await dispatch(handler, 'PUT', '/api/teaching', { terms: [] });
  assert.equal(missingCourses.handled, true);
  assert.equal(missingCourses.res.statusCode, 400);
  assert.deepEqual(await missingCourses.res.bodyJSON(), { error: '格式錯誤' });

  const putMinimal = await dispatch(handler, 'PUT', '/api/teaching', {
    terms: [{ id: 't1', name: '114-1' }],
    courses: [{ id: 'c1', name: '資料結構' }],
  });
  assert.equal(putMinimal.handled, true);
  assert.equal(putMinimal.res.statusCode, 200);
  assert.deepEqual(await putMinimal.res.bodyJSON(), { ok: true });

  const saved = await (await dispatch(handler, 'GET', '/api/teaching')).res.bodyJSON();
  assert.deepEqual(saved.schools, []);
  assert.deepEqual(saved.events, []);
  assert.deepEqual(saved.terms, [{ id: 't1', name: '114-1' }]);
  assert.deepEqual(saved.courses, [{ id: 'c1', name: '資料結構' }]);
  assert.equal(typeof saved.updatedAt, 'number');

  const putFull = await dispatch(handler, 'PUT', '/api/teaching', {
    schools: [{ id: 's1', name: '台大' }],
    terms: [{ id: 't1', name: '114-1' }],
    courses: [{ id: 'c1', name: '資料結構' }],
    events: [{ id: 'e1', title: '期中考' }],
  });
  assert.equal(putFull.res.statusCode, 200);
  const savedFull = await (await dispatch(handler, 'GET', '/api/teaching')).res.bodyJSON();
  assert.deepEqual(savedFull.schools, [{ id: 's1', name: '台大' }]);
  assert.deepEqual(savedFull.events, [{ id: 'e1', title: '期中考' }]);
});

test('teaching/files: 上傳、覆蓋舊檔、下載、刪除、還原與打開', async t => {
  const dataDir = setupDir(t);
  let openedPath = null;
  let openError = '';
  const handler = createTeachingHandler(createDeps(dataDir, {
    restoreTeachFiles: () => 3,
    openPath: async filePath => {
      openedPath = filePath;
      return openError;
    },
  }));

  // Restore
  const restored = await dispatch(handler, 'POST', '/api/teaching/files/restore');
  assert.equal(restored.handled, true);
  assert.equal(restored.res.statusCode, 200);
  assert.deepEqual(await restored.res.bodyJSON(), { restored: 3 });

  // Download missing file -> 404
  const missing = await dispatch(handler, 'GET', '/api/teaching/files/course_1/mat_1');
  assert.equal(missing.handled, true);
  assert.equal(missing.res.statusCode, 404);
  assert.deepEqual(await missing.res.bodyJSON(), { error: '找不到這個檔案，可能還沒從備份還原' });

  // Upload PDF
  const pdfBytes = Buffer.from('%PDF-1.4 sample content');
  const uploaded = await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1?ext=PDF', pdfBytes);
  assert.equal(uploaded.handled, true);
  assert.equal(uploaded.res.statusCode, 200);
  assert.deepEqual(await uploaded.res.bodyJSON(), { ext: 'pdf', size: pdfBytes.length });

  // Download PDF
  const downloaded = await dispatch(handler, 'GET', '/api/teaching/files/course_1/mat_1');
  assert.equal(downloaded.handled, true);
  assert.equal(downloaded.res.statusCode, 200);
  assert.equal(downloaded.res.headers['content-type'], 'application/pdf');
  assert.equal(downloaded.res.headers['cache-control'], 'no-store');
  assert.deepEqual(await downloaded.res.bodyBuffer(), pdfBytes);

  // Open file (Electron success + error)
  const openOk = await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1/open');
  assert.equal(openOk.res.statusCode, 200);
  assert.deepEqual(await openOk.res.bodyJSON(), { ok: true });
  assert.equal(openedPath, path.join(dataDir, 'teaching-files', 'course_1', 'mat_1.pdf'));

  openError = '無法打開檔案';
  const openFail = await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1/open');
  assert.equal(openFail.res.statusCode, 400);
  assert.deepEqual(await openFail.res.bodyJSON(), { error: '無法打開檔案' });

  // Re-upload with different extension replaces old file
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const reuploaded = await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1?ext=png', pngBytes);
  assert.equal(reuploaded.res.statusCode, 200);
  assert.equal(fs.existsSync(path.join(dataDir, 'teaching-files', 'course_1', 'mat_1.pdf')), false);
  assert.equal(fs.existsSync(path.join(dataDir, 'teaching-files', 'course_1', 'mat_1.png')), true);

  const downloadPng = await dispatch(handler, 'GET', '/api/teaching/files/course_1/mat_1');
  assert.equal(downloadPng.res.headers['content-type'], 'image/png');
  assert.deepEqual(await downloadPng.res.bodyBuffer(), pngBytes);

  // Unknown content-type falls back to octet-stream
  await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_2?ext=docx', Buffer.from('docx'));
  const downloadDocx = await dispatch(handler, 'GET', '/api/teaching/files/course_1/mat_2');
  assert.equal(downloadDocx.res.headers['content-type'], 'application/octet-stream');
  assert.deepEqual(await downloadDocx.res.bodyBuffer(), Buffer.from('docx'));

  // Delete file
  const deleted = await dispatch(handler, 'DELETE', '/api/teaching/files/course_1/mat_1');
  assert.equal(deleted.res.statusCode, 200);
  assert.deepEqual(await deleted.res.bodyJSON(), { ok: true });

  const afterDelete = await dispatch(handler, 'GET', '/api/teaching/files/course_1/mat_1');
  assert.equal(afterDelete.res.statusCode, 404);
});

test('teaching/files: 非法 ID、路徑穿越、不支援副檔名與非桌面版開啟限制', async t => {
  const dataDir = setupDir(t);
  const handler = createTeachingHandler(createDeps(dataDir, { openPath: null }));

  for (const badUrl of [
    '/api/teaching/files/..%2Fetc/mat_1?ext=pdf',
    '/api/teaching/files/course_1/..%2Fsecret?ext=pdf',
    '/api/teaching/files/bad%2Fid/mat_1?ext=pdf',
    '/api/teaching/files/course_1',
    '/api/teaching/files/course_1/bad.name?ext=pdf',
  ]) {
    const { handled, res } = await dispatch(handler, 'POST', badUrl, Buffer.from('x'));
    assert.equal(handled, true, badUrl);
    assert.equal(res.statusCode, 400, badUrl);
    assert.deepEqual(await res.bodyJSON(), { error: '格式錯誤' });
  }

  // Direct '..' segment in p array (bypassing URL normalization) is still rejected by ID_RE
  {
    const u = new URL('/api/teaching/files/x/y?ext=pdf', 'http://127.0.0.1');
    const res = makeRes();
    const handled = await handler(makeReq('POST', u.pathname, Buffer.from('x')), res, u, ['api', 'teaching', 'files', '..', 'mat_1'], 'POST');
    assert.equal(handled, true);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(await res.bodyJSON(), { error: '格式錯誤' });
  }

  for (const badExt of ['', 'toolongext', 'pd/f', '../pdf', 'a.b']) {
    const { handled, res } = await dispatch(
      handler,
      'POST',
      '/api/teaching/files/course_1/mat_1?ext=' + encodeURIComponent(badExt),
      Buffer.from('x'),
    );
    assert.equal(handled, true, badExt);
    assert.equal(res.statusCode, 400, badExt);
    assert.deepEqual(await res.bodyJSON(), { error: '不支援這種檔案' });
  }

  // Non-Electron open returns 400
  await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1?ext=pdf', Buffer.from('pdf'));
  const openNoElectron = await dispatch(handler, 'POST', '/api/teaching/files/course_1/mat_1/open');
  assert.equal(openNoElectron.res.statusCode, 400);
  assert.deepEqual(await openNoElectron.res.bodyJSON(), { error: '只有桌面版可以直接打開' });
});

test('linkinfo: 連結驗證、YouTube oEmbed、HTML 標題解析、PDF 與錯誤回退', async t => {
  const dataDir = setupDir(t);
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.startsWith('https://www.youtube.com/oembed')) {
      return makeStreamResponse(JSON.stringify({ title: '影片標題', author_name: '講者' }), { 'content-type': 'application/json' });
    }
    if (url === 'https://example.com/pdf') {
      return makeStreamResponse('%PDF', { 'content-type': 'application/pdf' });
    }
    if (url === 'https://example.com/og') {
      return makeStreamResponse(
        '<html><head><meta property="og:title" content="A &amp; B &#39;Test&#39;"><title>Fallback</title></head></html>',
        { 'content-type': 'text/html; charset=utf-8' },
      );
    }
    if (url === 'https://example.com/title-only') {
      const longTitle = '  Hello   &quot;World&quot; ' + 'x'.repeat(350);
      return makeStreamResponse(`<html><head><title>${longTitle}</title></head></html>`, { 'content-type': 'text/html' });
    }
    throw new Error('network down');
  };

  const handler = createTeachingHandler(createDeps(dataDir, { fetchImpl }));

  // Invalid URLs
  for (const bad of ['', 'ftp://example.com', 'javascript:alert(1)', 'not-a-url']) {
    const { handled, res } = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent(bad));
    assert.equal(handled, true);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(await res.bodyJSON(), { error: '連結格式錯誤' });
  }

  // YouTube oEmbed
  const yt = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent('https://youtu.be/abc123'));
  assert.equal(yt.res.statusCode, 200);
  assert.deepEqual(await yt.res.bodyJSON(), { title: '影片標題', author: '講者' });

  // PDF detection
  const pdf = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent('https://example.com/pdf'));
  assert.equal(pdf.res.statusCode, 200);
  assert.deepEqual(await pdf.res.bodyJSON(), { title: '', pdf: true });

  // OG title with HTML entity decoding
  const og = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent('https://example.com/og'));
  assert.equal(og.res.statusCode, 200);
  assert.deepEqual(await og.res.bodyJSON(), { title: "A & B 'Test'" });

  // <title> fallback + 300 char slice
  const tt = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent('https://example.com/title-only'));
  const ttJson = await tt.res.bodyJSON();
  assert.equal(ttJson.title.length, 300);
  assert.ok(ttJson.title.startsWith('Hello "World" xxx'));

  // Network error gracefully returns empty title
  const fail = await dispatch(handler, 'GET', '/api/linkinfo?u=' + encodeURIComponent('https://example.com/error'));
  assert.equal(fail.res.statusCode, 200);
  assert.deepEqual(await fail.res.bodyJSON(), { title: '' });
  assert.ok(calls.length >= 5);
});

test('其他路由不會被 teaching handler 攔截', async t => {
  const dataDir = setupDir(t);
  const handler = createTeachingHandler(createDeps(dataDir));

  for (const url of ['/api/projects', '/api/ms-due', '/api/books', '/api/teaching/other']) {
    const { handled } = await dispatch(handler, 'GET', url);
    assert.equal(handled, false, url);
  }
});
