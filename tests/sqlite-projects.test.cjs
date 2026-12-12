const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { openProjects } = require('../src/infrastructure/database/sqlite-projects.cjs');
const { createProjectRepository } = require('../src/infrastructure/storage/project-repository.cjs');

function setup(t) {
  const data = fs.mkdtempSync(join(tmpdir(), 'javis-index-'));
  const root = join(data, 'projects');
  const files = createProjectRepository(root);
  files.saveMeta('p', { name: '測試' });
  files.saveItem('p', 'tabs', 'first', { nodes: [{ text: '內容' }] });
  const stores = [];
  t.after(() => {
    for (const store of stores) store.close();
    fs.rmSync(data, { recursive: true, force: true });
  });
  return { files, root, index: join(data, 'projects.sqlite'), open() {
    const store = openProjects(root);
    stores.push(store);
    return store;
  } };
}

test('SQLite 與舊版雙向相容，重開時套用離線編輯及刪除', t => {
  const { files, open } = setup(t);
  const first = open();
  assert.equal(first.status().mode, 'sqlite');
  const r = first.repository;
  assert.deepEqual(r.load('p'), files.load('p'));
  r.saveItem('p', 'refs', 'r', { title: '文獻' });
  r.saveMeta('p', { name: '改名' });
  assert.equal(r.hasItem('p', 'refs', 'r'), true);
  assert.deepEqual(r.load('p'), files.load('p'));
  first.close();
  files.deleteItem('p', 'tabs', 'first');
  files.saveMeta('p', { name: '舊版修改' });
  const second = open();
  assert.equal(second.status().mode, 'sqlite');
  assert.deepEqual(second.repository.load('p'), files.load('p'));
  second.repository.deleteItem('p', 'refs', 'r');
  assert.equal(second.repository.getItem('p', 'refs', 'r'), null);
  assert.deepEqual(second.repository.load('p'), files.load('p'));
});

test('索引寫入遭拒後切回 JSON，重新啟動時補回變更', t => {
  const { index, open, files } = setup(t);
  const first = open();
  const db = new DatabaseSync(index);
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON refs BEGIN SELECT RAISE(ABORT,'故障測試'); END");
  first.repository.saveItem('p', 'refs', 'r', { title: '仍然保存' });
  assert.match(first.status().warning, /故障測試/);
  assert.deepEqual(first.repository.load('p'), files.load('p'));
  db.exec('DROP TRIGGER fail');
  db.close();
  const second = open();
  assert.equal(second.status().mode, 'sqlite');
  assert.equal(second.repository.getItem('p', 'refs', 'r').title, '仍然保存');
});

test('損壞來源不覆寫原有索引，損壞索引也不影響 JSON', t => {
  const { root, index, open, files } = setup(t);
  open().close();
  const bad = join(root, 'p/tabs/bad.json');
  fs.writeFileSync(bad, '{');
  assert.match(open().status().warning, /bad.json/);
  const db = new DatabaseSync(index);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tabs').get().n, 1);
  db.close();
  assert.equal(fs.readFileSync(bad, 'utf8'), '{');
  fs.writeFileSync(index, 'broken');
  const recovered = open();
  assert.equal(recovered.status().mode, 'json');
  assert.deepEqual(recovered.repository.load('p'), files.load('p'));
});

test('檔案寫入失敗回滾 SQL，重開保留既有資料列', t => {
  const { index, open, files } = setup(t);
  const store = open();
  const db = new DatabaseSync(index);
  db.exec("CREATE TRIGGER no_reinsert BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT,'不應重建'); END");
  const failure = t.mock.method(fs, 'renameSync', () => { throw new Error('寫入中斷'); });
  assert.throws(() => store.repository.saveMeta('p', {name: '丟棄'}), /寫入中斷/);
  failure.mock.restore();
  assert.deepEqual(store.repository.getMeta('p'), files.getMeta('p'));
  assert.equal(store.status().mode, 'sqlite');
  store.close();
  assert.equal(open().status().mode, 'sqlite');
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  db.close();
});

test('來源資料夾消失不清空 SQLite', t => {
  const { index, open, root } = setup(t);
  open().close();
  fs.renameSync(join(root, 'p'), join(root, '..', 'offline'));
  assert.match(open().status().warning, /保留原資料庫/);
  const db = new DatabaseSync(index);
  assert.equal(db.prepare('SELECT count(*) AS n FROM projects').get().n, 1);
  db.close();
});
