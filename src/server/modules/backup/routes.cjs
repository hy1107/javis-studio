'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ID_RE: DEFAULT_ID_RE } = require('../../validation.cjs');

/**
 * @typedef {{
 *   bk: () => { dir?: string, enabled?: boolean, last?: number, lastError?: string },
 *   saveConf: () => void,
 *   updateBackup: (body: Record<string, unknown>) => { dir?: string, enabled?: boolean, last?: number, lastError?: string },
 *   backupStatus: () => Record<string, unknown>,
 *   makeBackup: (opts?: { only?: string, force?: boolean }) => unknown,
 *   projectHistory: (pid: string) => unknown,
 *   readBackupFile: (pid: string, file: string) => unknown,
 *   projectFolder: (root: string, pid: string, name: string, create: boolean) => string | null,
 *   projects: { getMeta: (pid: string) => Record<string, unknown> | null },
 *   suggestBackupDir: () => { dir: string, kind: string },
 *   readBody: (req: import('node:http').IncomingMessage) => Promise<unknown>,
 *   sendJSON: (res: import('node:http').ServerResponse, obj: unknown, code?: number) => void,
 *   err: (res: import('node:http').ServerResponse, code: number, msg: string) => void,
 *   chooseDirectory?: ((defaultPath: string) => Promise<{ canceled: boolean, filePaths: string[] }>) | null,
 *   openPath?: ((dir: string) => unknown) | null,
 *   ID_RE?: RegExp,
 * }} BackupRoutesDeps
 */

/**
 * @param {BackupRoutesDeps} deps
 */
function createBackupRoutes(deps) {
  const {
    bk, saveConf, updateBackup, backupStatus, makeBackup,
    projectHistory, readBackupFile, projectFolder, projects,
    suggestBackupDir, readBody, sendJSON, err,
    chooseDirectory = null, openPath = null,
  } = deps;
  const idRe = deps.ID_RE || DEFAULT_ID_RE;

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} p
   * @param {string | undefined} m
   * @returns {Promise<boolean>}
   */
  return async function handleBackup(req, res, p, m) {
    if (p[1] !== 'backup') return false;
    if (m === 'GET' && p.length === 2) {
      sendJSON(res, backupStatus());
      return true;
    }
    if (m === 'POST' && p[2] === 'choose') {
      if (!chooseDirectory) { err(res, 400, '只有桌面版可以選資料夾'); return true; }
      const defaultPath = bk().dir || path.dirname(suggestBackupDir().dir);
      const r = await chooseDirectory(defaultPath);
      sendJSON(res, r.canceled || !r.filePaths[0] ? { canceled: true } : { path: r.filePaths[0] });
      return true;
    }
    if (m === 'POST' && p[2] === 'set') {
      /** @type {unknown} */
      let body;
      try { body = await readBody(req); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) { err(res, 400, '格式錯誤'); return true; }
      const payload = /** @type {Record<string, unknown>} */ (body);
      let b;
      try { b = updateBackup(payload); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
      if (b.enabled && b.dir && (!b.last || payload.dir !== undefined)) {
        try { makeBackup(); } catch (e) { b.lastError = String(e instanceof Error ? e.message : e); saveConf(); }
      }
      sendJSON(res, backupStatus());
      return true;
    }
    if (m === 'POST' && p[2] === 'now') {
      /** @type {Record<string, unknown>} */
      let body = {};
      try {
        const parsed = await readBody(req);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = /** @type {Record<string, unknown>} */ (parsed);
      } catch { /* 沒有內容 */ }
      const pid = typeof body.pid === 'string' ? body.pid : '';
      const only = pid && idRe.test(pid) ? pid : '';
      try {
        const r = makeBackup({ only, force: !!only });
        sendJSON(res, { ...backupStatus(), made: r });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        bk().lastError = msg.slice(0, 300);
        saveConf();
        err(res, 500, '備份失敗：' + msg);
      }
      return true;
    }
    if (m === 'GET' && p[2] === 'history' && idRe.test(p[3] || '')) {
      sendJSON(res, projectHistory(p[3]));
      return true;
    }
    if (m === 'GET' && p[2] === 'file' && idRe.test(p[3] || '') && p[4]) {
      const j = readBackupFile(p[3], p[4]);
      if (j) sendJSON(res, j);
      else err(res, 404, '找不到這份備份');
      return true;
    }
    if (m === 'POST' && p[2] === 'reveal') {
      /** @type {Record<string, unknown>} */
      let body = {};
      try {
        const parsed = await readBody(req);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = /** @type {Record<string, unknown>} */ (parsed);
      } catch { /* 沒有內容 */ }
      const b = bk();
      if (openPath && b.dir) {
        let d = b.dir;
        const pid = typeof body.pid === 'string' ? body.pid : '';
        if (pid && idRe.test(pid)) {
          const meta = projects.getMeta(pid);
          const f = projectFolder(b.dir, pid, meta ? String(meta.name || '') : '', false);
          if (f) d = path.join(b.dir, f);
        }
        fs.mkdirSync(d, { recursive: true });
        openPath(d);
      }
      sendJSON(res, { ok: true });
      return true;
    }
    return false;
  };
}

module.exports = { createBackupRoutes };
