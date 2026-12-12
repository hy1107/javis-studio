'use strict';

const { DatabaseSync } = require('node:sqlite');
const { join, dirname } = require('node:path');
const { refreshIndex } = require('./project-migration.cjs');
const { createProjectRepository } = require('../storage/project-repository.cjs');

/** @typedef {ReturnType<typeof createProjectRepository>} Repository */

/**
 * Stage SQL first, then mirror the change to JSON before COMMIT.
 * If the process exits between those steps, reconcile the mirror on startup.
 * @param {string} root
 */
function openProjects(root) {
  const files = createProjectRepository(root);
  /** @type {DatabaseSync | undefined} */
  let db;
  let warning = '';

  function close() {
    const connection = db;
    db = undefined;
    connection?.close();
  }

  /** @param {unknown} error */
  function fallback(error) {
    warning = error instanceof Error ? error.message : String(error);
    console.warn('SQLite 暫停使用，繼續使用 JSON', warning);
    close();
  }

  function refresh() {
    if (!db) return;
    try { refreshIndex(root, db); } catch (error) { fallback(error); }
  }

  if (process.env.PJ_STORAGE !== 'json') {
    try {
      db = new DatabaseSync(join(dirname(root), 'projects.sqlite'));
      refresh();
    } catch (error) { fallback(error); }
  }

  /** @template T
   * @param {(connection: DatabaseSync) => T} query
   * @param {() => T} recovery
   * @returns {T}
   */
  function read(query, recovery) {
    if (db) {
      try { return query(db); } catch (error) { fallback(error); }
    }
    return recovery();
  }

  /** @param {() => void} mirror @param {string} sql @param {...string} values */
  function update(mirror, sql, ...values) {
    if (!db) return mirror();
    const connection = db;
    try {
      connection.exec('BEGIN IMMEDIATE');
      connection.prepare(sql).run(...values);
    } catch (error) {
      fallback(error);
      return mirror();
    }
    try {
      mirror();
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
    try { connection.exec('COMMIT'); } catch (error) { fallback(error); }
  }

  /** @param {'tabs'|'refs'} collection */
  const table = collection => collection === 'tabs' ? 'tabs' : 'refs';

  /** @type {Repository} */
  const repository = {
    exists(id) {
      return read(c => !!c.prepare('SELECT 1 FROM projects WHERE id=?').get(id), () => files.exists(id));
    },
    list() {
      return read(c => c.prepare('SELECT id,meta FROM projects ORDER BY id').all()
        .map(row => ({ ...JSON.parse(String(row.meta)), id: String(row.id) })), files.list);
    },
    getMeta(id) {
      return read(c => JSON.parse(String(c.prepare('SELECT meta FROM projects WHERE id=?').get(id)?.meta ?? null)),
        () => files.getMeta(id));
    },
    items(pid, collection) {
      return read(c => Object.fromEntries(c.prepare('SELECT id,data FROM ' + table(collection) +
        ' WHERE project_id=? ORDER BY id').all(pid).map(row => [row.id, JSON.parse(String(row.data))])),
        () => files.items(pid, collection));
    },
    getItem(pid, collection, id) {
      return read(c => JSON.parse(String(c.prepare('SELECT data FROM ' + table(collection) +
        ' WHERE project_id=? AND id=?').get(pid, id)?.data ?? null)), () => files.getItem(pid, collection, id));
    },
    hasItem(pid, collection, id) {
      return read(c => !!c.prepare('SELECT 1 FROM ' + table(collection) +
        ' WHERE project_id=? AND id=?').get(pid, id), () => files.hasItem(pid, collection, id));
    },
    load(id) {
      const meta = repository.getMeta(id);
      return meta ? { meta, tabs: repository.items(id, 'tabs'), refs: repository.items(id, 'refs') } : null;
    },
    saveMeta(id, meta) {
      update(() => files.saveMeta(id, meta), 'INSERT INTO projects VALUES (?,?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta',
        id, JSON.stringify({ ...meta, id }));
    },
    saveItem(pid, collection, id, item) {
      if (!files.exists(pid)) return false;
      update(() => {
        if (!files.saveItem(pid, collection, id, item)) throw new Error('專案已移除');
      }, 'INSERT OR REPLACE INTO ' + table(collection) + ' VALUES (?,?,?)', pid, id, JSON.stringify({ ...item, id }));
      return true;
    },
    deleteItem(pid, collection, id) {
      update(() => files.deleteItem(pid, collection, id), 'DELETE FROM ' + table(collection) + ' WHERE project_id=? AND id=?', pid, id);
    },
    moveToTrash(id) {
      update(() => files.moveToTrash(id), 'DELETE FROM projects WHERE id=?', id);
    },
  };
  return { repository, refresh, close, status: () => ({ mode: db ? 'sqlite' : 'json', warning }) };
}

module.exports = { openProjects };
