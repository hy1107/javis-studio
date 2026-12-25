import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import { createDesktopActionHandler } from './ipc-handler.ts';

export function registerDesktopActions(port: number, data: string) {
  const handler = createDesktopActionHandler<BrowserWindow>(port, data, {
    fromWebContents: sender => BrowserWindow.fromWebContents(sender as Electron.WebContents),
    mkdirSync: (dir, options) => fs.mkdirSync(dir, options),
    openPath: dir => shell.openPath(dir),
    showOpenDialog: (win, options) => dialog.showOpenDialog(win, options),
  });
  ipcMain.handle('javis:desktop', (event, action: unknown) => handler(event, action));
}
