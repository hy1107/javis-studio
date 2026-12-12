// Save immutable snapshots in order, including retries after a failed write.
export function createAutosave({ currentProject, currentStore, onMeta, status }) {
  const dirty = { meta: false, tabs: new Set(), refs: new Set(), dTabs: new Set(), dRefs: new Set() };
  const notes = new Map();
  const pending = [];
  let timer;
  let saving;

  function touch(kind, id) {
    if (!currentProject()) return;
    if (kind === 'meta') dirty.meta = true;
    else dirty[kind].add(id);
    status('● 有變更，準備儲存…');
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  }

  function saveNotes(rid, highlights) {
    notes.set(rid, highlights);
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  }

  function reset() {
    notes.clear();
    clearTimeout(timer);
    dirty.meta = false;
    for (const key of ['tabs', 'refs', 'dTabs', 'dRefs']) dirty[key].clear();
  }

  function hasChanges() {
    return !!(notes.size || dirty.meta || dirty.tabs.size || dirty.refs.size || dirty.dTabs.size || dirty.dRefs.size);
  }

  function snapshot(project) {
    const changed = key => [...dirty[key]].map(id => project[key][id]).filter(Boolean);
    const job = {
      pid: project.meta.id,
      meta: dirty.meta ? { ...project.meta, updatedAt: Date.now() } : null,
      tabs: changed('tabs'),
      refs: changed('refs'),
      notes: [...notes],
      dTabs: [...dirty.dTabs],
      dRefs: [...dirty.dRefs],
    };
    pending.push({ store: currentStore(), job: JSON.parse(JSON.stringify(job)) });
    reset();
  }

  async function drain() {
    status('儲存中…');
    try {
      while (pending.length) {
        const { store, job } = pending[0];
        if (job.meta) {
          await store.saveMeta(job.meta);
          onMeta(job.meta);
        }
        for (const tab of job.tabs) await store.saveTab(job.pid, tab);
        for (const ref of job.refs) await store.saveRef(job.pid, ref);
        for (const [rid, highlights] of job.notes) await store.saveNotes(job.pid, rid, highlights);
        for (const id of job.dTabs) await store.delTab(job.pid, id);
        for (const id of job.dRefs) await store.delRef(job.pid, id);
        pending.shift();
      }
      const time = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
      if (!hasChanges()) status(currentStore().mode === 'local' ? '已存在此瀏覽器' : '✓ 已儲存 ' + time, 'ok');
      return true;
    } catch (error) {
      status('儲存失敗：' + (error?.message || '請稍後再試'), 'bad');
      return false;
    }
  }

  function flush() {
    const project = currentProject();
    if (project && hasChanges()) snapshot(project);
    if (!saving && pending.length) {
      saving = drain().finally(() => { saving = undefined; });
    }
    return saving || Promise.resolve(true);
  }

  function hasPending() {
    return !!saving || pending.length > 0 || hasChanges();
  }

  return { dirty, touch, saveNotes, flush, hasPending };
}
