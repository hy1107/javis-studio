import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdirSync } from 'node:fs'

export function registerDesktopActions(port: number, data: string) {
  const origin = 'http://127.0.0.1:' + port
  ipcMain.handle('javis:desktop', async (event, action: unknown) => {
    const frame = event.senderFrame
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || !frame || frame !== event.sender.mainFrame || new URL(frame.url).origin !== origin) {
      throw new Error('來源無效')
    }
    switch (action) {
      case 'info':
        return { app: 'desktop', dataDir: data, canReveal: true }
      case 'reveal': {
        mkdirSync(data, { recursive: true })
        const error = await shell.openPath(data)
        if (error) throw new Error(error)
        return { ok: true }
      }
      case 'backup': {
        const result = await dialog.showOpenDialog(win, {
          title: '選擇備份資料夾', properties: ['openDirectory', 'createDirectory'], buttonLabel: '備份到這裡'
        })
        return result.canceled ? { canceled: true } : { path: result.filePaths[0] }
      }
      case 'nlm': {
        const result = await dialog.showOpenDialog(win, {
          title: '選擇 NotebookLM 素材包要存的資料夾', properties: ['openDirectory', 'createDirectory'], buttonLabel: '存到這裡'
        })
        return result.canceled ? { canceled: true } : { path: result.filePaths[0] }
      }
      default:
        throw new Error('不支援的操作')
    }
  })
}
