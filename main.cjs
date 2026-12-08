// Paper Javis 桌面版（Electron）
// 視窗載入本機伺服器提供的網頁；伺服器在 app 內部執行，只聽 127.0.0.1。
// 資料存在使用者資料夾：macOS 是 ~/Library/Application Support/Paper Javis/data
// 需要 AI 時呼叫電腦上已登入的 Claude Code（claude -p），不需要 API key。
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn, execFile } = require('child_process');

const IS_ELECTRON = !!process.versions.electron;
const electron = IS_ELECTRON ? require('electron') : null;
const app = electron && electron.app;

const WEB = path.join(__dirname, 'web');
const DATA = process.env.PJ_DATA || (app ? path.join(app.getPath('userData'), 'data') : path.join(__dirname, 'data'));
const PROJ = path.join(DATA, 'projects');
// 這台電腦的設定（備份位置等），不放在資料夾裡
const CONF_DIR = process.env.PJ_CONF || (app ? app.getPath('userData') : __dirname);
const CONF_FILE = path.join(CONF_DIR, 'config.json');
let conf = (() => { try { return JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')); } catch (_) { return {}; } })();
delete conf.dataDir; // 這個版本不使用共用資料夾，固定用預設位置
function saveConf() { try { fs.mkdirSync(CONF_DIR, { recursive: true }); fs.writeFileSync(CONF_FILE, JSON.stringify(conf, null, 1)); } catch (_) { /* 略過 */ } }
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_BODY = 8 * 1024 * 1024;

const BASE_ARGS = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
  '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence'];
const MODES = { text: { tools: '', allow: null, timeout: 300 }, research: { tools: 'WebSearch,WebFetch', allow: 'WebSearch,WebFetch', timeout: 900 } };
const DENY = 'Bash,PowerShell,Write,Edit,MultiEdit,NotebookEdit,Read,Glob,Grep,Agent,Task';
const MODELS = new Set(['', 'sonnet', 'opus', 'haiku']);

// ---------------- 檔案存放 ----------------
function readJSON(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function writeJSON(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = path.join(path.dirname(p), `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), 'utf8');
  fs.renameSync(tmp, p);
}
function listDir(d) {
  const out = {};
  if (!fs.existsSync(d)) return out;
  for (const f of fs.readdirSync(d).sort()) {
    if (!f.endsWith('.json') || f.startsWith('.')) continue;
    const o = readJSON(path.join(d, f));
    if (o && typeof o === 'object') out[f.slice(0, -5)] = o;
  }
  return out;
}
function listProjects() {
  if (!fs.existsSync(PROJ)) return [];
  return fs.readdirSync(PROJ).sort().map(id => {
    const m = readJSON(path.join(PROJ, id, 'meta.json'));
    return m && typeof m === 'object' ? { ...m, id } : null;
  }).filter(Boolean);
}

// ---------------- 找到 Claude Code ----------------
let shellPath = null;
function loginShellPath() {
  // 從 Dock 打開的 app 拿到的 PATH 很短，向使用者的登入 shell 要完整的 PATH，才找得到 claude 和 node
  if (shellPath !== null || process.platform === 'win32') return Promise.resolve(shellPath || '');
  return new Promise(res => {
    const sh = process.env.SHELL || '/bin/zsh';
    execFile(sh, ['-ilc', 'printf "__PJPATH__%s__PJEND__" "$PATH"'], { timeout: 8000 }, (err, out) => {
      const m = /__PJPATH__(.*)__PJEND__/s.exec(out || '');
      shellPath = m ? m[1] : '';
      res(shellPath);
    });
  });
}
function envWithPath() {
  const home = os.homedir();
  const extra = process.platform === 'win32'
    ? [path.join(home, '.local', 'bin'), path.join(process.env.APPDATA || '', 'npm'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links')]
    : [path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
  const parts = [...(shellPath ? shellPath.split(path.delimiter) : []), ...extra, ...(process.env.PATH || '').split(path.delimiter)];
  return { ...process.env, PATH: [...new Set(parts.filter(Boolean))].join(path.delimiter) };
}
function which(cmd, env) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    for (const e of exts) {
      const p = path.join(dir, cmd + e);
      try { if (fs.statSync(p).isFile()) return p; } catch (_) { /* 沒有 */ }
    }
  }
  return null;
}
async function claudeExe() {
  if (process.env.PJ_CLAUDE) return process.env.PJ_CLAUDE;
  await loginShellPath();
  return which('claude', envWithPath());
}
function spawnClaude(exe, args, opts) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe)) {
    // npm 裝的 claude.cmd：優先直接用 node 執行它背後的 cli.js，避免 cmd.exe 的引號問題
    const cli = path.join(path.dirname(exe), 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
    if (fs.existsSync(cli)) {
      const node = which('node', opts.env || process.env);
      if (node) return spawn(node, [cli, ...args], { ...opts, windowsHide: true });
      return spawn(process.execPath, [cli, ...args], { ...opts, env: { ...(opts.env || process.env), ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    }
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    return spawn('cmd.exe', ['/d', '/s', '/c', '"' + [exe, ...args].map(q).join(' ') + '"'], { ...opts, windowsHide: true, windowsVerbatimArguments: true });
  }
  return spawn(exe, args, { ...opts, windowsHide: true });
}
let statusCache = { t: 0, v: null };
async function claudeStatus(force) {
  if (!force && statusCache.v && Date.now() - statusCache.t < 60000) return statusCache.v;
  const exe = await claudeExe();
  const st = { found: false, version: '', path: exe || '' };
  if (exe) {
    st.version = await new Promise(res => {
      let out = '';
      const p = spawnClaude(exe, ['--version'], { env: envWithPath() });
      const timer = setTimeout(() => p.kill(), 20000);
      p.stdout.on('data', d => { out += d; });
      p.stderr.on('data', d => { out += d; });
      p.on('error', () => { clearTimeout(timer); res(''); });
      p.on('close', code => { clearTimeout(timer); res(code === 0 ? out.trim().split(/\r?\n/)[0] : ''); });
    });
    st.found = !!st.version;
  }
  statusCache = { t: Date.now(), v: st };
  return st;
}
function claudeArgs(mode, model, useTools) {
  const m = MODES[mode];
  const a = [...BASE_ARGS];
  if (useTools) a.push('--tools', m.tools);
  if (m.allow) a.push('--allowedTools', m.allow);
  a.push('--disallowedTools', DENY);
  if (model) a.push('--model', model);
  return a;
}

// 執行 claude -p，把過程轉成簡單事件：init / delta / tool / done / error
async function runClaude(prompt, mode, model, emit, isGone, useTools = true) {
  const exe = await claudeExe();
  if (!exe) return emit({ t: 'error', message: '找不到 Claude Code（claude 指令）。請先安裝並登入 Claude Code。' });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-claude-')); // 空的工作資料夾，Claude 看不到你的其他檔案
  const cleanup = () => { try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) { /* 略過 */ } };
  let proc;
  try {
    proc = spawnClaude(exe, claudeArgs(mode, model, useTools), { cwd: work, env: envWithPath() });
  } catch (e) { cleanup(); return emit({ t: 'error', message: '無法啟動 Claude Code：' + e.message }); }
  let buf = '', err = '', result = null, done = false;
  const timer = setTimeout(() => proc.kill(), MODES[mode].timeout * 1000);
  const watch = setInterval(() => { if (isGone()) proc.kill(); }, 500);
  proc.stdin.on('error', () => {});
  proc.stdin.end(prompt, 'utf8');
  proc.stderr.on('data', d => { err = (err + d).slice(-4000); });
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch (_) { continue; }
      if (ev.type === 'stream_event') {
        const d = (ev.event || {}).delta || {};
        if (d.type === 'text_delta' && d.text) emit({ t: 'delta', text: d.text });
      } else if (ev.type === 'assistant') {
        for (const c of ((ev.message || {}).content || [])) {
          if (c.type === 'tool_use') { const inp = c.input || {}; emit({ t: 'tool', name: c.name || '', detail: String(inp.query || inp.url || '').slice(0, 200) }); }
        }
      } else if (ev.type === 'system' && ev.subtype === 'init') emit({ t: 'init', model: ev.model || '' });
      else if (ev.type === 'result') result = ev;
    }
  });
  return new Promise(resolve => {
    const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); clearInterval(watch); cleanup(); fn && fn(); resolve(); };
    proc.on('error', e => finish(() => emit({ t: 'error', message: '無法啟動 Claude Code：' + e.message })));
    proc.on('close', () => {
      if (isGone()) return finish();
      if (!result) {
        if (useTools && /unknown option/i.test(err) && /--tools/.test(err)) {
          // 舊版 Claude Code 不認得 --tools：改成只用 allowed/disallowed 限制再試一次
          done = true; clearTimeout(timer); clearInterval(watch); cleanup();
          return runClaude(prompt, mode, model, emit, isGone, false).then(resolve);
        }
        return finish(() => emit({ t: 'error', message: 'Claude Code 沒有回傳結果。' + (err.trim() ? '\n' + err.trim().slice(-400) : '') }));
      }
      if (result.is_error || (result.subtype && result.subtype !== 'success')) {
        let msg = String(result.result || result.terminal_reason || result.subtype);
        if (/limit/i.test(msg)) msg += '（用量到上限了，等額度恢復後再試）';
        if (/auth|log ?in/i.test(msg)) msg += '（請先打開「終端機」執行 claude 並登入）';
        return finish(() => emit({ t: 'error', message: msg }));
      }
      finish(() => emit({ t: 'done', text: result.result || '' }));
    });
  });
}

// ---------------- 自動備份（每個專案一個資料夾） ----------------
// 備份資料夾/
//   專案名稱/
//     .paper-javis-project      ← 記錄這個資料夾屬於哪個專案
//     專案名稱 2026-12-08 1810.json
const crypto = require('crypto');
const BK_DAY = 20 * 3600 * 1000;      // 超過 20 小時就檢查一次（每天一次）
const BK_FILE_RE = /^.+ \d{4}-\d{2}-\d{2} \d{4}(-\d+)?\.json$/;
const BK_OLD_RE = /^Paper Javis 備份 \d{4}-\d{2}-\d{2} \d{4}(-\d+)?\.json$/; // 舊版的全部專案備份
const MARK = '.paper-javis-project';
const TRASH_DAYS = 30;
const bk = () => {
  const b = (conf.backup = conf.backup || {});
  return Object.assign(b, { enabled: !!b.enabled, dir: b.dir || '', keep: b.keep || 30, last: b.last || 0, lastError: b.lastError || '', projects: b.projects || {} });
};
function suggestBackupDir() {
  const home = os.homedir(), isDir = d => { try { return !!d && fs.statSync(d).isDirectory(); } catch (_) { return false; } };
  const name = 'Paper Javis 備份';
  // Mac：iCloud 雲碟；Windows：iCloud for Windows → OneDrive → 文件
  const icloud = process.platform === 'win32' ? path.join(home, 'iCloudDrive') : path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  if (isDir(icloud)) return { dir: path.join(icloud, name), kind: 'icloud' };
  if (process.platform === 'win32') {
    const od = process.env.OneDrive || process.env.OneDriveConsumer || path.join(home, 'OneDrive');
    if (isDir(od)) return { dir: path.join(od, name), kind: 'onedrive' };
  }
  return { dir: path.join(home, 'Documents', name), kind: 'documents' };
}
// 資料夾和檔名不能用的字元換掉
function safeName(s) {
  const t = String(s || '').replace(/[\/\\:*?"<>|\x00-\x1f]+/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').replace(/\s+/g, ' ').slice(0, 60);
  return t || '未命名專案';
}
function projectData(pid) {
  const d = path.join(PROJ, pid);
  const meta = readJSON(path.join(d, 'meta.json'));
  if (!meta) return null;
  return { meta: { ...meta, id: pid }, tabs: listDir(path.join(d, 'tabs')), refs: listDir(path.join(d, 'refs')) };
}
// 內容指紋：只看專案內容，不看 updatedAt 這類時間欄位
function digest(data) {
  const { updatedAt, ...meta } = data.meta;
  return crypto.createHash('sha1').update(JSON.stringify({ meta, tabs: data.tabs, refs: data.refs })).digest('hex');
}
const markOf = d => { try { return fs.readFileSync(path.join(d, MARK), 'utf8').trim(); } catch (_) { return ''; } };
// 找到（必要時建立或改名）這個專案的備份資料夾
function projectFolder(root, pid, name, create) {
  const rec = bk().projects[pid] || {};
  let want = safeName(name);
  const owner = n => markOf(path.join(root, n));
  // 同名資料夾已經屬於別的專案 → 後面加短代碼
  if (fs.existsSync(path.join(root, want)) && owner(want) && owner(want) !== pid) want = `${want} (${pid.slice(-4)})`;
  const cur = rec.folder && fs.existsSync(path.join(root, rec.folder)) && owner(rec.folder) === pid ? rec.folder : '';
  if (cur && cur !== want && !fs.existsSync(path.join(root, want))) {
    try { fs.renameSync(path.join(root, cur), path.join(root, want)); return want; } catch (_) { return cur; } // 專案改名 → 資料夾跟著改
  }
  if (cur) return cur;
  if (!create) return fs.existsSync(path.join(root, want)) && owner(want) === pid ? want : '';
  fs.mkdirSync(path.join(root, want), { recursive: true });
  if (!owner(want)) fs.writeFileSync(path.join(root, want, MARK), pid + '\n');
  return want;
}
function backupFiles(dir) {
  // 依寫入時間排序（舊到新），同一分鐘內的多份也不會排錯
  try {
    return fs.readdirSync(dir).filter(f => BK_FILE_RE.test(f) && !f.startsWith('.'))
      .map(f => { let t = 0; try { t = fs.statSync(path.join(dir, f)).mtimeMs; } catch (_) { /* 略過 */ } return { f, t }; })
      .sort((x, y) => x.t - y.t || (x.f < y.f ? -1 : 1)).map(x => x.f);
  } catch (_) { return []; }
}
function stampNow() {
  const now = new Date(), pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`;
}
// 備份一個專案；force=false 時內容沒變就略過
function backupProject(pid, force) {
  const b = bk(), data = projectData(pid);
  if (!data) return null;
  const hash = digest(data), rec = b.projects[pid] || {};
  if (!force && rec.hash === hash && rec.folder && fs.existsSync(path.join(b.dir, rec.folder, rec.file || ''))) {
    projectFolder(b.dir, pid, data.meta.name, false); // 名稱改了的話資料夾還是要跟著改
    return { pid, skipped: true };
  }
  const folder = projectFolder(b.dir, pid, data.meta.name, true), dir = path.join(b.dir, folder);
  const base = safeName(data.meta.name) + ' ' + stampNow();
  let name = base + '.json', i = 2;
  while (fs.existsSync(path.join(dir, name))) name = base + '-' + (i++) + '.json';
  const body = JSON.stringify({ schema: 'paper-javis-project-backup/v1', exportedAt: new Date().toISOString(), device: os.hostname(), ...data }, null, 1);
  const tmp = path.join(dir, '.' + name + '.tmp');
  fs.writeFileSync(tmp, body, 'utf8');
  fs.renameSync(tmp, path.join(dir, name));
  const files = backupFiles(dir), keep = Math.max(3, Math.min(365, Number(b.keep) || 30));
  for (const f of files.slice(0, Math.max(0, files.length - keep))) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) { /* 略過 */ } }
  b.projects[pid] = { folder, file: name, hash, last: Date.now() };
  return { pid, file: name, folder };
}
// 備份所有有變動的專案
function makeBackup(opts = {}) {
  const b = bk();
  if (!b.dir) throw new Error('還沒選備份資料夾');
  fs.mkdirSync(b.dir, { recursive: true });
  const out = { made: [], skipped: 0 };
  let firstErr = null;
  for (const m of listProjects()) {
    if (opts.only && m.id !== opts.only) continue;
    try { const r = backupProject(m.id, !!opts.force); if (r && r.skipped) out.skipped++; else if (r) out.made.push(r); }
    catch (e) { firstErr = firstErr || e; }
  }
  b.last = Date.now(); b.lastError = firstErr ? String(firstErr.message || firstErr).slice(0, 300) : ''; saveConf();
  if (firstErr && !out.made.length) throw firstErr;
  return out;
}
function backupIfDue() {
  const b = bk();
  purgeTrash();
  if (!b.enabled || !b.dir) return;
  const ps = listProjects();
  if (!ps.length) return;
  // 每天一次；新專案（或剛升級到分專案備份）不用等，下一次檢查就先備份
  if (Date.now() - (b.last || 0) < BK_DAY && ps.every(m => b.projects[m.id])) return;
  try { makeBackup(); } catch (e) { b.lastError = String(e.message || e).slice(0, 300); saveConf(); }
}
function backupStatus() {
  const b = bk(), s = suggestBackupDir();
  let old = 0; try { old = b.dir ? fs.readdirSync(b.dir).filter(f => BK_OLD_RE.test(f)).length : 0; } catch (_) { /* 略過 */ }
  const per = {};
  for (const [pid, r] of Object.entries(b.projects)) per[pid] = { last: r.last || 0, folder: r.folder || '' };
  return { enabled: !!b.enabled, dir: b.dir, keep: b.keep, last: b.last, lastError: b.lastError, projects: per, oldFull: old, suggested: s.dir, suggestedKind: s.kind, canChoose: IS_ELECTRON };
}
// 某個專案的所有備份（新到舊），附上當時的大小
function projectHistory(pid) {
  const b = bk(), meta = readJSON(path.join(PROJ, pid, 'meta.json'));
  if (!b.dir) return { files: [] };
  const folder = projectFolder(b.dir, pid, meta ? meta.name : '', false) || (b.projects[pid] || {}).folder || '';
  const dir = folder ? path.join(b.dir, folder) : '';
  if (!dir || markOf(dir) !== pid) return { files: [], folder: '' };
  const files = backupFiles(dir).reverse().map(f => {
    let st = null; try { st = fs.statSync(path.join(dir, f)); } catch (_) { /* 略過 */ }
    const j = readJSON(path.join(dir, f)) || {};
    return { file: f, time: st ? st.mtimeMs : 0, bytes: st ? st.size : 0, ...countData(j) };
  });
  return { folder, files };
}
function readBackupFile(pid, file) {
  const b = bk(), rec = b.projects[pid] || {};
  if (!b.dir || !BK_FILE_RE.test(file) || file.includes('/') || file.includes('\\')) return null;
  const meta = readJSON(path.join(PROJ, pid, 'meta.json'));
  const folder = projectFolder(b.dir, pid, meta ? meta.name : '', false) || rec.folder;
  if (!folder || markOf(path.join(b.dir, folder)) !== pid) return null;
  return readJSON(path.join(b.dir, folder, file));
}

// ---------------- 專案統計（主頁用） ----------------
function countData(d) {
  const tabs = Object.values(d.tabs || {});
  let nodes = 0, todo = 0, todoDone = 0;
  for (const t of tabs) {
    nodes += (t.nodes || []).length;
    for (const n of t.notes || []) if (n.kind === 'todo') { if (n.done) todoDone++; else todo++; }
  }
  const mt = (d.meta && d.meta.tabs) || [];
  const status = { plan: 0, ready: 0, done: 0 };
  for (const t of mt) status[['ready', 'done'].includes(t.status) ? t.status : 'plan']++;
  return { tabs: mt.length || tabs.length, nodes, refs: Object.keys(d.refs || {}).length, todo, todoDone, status };
}
function homeList() {
  return listProjects().map(m => {
    const d = projectData(m.id);
    return { ...m, stats: d ? countData(d) : null };
  });
}

// ---------------- 最近刪除 ----------------
const TRASH = path.join(DATA, 'trash');
function trashList() {
  if (!fs.existsSync(TRASH)) return [];
  return fs.readdirSync(TRASH).map(n => {
    const mm = n.match(/^(.+)-(\d{10,})$/);
    if (!mm) return null;
    const meta = readJSON(path.join(TRASH, n, 'meta.json'));
    if (!meta) return null;
    const d = { meta, tabs: listDir(path.join(TRASH, n, 'tabs')), refs: listDir(path.join(TRASH, n, 'refs')) };
    return { id: n, pid: mm[1], name: meta.name || '未命名專案', deletedAt: Number(mm[2]), ...countData(d) };
  }).filter(Boolean).sort((a, b) => b.deletedAt - a.deletedAt);
}
function purgeTrash() {
  for (const t of trashList()) {
    if (Date.now() - t.deletedAt > TRASH_DAYS * 864e5) { try { fs.rmSync(path.join(TRASH, t.id), { recursive: true, force: true }); } catch (_) { /* 略過 */ } }
  }
}
function restoreTrash(id) {
  const t = trashList().find(x => x.id === id);
  if (!t) throw new Error('找不到這個專案');
  let pid = t.pid;
  if (!ID_RE.test(pid) || fs.existsSync(path.join(PROJ, pid))) pid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  fs.renameSync(path.join(TRASH, id), path.join(PROJ, pid));
  const mp = path.join(PROJ, pid, 'meta.json'), meta = readJSON(mp);
  writeJSON(mp, { ...meta, id: pid, updatedAt: Date.now() });
  return pid;
}

// ---------------- HTTP ----------------
function sendJSON(res, obj, code = 200) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
const err = (res, code, msg) => sendJSON(res, { error: msg }, code);
function originOk(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return ['127.0.0.1', 'localhost'].includes(new URL(o).hostname); } catch (_) { return false; }
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(new Error('內容太大')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('格式錯誤')); } });
    req.on('error', reject);
  });
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
function serveStatic(res, rel) {
  const f = path.resolve(WEB, rel || 'index.html');
  if (!f.startsWith(path.resolve(WEB) + path.sep)) return err(res, 404, '找不到');
  fs.readFile(f, (e, b) => {
    if (e) return err(res, 404, '找不到');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
    res.end(b);
  });
}

async function handle(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const m = req.method;
  if (m !== 'GET' && !originOk(req)) return err(res, 403, '不接受來自其他網站的請求');
  if (p[0] !== 'api') return m === 'GET' ? serveStatic(res, p.join('/')) : err(res, 404, '找不到');

  if (m === 'GET' && p.length === 2 && p[1] === 'projects') return sendJSON(res, u.searchParams.has('stats') ? homeList() : listProjects());
  if (p[1] === 'trash') {
    if (m === 'GET' && p.length === 2) return sendJSON(res, trashList().map(t => ({ ...t, expiresAt: t.deletedAt + TRASH_DAYS * 864e5 })));
    if (m === 'POST' && p.length === 4 && p[3] === 'restore') {
      try { return sendJSON(res, { pid: restoreTrash(p[2]) }); } catch (e) { return err(res, 400, e.message); }
    }
  }
  if (m === 'GET' && p.length === 3 && p[1] === 'projects' && ID_RE.test(p[2])) {
    const d = path.join(PROJ, p[2]);
    const meta = readJSON(path.join(d, 'meta.json'));
    if (!meta) return err(res, 404, '沒有這個專案');
    return sendJSON(res, { meta, tabs: listDir(path.join(d, 'tabs')), refs: listDir(path.join(d, 'refs')) });
  }
  if (m === 'GET' && p[1] === 'claude' && p[2] === 'status') return sendJSON(res, await claudeStatus(u.searchParams.has('force')));
  if (p[1] === 'backup') {
    if (m === 'GET' && p.length === 2) return sendJSON(res, backupStatus());
    if (m === 'POST' && p[2] === 'choose') {
      if (!IS_ELECTRON) return err(res, 400, '只有桌面版可以選資料夾');
      const r = await electron.dialog.showOpenDialog({ title: '選擇備份資料夾', defaultPath: bk().dir || path.dirname(suggestBackupDir().dir), properties: ['openDirectory', 'createDirectory'], buttonLabel: '備份到這裡' });
      return sendJSON(res, r.canceled || !r.filePaths[0] ? { canceled: true } : { path: r.filePaths[0] });
    }
    if (m === 'POST' && p[2] === 'set') {
      let body; try { body = await readBody(req); } catch (e) { return err(res, 400, e.message); }
      const b = bk();
      if (body.dir !== undefined) {
        const d = String(body.dir || '');
        if (!path.isAbsolute(d)) return err(res, 400, '資料夾路徑不正確');
        try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); } catch (e) { return err(res, 400, '這個資料夾無法寫入：' + e.message); }
        b.dir = d;
      }
      if (body.enabled !== undefined) b.enabled = !!body.enabled;
      if (body.keep !== undefined) b.keep = Math.max(3, Math.min(365, Number(body.keep) || 30));
      saveConf();
      if (b.enabled && b.dir && (!b.last || body.dir !== undefined)) { try { makeBackup(); } catch (e) { b.lastError = String(e.message || e); saveConf(); } }
      return sendJSON(res, backupStatus());
    }
    if (m === 'POST' && p[2] === 'now') {
      let body = {}; try { body = await readBody(req); } catch (_) { /* 沒有內容 */ }
      const only = body.pid && ID_RE.test(body.pid) ? body.pid : '';
      try { const r = makeBackup({ only, force: !!only }); return sendJSON(res, { ...backupStatus(), made: r }); }
      catch (e) { bk().lastError = String(e.message || e).slice(0, 300); saveConf(); return err(res, 500, '備份失敗：' + e.message); }
    }
    if (m === 'GET' && p[2] === 'history' && ID_RE.test(p[3] || '')) return sendJSON(res, projectHistory(p[3]));
    if (m === 'GET' && p[2] === 'file' && ID_RE.test(p[3] || '') && p[4]) {
      const j = readBackupFile(p[3], p[4]);
      return j ? sendJSON(res, j) : err(res, 404, '找不到這份備份');
    }
    if (m === 'POST' && p[2] === 'reveal') {
      let body = {}; try { body = await readBody(req); } catch (_) { /* 沒有內容 */ }
      const b = bk();
      if (IS_ELECTRON && b.dir) {
        let d = b.dir;
        if (body.pid && ID_RE.test(body.pid)) { const meta = readJSON(path.join(PROJ, body.pid, 'meta.json')); const f = projectFolder(b.dir, body.pid, meta ? meta.name : '', false); if (f) d = path.join(b.dir, f); }
        fs.mkdirSync(d, { recursive: true }); electron.shell.openPath(d);
      }
      return sendJSON(res, { ok: true });
    }
  }
  if (m === 'GET' && p[1] === 'info') return sendJSON(res, { app: IS_ELECTRON ? 'desktop' : 'node', dataDir: DATA, canReveal: IS_ELECTRON });
  if (m === 'POST' && p[1] === 'reveal') { if (IS_ELECTRON) { fs.mkdirSync(DATA, { recursive: true }); electron.shell.openPath(DATA); } return sendJSON(res, { ok: true }); }

  if (m === 'PUT') {
    let body; try { body = await readBody(req); } catch (e) { return err(res, 400, e.message); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return err(res, 400, '格式錯誤');
    if (p.length === 4 && p[1] === 'projects' && ID_RE.test(p[2]) && p[3] === 'meta') {
      writeJSON(path.join(PROJ, p[2], 'meta.json'), { ...body, id: p[2] });
      return sendJSON(res, { ok: true });
    }
    if (p.length === 5 && p[1] === 'projects' && ID_RE.test(p[2]) && ['tabs', 'refs'].includes(p[3]) && ID_RE.test(p[4])) {
      if (!fs.existsSync(path.join(PROJ, p[2], 'meta.json'))) return err(res, 404, '沒有這個專案');
      writeJSON(path.join(PROJ, p[2], p[3], p[4] + '.json'), { ...body, id: p[4] });
      return sendJSON(res, { ok: true });
    }
  }
  if (m === 'DELETE') {
    if (p.length === 3 && p[1] === 'projects' && ID_RE.test(p[2])) {
      const d = path.join(PROJ, p[2]);
      if (fs.existsSync(d)) { const trash = path.join(DATA, 'trash'); fs.mkdirSync(trash, { recursive: true }); fs.renameSync(d, path.join(trash, `${p[2]}-${Date.now()}`)); }
      return sendJSON(res, { ok: true });
    }
    if (p.length === 5 && p[1] === 'projects' && ID_RE.test(p[2]) && ['tabs', 'refs'].includes(p[3]) && ID_RE.test(p[4])) {
      fs.rmSync(path.join(PROJ, p[2], p[3], p[4] + '.json'), { force: true });
      return sendJSON(res, { ok: true });
    }
  }
  if (m === 'POST' && p.length === 2 && p[1] === 'claude') {
    let body; try { body = await readBody(req); } catch (e) { return err(res, 400, e.message); }
    const prompt = String(body.prompt || '');
    const mode = MODES[body.mode] ? body.mode : 'text';
    const model = MODELS.has(body.model) ? body.model : '';
    if (!prompt.trim()) return err(res, 400, '沒有內容');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    let gone = false;
    res.on('close', () => { if (!res.writableEnded) gone = true; });
    await runClaude(prompt, mode, model, ev => { if (!gone) res.write(JSON.stringify(ev) + '\n'); }, () => gone);
    return res.end();
  }
  return err(res, 404, '找不到');
}

function startServer(port) {
  fs.mkdirSync(PROJ, { recursive: true });
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => handle(req, res).catch(e => { try { err(res, 500, String(e.message || e)); } catch (_) { /* 已送出 */ } }));
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => resolve(srv.address().port));
  });
}

// ---------------- 桌面視窗 ----------------
const DESKTOP_PORT = 18765; // 固定連接埠：瀏覽器記住的設定（例如上次開的專案）才會保留

function buildMenu() {
  const { Menu } = electron;
  const isMac = process.platform === 'darwin';
  const tpl = [
    ...(isMac ? [{ label: 'Paper Javis', submenu: [{ role: 'about', label: '關於 Paper Javis' }, { type: 'separator' }, { role: 'hide', label: '隱藏 Paper Javis' }, { role: 'hideOthers', label: '隱藏其他' }, { type: 'separator' }, { role: 'quit', label: '結束 Paper Javis' }] }] : []),
    { label: '編輯', submenu: [{ role: 'undo', label: '還原' }, { role: 'redo', label: '重做' }, { type: 'separator' }, { role: 'cut', label: '剪下' }, { role: 'copy', label: '拷貝' }, { role: 'paste', label: '貼上' }, { role: 'selectAll', label: '全選' }] },
    { label: '顯示', submenu: [{ role: 'reload', label: '重新載入' }, { role: 'resetZoom', label: '實際大小' }, { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '縮小' }, { type: 'separator' }, { role: 'togglefullscreen', label: '全螢幕' }, { role: 'toggleDevTools', label: '開發者工具' }] },
    { label: '資料', submenu: [{ label: process.platform === 'darwin' ? '在 Finder 中顯示資料夾' : '打開資料夾', click: () => { fs.mkdirSync(DATA, { recursive: true }); electron.shell.openPath(DATA); } }] },
    { label: '視窗', submenu: [{ role: 'minimize', label: '縮到最小' }, { role: 'zoom', label: '縮放' }, ...(isMac ? [{ role: 'front', label: '全部移到最前' }] : [{ role: 'close', label: '關閉' }])] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

function createWindow(port) {
  const { BrowserWindow, shell } = electron;
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, title: 'Paper Javis', backgroundColor: '#f4f1ec', show: false,
    ...(process.platform === 'darwin' ? {} : { icon: path.join(__dirname, 'icon.png') }),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  const home = `http://127.0.0.1:${port}/`;
  win.once('ready-to-show', () => win.show());
  // 文獻連結等外部網址交給預設瀏覽器打開
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(home)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  win.loadURL(home);
  return win;
}

if (IS_ELECTRON) {
  if (!app.requestSingleInstanceLock()) { app.quit(); }
  else {
    let win = null, port = 0;
    app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
    app.whenReady().then(async () => {
      setTimeout(backupIfDue, 15000);              // 打開後稍等一下再檢查要不要備份
      setInterval(backupIfDue, 3600 * 1000);       // 一直開著的話每小時檢查一次
      buildMenu();
      loginShellPath(); // 先在背景取得 PATH
      try { port = await startServer(DESKTOP_PORT); } catch (_) { port = await startServer(0); }
      win = createWindow(port);
      win.on('closed', () => { win = null; });
      app.on('activate', () => { if (!win) { win = createWindow(port); win.on('closed', () => { win = null; }); } });
    });
    app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  }
} else if (require.main === module) {
  // 不經 Electron 直接用 node 執行（測試用）：node main.cjs [port]
  if (process.env.PJ_BK_TEST) setTimeout(backupIfDue, 500);
  startServer(Number(process.argv[2]) || 8765).then(p => console.log('Paper Javis 伺服器：http://127.0.0.1:' + p + '\n資料：' + DATA));
}

module.exports = { startServer };
