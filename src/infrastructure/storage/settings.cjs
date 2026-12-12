'use strict';

const fs = require('node:fs');
const { join, isAbsolute } = require('node:path');
const { z } = require('zod');
const { readJSON, writeJSON } = require('./json-files.cjs');

const record = z.looseObject({
  folder: z.string().catch(''),
  file: z.string().catch(''),
  hash: z.string().catch(''),
  last: z.number().catch(0),
});
const backupSchema = z.looseObject({
  enabled: z.boolean().catch(false),
  dir: z.string().catch(''),
  keep: z.number().int().min(3).max(365).catch(30),
  last: z.number().catch(0),
  lastError: z.string().catch(''),
  bookPdfs: z.boolean().optional().catch(undefined),
  projects: z.record(z.string(), record).catch({}),
});
const settingsSchema = z.looseObject({
  backup: backupSchema.catch(() => backupSchema.parse({})),
  nlmDir: z.string().optional().catch(undefined),
});

/** @typedef {z.infer<typeof backupSchema>} BackupSettings */

/** @param {string} directory */
function createSettings(directory) {
  const file = join(directory, 'config.json');
  const parsed = settingsSchema.safeParse(readJSON(file));
  const config = parsed.success ? parsed.data : settingsSchema.parse({});
  delete config.dataDir;

  function save() {
    writeJSON(file, config);
  }

  /** @param {Record<string, unknown>} changes */
  function updateBackup(changes) {
    const next = { ...config.backup };
    if (changes.dir !== undefined) {
      const dir = String(changes.dir || '');
      if (!isAbsolute(dir)) throw new Error('資料夾路徑不正確');
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
      } catch (error) {
        throw new Error('這個資料夾無法寫入：' + (error instanceof Error ? error.message : String(error)));
      }
      if (dir !== next.dir) {
        delete next.teachHash;
        delete next.ideaHash;
        next.projects = {};
        next.last = 0;
      }
      next.dir = dir;
    }
    if (changes.enabled !== undefined) next.enabled = !!changes.enabled;
    if (changes.keep !== undefined) next.keep = Math.max(3, Math.min(365, Math.trunc(Number(changes.keep)) || 30));
    if (changes.bookPdfs !== undefined) next.bookPdfs = !!changes.bookPdfs;
    writeJSON(file, { ...config, backup: next });
    config.backup = next;
    return next;
  }

  return { config, save, updateBackup };
}

module.exports = { createSettings };
