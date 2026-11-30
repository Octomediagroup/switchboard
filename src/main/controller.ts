import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { BrowserWindow, Menu, app, nativeTheme, screen, shell, type MenuItemConstructorOptions } from 'electron'
import { BUY_URL, MANAGE_URL, PRICE } from '@shared/license'
import { PLATFORMS, isPlatformId, type PlatformId } from '@shared/platforms'
import {
  IPC,
  orderedAccounts,
  type Account,
  type NavAction,
  type RuntimeMap,
  type Settings,
  type UICommand
} from '@shared/types'
import { isWebUrl } from './contextMenu'
import { LicenseManager } from './license'
import { licenseRequired } from './license-gate'
import { Notifier } from './notifications'
import { sanitizeSettings, cleanName, type Store } from './store'
import { ViewManager } from './views'

const DARK_BG = '#0e0f13'
const LIGHT_BG = '#f4f5f7'

export class Controller {
  win!: BrowserWindow
  views!: ViewManager
  readonly notifier: Notifier
  readonly license: LicenseManager
  quitting = false
  private runtime: RuntimeMap = {}
  private menuTimer: NodeJS.Timeout | null = null

  constructor(
    readonly store: Store,
    private paths: { preload: string; rendererUrl?: string; rendererFile: string },
    private homeOverrides: Partial<Record<PlatformId, string>> = {}
  ) {
    this.license = new LicenseManager(store)
    this.notifier = new Notifier({
      canNotify: (account) => this.store.settings.notifications && !account.muted,
      soundEnabled: () => this.store.settings.notificationSound,
      onClick: (accountId, shimId) => {
        this.showWindow()
        this.activate(accountId)
        if (shimId) this.views.webContentsOf(accountId)?.send(IPC.svcNotifyClick, shimId)
      }
    })
    store.on('change', () => {
      this.send(IPC.stateChanged, this.store.state)
      this.scheduleMenu()
      this.updateBadge()
    })
  }

  // ---------------------------------------------------------------- window

  get backgroundColor(): string {
    return nativeTheme.shouldUseDarkColors ? DARK_BG : LIGHT_BG
  }

  createWindow(): BrowserWindow {
    nativeTheme.themeSource = this.store.settings.theme
    const saved = this.store.windowState
    const bounds = saved && this.isOnScreen(saved) ? saved : { width: 1360, height: 880 }
    const isMac = process.platform === 'darwin'

    this.win = new BrowserWindow({
      ...bounds,
      minWidth: 860,
      minHeight: 560,
      show: false,
      title: 'Switchboard',
      backgroundColor: this.backgroundColor,
      titleBarStyle: isMac ? 'hiddenInset' : 'default',
      trafficLightPosition: isMac ? { x: 18, y: 20 } : undefined,
      autoHideMenuBar: !isMac,
      webPreferences: {
        preload: this.paths.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false
      }
    })
    if (saved?.maximized) this.win.maximize()

    this.views = new ViewManager({
      window: this.win,
      store: this.store,
      notifier: this.notifier,
      backgroundColor: this.backgroundColor,
      homeOverride: (p) => this.homeOverrides[p] ?? null,
      onRuntimeChange: (rt) => {
        this.runtime = rt
        this.send(IPC.runtimeChanged, rt)
        this.updateBadge()
      }
    })

    const ui = this.win.webContents
    ui.setVisualZoomLevelLimits(1, 1).catch(() => undefined)
    ui.on('will-navigate', (e) => e.preventDefault())
    ui.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })

    this.win.once('ready-to-show', () => {
      if (!process.env.SWITCHBOARD_TEST_HIDDEN) this.win.show()
    })
    this.win.on('enter-full-screen', () => this.send(IPC.fullscreen, true))
    this.win.on('leave-full-screen', () => this.send(IPC.fullscreen, false))
    this.win.on('focus', () => this.views.focusActive())

    const saveBounds = () => {
      if (this.win.isDestroyed() || this.win.isFullScreen() || this.win.isMinimized()) return
      const maximized = this.win.isMaximized()
      const b = maximized ? (this.store.windowState ?? this.win.getNormalBounds()) : this.win.getBounds()
      this.store.setWindowState({ x: b.x, y: b.y, width: b.width, height: b.height, maximized })
    }
    this.win.on('resized', saveBounds)
    this.win.on('moved', saveBounds)
    this.win.on('maximize', saveBounds)
    this.win.on('unmaximize', saveBounds)

    this.win.on('close', (e) => {
      saveBounds()
      if (this.quitting || !isMac || !this.store.settings.keepRunningInBackground) return
      // Keep accounts connected in the background; the dock icon brings the window back.
      e.preventDefault()
      if (this.win.isFullScreen()) {
        this.win.once('leave-full-screen', () => this.win.hide())
        this.win.setFullScreen(false)
      } else {
        this.win.hide()
      }
    })

    if (this.paths.rendererUrl) void this.win.loadURL(this.paths.rendererUrl)
    else void this.win.loadFile(this.paths.rendererFile)

    this.buildMenu()
    this.startAccounts()
    // Quietly re-check the licence (at most daily; offline never locks anyone out).
    setTimeout(() => void this.license.revalidate(), 8000)
    setInterval(() => void this.license.revalidate(), 6 * 60 * 60 * 1000).unref?.()
    return this.win
  }

  openCheckout(): void {
    void shell.openExternal(BUY_URL)
  }

  private isOnScreen(b: { x?: number; y?: number; width: number; height: number }): boolean {
    if (b.x === undefined || b.y === undefined) return true
    const { x, y, width } = b
    // At least the title bar must be reachable on some display.
    return screen
      .getAllDisplays()
      .some(({ workArea: w }) => x + 80 < w.x + w.width && x + width - 80 > w.x && y >= w.y - 10 && y + 40 < w.y + w.height)
  }

  showWindow(): void {
    if (!this.win || this.win.isDestroyed()) return
    if (this.win.isMinimized()) this.win.restore()
    this.win.show()
    this.win.focus()
    if (process.platform === 'darwin') app.focus({ steal: true })
  }

  /** Active account first, then the rest staggered so launch stays smooth. */
  private startAccounts(): void {
    const active = this.activeAccount()
    this.views.activate(active)
    if (!this.store.settings.loadAllOnStartup) return
    const rest = orderedAccounts([...this.store.accounts]).filter((a) => a.id !== active?.id)
    rest.forEach((account, i) => {
      setTimeout(() => {
        const current = this.store.account(account.id)
        if (current && !this.win.isDestroyed()) this.views.ensure(current)
      }, 400 + i * 350)
    })
  }

  private send(channel: string, payload: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload)
  }

  sendCommand(cmd: UICommand): void {
    this.showWindow()
    this.send(IPC.command, cmd)
  }

  getRuntime(): RuntimeMap {
    return this.runtime
  }

  // ---------------------------------------------------------------- accounts

  activeAccount(): Account | null {
    const id = this.store.activeAccountId
    return (id && this.store.account(id)) || null
  }

  private requireAccount(id: unknown): Account {
    const account = typeof id === 'string' ? this.store.account(id) : undefined
    if (!account) throw new Error('Unknown account')
    return account
  }

  addAccount(platform: unknown, rawName: unknown): Account {
    if (!isPlatformId(platform)) throw new Error('Unknown platform')
    const name = cleanName(rawName)
    if (!name) throw new Error('Please enter a name for this account')
    const def = PLATFORMS[platform]
    if (licenseRequired() && !this.license.isActive()) {
      // The renderer recognises this code and asks for a licence key.
      throw new Error('NEEDS_LICENSE')
    }
    const count = this.store.accounts.filter((a) => a.platform === platform).length
    if (def.maxAccounts !== null && count >= def.maxAccounts) {
      throw new Error(def.note ?? `${def.name} supports ${def.maxAccounts} account(s).`)
    }
    const account: Account = { id: randomUUID(), platform, name, createdAt: Date.now(), muted: false, zoom: 1 }
    this.store.update((d) => {
      d.accounts.push(account)
      d.activeAccountId = account.id
    })
    this.views.activate(account)
    return account
  }

  renameAccount(id: unknown, rawName: unknown): void {
    const account = this.requireAccount(id)
    const name = cleanName(rawName)
    if (!name) throw new Error('Please enter a name')
    this.store.update((d) => {
      const a = d.accounts.find((x) => x.id === account.id)
      if (a) a.name = name
    })
  }

  async removeAccount(id: unknown): Promise<void> {
    const account = this.requireAccount(id)
    const ordered = orderedAccounts([...this.store.accounts])
    const index = ordered.findIndex((a) => a.id === account.id)
    const next = ordered[index + 1] ?? ordered[index - 1] ?? null
    const wasActive = this.store.activeAccountId === account.id
    this.store.update((d) => {
      d.accounts = d.accounts.filter((a) => a.id !== account.id)
      if (wasActive) d.activeAccountId = next && next.id !== account.id ? next.id : null
    })
    // Take the view off screen and show the next account right away; the
    // session wipe on disk finishes in the background of this call.
    const removal = this.views.remove(account.id)
    if (wasActive) this.views.activate(this.activeAccount())
    await removal
  }

  async logoutAccount(id: unknown): Promise<void> {
    await this.views.logout(this.requireAccount(id))
  }

  activate(id: unknown): void {
    const account = this.requireAccount(id)
    if (this.store.activeAccountId !== account.id) {
      this.store.update((d) => {
        d.activeAccountId = account.id
      })
    }
    this.views.activate(account)
  }

  activateIndex(index: number): void {
    const target = orderedAccounts([...this.store.accounts])[index]
    if (target) this.activate(target.id)
  }

  activateRelative(delta: number): void {
    const ordered = orderedAccounts([...this.store.accounts])
    if (!ordered.length) return
    const i = ordered.findIndex((a) => a.id === this.store.activeAccountId)
    const next = ordered[(i + delta + ordered.length) % ordered.length]
    this.activate(next.id)
  }

  moveAccount(id: unknown, direction: unknown): void {
    const account = this.requireAccount(id)
    if (direction !== 1 && direction !== -1) throw new Error('Bad direction')
    this.store.update((d) => {
      const same = d.accounts.filter((a) => a.platform === account.platform)
      const i = same.findIndex((a) => a.id === account.id)
      const j = i + direction
      if (j < 0 || j >= same.length) return
      const a = d.accounts.indexOf(same[i])
      const b = d.accounts.indexOf(same[j])
      ;[d.accounts[a], d.accounts[b]] = [d.accounts[b], d.accounts[a]]
    })
  }

  setMuted(id: unknown, muted: unknown): void {
    const account = this.requireAccount(id)
    this.store.update((d) => {
      const a = d.accounts.find((x) => x.id === account.id)
      if (a) a.muted = muted === true
    })
    if (muted === true) this.notifier.clearAccount(account.id)
  }

  navigate(id: unknown, action: unknown): void {
    const allowed: NavAction[] = ['back', 'forward', 'reload', 'force-reload', 'home', 'stop']
    if (!allowed.includes(action as NavAction)) throw new Error('Bad action')
    this.views.navigate(this.requireAccount(id), action as NavAction)
  }

  openInBrowser(id: unknown): void {
    const account = this.requireAccount(id)
    void shell.openExternal(this.views.currentUrl(account))
  }

  zoom(id: string | undefined, mode: 'in' | 'out' | 'reset'): void {
    const account = id ? this.store.account(id) : undefined
    if (!account) return
    const target = mode === 'reset' ? 1 : account.zoom + (mode === 'in' ? 0.1 : -0.1)
    const z = this.views.setZoom(account, target)
    this.store.update((d) => {
      const a = d.accounts.find((x) => x.id === account.id)
      if (a) a.zoom = z
    })
  }

  // ---------------------------------------------------------------- settings

  updateSettings(patch: unknown): void {
    const next: Settings = sanitizeSettings(patch, this.store.settings)
    const prev = this.store.settings
    this.store.update((d) => {
      d.settings = next
    })
    if (next.theme !== prev.theme) {
      nativeTheme.themeSource = next.theme
      this.win.setBackgroundColor(this.backgroundColor)
      this.views.setBackground(this.backgroundColor)
    }
    if (next.openAtLogin !== prev.openAtLogin && app.isPackaged && process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: next.openAtLogin })
    }
  }

  revealDataFolder(): void {
    void shell.openPath(app.getPath('userData'))
  }

  private updateBadge(): void {
    let total = 0
    if (this.store.settings.dockBadge) {
      for (const a of this.store.accounts) if (!a.muted) total += this.runtime[a.id]?.unread ?? 0
    }
    app.setBadgeCount(total)
  }

  // ---------------------------------------------------------------- menus

  showAccountMenu(id: unknown): void {
    const account = this.requireAccount(id)
    const same = this.store.accounts.filter((a) => a.platform === account.platform)
    const pos = same.findIndex((a) => a.id === account.id)
    const items: MenuItemConstructorOptions[] = [
      { label: 'Reload', click: () => this.navigate(account.id, 'reload') },
      { label: 'Open in Browser', click: () => this.openInBrowser(account.id) },
      { type: 'separator' },
      {
        label: 'Mute Notifications',
        type: 'checkbox',
        checked: account.muted,
        click: () => this.setMuted(account.id, !account.muted)
      },
      { label: 'Rename…', click: () => this.sendCommand({ type: 'rename-account', id: account.id }) },
      { label: 'Move Up', enabled: pos > 0, click: () => this.moveAccount(account.id, -1) },
      { label: 'Move Down', enabled: pos < same.length - 1, click: () => this.moveAccount(account.id, 1) },
      { type: 'separator' },
      { label: 'Log Out…', click: () => this.sendCommand({ type: 'logout-account', id: account.id }) },
      { label: 'Remove Account…', click: () => this.sendCommand({ type: 'remove-account', id: account.id }) }
    ]
    Menu.buildFromTemplate(items).popup({ window: this.win })
  }

  private scheduleMenu(): void {
    if (this.menuTimer) clearTimeout(this.menuTimer)
    this.menuTimer = setTimeout(() => this.buildMenu(), 60)
  }

  buildMenu(): void {
    const isMac = process.platform === 'darwin'
    const licenseItems: MenuItemConstructorOptions[] = [
      this.license.isActive()
        ? { label: 'Licence \u2713', click: () => this.sendCommand({ type: 'license' }) }
        : { label: `Start Free Month (then ${PRICE})\u2026`, click: () => this.sendCommand({ type: 'license' }) },
      { label: 'Enter Licence Key\u2026', visible: !this.license.isActive(), click: () => this.sendCommand({ type: 'license' }) },
      { label: 'Manage Billing\u2026', visible: this.license.isActive(), click: () => void shell.openExternal(MANAGE_URL) }
    ]
    const active = this.activeAccount()
    const ordered = orderedAccounts([...this.store.accounts])
    const needActive = !active

    const accountItems: MenuItemConstructorOptions[] = ordered.slice(0, 9).map((a, i) => ({
      label: `${a.name} — ${PLATFORMS[a.platform].name}`,
      type: 'radio',
      checked: a.id === active?.id,
      accelerator: `CmdOrCtrl+${i + 1}`,
      click: () => this.activate(a.id)
    }))

    const template: MenuItemConstructorOptions[] = [
      ...(isMac
        ? ([
            {
              label: app.name,
              submenu: [
                { role: 'about' },
                { type: 'separator' },
                { label: 'Settings…', accelerator: 'Cmd+,', click: () => this.sendCommand({ type: 'open-settings' }) },
                ...licenseItems,
                { type: 'separator' },
                { role: 'services' },
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'unhide' },
                { type: 'separator' },
                { role: 'quit' }
              ]
            }
          ] as MenuItemConstructorOptions[])
        : []),
      {
        label: 'Account',
        submenu: [
          { label: 'Add Account…', accelerator: 'CmdOrCtrl+N', click: () => this.sendCommand({ type: 'add-account' }) },
          { label: 'Quick Switch…', accelerator: 'CmdOrCtrl+K', click: () => this.sendCommand({ type: 'quick-switch' }) },
          { type: 'separator' },
          {
            label: 'Rename…',
            enabled: !needActive,
            click: () => active && this.sendCommand({ type: 'rename-account', id: active.id })
          },
          {
            label: 'Mute Notifications',
            type: 'checkbox',
            enabled: !needActive,
            checked: !!active?.muted,
            accelerator: 'CmdOrCtrl+Shift+M',
            click: () => active && this.setMuted(active.id, !active.muted)
          },
          {
            label: 'Open in Browser',
            enabled: !needActive,
            accelerator: 'CmdOrCtrl+Shift+O',
            click: () => active && this.openInBrowser(active.id)
          },
          { type: 'separator' },
          {
            label: 'Log Out…',
            enabled: !needActive,
            click: () => active && this.sendCommand({ type: 'logout-account', id: active.id })
          },
          {
            label: 'Remove Account…',
            enabled: !needActive,
            click: () => active && this.sendCommand({ type: 'remove-account', id: active.id })
          },
          ...(isMac
            ? []
            : ([
                { type: 'separator' },
                { label: 'Settings…', accelerator: 'Ctrl+,', click: () => this.sendCommand({ type: 'open-settings' }) },
                ...licenseItems,
                { type: 'separator' },
                { role: 'quit' }
              ] as MenuItemConstructorOptions[]))
        ]
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          {
            label: 'Toggle Sidebar',
            accelerator: isMac ? 'Ctrl+Cmd+S' : 'Ctrl+Shift+S',
            click: () => this.updateSettings({ ...this.store.settings, sidebarCollapsed: !this.store.settings.sidebarCollapsed })
          },
          { type: 'separator' },
          { label: 'Reload', accelerator: 'CmdOrCtrl+R', enabled: !needActive, click: () => active && this.navigate(active.id, 'reload') },
          {
            label: 'Force Reload',
            accelerator: 'CmdOrCtrl+Shift+R',
            enabled: !needActive,
            click: () => active && this.navigate(active.id, 'force-reload')
          },
          { type: 'separator' },
          { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', enabled: !needActive, click: () => this.zoom(active?.id, 'reset') },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', enabled: !needActive, click: () => this.zoom(active?.id, 'in') },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, enabled: !needActive, click: () => this.zoom(active?.id, 'in') },
          { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', enabled: !needActive, click: () => this.zoom(active?.id, 'out') },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { type: 'separator' },
          {
            label: 'Developer Tools for Account',
            accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
            enabled: !needActive,
            click: () => active && this.views.openDevTools(active.id)
          }
        ]
      },
      {
        label: 'Go',
        submenu: [
          { label: 'Back', accelerator: 'CmdOrCtrl+[', enabled: !needActive, click: () => active && this.navigate(active.id, 'back') },
          { label: 'Forward', accelerator: 'CmdOrCtrl+]', enabled: !needActive, click: () => active && this.navigate(active.id, 'forward') },
          { label: 'Home', accelerator: 'CmdOrCtrl+Shift+H', enabled: !needActive, click: () => active && this.navigate(active.id, 'home') },
          { type: 'separator' },
          { label: 'Next Account', accelerator: 'Ctrl+Tab', enabled: ordered.length > 1, click: () => this.activateRelative(1) },
          { label: 'Previous Account', accelerator: 'Ctrl+Shift+Tab', enabled: ordered.length > 1, click: () => this.activateRelative(-1) },
          ...(accountItems.length ? ([{ type: 'separator' }, ...accountItems] as MenuItemConstructorOptions[]) : [])
        ]
      },
      { role: 'windowMenu' },
      {
        role: 'help',
        submenu: [
          { label: 'Setup Guide', click: () => void shell.openExternal('https://multiaccount.space/guide') },
          { label: 'Contact Support', click: () => void shell.openExternal('https://multiaccount.space/support') },
          { type: 'separator' },
          { label: 'Show Data Folder', click: () => this.revealDataFolder() }
        ]
      }
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }
}

export function rendererPaths(dirname: string) {
  return {
    preload: path.join(dirname, '../preload/index.js'),
    rendererUrl: !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined,
    rendererFile: path.join(dirname, '../renderer/index.html')
  }
}
