import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { apiJ, apiStore } from '../web/client/projects.mjs';

describe('web/client/projects.mjs (apiJ 與 apiStore)', () => {
  test('瀏覽器模式 fallback、錯誤狀態碼、409 衝突標記與 chooseNlm 取消行為', async t => {
    const prevJavis = globalThis.javis;
    const prevFetch = globalThis.fetch;
    t.after(() => {
      if (prevJavis === undefined) delete globalThis.javis;
      else globalThis.javis = prevJavis;
      globalThis.fetch = prevFetch;
    });

    delete globalThis.javis;
    const seen = [];
    globalThis.fetch = async (url, opts) => {
      seen.push({ url, opts });
      if (url === '/api/conflict') {
        return Response.json({ error: '資料已由 Claude 更新', conflict: true }, { status: 409 });
      }
      if (url === '/api/plain-err') {
        return new Response('Internal error', { status: 502 });
      }
      if (url === '/api/nlm') {
        return Response.json({ dir: '/default/nlm', custom: false });
      }
      return Response.json({ ok: true });
    };

    assert.deepEqual(await apiJ('GET', '/api/info'), { ok: true });
    assert.equal(seen[0].url, '/api/info');
    assert.deepEqual(seen[0].opts.headers, {});

    await assert.rejects(
      () => apiJ('PUT', '/api/conflict', { x: 1 }),
      err => err.status === 409 && err.conflict === true && /Claude 更新/.test(err.message),
    );
    await assert.rejects(
      () => apiJ('GET', '/api/plain-err'),
      err => err.status === 502 && err.conflict === false && /伺服器錯誤 502/.test(err.message),
    );

    // 桌面模式下 chooseNlm 取消時應回退查詢 GET /api/nlm
    globalThis.javis = {
      chooseNlm: async () => ({ canceled: true }),
    };
    const fallback = await apiJ('POST', '/api/nlm/choose');
    assert.equal(fallback.dir, '/default/nlm');
    assert.equal(seen.at(-1).url, '/api/nlm');
    assert.equal(seen.at(-1).opts.method, 'GET');
  });

  test('apiStore 完整操作皆發出正確 HTTP 方法、URL 編碼與 payload', async t => {
    const prevJavis = globalThis.javis;
    const prevFetch = globalThis.fetch;
    t.after(() => {
      if (prevJavis === undefined) delete globalThis.javis;
      else globalThis.javis = prevJavis;
      globalThis.fetch = prevFetch;
    });

    delete globalThis.javis;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : undefined });
      if (url === '/api/projects/p%201' && opts.method === 'GET') {
        return Response.json({});
      }
      return Response.json({ ok: true });
    };

    assert.equal(apiStore.mode, 'api');
    await apiStore.list();
    assert.deepEqual(await apiStore.load('p 1'), { tabs: {}, refs: {} });
    await apiStore.saveMeta({ id: 'p 1', name: 'A' });
    await apiStore.saveTab('p 1', { id: 't/1', nodes: [] });
    await apiStore.delTab('p 1', 't/1');
    await apiStore.saveRef('p 1', { id: 'r#1', title: 'R' });
    await apiStore.delRef('p 1', 'r#1');
    await apiStore.saveNotes('p 1', 'r#1', [{ page: 1, text: 'hi' }]);
    await apiStore.delProject('p 1');

    assert.deepEqual(
      calls.map(c => [c.method, c.url]),
      [
        ['GET', '/api/projects'],
        ['GET', '/api/projects/p%201'],
        ['PUT', '/api/projects/p%201/meta'],
        ['PUT', '/api/projects/p%201/tabs/t%2F1'],
        ['DELETE', '/api/projects/p%201/tabs/t%2F1'],
        ['PUT', '/api/projects/p%201/refs/r%231'],
        ['DELETE', '/api/projects/p%201/refs/r%231'],
        ['PUT', '/api/projects/p%201/papers/r%231/notes'],
        ['DELETE', '/api/projects/p%201'],
      ],
    );
    assert.deepEqual(calls[7].body, { highlights: [{ page: 1, text: 'hi' }] });
  });
});
