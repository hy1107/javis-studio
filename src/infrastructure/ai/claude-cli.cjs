'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');
const { createInterface } = require('node:readline');

const BASE_ARGS = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
  '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence'];
const MODES = { text: { tools: '', allow: null, timeout: 300 }, long: { tools: '', allow: null, timeout: 600 }, research: { tools: 'WebSearch,WebFetch', allow: 'WebSearch,WebFetch', timeout: 900 },
  // 翻譯：只能讀工作資料夾裡那一頁 PDF
  read: { tools: 'Read', allow: 'Read', timeout: 420 } };
const DENY = 'Bash,PowerShell,Write,Edit,MultiEdit,NotebookEdit,Read,Glob,Grep,Agent,Task';
const MODELS = new Set(['', 'sonnet', 'opus', 'haiku']);

// ---------------- 找到 Claude Code ----------------
/** @type {string | null} */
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
/**
 * @param {string} cmd
 * @param {NodeJS.ProcessEnv} env
 */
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
/**
 * @param {string} exe
 * @param {string[]} args
 * @param {import('node:child_process').SpawnOptionsWithoutStdio} opts
 */
function spawnClaude(exe, args, opts) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe)) {
    // npm 裝的 claude.cmd：優先直接用 node 執行它背後的 cli.js，避免 cmd.exe 的引號問題
    const cli = path.join(path.dirname(exe), 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
    if (fs.existsSync(cli)) {
      const node = which('node', opts.env || process.env);
      if (node) return spawn(node, [cli, ...args], { ...opts, windowsHide: true });
      return spawn(process.execPath, [cli, ...args], { ...opts, env: { ...(opts.env || process.env), ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    }
    /** @param {string} s */
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    return spawn('cmd.exe', ['/d', '/s', '/c', '"' + [exe, ...args].map(q).join(' ') + '"'], { ...opts, windowsHide: true, windowsVerbatimArguments: true });
  }
  return spawn(exe, args, { ...opts, windowsHide: true });
}
/** @type {{ t: number, v: { found: boolean, version: string, path: string } | null }} */
let statusCache = { t: 0, v: null };
async function claudeStatus(force = false) {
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
/**
 * @param {keyof typeof MODES} mode
 * @param {string} model
 * @param {boolean} useTools
 */
function claudeArgs(mode, model, useTools) {
  const m = MODES[mode];
  const a = [...BASE_ARGS];
  if (useTools) a.push('--tools', m.tools);
  if (m.allow) a.push('--allowedTools', m.allow);
  a.push('--disallowedTools', mode === 'read' ? DENY.split(',').filter(t => t !== 'Read').join(',') : DENY);
  if (model) a.push('--model', model);
  return a;
}

/**
 * @typedef {{t:'init', model:string} | {t:'delta'|'done', text:string} |
 *   {t:'tool', name:string, detail:string} | {t:'error', message:string}} ClaudeEvent
 */

/**
 * @param {string} prompt
 * @param {keyof typeof MODES} mode
 * @param {string} model
 * @param {(event: ClaudeEvent) => void} emit
 * @param {() => boolean} isGone
 * @param {boolean} useTools
 * @param {{name:string, data:Buffer}[]} files
 * @returns {Promise<void>}
 */
async function runClaude(prompt, mode, model, emit, isGone, useTools = true, files = []) {
  const exe = await claudeExe();
  if (isGone()) return;
  if (!exe) return emit({ t: 'error', message: '找不到 Claude Code（claude 指令）。請先安裝並登入 Claude Code。' });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-claude-'));
  try {
    for (const file of files) fs.writeFileSync(path.join(work, file.name), file.data);
    const proc = spawnClaude(exe, claudeArgs(mode, model, useTools), { cwd: work, env: envWithPath() });
    const timer = setTimeout(() => proc.kill(), MODES[mode].timeout * 1000);
    const watch = setInterval(() => { if (isGone()) proc.kill(); }, 500);
    let stderr = '';
    /** @type {{result?: string, subtype?: string, is_error?: boolean, terminal_reason?: string} | undefined} */
    let result;
    try {
      const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity });
      lines.on('line', line => {
        if (isGone()) return;
        let ev;
        try { ev = JSON.parse(line); } catch { return; }
        if (ev?.type === 'stream_event') {
          const delta = ev.event?.delta;
          if (delta?.type === 'text_delta' && delta.text) emit({ t: 'delta', text: delta.text });
        } else if (ev?.type === 'assistant' && Array.isArray(ev.message?.content)) {
          for (const item of ev.message.content) {
            if (item?.type !== 'tool_use') continue;
            const detail = String(item.input?.query || item.input?.url || '').slice(0, 200);
            emit({ t: 'tool', name: item.name || '', detail });
          }
        } else if (ev?.type === 'system' && ev.subtype === 'init') {
          emit({ t: 'init', model: ev.model || '' });
        } else if (ev?.type === 'result') {
          result = ev;
        }
      });
      proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
      proc.stdin.on('error', () => {});
      proc.stdin.end(prompt, 'utf8');
      await new Promise((resolve, reject) => {
        proc.once('error', reject);
        proc.once('close', resolve);
      });
    } finally {
      clearTimeout(timer);
      clearInterval(watch);
    }
    if (isGone()) return;
    if (!result) {
      if (useTools && /unknown option/i.test(stderr) && /--tools/.test(stderr)) {
        return runClaude(prompt, mode, model, emit, isGone, false, files);
      }
      const detail = stderr.trim().slice(-400);
      return emit({ t: 'error', message: 'Claude Code 沒有回傳結果。' + (detail ? '\n' + detail : '') });
    }
    if (result.is_error || (result.subtype && result.subtype !== 'success')) {
      let message = String(result.result || result.terminal_reason || result.subtype);
      if (/limit/i.test(message)) message += '（用量到上限了，等額度恢復後再試）';
      if (/auth|log ?in/i.test(message)) message += '（請先打開「終端機」執行 claude 並登入）';
      return emit({ t: 'error', message });
    }
    emit({ t: 'done', text: result.result || '' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isGone()) emit({ t: 'error', message: '無法啟動 Claude Code：' + message });
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* 略過 */ }
  }
}

module.exports = { MODES, MODELS, loginShellPath, claudeStatus, runClaude };
