import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, order, snapshot } from '../web/features/canvas/model.mjs';

test('排序優先遵守連線，相同依賴按區塊和位置排列', () => {
  const tab = {
    frames: [{ x: 500, y: 0, w: 600, h: 300 }],
    nodes: [
      { id: 'outside', x: 10, y: 0 },
      { id: 'source', x: 900, y: 120 },
      { id: 'target', x: 600, y: 0 },
      { id: 'middle', x: 800, y: 120 },
    ],
    edges: [{ from: 'source', to: 'target' }, { from: 'missing', to: 'middle' }],
  };
  assert.deepEqual(order(tab), ['middle', 'source', 'target', 'outside']);
});

test('有循環的匯入圖仍可列出全部節點', () => {
  const nodes = ['b', 'a', 'c'].map((id, x) => ({ id, x, y: 0 }));
  const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }];
  assert.deepEqual(order({ nodes, edges }), ['c', 'b', 'a']);
});

test('各頁籤保留最近 60 次操作，復原只更新畫布資料', () => {
  const history = createHistory();
  const tab = { nodes: [], edges: [], goal: '研究目標' };
  history.push('b', snapshot(tab));
  for (let i = 0; i < 61; i++) {
    tab.nodes = [{ id: i }];
    history.push('a', snapshot(tab));
  }
  tab.goal = '新的研究目標';
  for (let i = 60; i > 0; i--) {
    assert.ok(history.undo('a', tab));
    assert.equal(tab.nodes[0].id, i);
  }
  assert.equal(history.has('a'), false);
  assert.equal(tab.goal, '新的研究目標');
  assert.ok(history.undo('b', tab));
  assert.deepEqual(tab.nodes, []);
  assert.deepEqual(tab.notes, []);
});
