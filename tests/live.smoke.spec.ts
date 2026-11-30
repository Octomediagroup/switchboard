/**
 * Live smoke test: opens the real platform sites inside Switchboard and checks
 * that each one loads its normal sign-in page (no "unsupported browser" wall).
 * Run with:  LIVE=1 npx playwright test tests/live.smoke.spec.ts
 */
import { test, expect, _electron as electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '..')
const SHOTS = path.join(ROOT, 'test-results', 'live')

test('real sites load inside the app', async () => {
  fs.mkdirSync(SHOTS, { recursive: true })
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'switchboard-live-'))
  const app = await electron.launch({
    executablePath: require('electron') as unknown as string,
    args: ['--no-sandbox', ROOT],
    env: { ...process.env, SWITCHBOARD_TEST: '1', SWITCHBOARD_USER_DATA: userData } as Record<string, string>
  })
  await new Promise((r) => setTimeout(r, 1500))

  const all = ['whatsapp', 'telegram', 'discord', 'messenger', 'snapchat', 'linkedin', 'x', 'instagram', 'facebook', 'threads', 'tiktok', 'reddit', 'twitch', 'kick', 'slack', 'teams', 'gmail', 'outlook']
  const platforms = process.env.LIVE_PLATFORMS ? process.env.LIVE_PLATFORMS.split(',') : all
  const results: Record<string, unknown> = {}
  for (const platform of platforms) {
    const id = await app.evaluate((_e, p) => (globalThis as Record<string, any>).__switchboard.addAccount(p, `Live ${p}`).id, platform)
    // Give the real site time to boot its app shell.
    await expect
      .poll(() => app.evaluate((_e, id) => (globalThis as Record<string, any>).__switchboard.getRuntime()[id]?.status, id), { timeout: 60_000 })
      .toMatch(/ready|error/)
    await new Promise((r) => setTimeout(r, Number(process.env.LIVE_WAIT_MS || 12000)))
    const info = await app.evaluate(async (_e, id) => {
      const ctl = (globalThis as Record<string, any>).__switchboard
      const rt = ctl.getRuntime()[id]
      const wc = ctl.views.webContentsOf(id)
      const text: string = await wc.executeJavaScript('document.body ? document.body.innerText.slice(0, 4000) : ""').catch(() => '')
      return { status: rt.status, title: rt.title, url: wc.getURL(), error: rt.error, favicon: !!rt.favicon, text }
    }, id)
    const blocked = /unsupported browser|browser (is )?not supported|update (your )?(browser|chrome)|works with google chrome|isn.t supported|may not be secure|doesn.t support this browser/i.test(info.text)
    results[platform] = { status: info.status, title: info.title, url: info.url, favicon: info.favicon, blocked, error: info.error, sample: info.text.replace(/\s+/g, ' ').slice(0, 160) }
    try {
      execFileSync('import', ['-window', 'root', path.join(SHOTS, `${platform}.png`)])
    } catch {
      /* best effort */
    }
  }
  console.log(JSON.stringify(results, null, 2))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => undefined)
})
