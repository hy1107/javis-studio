'use strict';

const { Hono } = require('hono');
const { z } = require('zod');

const { ID_RE } = require('../../validation.cjs');
const id = z.string().regex(ID_RE);
const itemParams = z.object({
  pid: id,
  collection: z.enum(['tabs', 'refs']),
  itemId: id,
});
// 舊專案與匯入檔可能包含額外欄位，完整保留原始物件。
const documentBody = z.looseObject({});

/**
 * @typedef {ReturnType<typeof import('../../../infrastructure/storage/project-repository.cjs').createProjectRepository>} Repository
 * @typedef {{ Bindings: { body: unknown } }} ProjectEnv
 */

/**
 * @param {Repository} projects
 * @param {() => object[]} homeList
 */
function createProjectRoutes(projects, homeList) {
  /** @type {Hono<ProjectEnv>} */
  const app = new Hono();
  app.notFound(c => c.json({ error: '找不到' }, 404));
  app.onError(error => { throw error; });

  app.get('/api/projects', c => {
    const stats = new URL(c.req.url).searchParams.has('stats');
    return c.json(stats ? homeList() : projects.list());
  });

  app.get('/api/projects/:pid', c => {
    const pid = id.safeParse(c.req.param('pid'));
    if (!pid.success) return c.notFound();
    const project = projects.load(pid.data);
    if (!project) return c.json({ error: '沒有這個專案' }, 404);
    return c.json(project);
  });

  app.delete('/api/projects/:pid', c => {
    const pid = id.safeParse(c.req.param('pid'));
    if (!pid.success) return c.notFound();
    projects.moveToTrash(pid.data);
    return c.json({ ok: true });
  });

  app.put('/api/projects/:pid/meta', c => {
    const pid = id.safeParse(c.req.param('pid'));
    if (!pid.success) return c.notFound();
    const body = documentBody.safeParse(c.env.body);
    if (!body.success) return c.json({ error: '格式錯誤' }, 400);
    projects.saveMeta(pid.data, body.data);
    return c.json({ ok: true });
  });

  app.on(['PUT', 'DELETE'], '/api/projects/:pid/:collection/:itemId', c => {
    const params = itemParams.safeParse(c.req.param());
    if (!params.success) return c.notFound();
    const { pid, collection, itemId } = params.data;
    if (c.req.method === 'DELETE') {
      projects.deleteItem(pid, collection, itemId);
    } else {
      const body = documentBody.safeParse(c.env.body);
      if (!body.success) return c.json({ error: '格式錯誤' }, 400);
      if (!projects.saveItem(pid, collection, itemId, body.data)) {
        return c.json({ error: '沒有這個專案' }, 404);
      }
    }
    return c.json({ ok: true });
  });

  return app;
}

module.exports = { createProjectRoutes };
