'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeJSON, listDir } = require('../../../infrastructure/storage/json-files.cjs');
const { ID_RE: DEFAULT_ID_RE } = require('../../validation.cjs');

/**
 * @typedef {{
 *   dataDir: string,
 *   readBody: (req: import('node:http').IncomingMessage) => Promise<Record<string, unknown>>,
 *   sendJSON: (res: import('node:http').ServerResponse, obj: unknown, code?: number) => void,
 *   err: (res: import('node:http').ServerResponse, code: number, msg: string) => void,
 *   ID_RE?: RegExp,
 * }} SkillsHandlerDeps
 */

/**
 * @param {SkillsHandlerDeps} deps
 */
function createSkillsHandler(deps) {
  const { dataDir, readBody, sendJSON, err } = deps;
  const idRe = deps.ID_RE || DEFAULT_ID_RE;

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} p
   * @param {string | undefined} m
   * @returns {Promise<boolean>}
   */
  return async function handleSkills(req, res, p, m) {
    if (p[1] !== 'skills') return false;
    const skillsDir = path.join(dataDir, 'skills');
    if (m === 'GET' && p.length === 2) {
      const items = /** @type {Array<{ updatedAt?: number }>} */ (Object.values(listDir(skillsDir)));
      sendJSON(res, items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
      return true;
    }
    if (p.length === 3 && idRe.test(p[2])) {
      if (m === 'PUT') {
        /** @type {Record<string, unknown>} */
        let body;
        try { body = await readBody(req); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
        const name = String(body.name || '').trim().slice(0, 80);
        const content = String(body.content || '');
        if (!name || !content.trim()) { err(res, 400, '名稱和內容都要填'); return true; }
        if (content.length > 200000) { err(res, 400, 'Skill 內容太長（上限約 20 萬字）'); return true; }
        writeJSON(path.join(skillsDir, p[2] + '.json'), { id: p[2], name, content, updatedAt: Date.now() });
        sendJSON(res, { ok: true });
        return true;
      }
      if (m === 'DELETE') {
        fs.rmSync(path.join(skillsDir, p[2] + '.json'), { force: true });
        sendJSON(res, { ok: true });
        return true;
      }
    }
    return false;
  };
}

module.exports = { createSkillsHandler };
