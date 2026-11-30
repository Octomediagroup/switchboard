import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, Lock, RotateCw, TriangleAlert, WifiOff } from 'lucide-react'
import { CATEGORIES, PLATFORMS, PLATFORM_ORDER, platformsIn, type PlatformId } from '@shared/platforms'
import type { Account, AccountRuntime, AppState } from '@shared/types'
import { api } from '../api'
import { PlatformIcon } from './PlatformIcon'

interface Props {
  state: AppState
  account: Account | null
  runtime: AccountRuntime | undefined
  icon: string | null
  snapshot: string | null
  onAdd: (platform?: PlatformId) => void
}

/** Turns Chromium error codes into plain language. */
function describeError(code: number, description: string): { title: string; text: string; offline: boolean } {
  switch (code) {
    case -106:
      return { title: 'You’re offline', text: 'Check your internet connection, then try again.', offline: true }
    case -105:
    case -137:
      return { title: 'Couldn’t reach the site', text: 'The address couldn’t be found. Your connection or DNS may be down.', offline: true }
    case -102:
    case -118:
    case -7:
      return { title: 'The site isn’t responding', text: 'The connection was refused or timed out. Try again in a moment.', offline: false }
    case -200:
    case -201:
    case -202:
      return { title: 'Secure connection failed', text: 'The site’s security certificate couldn’t be verified, so Switchboard stopped loading it.', offline: false }
    default:
      return { title: 'Couldn’t open this page', text: `Something went wrong while loading (${description || 'unknown error'}).`, offline: false }
  }
}

export function ViewHost({ state, account, runtime, icon, snapshot, onAdd }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)

  // Keep the native account view glued to this box.
  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    let last = ''
    const report = () => {
      const r = el.getBoundingClientRect()
      const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
      const key = `${rect.x},${rect.y},${rect.width},${rect.height}`
      if (key !== last) {
        last = key
        api.setViewBounds(rect)
      }
    }
    const ro = new ResizeObserver(report)
    ro.observe(el)
    window.addEventListener('resize', report)
    report()
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [])

  let content: ReactNode = null
  if (!state.accounts.length) {
    content = <EmptyState state={state} onAdd={onAdd} />
  } else if (account) {
    const def = PLATFORMS[account.platform]
    const status = runtime?.status ?? 'loading'
    if (status === 'error' && runtime?.error) {
      const e = describeError(runtime.error.code, runtime.error.description)
      content = (
        <div className="panel" role="alert">
          {e.offline ? <WifiOff size={34} color="var(--text-3)" /> : <TriangleAlert size={34} color="var(--danger)" />}
          <h2>{e.title}</h2>
          <p>{e.text}</p>
          <p>If {def.name} keeps refusing to load here, you can open it in your browser instead.</p>
          <span className="code">
            {runtime.error.description} ({runtime.error.code})
          </span>
          <div className="actions">
            <button className="btn primary" onClick={() => void api.navigate(account.id, 'reload')}>
              <RotateCw size={14} /> Try again
            </button>
            <button className="btn" onClick={() => void api.openInBrowser(account.id)}>
              <ExternalLink size={14} /> Open in browser
            </button>
          </div>
        </div>
      )
    } else if (status === 'crashed') {
      content = (
        <div className="panel" role="alert">
          <TriangleAlert size={34} color="var(--danger)" />
          <h2>{def.name} stopped working</h2>
          <p>The page for “{account.name}” crashed. Reloading usually fixes it, and you stay signed in.</p>
          <div className="actions">
            <button className="btn primary" onClick={() => void api.navigate(account.id, 'reload')}>
              <RotateCw size={14} /> Reload
            </button>
          </div>
        </div>
      )
    } else if (status === 'loading' || status === 'idle') {
      content = <LoadingPanel key={account.id} account={account} icon={icon} />
    }
  }

  return (
    <div className="view-host" ref={hostRef} data-testid="view-host">
      {snapshot && <img className="snapshot" src={snapshot} alt="" draggable={false} />}
      {content}
    </div>
  )
}

function LoadingPanel({ account, icon }: { account: Account; icon: string | null }) {
  const def = PLATFORMS[account.platform]
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12000)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="panel" aria-live="polite">
      <span className="pulse">
        <PlatformIcon platform={account.platform} icon={icon} size={56} />
      </span>
      <h2>Opening {def.name}</h2>
      <p>{account.name}</p>
      {slow && (
        <>
          <p>This is taking longer than usual.</p>
          <div className="actions">
            <button className="btn" onClick={() => void api.navigate(account.id, 'reload')}>
              <RotateCw size={14} /> Reload
            </button>
            <button className="btn" onClick={() => void api.openInBrowser(account.id)}>
              <ExternalLink size={14} /> Open in browser
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function EmptyState({ state, onAdd }: { state: AppState; onAdd: (platform?: PlatformId) => void }) {
  return (
    <div className="empty">
      <h1>All your conversations, one window</h1>
      <p>
        Add any of {PLATFORM_ORDER.length} services, as many accounts as you need. Each one signs in on its own official page, keeps its own
        separate session, and stays signed in between launches.
      </p>
      <div className="welcome-groups">
        {CATEGORIES.map((cat) => (
          <section key={cat.id} className="welcome-group">
            <h5>{cat.label}</h5>
            <div className="platform-grid">
              {platformsIn(cat.id).map((id) => (
                <button key={id} className="platform-card" onClick={() => onAdd(id)} data-platform={id}>
                  <PlatformIcon platform={id} icon={state.platformIcons[id]} size={30} />
                  <span>{PLATFORMS[id].name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="trust-note">
        <Lock size={13} /> Switchboard never sees or stores your passwords. OTP and two-factor sign-in work as usual.
      </div>
    </div>
  )
}
