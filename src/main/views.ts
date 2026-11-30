import { WebContentsView, app, net, powerMonitor, session, type BrowserWindow, type HandlerDetails, type WebContents, type WindowOpenHandlerResponse } from 'electron'
import { AUTH_POPUP_HOSTS, PLATFORMS, TITLE_COUNT_PLATFORMS, hostMatches, unreadFromTitle, type PlatformId } from '@shared/platforms'
import type { Account, AccountRuntime, NavAction, Rect, RuntimeMap } from '@shared/types'
import { attachContextMenu, isWebUrl, openExternalSafe } from './contextMenu'
import type { Notifier } from './notifications'
import { clearPartition, configureSession, destroyPartition, partitionFor } from './sessions'
import type { Store } from './store'

/** Quiet period after a page (re)loads. Overridable for tests only. */
const QUIET_MS = Number(process.env.SWITCHBOARD_QUIET_MS ?? 15000)

interface Managed {
  id: string
  platform: PlatformId
  view: WebContentsView
  rt: AccountRuntime
  /** Has painted since the last (re)load started. Until then the UI shows its own loading screen. */
  shown: boolean
  faviconSrc: string | null
  /** Ignore paint events while a log-out is wiping the session. */
  holding: boolean
  lastCrash: number
  /** No notifications before this time: a fresh load reports its existing unread count. */
  quietUntil: number
}

export interface ViewManagerOptions {
  window: BrowserWindow
  store: Store
  notifier: Notifier
  backgroundColor: string
  /** Dev/test only: replaces a platform's start page. */
  homeOverride?: (platform: PlatformId) => string | null
  onRuntimeChange: (runtime: RuntimeMap) => void
}

const FAVICON_MAX_BYTES = 200_000
/** Network errors worth retrying on our own once the connection is back. */
const TRANSIENT_ERRORS = new Set([-21, -100, -101, -102, -103, -104, -105, -106, -109, -118, -130, -137, -324])
const RETRY_INTERVAL_MS = 20_000
const faviconCache = new Map<string, string>()

export class ViewManager {
  private views = new Map<string, Managed>()
  private byWebContents = new Map<number, string>()
  private bounds: Rect = { x: 0, y: 0, width: 0, height: 0 }
  private overlay = false
  private activeId: string | null = null
  private emitQueued = false
  private bg: string

  constructor(private opts: ViewManagerOptions) {
    this.bg = opts.backgroundColor
    // Recover accounts that failed because the network dropped (Wi-Fi change, sleep, etc.).
    setInterval(() => this.retryFailed(), RETRY_INTERVAL_MS).unref?.()
    powerMonitor.on('resume', () => setTimeout(() => this.retryFailed(), 3000))
    powerMonitor.on('unlock-screen', () => setTimeout(() => this.retryFailed(), 1500))
  }

  private retryFailed(): void {
    if (!net.isOnline()) return
    for (const m of this.views.values()) {
      if (m.rt.status === 'error' && m.rt.error && TRANSIENT_ERRORS.has(m.rt.error.code)) {
        const account = this.opts.store.account(m.id)
        if (account) this.navigate(account, 'reload')
      }
    }
  }

  private get win(): BrowserWindow {
    return this.opts.window
  }

  homeUrl(platform: PlatformId): string {
    return this.opts.homeOverride?.(platform) ?? PLATFORMS[platform].homeUrl
  }

  accountIdFor(wc: WebContents): string | undefined {
    return this.byWebContents.get(wc.id)
  }

  has(id: string): boolean {
    return this.views.has(id)
  }

  webContentsOf(id: string): WebContents | undefined {
    return this.views.get(id)?.view.webContents
  }

  // ---------------------------------------------------------------- lifecycle

  ensure(account: Account): Managed {
    const existing = this.views.get(account.id)
    if (existing) return existing

    const partition = partitionFor(account.id)
    configureSession(session.fromPartition(partition), account.platform)

    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        spellcheck: true,
        // Keep background accounts fully awake so messages and notifications arrive on time.
        backgroundThrottling: false,
        zoomFactor: account.zoom,
        safeDialogs: true,
        navigateOnDragDrop: false
      }
    })
    view.setBackgroundColor(this.bg)
    view.setBorderRadius(10)
    view.setVisible(false)
    this.win.contentView.addChildView(view)
    if (this.bounds.width > 0) view.setBounds(this.bounds)

    const home = this.homeUrl(account.platform)
    const m: Managed = {
      id: account.id,
      platform: account.platform,
      view,
      shown: false,
      faviconSrc: null,
      holding: false,
      lastCrash: 0,
      quietUntil: Date.now() + QUIET_MS,
      rt: {
        id: account.id,
        status: 'loading',
        loading: true,
        title: '',
        url: home,
        unread: 0,
        canGoBack: false,
        canGoForward: false,
        favicon: null,
        error: null
      }
    }
    this.views.set(account.id, m)
    this.byWebContents.set(view.webContents.id, account.id)
    this.wire(m)
    view.webContents.loadURL(home).catch(() => undefined) // failures arrive via did-fail-load
    this.emit()
    return m
  }

  private wire(m: Managed): void {
    const wc = m.view.webContents
    if (!app.isPackaged && process.env.SWITCHBOARD_DEBUG_CONSOLE) {
      wc.on('console-message', (e) => console.log(`[view ${m.platform}] ${e.level}: ${String(e.message).slice(0, 300)}`))
    }

    wc.on('did-start-loading', () => {
      m.rt.loading = true
      if (m.rt.status !== 'ready') {
        m.rt.status = 'loading'
        m.rt.error = null
        m.shown = false
        this.applyVisibility()
      }
      this.emit()
    })

    wc.on('dom-ready', () => {
      if (m.holding) return
      if (m.rt.status === 'loading') {
        m.rt.status = 'ready'
        m.shown = true
        const acc = this.opts.store.account(m.id)
        if (acc && Math.abs(wc.getZoomFactor() - acc.zoom) > 0.001) wc.setZoomFactor(acc.zoom)
        this.applyVisibility()
        if (m.id === this.activeId && !this.overlay && this.win.isFocused()) wc.focus()
      }
      this.syncNav(m)
      this.emit()
    })

    wc.on('did-stop-loading', () => {
      m.rt.loading = false
      this.syncNav(m)
      this.emit()
    })

    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      // -3 is ERR_ABORTED: a navigation replaced by another one, not a failure.
      if (!isMainFrame || code === -3) return
      m.rt.status = 'error'
      m.rt.error = { code, description, url }
      m.rt.loading = false
      m.shown = false
      this.applyVisibility()
      this.emit()
    })

    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit' || !this.views.has(m.id)) return
      const now = Date.now()
      const repeated = now - m.lastCrash < 60_000
      m.lastCrash = now
      if (!repeated) {
        // One automatic recovery; if it crashes again within a minute, ask the user.
        const account = this.opts.store.account(m.id)
        if (account) {
          this.restart(m)
          setTimeout(() => this.views.has(m.id) && wc.reload(), 800)
          return
        }
      }
      m.rt.status = 'crashed'
      m.rt.loading = false
      m.shown = false
      this.applyVisibility()
      this.emit()
    })

    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) m.quietUntil = Date.now() + QUIET_MS
    })

    wc.on('page-title-updated', (_e, title) => {
      const before = m.rt.unread
      m.rt.title = title
      m.rt.unread = unreadFromTitle(title)
      if (m.rt.unread > before && Date.now() >= m.quietUntil) this.notifyUnread(m)
      if (m.rt.unread === 0) this.opts.notifier.cancelUnread(m.id)
      this.emit()
    })

    wc.on('page-favicon-updated', (_e, favicons) => {
      void this.updateFavicon(m, favicons)
    })

    wc.on('did-navigate', (_e, url) => {
      m.rt.url = url
      this.syncNav(m)
      this.emit()
    })

    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      m.rt.url = url
      this.syncNav(m)
      this.emit()
    })

    wc.on('will-navigate', (event) => {
      const url = event.url
      if (isWebUrl(url) || url === 'about:blank') return
      event.preventDefault()
      openExternalSafe(url)
    })

    wc.setWindowOpenHandler((details) => this.handleWindowOpen(m, details))
    wc.on('did-create-window', (child) => this.setupPopup(child))
    attachContextMenu(wc, () => this.win)
  }

  /**
   * Links that open a new window:
   *  - the same site, opened as a real pop-out (calls, Discord pop-outs, Gmail compose):
   *    a small window that shares the account's session;
   *  - the same site, opened as an ordinary link: loads in place, you stay in the account;
   *  - sign-in providers ("Continue with Google/Apple/Microsoft/Facebook"): a popup
   *    that shares the account's session;
   *  - everything else opens in your default browser.
   */
  private handleWindowOpen(m: Managed, details: HandlerDetails): WindowOpenHandlerResponse {
    const { url, disposition } = details
    if (!isWebUrl(url)) {
      openExternalSafe(url)
      return { action: 'deny' }
    }
    const target = new URL(url)
    const wc = m.view.webContents
    let currentHost = ''
    try {
      currentHost = new URL(wc.getURL()).hostname
    } catch {
      /* ignore */
    }
    const samePlatform = hostMatches(target.hostname, PLATFORMS[m.platform].hosts)
    const popup = (width: number, height: number, title: string): WindowOpenHandlerResponse => ({
      action: 'allow',
      overrideBrowserWindowOptions: {
        width,
        height,
        parent: this.win,
        autoHideMenuBar: true,
        backgroundColor: this.bg,
        title,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
      }
    })

    if (samePlatform && disposition === 'new-window') return popup(960, 720, PLATFORMS[m.platform].name)
    if (samePlatform && currentHost && target.hostname === currentHost) {
      wc.loadURL(url).catch(() => undefined)
      return { action: 'deny' }
    }
    if (hostMatches(target.hostname, AUTH_POPUP_HOSTS)) return popup(520, 720, 'Sign in')
    openExternalSafe(url)
    return { action: 'deny' }
  }

  private setupPopup(child: BrowserWindow): void {
    const wc = child.webContents
    wc.setWindowOpenHandler(({ url }) => {
      openExternalSafe(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event) => {
      if (isWebUrl(event.url) || event.url === 'about:blank') return
      event.preventDefault()
    })
    attachContextMenu(wc, () => child)
  }

  private syncNav(m: Managed): void {
    const h = m.view.webContents.navigationHistory
    m.rt.canGoBack = h.canGoBack()
    m.rt.canGoForward = h.canGoForward()
  }

  private async updateFavicon(m: Managed, favicons: string[]): Promise<void> {
    const src = favicons.find((f) => f.startsWith('https:') || f.startsWith('data:image/') || f.startsWith('http:'))
    if (!src || src === m.faviconSrc) return
    m.faviconSrc = src
    let dataUrl: string | null = null
    if (src.startsWith('data:image/')) {
      dataUrl = src.length < FAVICON_MAX_BYTES * 1.4 ? src : null
    } else if (faviconCache.has(src)) {
      dataUrl = faviconCache.get(src) ?? null
    } else {
      try {
        const res = await m.view.webContents.session.fetch(src, { signal: AbortSignal.timeout(8000) })
        const type = (res.headers.get('content-type') || '').split(';')[0].trim()
        if (res.ok && type.startsWith('image/')) {
          const buf = Buffer.from(await res.arrayBuffer())
          if (buf.length > 0 && buf.length <= FAVICON_MAX_BYTES) {
            dataUrl = `data:${type};base64,${buf.toString('base64')}`
            if (faviconCache.size > 60) faviconCache.delete(faviconCache.keys().next().value as string)
            faviconCache.set(src, dataUrl)
          }
        }
      } catch {
        /* network hiccup: keep the previous icon */
      }
    }
    if (!dataUrl || m.faviconSrc !== src || !this.views.has(m.id)) return
    m.rt.favicon = dataUrl
    this.emit()
    // Remember a clean (badge-free) icon per platform for the sidebar and dialogs.
    const store = this.opts.store
    if (!store.state.platformIcons[m.platform] && m.rt.unread === 0) {
      store.update((d) => {
        d.platformIcons[m.platform] = dataUrl as string
      })
    }
  }

  // ---------------------------------------------------------------- layout

  setBounds(rect: Rect): void {
    this.bounds = rect
    for (const m of this.views.values()) m.view.setBounds(rect)
  }

  setOverlay(open: boolean): void {
    this.overlay = open
    this.applyVisibility()
    if (!open) this.focusActive()
  }

  setBackground(color: string): void {
    this.bg = color
    for (const m of this.views.values()) m.view.setBackgroundColor(color)
  }

  private applyVisibility(): void {
    for (const m of this.views.values()) {
      const visible = !this.overlay && m.id === this.activeId && m.shown && m.rt.status === 'ready'
      if (m.view.getVisible() !== visible) m.view.setVisible(visible)
    }
  }

  focusActive(): void {
    if (!this.activeId || this.overlay) return
    const m = this.views.get(this.activeId)
    if (m && m.shown) m.view.webContents.focus()
  }

  activate(account: Account | null): void {
    this.activeId = account?.id ?? null
    if (account) this.ensure(account)
    this.applyVisibility()
    this.focusActive()
  }

  // ---------------------------------------------------------------- actions

  navigate(account: Account, action: NavAction): void {
    const m = this.ensure(account)
    const wc = m.view.webContents
    const home = this.homeUrl(account.platform)
    switch (action) {
      case 'back':
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
        break
      case 'forward':
        if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
        break
      case 'stop':
        wc.stop()
        break
      case 'home':
        this.restart(m)
        wc.loadURL(home).catch(() => undefined)
        break
      case 'reload':
      case 'force-reload':
        if (m.rt.status === 'error' || m.rt.status === 'crashed') {
          const target = m.rt.error?.url && isWebUrl(m.rt.error.url) ? m.rt.error.url : home
          this.restart(m)
          wc.loadURL(target).catch(() => undefined)
        } else if (action === 'force-reload') {
          wc.reloadIgnoringCache()
        } else {
          wc.reload()
        }
        break
    }
  }

  /** Puts the account back on its loading screen until the page paints again. */
  private restart(m: Managed): void {
    m.rt.status = 'loading'
    m.rt.error = null
    m.shown = false
    this.applyVisibility()
    this.emit()
  }

  currentUrl(account: Account): string {
    const m = this.views.get(account.id)
    const url = m?.view.webContents.getURL() || m?.rt.url || ''
    return isWebUrl(url) ? url : this.homeUrl(account.platform)
  }

  setZoom(account: Account, zoom: number): number {
    const z = Math.min(2.5, Math.max(0.5, Math.round(zoom * 10) / 10))
    this.views.get(account.id)?.view.webContents.setZoomFactor(z)
    return z
  }

  openDevTools(id: string): void {
    this.views.get(id)?.view.webContents.openDevTools({ mode: 'detach' })
  }

  async capture(id: string | null): Promise<string | null> {
    if (!id) return null
    const m = this.views.get(id)
    if (!m || !m.view.getVisible()) return null
    try {
      const img = await m.view.webContents.capturePage()
      if (img.isEmpty()) return null
      const { width } = img.getSize()
      const small = width > 900 ? img.resize({ width: Math.round(width / 2), quality: 'good' }) : img
      return `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`
    } catch {
      return null
    }
  }

  async logout(account: Account): Promise<void> {
    const m = this.views.get(account.id)
    if (m) {
      // Leave the site first so it can't write its session back while we wipe it.
      m.holding = true
      this.restart(m)
      await m.view.webContents.loadURL('about:blank').catch(() => undefined)
    }
    try {
      await clearPartition(account.id)
    } finally {
      if (m) m.holding = false
    }
    if (m) {
      m.rt.unread = 0
      m.rt.favicon = null
      m.rt.title = ''
      m.faviconSrc = null
      this.restart(m)
      m.view.webContents.loadURL(this.homeUrl(account.platform)).catch(() => undefined)
    }
    this.opts.notifier.clearAccount(account.id)
  }

  async remove(id: string): Promise<void> {
    const m = this.views.get(id)
    if (m) {
      this.views.delete(id)
      this.byWebContents.delete(m.view.webContents.id)
      this.win.contentView.removeChildView(m.view)
      try {
        m.view.webContents.close()
      } catch {
        /* already gone */
      }
    }
    if (this.activeId === id) this.activeId = null
    this.opts.notifier.clearAccount(id)
    await destroyPartition(id)
    this.emit()
  }

  // ---------------------------------------------------------------- runtime state

  runtime(): RuntimeMap {
    const out: RuntimeMap = {}
    for (const m of this.views.values()) out[m.id] = { ...m.rt, error: m.rt.error ? { ...m.rt.error } : null }
    return out
  }

  private emit(): void {
    if (this.emitQueued) return
    this.emitQueued = true
    setImmediate(() => {
      this.emitQueued = false
      this.opts.onRuntimeChange(this.runtime())
    })
  }

  /** Test hook: what each view currently shows. */
  /**
   * Account-labelled notifications come from the unread count in the page
   * title, which Switchboard already reads. The page itself is never touched.
   */
  private notifyUnread(m: Managed): void {
    if (!TITLE_COUNT_PLATFORMS.has(m.platform)) return
    const account = this.opts.store.account(m.id)
    if (!account) return
    const looking = this.win.isFocused() && this.activeId === m.id && !this.overlay
    if (looking) return
    this.opts.notifier.showUnread(account, m.rt.unread)
  }

  debugInfo(): Array<{ id: string; visible: boolean; url: string; bounds: Rect; partition: string }> {
    return [...this.views.values()].map((m) => ({
      id: m.id,
      visible: m.view.getVisible(),
      url: m.view.webContents.getURL(),
      bounds: m.view.getBounds(),
      partition: partitionFor(m.id)
    }))
  }
}
