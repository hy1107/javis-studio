'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readJSON, writeJSON } = require('../../../infrastructure/storage/json-files.cjs');
const { ID_RE } = require('../../validation.cjs');

const BOOKS = 'books';

/**
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @typedef {import('node:http').IncomingMessage} IncomingMessage
 * @typedef {import('node:http').ServerResponse} ServerResponse
 * @typedef {ReturnType<typeof import('../../../infrastructure/storage/project-repository.cjs').createProjectRepository>} ProjectRepository
 * @typedef {{
 *   hasPdf?: boolean,
 *   meta?: { title?: string },
 *   pages?: number,
 *   status?: string,
 *   lastPage?: number,
 *   addedAt?: number,
 *   trans?: unknown
 * }} PaperListEntry
 * @typedef {{
 *   book: Record<string, unknown>,
 *   summary: Record<string, unknown>,
 *   quiz: Record<string, { attempts?: unknown[] } & Record<string, unknown>>,
 *   cards: Record<string, unknown>[],
 *   time: Record<string, number>
 * }} StudyData
 * @typedef {{
 *   projects: ProjectRepository,
 *   trashDir: string,
 *   maxPdf: number,
 *   paperDir: (pid: string, rid: string) => string,
 *   listPapers: (pid: string) => Record<string, PaperListEntry>,
 *   readPaper: (pid: string, rid: string) => Record<string, unknown> | null,
 *   savePdf: (pid: string, rid: string, buf: Buffer, name: string) => Promise<{ found?: { title?: string, authors?: string } | null } & Record<string, unknown>>,
 *   cancelPaper: (pid: string, rid: string) => void,
 *   restoreClips: (pid: string, clips: unknown) => void,
 *   restorePapers: (pid: string, papers: Record<string, unknown>, wantRids: string[], synth: unknown) => unknown,
 *   readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>,
 *   readRaw: (req: IncomingMessage, max: number) => Promise<Buffer>,
 *   sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void,
 *   err: (res: ServerResponse, code: number, msg: string) => void,
 *   now?: () => number
 * }} BooksHandlerDeps
 */

/**
 * @param {BooksHandlerDeps} deps
 */
function createBooksHandler(deps) {
  const {
    projects,
    trashDir,
    maxPdf,
    paperDir,
    listPapers,
    readPaper,
    savePdf,
    cancelPaper,
    restoreClips,
    restorePapers,
    readBody,
    readRaw,
    sendJSON,
    err,
    now = () => Date.now(),
  } = deps;

  function ensureBooks() {
    if (!projects.exists(BOOKS)) {
      const timestamp = now();
      projects.saveMeta(BOOKS, {
        id: BOOKS,
        name: '書櫃',
        books: true,
        lang: 'English',
        cite: 'latex',
        topic: '',
        venue: '',
        tabs: [{ id: 't1', sec: '', name: '筆記' }],
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
    return BOOKS;
  }

  /** @param {string} rid */
  const studyFile = rid => path.join(paperDir(BOOKS, rid), 'study.json');

  /**
   * @param {string} rid
   * @returns {StudyData}
   */
  function readStudy(rid) {
    const raw = readJSON(studyFile(rid));
    const j = isRecord(raw) ? raw : {};
    return {
      book: isRecord(j.book) ? j.book : {},
      summary: isRecord(j.summary) ? j.summary : {},
      quiz: isRecord(j.quiz)
        ? /** @type {StudyData['quiz']} */ (j.quiz)
        : {},
      cards: Array.isArray(j.cards) ? j.cards : [],
      time: isRecord(j.time) ? /** @type {Record<string, number>} */ (j.time) : {},
    };
  }

  function bookList() {
    ensureBooks();
    const refs = /** @type {Record<string, Record<string, unknown>>} */ (projects.items(BOOKS, 'refs'));
    const out = [];
    for (const [rid, s] of Object.entries(listPapers(BOOKS))) {
      const r = refs[rid] || {};
      const p = readPaper(BOOKS, rid) || {};
      const st = readStudy(rid);
      out.push({
        rid,
        hasPdf: s.hasPdf,
        title: r.title || (s.meta && s.meta.title) || '',
        authors: r.authors || '',
        year: r.year || '',
        publisher: r.publisher || r.venue || '',
        pages: s.pages,
        status: s.status,
        lastPage: s.lastPage,
        addedAt: s.addedAt,
        openedAt: p.openedAt || 0,
        trans: s.trans,
        thumb: fs.existsSync(path.join(paperDir(BOOKS, rid), 'thumb.png')),
        book: st.book,
        time: st.time,
        summaries: Object.keys(st.summary),
        quizzes: Object.fromEntries(
          Object.entries(st.quiz).map(([k, q]) => [
            k,
            (Array.isArray(q?.attempts) ? q.attempts : []).slice(-1)[0] || null,
          ]),
        ),
        cards: st.cards.length,
      });
    }
    return out;
  }

  /**
   * @param {Buffer} buf
   * @param {string} name
   */
  async function addBook(buf, name) {
    ensureBooks();
    const rid = 'b' + now().toString(36) + Math.random().toString(36).slice(2, 6);
    const s = await savePdf(BOOKS, rid, buf, name);
    const title = (s.found && s.found.title) || String(name || '').replace(/\.pdf$/i, '') || '未命名的書';
    const existingRefs = /** @type {Record<string, Record<string, unknown>>} */ (projects.items(BOOKS, 'refs'));
    const keys = new Set(Object.values(existingRefs).map(x => x.key));
    let key = 'book' + rid.slice(-4);
    while (keys.has(key)) key += 'x';
    projects.saveItem(BOOKS, 'refs', rid, {
      id: rid,
      key,
      title,
      authors: (s.found && s.found.authors) || '',
      year: '',
      venue: '',
      link: '',
      note: '',
      publisher: '',
      rank: '',
      rankSrc: '',
      cites: '',
      kind: 'book',
    });
    writeJSON(studyFile(rid), {
      book: { shelf: 'want', lists: [], chapters: null, done: {} },
      summary: {},
      quiz: {},
      cards: [],
      time: {},
    });
    return { rid, title };
  }

  /**
   * 把書的某一章加到專案的文獻庫
   * @param {string} rid
   * @param {string} pid
   * @param {string} ch
   */
  function bookToProject(rid, pid, ch) {
    if (!ID_RE.test(pid) || pid === BOOKS || !projects.exists(pid)) throw new Error('沒有這個專案');
    const refRaw = projects.getItem(BOOKS, 'refs', rid);
    if (!isRecord(refRaw)) throw new Error('找不到這本書');
    const st = readStudy(rid);
    const chapters = Array.isArray(st.book.chapters) ? st.book.chapters : [];
    const c = ch ? chapters.find(x => isRecord(x) && x.id === ch) : null;
    const last = String(refRaw.authors || '').split(';')[0].trim().split(/\s+/).pop() || 'book';
    const base = (last + String(refRaw.year || '')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'book';
    const targetRefs = /** @type {Record<string, Record<string, unknown>>} */ (projects.items(pid, 'refs'));
    const keys = new Set(Object.values(targetRefs).map(x => x.key));
    let key = base;
    let i = 2;
    while (keys.has(key)) key = base + '_' + i++;
    const id = 'r' + now().toString(36) + Math.random().toString(36).slice(2, 6);
    const note = isRecord(c) ? `書中章節：${c.title}（PDF 第 ${c.start}–${c.end} 頁）` : '整本書';
    projects.saveItem(pid, 'refs', id, {
      id,
      key,
      title: refRaw.title || '',
      authors: refRaw.authors || '',
      year: refRaw.year || '',
      venue: refRaw.publisher || '',
      link: '',
      note,
      publisher: refRaw.publisher || '',
      rank: '',
      rankSrc: '',
      cites: '',
      kind: 'book',
    });
    return { id, key };
  }

  /**
   * 概念卡放到專案畫布：加一段「給 AI 寫作時參考」的文字
   * @param {string} pid
   * @param {string} tid
   * @param {unknown} text
   */
  function noteToCanvas(pid, tid, text) {
    if (!ID_RE.test(pid) || !ID_RE.test(tid)) throw new Error('格式錯誤');
    const tabRaw = projects.getItem(pid, 'tabs', tid);
    if (!isRecord(tabRaw)) throw new Error('找不到這個頁籤');
    const notes = Array.isArray(tabRaw.notes) ? tabRaw.notes : [];
    const tabNodes = Array.isArray(tabRaw.nodes) ? tabRaw.nodes : [];
    const nodes = tabNodes.concat(notes);
    const y = nodes.reduce((max, n) => Math.max(max, (Number(isRecord(n) ? n.y : 0) || 0) + 140), 60);
    notes.push({
      id: 'x' + now().toString(36),
      kind: 'note',
      text: String(text || '').slice(0, 4000),
      x: 60,
      y: Math.min(y, 2400),
      w: 320,
      size: 'm',
      color: 1,
      ai: true,
    });
    tabRaw.notes = notes;
    if (!projects.saveItem(pid, 'tabs', tid, tabRaw)) throw new Error('沒有這個專案');
    const meta = projects.getMeta(pid);
    if (isRecord(meta)) projects.saveMeta(pid, { ...meta, updatedAt: now() });
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {string[]} p
   * @param {string | undefined} m
   * @param {URL} u
   */
  async function handleBooks(req, res, p, m, u) {
    if (m === 'GET' && p.length === 2) return sendJSON(res, bookList());
    if (m === 'POST' && p.length === 2) return sendJSON(res, { pid: ensureBooks() });
    if (m === 'POST' && p.length === 3 && p[2] === 'add') {
      let buf;
      try {
        buf = await readRaw(req, maxPdf + 1);
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
      try {
        return sendJSON(res, await addBook(buf, decodeURIComponent(u.searchParams.get('name') || '')));
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
    }
    if (m === 'POST' && p.length === 3 && p[2] === 'restore') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
      ensureBooks();
      let added = 0;
      const refsObj = isRecord(body.refs) ? body.refs : {};
      for (const [rid, r] of Object.entries(refsObj)) {
        if (ID_RE.test(rid) && isRecord(r) && !projects.hasItem(BOOKS, 'refs', rid)) {
          projects.saveItem(BOOKS, 'refs', rid, { ...r, id: rid });
          added++;
        }
      }
      const papersObj = isRecord(body.papers) ? body.papers : {};
      const papers = Object.fromEntries(
        Object.entries(papersObj).filter(
          ([rid]) => ID_RE.test(rid) && !fs.existsSync(path.join(paperDir(BOOKS, rid), 'paper.json')),
        ),
      );
      if (body.clips) restoreClips(BOOKS, body.clips);
      return sendJSON(res, { added, found: restorePapers(BOOKS, papers, [], null) });
    }
    if (m === 'GET' && p.length === 3 && p[2] === 'cards') {
      const out = [];
      for (const b of bookList()) {
        for (const c of readStudy(b.rid).cards) {
          out.push({ ...c, rid: b.rid, book: b.title });
        }
      }
      return sendJSON(res, out);
    }
    if (m === 'POST' && p.length === 3 && p[2] === 'tocanvas') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
      try {
        noteToCanvas(String(body.pid || ''), String(body.tid || ''), body.text);
        return sendJSON(res, { ok: true });
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
    }

    const rid = p[2] || '';
    if (!ID_RE.test(rid) || !fs.existsSync(paperDir(BOOKS, rid))) {
      return err(res, 404, '找不到這本書');
    }
    if (p[3] === 'study') {
      if (m === 'GET') return sendJSON(res, readStudy(rid));
      if (m === 'PUT') {
        let body;
        try {
          body = await readBody(req);
        } catch (e) {
          return err(res, 400, errorMessage(e));
        }
        const st = readStudy(rid);
        if (isRecord(body.book)) st.book = { ...st.book, ...body.book };
        for (const k of /** @type {const} */ (['summary', 'quiz'])) {
          const section = body[k];
          if (isRecord(section)) {
            for (const [ch, v] of Object.entries(section)) {
              if (v === null) delete st[k][ch];
              else /** @type {Record<string, unknown>} */ (st[k])[ch] = v;
            }
          }
        }
        if (Array.isArray(body.cards)) st.cards = body.cards.slice(0, 5000);
        if (
          isRecord(body.time) &&
          typeof body.time.day === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(body.time.day) &&
          Number(body.time.secs) > 0
        ) {
          st.time[body.time.day] = (st.time[body.time.day] || 0) + Math.min(3600, Math.round(Number(body.time.secs)));
        }
        writeJSON(studyFile(rid), st);
        if (isRecord(body.info)) {
          const existing = projects.getItem(BOOKS, 'refs', rid);
          /** @type {Record<string, unknown>} */
          const r = isRecord(existing) ? { ...existing } : { id: rid };
          for (const k of ['title', 'authors', 'year', 'publisher']) {
            if (body.info[k] !== undefined) r[k] = String(body.info[k]).slice(0, 400);
          }
          projects.saveItem(BOOKS, 'refs', rid, r);
        }
        return sendJSON(res, st);
      }
    }
    if (m === 'POST' && p[3] === 'cite') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
      try {
        return sendJSON(res, bookToProject(rid, String(body.pid || ''), body.ch ? String(body.ch) : ''));
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
    }
    if (m === 'DELETE' && p.length === 3) {
      cancelPaper(BOOKS, rid);
      fs.mkdirSync(trashDir, { recursive: true });
      fs.renameSync(paperDir(BOOKS, rid), path.join(trashDir, `book-${rid}-${now()}`));
      projects.deleteItem(BOOKS, 'refs', rid);
      return sendJSON(res, { ok: true });
    }
    return err(res, 404, '找不到');
  }

  return handleBooks;
}

module.exports = { BOOKS, createBooksHandler };
