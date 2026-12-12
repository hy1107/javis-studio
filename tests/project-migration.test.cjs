const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { verifyProjectMigration } = require('../src/infrastructure/database/project-migration.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-sqlite-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const id of ['first', 'second']) {
    fs.mkdirSync(join(root, id, 'tabs'), { recursive: true });
    fs.writeFileSync(join(root, id, 'meta.json'), JSON.stringify({ name: id, custom: { field: '舊欄位' } }));
    fs.writeFileSync(join(root, id, 'tabs/t1.json'), JSON.stringify({ nodes: [{ title: id }], edges: [] }));
  }
  return root;
}

test('SQLite 演練支援跨專案重複 ID、缺少 refs 以及舊格式，可重跑且不寫入來源', t => {
  const root = fixture(t);
  fs.mkdirSync(join(root, 'first/refs'));
  fs.writeFileSync(join(root, 'first/refs/r.json'), '{"title":"中文文獻"}');
  fs.writeFileSync(join(root, 'first/refs/.tmp-copy.json'), '{');
  const original = fs.readdirSync(root, { recursive: true });
  const expected = { projects: 2, tabs: 2, refs: 1 };
  assert.deepEqual(verifyProjectMigration(root), expected);
  assert.deepEqual(verifyProjectMigration(root), expected);
  assert.deepEqual(fs.readdirSync(root, { recursive: true }), original);
  assert.equal(fs.readFileSync(join(root, 'first/refs/r.json'), 'utf8'), '{"title":"中文文獻"}');
});

test('演練遇到損壞的章節會明確指出檔名，修復後可重試', t => {
  const root = fixture(t);
  const file = join(root, 'second/tabs/incomplete.json');
  fs.writeFileSync(file, '{');
  assert.throws(() => verifyProjectMigration(root), /incomplete\.json/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
  fs.writeFileSync(file, '{}');
  assert.equal(verifyProjectMigration(root).tabs, 3);
});
