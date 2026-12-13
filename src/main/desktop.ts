import { registerDesktopActions } from './ipc'
import { app, BrowserWindow, Menu, shell, dialog } from 'electron'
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
