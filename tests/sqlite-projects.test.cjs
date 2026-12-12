const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { openProjects } = require('../src/infrastructure/database/sqlite-projects.cjs');
const { openAndSync, SCHEMA_VERSION } = require('../src/infrastructure/database/project-migration.cjs');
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
  return {
    data,
    files,
    root,
    index: join(data, 'projects.sqlite'),
    open() {
      const store = openProjects(root);
      stores.push(store);
      return store;
    },
  };
}

test('首次匯入與日常啟動分離：套用離線新增與修改，但遺失 JSON 不靜默刪除', t => {
  const { files, open, index } = setup(t);
  const first = open();
  assert.equal(first.status().mode, 'sqlite');
  const r = first.repository;
  assert.deepEqual(r.load('p'), files.load('p'));
  r.saveItem('p', 'refs', 'r', { title: '文獻' });
  r.saveMeta('p', { name: '改名' });
  assert.equal(r.hasItem('p', 'refs', 'r'), true);
  assert.deepEqual(r.load('p'), files.load('p'));
  first.close();

  // 模擬離線編輯：修改 meta、新增 ref，並移除 tabs/first.json
  files.deleteItem('p', 'tabs', 'first');
  files.saveMeta('p', { name: '舊版修改' });
  files.saveItem('p', 'refs', 'offline', { title: '離線新增文獻' });

  const second = open();
  assert.equal(second.status().mode, 'sqlite');
  assert.equal(second.repository.getMeta('p').name, '舊版修改');
  assert.equal(second.repository.getItem('p', 'refs', 'offline').title, '離線新增文獻');
  // 遺失的 JSON 頁籤仍保留於 SQLite，不會靜默刪除
  assert.deepEqual(second.repository.getItem('p', 'tabs', 'first'), { id: 'first', nodes: [{ text: '內容' }] });
  // 顯式透過 repository 刪除才會真正移除
  second.repository.deleteItem('p', 'refs', 'r');
  assert.equal(second.repository.getItem('p', 'refs', 'r'), null);
  second.close();

  const db = new DatabaseSync(index);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  db.close();
});

test('缺少整個子目錄或整個專案資料夾時，可從 SQLite 獨立讀回且不靜默刪除', t => {
  const { root, open } = setup(t);
  const first = open();
  first.repository.saveItem('p', 'refs', 'r1', { title: '重要文獻' });
  first.close();

  // 移除整個 tabs 與 refs 子目錄
  fs.rmSync(join(root, 'p', 'tabs'), { recursive: true, force: true });
  fs.rmSync(join(root, 'p', 'refs'), { recursive: true, force: true });

  const afterSubdirLoss = open();
  assert.equal(afterSubdirLoss.status().mode, 'sqlite');
  assert.equal(afterSubdirLoss.status().warning, '');
  const loaded = afterSubdirLoss.repository.load('p');
  assert.equal(loaded.meta.name, '測試');
  assert.equal(loaded.tabs.first.nodes[0].text, '內容');
  assert.equal(loaded.refs.r1.title, '重要文獻');
  afterSubdirLoss.close();

  // 移除整個 projects 目錄，仍能從 SQLite 獨立讀回並繼續寫入
  fs.rmSync(root, { recursive: true, force: true });
  const standalone = open();
  assert.equal(standalone.status().mode, 'sqlite');
  assert.equal(standalone.repository.list().length, 1);
  assert.equal(standalone.repository.load('p').refs.r1.title, '重要文獻');
  assert.equal(standalone.repository.saveItem('p', 'tabs', 'second', { nodes: [] }), true);
  assert.equal(standalone.repository.hasItem('p', 'tabs', 'second'), true);
});

test('較舊的 JSON 副本衝突時保留 SQLite 較新資料並回報警告', t => {
  const { root, open } = setup(t);
  const first = open();
  first.repository.saveMeta('p', { name: '最新名稱' });
  first.close();

  // 寫入一個修改時間明顯早於上次同步的舊版 meta.json
  const metaPath = join(root, 'p', 'meta.json');
  fs.writeFileSync(metaPath, JSON.stringify({ id: 'p', name: '過期副本' }));
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(metaPath, past, past);

  const second = open();
  assert.equal(second.status().mode, 'sqlite');
  assert.match(second.status().warning, /保留 SQLite 資料/);
  assert.equal(second.repository.getMeta('p').name, '最新名稱');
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
  const withBad = open();
  assert.equal(withBad.status().mode, 'sqlite');
  assert.match(withBad.status().warning, /bad\.json/);
  withBad.close();
  const db = new DatabaseSync(index);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tabs').get().n, 1);
  db.close();
  assert.equal(fs.readFileSync(bad, 'utf8'), '{');
  fs.writeFileSync(index, 'broken');
  const recovered = open();
  assert.equal(recovered.status().mode, 'json');
  assert.deepEqual(recovered.repository.load('p'), files.load('p'));
});

test('檔案寫入失敗回滾 SQL，交易中斷於 COMMIT 前可在重開後補回', t => {
  const { index, open, files, root } = setup(t);
  const store = open();
  const db = new DatabaseSync(index);
  db.exec("CREATE TRIGGER no_reinsert BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT,'不應重建'); END");
  const failure = t.mock.method(fs, 'renameSync', () => { throw new Error('寫入中斷'); });
  assert.throws(() => store.repository.saveMeta('p', { name: '丟棄' }), /寫入中斷/);
  failure.mock.restore();
  assert.deepEqual(store.repository.getMeta('p'), files.getMeta('p'));
  assert.equal(store.status().mode, 'sqlite');
  store.close();

  // 模擬 JSON 已寫出但 SQLite 交易尚未 COMMIT 即中斷
  files.saveItem('p', 'tabs', 'after_crash', { nodes: [{ text: '中斷前寫入' }] });
  const reopened = open();
  assert.equal(reopened.status().mode, 'sqlite');
  assert.equal(reopened.repository.getItem('p', 'tabs', 'after_crash').nodes[0].text, '中斷前寫入');
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  db.close();
  assert.equal(fs.existsSync(join(root, 'p', 'tabs', 'after_crash.json')), true);
});

test('跨版本回復：支援從 user_version=1 升級、PJ_STORAGE=json 來回切換，並拒絕較新版本 DB', t => {
  const { index, open, files, root } = setup(t);

  // 1. 建立舊版 user_version = 1 的 SQLite 資料庫
  const legacyDb = new DatabaseSync(index);
  legacyDb.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, meta TEXT NOT NULL CHECK(json_type(meta) = 'object')) STRICT;
    CREATE TABLE tabs (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, id TEXT NOT NULL, data TEXT NOT NULL CHECK(json_type(data) = 'object'), PRIMARY KEY (project_id, id)) STRICT;
    CREATE TABLE refs (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, id TEXT NOT NULL, data TEXT NOT NULL CHECK(json_type(data) = 'object'), PRIMARY KEY (project_id, id)) STRICT;
    PRAGMA user_version = 1;
  `);
  legacyDb.prepare('INSERT INTO projects VALUES (?, ?)').run('p', JSON.stringify({ id: 'p', name: '測試' }));
  legacyDb.prepare('INSERT INTO tabs VALUES (?, ?, ?)').run('p', 'first', JSON.stringify({ id: 'first', nodes: [{ text: '內容' }] }));
  legacyDb.close();

  const upgraded = open();
  assert.equal(upgraded.status().mode, 'sqlite');
  assert.equal(upgraded.repository.getMeta('p').name, '測試');
  upgraded.close();

  // 2. 切換到 PJ_STORAGE=json 寫入變更，再切回 SQLite
  const prevStorage = process.env.PJ_STORAGE;
  process.env.PJ_STORAGE = 'json';
  try {
    const jsonOnly = open();
    assert.equal(jsonOnly.status().mode, 'json');
    jsonOnly.repository.saveMeta('p', { name: '退回 JSON 編輯' });
    jsonOnly.repository.saveItem('p', 'refs', 'r_json', { title: 'JSON 模式新增' });
    jsonOnly.close();
  } finally {
    if (prevStorage === undefined) delete process.env.PJ_STORAGE;
    else process.env.PJ_STORAGE = prevStorage;
  }

  const backToSqlite = open();
  assert.equal(backToSqlite.status().mode, 'sqlite');
  assert.equal(backToSqlite.repository.getMeta('p').name, '退回 JSON 編輯');
  assert.equal(backToSqlite.repository.getItem('p', 'refs', 'r_json').title, 'JSON 模式新增');
  backToSqlite.close();

  // 3. 遇到未來版本（user_version = 99）時不改動 DB，安全切回 JSON
  const futureDb = new DatabaseSync(index);
  futureDb.exec('PRAGMA user_version = 99');
  futureDb.close();

  const downgraded = open();
  assert.equal(downgraded.status().mode, 'json');
  assert.match(downgraded.status().warning, /資料庫版本較新/);
  assert.equal(downgraded.repository.getMeta('p').name, '退回 JSON 編輯');

  const checkDb = new DatabaseSync(index);
  assert.equal(checkDb.prepare('PRAGMA user_version').get().user_version, 99);
  checkDb.close();
  assert.equal(openAndSync.length, 2);
  assert.equal(files.exists('p'), true);
  assert.equal(fs.existsSync(root), true);
});
