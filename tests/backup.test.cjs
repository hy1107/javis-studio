const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createSettings } = require('../src/infrastructure/storage/settings.cjs');
const { createBackupService, writeSnapshot } = require('../src/server/modules/backup/service.cjs');

function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-backup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('切換備份位置後重新備份教學和點子，保留其他偏好設定', t => {
  const root = setup(t);
  fs.writeFileSync(join(root, 'config.json'), JSON.stringify({
    nlmDir: root, extra: '舊版', backup: { dir: root, teachHash: 'one', ideaHash: 'two', last: 42 },
  }));
  const { updateBackup } = createSettings(root);
  updateBackup({ dir: join(root, 'new') });
  const { config } = createSettings(root);
  assert.equal(config.extra, '舊版');
  assert.equal(config.nlmDir, root);
  assert.equal(config.backup.last, 0);
  assert.equal(config.backup.teachHash, undefined);
  assert.equal(config.backup.ideaHash, undefined);
});

test('相同的備份名稱保留不同版本', t => {
  const root = setup(t);
  const first = writeSnapshot(root, '教學 2026-01-01 1200', { version: 1 });
  const second = writeSnapshot(root, '教學 2026-01-01 1200', { version: 2 });
  assert.notEqual(first, second);
  assert.equal(JSON.parse(fs.readFileSync(join(root, first))).version, 1);
  assert.equal(JSON.parse(fs.readFileSync(join(root, second))).version, 2);
});

test('沒有論文專案時也能備份教學，失敗後下次檢查會重試', t => {
  const root = setup(t);
  const settings = createSettings(root);
  const backup = settings.updateBackup({ dir: join(root, 'backup'), enabled: true });
  let runs = 0;
  const service = createBackupService({
    settings: () => backup, save: settings.save, list: () => [],
    purgeTrash() {}, backupIdeas() {}, backupProject() { assert.fail(); },
    backupTeaching() {
      runs++;
      if (runs === 1) throw new Error('磁碟暫時無法使用');
    },
  });
  service.backupIfDue();
  assert.equal(backup.last, 0);
  assert.match(backup.lastError, /磁碟/);
  service.backupIfDue();
  assert.ok(backup.last > 0);
  assert.equal(backup.lastError, '');
  service.backupIfDue();
  assert.equal(runs, 2);
});
