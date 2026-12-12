'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  readJSON: defaultReadJSON,
  writeJSON: defaultWriteJSON,
  listDir,
} = require('../../../infrastructure/storage/json-files.cjs');
const { ID_RE } = require('../../validation.cjs');

const DEFAULT_TRASH_DAYS = 30;
const DAY_MS = 864e5;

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
 * @typedef {{
 *   id: string,
 *   pid: string,
 *   name: string,
 *   deletedAt: number,
 *   [key: string]: unknown
 * }} TrashEntry
 * @typedef {TrashEntry & { expiresAt: number }} TrashEntryWithExpiry
 * @typedef {{
 *   trashDir: string,
 *   projectsDir: string,
 *   projects: { exists: (pid: string) => boolean },
 *   countData: (data: {
 *     meta: Record<string, unknown>,
 *     tabs: Record<string, object>,
 *     refs: Record<string, object>
 *   }) => Record<string, unknown>,
 *   importProject?: (pid: string) => void,
 *   trashDays?: number,
 *   now?: () => number,
 *   readJSON?: (file: string) => unknown,
 *   writeJSON?: (file: string, value: unknown) => void,
 *   sendJSON?: (res: ServerResponse, obj: unknown, code?: number) => void,
 *   err?: (res: ServerResponse, code: number, msg: string) => void
 * }} TrashServiceDeps
 */

/**
 * @param {TrashServiceDeps} deps
 */
function createTrashService(deps) {
  const {
    trashDir,
    projectsDir,
    projects,
    countData,
    importProject,
    trashDays = DEFAULT_TRASH_DAYS,
    now = () => Date.now(),
    readJSON = defaultReadJSON,
    writeJSON = defaultWriteJSON,
    sendJSON,
    err,
  } = deps;

  /**
   * @returns {TrashEntry[]}
   */
  function trashList() {
    if (!fs.existsSync(trashDir)) return [];
    /** @type {TrashEntry[]} */
    const entries = [];
    for (const name of fs.readdirSync(trashDir)) {
      const match = name.match(/^(.+)-(\d{10,})$/);
      if (!match) continue;
      const meta = readJSON(path.join(trashDir, name, 'meta.json'));
      if (!isRecord(meta)) continue;
      const data = {
        meta,
        tabs: listDir(path.join(trashDir, name, 'tabs')),
        refs: listDir(path.join(trashDir, name, 'refs')),
      };
      entries.push({
        id: name,
        pid: match[1],
        name: typeof meta.name === 'string' && meta.name ? meta.name : '未命名專案',
        deletedAt: Number(match[2]),
        ...countData(data),
      });
    }
    return entries.sort((a, b) => b.deletedAt - a.deletedAt);
  }

  /**
   * @returns {TrashEntryWithExpiry[]}
   */
  function listWithExpiry() {
    return trashList().map(t => ({ ...t, expiresAt: t.deletedAt + trashDays * DAY_MS }));
  }

  function purgeTrash() {
    const cutoff = trashDays * DAY_MS;
    try {
      for (const name of fs.readdirSync(trashDir)) {
        const match = /^paper-.+-(\d{10,})$/.exec(name);
        if (match && now() - Number(match[1]) > cutoff) {
          fs.rmSync(path.join(trashDir, name), { recursive: true, force: true });
        }
      }
    } catch (_) {
      /* 沒有 */
    }
    for (const item of trashList()) {
      if (now() - item.deletedAt > cutoff) {
        try {
          fs.rmSync(path.join(trashDir, item.id), { recursive: true, force: true });
        } catch (_) {
          /* 略過 */
        }
      }
    }
  }

  /**
   * @param {string} id
   * @returns {string}
   */
  function restoreTrash(id) {
    const entry = trashList().find(x => x.id === id);
    if (!entry) throw new Error('找不到這個專案');
    let pid = entry.pid;
    if (!ID_RE.test(pid) || projects.exists(pid) || fs.existsSync(path.join(projectsDir, pid))) {
      pid = 'p' + now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    const source = path.join(trashDir, id);
    const destination = path.join(projectsDir, pid);
    fs.mkdirSync(projectsDir, { recursive: true });
    fs.renameSync(source, destination);
    try {
      const meta = readJSON(path.join(destination, 'meta.json'));
      if (!isRecord(meta)) throw new Error('專案資料讀取失敗');
      writeJSON(path.join(destination, 'meta.json'), { ...meta, id: pid, updatedAt: now() });
      importProject?.(pid);
    } catch (error) {
      fs.renameSync(destination, source);
      throw error;
    }
    return pid;
  }

  /**
   * @param {IncomingMessage} _req
   * @param {ServerResponse} res
   * @param {string[]} p
   * @param {string | undefined} m
   */
  function handleTrash(_req, res, p, m) {
    if (!sendJSON || !err) {
      throw new Error('handleTrash requires sendJSON and err dependencies');
    }
    if (m === 'GET' && p.length === 2) {
      return sendJSON(res, listWithExpiry());
    }
    if (m === 'POST' && p.length === 4 && p[3] === 'restore') {
      try {
        return sendJSON(res, { pid: restoreTrash(p[2]) });
      } catch (e) {
        return err(res, 400, errorMessage(e));
      }
    }
    return err(res, 404, '找不到');
  }

  return { trashList, listWithExpiry, purgeTrash, restoreTrash, handleTrash };
}

module.exports = { DEFAULT_TRASH_DAYS, createTrashService };
