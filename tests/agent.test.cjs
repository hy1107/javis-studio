'use strict';
// Claude 接口（/api/agent）與變更通知、衝突保護
const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { mkdtempSync, rmSync, mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Readable } = require('node:stream');

const root = mkdtempSync(join(tmpdir(), 'javis-agent-'));
let storage;
after(() => {
  storage?.close(); // Windows：資料庫還開著時刪不掉資料夾
  try { rmSync(root, { recursive: true, force: true }); } catch { /* 暫存檔留給系統清 */ }
});
process.env.PJ_DATA = join(root, 'data');
process.env.PJ_CONF = root;
const { handle, initializeStorage } = require('../main.ts');
const { createChangeHub } = require('../src/server/changes.ts');
const { weekSchedule, normalizeTeaching, mondayOf, addDays, iso, today } = require('../src/server/modules/agent/schedule.ts');

async function request(method, url, body, expectedStatus = 200) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, url, headers: {} });
  let status;
  let result;
  await handle(req, {
    writeHead(code) { status = code; },
    end(buffer) { result = JSON.parse(buffer.toString()); },
  });
  assert.equal(status, expectedStatus, `${method} ${url} → ${JSON.stringify(result)}`);
  return result;
}

const mon = mondayOf(today());
const termStart = iso(addDays(mon, -14)); // 這週是第 3 週
const teaching = {
  schools: [{ id: 'fju', name: '輔仁大學', color: '#B07A5C' }],
  terms: [{ id: 't1', name: '115-1', start: termStart, weeks: 18, ss: {}, off: {} }],
  courses: [{
    id: 'c1', name: '資料探勘', term: 't1', school: 'fju', kind: 'weekly', day: 3, start: '13:10', end: '16:00', room: 'SF 234',
    weeks: { 3: { topic: '分類', st: 'ready' } },
  }],
  events: [],
};

test('總覽與本週行程：算出第 3 週的課', async () => {
  storage = initializeStorage();
  await request('PUT', '/api/teaching', teaching);
  const ov = await request('GET', '/api/agent/overview');
  assert.equal(ov.currentTerm.termId, 't1');
  const cls = ov.thisWeek.items.find(x => x.type === 'class');
  assert.equal(cls.week, 3);
  assert.equal(cls.topic, '分類');
  assert.equal(cls.status, '已準備');
  assert.equal(cls.date, iso(addDays(mon, 2)));
  assert.deepEqual(ov.schoolWeeks, [{ term: '115-1', school: '輔仁大學', week: 3, startsOn: termStart }]);

  const next = await request('GET', '/api/agent/week?date=' + iso(addDays(mon, 7)));
  assert.equal(next.items[0].week, 4);
  await request('GET', '/api/agent/week?date=12/3', undefined, 400);
});

test('停課週會標出來', () => {
  const t = normalizeTeaching({ ...teaching, terms: [{ ...teaching.terms[0], off: { [iso(mon)]: '校慶' } }] });
  const w = weekSchedule(t, today());
  assert.equal(w.items[0].cancelled, '校慶');
});

test('新增、修改、刪除行程；欄位驗證', async () => {
  const d = iso(addDays(mon, 3));
  const { event } = await request('POST', '/api/agent/events', { kind: 'talk', title: 'NLP 演講', date: d, start: '10:00', end: '12:00', place: '國際會議廳' });
  assert.match(event.id, /^ev/);
  const week = await request('GET', '/api/agent/week');
  assert.ok(week.items.some(x => x.eventId === event.id && x.kind === '演講'));
  await request('PATCH', '/api/agent/events/' + event.id, { start: '10:30' });
  const t = await request('GET', '/api/teaching');
  assert.equal(t.events[0].start, '10:30');
  assert.equal(t.courses[0].weeks[3].topic, '分類', '其他教學資料不受影響');
  await request('POST', '/api/agent/events', { title: '', date: d }, 400);
  await request('POST', '/api/agent/events', { title: 'x', date: '2026/1/1' }, 400);
  await request('POST', '/api/agent/events', { title: 'x', date: d, evil: 1 }, 400);
  await request('DELETE', '/api/agent/events/' + event.id);
  await request('DELETE', '/api/agent/events/' + event.id, undefined, 404);
});

test('修改課程某一週', async () => {
  const r = await request('PATCH', '/api/agent/courses/c1/weeks/4', { topic: '分群', homework: '作業二', status: 'ready' });
  assert.equal(r.item.topic, '分群');
  const c = await request('GET', '/api/agent/courses/c1');
  assert.equal(c.plan[3].topic, '分群');
  assert.equal(c.plan[3].homework, '作業二');
  await request('PATCH', '/api/agent/courses/c1/weeks/0', { topic: 'x' }, 400);
  await request('PATCH', '/api/agent/courses/nope/weeks/1', { topic: 'x' }, 404);
});

test('schedule 支援舊格式停課週、不定期課程（adhoc/sessions）與邊界學期回退', async () => {
  const { normalizeTeaching, termRange, currentTerm, weekSchedule, parseDate } = require('../src/server/modules/agent/schedule.ts');

  const norm = normalizeTeaching({
    schools: [{ id: 's1', name: '甲大' }],
    terms: [{ id: 't1', name: '115-1', start: '2026-09-07', weeks: 16, off: { 2: '中秋連假' } }],
    courses: [{
      id: 'c-adhoc', term: 't1', school: 's1', name: '客座工作坊', kind: 'adhoc',
      sessions: [{ id: 'ses1', date: '2026-09-16', start: '14:00', end: '16:00', room: 'R101', topic: '實作', st: 'todo' }],
    }],
    events: [],
  });
  assert.equal(norm.terms[0].off['2026-09-14'], '中秋連假');
  const [from, to] = termRange(norm, norm.terms[0]);
  assert.ok(from <= to);
  assert.equal(currentTerm(norm, parseDate('2026-09-16')).id, 't1');
  assert.equal(currentTerm(norm, parseDate('2028-01-01')).id, 't1');

  const wk = weekSchedule(norm, parseDate('2026-09-16'));
  const adhocItem = wk.items.find(x => x.courseId === 'c-adhoc');
  assert.ok(adhocItem);
  assert.equal(adhocItem.sessionId, 'ses1');
  assert.equal(adhocItem.topic, '實作');

  const t = await request('GET', '/api/teaching');
  t.courses.push(norm.courses[0]);
  await request('PUT', '/api/teaching', t);
  const patched = await request('PATCH', '/api/agent/courses/c-adhoc/sessions/ses1', {
    topic: '實作進階', status: 'done',
  });
  assert.equal(patched.item.topic, '實作進階');
  assert.equal(patched.item.status, '已上課');
  await request('PATCH', '/api/agent/courses/c-adhoc/weeks/1', { topic: 'x' }, 400);
  await request('PATCH', '/api/agent/courses/c-adhoc/sessions/nope', { topic: 'x' }, 404);
});

test('點子：新增、補筆記、搜尋', async () => {
  const { idea } = await request('POST', '/api/agent/ideas', { title: '用 LLM 做推薦解釋', tags: ['推薦系統'] });
  await request('PATCH', '/api/agent/ideas/' + idea.ideaId, { appendNote: '參考 P5' });
  await request('PATCH', '/api/agent/ideas/' + idea.ideaId, { appendNote: '再看 RecSys 2025' });
  const full = await request('GET', '/api/agent/ideas/' + idea.ideaId);
  assert.equal(full.notes, '參考 P5\n\n再看 RecSys 2025');
  const found = await request('GET', '/api/agent/search?q=' + encodeURIComponent('推薦'));
  assert.equal(found.ideas.length, 1);
});

test('稿件待改：新增、改狀態、跨專案列出', async () => {
  await request('PUT', '/api/projects/p1/meta', { id: 'p1', name: '博士論文' });
  await request('POST', '/api/agent/projects/p1/todos', { text: '補實驗' }, 400); // 還沒有稿件
  await request('PUT', '/api/projects/p1/ms', { docs: [{ id: 'd1', title: '第三章' }], versions: [], meetings: [], todos: [] });
  const due = iso(addDays(mon, 4));
  const { todo } = await request('POST', '/api/agent/projects/p1/todos', { text: '補消融實驗', section: '4.2', due });
  assert.equal(todo.doc, '第三章');
  const week = await request('GET', '/api/agent/week');
  assert.equal(week.dueTodos[0].text, '補消融實驗');
  await request('PATCH', `/api/agent/projects/p1/todos/${todo.todoId}`, { status: 'done' });
  assert.equal((await request('GET', '/api/agent/todos')).length, 0);
  assert.equal((await request('GET', '/api/agent/todos?all=1')).length, 1);
  const p = await request('GET', '/api/agent/projects/p1');
  assert.equal(p.todos[0].status, 'done');
  await request('GET', '/api/agent/projects/nope', undefined, 404);
});

test('畫面拿著舊資料存檔時，不會蓋掉 Claude 剛寫的內容', async () => {
  const seen = await request('GET', '/api/teaching'); // 畫面載入
  assert.equal(typeof seen._rev, 'number');
  await request('POST', '/api/agent/events', { title: 'Claude 加的行程', date: iso(mon) });
  // 畫面用舊的 _rev 存整包 → 409，Claude 的行程還在
  const r = await request('PUT', '/api/teaching', { ...seen, events: [] }, 409);
  assert.equal(r.conflict, true);
  const now = await request('GET', '/api/teaching');
  assert.ok(now.events.some(e => e.title === 'Claude 加的行程'));
  // 重新載入後（新的 _rev）就能存
  await request('PUT', '/api/teaching', now);
  // 沒帶 _rev 的舊畫面維持原行為
  await request('PUT', '/api/teaching', { ...teaching, events: now.events });

  const ideas = await request('GET', '/api/ideas');
  await request('POST', '/api/agent/ideas', { title: '另一個點子' });
  await request('PUT', '/api/ideas', ideas, 409);

  const ms = await request('GET', '/api/projects/p1/ms');
  await request('POST', '/api/agent/projects/p1/todos', { text: '改摘要' });
  await request('PUT', '/api/projects/p1/ms', ms, 409);
  const ms2 = await request('GET', '/api/projects/p1/ms');
  await request('PUT', '/api/projects/p1/ms', ms2);
});

test('變更通知只在 Claude 寫入後判定過時，並推送事件', () => {
  const hub = createChangeHub({ now: () => 1000 });
  const got = [];
  hub.subscribe(ev => got.push(ev));
  const r0 = hub.rev('teaching');
  hub.bump('teaching', 'ui');
  assert.equal(hub.isStale('teaching', r0), false, '只有畫面自己存過，不算過時');
  const r2 = hub.bump('teaching', 'agent');
  assert.equal(hub.isStale('teaching', r0), true);
  assert.equal(hub.isStale('teaching', r2), false);
  assert.equal(hub.isStale('teaching', undefined), false);
  assert.deepEqual(got.map(e => e.by), ['ui', 'agent']);
  hub.close();
});

test('不認得的 agent 路徑回 404；拒絕其他網站來源', async () => {
  await request('GET', '/api/agent/nothing', undefined, 404);
  const req = Readable.from([Buffer.from('{}')]);
  Object.assign(req, { method: 'POST', url: '/api/agent/ideas', headers: { origin: 'https://evil.example' } });
  let status;
  await handle(req, { writeHead(c) { status = c; }, end() {} });
  assert.equal(status, 403);
});

test('網址主機名稱不是本機時拒絕（防 DNS rebinding）', async () => {
  for (const [host, code] of [['evil.example:18765', 403], ['127.0.0.1:18765', 200], ['localhost:18765', 200]]) {
    const req = Readable.from([]);
    Object.assign(req, { method: 'GET', url: '/api/agent/projects', headers: { host } });
    let status;
    await handle(req, { writeHead(c) { status = c; }, end() {} });
    assert.equal(status, code, host);
  }
});

test('畫面重新載入（連線已關）時送通知或 ping 不會讓 App 當掉', async () => {
  const http = require('node:http');
  const hub = createChangeHub({ heartbeatMs: 20 });
  const srv = http.createServer((req, res) => hub.stream(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const crashes = [];
  const onErr = e => crashes.push(e);
  process.on('uncaughtException', onErr);
  try {
    for (let i = 0; i < 5; i++) {
      await new Promise(resolve => {
        const req = http.get({ host: '127.0.0.1', port: srv.address().port, path: '/' }, res => {
          res.once('data', () => { req.destroy(); hub.bump('teaching', 'agent'); setTimeout(resolve, 60); });
        });
        req.on('error', () => {});
      });
    }
    hub.bump('ideas', 'agent');
    await new Promise(r => setTimeout(r, 80));
    assert.deepEqual(crashes, []);
  } finally {
    process.off('uncaughtException', onErr);
    hub.close();
    srv.close();
  }
});

test('加入論文：用 arXiv 編號下載 PDF、填上標題作者、不重複加入、下載失敗不留空文獻', async () => {
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  const pdf = Buffer.from(await doc.save());
  const atom = `<feed><entry><title>TALLRec: An Effective and Efficient Tuning Framework</title><published>2023-04-30T00:00:00Z</published>
    <summary>Align LLM with recommendation.</summary><author><name>Keqin Bao</name></author><author><name>Jizhi Zhang</name></author></entry></feed>`;
  const realFetch = global.fetch;
  const asked = [];
  global.fetch = async url => {
    url = String(url);
    asked.push(url);
    const body = url.includes('export.arxiv.org') ? Buffer.from(atom) : url.includes('arxiv.org/pdf/2305.00447') ? pdf : Buffer.from('not found');
    return new Response(body, { status: body === pdf || url.includes('export') ? 200 : 404, headers: { 'content-type': url.includes('pdf') ? 'application/pdf' : 'application/atom+xml' } });
  };
  try {
    const r = await request('POST', '/api/agent/projects/p1/papers', { src: 'https://arxiv.org/abs/2305.00447', note: 'Yes/No 兩階段' });
    assert.equal(r.paper.title, 'TALLRec: An Effective and Efficient Tuning Framework');
    assert.equal(r.paper.authors, 'Keqin Bao; Jizhi Zhang');
    assert.equal(r.paper.year, '2023');
    assert.equal(r.paper.pages, 2);
    assert.equal(r.paper.key, 'bao2023tallrec');
    const proj = await request('GET', '/api/agent/projects/p1');
    assert.equal(proj.references, 1);
    assert.equal(proj.papers[0].title, 'TALLRec: An Effective and Efficient Tuning Framework');

    const again = await request('POST', '/api/agent/projects/p1/papers', { src: '2305.00447' });
    assert.equal(again.already, true);
    assert.equal(again.paper.paperId, r.paper.paperId);

    const fail = await request('POST', '/api/agent/projects/p1/papers', { src: '2401.99999' }, 400);
    assert.match(fail.error, /arXiv/);
    assert.equal((await request('GET', '/api/agent/projects/p1')).references, 1, '下載失敗不留下空的文獻');

    // 放進「未分專案」：沒有時自動建立
    const inbox = await request('POST', '/api/agent/projects/inbox/papers', { src: 'arXiv:2305.00447' });
    assert.equal(inbox.paper.projectId, 'inbox');
  } finally {
    global.fetch = realFetch;
  }
});
