'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createSkillsHandler } = require('../src/server/modules/skills/routes.ts');
const { createNlmHandler, docxBuild, blocksText } = require('../src/server/modules/nlm/routes.ts');
const { createBackupRoutes } = require('../src/server/modules/backup/routes.ts');
const { createProjectRepository } = require('../src/infrastructure/storage/project-repository.ts');
const { writeJSON } = require('../src/infrastructure/storage/json-files.ts');

function makeRes() {
  let code = 0;
  let payload;
  const res = {
    writeHead(status) { code = status; },
    end(buf) { payload = JSON.parse(String(buf)); },
  };
  return { res, get status() { return code; }, get body() { return payload; } };
}

function sendJSON(res, obj, code = 200) {
  res.writeHead(code);
  res.end(JSON.stringify(obj));
}

function err(res, code, msg) {
  sendJSON(res, { error: msg }, code);
}

test('skills handler: 建立、列出（依 updatedAt 降序）、驗證與刪除', async t => {
  const dataDir = fs.mkdtempSync(join(tmpdir(), 'javis-skills-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  let reqBody = {};
  const handleSkills = createSkillsHandler({
    dataDir,
    readBody: async () => reqBody,
    sendJSON,
    err,
  });

  assert.equal(await handleSkills({}, makeRes().res, ['api', 'other'], 'GET'), false);

  // 驗證空名稱/空內容/過長內容
  reqBody = { name: '', content: 'hello' };
  const bad1 = makeRes();
  assert.equal(await handleSkills({}, bad1.res, ['api', 'skills', 's1'], 'PUT'), true);
  assert.equal(bad1.status, 400);

  reqBody = { name: '長文', content: 'a'.repeat(200001) };
  const bad2 = makeRes();
  await handleSkills({}, bad2.res, ['api', 'skills', 's1'], 'PUT');
  assert.equal(bad2.status, 400);

  // 正常新增兩筆並列出
  reqBody = { name: '風格一', content: '規則 A' };
  const put1 = makeRes();
  await handleSkills({}, put1.res, ['api', 'skills', 's1'], 'PUT');
  assert.equal(put1.status, 200);

  reqBody = { name: '風格二', content: '規則 B' };
  await handleSkills({}, makeRes().res, ['api', 'skills', 's2'], 'PUT');

  const list = makeRes();
  await handleSkills({}, list.res, ['api', 'skills'], 'GET');
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 2);

  // 刪除 s1
  const del = makeRes();
  await handleSkills({}, del.res, ['api', 'skills', 's1'], 'DELETE');
  assert.equal(del.status, 200);

  const afterDel = makeRes();
  await handleSkills({}, afterDel.res, ['api', 'skills'], 'GET');
  assert.equal(afterDel.body.length, 1);
  assert.equal(afterDel.body[0].id, 's2');
});

test('nlm handler: 匯出專案、點子與課程之純文字與 docx 素材包，支援資料夾設定與重設', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-nlm-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const projDir = join(root, 'projects');
  const projects = createProjectRepository(projDir);
  projects.saveMeta('p1', { name: '測試專案', topic: '資料一致性', tabs: [{ id: 't1', sec: '1', name: '方法' }] });
  projects.saveItem('p1', 'tabs', 't1', { goal: '說明流程', nodes: [{ type: 'model', title: 'SQLite', desc: '主資料庫', refs: ['r1'] }] });
  projects.saveItem('p1', 'refs', 'r1', { key: 'doe2026', title: '一致性研究', authors: 'Jane Doe', year: '2026', venue: 'ICSE' });
  const paperPath = join(projDir, 'p1', 'papers', 'r1');
  fs.mkdirSync(paperPath, { recursive: true });
  fs.writeFileSync(join(paperPath, 'original.pdf'), '%PDF-1.4\n');
  writeJSON(join(paperPath, 'paper.json'), { refTitle: '一致性研究', pages: 1 });
  writeJSON(join(paperPath, 'notes.json'), { highlights: [{ page: 1, text: '關鍵句子', note: '很實用' }] });

  const ideasFile = join(root, 'ideas.json');
  writeJSON(ideasFile, { ideas: [{ id: 'i1', title: '新點子', desc: '初步構想', rq: { q: '如何加速？' } }] });

  const teachFile = join(root, 'teaching.json');
  writeJSON(teachFile, {
    schools: [{ id: 'sc1', name: '國立大學' }],
    terms: [{ id: 'tm1', name: '115-1' }],
    courses: [{ id: 'c1', name: '資料結構', school: 'sc1', term: 'tm1', weeks: { 1: { topic: '導論' } }, mats: [] }],
  });

  const conf = {};
  let saveCount = 0;
  let openedDir = '';
  let reqBody = {};
  const outRoot = join(root, 'downloads');
  const handleNlm = createNlmHandler({
    conf,
    saveConf: () => { saveCount++; },
    defaultDownloadsDir: () => outRoot,
    booksId: 'books',
    projects,
    paperDir: (pid, rid) => join(projDir, pid, 'papers', rid),
    readPaper: (pid, rid) => fs.existsSync(join(projDir, pid, 'papers', rid, 'paper.json'))
      ? JSON.parse(fs.readFileSync(join(projDir, pid, 'papers', rid, 'paper.json'), 'utf8'))
      : null,
    teachFile: () => teachFile,
    ideasFile: () => ideasFile,
    tfileOf: () => null,
    readBody: async () => reqBody,
    sendJSON,
    err,
    isDesktop: true,
    chooseDirectory: async () => ({ canceled: false, filePaths: [join(root, 'custom-nlm')] }),
    openPath: async dir => { openedDir = dir; },
  });

  // GET /api/nlm
  const info = makeRes();
  assert.equal(await handleNlm({}, info.res, ['api', 'nlm'], 'GET'), true);
  assert.equal(info.body.custom, false);
  assert.equal(info.body.desk, true);

  // POST /api/nlm/choose & reset
  fs.mkdirSync(join(root, 'custom-nlm'), { recursive: true });
  const chosen = makeRes();
  await handleNlm({}, chosen.res, ['api', 'nlm', 'choose'], 'POST');
  assert.equal(chosen.body.custom, true);
  assert.equal(saveCount, 1);

  const reset = makeRes();
  await handleNlm({}, reset.res, ['api', 'nlm', 'reset'], 'POST');
  assert.equal(reset.body.custom, false);
  assert.equal(saveCount, 2);

  // POST /api/nlm/text (idea)
  reqBody = { kind: 'idea', iid: 'i1' };
  const ideaText = makeRes();
  await handleNlm({}, ideaText.res, ['api', 'nlm', 'text'], 'POST');
  assert.equal(ideaText.status, 200);
  assert.match(ideaText.body.text, /論文點子：新點子/);
  assert.match(ideaText.body.text, /如何加速？/);

  // POST /api/nlm/export (project with PDF + docx)
  reqBody = { kind: 'project', pid: 'p1', rids: ['r1'] };
  const exported = makeRes();
  await handleNlm({}, exported.res, ['api', 'nlm', 'export'], 'POST');
  assert.equal(exported.status, 200);
  assert.equal(exported.body.files.length, 3);
  assert.equal(openedDir, exported.body.dir);
  for (const fn of exported.body.files) {
    assert.equal(fs.existsSync(join(exported.body.dir, fn)), true);
  }

  // POST /api/nlm/text (course)
  reqBody = { kind: 'course', cid: 'c1' };
  const courseText = makeRes();
  await handleNlm({}, courseText.res, ['api', 'nlm', 'text'], 'POST');
  assert.equal(courseText.status, 200);
  assert.match(courseText.body.text, /資料結構：課程教材與參考資料/);

  // sanity check exported helpers
  assert.equal(docxBuild([{ s: 'h1', t: '標題' }]).readUInt32LE(0), 0x04034b50);
  assert.match(blocksText([{ s: 'h2', t: '章節' }, { s: 'li', t: '項目' }, { s: 'q', t: '引文' }]), /## 章節/);

  // 邊界錯誤：不存在的專案／點子／課程與未知類型
  for (const body of [
    { kind: 'project', pid: 'missing' },
    { kind: 'idea', iid: 'missing' },
    { kind: 'course', cid: 'missing' },
    { kind: 'unknown' },
  ]) {
    reqBody = body;
    const r = makeRes();
    await handleNlm({}, r.res, ['api', 'nlm', 'text'], 'POST');
    assert.equal(r.status, 400);
    assert.ok(r.body.error);
  }

  // 未命中的子路徑回 false
  const unmatched = makeRes();
  assert.equal(await handleNlm({}, unmatched.res, ['api', 'other'], 'GET'), false);
});

test('backup routes: status、choose、set、now、history、file 與 reveal', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-bk-routes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const bkState = { dir: join(root, 'backups'), enabled: true, last: 0, lastError: '' };
  let makeCalls = 0;
  let revealed = '';
  let reqBody = {};
  const handleBackup = createBackupRoutes({
    bk: () => bkState,
    saveConf: () => {},
    updateBackup: body => { Object.assign(bkState, body); return bkState; },
    backupStatus: () => ({ ...bkState }),
    makeBackup: opts => { makeCalls++; return { opts }; },
    projectHistory: pid => [{ pid, file: 'demo.json' }],
    readBackupFile: (pid, file) => (pid === 'p1' && file === 'demo.json' ? { ok: true } : null),
    projectFolder: (_root, pid) => (pid === 'p1' ? 'Proj1' : null),
    projects: { getMeta: () => ({ name: 'Proj1' }) },
    suggestBackupDir: () => ({ dir: join(root, 'suggested'), kind: 'documents' }),
    readBody: async () => reqBody,
    sendJSON,
    err,
    chooseDirectory: async () => ({ canceled: false, filePaths: [join(root, 'picked')] }),
    openPath: dir => { revealed = dir; },
  });

  const statusRes = makeRes();
  assert.equal(await handleBackup({}, statusRes.res, ['api', 'backup'], 'GET'), true);
  assert.equal(statusRes.body.enabled, true);

  const chooseRes = makeRes();
  await handleBackup({}, chooseRes.res, ['api', 'backup', 'choose'], 'POST');
  assert.equal(chooseRes.body.path, join(root, 'picked'));

  reqBody = { dir: join(root, 'new-bk'), enabled: true };
  const setRes = makeRes();
  await handleBackup({}, setRes.res, ['api', 'backup', 'set'], 'POST');
  assert.equal(setRes.status, 200);
  assert.equal(makeCalls, 1);

  reqBody = { pid: 'p1' };
  const nowRes = makeRes();
  await handleBackup({}, nowRes.res, ['api', 'backup', 'now'], 'POST');
  assert.equal(nowRes.status, 200);
  assert.deepEqual(nowRes.body.made, { opts: { only: 'p1', force: true } });

  const histRes = makeRes();
  await handleBackup({}, histRes.res, ['api', 'backup', 'history', 'p1'], 'GET');
  assert.equal(histRes.body[0].file, 'demo.json');

  const fileOk = makeRes();
  await handleBackup({}, fileOk.res, ['api', 'backup', 'file', 'p1', 'demo.json'], 'GET');
  assert.equal(fileOk.status, 200);
  assert.equal(fileOk.body.ok, true);

  const fileMissing = makeRes();
  await handleBackup({}, fileMissing.res, ['api', 'backup', 'file', 'p1', 'missing.json'], 'GET');
  assert.equal(fileMissing.status, 404);

  reqBody = { pid: 'p1' };
  const revealRes = makeRes();
  await handleBackup({}, revealRes.res, ['api', 'backup', 'reveal'], 'POST');
  assert.equal(revealRes.status, 200);
  assert.equal(revealed, join(root, 'new-bk', 'Proj1'));
});
