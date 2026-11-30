import { app, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { IPC, type Rect, type Snapshot } from '@shared/types'
import type { Controller } from './controller'
import type { NotifyPayload } from './notifications'

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

export function registerIpc(ctl: Controller): void {
  const isUi = (e: IpcMainInvokeEvent | IpcMainEvent) => !!ctl.win && !ctl.win.isDestroyed() && e.sender === ctl.win.webContents

  /** UI-only handlers: requests from website views are rejected. */
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (e, ...args) => {
      if (!isUi(e)) throw new Error('Forbidden')
      return fn(...args)
    })
  }

  handle(IPC.getSnapshot, (): Snapshot => ({
    state: ctl.store.state,
    runtime: ctl.getRuntime(),
    env: {
      platform: process.platform,
      version: app.getVersion(),
      dataPath: app.getPath('userData'),
      isPackaged: app.isPackaged,
      fullscreen: ctl.win.isFullScreen()
    }
  }))
  handle(IPC.addAccount, (platform, name) => ctl.addAccount(platform, name))
  handle(IPC.renameAccount, (id, name) => ctl.renameAccount(id, name))
  handle(IPC.removeAccount, (id) => ctl.removeAccount(id))
  handle(IPC.logoutAccount, (id) => ctl.logoutAccount(id))
  handle(IPC.activateAccount, (id) => ctl.activate(id))
  handle(IPC.moveAccount, (id, dir) => ctl.moveAccount(id, dir))
  handle(IPC.setMuted, (id, muted) => ctl.setMuted(id, muted))
  handle(IPC.accountMenu, (id) => ctl.showAccountMenu(id))
  handle(IPC.navigate, (id, action) => ctl.navigate(id, action))
  handle(IPC.openInBrowser, (id) => ctl.openInBrowser(id))
  handle(IPC.updateSettings, (patch) => ctl.updateSettings(patch))
  handle(IPC.activateLicense, (key) => ctl.license.activate(key))
  handle(IPC.removeLicense, () => ctl.license.remove())
  handle(IPC.openCheckout, () => ctl.openCheckout())
  handle(IPC.revealDataFolder, () => ctl.revealDataFolder())
  handle(IPC.captureActive, () => ctl.views.capture(ctl.store.activeAccountId))
  handle(IPC.setOverlay, (open) => {
    ctl.views.setOverlay(open === true)
    if (open === true) ctl.win.webContents.focus()
  })

  ipcMain.on(IPC.viewBounds, (e, rect: Rect) => {
    if (!isUi(e) || !rect || typeof rect !== 'object') return
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0)
    ctl.views.setBounds({ x: n(rect.x), y: n(rect.y), width: n(rect.width), height: n(rect.height) })
  })

  // ---- From website views: only the notification bridge is accepted.
  ipcMain.on(IPC.svcNotify, (e, raw: unknown) => {
    const accountId = ctl.views.accountIdFor(e.sender)
    const account = accountId ? ctl.store.account(accountId) : undefined
    if (!account || !raw || typeof raw !== 'object') return
    const r = raw as Record<string, unknown>
    const payload: NotifyPayload = {
      id: str(r.id, 64),
      title: str(r.title, 256),
      body: str(r.body, 1024),
      tag: str(r.tag, 128),
      silent: r.silent === true
    }
    if (!payload.id) return
    ctl.notifier.show(account, payload)
  })

  ipcMain.on(IPC.svcNotifyClose, (e, id: unknown) => {
    const accountId = ctl.views.accountIdFor(e.sender)
    if (accountId && typeof id === 'string') ctl.notifier.close(accountId, id.slice(0, 64))
  })
}
