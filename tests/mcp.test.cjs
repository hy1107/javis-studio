'use strict';
// MCP 伺服器端對端：啟動本機伺服器（node main.ts）＋ 用 stdio 跟 mcp/javis-mcp.cjs 對話
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const http = require('node:http');

const ROOT = join(__dirname, '..');
const root = mkdtempSync(join(tmpdir(), 'javis-mcp-'));
const PORT = 18000 + Math.floor(Math.random() * 900);
let server;
let mcp;
let nextId = 1;
const pending = new Map();
const events = [];

function rpc(method, params) {
  const id = nextId++;
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => reject(new Error('timeout ' + method)), 15000);
  });
}
async function callTool(name, args = {}) {
  const r = await rpc('tools/call', { name, arguments: args });
  const text = r.result.content[0].text;
  return { isError: r.result.isError, text, json: r.result.isError ? null : JSON.parse(text) };
}

before(async () => {
  server = spawn(process.execPath, ['main.ts', String(PORT)], {
    cwd: ROOT, env: { ...process.env, PJ_DATA: join(root, 'data'), PJ_CONF: root }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => { if (String(d).includes('http://127.0.0.1')) resolve(); });
    server.on('exit', c => reject(new Error('server exit ' + c)));
  });
  // 模擬開著的畫面：訂閱變更通知
  http.get({ host: '127.0.0.1', port: PORT, path: '/api/changes' }, res => {
    res.on('error', () => {}); // 測試結束關掉伺服器時連線會中斷
    res.setEncoding('utf8');
    res.on('data', s => { for (const m of s.matchAll(/^data: (.+)$/gm)) events.push(JSON.parse(m[1])); });
  }).on('error', () => {});
  mcp = spawn(process.execPath, ['mcp/javis-mcp.cjs'], { cwd: ROOT, env: { ...process.env, JAVIS_PORT: String(PORT) }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', s => {
    buf += s;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    }
  });
});

after(async () => {
  const exited = p => (p && p.exitCode === null ? new Promise(r => p.once('exit', r)) : Promise.resolve());
  const waits = [exited(mcp), exited(server)];
  mcp?.kill();
  server?.kill();
  await Promise.all(waits); // Windows：程序結束、檔案關閉後才刪得掉
  try { rmSync(root, { recursive: true, force: true }); } catch { /* 暫存檔留給系統清 */ }
});

test('initialize 與 tools/list', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(init.result.serverInfo.name, 'javis-studio');
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(init.result.capabilities.tools);
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const list = await rpc('tools/list', {});
  const names = list.result.tools.map(t => t.name);
  assert.ok(names.includes('javis_overview'));
  assert.ok(names.includes('javis_add_event'));
  for (const t of list.result.tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.ok(t.description.length > 10, t.name);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
  }
  const old = await rpc('initialize', { protocolVersion: '1999-01-01', capabilities: {} });
  assert.equal(old.result.protocolVersion, '2025-06-18');
  const none = await rpc('resources/list', {});
  assert.equal(none.error.code, -32601);
});

test('透過 MCP 新增行程、點子、待改，畫面收到通知', async () => {
  const ov = await callTool('javis_overview');
  assert.equal(ov.isError, false);
  const today = ov.json.today;

  const ev = await callTool('javis_add_event', { kind: 'meet', title: '指導教授會議', date: today, start: '15:00', end: '16:00', mode: 'online' });
  assert.equal(ev.isError, false, ev.text);
  const week = await callTool('javis_week_schedule', {});
  const item = week.json.items.find(x => x.eventId === ev.json.event.id);
  assert.equal(item.where, '線上');

  const bad = await callTool('javis_add_event', { title: 'x', date: '明天' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /YYYY-MM-DD/);

  const idea = await callTool('javis_add_idea', { title: '跨語言推薦', tags: ['NLP'] });
  assert.equal(idea.isError, false);
  const found = await callTool('javis_search', { query: '跨語言' });
  assert.equal(found.json.ideas[0].title, '跨語言推薦');

  const noWeek = await callTool('javis_update_course_week', { courseId: 'c1' });
  assert.equal(noWeek.isError, true);

  const unknown = await rpc('tools/call', { name: 'nope', arguments: {} });
  assert.equal(unknown.error.code, -32602);

  await new Promise(r => setTimeout(r, 100));
  assert.deepEqual([...new Set(events.filter(e => e.by === 'agent').map(e => e.key))].sort(), ['ideas', 'teaching']);
});

test('App 沒開時回清楚的錯誤（測試環境不自動開 App）', async () => {
  const child = spawn(process.execPath, ['-e', `
    process.env.JAVIS_PORT='1';
    const m=require(${JSON.stringify(join(ROOT, 'mcp/javis-mcp.cjs'))});
    m.tools.find(t=>t.name==='javis_overview').run({}).then(()=>console.log('OK'),e=>console.log('ERR '+e.message));
  `], { env: { ...process.env, JAVIS_PORT: '1', JAVIS_NO_LAUNCH: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  await new Promise(r => child.on('exit', r));
  assert.match(out, /^ERR /);
});
