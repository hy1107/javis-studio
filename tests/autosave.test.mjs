import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAutosave } from '../web/features/projects/autosave.mjs';

function project(id) {
  return { meta: { id }, tabs: { intro: { id: 'intro', nodes: [] } }, refs: {} };
}

test('切換專案後仍按原順序寫入各自的章節快照', async () => {
  let current = project('first');
  const saved = [];
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const store = {
    async saveTab(pid, tab) {
      await blocked;
      saved.push([pid, tab.nodes.length]);
    },
  };
  const autosave = createAutosave({
    currentProject: () => current, currentStore: () => store, status() {}, onMeta() {},
  });
  autosave.touch('tabs', 'intro');
  const first = autosave.flush();
  current.tabs.intro.nodes.push({ id: 'late' });
  current = project('second');
  current.tabs.intro.nodes.push({ id: 'second-node' });
  autosave.touch('tabs', 'intro');
  const second = autosave.flush();
  assert.ok(autosave.hasPending());
  release();
  await Promise.all([first, second]);
  assert.deepEqual(saved, [['first', 0], ['second', 1]]);
  assert.equal(autosave.hasPending(), false);
});

test('刪除文獻失敗時保留工作，重試成功後才清除', async () => {
  const current = project('retry');
  let attempts = 0;
  const store = {
    async delRef(pid, id) {
      assert.equal(pid, 'retry');
      assert.equal(id, 'old');
      if (++attempts === 1) throw new Error('儲存失敗');
    },
  };
  const autosave = createAutosave({
    currentProject: () => current, currentStore: () => store, status() {}, onMeta() {},
  });
  autosave.touch('dRefs', 'old');
  assert.equal(await autosave.flush(), false);
  assert.ok(autosave.hasPending());
  assert.equal(await autosave.flush(), true);
  assert.equal(attempts, 2);
  assert.equal(autosave.hasPending(), false);
});

test('閱讀器關閉後，同名文獻的筆記仍儲存至各自的專案', async () => {
  let current = project('first');
  const writes = [];
  const store = {
    async saveNotes(pid, rid, highlights) {
      writes.push({ pid, rid, highlights });
    },
  };
  const autosave = createAutosave({
    currentProject: () => current, currentStore: () => store, status() {}, onMeta() {},
  });
  const notes = [{ text: '第一篇' }];
  autosave.saveNotes('paper', notes);
  assert.ok(autosave.hasPending());
  const first = autosave.flush();
  current = project('second');
  notes[0].text = '第二篇';
  autosave.saveNotes('paper', notes);
  await Promise.all([first, autosave.flush()]);
  assert.deepEqual(writes, [
    { pid: 'first', rid: 'paper', highlights: [{ text: '第一篇' }] },
    { pid: 'second', rid: 'paper', highlights: [{ text: '第二篇' }] },
  ]);
});
