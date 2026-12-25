import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createDesktopActionHandler } from '../src/main/ipc-handler.ts';

function makeHarness(overrides = {}) {
  const calls = [];
  const win = { id: 1 };
  const deps = {
    fromWebContents: () => win,
    mkdirSync: (dir, opts) => calls.push(['mkdirSync', dir, opts]),
    openPath: async dir => {
      calls.push(['openPath', dir]);
      return '';
    },
    showOpenDialog: async (_win, opts) => {
      calls.push(['showOpenDialog', opts.title, opts.buttonLabel]);
      return { canceled: false, filePaths: ['/selected/dir'] };
    },
    ...overrides,
  };
  const handler = createDesktopActionHandler(18765, '/tmp/javis-data', deps);
  const validFrame = { url: 'http://127.0.0.1:18765/index.html' };
  const validEvent = { sender: { mainFrame: validFrame }, senderFrame: validFrame };
  return { handler, calls, validEvent, validFrame };
}

describe('Electron IPC 安全邊界與桌面操作', () => {
  test('拒絕無效視窗、子框架、跨來源與非法 URL', async () => {
    const noWin = makeHarness({ fromWebContents: () => null });
    await assert.rejects(() => noWin.handler(noWin.validEvent, 'info'), /來源無效/);

    const { handler, validFrame } = makeHarness();
    await assert.rejects(
      () => handler({ sender: { mainFrame: validFrame }, senderFrame: null }, 'info'),
      /來源無效/,
    );
    await assert.rejects(
      () => handler(
        { sender: { mainFrame: validFrame }, senderFrame: { url: 'http://127.0.0.1:18765/child.html' } },
        'info',
      ),
      /來源無效/,
    );

    for (const badUrl of [
      'http://127.0.0.1:9999/',
      'http://localhost:18765/',
      'https://evil.example/',
      'file:///etc/passwd',
      'about:blank',
      'not-a-valid-url',
    ]) {
      const frame = { url: badUrl };
      await assert.rejects(
        () => handler({ sender: { mainFrame: frame }, senderFrame: frame }, 'info'),
        /來源無效/,
        `應拒絕來源 ${badUrl}`,
      );
    }
  });

  test('info 與 reveal 正常執行並回報 openPath 錯誤', async () => {
    const { handler, calls, validEvent } = makeHarness();
    assert.deepEqual(await handler(validEvent, 'info'), {
      app: 'desktop',
      dataDir: '/tmp/javis-data',
      canReveal: true,
    });

    assert.deepEqual(await handler(validEvent, 'reveal'), { ok: true });
    assert.deepEqual(calls, [
      ['mkdirSync', '/tmp/javis-data', { recursive: true }],
      ['openPath', '/tmp/javis-data'],
    ]);

    const failing = makeHarness({ openPath: async () => '找不到資料夾' });
    await assert.rejects(() => failing.handler(failing.validEvent, 'reveal'), /找不到資料夾/);
  });

  test('backup 與 nlm 對話框支援選取與取消，並拒絕未知操作', async () => {
    const { handler, calls, validEvent } = makeHarness();
    assert.deepEqual(await handler(validEvent, 'backup'), { path: '/selected/dir' });
    assert.deepEqual(await handler(validEvent, 'nlm'), { path: '/selected/dir' });
    assert.equal(calls[0][1], '選擇備份資料夾');
    assert.equal(calls[1][1], '選擇 NotebookLM 素材包要存的資料夾');

    const canceled = makeHarness({
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    });
    assert.deepEqual(await canceled.handler(canceled.validEvent, 'backup'), { canceled: true });
    assert.deepEqual(await canceled.handler(canceled.validEvent, 'nlm'), { canceled: true });

    for (const badAction of ['deleteAll', '', null, undefined, 123]) {
      await assert.rejects(() => handler(validEvent, badAction), /不支援的操作/);
    }
  });
});
