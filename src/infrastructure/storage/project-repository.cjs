'use strict';

const fs = require('node:fs');
const { join } = require('node:path');
const { readJSON, writeJSON, listDir } = require('./json-files.cjs');

/** @typedef {'tabs' | 'refs'} Collection */

/** @param {string} root */
function createProjectRepository(root) {
  /** @param {string} id */
  const metaFile = id => join(root, id, 'meta.json');

  function list() {
    const projects = [];
    if (!fs.existsSync(root)) return [];
    for (const id of fs.readdirSync(root).sort()) {
      const meta = readJSON(metaFile(id));
      if (meta && typeof meta === 'object') projects.push({ ...meta, id });
    }
    return projects;
  }

  /** @param {string} id */
  function load(id) {
    const meta = readJSON(metaFile(id));
    if (!meta) return null;
    return {
      meta,
      tabs: listDir(join(root, id, 'tabs')),
      refs: listDir(join(root, id, 'refs')),
    };
  }

  /**
   * @param {string} id
   * @param {object} meta
   */
  function saveMeta(id, meta) {
    writeJSON(metaFile(id), { ...meta, id });
  }

  /**
   * @param {string} projectId
   * @param {Collection} collection
   * @param {string} id
   * @param {object} item
   */
  function saveItem(projectId, collection, id, item) {
    if (!fs.existsSync(metaFile(projectId))) return false;
    writeJSON(join(root, projectId, collection, id + '.json'), { ...item, id });
    return true;
  }

  /**
   * @param {string} projectId
   * @param {Collection} collection
   * @param {string} id
   */
  function deleteItem(projectId, collection, id) {
    fs.rmSync(join(root, projectId, collection, id + '.json'), { force: true });
  }

  return { list, load, saveMeta, saveItem, deleteItem };
}

module.exports = { createProjectRepository };
