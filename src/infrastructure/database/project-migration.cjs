'use strict';

const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createProjectRepository } = require('../storage/project-repository.cjs');

const schema = `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY NOT NULL,
    meta TEXT NOT NULL CHECK(json_type(meta) = 'object')
  ) STRICT;
  CREATE TABLE tabs (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT NOT NULL CHECK(json_type(data) = 'object'),
    PRIMARY KEY (project_id, id)
  ) STRICT;
  CREATE TABLE refs (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT NOT NULL CHECK(json_type(data) = 'object'),
    PRIMARY KEY (project_id, id)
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
 * @param {import('node:sqlite').SQLOutputValue} value
 * @returns {unknown}
 */
function parseDocument(value) {
  if (typeof value !== 'string') throw new Error('SQLite 文件格式錯誤');
  return JSON.parse(value);
}

/**
 * 演練只在記憶體內執行，直接讀取專案目錄，不啟動 Electron 或背景任務。
 * @param {string} root
 */
function verifyProjectMigration(root) {
  const projects = createProjectRepository(root);
  const db = new DatabaseSync(':memory:');
  const counts = { projects: 0, tabs: 0, refs: 0 };
  try {
    db.exec(schema);
    const insert = db.prepare('INSERT INTO projects (id, meta) VALUES (?, ?)');
    const collections = /** @type {const} */ (['tabs', 'refs']);
    const operations = collections.map(name => ({
      name,
      insert: db.prepare('INSERT INTO ' + name + ' (project_id, id, data) VALUES (?, ?, ?)'),
      list: db.prepare('SELECT id, data FROM ' + name + ' WHERE project_id = ?'),
    }));
    db.exec('BEGIN');
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const pid = entry.name;
      const project = projects.load(pid);
      if (!project) throw new Error('無法讀取專案：' + pid);
      insert.run(pid, JSON.stringify(project.meta));
      counts.projects++;
      for (const operation of operations) {
        const items = project[operation.name];
        verifySourceFiles(join(root, pid, operation.name), items);
        for (const [id, item] of Object.entries(items)) {
          operation.insert.run(pid, id, JSON.stringify(item));
          counts[operation.name]++;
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
    db.exec('COMMIT');
    return counts;
  } finally {
    db.close();
  }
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

module.exports = { verifyProjectMigration };
