import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ID_RE as DEFAULT_ID_RE } from '../../validation.ts';

export interface BackupSettingsLike {
  dir?: string;
  enabled?: boolean;
  last?: number;
  lastError?: string;
}

export interface BackupRoutesDeps {
  bk: () => BackupSettingsLike;
  saveConf: () => void;
  updateBackup: (body: Record<string, unknown>) => BackupSettingsLike;
  backupStatus: () => Record<string, unknown>;
  makeBackup: (opts?: { only?: string; force?: boolean }) => unknown;
  projectHistory: (pid: string) => unknown;
  readBackupFile: (pid: string, file: string) => unknown;
  projectFolder: (root: string, pid: string, name: string, create: boolean) => string | null;
  projects: { getMeta: (pid: string) => unknown };
  suggestBackupDir: () => { dir: string; kind: string };
  readBody: (req: IncomingMessage) => Promise<unknown>;
  sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void;
  err: (res: ServerResponse, code: number, msg: string) => void;
  chooseDirectory?: ((defaultPath: string) => Promise<{ canceled: boolean; filePaths: string[] }>) | null;
  openPath?: ((dir: string) => unknown) | null;
  ID_RE?: RegExp;
}

export function createBackupRoutes(deps: BackupRoutesDeps) {
  const {
    bk, saveConf, updateBackup, backupStatus, makeBackup,
    projectHistory, readBackupFile, projectFolder, projects,
    suggestBackupDir, readBody, sendJSON, err,
    chooseDirectory = null, openPath = null,
  } = deps;
  const idRe = deps.ID_RE || DEFAULT_ID_RE;

  return async function handleBackup(
    req: IncomingMessage,
    res: ServerResponse,
    p: string[],
    m: string | undefined,
  ): Promise<boolean> {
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
      let body: unknown;
      try { body = await readBody(req); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) { err(res, 400, '格式錯誤'); return true; }
      const payload = body as Record<string, unknown>;
      let b: BackupSettingsLike;
      try { b = updateBackup(payload); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
      if (b.enabled && b.dir && (!b.last || payload.dir !== undefined)) {
        try { makeBackup(); } catch (e) { b.lastError = String(e instanceof Error ? e.message : e); saveConf(); }
      }
      sendJSON(res, backupStatus());
      return true;
    }
    if (m === 'POST' && p[2] === 'now') {
      let body: Record<string, unknown> = {};
      try {
        const parsed = await readBody(req);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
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
      let body: Record<string, unknown> = {};
      try {
        const parsed = await readBody(req);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
      } catch { /* 沒有內容 */ }
      const b = bk();
      if (openPath && b.dir) {
        let d = b.dir;
        const pid = typeof body.pid === 'string' ? body.pid : '';
        if (pid && idRe.test(pid)) {
          const meta = projects.getMeta(pid) as Record<string, unknown> | null;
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
