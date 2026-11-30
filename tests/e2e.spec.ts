/**
 * End-to-end tests: drives the real Electron app against local fixture pages.
 * Run with:  xvfb-run -s "-screen 0 1440x920x24" npx playwright test   (Linux)
 *       or:  npx playwright test                                       (macOS)
 */
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TEST_KEYS, startFixtureServer, type FixtureServer } from './fixtures/server'

const ROOT = path.resolve(__dirname, '..')
const SHOTS = path.join(ROOT, 'test-results', 'screens')
const electronPath = require('electron') as unknown as string

let fixtures: FixtureServer
let userData: string
let app: ElectronApplication
let ui: Page

// Shared between steps
const ids: Record<string, string> = {}
const remembered: Record<string, string> = {}

async function launch(): Promise<void> {
  const overrides = {
    whatsapp: fixtures.url('/app/whatsapp'),
    telegram: fixtures.url('/app/telegram'),
    linkedin: fixtures.url('/app/linkedin'),
    instagram: fixtures.url('/app/instagram'),
    discord: fixtures.url('/app/discord'),
    x: fixtures.deadUrl
  }
  app = await electron.launch({
    executablePath: electronPath,
    args: ['--no-sandbox', ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      SWITCHBOARD_TEST: '1',
      SWITCHBOARD_USER_DATA: userData,
      SWITCHBOARD_HOME_OVERRIDES: JSON.stringify(overrides),
      SWITCHBOARD_LICENSE_API: fixtures.licenseApi,
      SWITCHBOARD_REQUIRE_LICENSE: '1',
      SWITCHBOARD_QUIET_MS: '0'
    } as Record<string, string>
  })
  ui = await waitForUi()
  await ui.waitForSelector('.app')
  // Record what would open in the default browser instead of launching one.
  await app.evaluate(({ shell }) => {
    const g = globalThis as Record<string, unknown>
    g.__opened = []
    shell.openExternal = async (url: string) => {
      ;(g.__opened as string[]).push(url)
    }
  })
}

async function waitForUi(): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    const page = app.windows().find((p) => p.url().includes('/out/renderer/index.html'))
    if (page) return page
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('UI window not found')
}

async function quit(): Promise<void> {
  const proc = app.process()
  const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => undefined)
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15000))])
}

function shot(name: string): void {
  fs.mkdirSync(SHOTS, { recursive: true })
  try {
    // Whole display, so the native account views are included.
    execFileSync('import', ['-window', 'root', path.join(SHOTS, `${name}.png`)])
  } catch {
    /* screenshots are best-effort (macOS runs skip this) */
  }
}

/** Run JavaScript inside an account's page. */
function inAccount<T>(id: string, js: string): Promise<T> {
  return app.evaluate(
    async (_e, { id, js }) => {
      const ctl = (globalThis as Record<string, any>).__switchboard
      return ctl.views.webContentsOf(id).executeJavaScript(js)
    },
    { id, js }
  ) as Promise<T>
}

function views(): Promise<Array<{ id: string; visible: boolean; url: string; bounds: { x: number; y: number; width: number; height: number } }>> {
  return app.evaluate(() => (globalThis as Record<string, any>).__switchboard.views.debugInfo())
}

function runtime(id: string): Promise<{ status: string; unread: number; favicon: string | null }> {
  return app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.getRuntime()[id], id)
}

async function activeId(): Promise<string | null> {
  return app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.activeAccountId)
}

async function sendCommand(cmd: unknown): Promise<void> {
  await app.evaluate((_e, cmd) => (globalThis as Record<string, any>).__switchboard.sendCommand(cmd), cmd)
}

async function addViaUi(platform: string, name: string): Promise<string> {
  const before = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.map((a: { id: string }) => a.id))
  const empty = await ui.locator(`.platform-card[data-platform="${platform}"]`).count()
  if (empty) await ui.click(`.platform-card[data-platform="${platform}"]`)
  else await ui.click('.add-btn')
  await ui.waitForSelector('.modal')
  await ui.click(`.pick[data-platform="${platform}"]`)
  await ui.fill('#acct-name', name)
  await ui.click('[data-testid="add-submit"]')
  await ui.waitForSelector('.modal', { state: 'detached' })
  const after: string[] = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.map((a: { id: string }) => a.id))
  const id = after.find((x) => !before.includes(x))
  if (!id) throw new Error('account not created')
  return id
}

async function waitVisible(id: string): Promise<void> {
  await expect.poll(async () => (await views()).find((v) => v.id === id)?.visible, { timeout: 15000 }).toBe(true)
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  fixtures = await startFixtureServer()
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'switchboard-test-'))
  fs.rmSync(SHOTS, { recursive: true, force: true })
  await launch()
})

test.afterAll(async () => {
  await quit().catch(() => undefined)
  await fixtures.close()
})

test('first launch shows the welcome screen', async () => {
  await expect(ui.locator('.empty h1')).toHaveText('All your conversations, one window')
  await expect(ui.locator('.platform-card')).toHaveCount(18)
  await expect(ui.locator('.welcome-group h5')).toHaveText(['Messaging', 'Social', 'Creators & streaming', 'Work & email'])
  await ui.waitForTimeout(300)
  shot('01-welcome')
})

test('without a licence the app asks for one before any account is added', async () => {
  await expect(ui.locator('[data-testid="plan-chip"]')).toContainText('1 month free, then $20 lifetime')
  await ui.click('.add-btn')
  await expect(ui.locator('.modal h3')).toHaveText('Start your 30 days free')
  await ui.waitForTimeout(250)
  shot('09-licence')

  // "Start free month" opens the website in the browser.
  await ui.click('[data-testid="buy-pro"]')
  await expect.poll(() => app.evaluate(() => (globalThis as Record<string, any>).__opened)).toContain('https://multiaccount.space/buy')

  // The main process refuses even if the UI is bypassed.
  const refused = await ui.evaluate(() => window.switchboard.addAccount('whatsapp', 'Sneaky').then(() => 'added', (e: Error) => e.message))
  expect(refused).toContain('NEEDS_LICENSE')

  for (const [key, message] of [
    ['not a key!', 'doesn’t look like a licence key'],
    ['WRONG-KEY-123456', 'couldn’t find that key'],
    [TEST_KEYS.full, 'already in use on 3 computers'],
    [TEST_KEYS.refunded, 'isn’t active']
  ]) {
    await ui.fill('#license-key', key)
    await ui.click('[data-testid="activate-key"]')
    await expect(ui.locator('.key-form .form-error')).toContainText(message)
  }

  await ui.fill('#license-key', ` ${TEST_KEYS.good} `)
  await ui.click('[data-testid="activate-key"]')
  await expect(ui.locator('.modal h3')).toHaveText('Switchboard is ready')
  await ui.click('[data-testid="license-done"]')
  await ui.waitForSelector('.modal', { state: 'detached' })
  await expect(ui.locator('[data-testid="plan-chip"]')).toHaveCount(0)
  const activation = fixtures.licenseCalls.find((c) => c.path === '/licenses/activate' && c.body.license_key === TEST_KEYS.good)
  expect(activation?.body.name).toBeTruthy()
})

test('with a licence, any number of accounts can be added', async () => {
  ids.waMatt = await addViaUi('whatsapp', 'Matt')
  await waitVisible(ids.waMatt)
  ids.waAbhi = await addViaUi('whatsapp', 'ABHISHEK')
  await waitVisible(ids.waAbhi)
  ids.tg = await addViaUi('telegram', 'Abhishek')
  await waitVisible(ids.tg)
  ids.li = await addViaUi('linkedin', 'Abhi')
  await waitVisible(ids.li)
  ids.ig = await addViaUi('instagram', 'Octo Media')
  await waitVisible(ids.ig)

  await expect(ui.locator('.account .account-name strong')).toHaveText(['Matt', 'ABHISHEK', 'Abhishek', 'Abhi', 'Octo Media'])
  await expect(ui.locator('.group-head span')).toHaveText(['WhatsApp', 'Telegram', 'LinkedIn', 'Instagram'])

  // Only the active account's view is visible.
  const v = await views()
  expect(v.filter((x) => x.visible).map((x) => x.id)).toEqual([ids.ig])
})

test('every account has an isolated session (cookies + localStorage)', async () => {
  const sidMatt = await inAccount<string>(ids.waMatt, 'document.getElementById("sid").textContent')
  const sidAbhi = await inAccount<string>(ids.waAbhi, 'document.getElementById("sid").textContent')
  const lsMatt = await inAccount<string>(ids.waMatt, 'localStorage.getItem("lsid")')
  const lsAbhi = await inAccount<string>(ids.waAbhi, 'localStorage.getItem("lsid")')
  expect(sidMatt).toBeTruthy()
  expect(sidMatt).not.toBe(sidAbhi)
  expect(lsMatt).not.toBe(lsAbhi)

  // Same site, same cookie name, two separate cookie jars on disk.
  const jars = await app.evaluate(async ({ session }, list: string[]) => {
    const out: Record<string, string[]> = {}
    for (const id of list) {
      const cookies = await session.fromPartition(`persist:acct-${id}`).cookies.get({ name: 'sid' })
      out[id] = cookies.map((c) => c.value)
    }
    return out
  }, [ids.waMatt, ids.waAbhi])
  expect(jars[ids.waMatt]).toEqual([sidMatt])
  expect(jars[ids.waAbhi]).toEqual([sidAbhi])

  remembered.sidMatt = sidMatt
  remembered.lsMatt = lsMatt
  remembered.sidAbhi = sidAbhi
})

test('sites see a normal Chrome browser, not Electron', async () => {
  const ua = await inAccount<string>(ids.waMatt, 'navigator.userAgent')
  expect(ua).toContain('Chrome/')
  expect(ua).not.toMatch(/Electron|switchboard/i)
  const brands = await inAccount<string>(ids.waMatt, 'JSON.stringify(navigator.userAgentData && navigator.userAgentData.brands)')
  console.log('UA:', ua, 'brands:', brands)
})

test('switching accounts is instant and the view fills the content area', async () => {
  const timings: number[] = []
  for (const id of [ids.waMatt, ids.tg, ids.waAbhi, ids.li, ids.waMatt]) {
    const ms = await app.evaluate((_e, id) => {
      const t = performance.now()
      ;(globalThis as Record<string, any>).__switchboard.activate(id)
      return performance.now() - t
    }, id)
    timings.push(ms)
    const visible = (await views()).filter((v) => v.visible).map((v) => v.id)
    expect(visible).toEqual([id])
  }
  console.log('switch times (ms):', timings.map((t) => t.toFixed(2)).join(', '))
  expect(Math.max(...timings)).toBeLessThan(50)

  await expect(ui.locator('.account.active strong')).toHaveText('Matt')
  const host = await ui.locator('[data-testid="view-host"]').boundingBox()
  const active = (await views()).find((v) => v.id === ids.waMatt)!
  expect(Math.abs(active.bounds.x - host!.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(active.bounds.y - host!.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(active.bounds.width - host!.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(active.bounds.height - host!.height)).toBeLessThanOrEqual(1)
  await ui.waitForTimeout(300)
  shot('02-workspace')
})

test('site icon is picked up and shown in the sidebar', async () => {
  await expect.poll(async () => (await runtime(ids.waMatt)).favicon?.slice(0, 22), { timeout: 10000 }).toBe('data:image/svg+xml;bas')
  await expect(ui.locator(`.account[data-account-id="${ids.waMatt}"] .picon.fav img`)).toHaveCount(1)
})

test('unread counts from page titles appear as badges', async () => {
  await inAccount(ids.waAbhi, 'document.title = "(3) WhatsApp"')
  await expect(ui.locator(`.account[data-account-id="${ids.waAbhi}"] .account-name ~ .badge`)).toHaveText('3')
  await inAccount(ids.tg, 'document.title = "(12) Telegram"')
  await expect(ui.locator(`.account[data-account-id="${ids.tg}"] .account-name ~ .badge`)).toHaveText('12')
})

test('Discord accounts work like the others, with their own session', async () => {
  ids.dc = await addViaUi('discord', 'Octo Discord')
  await waitVisible(ids.dc)
  await expect(ui.locator('.group-head span')).toHaveText(['WhatsApp', 'Telegram', 'Discord', 'LinkedIn', 'Instagram'])
  const sid = await inAccount<string>(ids.dc, 'document.getElementById("sid").textContent')
  expect([remembered.sidMatt, remembered.sidAbhi]).not.toContain(sid)
  // Gmail-style counts with thousands separators
  await inAccount(ids.dc, 'document.title = "Inbox (1,204) - Discord"')
  await expect(ui.locator(`.account[data-account-id="${ids.dc}"] .account-name ~ .badge`)).toHaveText('99+')
  await expect.poll(() => runtime(ids.dc).then((r) => r.unread)).toBe(1204)
  await inAccount(ids.dc, 'document.title = "Discord"')
})

test('websites run untouched: no built-in browser function is replaced', async () => {
  // Anti-bot checks (the "verify you are human" kind) look for pages whose
  // built-in functions were swapped out. Switchboard must never do that, on any
  // site. (Notification permission is not checked here: test pages run on a
  // local address, and permissions are only ever granted to a service's real domain.)
  for (const id of [ids.waAbhi, ids.dc, ids.tg]) {
    const probe = await inAccount<Record<string, boolean>>(
      id,
      `({
        notification: /\[native code\]/.test(Function.prototype.toString.call(window.Notification)),
        swShow: /\[native code\]/.test(Function.prototype.toString.call(ServiceWorkerRegistration.prototype.showNotification)),
        swGet: /\[native code\]/.test(Function.prototype.toString.call(ServiceWorkerRegistration.prototype.getNotifications))
      })`
    )
    expect(probe).toEqual({ notification: true, swShow: true, swGet: true })
  }
})

test('a rising unread count notifies, labelled with the account; clicking opens it', async () => {
  const logLen = () => app.evaluate(() => (globalThis as Record<string, any>).__switchboard.notifier.log.length) as Promise<number>
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.ig)

  // Start from zero, then let the count rise. Bursts within 4s collapse, so poll past that.
  await inAccount(ids.waAbhi, 'document.title = "WhatsApp"')
  await inAccount(ids.waAbhi, 'document.title = "(42) WhatsApp"')
  await expect
    .poll(() => app.evaluate(() => (globalThis as Record<string, any>).__switchboard.notifier.log.at(-1)), { timeout: 9000 })
    .toMatchObject({ accountId: ids.waAbhi, title: 'ABHISHEK · WhatsApp', body: '42 new messages' })

  // Simulate the user clicking the native notification.
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.notifier.hooks.onClick(id, ''), ids.waAbhi)
  expect(await activeId()).toBe(ids.waAbhi)

  // Muted accounts stay quiet.
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.setMuted(id, true), ids.waMatt)
  const before = await logLen()
  await inAccount(ids.waMatt, 'document.title = "(5) WhatsApp"')
  await ui.waitForTimeout(300)
  expect(await logLen()).toBe(before)
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.setMuted(id, false), ids.waMatt)

  // A falling count never notifies.
  await inAccount(ids.waAbhi, 'document.title = "WhatsApp"')
  await inAccount(ids.waMatt, 'document.title = "WhatsApp"')
  await ui.waitForTimeout(300)
  expect(await logLen()).toBe(before)
})

test('a second LinkedIn account can be added, each in its own session', async () => {
  // LinkedIn used to be capped at one; it now works like every other service.
  await ui.click('.add-btn')
  await expect(ui.locator('.pick[data-platform="linkedin"]')).toBeEnabled()
  await ui.waitForTimeout(300)
  shot('08-add-dialog')
  await ui.keyboard.press('Escape')
  await ui.waitForSelector('.modal', { state: 'detached' })

  // Add a second LinkedIn account, confirm it is its own account, then remove
  // it again so the rest of the suite sees the account set it expects.
  const extra = await ui.evaluate(() => window.switchboard.addAccount('linkedin', 'Octo Brand').then((a: { id: string }) => a.id))
  expect(typeof extra).toBe('string')
  expect(extra).not.toEqual(ids.li)
  const sealed = await app.evaluate((_e, id) => {
    const s = (globalThis as Record<string, any>).__switchboard
    return s.store.accounts.filter((a: { platform: string }) => a.platform === 'linkedin').length
  }, extra)
  expect(sealed).toBe(2)
  await ui.evaluate((id) => window.switchboard.removeAccount(id), extra)
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.ig)
})

test('external links open in the default browser', async () => {
  await inAccount(ids.waAbhi, `window.open('https://example.com/outside', '_blank'); true`)
  await expect.poll(() => app.evaluate(() => (globalThis as Record<string, any>).__opened)).toContain('https://example.com/outside')
})

test('a site that fails to load shows a fallback with "Open in browser"', async () => {
  ids.x = await addViaUi('x', 'Octo X')
  await expect(ui.locator('.panel h2')).toHaveText('The site isn’t responding', { timeout: 15000 })
  await expect(ui.locator(`.account[data-account-id="${ids.x}"] small.warn`)).toHaveText('Couldn’t load')
  expect((await views()).find((v) => v.id === ids.x)?.visible).toBe(false)
  await ui.waitForTimeout(300)
  shot('03-load-failure')
  await ui.locator('.panel').getByRole('button', { name: 'Open in browser' }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as Record<string, any>).__opened)).toContain(fixtures.deadUrl)
})

test('dialogs hide the live view and restore it on close', async () => {
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.tg)
  await waitVisible(ids.tg)
  await sendCommand({ type: 'open-settings' })
  await ui.waitForSelector('.modal')
  expect((await views()).some((v) => v.visible)).toBe(false)
  await expect(ui.locator('.snapshot')).toHaveCount(1)
  await ui.waitForTimeout(300)
  shot('04-settings')
  await ui.keyboard.press('Escape')
  await waitVisible(ids.tg)
  await expect(ui.locator('.snapshot')).toHaveCount(0)
})

test('rename and reorder accounts', async () => {
  await sendCommand({ type: 'rename-account', id: ids.waAbhi })
  await ui.waitForSelector('#rename')
  await ui.fill('#rename', 'Abhishek Work')
  await ui.keyboard.press('Enter')
  await ui.waitForSelector('.modal', { state: 'detached' })
  await expect(ui.locator(`.account[data-account-id="${ids.waAbhi}"] strong`)).toHaveText('Abhishek Work')

  await ui.evaluate((id) => window.switchboard.moveAccount(id, -1), ids.waAbhi)
  await expect(ui.locator('.group').first().locator('.account strong')).toHaveText(['Abhishek Work', 'Matt'])
})

test('quick switcher finds and opens an account', async () => {
  await sendCommand({ type: 'quick-switch' })
  await ui.waitForSelector('.switcher input')
  await ui.keyboard.type('insta')
  await expect(ui.locator('.switch-row')).toHaveCount(1)
  await ui.waitForTimeout(250)
  shot('05-quick-switch')
  await ui.keyboard.press('Enter')
  await ui.waitForSelector('.switcher', { state: 'detached' })
  expect(await activeId()).toBe(ids.ig)
  await waitVisible(ids.ig)
})

test('collapsed sidebar keeps the view aligned', async () => {
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.waMatt)
  await ui.click('.toolbar .icon-btn[aria-label="Hide sidebar"]')
  await expect(ui.locator('.app.collapsed')).toHaveCount(1)
  await ui.waitForTimeout(400)
  const host = await ui.locator('[data-testid="view-host"]').boundingBox()
  const active = (await views()).find((v) => v.id === ids.waMatt)!
  expect(Math.abs(active.bounds.x - host!.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(active.bounds.width - host!.width)).toBeLessThanOrEqual(1)
  shot('06-collapsed')
  await ui.click('.toolbar .icon-btn[aria-label="Show sidebar"]')
  await expect(ui.locator('.app.collapsed')).toHaveCount(0)
})

test('light theme', async () => {
  await ui.evaluate(async () => {
    const s = (await window.switchboard.getSnapshot()).state.settings
    await window.switchboard.updateSettings({ ...s, theme: 'light' })
  })
  await ui.waitForTimeout(500)
  shot('07-light')
  await ui.evaluate(async () => {
    const s = (await window.switchboard.getSnapshot()).state.settings
    await window.switchboard.updateSettings({ ...s, theme: 'dark' })
  })
})

test('removing an account deletes its session', async () => {
  await sendCommand({ type: 'remove-account', id: ids.x })
  await ui.click('[data-testid="confirm-danger"]')
  await ui.waitForSelector('.modal', { state: 'detached' })
  await expect(ui.locator(`.account[data-account-id="${ids.x}"]`)).toHaveCount(0)
  const remaining = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.length)
  expect(remaining).toBe(6)
})

test('a crashed page recovers by itself once, then offers a Reload button', async () => {
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.ig)
  await waitVisible(ids.ig)
  const crash = () => app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.views.webContentsOf(id).forcefullyCrashRenderer(), ids.ig)
  await crash()
  await expect.poll(() => runtime(ids.ig).then((r) => r?.status), { timeout: 15000 }).toBe('loading')
  await expect.poll(() => runtime(ids.ig).then((r) => r?.status), { timeout: 15000 }).toBe('ready')
  await waitVisible(ids.ig)
  await crash()
  await expect(ui.locator('.panel h2')).toHaveText('Instagram stopped working', { timeout: 15000 })
  await ui.locator('.panel').getByRole('button', { name: 'Reload' }).click()
  await expect.poll(() => runtime(ids.ig).then((r) => r?.status), { timeout: 15000 }).toBe('ready')
  await waitVisible(ids.ig)
})

test('IPC from a website is rejected', async () => {
  // A page cannot reach the UI-only API even if it tried to forge a call.
  const hasApi = await inAccount<boolean>(ids.waMatt, 'typeof window.switchboard !== "undefined" || typeof require !== "undefined"')
  expect(hasApi).toBe(false)
})

test('sessions, names, order and active account survive a restart', async () => {
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.li)
  await ui.waitForTimeout(400)
  await quit()

  // The removed account's folder must be gone after relaunch.
  await launch()
  await expect(ui.locator('.account strong')).toHaveText(['Abhishek Work', 'Matt', 'Abhishek', 'Octo Discord', 'Abhi', 'Octo Media'])
  expect(await activeId()).toBe(ids.li)
  await waitVisible(ids.li)
  await expect.poll(async () => (await views()).length, { timeout: 15000 }).toBe(6)
  await expect.poll(() => runtime(ids.waMatt).then((r) => r?.status), { timeout: 15000 }).toBe('ready')

  expect(await inAccount<string>(ids.waMatt, 'document.getElementById("sid").textContent')).toBe(remembered.sidMatt)
  expect(await inAccount<string>(ids.waMatt, 'localStorage.getItem("lsid")')).toBe(remembered.lsMatt)
  expect(await inAccount<string>(ids.waAbhi, 'document.getElementById("sid").textContent')).toBe(remembered.sidAbhi)

  const partitions = fs.readdirSync(path.join(userData, 'Partitions'))
  expect(partitions).not.toContain(`acct-${ids.x}`)
  expect(partitions).toContain(`acct-${ids.waMatt}`)

  // Nothing secret in the state file: names, settings and the licence key only.
  const stateFile = fs.readFileSync(path.join(userData, 'switchboard-state.json'), 'utf8')
  expect(stateFile).not.toContain(remembered.sidMatt)
  expect(stateFile).not.toMatch(/password|token/i)

  // The licence survived the restart.
  await expect(ui.locator('[data-testid="plan-chip"]')).toHaveCount(0)
})

test('log out clears one account and leaves the others signed in', async () => {
  await app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.activate(id), ids.waMatt)
  await sendCommand({ type: 'logout-account', id: ids.waMatt })
  await ui.click('[data-testid="confirm-danger"]')
  await ui.waitForSelector('.modal', { state: 'detached' })
  await expect.poll(() => runtime(ids.waMatt).then((r) => r?.status), { timeout: 15000 }).toBe('ready')
  const fresh = await inAccount<string>(ids.waMatt, 'document.getElementById("sid").textContent')
  expect(fresh).not.toBe(remembered.sidMatt)
  expect(await inAccount<string>(ids.waAbhi, 'document.getElementById("sid").textContent')).toBe(remembered.sidAbhi)
})

test('a refunded key locks new accounts but never removes the ones already there', async () => {
  const before = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.length)
  fixtures.revoke(TEST_KEYS.good)
  await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.license.revalidate(true))
  await expect(ui.locator('[data-testid="plan-chip"]')).toContainText('1 month free, then $20 lifetime')
  // Every existing account is still there and usable.
  const after = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.length)
  expect(after).toBe(before)
  await waitVisible(ids.waMatt)
  // ...but a new one needs a licence again.
  await ui.click('.add-btn')
  await expect(ui.locator('.modal h3')).toHaveText('Start your 30 days free')
  await ui.keyboard.press('Escape')
  await ui.waitForSelector('.modal', { state: 'detached' })
})

test('offline licence checks never lock anyone out', async () => {
  // Activate again, then point the licence API at a dead port and force a re-check.
  await app.evaluate((_e, key) => (globalThis as Record<string, any>).__switchboard.store.update((d: any) => {
    d.license = { key, instanceId: 'lki_x', email: null, activatedAt: Date.now(), lastValidatedAt: 0 }
  }), 'OFFLINE-KEY-12345')
  await app.evaluate((_e, dead) => { (globalThis as Record<string, any>).__switchboard.license.api = dead }, fixtures.deadUrl.replace('/app/x', ''))
  await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.license.revalidate(true))
  await expect(ui.locator('[data-testid="plan-chip"]')).toHaveCount(0)
})

test('removing the licence frees this computer and keeps every account', async () => {
  const before = await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.length)
  await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.license.remove())
  await expect(ui.locator('[data-testid="plan-chip"]')).toContainText('1 month free')
  expect(await app.evaluate(() => (globalThis as Record<string, any>).__switchboard.store.accounts.length)).toBe(before)
})
