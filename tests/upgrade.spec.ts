/**
 * Upgrade test: accounts created by an older Switchboard build must still be
 * signed in after updating. Point OLD_ROOT at an older project checkout that
 * has been built (npm run build), then run:
 *   OLD_ROOT=/path/to/old/switchboard npx playwright test tests/upgrade.spec.ts
 */
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startFixtureServer, type FixtureServer } from './fixtures/server'

const NEW_ROOT = path.resolve(__dirname, '..')
const OLD_ROOT = process.env.OLD_ROOT
const electronPath = require('electron') as unknown as string

test.skip(!OLD_ROOT, 'set OLD_ROOT to run the upgrade test')

let fixtures: FixtureServer

async function launch(root: string, userData: string): Promise<ElectronApplication> {
  const overrides: Record<string, string> = {}
  for (const p of ['whatsapp', 'telegram', 'linkedin', 'instagram', 'discord']) overrides[p] = fixtures.url(`/app/${p}`)
  return electron.launch({
    executablePath: electronPath,
    args: ['--no-sandbox', root],
    env: {
      ...process.env,
      SWITCHBOARD_TEST: '1',
      SWITCHBOARD_USER_DATA: userData,
      SWITCHBOARD_HOME_OVERRIDES: JSON.stringify(overrides),
      SWITCHBOARD_LICENSE_API: fixtures.licenseApi
    } as Record<string, string>
  })
}

const ctl = 'globalThis.__switchboard'
async function readSid(app: ElectronApplication, id: string): Promise<string> {
  return app.evaluate((_e, id) => (globalThis as any).__switchboard.views.webContentsOf(id).executeJavaScript('document.getElementById("sid").textContent + "|" + localStorage.getItem("lsid")'), id)
}
async function waitReady(app: ElectronApplication, id: string): Promise<void> {
  await expect.poll(() => app.evaluate((_e, id) => (globalThis as any).__switchboard.getRuntime()[id]?.status, id), { timeout: 20000 }).toBe('ready')
}
async function quit(app: ElectronApplication): Promise<void> {
  const proc = app.process()
  const exited = new Promise<void>((r) => proc.once('exit', () => r()))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => undefined)
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15000))])
}

test('accounts signed in with the old version stay signed in after the update', async () => {
  void ctl
  fixtures = await startFixtureServer()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'switchboard-upgrade-'))

  // 1. Old version: create accounts and "sign in" (sessions get cookies + local storage).
  const oldApp = await launch(OLD_ROOT as string, userData)
  await new Promise((r) => setTimeout(r, 1500))
  const created: Array<{ id: string; name: string }> = []
  for (const [platform, name] of [
    ['whatsapp', 'Matt'],
    ['whatsapp', 'ABHISHEK'],
    ['telegram', 'octo media'],
    ['linkedin', 'Abhi'],
    ['instagram', 'Octo Media']
  ]) {
    const acc = await oldApp.evaluate((_e, [p, n]) => (globalThis as any).__switchboard.addAccount(p, n), [platform, name])
    created.push({ id: acc.id, name })
    await waitReady(oldApp, acc.id)
  }
  const before: Record<string, string> = {}
  for (const c of created) before[c.id] = await readSid(oldApp, c.id)
  const activeBefore = await oldApp.evaluate(() => (globalThis as any).__switchboard.store.activeAccountId)
  await quit(oldApp)

  // 2. New version on the same data folder.
  const newApp = await launch(NEW_ROOT, userData)
  await new Promise((r) => setTimeout(r, 1500))
  const names = await newApp.evaluate(() => (globalThis as any).__switchboard.store.accounts.map((a: { name: string }) => a.name))
  expect(names).toEqual(created.map((c) => c.name))
  expect(await newApp.evaluate(() => (globalThis as any).__switchboard.store.activeAccountId)).toBe(activeBefore)
  for (const c of created) {
    await waitReady(newApp, c.id)
    expect(await readSid(newApp, c.id)).toBe(before[c.id])
  }

  // 3. The licence is now required, but only to ADD accounts. Every account that
  //    existed before the update is still listed, still signed in (checked above)
  //    and still opens, so updating never locks anyone out of a login.
  expect(await newApp.evaluate(() => (globalThis as any).__switchboard.store.state.license.required)).toBe(true)
  expect(await newApp.evaluate(() => (globalThis as any).__switchboard.license.isActive())).toBe(false)
  for (const c of created) {
    await newApp.evaluate((_e, id) => (globalThis as any).__switchboard.activate(id), c.id)
    expect(await readSid(newApp, c.id)).toBe(before[c.id])
  }

  // 4. Adding a NEW account without a key is refused, and nothing else changes.
  const refused = await newApp
    .evaluate(() => (globalThis as any).__switchboard.addAccount('discord', 'Octo Discord'))
    .then(() => 'added', (e: Error) => e.message)
  expect(refused).toContain('NEEDS_LICENSE')
  expect(await newApp.evaluate(() => (globalThis as any).__switchboard.store.accounts.length)).toBe(created.length)
  console.log(`upgrade kept ${created.length}/${created.length} sessions and all of them still open; new accounts need a key`)
  await quit(newApp)
  await fixtures.close()
})
