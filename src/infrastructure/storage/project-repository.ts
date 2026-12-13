import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { readJSON, writeJSON, listDir } from './json-files.ts';

export type Collection = 'tabs' | 'refs';

export interface ProjectRepository {
  exists(id: string): boolean;
  list(): Record<string, unknown>[];
  load(id: string): { meta: unknown; tabs: Record<string, object>; refs: Record<string, object> } | null;
  getMeta(id: string): unknown;
  saveMeta(id: string, meta: object): void;
  moveToTrash(id: string): void;
  items(projectId: string, collection: Collection): Record<string, object>;
  hasItem(projectId: string, collection: Collection, id: string): boolean;
  getItem(projectId: string, collection: Collection, id: string): unknown;
  saveItem(projectId: string, collection: Collection, id: string, item: object): boolean;
  deleteItem(projectId: string, collection: Collection, id: string): void;
}

export function createProjectRepository(root: string): ProjectRepository {
  const metaFile = (id: string) => join(root, id, 'meta.json');
  const exists = (id: string) => fs.existsSync(metaFile(id));
  const getMeta = (id: string) => readJSON(metaFile(id));
  const itemFile = (projectId: string, collection: Collection, id: string) =>
    join(root, projectId, collection, id + '.json');

  const hasItem = (projectId: string, collection: Collection, id: string) =>
    fs.existsSync(itemFile(projectId, collection, id));

  const getItem = (projectId: string, collection: Collection, id: string) =>
    readJSON(itemFile(projectId, collection, id));

  const items = (projectId: string, collection: Collection) =>
    listDir(join(root, projectId, collection));

  function list(): Record<string, unknown>[] {
    const projects: Record<string, unknown>[] = [];
    if (!fs.existsSync(root)) return [];
    for (const id of fs.readdirSync(root).sort()) {
      const meta = getMeta(id);
      if (meta && typeof meta === 'object') projects.push({ ...meta, id });
    }
    return projects;
  }

  function load(id: string) {
    const meta = getMeta(id);
    if (!meta) return null;
    return {
      meta,
      tabs: items(id, 'tabs'),
      refs: items(id, 'refs'),
    };
  }

  function saveMeta(id: string, meta: object): void {
    writeJSON(metaFile(id), { ...meta, id });
  }

  function saveItem(projectId: string, collection: Collection, id: string, item: object): boolean {
    if (!exists(projectId)) return false;
    writeJSON(itemFile(projectId, collection, id), { ...item, id });
    return true;
  }

  function deleteItem(projectId: string, collection: Collection, id: string): void {
    fs.rmSync(itemFile(projectId, collection, id), { force: true });
  }

  function moveToTrash(id: string): void {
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
