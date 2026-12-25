// MCP 伺服器端對端：啟動本機伺服器（node main.ts）＋ 用 stdio 跟 mcp/javis-mcp.cjs 對話
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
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
  const pong = await rpc('ping', {});
  assert.deepEqual(pong.result, {});
  const none = await rpc('resources/list', {});
  assert.equal(none.error.code, -32601);

  const badId = nextId++;
  mcp.stdin.write(JSON.stringify({ jsonrpc: '1.0', id: badId }) + '\n');
  const badReq = await new Promise((resolve, reject) => {
    pending.set(badId, resolve);
    setTimeout(() => reject(new Error('timeout badReq')), 5000);
  });
  assert.equal(badReq.error.code, -32600);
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

test('MCP 完整涵蓋行程改刪、點子查詢更新、課程進度、專案與稿件待改工具', async () => {
  const apiReq = (method, path, body) => new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request({
      host: '127.0.0.1', port: PORT, method, path,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {},
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });

  // 行程：新增 → 修改 → 刪除
  const addedEv = await callTool('javis_add_event', { kind: 'talk', title: '專題演講', date: '2026-12-28', start: '10:00', end: '11:00' });
  assert.equal(addedEv.isError, false, addedEv.text);
  const eid = addedEv.json.event.id;
  const updatedEv = await callTool('javis_update_event', { eventId: eid, title: '專題演講（改）', place: '電資大樓' });
  assert.equal(updatedEv.isError, false, updatedEv.text);
  assert.equal(updatedEv.json.event.title, '專題演講（改）');
  const deletedEv = await callTool('javis_delete_event', { eventId: eid });
  assert.equal(deletedEv.isError, false, deletedEv.text);

  // 點子：列表 → 詳情 → 追加筆記
  const ideas = await callTool('javis_list_ideas', { query: '跨語言' });
  assert.equal(ideas.isError, false, ideas.text);
  const ideaId = ideas.json[0].ideaId;
  const ideaDetail = await callTool('javis_get_idea', { ideaId });
  assert.equal(ideaDetail.isError, false, ideaDetail.text);
  assert.equal(ideaDetail.json.title, '跨語言推薦');
  const ideaUpdated = await callTool('javis_update_idea', { ideaId, appendNote: '補充實驗方向' });
  assert.equal(ideaUpdated.isError, false, ideaUpdated.text);
  assert.match(ideaUpdated.json.idea.notes, /補充實驗方向/);

  // 課程：先寫入學期與課程，再透過 MCP 列出、取得與修改某一週
  const seeded = await apiReq('PUT', '/api/teaching', {
    schools: [{ id: 's1', name: '測試大學' }],
    terms: [{ id: '115-1', name: '115 上', start: '2026-09-07', weeks: 16 }],
    courses: [{
      id: 'c-ai', term: '115-1', name: '機器學習', school: 's1', day: 2, start: '09:10', end: '12:00',
      weeks: { 1: { topic: '導論', st: 'todo' } },
    }],
    events: [],
  });
  assert.equal(seeded.status, 200);
  const courses = await callTool('javis_list_courses', { all: true });
  assert.equal(courses.isError, false, courses.text);
  assert.ok(courses.json.courses.some(c => c.courseId === 'c-ai'));
  const course = await callTool('javis_get_course', { courseId: 'c-ai' });
  assert.equal(course.isError, false, course.text);
  assert.equal(course.json.name, '機器學習');
  const patchedWeek = await callTool('javis_update_course_week', {
    courseId: 'c-ai', week: 1, topic: '導論與評量', status: 'ready',
  });
  assert.equal(patchedWeek.isError, false, patchedWeek.text);
  assert.equal(patchedWeek.json.item.topic, '導論與評量');

  // 專案與稿件待改：建立專案與稿件，再由 MCP 列出專案、讀詳情、新增／列出／更新待改
  await apiReq('PUT', '/api/projects/p-mcp/meta', { name: 'MCP 測試專案', tabs: [{ id: 't1', name: '研究脈絡' }] });
  await apiReq('PUT', '/api/projects/p-mcp/ms', {
    docs: [{ id: 'd1', title: '初稿' }], versions: [], meetings: [], todos: [], slides: [],
  });
  const projs = await callTool('javis_list_projects');
  assert.equal(projs.isError, false, projs.text);
  assert.ok(projs.json.some(p => p.projectId === 'p-mcp'));
  const projDetail = await callTool('javis_get_project', { projectId: 'p-mcp' });
  assert.equal(projDetail.isError, false, projDetail.text);
  assert.equal(projDetail.json.name, 'MCP 測試專案');

  const todoAdded = await callTool('javis_add_todo', {
    projectId: 'p-mcp', docId: 'd1', text: '補齊消融實驗', section: '4.2', due: '2026-12-30',
  });
  assert.equal(todoAdded.isError, false, todoAdded.text);
  const todoId = todoAdded.json.todo.todoId;
  const todos = await callTool('javis_list_todos', { includeClosed: false });
  assert.equal(todos.isError, false, todos.text);
  const todoList = Array.isArray(todos.json) ? todos.json : todos.json.todos;
  assert.ok(todoList.some(t => t.todoId === todoId));
  const todoDone = await callTool('javis_update_todo', {
    projectId: 'p-mcp', todoId, status: 'done', reply: '已補完表格',
  });
  assert.equal(todoDone.isError, false, todoDone.text);
  assert.equal(todoDone.json.todo.status, 'done');
});

test('JAVIS_SERVER_FILE 連接埠解析順序（未設定 JAVIS_PORT 時讀取 server.json）', async () => {
  const serverFile = join(root, 'server.json');
  writeFileSync(serverFile, JSON.stringify({ port: PORT }));
  const child = spawn(process.execPath, ['-e', `
    delete process.env.JAVIS_PORT;
    const m = require(${JSON.stringify(join(ROOT, 'mcp/javis-mcp.cjs'))});
    m.tools.find(t => t.name === 'javis_overview').run({}).then(r => console.log('OK ' + r.today), e => console.log('ERR ' + e.message));
  `], { env: { ...process.env, JAVIS_PORT: '', JAVIS_SERVER_FILE: serverFile, JAVIS_NO_LAUNCH: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  await new Promise(r => child.on('exit', r));
  assert.match(out, /^OK \d{4}-\d{2}-\d{2}/);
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
