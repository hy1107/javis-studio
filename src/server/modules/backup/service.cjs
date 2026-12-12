'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { writeJSON } = require('../../../infrastructure/storage/json-files.cjs');

const interval = 20 * 3600 * 1000;

/** @param {unknown} value */
function digest(value) {
  return createHash('sha1').update(JSON.stringify(value)).digest('hex');
}

/** @param {unknown} error */
function errorMessage(error) {
  return String(error instanceof Error ? error.message : error).slice(0, 300);
}

/**
 * @typedef {import('../../../infrastructure/storage/settings.cjs').BackupSettings} BackupSettings
 * @typedef {{pid: string, file: string, folder: string}} Snapshot
 * @param {{
 *   settings: () => BackupSettings,
 *   save: () => void,
 *   list: () => {id: string}[],
 *   backupProject: (pid: string, force: boolean) => Snapshot | {skipped: true} | null,
 *   backupTeaching: (settings: BackupSettings) => void,
 *   backupIdeas: (settings: BackupSettings) => void,
 *   purgeTrash: () => void
 * }} operations
 */
function createBackupService(operations) {
  /** @param {{only?: string, force?: boolean}} options */
  function makeBackup(options = {}) {
    const settings = operations.settings();
    if (!settings.dir) throw new Error('還沒選備份資料夾');
    fs.mkdirSync(settings.dir, { recursive: true });
    /** @type {Snapshot[]} */
    const made = [];
    let skipped = 0;
    let firstError;
    for (const project of operations.list()) {
      if (options.only && project.id !== options.only) continue;
      try {
        const result = operations.backupProject(project.id, !!options.force);
        if (!result) continue;
        if ('skipped' in result) skipped++;
        else made.push(result);
      } catch (error) {
        firstError ??= error;
      }
    }
    if (!options.only) {
      for (const backup of [operations.backupTeaching, operations.backupIdeas]) {
        try { backup(settings); } catch (error) { firstError ??= error; }
      }
      if (!firstError) settings.last = Date.now();
    }
    settings.lastError = firstError ? errorMessage(firstError) : '';
    operations.save();
    if (firstError && !made.length) throw firstError;
    return { made, skipped };
  }

  function backupIfDue() {
    const settings = operations.settings();
    operations.purgeTrash();
    if (!settings.enabled || !settings.dir) return;
    try {
      const recent = Date.now() - settings.last < interval;
      if (recent && !settings.lastError && operations.list().every(p => settings.projects[p.id])) return;
      makeBackup();
    } catch (error) {
      settings.lastError = errorMessage(error);
      try { operations.save(); } catch (cause) { console.error('備份設定儲存失敗', cause); }
    }
  }

  return { makeBackup, backupIfDue };
}

/**
 * @param {string} directory
 * @param {string} base
 * @param {object} data
 */
function writeSnapshot(directory, base, data) {
  let file = base + '.json';
  let index = 2;
  while (fs.existsSync(path.join(directory, file))) {
    file = base + '-' + index++ + '.json';
  }
  writeJSON(path.join(directory, file), data);
  return file;
}

module.exports = { createBackupService, digest, writeSnapshot };
