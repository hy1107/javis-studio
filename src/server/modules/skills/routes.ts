import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { writeJSON, listDir } from '../../../infrastructure/storage/json-files.ts';
import { ID_RE as DEFAULT_ID_RE } from '../../validation.ts';

export interface SkillsHandlerDeps {
  dataDir: string;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  sendJSON: (res: ServerResponse, obj: unknown, code?: number) => void;
  err: (res: ServerResponse, code: number, msg: string) => void;
  ID_RE?: RegExp;
}

export function createSkillsHandler(deps: SkillsHandlerDeps) {
  const { dataDir, readBody, sendJSON, err } = deps;
  const idRe = deps.ID_RE || DEFAULT_ID_RE;

  return async function handleSkills(
    req: IncomingMessage,
    res: ServerResponse,
    p: string[],
    m: string | undefined,
  ): Promise<boolean> {
    if (p[1] !== 'skills') return false;
    const skillsDir = path.join(dataDir, 'skills');
    if (m === 'GET' && p.length === 2) {
      const items = Object.values(listDir(skillsDir)) as Array<{ updatedAt?: number }>;
      sendJSON(res, items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
      return true;
    }
    if (p.length === 3 && idRe.test(p[2])) {
      if (m === 'PUT') {
        let body: Record<string, unknown>;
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
