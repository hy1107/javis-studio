import fs from 'node:fs';
import path from 'node:path';

/**
 * 把 Javis Studio 的 MCP 伺服器加進 Claude 桌面版的設定檔（claude_desktop_config.json）。
 * 只改 mcpServers 裡的 "javis-studio" 這一項，其他設定原封不動；改之前先備份。
 */
export const SERVER_NAME = 'javis-studio';

export interface McpEntry {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export function claudeConfigPath(platform: string, home: string, appData = ''): string {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (platform === 'win32') return path.join(appData || path.join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  return path.join(home, '.config', 'Claude', 'claude_desktop_config.json');
}

/** 用 App 內建的 Electron 以 Node 模式執行 MCP 腳本，使用者不用另外裝 Node.js */
export function mcpEntry(o: { execPath: string; script: string; serverFile: string }): McpEntry {
  return { command: o.execPath, args: [o.script], env: { ELECTRON_RUN_AS_NODE: '1', JAVIS_SERVER_FILE: o.serverFile } };
}

export type ConnectState = 'connected' | 'outdated' | 'not-connected' | 'no-claude' | 'broken';

function readConfig(file: string): { exists: boolean; data: Record<string, unknown> | null } {
  if (!fs.existsSync(file)) return { exists: false, data: {} };
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trim()) return { exists: true, data: {} };
  try {
    const j = JSON.parse(text) as unknown;
    return { exists: true, data: j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null };
  } catch {
    return { exists: true, data: null };
  }
}

const same = (a: unknown, b: McpEntry) => JSON.stringify(a) === JSON.stringify(b);

export function connectState(file: string, entry: McpEntry): ConnectState {
  const { exists, data } = readConfig(file);
  if (!exists && !fs.existsSync(path.dirname(file))) return 'no-claude';
  if (!data) return 'broken';
  const servers = data.mcpServers as Record<string, unknown> | undefined;
  const cur = servers && typeof servers === 'object' ? servers[SERVER_NAME] : undefined;
  if (!cur) return 'not-connected';
  return same(cur, entry) ? 'connected' : 'outdated';
}

export function connectClaude(file: string, entry: McpEntry, now = Date.now()): { changed: boolean; backup: string } {
  const { exists, data } = readConfig(file);
  if (!data) throw new Error('Claude 的設定檔格式有誤，為了不弄壞它，沒有自動修改。請改用「複製設定」手動加入。');
  const servers = (data.mcpServers && typeof data.mcpServers === 'object' && !Array.isArray(data.mcpServers) ? data.mcpServers : {}) as Record<string, unknown>;
  if (same(servers[SERVER_NAME], entry)) return { changed: false, backup: '' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup = '';
  if (exists) {
    backup = `${file}.bak-javis-${now}`;
    fs.copyFileSync(file, backup);
  }
  const next = { ...data, mcpServers: { ...servers, [SERVER_NAME]: entry } };
  const tmp = `${file}.tmp-javis-${now}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  return { changed: true, backup };
}

/** 給使用者手動貼上的設定片段 */
export function configSnippet(entry: McpEntry): string {
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: entry } }, null, 2);
}
