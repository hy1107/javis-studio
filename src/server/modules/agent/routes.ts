import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { readJSON, writeJSON } from '../../../infrastructure/storage/json-files.ts';
import { ID_RE } from '../../validation.ts';
import type { ChangeHub } from '../../changes.ts';
import {
  DATE_RE, TIME_RE, EVENT_KIND, WEEK_STATUS, WEEK_TYPE,
  normalizeTeaching, weekSchedule, coursePlan, courseWhen, currentTerm, schoolWeeks, termRange,
  parseDate, today, iso, mondayOf,
} from './schedule.ts';
import type { TeachingData, TeachEvent, TeachCourse, TeachWeek } from './schedule.ts';

/**
 * /api/agent/*：給 Claude（MCP 伺服器）用的接口。
 * 寫入都在伺服器端「讀取 → 修改一筆 → 寫回」，不會整包覆蓋；寫完發出變更通知，讓開著的畫面重新載入。
 */
export interface AgentProjects {
  exists(id: string): boolean;
  list(): Record<string, unknown>[];
  getMeta(id: string): unknown;
  load(id: string): { meta: unknown; tabs: Record<string, object>; refs: Record<string, object> } | null;
  items(projectId: string, collection: 'refs'): Record<string, object>;
  saveItem(projectId: string, collection: 'refs', id: string, item: object): boolean;
  deleteItem(projectId: string, collection: 'refs', id: string): void;
}

/** 加入論文：用 App 原本的「arXiv／DOI／網址下載 PDF」功能 */
export interface AgentPapers {
  inboxId: string;
  ensureInbox(): string;
  resolvePdf(src: string): Promise<{ buf: Buffer; source: string; meta?: Record<string, string> | null }>;
  savePdf(pid: string, rid: string, buf: Buffer, source: string): Promise<{ pages?: number; found?: Record<string, unknown> | null } & Record<string, unknown>>;
  removePaper(pid: string, rid: string): void;
}

export interface AgentDeps {
  dataDir: string;
  projDir: string;
  projects: AgentProjects;
  changes: ChangeHub;
  allPapers: () => Array<Record<string, unknown>>;
  papers?: AgentPapers;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void;
  err: (res: ServerResponse, code: number, msg: string) => void;
  appVersion?: string;
  now?: () => number;
}

const uid = (p: string) => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (max: number) => z.string().trim().max(max);
const dateStr = z.string().regex(DATE_RE, '日期格式要是 YYYY-MM-DD');
const timeStr = z.union([z.literal(''), z.string().regex(TIME_RE, '時間格式要是 HH:MM')]);

const eventFields = {
  kind: z.enum(['talk', 'meet', 'other']),
  title: str(200).min(1, '請填標題'),
  date: dateStr,
  start: timeStr,
  end: timeStr,
  mode: z.enum(['onsite', 'online']),
  place: str(200),
  link: z.union([z.literal(''), z.string().trim().regex(/^https?:\/\//, '連結要以 http 開頭').max(2000)]),
  org: str(200),
  note: str(4000),
};
const eventCreate = z.object({
  ...eventFields,
  kind: eventFields.kind.default('other'),
  start: eventFields.start.default(''),
  end: eventFields.end.default(''),
  mode: eventFields.mode.default('onsite'),
  place: eventFields.place.default(''),
  link: eventFields.link.default(''),
  org: eventFields.org.default(''),
  note: eventFields.note.default(''),
}).strict();
const eventPatch = z.object(eventFields).partial().strict();

const ideaCreate = z.object({
  title: str(200).min(1, '請填點子標題'),
  desc: str(8000).default(''),
  tags: z.array(str(40).min(1)).max(20).default([]),
}).strict();
const ideaPatch = z.object({
  title: str(200).min(1),
  desc: str(8000),
  tags: z.array(str(40).min(1)).max(20),
  notes: str(20000),
  appendNote: str(8000).min(1),
}).partial().strict();

const todoStatus = z.enum(['todo', 'doing', 'done', 'skip']);
const todoCreate = z.object({
  text: str(2000).min(1, '請填待改內容'),
  docId: z.string().regex(ID_RE).optional(),
  section: str(200).default(''),
  due: z.union([z.literal(''), dateStr]).default(''),
}).strict();
const todoPatch = z.object({
  text: str(2000).min(1),
  section: str(200),
  status: todoStatus,
  due: z.union([z.literal(''), dateStr]),
  reply: str(4000),
}).partial().strict();

const paperAdd = z.object({
  src: str(2000).min(1, '請給 arXiv 編號、DOI 或論文網址'),
  title: str(500).optional(),
  note: str(4000).optional(),
}).strict();

/** 和畫面的 genKey 相同：第一作者姓＋年份＋標題第一個有意義的字 */
function genKey(m: { authors?: string; year?: string; title?: string }, taken: Set<string>): string {
  const last = (String(m.authors || '').split(/;|,| and /)[0] || '').trim().split(/\s+/).pop() || 'paper';
  const w = (String(m.title || '').toLowerCase().match(/[a-z]{4,}/g) || []).find(x => !/^(with|from|that|this|towards|using|large|model|models|language)$/.test(x)) || '';
  const base = (last.normalize('NFKD').replace(/[^\w]/g, '').toLowerCase() || 'paper') + (m.year || '') + w;
  let k = base;
  let i = 2;
  while (taken.has(k)) k = base + String.fromCharCode(95 + i++);
  return k;
}
const arxivId = (s: string) => (/(\d{4}\.\d{4,5})/.exec(s) || [])[1] || '';

const weekPatch = z.object({
  topic: str(500),
  materials: str(4000),
  homework: str(4000),
  note: str(4000),
  status: z.enum(['todo', 'ready', 'done']),
  weekType: z.enum(['class', 'off', 'mid', 'final', 'other']),
}).partial().strict();

function zodMessage(e: z.ZodError): string {
  const i = e.issues[0];
  if (!i) return '格式錯誤';
  const where = i.path.length ? i.path.join('.') + '：' : '';
  return where + i.message;
}

export function createAgentHandler(deps: AgentDeps) {
  const { dataDir, projDir, projects, changes, allPapers, readBody, sendJSON, err } = deps;
  const now = deps.now || Date.now;
  const teachFile = path.join(dataDir, 'teaching.json');
  const ideasFile = path.join(dataDir, 'ideas.json');
  const msFile = (pid: string) => path.join(projDir, pid, 'manuscripts', 'ms.json');

  const readTeaching = () => normalizeTeaching(readJSON(teachFile));
  function saveTeaching(t: TeachingData) {
    writeJSON(teachFile, { schools: t.schools, terms: t.terms, courses: t.courses, events: t.events, updatedAt: now() });
    changes.bump('teaching', 'agent');
  }
  const readIdeas = () => {
    const j = readJSON(ideasFile) as { ideas?: unknown } | null;
    return (Array.isArray(j?.ideas) ? j.ideas : []) as Array<Record<string, unknown>>;
  };
  function saveIdeas(ideas: Array<Record<string, unknown>>) {
    writeJSON(ideasFile, { ideas, updatedAt: now() });
    changes.bump('ideas', 'agent');
  }
  type Ms = { docs: Array<Record<string, unknown>>; versions: unknown[]; meetings: unknown[]; todos: Array<Record<string, unknown>>; slides: unknown[] };
  const readMs = (pid: string): Ms => {
    const j = (readJSON(msFile(pid)) || {}) as Record<string, unknown>;
    const a = (k: string) => (Array.isArray(j[k]) ? j[k] : []) as never[];
    return { docs: a('docs'), versions: a('versions'), meetings: a('meetings'), todos: a('todos'), slides: a('slides') };
  };
  function saveMs(pid: string, ms: Ms) {
    fs.mkdirSync(path.dirname(msFile(pid)), { recursive: true });
    writeJSON(msFile(pid), { ...ms, updatedAt: now() });
    changes.bump('ms:' + pid, 'agent');
  }

  const projectName = (pid: string) => {
    const m = projects.getMeta(pid);
    return isRecord(m) ? String(m.name || '未命名專案') : '';
  };
  const userProjects = () => projects.list().filter(m => !m.books && !m.trashed);

  function todoView(pid: string, ms: Ms, t: Record<string, unknown>) {
    const doc = ms.docs.find(d => d.id === t.doc);
    return {
      projectId: pid, project: projectName(pid), todoId: t.id, docId: t.doc || '', doc: (doc && doc.title) || '',
      text: t.text || '', section: t.sec || '', status: t.st || 'todo', statusLabel: ({ todo: '未處理', doing: '處理中', done: '已修改', skip: '不改' } as Record<string, string>)[String(t.st || 'todo')] || '',
      due: t.due || '', reply: t.reply || '', from: ({ cmt: '老師批註', meet: '討論紀錄', self: '自己加的', claude: 'Claude 加的' } as Record<string, string>)[String(t.src || '')] || '',
    };
  }
  function allTodos(onlyOpen: boolean) {
    const out = [];
    for (const m of userProjects()) {
      const pid = String(m.id);
      if (!ID_RE.test(pid) || !fs.existsSync(msFile(pid))) continue;
      const ms = readMs(pid);
      for (const t of ms.todos) {
        if (!isRecord(t)) continue;
        if (onlyOpen && !(t.st === 'todo' || t.st === 'doing' || !t.st)) continue;
        out.push(todoView(pid, ms, t));
      }
    }
    return out.sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
  }

  function ideaView(x: Record<string, unknown>, full = false) {
    const base = {
      ideaId: x.id, title: x.title || '', desc: x.desc || '', tags: Array.isArray(x.tags) ? x.tags : [],
      stage: ({ idea: '點子', eval: '評估中', plan: '規劃中', done: '已開專案', park: '先放著' } as Record<string, string>)[String(x.st || 'idea')] || String(x.st || ''),
      updated: x.upd ? iso(new Date(Number(x.upd))) : '',
    };
    if (!full) return base;
    return { ...base, researchQuestion: x.rq || {}, notes: x.notes || '', clips: Array.isArray(x.clips) ? x.clips : [], reading: Array.isArray(x.reading) ? x.reading : [] };
  }

  function courseSummary(t: TeachingData, c: TeachCourse) {
    const term = t.terms.find(x => x.id === c.term);
    return {
      courseId: c.id, name: c.name || '', term: term?.name || '', school: t.schools.find(s => s.id === c.school)?.name || '',
      dept: c.dept || '', when: courseWhen(c), room: c.room || '', students: c.students || '',
    };
  }

  const send = (res: ServerResponse, obj: unknown, code = 200) => sendJSON(res, obj, code);
  async function body<T>(req: IncomingMessage, res: ServerResponse, schema: z.ZodType<T>): Promise<T | null> {
    let raw: Record<string, unknown>;
    try { raw = await readBody(req); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return null; }
    const r = schema.safeParse(raw);
    if (!r.success) { err(res, 400, zodMessage(r.error)); return null; }
    return r.data;
  }

  return async function handleAgent(req: IncomingMessage, res: ServerResponse, u: URL, p: string[], m: string | undefined): Promise<boolean> {
    if (p[1] !== 'agent') return false;
    const r = p.slice(2);

    // ---------- 總覽 ----------
    if (m === 'GET' && r[0] === 'overview' && r.length === 1) {
      const t = readTeaching();
      const day = today();
      const term = currentTerm(t, day);
      const week = weekSchedule(t, day);
      const todos = allTodos(true);
      send(res, {
        app: 'Javis Studio', version: deps.appVersion || '', today: iso(day), weekday: ['週日', '週一', '週二', '週三', '週四', '週五', '週六'][day.getDay()],
        currentTerm: term ? { termId: term.id, name: term.name || '' } : null,
        schoolWeeks: schoolWeeks(t, day),
        thisWeek: week,
        dueTodos: todos.filter(x => x.due).slice(0, 30),
        openTodoCount: todos.length,
        projects: userProjects().map(x => ({ projectId: x.id, name: x.name || '未命名專案' })),
        ideaCount: readIdeas().length,
      });
      return true;
    }

    // ---------- 行程 ----------
    if (m === 'GET' && r[0] === 'week' && r.length === 1) {
      const d = u.searchParams.get('date') || '';
      if (d && !DATE_RE.test(d)) { err(res, 400, '日期格式要是 YYYY-MM-DD'); return true; }
      const t = readTeaching();
      const at = d ? parseDate(d) : today();
      const week = weekSchedule(t, at);
      const a = iso(mondayOf(at));
      const b = week.to;
      send(res, { ...week, schoolWeeks: schoolWeeks(t, at), dueTodos: allTodos(true).filter(x => x.due && String(x.due) >= a && String(x.due) <= b) });
      return true;
    }
    if (r[0] === 'events') {
      if (m === 'POST' && r.length === 1) {
        const b = await body(req, res, eventCreate);
        if (!b) return true;
        const t = readTeaching();
        const ev: TeachEvent = { id: uid('ev'), ...b, by: 'claude' };
        t.events.push(ev);
        saveTeaching(t);
        send(res, { ok: true, event: ev });
        return true;
      }
      const id = r[1] || '';
      if (r.length === 2 && ID_RE.test(id) && (m === 'PATCH' || m === 'DELETE')) {
        const t = readTeaching();
        const i = t.events.findIndex(e => e.id === id);
        if (i < 0) { err(res, 404, '找不到這個行程'); return true; }
        if (m === 'DELETE') {
          const [gone] = t.events.splice(i, 1);
          saveTeaching(t);
          send(res, { ok: true, deleted: gone });
          return true;
        }
        const b = await body(req, res, eventPatch);
        if (!b) return true;
        Object.assign(t.events[i], b);
        saveTeaching(t);
        send(res, { ok: true, event: t.events[i] });
        return true;
      }
    }

    // ---------- 教學 ----------
    if (m === 'GET' && r[0] === 'courses' && r.length === 1) {
      const t = readTeaching();
      const termId = u.searchParams.get('term') || '';
      const term = termId ? t.terms.find(x => x.id === termId) : currentTerm(t);
      const terms = t.terms.map(x => {
        const [a, b] = termRange(t, x);
        return { termId: x.id, name: x.name || '', from: iso(a), to: iso(b), current: x.id === term?.id };
      });
      const list = u.searchParams.get('all') === '1' ? t.courses : t.courses.filter(c => c.term === term?.id);
      send(res, { terms, courses: list.map(c => courseSummary(t, c)) });
      return true;
    }
    if (r[0] === 'courses' && ID_RE.test(r[1] || '')) {
      const t = readTeaching();
      const c = t.courses.find(x => x.id === r[1]);
      if (!c) { err(res, 404, '找不到這門課'); return true; }
      if (m === 'GET' && r.length === 2) {
        send(res, { ...courseSummary(t, c), kind: c.kind === 'adhoc' ? '不定期' : '每週', plan: coursePlan(t, c) });
        return true;
      }
      // PATCH /courses/:cid/weeks/:n  或  /courses/:cid/sessions/:sid
      if (m === 'PATCH' && r.length === 4 && (r[2] === 'weeks' || r[2] === 'sessions')) {
        let item: TeachWeek;
        if (r[2] === 'weeks') {
          if (c.kind === 'adhoc') { err(res, 400, '這門課是不定期的，請用 sessions'); return true; }
          const n = Number(r[3]);
          const term = t.terms.find(x => x.id === c.term);
          if (!Number.isInteger(n) || n < 1 || n > 40 || !term) { err(res, 400, '週次錯誤'); return true; }
          c.weeks = c.weeks || {};
          item = c.weeks[n] = c.weeks[n] || {};
        } else {
          const s = (c.sessions || []).find(x => x.id === r[3]);
          if (!s) { err(res, 404, '找不到這一次上課'); return true; }
          item = s;
        }
        const b = await body(req, res, weekPatch);
        if (!b) return true;
        if (b.topic !== undefined) item.topic = b.topic;
        if (b.materials !== undefined) item.mat = b.materials;
        if (b.homework !== undefined) item.hw = b.homework;
        if (b.note !== undefined) item.note = b.note;
        if (b.status !== undefined) item.st = b.status;
        if (b.weekType !== undefined) item.type = b.weekType === 'class' ? '' : b.weekType;
        saveTeaching(t);
        send(res, {
          ok: true,
          item: { topic: item.topic || '', materials: item.mat || '', homework: item.hw || '', note: item.note || '', status: WEEK_STATUS[item.st || 'todo'], weekType: WEEK_TYPE[item.type || ''] },
        });
        return true;
      }
    }

    // ---------- 點子 ----------
    if (r[0] === 'ideas') {
      if (m === 'GET' && r.length === 1) {
        const q = (u.searchParams.get('q') || '').toLowerCase();
        const list = readIdeas().filter(x => !q || JSON.stringify([x.title, x.desc, x.tags, x.notes]).toLowerCase().includes(q));
        send(res, list.map(x => ideaView(x)));
        return true;
      }
      if (m === 'POST' && r.length === 1) {
        const b = await body(req, res, ideaCreate);
        if (!b) return true;
        const ideas = readIdeas();
        const t = now();
        const x = { id: uid('i'), title: b.title, desc: b.desc, tags: b.tags, src: { kind: 'claude', text: '' }, st: 'idea', at: t, upd: t, rq: { bg: '', gap: '', q: '', contrib: '' }, notes: '', clips: [], reading: [] };
        ideas.unshift(x);
        saveIdeas(ideas);
        send(res, { ok: true, idea: ideaView(x, true) });
        return true;
      }
      const id = r[1] || '';
      if (r.length === 2 && ID_RE.test(id)) {
        const ideas = readIdeas();
        const x = ideas.find(i => i.id === id);
        if (!x) { err(res, 404, '找不到這個點子'); return true; }
        if (m === 'GET') { send(res, ideaView(x, true)); return true; }
        if (m === 'PATCH') {
          const b = await body(req, res, ideaPatch);
          if (!b) return true;
          const { appendNote, ...rest } = b;
          Object.assign(x, rest);
          if (appendNote) x.notes = (x.notes ? String(x.notes) + '\n\n' : '') + appendNote;
          x.upd = now();
          saveIdeas(ideas);
          send(res, { ok: true, idea: ideaView(x, true) });
          return true;
        }
      }
    }

    // ---------- 專案、稿件待改 ----------
    if (m === 'GET' && r[0] === 'projects' && r.length === 1) {
      send(res, userProjects().map(x => ({ projectId: x.id, name: x.name || '未命名專案', inbox: !!x.inbox })));
      return true;
    }
    if (r[0] === 'projects' && ID_RE.test(r[1] || '')) {
      const pid = r[1];
      if (deps.papers && pid === deps.papers.inboxId && r[2] === 'papers') deps.papers.ensureInbox();
      if (!projects.exists(pid)) { err(res, 404, '沒有這個專案'); return true; }
      if (m === 'GET' && r.length === 2) {
        const pr = projects.load(pid);
        const meta = isRecord(pr?.meta) ? pr.meta : {};
        const tabs = Object.values(pr?.tabs || {}) as Array<Record<string, unknown>>;
        const ms = readMs(pid);
        send(res, {
          projectId: pid, name: meta.name || '未命名專案',
          canvasTabs: tabs.map(x => ({
            name: (Array.isArray(meta.tabs) ? (meta.tabs as Array<Record<string, unknown>>).find(y => y.id === x.id)?.name : '') || '',
            goal: x.goal || '',
            nodes: (Array.isArray(x.nodes) ? x.nodes as Array<Record<string, unknown>> : []).map(n => n.title).filter(Boolean),
          })),
          papers: allPapers().filter(x => x.pid === pid).map(x => ({ title: x.title, authors: x.authors, year: x.year, venue: x.venue, status: x.status })),
          references: Object.values(pr?.refs || {}).length,
          manuscripts: ms.docs.map(d => ({ docId: d.id, title: d.title || '', versions: ms.versions.filter(v => isRecord(v) && v.doc === d.id).length })),
          todos: ms.todos.filter(isRecord).map(x => todoView(pid, ms, x)),
        });
        return true;
      }
      if (r[2] === 'papers' && m === 'POST' && r.length === 3) {
        const pp = deps.papers;
        if (!pp) { err(res, 400, '這個環境不能加入論文'); return true; }
        const b = await body(req, res, paperAdd);
        if (!b) return true;
        const refs = projects.items(pid, 'refs') as Record<string, Record<string, unknown>>;
        // 已經有同一篇（同 arXiv 編號或同網址）就不重複下載
        const ax = arxivId(b.src);
        const dup = Object.values(refs).find(x => (ax && arxivId(String(x.link || '') + ' ' + String(x.key || '').replace(/^arxiv(\d{4})(\d+)/, '$1.$2')) === ax) || (!!x.link && x.link === b.src));
        if (dup) {
          send(res, { ok: true, already: true, paper: { projectId: pid, paperId: dup.id, title: dup.title || '', authors: dup.authors || '', year: dup.year || '', key: dup.key || '' } });
          return true;
        }
        const rid = uid('r');
        const k0 = ax ? 'arxiv' + ax.replace('.', '') : 'paper' + now().toString(36).slice(-4);
        const link = /^https?:/.test(b.src) ? b.src : /^10\./.test(b.src) ? 'https://doi.org/' + b.src : '';
        const ref: Record<string, unknown> = {
          id: rid, key: k0, title: b.title || '', authors: '', year: '', venue: '', link, note: b.note || '',
          publisher: '', rank: '', rankSrc: '', cites: '', src: 'claude',
          autoMeta: { key: k0, title: b.title || '', authors: '', year: '', venue: '' },
        };
        projects.saveItem(pid, 'refs', rid, ref);
        let saved;
        let meta: Record<string, unknown> | null = null;
        try {
          const got = await pp.resolvePdf(b.src);
          saved = await pp.savePdf(pid, rid, got.buf, got.source);
          meta = (got.meta || saved.found || null) as Record<string, unknown> | null;
        } catch (e) {
          projects.deleteItem(pid, 'refs', rid);
          try { pp.removePaper(pid, rid); } catch { /* 沒有檔案 */ }
          err(res, 400, e instanceof Error ? e.message : String(e));
          return true;
        }
        if (meta) {
          for (const f of ['title', 'authors', 'year', 'venue'] as const) {
            if (meta[f] && (!ref[f] || f !== 'title')) ref[f] = String(meta[f]);
          }
          if (meta.link && !ref.link) ref.link = String(meta.link);
          if (meta.title || meta.authors) ref.key = genKey(ref as { authors?: string; year?: string; title?: string }, new Set(Object.values(refs).map(x => String(x.key || ''))));
          ref.autoMeta = { key: ref.key, title: ref.title, authors: ref.authors, year: ref.year, venue: ref.venue };
          projects.saveItem(pid, 'refs', rid, ref);
        }
        changes.bump('proj:' + pid, 'agent');
        send(res, {
          ok: true,
          paper: { projectId: pid, project: projectName(pid), paperId: rid, key: ref.key, title: ref.title || '', authors: ref.authors || '', year: ref.year || '', venue: ref.venue || '', pages: saved.pages || 0, abstract: meta?.abstract || '' },
        });
        return true;
      }
      if (r[2] === 'todos') {
        if (m === 'POST' && r.length === 3) {
          const b = await body(req, res, todoCreate);
          if (!b) return true;
          const ms = readMs(pid);
          const docId = b.docId || (ms.docs.length === 1 ? String(ms.docs[0].id) : '');
          if (!docId || !ms.docs.some(d => d.id === docId)) {
            err(res, 400, ms.docs.length ? '請指定是哪份稿件（docId）：' + ms.docs.map(d => `${d.id}（${d.title || '未命名'}）`).join('、') : '這個專案還沒有稿件，請先在 Javis Studio 建立稿件');
            return true;
          }
          const t = { id: uid('td'), doc: docId, text: b.text, sec: b.section, st: 'todo', src: 'claude', at: now(), ...(b.due ? { due: b.due } : {}) };
          ms.todos.push(t);
          saveMs(pid, ms);
          send(res, { ok: true, todo: todoView(pid, ms, t) });
          return true;
        }
        if (m === 'PATCH' && r.length === 4 && ID_RE.test(r[3])) {
          const ms = readMs(pid);
          const t = ms.todos.find(x => isRecord(x) && x.id === r[3]);
          if (!t) { err(res, 404, '找不到這個待改事項'); return true; }
          const b = await body(req, res, todoPatch);
          if (!b) return true;
          if (b.text !== undefined) t.text = b.text;
          if (b.section !== undefined) t.sec = b.section;
          if (b.status !== undefined) t.st = b.status;
          if (b.due !== undefined) t.due = b.due;
          if (b.reply !== undefined) t.reply = b.reply;
          saveMs(pid, ms);
          send(res, { ok: true, todo: todoView(pid, ms, t) });
          return true;
        }
      }
    }
    if (m === 'GET' && r[0] === 'todos' && r.length === 1) {
      send(res, allTodos(u.searchParams.get('all') !== '1'));
      return true;
    }

    // ---------- 搜尋 ----------
    if (m === 'GET' && r[0] === 'search' && r.length === 1) {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      if (!q) { err(res, 400, '請給搜尋字'); return true; }
      const hit = (...xs: unknown[]) => xs.some(x => String(x || '').toLowerCase().includes(q));
      const t = readTeaching();
      send(res, {
        projects: userProjects().filter(x => hit(x.name)).map(x => ({ projectId: x.id, name: x.name })),
        papers: allPapers().filter(x => hit(x.title, x.authors, x.venue, x.key)).slice(0, 30).map(x => ({ projectId: x.pid, project: x.project, title: x.title, authors: x.authors, year: x.year })),
        ideas: readIdeas().filter(x => hit(x.title, x.desc, x.notes, JSON.stringify(x.tags || []))).map(x => ideaView(x)),
        todos: allTodos(false).filter(x => hit(x.text, x.section, x.doc, x.reply)).slice(0, 50),
        courses: t.courses.filter(c => hit(c.name, c.dept, c.room) || Object.values(c.weeks || {}).some(w => hit(w.topic, w.hw, w.note, w.mat)) || (c.sessions || []).some(s => hit(s.topic, s.hw, s.note, s.mat))).map(c => courseSummary(t, c)),
        events: t.events.filter(e => hit(e.title, e.org, e.place, e.note)).map(e => ({ eventId: e.id, title: e.title, date: e.date, start: e.start || '', kind: EVENT_KIND[e.kind || ''] || '行程' })),
      });
      return true;
    }

    err(res, 404, '找不到');
    return true;
  };
}
