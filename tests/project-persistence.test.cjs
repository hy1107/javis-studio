const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Readable } = require('node:stream');

const root = mkdtempSync(join(tmpdir(), 'javis-projects-'));
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PJ_DATA = join(root, 'data');
process.env.PJ_CONF = root;
const { handle } = require('../main.cjs');

async function request(method, url, body, expectedStatus = 200) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req, { method, url, headers: {} });
  let status;
  let result;
  await handle(req, {
    writeHead(code) { status = code; },
    end(buffer) { result = JSON.parse(buffer.toString()); },
  });
  assert.equal(status, expectedStatus, method + ' ' + url);
  return result;
}

test('專案、章節與文獻寫入後可讀回，刪除章節保留文獻', async () => {
  const url = '/api/projects/demo';
  const meta = { id: 'demo', name: '研究計畫' };
  const tab = { id: 'method', nodes: [{ id: 'model', refs: ['paper'] }], edges: [] };
  const ref = { id: 'paper', title: '測試文獻' };

  await request('PUT', url + '/meta', meta);
  await request('PUT', url + '/tabs/method', tab);
  await request('PUT', url + '/refs/paper', ref);
  const savedTab = join(process.env.PJ_DATA, 'projects/demo/tabs/method.json');
  assert.deepEqual(JSON.parse(readFileSync(savedTab, 'utf8')), tab);
  assert.deepEqual(await request('GET', url), {
    meta, tabs: { method: tab }, refs: { paper: ref },
  });

  await request('DELETE', url + '/tabs/method');
  assert.deepEqual(await request('GET', url), {
    meta, tabs: {}, refs: { paper: ref },
  });
});

test('不存在的專案無法新增章節或文獻', async () => {
  await request('PUT', '/api/projects/missing/tabs/a', {}, 404);
  await request('PUT', '/api/projects/missing/refs/b', {}, 404);
  await request('GET', '/api/projects/missing', undefined, 404);
});

test('舊專案缺少文獻目錄時仍可讀取，略過暫存檔與損壞的章節', async () => {
  const directory = join(process.env.PJ_DATA, 'projects/legacy');
  mkdirSync(join(directory, 'tabs'), { recursive: true });
  const meta = { name: '舊專案', custom: { version: 1 } };
  const tab = { nodes: [], edges: [] };
  writeFileSync(join(directory, 'meta.json'), JSON.stringify(meta));
  writeFileSync(join(directory, 'tabs/first.json'), JSON.stringify(tab));
  writeFileSync(join(directory, 'tabs/.tmp-copy.json'), '{}');
  writeFileSync(join(directory, 'tabs/broken.json'), '{');

  const projects = await request('GET', '/api/projects');
  assert.deepEqual(projects.find(project => project.id === 'legacy'), { ...meta, id: 'legacy' });
  assert.deepEqual(await request('GET', '/api/projects/legacy'), {
    meta, tabs: { first: tab }, refs: {},
  });
});

test('還原專案時保留同 ID 的新專案', async () => {
  const url = '/api/projects/reused';
  await request('PUT', url + '/meta', { name: '舊版' });
  await request('PUT', url + '/refs/source', { title: '已存文獻' });
  await request('DELETE', url);
  await request('GET', url, undefined, 404);
  const trash = await request('GET', '/api/trash');
  const entry = trash.find(item => item.pid === 'reused');
  assert.ok(entry);
  await request('PUT', url + '/meta', { name: '新版' });
  const restored = await request('POST', '/api/trash/' + entry.id + '/restore');
  assert.notEqual(restored.pid, 'reused');
  const project = await request('GET', '/api/projects/' + restored.pid);
  assert.equal(project.meta.name, '舊版');
  assert.equal(project.refs.source.title, '已存文獻');
  assert.equal((await request('GET', url)).meta.name, '新版');
});
