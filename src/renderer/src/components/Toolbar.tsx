import { ArrowLeft, ArrowRight, Bell, BellOff, ExternalLink, House, Loader2, MoreHorizontal, PanelLeft, RotateCw } from 'lucide-react'
import { PLATFORMS } from '@shared/platforms'
import type { Account, AccountRuntime } from '@shared/types'
import { api, mod } from '../api'
import { PlatformIcon } from './PlatformIcon'

interface Props {
  account: Account | null
  runtime: AccountRuntime | undefined
  icon: string | null
  collapsed: boolean
  onToggleSidebar: () => void
}

function pageLabel(title: string, platformName: string): string {
  const clean = title.replace(/^\(\d+\+?\)\s*/, '').trim()
  if (!clean || clean.toLowerCase() === platformName.toLowerCase()) return ''
  return clean
}

export function Toolbar({ account, runtime, icon, collapsed, onToggleSidebar }: Props) {
  const def = account ? PLATFORMS[account.platform] : null
  const id = account?.id
  const loading = !!runtime?.loading

  return (
    <header className="toolbar drag">
      <button
        className="icon-btn"
        onClick={onToggleSidebar}
        aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
        title={`${collapsed ? 'Show' : 'Hide'} sidebar`}
      >
        <PanelLeft size={16} />
      </button>

      {account && def && id && (
        <>
          <button className="icon-btn" disabled={!runtime?.canGoBack} onClick={() => void api.navigate(id, 'back')} aria-label="Back" title={`Back (${mod}[)`}>
            <ArrowLeft size={16} />
          </button>
          <button
            className="icon-btn"
            disabled={!runtime?.canGoForward}
            onClick={() => void api.navigate(id, 'forward')}
            aria-label="Forward"
            title={`Forward (${mod}])`}
          >
            <ArrowRight size={16} />
          </button>
          <button
            className="icon-btn"
            onClick={() => void api.navigate(id, loading ? 'stop' : 'reload')}
            aria-label={loading ? 'Stop loading' : 'Reload'}
            title={loading ? 'Stop' : `Reload (${mod}R)`}
          >
            {loading ? <Loader2 size={16} className="spin" /> : <RotateCw size={15} />}
          </button>
          <button className="icon-btn" onClick={() => void api.navigate(id, 'home')} aria-label="Home" title={`${def.name} home`}>
            <House size={15} />
          </button>

          <div className="sep" />

          <div className="toolbar-title">
            <PlatformIcon platform={account.platform} icon={icon} size={20} />
            <span className="t-name">{account.name}</span>
            <span className="t-platform">{def.name}</span>
            {runtime?.title && pageLabel(runtime.title, def.name) && (
              <span className="t-page">· {pageLabel(runtime.title, def.name)}</span>
            )}
          </div>

          <button
            className={`icon-btn${account.muted ? ' on' : ''}`}
            onClick={() => void api.setMuted(id, !account.muted)}
            aria-label={account.muted ? 'Unmute notifications' : 'Mute notifications'}
            title={account.muted ? 'Notifications muted — click to unmute' : 'Mute notifications'}
          >
            {account.muted ? <BellOff size={15} /> : <Bell size={15} />}
          </button>
          <button className="pill-btn" onClick={() => void api.openInBrowser(id)} title="Open this page in your default browser">
            <ExternalLink size={14} />
            <span className="label">Open in browser</span>
          </button>
          <button className="icon-btn" onClick={() => void api.showAccountMenu(id)} aria-label="More actions" title="More">
            <MoreHorizontal size={16} />
          </button>
        </>
      )}
    </header>
  )
}
