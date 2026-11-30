import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type SwitchboardAPI } from '@shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: SwitchboardAPI = {
  getSnapshot: () => ipcRenderer.invoke(IPC.getSnapshot),
  onState: (cb) => subscribe(IPC.stateChanged, cb),
  onRuntime: (cb) => subscribe(IPC.runtimeChanged, cb),
  onCommand: (cb) => subscribe(IPC.command, cb),
  onFullscreen: (cb) => subscribe(IPC.fullscreen, cb),

  addAccount: (platform, name) => ipcRenderer.invoke(IPC.addAccount, platform, name),
  renameAccount: (id, name) => ipcRenderer.invoke(IPC.renameAccount, id, name),
  removeAccount: (id) => ipcRenderer.invoke(IPC.removeAccount, id),
  logoutAccount: (id) => ipcRenderer.invoke(IPC.logoutAccount, id),
  activateAccount: (id) => ipcRenderer.invoke(IPC.activateAccount, id),
  moveAccount: (id, direction) => ipcRenderer.invoke(IPC.moveAccount, id, direction),
  setMuted: (id, muted) => ipcRenderer.invoke(IPC.setMuted, id, muted),
  showAccountMenu: (id) => ipcRenderer.invoke(IPC.accountMenu, id),
  navigate: (id, action) => ipcRenderer.invoke(IPC.navigate, id, action),
  openInBrowser: (id) => ipcRenderer.invoke(IPC.openInBrowser, id),

  activateLicense: (key) => ipcRenderer.invoke(IPC.activateLicense, key),
  removeLicense: () => ipcRenderer.invoke(IPC.removeLicense),
  openCheckout: () => ipcRenderer.invoke(IPC.openCheckout),

  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  revealDataFolder: () => ipcRenderer.invoke(IPC.revealDataFolder),

  setViewBounds: (rect) => ipcRenderer.send(IPC.viewBounds, rect),
  captureActive: () => ipcRenderer.invoke(IPC.captureActive),
  setOverlay: (open) => ipcRenderer.invoke(IPC.setOverlay, open)
}

contextBridge.exposeInMainWorld('switchboard', api)
