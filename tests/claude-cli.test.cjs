const { test, mock, after } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

process.env.PJ_CLAUDE = 'test-claude';
let nextCall = 0;
const spawn = mock.method(childProcess, 'spawn', () => {
  throw new Error('未預期的 CLI 呼叫');
});
const { runClaude } = require('../src/infrastructure/ai/claude-cli.cjs');
after(() => mock.restoreAll());

function simulate(reply) {
  spawn.mock.mockImplementationOnce((exe, args, options) => {
    const proc = new EventEmitter();
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => proc.emit('close', null);
    proc.stdin.on('finish', async () => {
      reply(proc, args, options.cwd);
      proc.stdout.end();
      await once(proc.stdout, 'end');
      proc.emit('close', 0);
    });
    return proc;
  }, nextCall++);
}

test('舊版 CLI 重試保留附件、限制與提示詞，最後一行不需換行', async () => {
  const events = [];
  const directories = [];
  function check(proc, args, cwd) {
    directories.push(cwd);
    assert.equal(proc.stdin.read().toString(), '請翻譯');
    assert.equal(fs.readFileSync(path.join(cwd, 'page.pdf'), 'utf8'), 'fixture');
    assert.equal(args[args.indexOf('--allowedTools') + 1], 'Read');
    assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
    assert.ok(args.includes('--disallowedTools'));
  }
  simulate((proc, args, cwd) => {
    check(proc, args, cwd);
    assert.ok(args.includes('--tools'));
    proc.stderr.write('unknown option --tools');
  });
  simulate((proc, args, cwd) => {
    check(proc, args, cwd);
    assert.ok(!args.includes('--tools'));
    proc.stdout.write('noise\n{"type":"system","subtype":"init","model":"sonnet"}\n');
    proc.stdout.write('{"type":"stream_event","event":{"delta":{"type":"text_delta",');
    proc.stdout.write('"text":"翻"}}}\n{"type":"result","result":"翻譯"}');
  });
  await runClaude('請翻譯', 'read', 'sonnet', event => events.push(event), () => false,
    true, [{ name: 'page.pdf', data: Buffer.from('fixture') }]);
  assert.deepEqual(events, [
    { t: 'init', model: 'sonnet' }, { t: 'delta', text: '翻' }, { t: 'done', text: '翻譯' },
  ]);
  for (const directory of directories) assert.ok(!fs.existsSync(directory));
});

test('額度錯誤只回傳一次並提供中文提示', async () => {
  simulate(proc => proc.stdout.write('{"type":"result","is_error":true,"result":"rate limit"}\n'));
  const events = [];
  await runClaude('test', 'text', '', event => events.push(event), () => false);
  assert.equal(events.length, 1);
  assert.equal(events[0].t, 'error');
  assert.match(events[0].message, /用量到上限/);
});
