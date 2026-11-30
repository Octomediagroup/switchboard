import path from 'node:path'
import { app, session } from 'electron'
import { isPlatformId, type PlatformId } from '@shared/platforms'
import { Controller, rendererPaths } from './controller'
import { registerIpc } from './ipc'
import { chromeUserAgent, cleanupOrphanPartitions } from './sessions'
import { Store } from './store'

// ---- Dev/test-only overrides. Ignored in the packaged app.
const devOnly = !app.isPackaged
app.setName('Switchboard')
if (devOnly) {
  // Keep development data apart from the installed app's accounts.
  app.setPath('userData', path.resolve(process.env.SWITCHBOARD_USER_DATA || path.join(app.getPath('appData'), 'Switchboard Dev')))
}
function readHomeOverrides(): Partial<Record<PlatformId, string>> {
  if (!devOnly || !process.env.SWITCHBOARD_HOME_OVERRIDES) return {}
  try {
    const parsed = JSON.parse(process.env.SWITCHBOARD_HOME_OVERRIDES) as Record<string, unknown>
    const out: Partial<Record<PlatformId, string>> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (isPlatformId(k) && typeof v === 'string' && /^https?:\/\//.test(v)) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

// Sites see a normal desktop Chrome instead of "Electron".
app.userAgentFallback = chromeUserAgent()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let controller: Controller | null = null

  app.on('second-instance', () => controller?.showWindow())

  // Defence in depth for every web contents the app ever creates.
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })

  app.whenReady().then(async () => {
    // The UI itself never needs any browser permission.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
    session.defaultSession.setPermissionCheckHandler(() => false)

    const store = new Store(app.getPath('userData'))
    await cleanupOrphanPartitions(store.accounts.map((a) => a.id))

    controller = new Controller(store, rendererPaths(__dirname), readHomeOverrides())
    registerIpc(controller)
    controller.createWindow()

    if (devOnly && process.env.SWITCHBOARD_TEST) {
      // Lets the automated tests look inside the main process.
      ;(globalThis as Record<string, unknown>).__switchboard = controller
    }

    app.on('activate', () => controller?.showWindow())
  })

  app.on('before-quit', () => {
    if (controller) controller.quitting = true
  })

  app.on('will-quit', () => {
    controller?.store.flush()
  })

  app.on('window-all-closed', () => {
    // With "keep running" on, the window is only hidden, so this means the user really closed it.
    if (process.platform !== 'darwin' || !controller?.store.settings.keepRunningInBackground) app.quit()
  })
}
