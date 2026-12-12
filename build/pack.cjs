'use strict';
// Keep the old command working while using the same build as npm run package:*.
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
const platform = process.argv[2] || process.platform;
const arch = process.argv[3] || process.arch;
if (!['win32', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch)) {
  throw new Error('請指定 darwin 或 win32，以及 arm64 或 x64');
}
const projectDir = resolve(__dirname, '..');
const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
  cwd: projectDir, stdio: 'inherit', shell: process.platform === 'win32',
});
if (result.status !== 0) process.exit(result.status || 1);
const target = platform === 'darwin' ? Platform.MAC : Platform.WINDOWS;
const local = platform === process.platform && arch === process.arch;
const config = local ? { electronDist: resolve(require('electron'), platform === 'darwin' ? '../../../..' : '..') } : {};
build({ projectDir, targets: target.createTarget(undefined, Arch[arch]), config, publish: 'never' })
  .catch(error => { console.error(error); process.exitCode = 1; });
