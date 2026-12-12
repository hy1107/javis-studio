'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');

const { createProjectRepository } = require('../src/infrastructure/storage/project-repository.cjs');
const { readJSON, writeJSON } = require('../src/infrastructure/storage/json-files.cjs');
const { DEFAULT_TRASH_DAYS, createTrashService } = require('../src/server/modules/trash/service.cjs');
const { BOOKS, createBooksHandler } = require('../src/server/modules/books/routes.cjs');

const DAY_MS = 864e5;

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeResponseCapture() {
  const result = { status: null, body: null };
  const res = /** @type {any} */ ({});
  const sendJSON = (_res, obj, code = 200) => {
    result.status = code;
    result.body = obj;
  };
  const err = (_res, code, msg) => {
    result.status = code;
    result.body = { error: msg };
  };
  return { res, result, sendJSON, err };
}

function simpleCountData(d) {
  return {
    tabs: Object.keys(d.tabs || {}).length,
    refs: Object.keys(d.refs || {}).length,
  };
}

describe('trash service', () => {
  test('lists trashed projects sorted by deletedAt desc and computes expiresAt', t => {
    const root = makeTempDir(t, 'javis-trash-');
    const trashDir = path.join(root, 'trash');
    const projectsDir = path.join(root, 'projects');
    const projects = createProjectRepository(projectsDir);

    const fixedNow = 1_750_000_000_000;
    const tOld = fixedNow - 5 * DAY_MS;
    const tNew = fixedNow - 1 * DAY_MS;

    // Two valid trashed projects
    writeJSON(path.join(trashDir, `projA-${tOld}`, 'meta.json'), { id: 'projA', name: '舊專案' });
    writeJSON(path.join(trashDir, `projA-${tOld}`, 'tabs', 't1.json'), { id: 't1' });
    writeJSON(path.join(trashDir, `projB-${tNew}`, 'meta.json'), { id: 'projB', name: '' });
    writeJSON(path.join(trashDir, `projB-${tNew}`, 'refs', 'r1.json'), { id: 'r1' });
    writeJSON(path.join(trashDir, `projB-${tNew}`, 'refs', 'r2.json'), { id: 'r2' });

    // Entries that should be ignored by trashList
    fs.mkdirSync(path.join(trashDir, `paper-p1-r1-${tOld}`), { recursive: true });
    fs.mkdirSync(path.join(trashDir, 'invalid-folder'), { recursive: true });
    fs.mkdirSync(path.join(trashDir, `nometa-${tNew}`), { recursive: true });

    const { res, result, sendJSON, err } = makeResponseCapture();
    const service = createTrashService({
      trashDir,
      projectsDir,
      projects,
      countData: simpleCountData,
      now: () => fixedNow,
      sendJSON,
      err,
    });

    const list = service.trashList();
    assert.equal(list.length, 2);
    assert.equal(list[0].id, `projB-${tNew}`);
    assert.equal(list[0].pid, 'projB');
    assert.equal(list[0].name, '未命名專案');
    assert.equal(list[0].deletedAt, tNew);
    assert.equal(list[0].refs, 2);
    assert.equal(list[1].id, `projA-${tOld}`);
    assert.equal(list[1].name, '舊專案');
    assert.equal(list[1].tabs, 1);

    service.handleTrash(/** @type {any} */ ({}), res, ['api', 'trash'], 'GET');
    assert.equal(result.status, 200);
    assert.equal(result.body.length, 2);
    assert.equal(result.body[0].expiresAt, tNew + DEFAULT_TRASH_DAYS * DAY_MS);
    assert.equal(result.body[1].expiresAt, tOld + DEFAULT_TRASH_DAYS * DAY_MS);
  });

  test('returns empty list when trash directory does not exist', t => {
    const root = makeTempDir(t, 'javis-trash-empty-');
    const projects = createProjectRepository(path.join(root, 'projects'));
    const service = createTrashService({
      trashDir: path.join(root, 'missing-trash'),
      projectsDir: path.join(root, 'projects'),
      projects,
      countData: simpleCountData,
    });
    assert.deepEqual(service.trashList(), []);
    assert.doesNotThrow(() => service.purgeTrash());
  });

  test('purgeTrash removes expired projects and paper trash, keeping fresh ones', t => {
    const root = makeTempDir(t, 'javis-trash-purge-');
    const trashDir = path.join(root, 'trash');
    const projectsDir = path.join(root, 'projects');
    const projects = createProjectRepository(projectsDir);

    const fixedNow = 1_750_000_000_000;
    const expiredTs = fixedNow - (31 * DAY_MS);
    const freshTs = fixedNow - (10 * DAY_MS);

    writeJSON(path.join(trashDir, `oldProj-${expiredTs}`, 'meta.json'), { id: 'oldProj', name: '過期專案' });
    writeJSON(path.join(trashDir, `newProj-${freshTs}`, 'meta.json'), { id: 'newProj', name: '保留專案' });
    fs.mkdirSync(path.join(trashDir, `paper-p1-r1-${expiredTs}`), { recursive: true });
    fs.mkdirSync(path.join(trashDir, `paper-p1-r2-${freshTs}`), { recursive: true });

    const service = createTrashService({
      trashDir,
      projectsDir,
      projects,
      countData: simpleCountData,
      trashDays: 30,
      now: () => fixedNow,
    });

    service.purgeTrash();

    assert.equal(fs.existsSync(path.join(trashDir, `oldProj-${expiredTs}`)), false);
    assert.equal(fs.existsSync(path.join(trashDir, `paper-p1-r1-${expiredTs}`)), false);
    assert.equal(fs.existsSync(path.join(trashDir, `newProj-${freshTs}`)), true);
    assert.equal(fs.existsSync(path.join(trashDir, `paper-p1-r2-${freshTs}`)), true);
  });

  test('restoreTrash restores project, handles same-ID collision, and imports into storage', t => {
    const root = makeTempDir(t, 'javis-trash-restore-');
    const trashDir = path.join(root, 'trash');
    const projectsDir = path.join(root, 'projects');
    const projects = createProjectRepository(projectsDir);

    const fixedNow = 1_750_000_000_000;
    const deletedTs = fixedNow - DAY_MS;

    // 1. Direct restore (no collision)
    const id1 = `alpha-${deletedTs}`;
    writeJSON(path.join(trashDir, id1, 'meta.json'), { id: 'alpha', name: 'Alpha', updatedAt: 1 });

    // 2. Same-ID collision: 'beta' already exists in projects
    projects.saveMeta('beta', { id: 'beta', name: 'Existing Beta' });
    const id2 = `beta-${deletedTs}`;
    writeJSON(path.join(trashDir, id2, 'meta.json'), { id: 'beta', name: 'Trashed Beta', updatedAt: 1 });

    const imported = [];
    const { res, result, sendJSON, err } = makeResponseCapture();
    const service = createTrashService({
      trashDir,
      projectsDir,
      projects,
      countData: simpleCountData,
      importProject: pid => imported.push(pid),
      now: () => fixedNow,
      sendJSON,
      err,
    });

    // Restore alpha via HTTP handler
    service.handleTrash(/** @type {any} */ ({}), res, ['api', 'trash', id1, 'restore'], 'POST');
    assert.equal(result.status, 200);
    assert.equal(result.body.pid, 'alpha');
    assert.equal(fs.existsSync(path.join(trashDir, id1)), false);
    const restoredAlpha = /** @type {any} */ (readJSON(path.join(projectsDir, 'alpha', 'meta.json')));
    assert.equal(restoredAlpha.id, 'alpha');
    assert.equal(restoredAlpha.updatedAt, fixedNow);

    // Restore beta (collision -> new p... id)
    const newPid = service.restoreTrash(id2);
    assert.notEqual(newPid, 'beta');
    assert.match(newPid, /^p[a-z0-9]+$/);
    assert.equal(fs.existsSync(path.join(trashDir, id2)), false);
    const restoredBeta = /** @type {any} */ (readJSON(path.join(projectsDir, newPid, 'meta.json')));
    assert.equal(restoredBeta.id, newPid);
    assert.equal(restoredBeta.name, 'Trashed Beta');
    assert.deepEqual(imported, ['alpha', newPid]);

    // Missing ID -> 400 error
    service.handleTrash(/** @type {any} */ ({}), res, ['api', 'trash', 'missing-1234567890', 'restore'], 'POST');
    assert.equal(result.status, 400);
    assert.equal(result.body.error, '找不到這個專案');

    // Unknown route under /api/trash -> 404
    service.handleTrash(/** @type {any} */ ({}), res, ['api', 'trash', 'unknown'], 'DELETE');
    assert.equal(result.status, 404);
    assert.equal(result.body.error, '找不到');
  });

  test('restoreTrash rolls back directory move on bad meta or importProject failure', t => {
    const root = makeTempDir(t, 'javis-trash-rollback-');
    const trashDir = path.join(root, 'trash');
    const projectsDir = path.join(root, 'projects');
    const projects = createProjectRepository(projectsDir);

    const fixedNow = 1_750_000_000_000;
    const deletedTs = fixedNow - DAY_MS;
    const badMetaId = `gamma-${deletedTs}`;
    const badImportId = `delta-${deletedTs}`;

    writeJSON(path.join(trashDir, badMetaId, 'meta.json'), { id: 'gamma', name: 'Gamma' });
    writeJSON(path.join(trashDir, badImportId, 'meta.json'), { id: 'delta', name: 'Delta' });

    // Case 1: meta.json unreadable after move into projectsDir
    const serviceBadMeta = createTrashService({
      trashDir,
      projectsDir,
      projects,
      countData: simpleCountData,
      readJSON: file => (file.startsWith(projectsDir) ? null : readJSON(file)),
      now: () => fixedNow,
    });

    assert.throws(() => serviceBadMeta.restoreTrash(badMetaId), /專案資料讀取失敗/);
    assert.equal(fs.existsSync(path.join(trashDir, badMetaId)), true);
    assert.equal(fs.existsSync(path.join(projectsDir, 'gamma')), false);

    // Case 2: importProject throws after move
    const serviceBadImport = createTrashService({
      trashDir,
      projectsDir,
      projects,
      countData: simpleCountData,
      importProject: () => { throw new Error('sqlite busy'); },
      now: () => fixedNow,
    });

    assert.throws(() => serviceBadImport.restoreTrash(badImportId), /sqlite busy/);
    assert.equal(fs.existsSync(path.join(trashDir, badImportId)), true);
    assert.equal(fs.existsSync(path.join(projectsDir, 'delta')), false);
  });
});

describe('books handler', () => {
  function createBooksHarness(t, overrides = {}) {
    const root = makeTempDir(t, 'javis-books-');
    const projectsDir = path.join(root, 'projects');
    const trashDir = path.join(root, 'trash');
    const projects = createProjectRepository(projectsDir);
    const paperDir = (pid, rid) => path.join(projectsDir, pid, 'papers', rid);

    const cancelled = [];
    const restoredClipsCalls = [];
    const restoredPapersCalls = [];
    let nextBody = {};
    let nextRaw = Buffer.from('%PDF-1.4 fake');
    let fixedNow = 1_750_000_000_000;

    const listPapers = pid => {
      const base = path.join(projectsDir, pid, 'papers');
      if (!fs.existsSync(base)) return {};
      const out = {};
      for (const rid of fs.readdirSync(base)) {
        const p = /** @type {any} */ (readJSON(path.join(base, rid, 'paper.json')));
        if (p) {
          out[rid] = {
            hasPdf: fs.existsSync(path.join(base, rid, 'original.pdf')),
            meta: p.meta,
            pages: p.pages || 10,
            status: p.status || 'unread',
            lastPage: p.lastPage || 1,
            addedAt: p.addedAt || fixedNow,
            trans: p.trans || { done: 0, total: 10 },
          };
        }
      }
      return out;
    };

    const readPaper = (pid, rid) => /** @type {any} */ (readJSON(path.join(paperDir(pid, rid), 'paper.json')));

    const savePdf = async (pid, rid, buf, name) => {
      const dir = paperDir(pid, rid);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'original.pdf'), buf);
      writeJSON(path.join(dir, 'paper.json'), {
        rid,
        pages: 120,
        status: 'unread',
        lastPage: 1,
        addedAt: fixedNow,
        openedAt: 0,
      });
      return {
        found: name === 'with-meta.pdf' ? { title: 'Detected Title', authors: 'Jane Smith' } : null,
      };
    };

    const { res, result, sendJSON, err } = makeResponseCapture();

    const handler = createBooksHandler({
      projects,
      trashDir,
      maxPdf: 1024 * 1024,
      paperDir,
      listPapers,
      readPaper,
      savePdf,
      cancelPaper: (pid, rid) => cancelled.push([pid, rid]),
      restoreClips: (pid, clips) => restoredClipsCalls.push([pid, clips]),
      restorePapers: (pid, papers, wantRids, synth) => {
        restoredPapersCalls.push([pid, papers, wantRids, synth]);
        return Object.keys(papers).length;
      },
      readBody: async () => nextBody,
      readRaw: async () => nextRaw,
      sendJSON,
      err,
      now: () => fixedNow,
      ...overrides,
    });

    async function call(method, urlPath, { body, raw } = {}) {
      if (body !== undefined) nextBody = body;
      if (raw !== undefined) nextRaw = raw;
      result.status = null;
      result.body = null;
      const u = new URL(urlPath, 'http://127.0.0.1');
      const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      await handler(/** @type {any} */ ({}), res, p, method, u);
      return { status: result.status, body: result.body };
    }

    return {
      root,
      projectsDir,
      trashDir,
      projects,
      paperDir,
      cancelled,
      restoredClipsCalls,
      restoredPapersCalls,
      setNow: v => { fixedNow = v; },
      call,
    };
  }

  test('ensures books project, adds books, lists them, and reads/updates study data', async t => {
    const h = createBooksHarness(t);

    // Ensure books project
    const ensured = await h.call('POST', '/api/books');
    assert.equal(ensured.status, 200);
    assert.deepEqual(ensured.body, { pid: BOOKS });
    assert.equal(h.projects.exists(BOOKS), true);

    // Add book with filename fallback title
    const added1 = await h.call('POST', '/api/books/add?name=Clean%20Architecture.pdf');
    assert.equal(added1.status, 200);
    assert.equal(added1.body.title, 'Clean Architecture');
    const rid1 = added1.body.rid;

    // Add book with metadata title
    const added2 = await h.call('POST', '/api/books/add?name=with-meta.pdf');
    assert.equal(added2.status, 200);
    assert.equal(added2.body.title, 'Detected Title');

    // Update study + info + cards + time + summary/quiz
    const putStudy = await h.call('PUT', `/api/books/${rid1}/study`, {
      body: {
        book: { shelf: 'reading', chapters: [{ id: 'ch1', title: 'Intro', start: 1, end: 20 }] },
        summary: { ch1: 'Summary 1', ch2: 'To delete' },
        quiz: { ch1: { attempts: [{ score: 80 }, { score: 95 }] } },
        cards: [{ id: 'c1', front: 'Q1', back: 'A1' }],
        time: { day: '2026-04-01', secs: 5000 },
        info: { title: 'Clean Architecture 2nd Ed', authors: 'Robert Martin', year: '2024', publisher: 'Pearson' },
      },
    });
    assert.equal(putStudy.status, 200);
    assert.equal(putStudy.body.book.shelf, 'reading');
    assert.equal(putStudy.body.time['2026-04-01'], 3600); // capped at 3600

    // Delete summary ch2 via null and accumulate time
    const putStudy2 = await h.call('PUT', `/api/books/${rid1}/study`, {
      body: {
        summary: { ch2: null },
        time: { day: '2026-04-01', secs: 120 },
      },
    });
    assert.equal(putStudy2.status, 200);
    assert.equal(putStudy2.body.summary.ch2, undefined);
    assert.equal(putStudy2.body.summary.ch1, 'Summary 1');
    assert.equal(putStudy2.body.time['2026-04-01'], 3720);

    // GET study
    const getStudy = await h.call('GET', `/api/books/${rid1}/study`);
    assert.equal(getStudy.status, 200);
    assert.equal(getStudy.body.cards.length, 1);

    // GET /api/books reflects updated metadata, quizzes, summaries, cards
    const listed = await h.call('GET', '/api/books');
    assert.equal(listed.status, 200);
    const b1 = listed.body.find(x => x.rid === rid1);
    assert.ok(b1);
    assert.equal(b1.title, 'Clean Architecture 2nd Ed');
    assert.equal(b1.authors, 'Robert Martin');
    assert.equal(b1.year, '2024');
    assert.equal(b1.publisher, 'Pearson');
    assert.deepEqual(b1.summaries, ['ch1']);
    assert.deepEqual(b1.quizzes, { ch1: { score: 95 } });
    assert.equal(b1.cards, 1);

    // GET /api/books/cards aggregates cards across books
    const cards = await h.call('GET', '/api/books/cards');
    assert.equal(cards.status, 200);
    assert.deepEqual(cards.body, [{ id: 'c1', front: 'Q1', back: 'A1', rid: rid1, book: 'Clean Architecture 2nd Ed' }]);
  });

  test('cites book (whole book & chapter) to target project with key deduplication', async t => {
    const h = createBooksHarness(t);
    h.projects.saveMeta('proj1', { id: 'proj1', name: 'Research Paper' });

    const added = await h.call('POST', '/api/books/add?name=Design.pdf');
    const rid = added.body.rid;
    await h.call('PUT', `/api/books/${rid}/study`, {
      body: {
        book: { chapters: [{ id: 'c2', title: 'Patterns', start: 30, end: 55 }] },
        info: { title: 'Design Patterns', authors: 'Erich Gamma; Richard Helm', year: '1994', publisher: 'Addison-Wesley' },
      },
    });

    // Cite whole book
    const cite1 = await h.call('POST', `/api/books/${rid}/cite`, { body: { pid: 'proj1' } });
    assert.equal(cite1.status, 200);
    assert.equal(cite1.body.key, 'gamma1994');
    const ref1 = /** @type {any} */ (h.projects.getItem('proj1', 'refs', cite1.body.id));
    assert.equal(ref1.note, '整本書');
    assert.equal(ref1.venue, 'Addison-Wesley');

    // Cite specific chapter -> deduplicated key gamma1994_2
    const cite2 = await h.call('POST', `/api/books/${rid}/cite`, { body: { pid: 'proj1', ch: 'c2' } });
    assert.equal(cite2.status, 200);
    assert.equal(cite2.body.key, 'gamma1994_2');
    const ref2 = /** @type {any} */ (h.projects.getItem('proj1', 'refs', cite2.body.id));
    assert.equal(ref2.note, '書中章節：Patterns（PDF 第 30–55 頁）');

    // Invalid targets rejected
    const badSelf = await h.call('POST', `/api/books/${rid}/cite`, { body: { pid: BOOKS } });
    assert.equal(badSelf.status, 400);
    assert.equal(badSelf.body.error, '沒有這個專案');

    const badMissing = await h.call('POST', `/api/books/${rid}/cite`, { body: { pid: 'nope' } });
    assert.equal(badMissing.status, 400);
    assert.equal(badMissing.body.error, '沒有這個專案');
  });

  test('sends concept card to project canvas and validates inputs', async t => {
    const h = createBooksHarness(t);
    h.projects.saveMeta('proj1', { id: 'proj1', name: 'Paper', updatedAt: 100 });
    h.projects.saveItem('proj1', 'tabs', 't1', { id: 't1', nodes: [{ id: 'n1', y: 200 }], notes: [] });

    const ok = await h.call('POST', '/api/books/tocanvas', {
      body: { pid: 'proj1', tid: 't1', text: 'Important concept' },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { ok: true });

    const tab = /** @type {any} */ (h.projects.getItem('proj1', 'tabs', 't1'));
    assert.equal(tab.notes.length, 1);
    assert.equal(tab.notes[0].text, 'Important concept');
    assert.equal(tab.notes[0].y, 340);
    assert.equal(tab.notes[0].ai, true);

    const badId = await h.call('POST', '/api/books/tocanvas', { body: { pid: '../bad', tid: 't1', text: 'x' } });
    assert.equal(badId.status, 400);
    assert.equal(badId.body.error, '格式錯誤');

    const missingTab = await h.call('POST', '/api/books/tocanvas', { body: { pid: 'proj1', tid: 'missing', text: 'x' } });
    assert.equal(missingTab.status, 400);
    assert.equal(missingTab.body.error, '找不到這個頁籤');
  });

  test('restores books backup without overwriting existing refs or papers', async t => {
    const h = createBooksHarness(t);
    const added = await h.call('POST', '/api/books/add?name=Existing.pdf');
    const existingRid = added.body.rid;

    const restored = await h.call('POST', '/api/books/restore', {
      body: {
        refs: {
          [existingRid]: { title: 'Should Not Overwrite' },
          bNew1: { title: 'Restored Book' },
          '../bad': { title: 'Invalid ID' },
        },
        papers: {
          [existingRid]: { pages: 1 },
          bNew1: { pages: 50 },
        },
        clips: { c1: { name: 'clip' } },
      },
    });
    assert.equal(restored.status, 200);
    assert.deepEqual(restored.body, { added: 1, found: 1 });
    assert.equal(/** @type {any} */ (h.projects.getItem(BOOKS, 'refs', existingRid)).title, 'Existing');
    assert.equal(/** @type {any} */ (h.projects.getItem(BOOKS, 'refs', 'bNew1')).title, 'Restored Book');
    assert.equal(h.restoredClipsCalls.length, 1);
    assert.deepEqual(Object.keys(h.restoredPapersCalls[0][1]), ['bNew1']);
  });

  test('deletes a book by cancelling translation, moving paper dir to trash, and deleting ref', async t => {
    const h = createBooksHarness(t);
    const added = await h.call('POST', '/api/books/add?name=TempBook.pdf');
    const rid = added.body.rid;

    assert.equal(fs.existsSync(h.paperDir(BOOKS, rid)), true);
    assert.equal(h.projects.hasItem(BOOKS, 'refs', rid), true);

    const del = await h.call('DELETE', `/api/books/${rid}`);
    assert.equal(del.status, 200);
    assert.deepEqual(del.body, { ok: true });

    assert.deepEqual(h.cancelled, [[BOOKS, rid]]);
    assert.equal(fs.existsSync(h.paperDir(BOOKS, rid)), false);
    assert.equal(h.projects.hasItem(BOOKS, 'refs', rid), false);

    const trashedEntries = fs.readdirSync(h.trashDir);
    assert.equal(trashedEntries.length, 1);
    assert.match(trashedEntries[0], new RegExp(`^book-${rid}-\\d+$`));

    // Subsequent access returns 404
    const afterDel = await h.call('GET', `/api/books/${rid}/study`);
    assert.equal(afterDel.status, 404);
    assert.equal(afterDel.body.error, '找不到這本書');
  });

  test('returns 404 for unknown book subroute and 400 on body/raw read errors', async t => {
    const h = createBooksHarness(t, {
      readRaw: async () => { throw new Error('檔案太大'); },
    });

    const tooBig = await h.call('POST', '/api/books/add?name=huge.pdf');
    assert.equal(tooBig.status, 400);
    assert.equal(tooBig.body.error, '檔案太大');

    const missing = await h.call('GET', '/api/books/nonexistent/study');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, '找不到這本書');
  });
});
