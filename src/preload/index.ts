import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('javis', {
  info: () => ipcRenderer.invoke('javis:desktop', 'info'),
  reveal: () => ipcRenderer.invoke('javis:desktop', 'reveal'),
  chooseBackup: () => ipcRenderer.invoke('javis:desktop', 'backup'),
  chooseNlm: () => ipcRenderer.invoke('javis:desktop', 'nlm')
})
