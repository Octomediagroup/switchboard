import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { LicenseInfo } from '@shared/license'
import { licenseRequired } from './license-gate'
import { isPlatformId, type PlatformId } from '@shared/platforms'
import {
  DEFAULT_SETTINGS,
  NAME_MAX,
  type Account,
  type AppState,
  type Settings,
  type ThemeSetting
} from '@shared/types'

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

/** The stored Pro licence. The key is a purchase code, not a password. */
export interface StoredLicense {
  key: string
  instanceId: string
  email: string | null
  activatedAt: number
  lastValidatedAt: number
}

interface Persisted extends Omit<AppState, 'license'> {
  version: 1
  window: WindowState | null
  license: StoredLicense | null
}

const FILE_NAME = 'switchboard-state.json'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isAccountId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  if (!name) return null
  return name.slice(0, NAME_MAX)
}

function sanitizeAccount(raw: unknown): Account | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isAccountId(r.id) || !isPlatformId(r.platform)) return null
  const name = cleanName(r.name)
  if (!name) return null
  const zoom = typeof r.zoom === 'number' && r.zoom >= 0.5 && r.zoom <= 2.5 ? r.zoom : 1
  return {
    id: r.id,
    platform: r.platform,
    name,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    muted: r.muted === true,
    zoom
  }
}

const THEMES: ThemeSetting[] = ['dark', 'light', 'system']

export function sanitizeSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const out: Settings = { ...base }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = r[key]
    if (key === 'theme') {
      if (THEMES.includes(v as ThemeSetting)) out.theme = v as ThemeSetting
    } else if (typeof v === 'boolean') {
      ;(out as unknown as Record<string, boolean>)[key] = v
    }
  }
  return out
}

function sanitizeWindow(raw: unknown): WindowState | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined)
  const width = num(r.width)
  const height = num(r.height)
  if (!width || !height || width < 400 || height < 300) return null
  return { x: num(r.x), y: num(r.y), width, height, maximized: r.maximized === true }
}

function sanitizeLicense(raw: unknown): StoredLicense | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.key !== 'string' || !r.key || r.key.length > 200) return null
  if (typeof r.instanceId !== 'string' || !r.instanceId || r.instanceId.length > 200) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    key: r.key,
    instanceId: r.instanceId,
    email: typeof r.email === 'string' ? r.email.slice(0, 320) : null,
    activatedAt: num(r.activatedAt),
    lastValidatedAt: num(r.lastValidatedAt)
  }
}

export function licenseInfo(l: StoredLicense | null): LicenseInfo {
  return {
    plan: l ? 'licensed' : 'unlicensed',
    keyHint: l ? l.key.slice(-4).toUpperCase() : null,
    email: l?.email ?? null,
    activatedAt: l?.activatedAt ?? null,
    required: licenseRequired()
  }
}

function sanitizeIcons(raw: unknown): Partial<Record<PlatformId, string>> {
  const out: Partial<Record<PlatformId, string>> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isPlatformId(k) && typeof v === 'string' && v.startsWith('data:image/') && v.length < 300_000) out[k] = v
  }
  return out
}

/**
 * Small local-first JSON store. Writes are debounced and atomic
 * (write to a temp file, then rename), so a crash can never leave a
 * half-written state file behind.
 */
export class Store extends EventEmitter {
  readonly file: string
  private data: Persisted
  private timer: NodeJS.Timeout | null = null

  constructor(dir: string) {
    super()
    fs.mkdirSync(dir, { recursive: true })
    this.file = path.join(dir, FILE_NAME)
    this.data = this.load()
  }

  private empty(): Persisted {
    return {
      version: 1,
      accounts: [],
      activeAccountId: null,
      settings: { ...DEFAULT_SETTINGS },
      platformIcons: {},
      window: null,
      license: null
    }
  }

  private load(): Persisted {
    let raw: string
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch {
      return this.empty()
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const accounts: Account[] = []
      const seen = new Set<string>()
      for (const a of Array.isArray(parsed.accounts) ? parsed.accounts : []) {
        const acc = sanitizeAccount(a)
        if (acc && !seen.has(acc.id)) {
          seen.add(acc.id)
          accounts.push(acc)
        }
      }
      const active = isAccountId(parsed.activeAccountId) && seen.has(parsed.activeAccountId) ? parsed.activeAccountId : (accounts[0]?.id ?? null)
      return {
        version: 1,
        accounts,
        activeAccountId: active,
        settings: sanitizeSettings(parsed.settings),
        platformIcons: sanitizeIcons(parsed.platformIcons),
        window: sanitizeWindow(parsed.window),
        license: sanitizeLicense(parsed.license)
      }
    } catch {
      // Keep the unreadable file for inspection instead of silently losing it.
      try {
        fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
      } catch {
        /* ignore */
      }
      return this.empty()
    }
  }

  get state(): AppState {
    const { accounts, activeAccountId, settings, platformIcons, license } = this.data
    return {
      accounts: accounts.map((a) => ({ ...a })),
      activeAccountId,
      settings: { ...settings },
      platformIcons: { ...platformIcons },
      license: licenseInfo(license)
    }
  }

  get license(): StoredLicense | null {
    return this.data.license
  }

  get settings(): Settings {
    return this.data.settings
  }

  get accounts(): readonly Account[] {
    return this.data.accounts
  }

  get activeAccountId(): string | null {
    return this.data.activeAccountId
  }

  get windowState(): WindowState | null {
    return this.data.window
  }

  account(id: string): Account | undefined {
    return this.data.accounts.find((a) => a.id === id)
  }

  /** Mutate state, persist it and notify listeners. */
  update(mutator: (draft: Persisted) => void): void {
    mutator(this.data)
    this.scheduleSave()
    this.emit('change', this.state)
  }

  /** Persist without notifying the UI (window geometry). */
  setWindowState(ws: WindowState): void {
    this.data.window = ws
    this.scheduleSave()
  }

  private scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 250)
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const tmp = `${this.file}.tmp`
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(tmp, this.file)
    } catch (err) {
      console.error('[store] failed to save state', err)
    }
  }
}
