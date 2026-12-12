'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/**
 * @param {string} file
 * @returns {unknown}
 */
function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * @param {string} file
 * @param {unknown} value
 */
function writeJSON(file, value) {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, `.tmp-${randomUUID()}.json`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 1), 'utf8');
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/** @param {string} directory */
function listDir(directory) {
  /** @type {Record<string, object>} */
  const entries = {};
  if (!fs.existsSync(directory)) return entries;

  for (const name of fs.readdirSync(directory).sort()) {
    if (name.startsWith('.') || !name.endsWith('.json')) continue;
    const value = readJSON(path.join(directory, name));
    if (value && typeof value === 'object') {
      entries[name.slice(0, -5)] = value;
    }
  }
  return entries;
}

module.exports = { readJSON, writeJSON, listDir };
