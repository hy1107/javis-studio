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
const { runClaude, claudeStatus } = require('../src/infrastructure/ai/claude-cli.ts');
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

test('research 模式發出 tool 事件並處理登入錯誤與無結果錯誤', async () => {
  simulate((proc, args) => {
    assert.equal(args[args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
    assert.equal(args[args.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch');
    proc.stdout.write(JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'skip' },
          { type: 'tool_use', name: 'WebSearch', input: { query: 'electron 45' } },
          { type: 'tool_use', name: 'WebFetch', input: { url: 'https://example.com' } },
        ],
      },
    }) + '\n');
    proc.stdout.write('{"type":"result","subtype":"success","result":"完成"}\n');
  });
  const events = [];
  await runClaude('查資料', 'research', '', event => events.push(event), () => false);
  assert.deepEqual(events, [
    { t: 'tool', name: 'WebSearch', detail: 'electron 45' },
    { t: 'tool', name: 'WebFetch', detail: 'https://example.com' },
    { t: 'done', text: '完成' },
  ]);

  simulate(proc => proc.stdout.write('{"type":"result","is_error":true,"result":"Please log in first"}\n'));
  const authEvents = [];
  await runClaude('test', 'text', '', event => authEvents.push(event), () => false);
  assert.equal(authEvents.length, 1);
  assert.match(authEvents[0].message, /執行 claude 並登入/);

  simulate(proc => proc.stderr.write('unexpected crash'));
  const crashEvents = [];
  await runClaude('test', 'text', '', event => crashEvents.push(event), () => false);
  assert.equal(crashEvents.length, 1);
  assert.match(crashEvents[0].message, /沒有回傳結果.*unexpected crash/s);
});

test('取消中斷不發送事件、啟動失敗回傳中文錯誤，且 claudeStatus 檢查版本與快取', async () => {
  const goneEvents = [];
  await runClaude('test', 'text', '', event => goneEvents.push(event), () => true);
  assert.deepEqual(goneEvents, []);

  spawn.mock.mockImplementationOnce(() => {
    const proc = new EventEmitter();
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {};
    process.nextTick(() => proc.emit('error', new Error('ENOENT')));
    return proc;
  }, nextCall++);
  const errEvents = [];
  await runClaude('test', 'text', '', event => errEvents.push(event), () => false);
  assert.equal(errEvents.length, 1);
  assert.match(errEvents[0].message, /無法啟動 Claude Code：ENOENT/);

  spawn.mock.mockImplementationOnce(() => {
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {};
    process.nextTick(() => {
      proc.stdout.end('2.1.0 (Claude Code)\n');
      proc.emit('close', 0);
    });
    return proc;
  }, nextCall++);
  const st1 = await claudeStatus(true);
  assert.equal(st1.found, true);
  assert.equal(st1.version, '2.1.0 (Claude Code)');
  const stCached = await claudeStatus(false);
  assert.deepEqual(stCached, st1);

  spawn.mock.mockImplementationOnce(() => {
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {};
    process.nextTick(() => proc.emit('close', 1));
    return proc;
  }, nextCall++);
  const stFail = await claudeStatus(true);
  assert.equal(stFail.found, false);
  assert.equal(stFail.version, '');
});
