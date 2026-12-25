'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');

const { createProjectRepository } = require('../src/infrastructure/storage/project-repository.ts');
const { openProjects } = require('../src/infrastructure/database/sqlite-projects.ts');
const { createPaperDiscard, stripRefFromTab } = require('../src/server/modules/papers/discard.ts');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'pj-discard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seed(projects, root) {
  projects.saveMeta('p1', { name: 'LLM_REC' });
  projects.saveItem('p1', 'refs', 'r1', { key: 'bao2023tallrec', title: 'TALLRec' });
  projects.saveItem('p1', 'refs', 'r2', { key: 'other', title: 'Other' });
  projects.saveItem('p1', 'tabs', 't1', {
    name: 'A',
    nodes: [{ id: 'n1', refs: ['r1', 'r2'] }, { id: 'n2', refs: ['r2'] }],
    edges: [{ id: 'e1', refs: ['r1'] }],
  });
  projects.saveItem('p1', 'tabs', 't2', { name: 'B', nodes: [{ id: 'n3', refs: ['r2'] }], edges: [] });
  const paper = path.join(root, 'p1', 'papers', 'r1');
  fs.mkdirSync(paper, { recursive: true });
  fs.writeFileSync(path.join(paper, 'paper.pdf'), 'pdf');
  return paper;
}

function makeTrash(root, trash) {
  return (pid, rid) => {
    const dir = path.join(root, pid, 'papers', rid);
    if (!fs.existsSync(dir)) return null;
    fs.mkdirSync(trash, { recursive: true });
    const dest = path.join(trash, `paper-${pid}-${rid}-1`);
    fs.renameSync(dir, dest);
    return () => fs.renameSync(dest, dir);
  };
}

describe('刪除論文', () => {
  test('stripRefFromTab 只拿掉指定論文', () => {
    const out = stripRefFromTab({ nodes: [{ refs: ['a', 'b'] }], edges: [{ refs: ['a'] }] }, 'a');
    assert.equal(out.removed, 2);
    assert.deepEqual(out.tab.nodes[0].refs, ['b']);
    assert.deepEqual(out.tab.edges[0].refs, []);
    assert.equal(stripRefFromTab({ nodes: [{ refs: ['b'] }], edges: [] }, 'a'), null);
  });

  test('拿掉畫布引用、刪掉文獻、PDF 移進垃圾桶（SQLite）', t => {
    // Windows 上要先關資料庫才能刪暫存資料夾
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'pj-discard-'));
    const root = path.join(dir, 'projects');
    const storage = openProjects(root);
    t.after(() => {
      storage.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const projects = storage.repository;
    const paper = seed(projects, root);
    const discard = createPaperDiscard({ projects, trashPaperDir: makeTrash(root, path.join(dir, 'trash')) });

    assert.deepEqual(discard('p1', 'r1'), { unlinked: 2 });
    assert.equal(projects.getItem('p1', 'refs', 'r1'), null);
    assert.ok(projects.getItem('p1', 'refs', 'r2'));
    const t1 = projects.getItem('p1', 'tabs', 't1');
    assert.deepEqual(t1.nodes.map(n => n.refs), [['r2'], ['r2']]);
    assert.deepEqual(t1.edges[0].refs, []);
    assert.equal(fs.existsSync(paper), false);
    assert.equal(fs.readdirSync(path.join(dir, 'trash')).length, 1);
  });

  test('中途失敗時全部還原', t => {
    const dir = makeTempDir(t);
    const root = path.join(dir, 'projects');
    const projects = createProjectRepository(root);
    const paper = seed(projects, root);
    const before = projects.getItem('p1', 'tabs', 't1');
    const failing = {
      ...projects,
      items: projects.items,
      getItem: projects.getItem,
      saveItem: projects.saveItem,
      deleteItem: () => { throw new Error('磁碟錯誤'); },
    };
    const discard = createPaperDiscard({ projects: failing, trashPaperDir: makeTrash(root, path.join(dir, 'trash')) });

    assert.throws(() => discard('p1', 'r1'), /磁碟錯誤/);
    assert.ok(projects.getItem('p1', 'refs', 'r1'));
    assert.deepEqual(projects.getItem('p1', 'tabs', 't1'), before);
    assert.equal(fs.existsSync(path.join(paper, 'paper.pdf')), true);
  });

  test('HTTP POST /api/projects/:pid/papers/:rid/discard 同步清理畫布引用並移入垃圾桶', async t => {
    const { Readable } = require('node:stream');
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'pj-discard-http-'));
    const prevData = process.env.PJ_DATA;
    const prevConf = process.env.PJ_CONF;
    process.env.PJ_DATA = dir;
    process.env.PJ_CONF = dir;
    const { createServerApp } = require('../main.ts');
    const app = createServerApp();
    const storage = app.initializeStorage();
    t.after(() => {
      storage.close();
      if (prevData === undefined) delete process.env.PJ_DATA;
      else process.env.PJ_DATA = prevData;
      if (prevConf === undefined) delete process.env.PJ_CONF;
      else process.env.PJ_CONF = prevConf;
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const reqJson = async (method, url, body) => {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      Object.assign(req, { url, method, headers: { host: '127.0.0.1:8765' } });
      let status = 200;
      let raw = '';
      await app.handle(req, {
        writeHead(code) { status = code; },
        end(bytes) { raw = bytes ? String(bytes) : ''; },
      });
      return { status, json: raw ? JSON.parse(raw) : null };
    };

    await reqJson('PUT', '/api/projects/p1/meta', { name: 'HTTP 測試', tabs: [{ id: 't1', name: 'A' }] });
    await reqJson('PUT', '/api/projects/p1/refs/r1', { key: 'k1', title: 'Paper 1' });
    await reqJson('PUT', '/api/projects/p1/tabs/t1', { name: 'A', nodes: [{ id: 'n1', refs: ['r1'] }], edges: [] });
    const paperDir = path.join(dir, 'projects', 'p1', 'papers', 'r1');
    fs.mkdirSync(paperDir, { recursive: true });
    fs.writeFileSync(path.join(paperDir, 'original.pdf'), '%PDF-1.4');

    const res = await reqJson('POST', '/api/projects/p1/papers/r1/discard');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: true, unlinked: 1 });
    assert.equal(fs.existsSync(paperDir), false);
    assert.equal(fs.readdirSync(path.join(dir, 'trash')).length, 1);

    const bad = await reqJson('POST', '/api/projects/p1/papers/bad..id/discard');
    assert.equal(bad.status, 404);
  });
});
