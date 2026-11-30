import { BellOff, Plus, Search, Settings as SettingsIcon, Sparkles } from 'lucide-react'
import { PRICE } from '@shared/license'
import { PLATFORMS, PLATFORM_ORDER, type PlatformId } from '@shared/platforms'
import type { Account, AppState, RuntimeMap } from '@shared/types'
import { api, mod } from '../api'
import { PlatformIcon } from './PlatformIcon'

interface Props {
  state: AppState
  runtime: RuntimeMap
  onAdd: (platform?: PlatformId) => void
  onSettings: () => void
  onSearch: () => void
  onLicense: () => void
}

function statusLine(account: Account, runtime: RuntimeMap): { text: string; warn?: boolean } | null {
  const rt = runtime[account.id]
  if (!rt) return null
  if (rt.status === 'error') return { text: 'Couldn’t load', warn: true }
  if (rt.status === 'crashed') return { text: 'Stopped working', warn: true }
  if (rt.status === 'loading') return { text: 'Loading…' }
  return null
}

export function Sidebar({ state, runtime, onAdd, onSettings, onSearch, onLicense }: Props) {
  const collapsed = state.settings.sidebarCollapsed
  const groups = PLATFORM_ORDER.map((p) => ({ platform: p, accounts: state.accounts.filter((a) => a.platform === p) })).filter(
    (g) => g.accounts.length > 0
  )
  let index = 0

  return (
    <aside className="sidebar" aria-label="Accounts">
      <div className="sb-header drag" />

      {state.accounts.length > 1 && (
        <button className="sb-search no-drag" onClick={onSearch} title={collapsed ? `Switch account (${mod}K)` : undefined}>
          <Search size={14} />
          <span>Switch account</span>
          <span className="kbd">{mod}K</span>
        </button>
      )}

      <nav className="sb-scroll">
        {groups.map(({ platform, accounts }) => {
          const def = PLATFORMS[platform]
          const full = def.maxAccounts !== null && accounts.length >= def.maxAccounts
          return (
            <section className="group" key={platform} aria-label={def.name}>
              <div className="group-head">
                <span>{def.name}</span>
                {!full && (
                  <button className="icon-btn" onClick={() => onAdd(platform)} aria-label={`Add ${def.name} account`} title={`Add ${def.name} account`}>
                    <Plus size={14} />
                  </button>
                )}
              </div>
              {accounts.map((account) => {
                const rt = runtime[account.id]
                const active = state.activeAccountId === account.id
                const unread = rt?.unread ?? 0
                const status = statusLine(account, runtime)
                const n = ++index
                const icon = rt?.favicon ?? state.platformIcons[platform] ?? null
                return (
                  <button
                    key={account.id}
                    className={`account${active ? ' active' : ''}`}
                    data-account-id={account.id}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? `${account.name} — ${def.name}${unread ? ` (${unread} unread)` : ''}` : undefined}
                    onClick={() => void api.activateAccount(account.id)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      void api.showAccountMenu(account.id)
                    }}
                  >
                    <span className="icon-wrap">
                      <PlatformIcon platform={platform} icon={icon} size={collapsed ? 30 : 24} />
                      <span className="initial-chip">{account.name.slice(0, 1)}</span>
                      {unread > 0 && <span className={`badge${account.muted ? ' muted' : ''}`}>{unread > 99 ? '99+' : unread}</span>}
                    </span>
                    <span className="account-name">
                      <strong>{account.name}</strong>
                      {status && <small className={status.warn ? 'warn' : undefined}>{status.text}</small>}
                    </span>
                    {account.muted && <BellOff size={13} className="muted-ico" aria-label="Muted" />}
                    {unread > 0 && (
                      <span className={`badge${account.muted ? ' muted' : ''}`} aria-label={`${unread} unread`}>
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                    {!collapsed && n <= 9 && unread === 0 && !account.muted && <span className="kbd hover-kbd">{mod}{n}</span>}
                  </button>
                )
              })}
            </section>
          )
        })}
      </nav>

      {state.license.plan === 'unlicensed' && state.license.required && (
        <button className="plan-chip" onClick={onLicense} title={collapsed ? 'Start your free month' : undefined} data-testid="plan-chip">
          <Sparkles size={13} />
          <span>
            1 month free, then {PRICE} lifetime
          </span>
          <em>Start</em>
        </button>
      )}
      <div className="sb-footer">
        <button className="add-btn" onClick={() => onAdd()} title={collapsed ? 'Add account' : undefined}>
          <Plus size={15} />
          <span>Add account</span>
        </button>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings">
          <SettingsIcon size={16} />
        </button>
      </div>
    </aside>
  )
}
