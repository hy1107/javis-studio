import type { ProjectRepository } from '../../../infrastructure/storage/project-repository.ts';

interface RefHolder {
  refs?: unknown;
  [key: string]: unknown;
}

interface TabLike {
  nodes?: RefHolder[];
  edges?: RefHolder[];
  [key: string]: unknown;
}

export interface DiscardPaperDeps {
  projects: Pick<ProjectRepository, 'items' | 'getItem' | 'saveItem' | 'deleteItem'>;
  /** 把 PDF 資料夾移進垃圾桶；回傳還原用的函式（沒有 PDF 時回傳 null）。 */
  trashPaperDir: (pid: string, rid: string) => (() => void) | null;
}

export interface DiscardResult {
  /** 從畫布上拿掉的引用數 */
  unlinked: number;
}

/** 回傳拿掉 rid 之後的畫布頁籤；沒有引用就回傳 null。 */
export function stripRefFromTab(tab: TabLike, rid: string): { tab: TabLike; removed: number } | null {
  let removed = 0;
  const strip = (list: RefHolder[] | undefined) =>
    Array.isArray(list)
      ? list.map(o => {
          if (!o || !Array.isArray(o.refs) || !o.refs.includes(rid)) return o;
          removed += o.refs.filter(x => x === rid).length;
          return { ...o, refs: o.refs.filter(x => x !== rid) };
        })
      : list;
  const next = { ...tab, nodes: strip(tab.nodes), edges: strip(tab.edges) };
  return removed ? { tab: next, removed } : null;
}

/**
 * 刪除一篇論文：拿掉畫布引用、刪掉文獻條目、PDF 資料夾移進垃圾桶。
 * 任何一步失敗都把已完成的步驟還原，避免只刪一半。
 */
export function createPaperDiscard({ projects, trashPaperDir }: DiscardPaperDeps) {
  return function discardPaper(pid: string, rid: string): DiscardResult {
    const ref = projects.getItem(pid, 'refs', rid);
    const tabs = projects.items(pid, 'tabs') as Record<string, TabLike>;
    const changed: Array<{ id: string; before: TabLike; after: TabLike }> = [];
    let unlinked = 0;
    for (const [id, tab] of Object.entries(tabs)) {
      const out = stripRefFromTab(tab, rid);
      if (out) {
        changed.push({ id, before: tab, after: out.tab });
        unlinked += out.removed;
      }
    }

    let restoreDir: (() => void) | null = null;
    const saved: typeof changed = [];
    let refDeleted = false;
    try {
      restoreDir = trashPaperDir(pid, rid);
      for (const c of changed) {
        projects.saveItem(pid, 'tabs', c.id, c.after);
        saved.push(c);
      }
      if (ref) {
        projects.deleteItem(pid, 'refs', rid);
        refDeleted = true;
      }
    } catch (error) {
      if (refDeleted && ref && typeof ref === 'object') projects.saveItem(pid, 'refs', rid, ref);
      for (const c of saved.reverse()) projects.saveItem(pid, 'tabs', c.id, c.before);
      restoreDir?.();
      throw error;
    }
    return { unlinked };
  };
}
