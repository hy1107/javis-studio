import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ID_RE } from '../../validation.ts';
import { readJSON, writeJSON } from '../../../infrastructure/storage/json-files.ts';
import type { ChangeHub } from '../../changes.ts';

const MAX_TEACHING_FILE_BYTES = 300 * 1024 * 1024;
const DEFAULT_LINKINFO_TIMEOUT_MS = 7000;
const MAX_LINKINFO_HTML_BYTES = 400000;

const TEACHING_FILE_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export interface TeachingHandlerDeps {
  dataDir: string;
  readBody: (req: IncomingMessage) => Promise<unknown>;
  readRaw: (req: IncomingMessage, max: number) => Promise<Buffer>;
  sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void;
  err: (res: ServerResponse, code: number, msg: string) => void;
  restoreTeachFiles?: () => number;
  openPath?: ((filePath: string) => Promise<string>) | null;
  fetchImpl?: typeof fetch;
  linkInfoTimeoutMs?: number;
  /** 變更通知（Claude 修改後讓畫面重新載入；沒給就不檢查） */
  changes?: ChangeHub | null;
}

export type TeachingRouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  u: URL,
  p: string[],
  m: string | undefined,
) => Promise<boolean>;

export function extOk(ext: string | null | undefined): boolean {
  return /^[a-z0-9]{1,8}$/.test(ext || '');
}

export function findTeachingFile(teachFilesDir: string, cid: string, mid: string): string | null {
  const dir = path.join(teachFilesDir, cid);
  try {
    const file = fs.readdirSync(dir).find(x => x.startsWith(mid + '.'));
    return file ? path.join(dir, file) : null;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function decodeHtmlEntities(value: string): string {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchLinkInfo(
  url: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<{ title: string; author?: string; pdf?: boolean }> {
  const fetchFn = options?.fetchImpl || globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LINKINFO_TIMEOUT_MS;
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), timeoutMs);
  try {
    if (/(^|\.)youtube\.com\/|youtu\.be\//.test(url)) {
      const r = await fetchFn('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url), { signal: ac.signal });
      if (r.ok) {
        const j = (await r.json()) as { title?: string; author_name?: string };
        return { title: j.title || '', author: j.author_name || '' };
      }
    }
    const r = await fetchFn(url, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 JavisStudio',
        'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
      },
    });
    const ct = r.headers.get('content-type') || '';
    if (/pdf/.test(ct)) return { title: '', pdf: true };
    if (!r.body) return { title: '' };
    const reader = r.body.getReader();
    let html = '';
    let n = 0;
    while (n < MAX_LINKINFO_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      n += value.length;
      html += Buffer.from(value).toString('utf8');
      if (/<\/head>/i.test(html)) break;
    }
    try {
      const cancelResult = reader.cancel();
      if (cancelResult && typeof cancelResult.catch === 'function') {
        cancelResult.catch(() => {});
      }
    } catch {
      /* 略過 */
    }
    const og =
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i.exec(html) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title/i.exec(html);
    const tt = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    return { title: decodeHtmlEntities((og && og[1]) || (tt && tt[1]) || '').slice(0, 300) };
  } catch {
    return { title: '' };
  } finally {
    clearTimeout(tm);
  }
}

/**
 * Creates an HTTP route handler for `/api/ideas`, `/api/teaching`,
 * `/api/teaching/files`, and `/api/linkinfo`.
 */
export function createTeachingHandler(deps: TeachingHandlerDeps): TeachingRouteHandler {
  const {
    dataDir,
    readBody,
    readRaw,
    sendJSON,
    err,
    restoreTeachFiles = () => 0,
    openPath = null,
    fetchImpl,
    linkInfoTimeoutMs,
    changes = null,
  } = deps;
  const withRev = (key: string, data: object) => (changes ? { ...data, _rev: changes.rev(key) } : data);
  const stale = (key: string, body: unknown) =>
    !!changes && changes.isStale(key, body && typeof body === 'object' ? (body as { _rev?: unknown })._rev : undefined);

  const teachFile = path.join(dataDir, 'teaching.json');
  const ideasFile = path.join(dataDir, 'ideas.json');
  const teachFilesDir = path.join(dataDir, 'teaching-files');

  return async function handleTeaching(req, res, u, p, m) {
    if (p[1] === 'ideas' && p.length === 2) {
      if (m === 'GET') {
        sendJSON(res, withRev('ideas', (readJSON(ideasFile) as object | null) || { ideas: [] }));
        return true;
      }
      if (m === 'PUT') {
        let body: unknown;
        try {
          body = await readBody(req);
        } catch (e) {
          err(res, 400, errorMessage(e));
          return true;
        }
        const data = body && typeof body === 'object' ? (body as { ideas?: unknown }) : null;
        if (!data || !Array.isArray(data.ideas)) {
          err(res, 400, '格式錯誤');
          return true;
        }
        if (stale('ideas', body)) {
          sendJSON(res, { error: 'Claude 剛剛修改了點子，請重新載入後再改一次', conflict: true }, 409);
          return true;
        }
        writeJSON(ideasFile, { ideas: data.ideas, updatedAt: Date.now() });
        changes?.bump('ideas', 'ui');
        sendJSON(res, { ok: true });
        return true;
      }
      return false;
    }

    // 課程教材：上傳／打開／刪除檔案；查連結標題
    if (p[1] === 'teaching' && p[2] === 'files') {
      if (m === 'POST' && p[3] === 'restore') {
        sendJSON(res, { restored: restoreTeachFiles() });
        return true;
      }
      const cid = p[3] || '';
      const mid = p[4] || '';
      if (!ID_RE.test(cid) || !ID_RE.test(mid)) {
        err(res, 400, '格式錯誤');
        return true;
      }
      if (m === 'POST' && p.length === 5) {
        const ext = String(u.searchParams.get('ext') || '').toLowerCase();
        if (!extOk(ext)) {
          err(res, 400, '不支援這種檔案');
          return true;
        }
        let buf: Buffer;
        try {
          buf = await readRaw(req, MAX_TEACHING_FILE_BYTES);
        } catch (e) {
          err(res, 400, errorMessage(e));
          return true;
        }
        const d = path.join(teachFilesDir, cid);
        fs.mkdirSync(d, { recursive: true });
        const old = findTeachingFile(teachFilesDir, cid, mid);
        if (old) fs.rmSync(old, { force: true });
        fs.writeFileSync(path.join(d, mid + '.' + ext), buf);
        sendJSON(res, { ext, size: buf.length });
        return true;
      }
      const f = findTeachingFile(teachFilesDir, cid, mid);
      if (!f) {
        err(res, 404, '找不到這個檔案，可能還沒從備份還原');
        return true;
      }
      if (m === 'GET') {
        const contentType = TEACHING_FILE_TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
        fs.createReadStream(f).pipe(res);
        return true;
      }
      if (m === 'DELETE') {
        fs.rmSync(f, { force: true });
        sendJSON(res, { ok: true });
        return true;
      }
      if (m === 'POST' && p[5] === 'open') {
        if (!openPath) {
          err(res, 400, '只有桌面版可以直接打開');
          return true;
        }
        const e2 = await openPath(f);
        if (e2) err(res, 400, e2);
        else sendJSON(res, { ok: true });
        return true;
      }
      return false;
    }

    if (p[1] === 'linkinfo' && m === 'GET') {
      const url = String(u.searchParams.get('u') || '');
      if (!/^https?:\/\//.test(url)) {
        err(res, 400, '連結格式錯誤');
        return true;
      }
      const info = await fetchLinkInfo(url, { fetchImpl, timeoutMs: linkInfoTimeoutMs });
      sendJSON(res, info);
      return true;
    }

    if (p[1] === 'teaching' && p.length === 2) {
      if (m === 'GET') {
        sendJSON(res, withRev('teaching', (readJSON(teachFile) as object | null) || { schools: [], terms: [], courses: [], events: [] }));
        return true;
      }
      if (m === 'PUT') {
        let body: unknown;
        try {
          body = await readBody(req);
        } catch (e) {
          err(res, 400, errorMessage(e));
          return true;
        }
        const data = body && typeof body === 'object'
          ? (body as { schools?: unknown; terms?: unknown; courses?: unknown; events?: unknown })
          : null;
        if (!data || !Array.isArray(data.terms) || !Array.isArray(data.courses)) {
          err(res, 400, '格式錯誤');
          return true;
        }
        if (stale('teaching', body)) {
          sendJSON(res, { error: 'Claude 剛剛修改了教學資料，請重新載入後再改一次', conflict: true }, 409);
          return true;
        }
        writeJSON(teachFile, {
          schools: Array.isArray(data.schools) ? data.schools : [],
          terms: data.terms,
          courses: data.courses,
          events: Array.isArray(data.events) ? data.events : [],
          updatedAt: Date.now(),
        });
        changes?.bump('teaching', 'ui');
        sendJSON(res, { ok: true });
        return true;
      }
      return false;
    }

    return false;
  };
}
