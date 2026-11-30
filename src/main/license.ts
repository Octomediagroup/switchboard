import os from 'node:os'
import { app, net } from 'electron'
import { LICENSE_API, type ActivateResult } from '@shared/license'
import type { Store } from './store'

const DAY = 24 * 60 * 60 * 1000
const KEY_RE = /^[A-Za-z0-9-]{8,128}$/

/**
 * Licences are sold through Dodo Payments, which emails the buyer a key.
 * The app talks only to Dodo's public licence endpoints (activate / validate /
 * deactivate), which need no secret, so there is no server of our own and no
 * user account. Being offline never locks anyone out.
 */
export class LicenseManager {
  private readonly api: string

  constructor(private store: Store) {
    const override = !app.isPackaged ? process.env.SWITCHBOARD_LICENSE_API : undefined
    this.api = (override && /^https?:\/\//.test(override) ? override : LICENSE_API).replace(/\/$/, '')
  }

  isActive(): boolean {
    return this.store.license !== null
  }

  private deviceName(): string {
    const host = os.hostname().replace(/\.local$/, '').slice(0, 60) || 'Mac'
    return `${host} (${process.platform === 'darwin' ? 'macOS' : process.platform})`
  }

  private async post(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await net.fetch(`${this.api}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })
    let json: Record<string, unknown> = {}
    try {
      json = (await res.json()) as Record<string, unknown>
    } catch {
      /* empty body */
    }
    return { status: res.status, json }
  }

  async activate(raw: unknown): Promise<ActivateResult> {
    const key = typeof raw === 'string' ? raw.trim() : ''
    if (!KEY_RE.test(key)) {
      return { ok: false, error: 'That doesn’t look like a licence key. Copy it from your purchase email or the thank-you page.' }
    }
    if (this.store.license?.key === key) return { ok: true }
    let res: { status: number; json: Record<string, unknown> }
    try {
      res = await this.post('/licenses/activate', { license_key: key, name: this.deviceName() })
    } catch {
      return { ok: false, error: 'Couldn’t reach the licence server. Check your internet connection and try again.' }
    }
    if (res.status === 200 || res.status === 201) {
      const id = typeof res.json.id === 'string' ? res.json.id : ''
      if (!id) return { ok: false, error: 'The licence server sent an unexpected answer. Please try again in a minute.' }
      const customer = res.json.customer as { email?: unknown } | undefined
      const now = Date.now()
      this.store.update((d) => {
        d.license = {
          key,
          instanceId: id,
          email: typeof customer?.email === 'string' ? customer.email : null,
          activatedAt: now,
          lastValidatedAt: now
        }
      })
      return { ok: true }
    }
    switch (res.status) {
      case 404:
        return { ok: false, error: 'We couldn’t find that key. Check it for typos; it’s in your purchase email.' }
      case 422:
        return {
          ok: false,
          error: 'This key is already in use on the maximum number of Macs. Remove it from another Mac (Settings → Licence → Remove) and try again.'
        }
      case 403:
        return { ok: false, error: 'This key isn’t active (it may have been refunded). Contact support if that’s unexpected.' }
      default:
        return { ok: false, error: `The licence server couldn’t activate the key right now (error ${res.status}). Please try again shortly.` }
    }
  }

  /** Frees this Mac's activation so the key can be used elsewhere. */
  async remove(): Promise<void> {
    const l = this.store.license
    if (!l) return
    try {
      await this.post('/licenses/deactivate', { license_key: l.key, license_key_instance_id: l.instanceId })
    } catch {
      /* offline: the local licence is removed anyway */
    }
    this.store.update((d) => {
      d.license = null
    })
  }

  /**
   * Re-checks the key at most once a day. Only an explicit "not valid" answer
   * (refund, chargeback, disabled key) returns the app to the free plan;
   * network problems never do. Existing accounts always stay available.
   */
  async revalidate(force = false): Promise<void> {
    const l = this.store.license
    if (!l) return
    if (!force && Date.now() - l.lastValidatedAt < DAY) return
    try {
      const res = await this.post('/licenses/validate', { license_key: l.key, license_key_instance_id: l.instanceId })
      if (res.status !== 200) return
      if (res.json.valid === false) {
        this.store.update((d) => {
          d.license = null
        })
      } else if (res.json.valid === true) {
        this.store.update((d) => {
          if (d.license) d.license.lastValidatedAt = Date.now()
        })
      }
    } catch {
      /* offline: try again later */
    }
  }
}
