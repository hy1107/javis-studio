import fs from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { z } from 'zod';
import { readJSON, writeJSON } from './json-files.ts';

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

export type BackupSettings = z.infer<typeof backupSchema>;
export type SettingsConfig = z.infer<typeof settingsSchema>;

export function createSettings(directory: string) {
  const file = join(directory, 'config.json');
  const parsed = settingsSchema.safeParse(readJSON(file));
  const config = parsed.success ? parsed.data : settingsSchema.parse({});
  delete config.dataDir;

  function save(): void {
    writeJSON(file, config);
  }

  function updateBackup(changes: Record<string, unknown>): BackupSettings {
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
