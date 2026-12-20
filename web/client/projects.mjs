export async function apiJ(method, url, body) {
  const desktop = globalThis.javis;
  if (desktop) {
    if (method === 'GET' && url === '/api/info') return desktop.info();
    if (method === 'POST' && url === '/api/reveal') return desktop.reveal();
    if (method === 'POST' && url === '/api/backup/choose') return desktop.chooseBackup();
    if (method === 'POST' && url === '/api/nlm/choose' && desktop.chooseNlm) {
      const picked = await desktop.chooseNlm();
      if (picked?.canceled || !picked?.path) return apiJ('GET', '/api/nlm');
      body = { dir: picked.path };
    }
  }
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(result?.error || '伺服器錯誤 ' + response.status);
    error.status = response.status;
    error.conflict = !!result?.conflict;
    throw error;
  }
  return result;
}

const projectUrl = id => '/api/projects/' + encodeURIComponent(id);
const itemUrl = (pid, collection, id) => projectUrl(pid) + '/' + collection + '/' + encodeURIComponent(id);

export const apiStore = {
  mode: 'api',
  list: () => apiJ('GET', '/api/projects'),
  async load(pid) {
    const project = await apiJ('GET', projectUrl(pid));
    return { tabs: project.tabs || {}, refs: project.refs || {} };
  },
  saveMeta: meta => apiJ('PUT', projectUrl(meta.id) + '/meta', meta),
  saveTab: (pid, tab) => apiJ('PUT', itemUrl(pid, 'tabs', tab.id), tab),
  delTab: (pid, id) => apiJ('DELETE', itemUrl(pid, 'tabs', id)),
  saveRef: (pid, ref) => apiJ('PUT', itemUrl(pid, 'refs', ref.id), ref),
  delRef: (pid, id) => apiJ('DELETE', itemUrl(pid, 'refs', id)),
  saveNotes: (pid, rid, highlights) => apiJ('PUT', itemUrl(pid, 'papers', rid) + '/notes', { highlights }),
  delProject: pid => apiJ('DELETE', projectUrl(pid)),
};
