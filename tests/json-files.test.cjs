const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { writeJSON } = require('../src/infrastructure/storage/json-files.cjs');

test('替換檔案失敗時清除暫存檔並保留原目錄', t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-json-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = join(root, 'meta.json');
  fs.mkdirSync(target);
  assert.throws(() => writeJSON(target, { name: '測試' }), { syscall: 'rename' });
  assert.deepEqual(fs.readdirSync(root), ['meta.json']);
  assert.ok(fs.statSync(target).isDirectory());
});
