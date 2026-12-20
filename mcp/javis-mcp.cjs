#!/usr/bin/env node
'use strict';
/**
 * Javis Studio 的 MCP 伺服器（stdio）。
 *
 * 讓 Claude 透過 Javis Studio 本機接口（http://127.0.0.1:18765/api/agent）讀寫行程、課程、點子與稿件待改。
 * 不需要另外安裝 Node.js：用 Javis Studio 內建的 Electron 以 Node 模式執行
 *   ELECTRON_RUN_AS_NODE=1 "/Applications/Javis Studio.app/Contents/MacOS/Javis Studio" ".../Resources/mcp/javis-mcp.cjs"
 * 也可以用一般的 node 執行。沒有任何外部套件。
 *
 * Javis Studio 沒開時會自動在背景打開。所有寫入都由 App 端驗證、一次只改一筆，並通知開著的畫面重新載入。
 */
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const VERSION = '1.0.0';
const HOST = '127.0.0.1';
const fs = require('node:fs');
// 連接埠：環境變數 JAVIS_PORT → App 啟動時寫的 server.json（18765 被占用時會換）→ 預設 18765
function port() {
  if (Number(process.env.JAVIS_PORT)) return Number(process.env.JAVIS_PORT);
  try {
    const j = JSON.parse(fs.readFileSync(process.env.JAVIS_SERVER_FILE || '', 'utf8'));
    if (Number.isInteger(j.port) && j.port > 0) return j.port;
  } catch { /* 沒有檔案 */ }
  return 18765;
}

// ---------------- 呼叫 Javis Studio ----------------
function call(method, url, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: HOST, port: port(), method, path: url, timeout: method === 'POST' && /\/papers$/.test(url) ? 180000 : 20000,
      headers: { 'X-Javis-Client': 'mcp', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* 不是 JSON */ }
        resolve({ status: res.statusCode || 0, json, text });
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Javis Studio 沒有回應'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function launchApp() {
  if (process.env.JAVIS_NO_LAUNCH) return false;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.execPath;
  const inApp = process.versions.electron && /Javis Studio/i.test(exe);
  try {
    if (process.platform === 'darwin') {
      // -g：在背景打開，不搶走目前視窗
      const bundle = inApp ? path.resolve(exe, '../../..') : null;
      const args = bundle && bundle.endsWith('.app') ? ['-g', bundle] : ['-g', '-b', 'com.javisstudio.app'];
      spawn('open', args, { detached: true, stdio: 'ignore', env }).unref();
      return true;
    }
    if (process.platform === 'win32' && inApp) {
      spawn(exe, [], { detached: true, stdio: 'ignore', env }).unref();
      return true;
    }
  } catch { /* 打不開 */ }
  return false;
}

let ready = false;
async function ensureApp() {
  if (ready) return;
  const probe = async () => {
    try {
      const r = await call('GET', '/api/info');
      if (r.status === 200 && r.json && typeof r.json.dataDir === 'string') return 'ok';
      return 'other';
    } catch {
      return 'down';
    }
  };
  let s = await probe();
  if (s === 'other') throw new Error(`連接埠 ${port()} 上的程式不是 Javis Studio。`);
  if (s === 'down') {
    if (!launchApp()) throw new Error('Javis Studio 沒有開著，請先打開 Javis Studio 再試一次。');
    for (let i = 0; i < 40 && s !== 'ok'; i++) { await sleep(750); s = await probe(); }
    if (s !== 'ok') throw new Error('已經嘗試打開 Javis Studio，但它還沒準備好。請確認 App 有打開，再試一次。');
  }
  const v = await call('GET', '/api/agent/projects');
  if (v.status === 404) throw new Error('這個版本的 Javis Studio 還不支援 Claude 接口，請更新到最新版。');
  ready = true;
}

async function api(method, url, body) {
  await ensureApp();
  let r;
  try { r = await call(method, url, body); } catch (e) {
    ready = false; // App 可能剛被關掉，下次重新確認
    throw new Error('連不到 Javis Studio：' + (e && e.message ? e.message : e));
  }
  if (r.status >= 400) throw new Error((r.json && r.json.error) || `Javis Studio 回應錯誤 ${r.status}`);
  return r.json;
}

const q = obj => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const t = s.toString();
  return t ? '?' + t : '';
};
const enc = encodeURIComponent;
const pick = (a, keys) => {
  const o = {};
  for (const k of keys) if (a[k] !== undefined) o[k] = a[k];
  return o;
};

// ---------------- 工具 ----------------
const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: '日期 YYYY-MM-DD' };
const TIME = { type: 'string', description: '時間 HH:MM（24 小時制），沒有就給空字串' };
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const EDIT = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

const eventProps = {
  kind: { type: 'string', enum: ['talk', 'meet', 'other'], description: 'talk＝演講、meet＝會議、other＝其他' },
  title: { type: 'string', description: '標題' },
  date: DATE,
  start: TIME,
  end: TIME,
  mode: { type: 'string', enum: ['onsite', 'online'], description: 'onsite＝實體、online＝線上' },
  place: { type: 'string', description: '地點（實體）' },
  link: { type: 'string', description: '會議或活動連結（http 開頭）' },
  org: { type: 'string', description: '主辦單位' },
  note: { type: 'string', description: '備註' },
};

const tools = [
  {
    name: 'javis_overview',
    title: '總覽',
    description: '一次看 Javis Studio 的現況：今天日期、目前學期、各校這週第幾週、本週行程（課程、演講、會議）、有期限的稿件待改、專案清單。對話一開始先呼叫這個。',
    inputSchema: { type: 'object', properties: {} },
    annotations: RO,
    run: () => api('GET', '/api/agent/overview'),
  },
  {
    name: 'javis_week_schedule',
    title: '某一週的行程',
    description: '列出某一週（週一到週日）的課程、行程，以及那週到期的稿件待改。課程會標出第幾週、主題、準備狀態、是否停課。',
    inputSchema: { type: 'object', properties: { date: { ...DATE, description: '那週裡的任一天 YYYY-MM-DD；不給就是本週' } } },
    annotations: RO,
    run: a => api('GET', '/api/agent/week' + q({ date: a.date })),
  },
  {
    name: 'javis_add_event',
    title: '新增行程',
    description: '在 Javis Studio 的行程表新增一筆演講、會議或其他行程。',
    inputSchema: { type: 'object', properties: eventProps, required: ['title', 'date'] },
    annotations: WRITE,
    run: a => api('POST', '/api/agent/events', pick(a, Object.keys(eventProps))),
  },
  {
    name: 'javis_update_event',
    title: '修改行程',
    description: '修改一筆行程，只會改有給的欄位。eventId 從 javis_week_schedule 或 javis_search 取得。',
    inputSchema: { type: 'object', properties: { eventId: { type: 'string' }, ...eventProps }, required: ['eventId'] },
    annotations: EDIT,
    run: a => api('PATCH', '/api/agent/events/' + enc(a.eventId), pick(a, Object.keys(eventProps))),
  },
  {
    name: 'javis_delete_event',
    title: '刪除行程',
    description: '刪除一筆行程（演講、會議等，不是課程）。刪除前先跟使用者確認。',
    inputSchema: { type: 'object', properties: { eventId: { type: 'string' } }, required: ['eventId'] },
    annotations: { ...EDIT, destructiveHint: true },
    run: a => api('DELETE', '/api/agent/events/' + enc(a.eventId)),
  },
  {
    name: 'javis_list_courses',
    title: '課程清單',
    description: '列出學期與課程（學校、系所、上課時間、教室）。預設只列目前學期。',
    inputSchema: { type: 'object', properties: { termId: { type: 'string', description: '指定學期' }, all: { type: 'boolean', description: 'true＝列出所有學期的課' } } },
    annotations: RO,
    run: a => api('GET', '/api/agent/courses' + q({ term: a.termId, all: a.all ? 1 : '' })),
  },
  {
    name: 'javis_get_course',
    title: '課程進度',
    description: '一門課每週（不定期的課是每次）的日期、主題、教材、作業、備註、準備狀態、是否停課。',
    inputSchema: { type: 'object', properties: { courseId: { type: 'string' } }, required: ['courseId'] },
    annotations: RO,
    run: a => api('GET', '/api/agent/courses/' + enc(a.courseId)),
  },
  {
    name: 'javis_update_course_week',
    title: '修改課程某一週',
    description: '修改一門課某一週（每週固定的課給 week）或某一次（不定期的課給 sessionId）的主題、教材、作業、備註、準備狀態或類型。只會改有給的欄位。',
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'string' },
        week: { type: 'integer', minimum: 1, description: '第幾週（每週固定的課）' },
        sessionId: { type: 'string', description: '哪一次（不定期的課）' },
        topic: { type: 'string', description: '主題' },
        materials: { type: 'string', description: '教材' },
        homework: { type: 'string', description: '作業' },
        note: { type: 'string', description: '備註' },
        status: { type: 'string', enum: ['todo', 'ready', 'done'], description: 'todo＝未準備、ready＝已準備、done＝已上課' },
        weekType: { type: 'string', enum: ['class', 'off', 'mid', 'final', 'other'], description: 'class＝上課、off＝停課、mid＝期中考、final＝期末考、other＝其他' },
      },
      required: ['courseId'],
    },
    annotations: EDIT,
    run: a => {
      if (!a.week === !a.sessionId) throw new Error('請給 week 或 sessionId 其中一個');
      const where = a.week ? 'weeks/' + a.week : 'sessions/' + enc(a.sessionId);
      return api('PATCH', `/api/agent/courses/${enc(a.courseId)}/${where}`, pick(a, ['topic', 'materials', 'homework', 'note', 'status', 'weekType']));
    },
  },
  {
    name: 'javis_list_ideas',
    title: '點子清單',
    description: '列出研究點子（標題、描述、標籤、階段）。可用關鍵字篩選。',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    annotations: RO,
    run: a => api('GET', '/api/agent/ideas' + q({ q: a.query })),
  },
  {
    name: 'javis_get_idea',
    title: '點子內容',
    description: '一個點子的完整內容：研究問題、筆記、摘錄、推薦閱讀。',
    inputSchema: { type: 'object', properties: { ideaId: { type: 'string' } }, required: ['ideaId'] },
    annotations: RO,
    run: a => api('GET', '/api/agent/ideas/' + enc(a.ideaId)),
  },
  {
    name: 'javis_add_idea',
    title: '新增點子',
    description: '在點子看板新增一個研究點子。',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, desc: { type: 'string', description: '簡短描述' }, tags: { type: 'array', items: { type: 'string' } } },
      required: ['title'],
    },
    annotations: WRITE,
    run: a => api('POST', '/api/agent/ideas', pick(a, ['title', 'desc', 'tags'])),
  },
  {
    name: 'javis_update_idea',
    title: '修改點子',
    description: '修改點子的標題、描述、標籤或筆記。要補充筆記時用 appendNote（加在原本筆記後面，不會蓋掉）；notes 會整段取代。',
    inputSchema: {
      type: 'object',
      properties: {
        ideaId: { type: 'string' }, title: { type: 'string' }, desc: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        appendNote: { type: 'string', description: '加在筆記最後' },
        notes: { type: 'string', description: '整段取代筆記（小心使用）' },
      },
      required: ['ideaId'],
    },
    annotations: EDIT,
    run: a => api('PATCH', '/api/agent/ideas/' + enc(a.ideaId), pick(a, ['title', 'desc', 'tags', 'appendNote', 'notes'])),
  },
  {
    name: 'javis_list_projects',
    title: '專案清單',
    description: '列出所有研究專案（名稱與 projectId）。',
    inputSchema: { type: 'object', properties: {} },
    annotations: RO,
    run: () => api('GET', '/api/agent/projects'),
  },
  {
    name: 'javis_get_project',
    title: '專案內容',
    description: '一個專案的畫布頁籤（目標與泡泡）、論文書架、稿件（docId）與所有待改事項。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    annotations: RO,
    run: a => api('GET', '/api/agent/projects/' + enc(a.projectId)),
  },
  {
    name: 'javis_add_paper',
    title: '加入論文',
    description: '把一篇論文加進 Javis Studio 某個專案的論文書架：用 arXiv 編號、DOI 或論文網址（arXiv、OpenReview、ACL Anthology、有公開版本的 DOI）下載 PDF，建立文獻並自動填上標題、作者、年份。不知道放哪個專案時，projectId 給 "inbox"（未分專案）。一次加一篇，要加多篇就呼叫多次。同一篇已經在專案裡時不會重複加入。需要訂閱的論文下載不到，請使用者從學校下載 PDF 後在 App 裡加入。加入後不會自動翻譯，使用者可以在閱讀器裡開始翻譯。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: '專案 id（javis_list_projects 取得），或 "inbox"' },
        src: { type: 'string', description: 'arXiv 編號（例如 2305.00447）、DOI（10.xxxx/…）或論文網址' },
        title: { type: 'string', description: '標題（選填；不給會自動從 arXiv 或 PDF 讀）' },
        note: { type: 'string', description: '文獻備註（選填），例如為什麼要讀這篇' },
      },
      required: ['projectId', 'src'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: a => api('POST', `/api/agent/projects/${enc(a.projectId)}/papers`, pick(a, ['src', 'title', 'note'])),
  },
  {
    name: 'javis_list_todos',
    title: '稿件待改清單',
    description: '列出所有專案的稿件待改事項，依預計完成日排序。預設只列未處理與處理中的。',
    inputSchema: { type: 'object', properties: { includeClosed: { type: 'boolean', description: 'true＝連已修改、不改的也列出' } } },
    annotations: RO,
    run: a => api('GET', '/api/agent/todos' + q({ all: a.includeClosed ? 1 : '' })),
  },
  {
    name: 'javis_add_todo',
    title: '新增稿件待改',
    description: '在某個專案的稿件加一筆待改事項。專案只有一份稿件時可以不給 docId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' }, docId: { type: 'string' }, text: { type: 'string', description: '要改什麼' },
        section: { type: 'string', description: '章節，例如 4.2' }, due: { ...DATE, description: '預計完成日 YYYY-MM-DD' },
      },
      required: ['projectId', 'text'],
    },
    annotations: WRITE,
    run: a => api('POST', `/api/agent/projects/${enc(a.projectId)}/todos`, pick(a, ['docId', 'text', 'section', 'due'])),
  },
  {
    name: 'javis_update_todo',
    title: '修改稿件待改',
    description: '修改待改事項的內容、狀態、預計完成日或回覆說明。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' }, todoId: { type: 'string' },
        text: { type: 'string' }, section: { type: 'string' },
        status: { type: 'string', enum: ['todo', 'doing', 'done', 'skip'], description: 'todo＝未處理、doing＝處理中、done＝已修改、skip＝不改' },
        due: { type: 'string', description: '預計完成日 YYYY-MM-DD，空字串＝清除' },
        reply: { type: 'string', description: '回覆老師的說明' },
      },
      required: ['projectId', 'todoId'],
    },
    annotations: EDIT,
    run: a => api('PATCH', `/api/agent/projects/${enc(a.projectId)}/todos/${enc(a.todoId)}`, pick(a, ['text', 'section', 'status', 'due', 'reply'])),
  },
  {
    name: 'javis_search',
    title: '搜尋',
    description: '在專案、論文、點子、稿件待改、課程與行程裡找關鍵字。',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    annotations: RO,
    run: a => api('GET', '/api/agent/search' + q({ q: a.query })),
  },
];
const byName = new Map(tools.map(t => [t.name, t]));

const INSTRUCTIONS = [
  'Javis Studio 是使用者自己的研究、閱讀與教學工作室（桌面 App）。這些工具直接讀寫 App 裡的資料。',
  '先用 javis_overview 了解今天日期、學期與本週行程。日期用 YYYY-MM-DD，時間用 24 小時制 HH:MM。',
  '新增或修改前，先用讀取工具確認 id；刪除行程前先跟使用者確認。改完後 App 畫面會自動更新。',
  '要把論文放進 Javis 時用 javis_add_paper，一篇一次，優先給 arXiv 編號或 DOI。',
  '回覆使用者時用繁體中文（台灣用語）。',
].join('\n');

// ---------------- MCP（JSON-RPC over stdio）----------------
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function onMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    if (msg && msg.id !== undefined) fail(msg.id, -32600, 'Invalid Request');
    return;
  }
  const { id, method, params } = msg;
  const isNote = id === undefined || id === null;
  try {
    switch (method) {
      case 'initialize': {
        const want = params && params.protocolVersion;
        return reply(id, {
          protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'javis-studio', title: 'Javis Studio', version: VERSION },
          instructions: INSTRUCTIONS,
        });
      }
      case 'ping':
        return isNote ? undefined : reply(id, {});
      case 'tools/list':
        return reply(id, { tools: tools.map(({ run, ...t }) => t) });
      case 'tools/call': {
        const t = byName.get(params && params.name);
        if (!t) return fail(id, -32602, '沒有這個工具：' + (params && params.name));
        const args = (params && params.arguments) || {};
        try {
          const out = await t.run(args);
          return reply(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], isError: false });
        } catch (e) {
          return reply(id, { content: [{ type: 'text', text: e && e.message ? e.message : String(e) }], isError: true });
        }
      }
      default:
        if (method.startsWith('notifications/')) return;
        if (!isNote) fail(id, -32601, 'Method not found: ' + method);
    }
  } catch (e) {
    if (!isNote) fail(id, -32603, e && e.message ? e.message : String(e));
  }
}

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); continue; }
      Promise.resolve(onMessage(msg)).catch(() => {});
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

module.exports = { tools, onMessage, VERSION };
