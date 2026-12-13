import { Hono } from 'hono';
import { z } from 'zod';
import { join } from 'node:path';
import fs from 'node:fs';
import { readJSON, writeJSON } from '../../../infrastructure/storage/json-files.ts';

const bodySchema = z.looseObject({});
const stateSchema = z.looseObject({
  status: z.enum(['unread', 'reading', 'read']).optional().catch(undefined),
  lastPage: z.number().int().positive().optional().catch(undefined),
});

export type PaperEnv = {
  Bindings: { pid: string; body: unknown };
  Variables: { document: Record<string, unknown> };
};

export interface ReadingState {
  status?: string;
  lastPage?: number;
  refTitle?: string;
  openedAt?: number;
  [key: string]: unknown;
}

export interface PaperRoutesDeps {
  paperDir: (pid: string, rid: string) => string;
  listPapers: (pid: string) => object;
  paperSummary: (pid: string, rid: string) => object | null;
  pagesDone: (pid: string, rid: string) => number[];
  readPaper: (pid: string, rid: string) => ReadingState | null;
  writePaper: (pid: string, rid: string, value: ReadingState) => void;
  remove: (pid: string, rid: string) => void;
  translate: (pid: string, rid: string, options: Record<string, unknown>) => void;
}

export function createPaperRoutes(papers: PaperRoutesDeps) {
  const app = new Hono<PaperEnv>();
  app.notFound(c => c.json({ error: '找不到' }, 404));
  app.onError(error => { throw error; });
  app.use('*', async (c, next) => {
    if (['POST', 'PUT'].includes(c.req.method)) {
      const parsed = bodySchema.safeParse(c.env.body);
      if (!parsed.success) return c.json({ error: '格式錯誤' }, 400);
      c.set('document', parsed.data);
    }
    await next();
  });

  app.get('/', c => c.json(papers.listPapers(c.env.pid)));
  app.get('/:rid', c => {
    const { pid } = c.env;
    const rid = c.req.param('rid');
    const summary = papers.paperSummary(pid, rid);
    if (!summary) return c.json(null);
    const dir = papers.paperDir(pid, rid);
    const pageData: Record<number, unknown> = {};
    for (const n of papers.pagesDone(pid, rid)) {
      const page = readJSON(join(dir, 'pages', n + '.json'));
      if (page && typeof page === 'object' && 'blocks' in page) {
        pageData[n] = (page as { blocks: unknown }).blocks;
      }
    }
    return c.json({
      ...summary,
      pageData,
      extract: readJSON(join(dir, 'extract.json')),
      notes: readJSON(join(dir, 'notes.json')) || { highlights: [] },
      chat: readJSON(join(dir, 'chat.json')) || { msgs: [] },
    });
  });

  app.delete('/:rid', c => {
    papers.remove(c.env.pid, c.req.param('rid'));
    return c.json({ ok: true });
  });

  app.put('/:rid/state', c => {
    const { pid } = c.env;
    const rid = c.req.param('rid');
    const paper = papers.readPaper(pid, rid);
    if (!paper) return c.json({ error: '這篇還沒有 PDF' }, 404);
    const body = stateSchema.parse(c.env.body);
    if (body.status) paper.status = body.status;
    if (body.lastPage) paper.lastPage = body.lastPage;
    if (body.refTitle !== undefined) paper.refTitle = String(body.refTitle).slice(0, 400);
    if (body.opened) paper.openedAt = Date.now();
    papers.writePaper(pid, rid, paper);
    return c.json(papers.paperSummary(pid, rid));
  });

  app.get('/:rid/extract', c => {
    const dir = papers.paperDir(c.env.pid, c.req.param('rid'));
    return c.json(readJSON(join(dir, 'extract.json')));
  });

  app.put('/:rid/extract', c => {
    const dir = papers.paperDir(c.env.pid, c.req.param('rid'));
    if (!fs.existsSync(dir)) return c.json({ error: '這篇還沒有 PDF' }, 404);
    writeJSON(join(dir, 'extract.json'), { ...c.get('document'), at: Date.now() });
    return c.json({ ok: true });
  });

  app.put('/:rid/notes', c => {
    const dir = papers.paperDir(c.env.pid, c.req.param('rid'));
    const { highlights } = c.get('document');
    if (!Array.isArray(highlights)) return c.json({ error: '格式錯誤' }, 400);
    writeJSON(join(dir, 'notes.json'), { highlights });
    return c.json({ ok: true });
  });

  app.put('/:rid/chat', c => {
    const dir = papers.paperDir(c.env.pid, c.req.param('rid'));
    const { msgs } = c.get('document');
    if (!Array.isArray(msgs)) return c.json({ error: '格式錯誤' }, 400);
    writeJSON(join(dir, 'chat.json'), { msgs: msgs.slice(-200) });
    return c.json({ ok: true });
  });

  app.post('/:rid/translate', c => {
    const { pid } = c.env;
    const rid = c.req.param('rid');
    try {
      papers.translate(pid, rid, c.get('document'));
      return c.json(papers.paperSummary(pid, rid));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });
  return app;
}
