'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { claudeConfigPath, mcpEntry, connectState, connectClaude, configSnippet } = require('../src/infrastructure/claude-desktop-config.ts');

const entry = mcpEntry({ execPath: '/Applications/Javis Studio.app/Contents/MacOS/Javis Studio', script: '/x/mcp/javis-mcp.cjs', serverFile: '/u/server.json' });

function dir(t) {
  const d = fs.mkdtempSync(path.join(tmpdir(), 'javis-claude-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

test('設定檔位置', () => {
  assert.equal(claudeConfigPath('darwin', '/Users/a'), path.join('/Users/a', 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'));
  assert.equal(claudeConfigPath('win32', 'C:\\Users\\a', '/appdata'), path.join('/appdata', 'Claude', 'claude_desktop_config.json'));
});

test('保留原本設定、先備份，重複連接不再改', t => {
  const d = dir(t);
  const file = path.join(d, 'Claude', 'claude_desktop_config.json');
  assert.equal(connectState(file, entry), 'no-claude');
  fs.mkdirSync(path.dirname(file));
  assert.equal(connectState(file, entry), 'not-connected');
  const orig = { globalShortcut: 'Alt+Space', mcpServers: { other: { command: 'x' } } };
  fs.writeFileSync(file, JSON.stringify(orig));
  const r = connectClaude(file, entry, 123);
  assert.equal(r.changed, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.backup, 'utf8')), orig);
  const now = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(now.globalShortcut, 'Alt+Space');
  assert.deepEqual(now.mcpServers.other, { command: 'x' });
  assert.deepEqual(now.mcpServers['javis-studio'], entry);
  assert.equal(now.mcpServers['javis-studio'].env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(connectState(file, entry), 'connected');
  assert.equal(connectClaude(file, entry, 456).changed, false);
  assert.equal(connectState(file, { ...entry, args: ['/new/path.cjs'] }), 'outdated');
});

test('設定檔壞掉時不改它', t => {
  const d = dir(t);
  const file = path.join(d, 'claude_desktop_config.json');
  fs.writeFileSync(file, '{ not json');
  assert.equal(connectState(file, entry), 'broken');
  assert.throws(() => connectClaude(file, entry), /格式有誤/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ not json');
  assert.deepEqual(JSON.parse(configSnippet(entry)).mcpServers['javis-studio'], entry);
});
