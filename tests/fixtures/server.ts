/**
 * Local stand-in for the real platforms during automated tests. Each page:
 *  - sets a long-lived cookie (like a real "stay signed in" session cookie),
 *  - keeps a value in localStorage (like WhatsApp/Telegram Web session data),
 *  - shows both, so the tests can prove isolation and persistence.
 */
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import type { AddressInfo } from 'node:net'

const COLORS: Record<string, string> = {
  whatsapp: '#1f9d55',
  telegram: '#2a8bd6',
  linkedin: '#1d5fa8',
  x: '#444',
  instagram: '#c2336b'
}

function page(platform: string, sid: string): string {
  const color = COLORS[platform] ?? '#666'
  const chats = ['Design team', 'Priya', 'Campaign ops', 'Rahul', 'Streamer leads', 'Finance']
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fixture ${platform}</title>
<link rel="icon" href="/icon/${platform}.svg">
<style>
  body{margin:0;font:14px system-ui,sans-serif;background:#0f1419;color:#d7dde3;display:flex;height:100vh}
  aside{width:300px;border-right:1px solid #222b33;background:#111a21}
  aside h2{margin:0;padding:18px;font-size:15px;color:${color}}
  .chat{padding:12px 18px;border-bottom:1px solid #1b242c;display:flex;gap:10px;align-items:center}
  .av{width:34px;height:34px;border-radius:50%;background:${color};opacity:.7}
  main{flex:1;display:flex;flex-direction:column}
  header{padding:16px 22px;border-bottom:1px solid #222b33;font-weight:600}
  .msgs{flex:1;padding:22px;display:flex;flex-direction:column;gap:10px}
  .m{max-width:60%;padding:9px 12px;border-radius:10px;background:#1c262f}
  .m.me{align-self:flex-end;background:${color}33}
  code{color:#9fb3c8}
</style></head><body>
<aside><h2>Fixture ${platform}</h2>${chats.map((c) => `<div class="chat"><span class="av"></span>${c}</div>`).join('')}</aside>
<main><header>Session check</header><div class="msgs">
  <div class="m">cookie sid: <code id="sid">${sid}</code></div>
  <div class="m">localStorage: <code id="ls"></code></div>
  <div class="m me">This page stands in for ${platform} during automated tests.</div>
</div></main>
<script>
  if (!localStorage.getItem('lsid')) localStorage.setItem('lsid', Math.random().toString(36).slice(2, 10));
  document.getElementById('ls').textContent = localStorage.getItem('lsid');
</script>
</body></html>`
}

export interface FixtureServer {
  url: (path: string) => string
  close: () => Promise<void>
  /** A port that refuses connections, for load-failure tests. */
  deadUrl: string
  /** Stand-in for Dodo's licence API. */
  licenseApi: string
  /** Marks a key as refunded: validate starts answering valid:false. */
  revoke: (key: string) => void
  licenseCalls: Array<{ path: string; body: Record<string, unknown> }>
}

/** Keys the fake licence API knows about. */
export const TEST_KEYS = {
  good: 'TEST-PRO-KEY-0001',
  full: 'TEST-FULL-KEY-0002',
  refunded: 'TEST-REFUND-KEY-03'
}

export async function startFixtureServer(): Promise<FixtureServer> {
  const revoked = new Set<string>()
  const licenseCalls: FixtureServer['licenseCalls'] = []
  let instance = 0
  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (req.method === 'POST' && url.pathname.startsWith('/licenses/')) {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        let body: Record<string, unknown> = {}
        try {
          body = JSON.parse(raw)
        } catch {
          return json(res, 422, { code: 'INVALID' })
        }
        licenseCalls.push({ path: url.pathname, body })
        const key = String(body.license_key ?? '')
        if (url.pathname === '/licenses/activate') {
          if (key === TEST_KEYS.good) {
            instance += 1
            return json(res, 201, {
              id: `lki_test_${instance}`,
              business_id: 'biz_test',
              name: body.name,
              license_key_id: 'lic_test',
              created_at: new Date().toISOString(),
              product: { product_id: 'pdt_test', name: 'Switchboard Pro' },
              customer: { customer_id: 'cus_test', name: 'Test Buyer', email: 'buyer@example.com' }
            })
          }
          if (key === TEST_KEYS.full) return json(res, 422, { code: 'LIMIT' })
          if (key === TEST_KEYS.refunded) return json(res, 403, { code: 'INACTIVE' })
          return json(res, 404, { code: 'NOT_FOUND' })
        }
        if (url.pathname === '/licenses/validate') return json(res, 200, { valid: key === TEST_KEYS.good && !revoked.has(key) })
        if (url.pathname === '/licenses/deactivate') return json(res, 200, {})
        return json(res, 404, { code: 'NOT_FOUND' })
      })
      return
    }
    const icon = /^\/icon\/(\w+)\.svg$/.exec(url.pathname)
    if (icon) {
      res.writeHead(200, { 'content-type': 'image/svg+xml' })
      res.end(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${COLORS[icon[1]] ?? '#888'}"/><circle cx="16" cy="16" r="7" fill="#fff"/></svg>`
      )
      return
    }
    const app = /^\/app\/(\w+)/.exec(url.pathname)
    if (app) {
      const cookie = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie ?? '')
      const sid = cookie ? cookie[1] : randomBytes(6).toString('hex')
      const headers: Record<string, string | string[]> = { 'content-type': 'text/html; charset=utf-8' }
      if (!cookie) headers['set-cookie'] = `sid=${sid}; Max-Age=31536000; Path=/; SameSite=Lax`
      res.writeHead(200, headers)
      res.end(page(app[1], sid))
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port

  // Grab a free port and release it, so connections to it are refused.
  const dead = http.createServer()
  await new Promise<void>((resolve) => dead.listen(0, '127.0.0.1', resolve))
  const deadPort = (dead.address() as AddressInfo).port
  await new Promise<void>((resolve) => dead.close(() => resolve()))

  return {
    url: (path) => `http://127.0.0.1:${port}${path}`,
    deadUrl: `http://127.0.0.1:${deadPort}/app/x`,
    licenseApi: `http://127.0.0.1:${port}`,
    revoke: (key) => revoked.add(key),
    licenseCalls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
