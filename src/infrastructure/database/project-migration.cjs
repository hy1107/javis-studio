'use strict';

const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createProjectRepository } = require('../storage/project-repository.cjs');

const SCHEMA_VERSION = 2;

const schema = `
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY NOT NULL,
    meta TEXT NOT NULL CHECK(json_type(meta) = 'object')
  ) STRICT;
  CREATE TABLE IF NOT EXISTS tabs (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT NOT NULL CHECK(json_type(data) = 'object'),
    PRIMARY KEY (project_id, id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS refs (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT NOT NULL CHECK(json_type(data) = 'object'),
    PRIMARY KEY (project_id, id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS storage_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS mirror_state (
    project_id TEXT NOT NULL,
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    mtime_ms REAL NOT NULL,
    PRIMARY KEY (project_id, collection, id)
  ) STRICT;
`;

/**
 * @param {string} directory
 * @param {Record<string, object>} items
 */
function verifySourceFiles(directory, items) {
  if (!fs.existsSync(directory)) return;
  for (const name of fs.readdirSync(directory)) {
    if (name.startsWith('.') || !name.endsWith('.json')) continue;
    if (!Object.hasOwn(items, name.slice(0, -5))) {
      throw new Error('無法讀取資料：' + join(directory, name));
    }
  }
}

/**
 * @param {string} filePath
 * @returns {number | null}
 */
function fileMtime(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * @param {import('node:sqlite').SQLOutputValue} value
 * @returns {unknown}
 */
function parseDocument(value) {
  if (typeof value !== 'string') throw new Error('SQLite 文件格式錯誤');
  return JSON.parse(value);
}

/**
 * @param {DatabaseSync} db
 * @returns {number}
 */
function readSchemaVersion(db) {
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  if (version < 0 || version > SCHEMA_VERSION) {
    throw new Error('資料庫版本較新，無法遷移');
  }
  return version;
}

/**
 * 演練只在記憶體內執行，直接讀取專案目錄，不啟動 Electron 或背景任務。
 * @param {string} root
 */
function verifyProjectMigration(root) {
  const db = new DatabaseSync(':memory:');
  try {
    return initialImport(root, db);
  } finally {
    db.close();
  }
}

/**
 * 首次匯入：從 JSON 目錄完整建立 SQLite 資料庫並逐項核對。
 * @param {string} root
 * @param {DatabaseSync} db
 */
function initialImport(root, db) {
  const projects = createProjectRepository(root);
  const counts = { projects: 0, tabs: 0, refs: 0 };
  db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    const version = readSchemaVersion(db);
    if (version !== 0) throw new Error('資料庫已完成首次匯入');
    db.exec(schema);
    const insertProject = db.prepare(
      'INSERT INTO projects (id, meta) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta'
    );
    const setMirror = db.prepare(
      'INSERT INTO mirror_state (project_id, collection, id, mtime_ms) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, collection, id) DO UPDATE SET mtime_ms=excluded.mtime_ms'
    );
    const collections = /** @type {const} */ (['tabs', 'refs']);
    const operations = collections.map(name => ({
      name,
      insert: db.prepare(
        'INSERT INTO ' + name + ' (project_id, id, data) VALUES (?, ?, ?) ON CONFLICT(project_id,id) DO UPDATE SET data=excluded.data'
      ),
      list: db.prepare('SELECT id, data FROM ' + name + ' WHERE project_id = ?'),
    }));

    if (fs.existsSync(root)) {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const pid = entry.name;
        const project = projects.load(pid);
        if (!project) throw new Error('無法讀取專案：' + pid);
        insertProject.run(pid, JSON.stringify(project.meta));
        const metaMtime = fileMtime(join(root, pid, 'meta.json'));
        if (metaMtime !== null) setMirror.run(pid, 'meta', pid, metaMtime);
        counts.projects++;
        for (const operation of operations) {
          const items = project[operation.name];
          const dir = join(root, pid, operation.name);
          verifySourceFiles(dir, items);
          for (const [id, item] of Object.entries(items)) {
            operation.insert.run(pid, id, JSON.stringify(item));
            const itemMtime = fileMtime(join(dir, id + '.json'));
            if (itemMtime !== null) setMirror.run(pid, operation.name, id, itemMtime);
            counts[operation.name]++;
          }
        }
      }
    }

    for (const row of db.prepare('SELECT id, meta FROM projects').iterate()) {
      const pid = String(row.id);
      const project = projects.load(pid);
      if (!project || !isDeepStrictEqual(parseDocument(row.meta), project.meta)) {
        throw new Error('專案內容不一致：' + pid);
      }
      for (const operation of operations) {
        const items = operation.list.all(pid).map(item => [item.id, parseDocument(item.data)]);
        if (!isDeepStrictEqual(Object.fromEntries(items), project[operation.name])) {
          throw new Error('資料不一致：' + join(pid, operation.name));
        }
      }
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('專案關聯檢查失敗');
    db.prepare('INSERT OR REPLACE INTO storage_meta (key, value) VALUES (?, ?)').run('initialized_at', String(Date.now()));
    db.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
    db.exec('COMMIT');
    return counts;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * 日常啟動：SQLite 為主，不因遺失 JSON 檔案或子目錄而靜默刪除資料。
 * 僅匯入新增或較新的離線 JSON 修改；若遇到較舊的副本衝突或損壞 JSON，保留 SQLite 並回報警告。
 * @param {string} root
 * @param {DatabaseSync} db
 */
function reconcileStartup(root, db) {
  const projects = createProjectRepository(root);
  /** @type {string[]} */
  const warnings = [];
  const summary = { imported: 0, updated: 0, conflicts: 0, warnings };

  db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    const version = readSchemaVersion(db);
    if (version === 0) {
      db.exec('ROLLBACK');
      initialImport(root, db);
      return summary;
    }
    if (version < SCHEMA_VERSION) {
      db.exec(schema);
      db.prepare('INSERT OR IGNORE INTO storage_meta (key, value) VALUES (?, ?)').run('initialized_at', String(Date.now()));
      db.prepare('INSERT OR REPLACE INTO storage_meta (key, value) VALUES (?, ?)').run('upgraded_at', String(Date.now()));
      db.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
    }

    if (!fs.existsSync(root)) {
      db.exec('COMMIT');
      return summary;
    }

    const selectProject = db.prepare('SELECT meta FROM projects WHERE id = ?');
    const upsertProject = db.prepare(
      'INSERT INTO projects (id, meta) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta'
    );
    const getMirror = db.prepare(
      'SELECT mtime_ms FROM mirror_state WHERE project_id = ? AND collection = ? AND id = ?'
    );
    const setMirror = db.prepare(
      'INSERT INTO mirror_state (project_id, collection, id, mtime_ms) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, collection, id) DO UPDATE SET mtime_ms=excluded.mtime_ms'
    );
    const collections = /** @type {const} */ (['tabs', 'refs']);
    const operations = collections.map(name => ({
      name,
      select: db.prepare('SELECT data FROM ' + name + ' WHERE project_id = ? AND id = ?'),
      upsert: db.prepare(
        'INSERT INTO ' + name + ' (project_id, id, data) VALUES (?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET data=excluded.data'
      ),
    }));

    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const pid = entry.name;
      const metaPath = join(root, pid, 'meta.json');
      const existingProject = selectProject.get(pid);

      if (fs.existsSync(metaPath)) {
        const meta = projects.getMeta(pid);
        if (!meta || typeof meta !== 'object') {
          warnings.push('無法讀取資料：' + metaPath);
          if (!existingProject) continue;
        } else {
          const mtime = fileMtime(metaPath);
          if (!existingProject) {
            upsertProject.run(pid, JSON.stringify(meta));
            if (mtime !== null) setMirror.run(pid, 'meta', pid, mtime);
            summary.imported++;
          } else {
            const dbMeta = parseDocument(existingProject.meta);
            if (!isDeepStrictEqual(dbMeta, meta)) {
              const recorded = getMirror.get(pid, 'meta', pid);
              const recordedMtime = recorded ? Number(recorded.mtime_ms) : null;
              if (recordedMtime === null || (mtime !== null && mtime >= recordedMtime)) {
                upsertProject.run(pid, JSON.stringify(meta));
                if (mtime !== null) setMirror.run(pid, 'meta', pid, mtime);
                summary.updated++;
              } else {
                summary.conflicts++;
                warnings.push('忽略較舊的 JSON 副本，保留 SQLite 資料：' + metaPath);
              }
            } else if (mtime !== null && !getMirror.get(pid, 'meta', pid)) {
              setMirror.run(pid, 'meta', pid, mtime);
            }
          }
        }
      } else if (!existingProject) {
        continue;
      }

      for (const operation of operations) {
        const dir = join(root, pid, operation.name);
        if (!fs.existsSync(dir)) continue;
        for (const name of fs.readdirSync(dir)) {
          if (name.startsWith('.') || !name.endsWith('.json')) continue;
          const id = name.slice(0, -5);
          const itemPath = join(dir, name);
          const item = projects.getItem(pid, operation.name, id);
          if (!item || typeof item !== 'object') {
            warnings.push('無法讀取資料：' + itemPath);
            continue;
          }
          const mtime = fileMtime(itemPath);
          const existingItem = operation.select.get(pid, id);
          if (!existingItem) {
            operation.upsert.run(pid, id, JSON.stringify(item));
            if (mtime !== null) setMirror.run(pid, operation.name, id, mtime);
            summary.imported++;
          } else {
            const dbItem = parseDocument(existingItem.data);
            if (!isDeepStrictEqual(dbItem, item)) {
              const recorded = getMirror.get(pid, operation.name, id);
              const recordedMtime = recorded ? Number(recorded.mtime_ms) : null;
              if (recordedMtime === null || (mtime !== null && mtime >= recordedMtime)) {
                operation.upsert.run(pid, id, JSON.stringify(item));
                if (mtime !== null) setMirror.run(pid, operation.name, id, mtime);
                summary.updated++;
              } else {
                summary.conflicts++;
                warnings.push('忽略較舊的 JSON 副本，保留 SQLite 資料：' + itemPath);
              }
            } else if (mtime !== null && !getMirror.get(pid, operation.name, id)) {
              setMirror.run(pid, operation.name, id, mtime);
            }
          }
        }
      }
    }

    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('專案關聯檢查失敗');
    db.exec('COMMIT');
    return summary;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * 匯入單一專案目錄（例如從垃圾桶還原專案後寫入 SQLite）。
 * @param {string} root
 * @param {DatabaseSync} db
 * @param {string} pid
 */
function importProjectFromDisk(root, db, pid) {
  const projects = createProjectRepository(root);
  const project = projects.load(pid);
  if (!project) throw new Error('無法讀取專案：' + pid);

  db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
  try {
    readSchemaVersion(db);
    const setMirror = db.prepare(
      'INSERT INTO mirror_state (project_id, collection, id, mtime_ms) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, collection, id) DO UPDATE SET mtime_ms=excluded.mtime_ms'
    );
    db.prepare(
      'INSERT INTO projects (id, meta) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta'
    ).run(pid, JSON.stringify({ ...project.meta, id: pid }));
    const metaMtime = fileMtime(join(root, pid, 'meta.json'));
    if (metaMtime !== null) setMirror.run(pid, 'meta', pid, metaMtime);

    const collections = /** @type {const} */ (['tabs', 'refs']);
    for (const name of collections) {
      const dir = join(root, pid, name);
      const items = project[name];
      verifySourceFiles(dir, items);
      const upsert = db.prepare(
        'INSERT INTO ' + name + ' (project_id, id, data) VALUES (?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET data=excluded.data'
      );
      for (const [id, item] of Object.entries(items)) {
        upsert.run(pid, id, JSON.stringify({ ...item, id }));
        const itemMtime = fileMtime(join(dir, id + '.json'));
        if (itemMtime !== null) setMirror.run(pid, name, id, itemMtime);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * 依資料庫狀態決定執行首次匯入或日常啟動同步。
 * @param {string} root
 * @param {DatabaseSync} db
 */
function openAndSync(root, db) {
  const version = readSchemaVersion(db);
  if (version === 0) {
    const counts = initialImport(root, db);
    return { kind: /** @type {const} */ ('initial'), counts, warnings: /** @type {string[]} */ ([]) };
  }
  const summary = reconcileStartup(root, db);
  return { kind: /** @type {const} */ ('startup'), summary, warnings: summary.warnings };
}

if (require.main === module) {
  try {
    const root = process.argv[2];
    if (!root) throw new Error('請指定 projects 目錄');
    console.log(verifyProjectMigration(root));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

module.exports = {
  SCHEMA_VERSION,
  verifyProjectMigration,
  initialImport,
  reconcileStartup,
  importProjectFromDisk,
  openAndSync,
  refreshIndex: openAndSync,
};
