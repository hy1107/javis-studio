import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeJSON } from '../../../infrastructure/storage/json-files.ts';
import type { BackupSettings } from '../../../infrastructure/storage/settings.ts';

const interval = 20 * 3600 * 1000;

export function digest(value: unknown): string {
  return createHash('sha1').update(JSON.stringify(value)).digest('hex');
}

function errorMessage(error: unknown): string {
  return String(error instanceof Error ? error.message : error).slice(0, 300);
}

export interface Snapshot {
  pid: string;
  file: string;
  folder: string;
}

export interface BackupServiceOperations {
  settings: () => BackupSettings;
  save: () => void;
  list: () => { id: string }[];
  backupProject: (pid: string, force: boolean) => Snapshot | { skipped: true } | null;
  backupTeaching: (settings: BackupSettings) => void;
  backupIdeas: (settings: BackupSettings) => void;
  purgeTrash: () => void;
}

export function createBackupService(operations: BackupServiceOperations) {
  function makeBackup(options: { only?: string; force?: boolean } = {}) {
    const settings = operations.settings();
    if (!settings.dir) throw new Error('還沒選備份資料夾');
    fs.mkdirSync(settings.dir, { recursive: true });
    const made: Snapshot[] = [];
    let skipped = 0;
    let firstError: unknown;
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

  function backupIfDue(): void {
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

export function writeSnapshot(directory: string, base: string, data: object): string {
  let file = base + '.json';
  let index = 2;
  while (fs.existsSync(path.join(directory, file))) {
    file = base + '-' + index++ + '.json';
  }
  writeJSON(path.join(directory, file), data);
  return file;
}
