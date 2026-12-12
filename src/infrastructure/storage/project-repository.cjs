'use strict';

const fs = require('node:fs');
const { join, dirname } = require('node:path');
const { readJSON, writeJSON, listDir } = require('./json-files.cjs');

/** @typedef {'tabs' | 'refs'} Collection */

/** @param {string} root */
function createProjectRepository(root) {
  /** @param {string} id */
  const metaFile = id => join(root, id, 'meta.json');

  /** @param {string} id */
  const exists = id => fs.existsSync(metaFile(id));

  /** @param {string} id */
  const getMeta = id => readJSON(metaFile(id));

  /**
   * @param {string} projectId
   * @param {Collection} collection
   * @param {string} id
   */
  const itemFile = (projectId, collection, id) => join(root, projectId, collection, id + '.json');

  /** @type {(...args: Parameters<typeof itemFile>) => boolean} */
  const hasItem = (...args) => fs.existsSync(itemFile(...args));

  /** @type {(...args: Parameters<typeof itemFile>) => unknown} */
  const getItem = (...args) => readJSON(itemFile(...args));

  /**
   * @param {string} projectId
   * @param {Collection} collection
   */
  const items = (projectId, collection) => listDir(join(root, projectId, collection));

  function list() {
    const projects = [];
    if (!fs.existsSync(root)) return [];
    for (const id of fs.readdirSync(root).sort()) {
      const meta = getMeta(id);
      if (meta && typeof meta === 'object') projects.push({ ...meta, id });
    }
    return projects;
  }

  /** @param {string} id */
  function load(id) {
    const meta = getMeta(id);
    if (!meta) return null;
    return {
      meta,
      tabs: items(id, 'tabs'),
      refs: items(id, 'refs'),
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
    if (!exists(projectId)) return false;
    writeJSON(itemFile(projectId, collection, id), { ...item, id });
    return true;
  }

  /**
   * @param {string} projectId
   * @param {Collection} collection
   * @param {string} id
   */
  function deleteItem(projectId, collection, id) {
    fs.rmSync(itemFile(projectId, collection, id), { force: true });
  }

  /** @param {string} id */
  function moveToTrash(id) {
    const directory = join(root, id);
    if (!fs.existsSync(directory)) return;
    const trash = join(dirname(root), 'trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(directory, join(trash, id + '-' + Date.now()));
  }

  return {
    exists, list, load, getMeta, saveMeta, moveToTrash,
    items, hasItem, getItem, saveItem, deleteItem,
  };
}

module.exports = { createProjectRepository };
