import { Notification } from 'electron'
import { PLATFORMS } from '@shared/platforms'
import type { Account } from '@shared/types'

export interface NotifyPayload {
  id: string
  title: string
  body: string
  tag: string
  silent: boolean
}

interface Shown {
  native: Notification | null
  accountId: string
  shimId: string
}

export interface NotifierHooks {
  /** Bring the window forward, switch to the account and tell the page it was clicked. */
  onClick(accountId: string, shimId: string): void
  canNotify(account: Account): boolean
  soundEnabled(): boolean
}

const MAX_TRACKED = 200

/** Shows website notifications as native macOS notifications, labelled with the account. */
export class Notifier {
  private shown = new Map<string, Shown>()
  /** Test hook: every notification that would have been shown. */
  readonly log: Array<{ accountId: string; title: string; subtitle: string; body: string }> = []

  constructor(private hooks: NotifierHooks) {}

  private key(accountId: string, shimId: string): string {
    return `${accountId}:${shimId}`
  }

  show(account: Account, payload: NotifyPayload, subtitleOverride?: string): void {
    if (!this.hooks.canNotify(account)) return
    const subtitle = subtitleOverride ?? `${account.name} · ${PLATFORMS[account.platform].name}`
    this.log.push({ accountId: account.id, title: payload.title, subtitle, body: payload.body })
    if (this.log.length > 50) this.log.shift()

    const key = this.key(account.id, payload.id)
    let native: Notification | null = null
    if (Notification.isSupported()) {
      native = new Notification({
        title: payload.title || PLATFORMS[account.platform].name,
        subtitle,
        body: payload.body,
        silent: payload.silent || !this.hooks.soundEnabled()
      })
      native.on('click', () => {
        this.hooks.onClick(account.id, payload.id)
        this.shown.delete(key)
      })
      native.on('close', () => this.shown.delete(key))
      native.show()
    }
    // Keep a reference: macOS drops click handlers of garbage-collected notifications.
    this.shown.set(key, { native, accountId: account.id, shimId: payload.id })
    if (this.shown.size > MAX_TRACKED) {
      const oldest = this.shown.keys().next().value
      if (oldest) this.shown.delete(oldest)
    }
  }

  private lastUnreadAt = new Map<string, number>()
  private pendingUnread = new Map<string, { account: Account; total: number; timer: NodeJS.Timeout }>()
  private static readonly BURST_MS = 4000

  /**
   * "3 new messages" for an account, from its unread count. Several updates
   * inside a few seconds collapse into one notification that shows the latest
   * count, sent when the burst window ends. Nothing is ever dropped.
   */
  showUnread(account: Account, total: number): void {
    if (!this.hooks.canNotify(account)) return
    const since = Date.now() - (this.lastUnreadAt.get(account.id) ?? 0)
    if (since >= Notifier.BURST_MS) {
      this.fireUnread(account, total)
      return
    }
    const pending = this.pendingUnread.get(account.id)
    if (pending) {
      pending.account = account
      pending.total = total
      return
    }
    const timer = setTimeout(() => {
      const p = this.pendingUnread.get(account.id)
      this.pendingUnread.delete(account.id)
      if (p && this.hooks.canNotify(p.account)) this.fireUnread(p.account, p.total)
    }, Notifier.BURST_MS - since)
    this.pendingUnread.set(account.id, { account, total, timer })
  }

  /** Drop a queued burst notification, e.g. once the user opens that account. */
  cancelUnread(accountId: string): void {
    const p = this.pendingUnread.get(accountId)
    if (p) clearTimeout(p.timer)
    this.pendingUnread.delete(accountId)
  }

  private fireUnread(account: Account, total: number): void {
    this.lastUnreadAt.set(account.id, Date.now())
    const title = `${account.name} \u00b7 ${PLATFORMS[account.platform].name}`
    const body = total === 1 ? '1 new message' : `${total} new messages`
    this.show(account, { id: `u${Date.now()}`, title, body, tag: `unread-${account.id}`, silent: false }, '')
  }

  close(accountId: string, shimId: string): void {
    const key = this.key(accountId, shimId)
    this.shown.get(key)?.native?.close()
    this.shown.delete(key)
  }

  clearAccount(accountId: string): void {
    this.cancelUnread(accountId)
    for (const [key, s] of this.shown) {
      if (s.accountId === accountId) {
        s.native?.close()
        this.shown.delete(key)
      }
    }
  }
}
