import { app, session, systemPreferences, type Session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { PLATFORMS, TITLE_COUNT_PLATFORMS, hostMatches, type PlatformId } from '@shared/platforms'

/**
 * Every account gets its own persistent Chromium partition:
 *   persist:acct-<uuid>  ->  <userData>/Partitions/acct-<uuid>/
 * Cookies, local storage, IndexedDB, service workers and cache are all
 * scoped to that folder, so two accounts can never see each other's login.
 */
export function partitionFor(accountId: string): string {
  return `persist:acct-${accountId}`
}

function partitionsRoot(): string {
  return path.join(app.getPath('userData'), 'Partitions')
}

/** A current desktop Chrome user agent, without the "Electron" token that some sites reject. */
export function chromeUserAgent(): string {
  const major = (process.versions.chrome || '140').split('.')[0]
  const os =
    process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : process.platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

export function isPlatformOrigin(platform: PlatformId, url: string | undefined | null): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && hostMatches(u.hostname, PLATFORMS[platform].hosts)
  } catch {
    return false
  }
}

const configured = new WeakSet<Session>()

/** Permissions a messaging site legitimately needs. Everything else is denied. */
const GRANTED = new Set(['clipboard-sanitized-write', 'fullscreen'])

async function askMediaAccess(mediaTypes: string[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  try {
    const wants = new Set(mediaTypes.length ? mediaTypes : ['audio'])
    if (wants.has('audio') && !(await systemPreferences.askForMediaAccess('microphone'))) return false
    if (wants.has('video') && !(await systemPreferences.askForMediaAccess('camera'))) return false
    return true
  } catch {
    return false
  }
}

export function configureSession(ses: Session, platform: PlatformId): void {
  if (configured.has(ses)) return
  configured.add(ses)

  ses.setUserAgent(chromeUserAgent())
  ses.setSpellCheckerEnabled(true)

  const siteNotifications = !TITLE_COUNT_PLATFORMS.has(platform)
  const allowed = (permission: string) => GRANTED.has(permission) || (siteNotifications && permission === 'notifications')

  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const origin = details.requestingUrl
    if (!isPlatformOrigin(platform, origin)) return callback(false)
    if (allowed(permission)) return callback(true)
    if (permission === 'media') {
      // Voice notes and calls. macOS asks the user the first time.
      const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
      void askMediaAccess(types).then(callback)
      return
    }
    callback(false)
  })

  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (!isPlatformOrigin(platform, origin)) return false
    return allowed(permission) || permission === 'media'
  })

  if (!app.isPackaged && process.env.SWITCHBOARD_DEBUG_NET) {
    const started = new Map<number, number>()
    ses.webRequest.onBeforeRequest((d, cb) => {
      started.set(d.id, Date.now())
      cb({})
    })
    const done = (d: { id: number; url: string; error?: string; statusCode?: number }) => {
      const t = Date.now() - (started.get(d.id) ?? Date.now())
      started.delete(d.id)
      if (t > 1500 || d.error) console.log(`[net ${platform}] ${t}ms ${d.error ?? d.statusCode} ${d.url.slice(0, 110)}`)
    }
    ses.webRequest.onCompleted(done)
    ses.webRequest.onErrorOccurred(done)
  }

  // Device pickers (USB, serial, HID, Bluetooth) are never needed here.
  ses.setDevicePermissionHandler(() => false)
}

/** Signs an account out by wiping its storage, keeping the account entry. */
export async function clearPartition(accountId: string): Promise<void> {
  const ses = session.fromPartition(partitionFor(accountId))
  await ses.clearStorageData()
  await ses.clearCache()
  await ses.clearAuthCache().catch(() => undefined)
  await ses.clearHostResolverCache().catch(() => undefined)
  ses.flushStorageData()
}

/** Wipes an account's storage and deletes its folder from disk. */
export async function destroyPartition(accountId: string): Promise<void> {
  const ses = session.fromPartition(partitionFor(accountId))
  const dir = ses.storagePath
  await clearPartition(accountId).catch(() => undefined)
  await removePartitionDir(dir)
}

async function removePartitionDir(dir: string | null): Promise<void> {
  if (!dir) return
  const root = partitionsRoot()
  const resolved = path.resolve(dir)
  // Only ever delete inside our own Partitions folder.
  if (!resolved.startsWith(root + path.sep)) return
  await fs.promises.rm(resolved, { recursive: true, force: true }).catch(() => undefined)
}

/**
 * Deletes partition folders that no longer belong to an account. Chromium can
 * keep files open until quit, so removal is finished here on the next launch.
 */
export async function cleanupOrphanPartitions(accountIds: string[]): Promise<void> {
  const root = partitionsRoot()
  const keep = new Set(accountIds.map((id) => `acct-${id}`))
  let entries: string[] = []
  try {
    entries = await fs.promises.readdir(root)
  } catch {
    return
  }
  await Promise.all(
    entries
      .filter((name) => name.startsWith('acct-') && !keep.has(name))
      .map((name) => removePartitionDir(path.join(root, name)))
  )
}
