'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readJSON, writeJSON, listDir } = require('../../../infrastructure/storage/json-files.cjs');
const { ID_RE: DEFAULT_ID_RE } = require('../../validation.cjs');

const MAX_MS_FILE_BYTES = 200 * 1024 * 1024;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ZIP_MAGIC = 0x04034b50;

/**
 * @typedef {import('node:http').IncomingMessage} IncomingMessage
 * @typedef {import('node:http').ServerResponse} ServerResponse
 *
 * @typedef {{
 *   exists: (pid: string) => boolean,
 *   getMeta: (pid: string) => Record<string, unknown> | null,
 * }} ProjectStore
 *
 * @typedef {{
 *   projDir: string,
 *   projects: ProjectStore,
 *   readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>,
 *   readRaw: (req: IncomingMessage, max: number) => Promise<Buffer>,
 *   sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void,
 *   err: (res: ServerResponse, code: number, msg: string) => void,
 *   ID_RE?: RegExp,
 *   parseDocx?: (buf: Buffer) => unknown,
 *   openFile?: ((filePath: string) => Promise<string>) | null,
 *   tmpDir?: string,
 * }} ManuscriptHandlerDeps
 *
 * @typedef {{ id?: string, title?: string }} ManuscriptDoc
 * @typedef {{ id?: string, doc?: string, text?: string, sec?: string, due?: string, st?: string }} ManuscriptTodo
 * @typedef {{ docs?: ManuscriptDoc[], versions?: unknown[], meetings?: unknown[], todos?: ManuscriptTodo[], slides?: unknown[], updatedAt?: number }} ManuscriptData
 * @typedef {{ v?: number, mt?: number, r?: unknown }} ParseCache
 * @typedef {{ id?: string, at?: number, [key: string]: unknown }} ClipMeta
 * @typedef {{ id?: string, name?: string, at?: number, scope?: unknown, papers?: unknown[], [key: string]: unknown }} SynthReport
 */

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
 * Create an HTTP route handler for manuscripts (`ms`), clips (`clips`),
 * synthesis reports (`synth`), and cross-project due items (`ms-due`).
 *
 * Returns `true` when the request path/method is claimed and handled,
 * or `false` when the caller should continue routing.
 *
 * @param {ManuscriptHandlerDeps} deps
 * @returns {(req: IncomingMessage, res: ServerResponse, p: string[], m: string) => Promise<boolean>}
 */
function createManuscriptHandler(deps) {
  const {
    projDir,
    projects,
    readBody,
    readRaw,
    sendJSON,
    err,
    ID_RE = DEFAULT_ID_RE,
    parseDocx,
    openFile = null,
    tmpDir = os.tmpdir(),
  } = deps;

  /**
   * 稿件：projects/<pid>/manuscripts/ms.json（版本、討論、待改）＋ <版本 id>.docx / .pdf
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {string[]} p
   * @param {string} m
   */
  async function handleManuscripts(req, res, p, m) {
    const pid = p[2];
    const MD = path.join(projDir, pid, 'manuscripts');
    const MF = path.join(MD, 'ms.json');
    if (!projects.exists(pid)) {
      err(res, 404, '沒有這個專案');
      return true;
    }
    if (p.length === 4 && m === 'GET') {
      sendJSON(res, readJSON(MF) || { docs: [], versions: [], meetings: [], todos: [] });
      return true;
    }
    if (p.length === 4 && m === 'PUT') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        err(res, 400, errorMessage(e));
        return true;
      }
      if (!isRecord(body) || !Array.isArray(body.versions)) {
        err(res, 400, '格式錯誤');
        return true;
      }
      writeJSON(MF, {
        docs: body.docs || [],
        versions: body.versions,
        meetings: body.meetings || [],
        todos: body.todos || [],
        slides: Array.isArray(body.slides) ? body.slides : [],
        updatedAt: Date.now(),
      });
      sendJSON(res, { ok: true });
      return true;
    }

    const vid = p[5] || '';
    if (p[4] === 'file' && ID_RE.test(vid)) {
      const fileOf = () => ['docx', 'pdf'].map(x => path.join(MD, vid + '.' + x)).find(f => fs.existsSync(f));
      if (m === 'POST') {
        let buf;
        try {
          buf = await readRaw(req, MAX_MS_FILE_BYTES);
        } catch (e) {
          err(res, 400, errorMessage(e));
          return true;
        }
        const ext = buf.subarray(0, 4).toString('latin1') === '%PDF'
          ? 'pdf'
          : (buf.length >= 4 && buf.readUInt32LE(0) === ZIP_MAGIC)
            ? 'docx'
            : '';
        if (!ext) {
          err(res, 400, '請上傳 Word（.docx）或 PDF 檔；舊版 .doc 請先在 Word 另存成 .docx');
          return true;
        }
        fs.mkdirSync(MD, { recursive: true });
        for (const x of ['docx', 'pdf']) fs.rmSync(path.join(MD, vid + '.' + x), { force: true });
        fs.rmSync(path.join(MD, vid + '.parse.json'), { force: true });
        fs.writeFileSync(path.join(MD, vid + '.' + ext), buf);
        sendJSON(res, { ext, size: buf.length });
        return true;
      }
      const f = fileOf();
      if (!f) {
        err(res, 404, '找不到這個版本的檔案');
        return true;
      }
      if (m === 'GET') {
        res.writeHead(200, {
          'Content-Type': f.endsWith('.pdf') ? 'application/pdf' : DOCX_MIME,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(f).pipe(res);
        return true;
      }
      if (m === 'DELETE') {
        fs.rmSync(f, { force: true });
        fs.rmSync(path.join(MD, vid + '.parse.json'), { force: true });
        sendJSON(res, { ok: true });
        return true;
      }
    }

    if (p[4] === 'parse' && ID_RE.test(vid) && m === 'GET') {
      const f = path.join(MD, vid + '.docx');
      const cf = path.join(MD, vid + '.parse.json');
      if (!fs.existsSync(f)) {
        err(res, 404, '這個版本沒有 Word 檔');
        return true;
      }
      const mt = fs.statSync(f).mtimeMs;
      const c = /** @type {ParseCache | null} */ (readJSON(cf));
      if (c && c.mt === mt && c.v === 1) {
        sendJSON(res, c.r);
        return true;
      }
      try {
        if (!parseDocx) throw new Error('未設定 Word 解析器');
        const r = parseDocx(fs.readFileSync(f));
        writeJSON(cf, { v: 1, mt, r });
        sendJSON(res, r);
      } catch (e) {
        err(res, 400, '讀不出這個 Word 檔：' + errorMessage(e));
      }
      return true;
    }

    if (p[4] === 'open' && ID_RE.test(vid) && m === 'POST') {
      /** @type {Record<string, unknown>} */
      let body = {};
      try {
        const parsed = await readBody(req);
        if (isRecord(parsed)) body = parsed;
      } catch (_) {
        /* 略過 */
      }
      const f = ['docx', 'pdf'].map(x => path.join(MD, vid + '.' + x)).find(x => fs.existsSync(x));
      if (!f) {
        err(res, 404, '找不到檔案');
        return true;
      }
      if (!openFile) {
        err(res, 400, '只有桌面版可以直接打開');
        return true;
      }
      const tmp = path.join(tmpDir, 'Javis Studio 稿件');
      fs.mkdirSync(tmp, { recursive: true });
      const nm = String(body.name || vid).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || vid;
      const dst = path.join(tmp, nm + path.extname(f));
      fs.copyFileSync(f, dst);
      const e2 = await openFile(dst);
      if (e2) {
        err(res, 400, e2);
        return true;
      }
      sendJSON(res, { ok: true });
      return true;
    }

    err(res, 404, '找不到');
    return true;
  }

  /**
   * 素材夾：專案資料夾/clips/<id>.png＋<id>.json（截取的圖表）
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {string[]} p
   * @param {string} m
   */
  async function handleClips(req, res, p, m) {
    const pid = p[2];
    const CD = path.join(projDir, pid, 'clips');
    if (!projects.exists(pid)) {
      err(res, 404, '沒有這個專案');
      return true;
    }
    if (m === 'GET' && p.length === 4) {
      const list = /** @type {ClipMeta[]} */ (Object.values(listDir(CD)))
        .filter(c => typeof c.id === 'string' && fs.existsSync(path.join(CD, c.id + '.png')))
        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
      sendJSON(res, list);
      return true;
    }
    if (m === 'POST' && p.length === 4) {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        err(res, 400, errorMessage(e));
        return true;
      }
      const buf = Buffer.from(String(body.png || '').replace(/^data:image\/png;base64,/, ''), 'base64');
      if (buf.subarray(1, 4).toString('latin1') !== 'PNG') {
        err(res, 400, '圖片格式錯誤');
        return true;
      }
      const id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      fs.mkdirSync(CD, { recursive: true });
      fs.writeFileSync(path.join(CD, id + '.png'), buf);
      writeJSON(path.join(CD, id + '.json'), { ...(isRecord(body.meta) ? body.meta : {}), id, at: Date.now() });
      sendJSON(res, { id });
      return true;
    }

    const id = String(p[4] || '').replace(/\.png$/, '');
    if (!ID_RE.test(id)) {
      err(res, 404, '找不到');
      return true;
    }
    const f = path.join(CD, id + '.png');
    const jf = path.join(CD, id + '.json');
    if (m === 'GET' && /\.png$/.test(p[4])) {
      if (!fs.existsSync(f)) {
        err(res, 404, '找不到');
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res);
      return true;
    }
    if (m === 'PUT' && p.length === 5) {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        err(res, 400, errorMessage(e));
        return true;
      }
      const c = readJSON(jf);
      if (!isRecord(c)) {
        err(res, 404, '找不到');
        return true;
      }
      writeJSON(jf, { ...c, ...body, id });
      sendJSON(res, { ok: true });
      return true;
    }
    if (m === 'DELETE' && p.length === 5) {
      fs.rmSync(f, { force: true });
      fs.rmSync(jf, { force: true });
      sendJSON(res, { ok: true });
      return true;
    }
    if (m === 'POST' && p[5] === 'copy-to') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        err(res, 400, errorMessage(e));
        return true;
      }
      const to = String(body.to || '');
      if (!ID_RE.test(to) || !projects.exists(to) || !fs.existsSync(f)) {
        err(res, 400, '請選另一個專案');
        return true;
      }
      const nid = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const TD = path.join(projDir, to, 'clips');
      fs.mkdirSync(TD, { recursive: true });
      fs.copyFileSync(f, path.join(TD, nid + '.png'));
      const prev = readJSON(jf);
      writeJSON(path.join(TD, nid + '.json'), { ...(isRecord(prev) ? prev : {}), id: nid, at: Date.now() });
      sendJSON(res, { id: nid });
      return true;
    }

    err(res, 404, '找不到');
    return true;
  }

  /**
   * 文獻綜整報告：專案資料夾/synth/<id>.json
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {string[]} p
   * @param {string} m
   */
  async function handleSynth(req, res, p, m) {
    const pid = p[2];
    const SD = path.join(projDir, pid, 'synth');
    if (!projects.exists(pid)) {
      err(res, 404, '沒有這個專案');
      return true;
    }
    if (m === 'GET' && p.length === 4) {
      const list = /** @type {SynthReport[]} */ (Object.values(listDir(SD)))
        .map(r => ({
          id: r.id,
          name: r.name,
          at: r.at,
          scope: r.scope,
          keys: Array.isArray(r.papers) ? r.papers.length : 0,
        }))
        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
      sendJSON(res, list);
      return true;
    }
    if (p.length === 5 && ID_RE.test(p[4])) {
      if (m === 'GET') {
        const r = readJSON(path.join(SD, p[4] + '.json'));
        if (r) sendJSON(res, r);
        else err(res, 404, '找不到這份綜整');
        return true;
      }
      if (m === 'PUT') {
        let body;
        try {
          body = await readBody(req);
        } catch (e) {
          err(res, 400, errorMessage(e));
          return true;
        }
        writeJSON(path.join(SD, p[4] + '.json'), { ...body, id: p[4] });
        sendJSON(res, { ok: true });
        return true;
      }
      if (m === 'DELETE') {
        fs.rmSync(path.join(SD, p[4] + '.json'), { force: true });
        sendJSON(res, { ok: true });
        return true;
      }
    }

    err(res, 404, '找不到');
    return true;
  }

  /**
   * 各專案稿件裡有預計完成日的待改事項（主頁週行程用）
   * @param {ServerResponse} res
   */
  function handleMsDue(res) {
    /** @type {Array<{ pid: string, project: unknown, doc: string, id: unknown, text: unknown, sec: string, due: string, st: string }>} */
    const out = [];
    /** @type {string[]} */
    let ps = [];
    try {
      ps = fs.readdirSync(projDir);
    } catch (_) {
      /* 沒有專案 */
    }
    for (const pid of ps) {
      if (!ID_RE.test(pid)) continue;
      const ms = /** @type {ManuscriptData | null} */ (readJSON(path.join(projDir, pid, 'manuscripts', 'ms.json')));
      if (!ms || typeof ms !== 'object') continue;
      const meta = projects.getMeta(pid) || {};
      const docs = Array.isArray(ms.docs) ? ms.docs : [];
      for (const t of Array.isArray(ms.todos) ? ms.todos : []) {
        if (t && t.due && (t.st === 'todo' || t.st === 'doing')) {
          const doc = docs.find(d => d && d.id === t.doc);
          out.push({
            pid,
            project: meta.name || '',
            doc: (doc && doc.title) || '',
            id: t.id,
            text: t.text,
            sec: t.sec || '',
            due: t.due,
            st: t.st,
          });
        }
      }
    }
    sendJSON(res, out);
    return true;
  }

  return async function handle(req, res, p, m) {
    if (p[1] === 'projects' && p[3] === 'ms' && ID_RE.test(p[2] || '')) {
      return handleManuscripts(req, res, p, m);
    }
    if (p[1] === 'projects' && p[3] === 'clips' && ID_RE.test(p[2] || '')) {
      return handleClips(req, res, p, m);
    }
    if (p[1] === 'projects' && p[3] === 'synth' && ID_RE.test(p[2] || '')) {
      return handleSynth(req, res, p, m);
    }
    if (p[1] === 'ms-due' && m === 'GET') {
      return handleMsDue(res);
    }
    return false;
  };
}

module.exports = { createManuscriptHandler };
