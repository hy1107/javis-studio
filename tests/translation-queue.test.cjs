const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { createTranslationQueue } = require('../src/server/jobs/translation-queue.cjs');

function page(n) {
  return { pid: 'project', rid: 'paper', n };
}

function setup() {
  const started = [];
  const idle = [];
  const queue = createTranslationQueue(job => new Promise(resolve => {
    started.push({ job, resolve });
  }), job => idle.push(job.rid));
  return { queue, started, idle };
}

test('最多同時翻譯兩頁，指定已排隊的頁面會提前且只執行一次', async () => {
  const { queue, started, idle } = setup();
  for (const n of [1, 2, 3, 4]) queue.enqueue(page(n));
  queue.prioritize(page(4));
  queue.prioritize(page(4));
  assert.equal(started.length, 2);
  started[0].resolve();
  await nextTurn();
  assert.equal(started[2].job.n, 4);
  started[1].resolve();
  await nextTurn();
  assert.equal(started[3].job.n, 3);
  assert.deepEqual(idle, []);
  started[2].resolve();
  started[3].resolve();
  await nextTurn();
  assert.equal(started.length, 4);
  assert.deepEqual(idle, ['paper']);
});

test('正文結束時略過後續自動工作，保留指定頁', async () => {
  const { queue, started, idle } = setup();
  for (const n of [1, 2, 3, 4]) queue.enqueue(page(n));
  queue.prioritize(page(4));
  queue.cancel('project', 'paper', 1);
  assert.ok(started[1].job.cancel);
  started[0].resolve();
  started[1].resolve();
  await nextTurn();
  assert.equal(started[2].job.n, 4);
  started[2].resolve();
  await nextTurn();
  assert.deepEqual(idle, ['paper']);
  assert.equal(started.length, 3);
});

test('取消後立即重啟同一頁，舊工作不重複觸發完成事件', async () => {
  const { queue, started, idle } = setup();
  queue.enqueue(page(1));
  queue.cancel('project', 'paper');
  queue.prioritize(page(1));
  assert.equal(started.length, 2);
  started[1].resolve();
  await nextTurn();
  assert.equal(queue.has('project', 'paper'), false);
  started[0].resolve();
  await nextTurn();
  assert.deepEqual(idle, ['paper']);
});
