import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function readJSON(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function writeJSON(file: string, value: unknown): void {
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

export function listDir(directory: string): Record<string, object> {
  const entries: Record<string, object> = {};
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
