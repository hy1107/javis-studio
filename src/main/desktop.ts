import { registerDesktopActions } from './ipc'
import { app, BrowserWindow, Menu, shell, dialog, clipboard } from 'electron'
import { claudeConfigPath, mcpEntry, connectState, connectClaude, configSnippet } from '../infrastructure/claude-desktop-config.ts'
import * as path from 'node:path'
import * as fs from 'node:fs'

export interface Services {
  DATA: string
  startServer(port: number): Promise<number>
  backupIfDue(): void
  resumeTranslations(): void
  loginShellPath(): unknown
}

// ---------------- 桌面視窗 ----------------
const DESKTOP_PORT = 18765; // 固定連接埠：瀏覽器記住的設定（例如上次開的專案）才會保留

// ---------------- 連接 Claude（MCP）----------------
const serverFile = () => path.join(app.getPath('userData'), 'server.json')

function claudeEntry() {
  const script = app.isPackaged
    ? path.join(process.resourcesPath, 'mcp', 'javis-mcp.cjs')
    : path.join(app.getAppPath(), 'mcp', 'javis-mcp.cjs')
  return mcpEntry({ execPath: process.execPath, script, serverFile: serverFile() })
}

async function connectClaudeDialog() {
  const win = BrowserWindow.getFocusedWindow() || undefined
  const file = claudeConfigPath(process.platform, app.getPath('home'), process.env.APPDATA || '')
  const entry = claudeEntry()
  const quit = process.platform === 'darwin' ? '按 ⌘Q 完全結束 Claude' : '從右下角系統匣完全結束 Claude'
  const state = connectState(file, entry)
  const box = (o: Electron.MessageBoxOptions) => (win ? dialog.showMessageBox(win, o) : dialog.showMessageBox(o))
  const copy = async () => {
    clipboard.writeText(configSnippet(entry))
    await box({ type: 'info', message: '設定已複製', detail: `請把它合併進 Claude 的設定檔：\n${file}\n\n存檔後${quit}，再重新打開。`, buttons: ['好'] })
  }
  if (state === 'connected') {
    await box({ type: 'info', message: 'Claude 已經連接好了', detail: `在 Claude 裡直接說「看一下我這週的行程」就可以。\n\n如果 Claude 還找不到 Javis Studio，請${quit}，再重新打開。`, buttons: ['好'] })
    return
  }
  if (state === 'no-claude' || state === 'broken') {
    const r = await box({
      type: 'warning',
      message: state === 'no-claude' ? '找不到 Claude 桌面版' : 'Claude 的設定檔格式有誤',
      detail: state === 'no-claude'
        ? '請先安裝並打開一次 Claude 桌面版，再回來按「連接 Claude」。\n也可以複製設定，自己加進 Claude 的設定檔。'
        : '為了不弄壞它，Javis Studio 不會自動修改。你可以複製設定，自己加進去。',
      buttons: ['複製設定', '關閉'], defaultId: 1, cancelId: 1,
    })
    if (r.response === 0) await copy()
    return
  }
  const r = await box({
    type: 'question',
    message: state === 'outdated' ? '更新 Claude 的連接設定？' : '讓 Claude 連接 Javis Studio？',
    detail: '連接後，Claude 可以讀取和修改你在 Javis Studio 的行程、課程進度、點子與稿件待改。\n\n'
      + `會在 Claude 的設定檔加入「javis-studio」這一項，其他設定不會動，修改前會先備份。\n${file}`,
    buttons: ['連接', '複製設定', '取消'], defaultId: 0, cancelId: 2,
  })
  if (r.response === 1) return copy()
  if (r.response !== 0) return
  try {
    const res = connectClaude(file, entry)
    await box({
      type: 'info', message: '連接好了',
      detail: `請${quit}，再重新打開，Claude 就會看到 Javis Studio。\n\n之後在 Claude 裡說「看一下我這週的行程」試試看。`
        + (res.backup ? `\n\n原本的設定已備份：\n${res.backup}` : ''),
      buttons: ['好'],
    })
  } catch (e) {
    await box({ type: 'error', message: '沒有連接成功', detail: e instanceof Error ? e.message : String(e), buttons: ['好'] })
  }
}

function buildMenu(DATA: string) {

  const isMac = process.platform === 'darwin';
  const mac: Electron.MenuItemConstructorOptions[] = [
    { label: 'Javis Studio', submenu: [{ role: 'about', label: '關於 Javis Studio' }, { type: 'separator' }, { role: 'hide', label: '隱藏 Javis Studio' }, { role: 'hideOthers', label: '隱藏其他' }, { type: 'separator' }, { role: 'quit', label: '結束 Javis Studio' }] }
  ];
  const windowItems: Electron.MenuItemConstructorOptions[] = isMac
    ? [{ role: 'front', label: '全部移到最前' }] : [{ role: 'close', label: '關閉' }];
  const tpl: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? mac : []),
    { label: '編輯', submenu: [{ role: 'undo', label: '還原' }, { role: 'redo', label: '重做' }, { type: 'separator' }, { role: 'cut', label: '剪下' }, { role: 'copy', label: '拷貝' }, { role: 'paste', label: '貼上' }, { role: 'selectAll', label: '全選' }] },
    { label: '顯示', submenu: [{ role: 'reload', label: '重新載入' }, { role: 'resetZoom', label: '實際大小' }, { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '縮小' }, { type: 'separator' }, { role: 'togglefullscreen', label: '全螢幕' }, { role: 'toggleDevTools', label: '開發者工具' }] },
    { label: '資料', submenu: [{ label: process.platform === 'darwin' ? '在 Finder 中顯示資料夾' : '打開資料夾', click: () => { fs.mkdirSync(DATA, { recursive: true }); shell.openPath(DATA); } }] },
    { label: 'Claude', submenu: [{ label: '連接 Claude 桌面版…', click: () => { connectClaudeDialog().catch(e => dialog.showErrorBox('連接 Claude', String(e))) } }] },
    { label: '視窗', submenu: [{ role: 'minimize', label: '縮到最小' }, { role: 'zoom', label: '縮放' }, ...windowItems] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

function createWindow(port: number) {

  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, title: 'Javis Studio', backgroundColor: '#f4f1ec', show: false,
    ...(process.platform === 'darwin' ? {} : { icon: path.join(app.getAppPath(), 'icon.png') }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  const home = `http://127.0.0.1:${port}/`;
  win.once('ready-to-show', () => win.show());
  // 文獻連結等外部網址交給預設瀏覽器打開
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(home)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  win.loadURL(home);
  return win;
}


export function runDesktop(services: Services) {
  let win: BrowserWindow | null = null
  let port = 0
  function show() {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    } else if (port) {
      win = createWindow(port)
      win.on('closed', () => { win = null })
    }
  }
  app.on('second-instance', show)
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(async () => {
    if (process.platform === 'darwin' && !app.isPackaged) {
      const iconPath = path.join(app.getAppPath(), 'icon.png')
      if (fs.existsSync(iconPath)) app.dock?.setIcon(iconPath)
    }
    buildMenu(services.DATA)
    services.loginShellPath()
    try {
      port = await services.startServer(DESKTOP_PORT)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      port = await services.startServer(0)
    }
    registerDesktopActions(port, services.DATA)
    // 讓 Claude 的 MCP 伺服器知道連接埠（18765 被占用時會換）
    try { fs.writeFileSync(serverFile(), JSON.stringify({ port, pid: process.pid })) } catch { /* 略過 */ }
    app.once('will-quit', () => { try { fs.rmSync(serverFile(), { force: true }) } catch { /* 略過 */ } })
    show()
    app.on('activate', show)
    setTimeout(services.backupIfDue, 15000)
    setInterval(services.backupIfDue, 3600000)
    setTimeout(services.resumeTranslations, 5000)
  }).catch(error => {
    dialog.showErrorBox('Javis Studio 無法啟動', String(error))
    app.quit()
  })
}
