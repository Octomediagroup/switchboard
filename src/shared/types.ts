import type { PlatformId } from './platforms'
import { PLATFORM_ORDER } from './platforms'
import type { ActivateResult, LicenseInfo } from './license'

export interface Account {
  id: string
  platform: PlatformId
  name: string
  createdAt: number
  muted: boolean
  zoom: number
}

export type ThemeSetting = 'dark' | 'light' | 'system'

export interface Settings {
  theme: ThemeSetting
  sidebarCollapsed: boolean
  notifications: boolean
  notificationSound: boolean
  dockBadge: boolean
  loadAllOnStartup: boolean
  keepRunningInBackground: boolean
  openAtLogin: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  sidebarCollapsed: false,
  notifications: true,
  notificationSound: true,
  dockBadge: true,
  loadAllOnStartup: true,
  keepRunningInBackground: true,
  openAtLogin: false
}

export interface AppState {
  accounts: Account[]
  activeAccountId: string | null
  settings: Settings
  /** Each platform's own site icon, captured the first time it loads. */
  platformIcons: Partial<Record<PlatformId, string>>
  license: LicenseInfo
}

export type ViewStatus = 'idle' | 'loading' | 'ready' | 'error' | 'crashed'

export interface AccountRuntime {
  id: string
  status: ViewStatus
  /** True while the page is fetching (spinner in the toolbar). */
  loading: boolean
  title: string
  url: string
  unread: number
  canGoBack: boolean
  canGoForward: boolean
  favicon: string | null
  error: { code: number; description: string; url: string } | null
}

export type RuntimeMap = Record<string, AccountRuntime>

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type NavAction = 'back' | 'forward' | 'reload' | 'force-reload' | 'home' | 'stop'

export type UICommand =
  | { type: 'add-account'; platform?: PlatformId }
  | { type: 'rename-account'; id: string }
  | { type: 'remove-account'; id: string }
  | { type: 'logout-account'; id: string }
  | { type: 'open-settings' }
  | { type: 'quick-switch' }
  | { type: 'license' }

export interface EnvInfo {
  platform: string
  version: string
  dataPath: string
  isPackaged: boolean
  fullscreen: boolean
}

export interface Snapshot {
  state: AppState
  runtime: RuntimeMap
  env: EnvInfo
}

export type Unsubscribe = () => void

/** The API the UI preload exposes as `window.switchboard`. */
export interface SwitchboardAPI {
  getSnapshot(): Promise<Snapshot>
  onState(cb: (state: AppState) => void): Unsubscribe
  onRuntime(cb: (runtime: RuntimeMap) => void): Unsubscribe
  onCommand(cb: (cmd: UICommand) => void): Unsubscribe
  onFullscreen(cb: (fullscreen: boolean) => void): Unsubscribe

  addAccount(platform: PlatformId, name: string): Promise<Account>
  renameAccount(id: string, name: string): Promise<void>
  removeAccount(id: string): Promise<void>
  logoutAccount(id: string): Promise<void>
  activateAccount(id: string): Promise<void>
  moveAccount(id: string, direction: -1 | 1): Promise<void>
  setMuted(id: string, muted: boolean): Promise<void>
  showAccountMenu(id: string): Promise<void>
  navigate(id: string, action: NavAction): Promise<void>
  openInBrowser(id: string): Promise<void>

  activateLicense(key: string): Promise<ActivateResult>
  removeLicense(): Promise<void>
  openCheckout(): Promise<void>

  updateSettings(patch: Partial<Settings>): Promise<void>
  revealDataFolder(): Promise<void>

  /** Reports where the account view should sit, in window coordinates. */
  setViewBounds(rect: Rect): void
  /** Picture of the active account, used as a backdrop behind dialogs. */
  captureActive(): Promise<string | null>
  /** Hides the live account view while a dialog is open. */
  setOverlay(open: boolean): Promise<void>
}

export const IPC = {
  getSnapshot: 'sb:get-snapshot',
  stateChanged: 'sb:state-changed',
  runtimeChanged: 'sb:runtime-changed',
  command: 'sb:command',
  fullscreen: 'sb:fullscreen',
  addAccount: 'sb:account-add',
  renameAccount: 'sb:account-rename',
  removeAccount: 'sb:account-remove',
  logoutAccount: 'sb:account-logout',
  activateAccount: 'sb:account-activate',
  moveAccount: 'sb:account-move',
  setMuted: 'sb:account-mute',
  accountMenu: 'sb:account-menu',
  navigate: 'sb:account-nav',
  openInBrowser: 'sb:account-open-browser',
  updateSettings: 'sb:settings-update',
  activateLicense: 'sb:license-activate',
  removeLicense: 'sb:license-remove',
  openCheckout: 'sb:open-checkout',
  revealDataFolder: 'sb:reveal-data',
  viewBounds: 'sb:view-bounds',
  captureActive: 'sb:capture-active',
  setOverlay: 'sb:overlay',
  // Service view bridge (notification shim)
  svcNotify: 'svc:notify',
  svcNotifyClose: 'svc:notify-close',
  svcNotifyClick: 'svc:notify-click'
} as const

export const NAME_MAX = 40

/** Accounts in sidebar order: grouped by platform, then in the user's chosen order. */
export function orderedAccounts(accounts: Account[]): Account[] {
  const out: Account[] = []
  for (const p of PLATFORM_ORDER) for (const a of accounts) if (a.platform === p) out.push(a)
  return out
}
