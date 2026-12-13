import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, dirname } from 'node:path';
import { openAndSync, importProjectFromDisk } from './project-migration.ts';
import { createProjectRepository } from '../storage/project-repository.ts';
import type { Collection, ProjectRepository } from '../storage/project-repository.ts';

function fileMtime(filePath: string): number | null {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

export interface ProjectStorage {
  repository: ProjectRepository;
  refresh(): void;
  importProject(pid: string): void;
  close(): void;
  status(): { mode: 'sqlite' | 'json'; warning: string };
}

/**
 * Stage SQL first, then mirror the change to JSON before COMMIT.
 * If the process exits between those steps, reconcile the newer JSON on startup.
 * Missing JSON mirror files never trigger silent deletion in SQLite.
 */
export function openProjects(root: string): ProjectStorage {
  const files = createProjectRepository(root);
  let db: DatabaseSync | undefined;
  let warning = '';

  function close(): void {
    const connection = db;
    db = undefined;
    connection?.close();
  }

  function fallback(error: unknown): void {
    warning = error instanceof Error ? error.message : String(error);
    console.warn('SQLite 暫停使用，繼續使用 JSON', warning);
    close();
  }

  function refresh(): void {
    if (!db) return;
    try {
      const result = openAndSync(root, db);
      warning = result.warnings.join('；');
    } catch (error) {
      fallback(error);
    }
  }

  function importProject(pid: string): void {
    if (!db) return;
    try {
      importProjectFromDisk(root, db, pid);
    } catch (error) {
      fallback(error);
    }
  }

  if (process.env.PJ_STORAGE !== 'json') {
    try {
      fs.mkdirSync(dirname(root), { recursive: true });
      db = new DatabaseSync(join(dirname(root), 'projects.sqlite'));
      refresh();
    } catch (error) {
      fallback(error);
    }
  }

  function read<T>(query: (connection: DatabaseSync) => T, recovery: () => T): T {
    if (db) {
      try { return query(db); } catch (error) { fallback(error); }
    }
    return recovery();
  }

  function update(
    mirror: () => void,
    stage: (connection: DatabaseSync) => void,
    afterMirror?: (connection: DatabaseSync) => void,
  ): void {
    if (!db) return mirror();
    const connection = db;
    try {
      connection.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
      stage(connection);
    } catch (error) {
      if (connection.isTransaction) {
        try { connection.exec('ROLLBACK'); } catch { /* ignore */ }
      }
      fallback(error);
      return mirror();
    }
    try {
      mirror();
    } catch (error) {
      if (connection.isTransaction) {
        try { connection.exec('ROLLBACK'); } catch { /* ignore */ }
      }
      throw error;
    }
    try {
      if (afterMirror) afterMirror(connection);
      connection.exec('COMMIT');
    } catch (error) {
      if (connection.isTransaction) {
        try { connection.exec('ROLLBACK'); } catch { /* ignore */ }
      }
      fallback(error);
    }
  }

  function recordMirror(
    connection: DatabaseSync,
    pid: string,
    collection: 'meta' | Collection,
    id: string,
    filePath: string,
  ): void {
    const mtime = fileMtime(filePath);
    if (mtime === null) return;
    connection.prepare(
      'INSERT INTO mirror_state (project_id, collection, id, mtime_ms) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, collection, id) DO UPDATE SET mtime_ms=excluded.mtime_ms'
    ).run(pid, collection, id, mtime);
  }

  const table = (collection: Collection) => (collection === 'tabs' ? 'tabs' : 'refs');

  const repository: ProjectRepository = {
    exists(id) {
      return read(c => !!c.prepare('SELECT 1 FROM projects WHERE id=?').get(id), () => files.exists(id));
    },
    list() {
      return read(
        c => c.prepare('SELECT id,meta FROM projects ORDER BY id').all()
          .map(row => ({ ...JSON.parse(String(row.meta)), id: String(row.id) })),
        files.list,
      );
    },
    getMeta(id) {
      return read(
        c => JSON.parse(String(c.prepare('SELECT meta FROM projects WHERE id=?').get(id)?.meta ?? null)),
        () => files.getMeta(id),
      );
    },
    items(pid, collection) {
      return read(
        c => Object.fromEntries(
          c.prepare('SELECT id,data FROM ' + table(collection) + ' WHERE project_id=? ORDER BY id')
            .all(pid)
            .map(row => [row.id, JSON.parse(String(row.data))]),
        ),
        () => files.items(pid, collection),
      );
    },
    getItem(pid, collection, id) {
      return read(
        c => JSON.parse(String(
          c.prepare('SELECT data FROM ' + table(collection) + ' WHERE project_id=? AND id=?').get(pid, id)?.data ?? null,
        )),
        () => files.getItem(pid, collection, id),
      );
    },
    hasItem(pid, collection, id) {
      return read(
        c => !!c.prepare('SELECT 1 FROM ' + table(collection) + ' WHERE project_id=? AND id=?').get(pid, id),
        () => files.hasItem(pid, collection, id),
      );
    },
    load(id) {
      const meta = repository.getMeta(id);
      return meta ? { meta, tabs: repository.items(id, 'tabs'), refs: repository.items(id, 'refs') } : null;
    },
    saveMeta(id, meta) {
      const payload = JSON.stringify({ ...meta, id });
      update(
        () => files.saveMeta(id, meta),
        c => c.prepare('INSERT INTO projects VALUES (?,?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta').run(id, payload),
        c => recordMirror(c, id, 'meta', id, join(root, id, 'meta.json')),
      );
    },
    saveItem(pid, collection, id, item) {
      if (!repository.exists(pid)) return false;
      const metaForHeal = !files.exists(pid) ? repository.getMeta(pid) : null;
      const payload = JSON.stringify({ ...item, id });
      update(
        () => {
          if (!files.exists(pid) && metaForHeal && typeof metaForHeal === 'object') files.saveMeta(pid, metaForHeal);
          if (!files.saveItem(pid, collection, id, item)) throw new Error('專案已移除');
        },
        c => c.prepare('INSERT OR REPLACE INTO ' + table(collection) + ' VALUES (?,?,?)').run(pid, id, payload),
        c => {
          if (metaForHeal) recordMirror(c, pid, 'meta', pid, join(root, pid, 'meta.json'));
          recordMirror(c, pid, collection, id, join(root, pid, collection, id + '.json'));
        },
      );
      return true;
    },
    deleteItem(pid, collection, id) {
      update(
        () => files.deleteItem(pid, collection, id),
        c => {
          c.prepare('DELETE FROM ' + table(collection) + ' WHERE project_id=? AND id=?').run(pid, id);
          c.prepare('DELETE FROM mirror_state WHERE project_id=? AND collection=? AND id=?').run(pid, collection, id);
        },
      );
    },
    moveToTrash(id) {
      update(
        () => files.moveToTrash(id),
        c => {
          c.prepare('DELETE FROM projects WHERE id=?').run(id);
          c.prepare('DELETE FROM mirror_state WHERE project_id=?').run(id);
        },
      );
    },
  };

  return {
    repository,
    refresh,
    importProject,
    close,
    status: () => ({ mode: db ? 'sqlite' : 'json', warning }),
  };
}
