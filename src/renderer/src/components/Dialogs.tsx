import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Check, FolderOpen, Info, KeyRound, Lock, Search, Sparkles } from 'lucide-react'
import { PRICE, TRIAL_DAYS } from '@shared/license'
import { CATEGORIES, PLATFORMS, PLATFORM_ORDER, platformsIn, type PlatformId } from '@shared/platforms'
import { NAME_MAX, orderedAccounts, type Account, type AppState, type EnvInfo, type RuntimeMap, type Settings, type ThemeSetting } from '@shared/types'
import { api, errorMessage, mod } from '../api'
import { Modal, Toggle } from './Modal'
import { PlatformIcon } from './PlatformIcon'

// ------------------------------------------------------------------ add account

export function AddAccountDialog({
  state,
  initialPlatform,
  onClose,
  onNeedsLicense
}: {
  state: AppState
  initialPlatform?: PlatformId
  onClose: () => void
  onNeedsLicense: () => void
}) {
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const a of state.accounts) c[a.platform] = (c[a.platform] ?? 0) + 1
    return c
  }, [state.accounts])
  const isFull = (p: PlatformId) => PLATFORMS[p].maxAccounts !== null && (counts[p] ?? 0) >= (PLATFORMS[p].maxAccounts as number)
  const firstOpen = PLATFORM_ORDER.find((p) => !isFull(p))

  const [platform, setPlatform] = useState<PlatformId | undefined>(
    initialPlatform && !isFull(initialPlatform) ? initialPlatform : firstOpen
  )
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const def = platform ? PLATFORMS[platform] : null
  const valid = !!platform && name.trim().length > 0 && !isFull(platform)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!valid || !platform || busy) return
    setBusy(true)
    setError(null)
    try {
      await api.addAccount(platform, name)
      onClose()
    } catch (err) {
      const msg = errorMessage(err)
      if (msg === 'NEEDS_LICENSE') {
        onNeedsLicense()
        return
      }
      setError(msg)
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add account"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void submit()} data-testid="add-submit">
            Add and sign in
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)}>
        <div className="picker" role="radiogroup" aria-label="Platform">
          {CATEGORIES.map((cat) => (
            <section key={cat.id} className="picker-group">
              <h5>{cat.label}</h5>
              <div className="picker-grid">
                {platformsIn(cat.id).map((p) => {
                  const full = isFull(p)
                  return (
                    <button
                      type="button"
                      key={p}
                      role="radio"
                      aria-checked={platform === p}
                      className={`pick${platform === p ? ' selected' : ''}`}
                      disabled={full}
                      onClick={() => setPlatform(p)}
                      data-platform={p}
                      title={full ? PLATFORMS[p].note : PLATFORMS[p].name}
                    >
                      <PlatformIcon platform={p} icon={state.platformIcons[p]} size={28} />
                      <span className="pick-name">{PLATFORMS[p].name}</span>
                      {full && <small>Added</small>}
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        <div className="field">
          <label htmlFor="acct-name">Account name</label>
          <input
            id="acct-name"
            data-autofocus
            value={name}
            maxLength={NAME_MAX}
            placeholder="e.g. Matt, Abhishek, Work"
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <small>Shown in the sidebar so you can tell your accounts apart.</small>
        </div>

        {def?.note && (
          <div className="note info">
            <Info size={14} />
            <span>{def.note}</span>
          </div>
        )}
        <div className="note">
          <Lock size={14} />
          <span>
            You’ll sign in on {def?.name ?? 'the platform'}’s official page. Switchboard never sees your password, and OTP or two-factor codes
            work exactly as they do in a browser.
          </span>
        </div>
        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ rename

export function RenameDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const [name, setName] = useState(account.name)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    try {
      await api.renameAccount(account.id, name)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <Modal
      title="Rename account"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!name.trim()} onClick={() => void submit()}>
            Save
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)}>
        <div className="field">
          <label htmlFor="rename">{PLATFORMS[account.platform].name} account name</label>
          <input
            id="rename"
            data-autofocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ confirm (remove / log out)

export function ConfirmDialog({
  account,
  kind,
  onClose
}: {
  account: Account
  kind: 'remove' | 'logout'
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const def = PLATFORMS[account.platform]
  const run = async () => {
    setBusy(true)
    try {
      if (kind === 'remove') await api.removeAccount(account.id)
      else await api.logoutAccount(account.id)
    } finally {
      onClose()
    }
  }
  return (
    <Modal
      title={kind === 'remove' ? `Remove “${account.name}”?` : `Log out of “${account.name}”?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy} onClick={() => void run()} data-testid="confirm-danger">
            {kind === 'remove' ? 'Remove account' : 'Log out'}
          </button>
        </>
      }
    >
      <p>
        {kind === 'remove'
          ? `This removes the ${def.name} account from Switchboard and deletes its saved session from this computer. Your ${def.name} account itself is not affected.`
          : `This clears the saved session for this ${def.name} account. You’ll see the ${def.name} sign-in page again and can sign in to the same or a different account.`}
      </p>
    </Modal>
  )
}

// ------------------------------------------------------------------ settings

export function SettingsDialog({
  state,
  env,
  onClose,
  onLicense
}: {
  state: AppState
  env: EnvInfo
  onClose: () => void
  onLicense: () => void
}) {
  const s = state.settings
  const set = (patch: Partial<Settings>) => void api.updateSettings({ ...s, ...patch })
  const themes: { id: ThemeSetting; label: string }[] = [
    { id: 'dark', label: 'Dark' },
    { id: 'light', label: 'Light' },
    { id: 'system', label: 'System' }
  ]
  const isMac = env.platform === 'darwin'

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <LicenseSection state={state} onLicense={onLicense} />
      <div className="settings-section">
        <h4>Appearance</h4>
        <div className="row">
          <div className="row-text">
            <strong>Theme</strong>
            <small>Also applies to sites that follow your system theme.</small>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {themes.map((t) => (
              <button key={t.id} role="radio" aria-checked={s.theme === t.id} className={s.theme === t.id ? 'on' : ''} onClick={() => set({ theme: t.id })}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h4>Notifications</h4>
        <Row title="Desktop notifications" desc="Show new messages as native notifications, labelled with the account name.">
          <Toggle label="Desktop notifications" on={s.notifications} onChange={(v) => set({ notifications: v })} />
        </Row>
        <Row title="Notification sound" desc="Play the system sound with each notification.">
          <Toggle label="Notification sound" on={s.notificationSound} disabled={!s.notifications} onChange={(v) => set({ notificationSound: v })} />
        </Row>
        <Row title="Unread count on Dock icon" desc="Muted accounts are not counted.">
          <Toggle label="Unread count on Dock icon" on={s.dockBadge} onChange={(v) => set({ dockBadge: v })} />
        </Row>
      </div>

      <div className="settings-section">
        <h4>Behaviour</h4>
        <Row title="Load every account at launch" desc="Keeps all accounts connected so messages arrive right away. Turn off to save memory; accounts then load when you open them.">
          <Toggle label="Load every account at launch" on={s.loadAllOnStartup} onChange={(v) => set({ loadAllOnStartup: v })} />
        </Row>
        {isMac && (
          <Row title="Keep running when the window is closed" desc="Closing the window hides it; accounts stay connected. Quit with ⌘Q.">
            <Toggle label="Keep running when the window is closed" on={s.keepRunningInBackground} onChange={(v) => set({ keepRunningInBackground: v })} />
          </Row>
        )}
        {isMac && (
          <Row title="Open at login" desc={env.isPackaged ? 'Start Switchboard when you log in to your Mac.' : 'Available in the installed app.'}>
            <Toggle label="Open at login" on={s.openAtLogin} disabled={!env.isPackaged} onChange={(v) => set({ openAtLogin: v })} />
          </Row>
        )}
      </div>

      <div className="settings-section">
        <h4>Privacy and data</h4>
        <p style={{ margin: '4px 0 8px', color: 'var(--text-2)' }}>
          Everything stays on this computer. Each account has its own isolated session folder; Switchboard stores only account names and these settings,
          never passwords.
        </p>
        <div className="row">
          <div className="row-text">
            <span className="path">{env.dataPath}</span>
          </div>
          <button className="btn" onClick={() => void api.revealDataFolder()}>
            <FolderOpen size={14} /> Show folder
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h4>Keyboard shortcuts</h4>
        <div className="shortcuts">
          <span>Switch to account 1–9</span>
          <span className="kbd">{mod}1 … {mod}9</span>
          <span>Quick switch</span>
          <span className="kbd">{mod}K</span>
          <span>Next / previous account</span>
          <span className="kbd">Ctrl+Tab / Ctrl+Shift+Tab</span>
          <span>Add account</span>
          <span className="kbd">{mod}N</span>
          <span>Toggle sidebar</span>
          <span className="kbd">{isMac ? 'Ctrl+⌘S' : 'Ctrl+Shift+S'}</span>
          <span>Reload account</span>
          <span className="kbd">{mod}R</span>
          <span>Zoom in / out / reset</span>
          <span className="kbd">{mod}+ / {mod}− / {mod}0</span>
          <span>Open in browser</span>
          <span className="kbd">{isMac ? '⇧⌘O' : 'Ctrl+Shift+O'}</span>
        </div>
      </div>

      <div className="settings-section">
        <small style={{ color: 'var(--text-3)' }}>Switchboard {env.version}</small>
      </div>
    </Modal>
  )
}

function Row({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-text">
        <strong>{title}</strong>
        <small>{desc}</small>
      </div>
      {children}
    </div>
  )
}

// ------------------------------------------------------------------ quick switcher

export function QuickSwitcher({ state, runtime, onClose }: { state: AppState; runtime: RuntimeMap; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [sel, setSel] = useState(0)
  const all = useMemo(() => orderedAccounts(state.accounts), [state.accounts])
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((a) => `${a.name} ${PLATFORMS[a.platform].name}`.toLowerCase().includes(q))
  }, [all, query])

  const choose = (account: Account | undefined) => {
    if (!account) return
    void api.activateAccount(account.id)
    onClose()
  }

  return (
    <div className="backdrop top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="switcher" role="dialog" aria-label="Switch account">
        <div className="switcher-input">
          <Search size={16} />
          <input
            autoFocus
            value={query}
            placeholder="Switch to account…"
            onChange={(e) => {
              setQuery(e.target.value)
              setSel(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSel((i) => Math.min(results.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSel((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                choose(results[sel])
              }
            }}
          />
        </div>
        <div className="switcher-list">
          {results.length === 0 && <div className="switch-empty">No matching accounts</div>}
          {results.map((a, i) => {
            const unread = runtime[a.id]?.unread ?? 0
            const n = all.indexOf(a) + 1
            return (
              <button key={a.id} className={`switch-row${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => choose(a)}>
                <PlatformIcon platform={a.platform} icon={runtime[a.id]?.favicon ?? state.platformIcons[a.platform]} size={24} />
                <span className="grow">
                  {a.name}
                  <em>{PLATFORMS[a.platform].name}</em>
                </span>
                {unread > 0 && <span className={`badge${a.muted ? ' muted' : ''}`}>{unread > 99 ? '99+' : unread}</span>}
                {n <= 9 && (
                  <span className="kbd">
                    {mod}
                    {n}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}


// ------------------------------------------------------------------ upgrade / licence

export function LicenseDialog({ state, onClose }: { state: AppState; onClose: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(state.license.plan === 'licensed')

  const activate = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!key.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.activateLicense(key)
      if (res.ok) setDone(true)
      else setError(res.error)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Modal
        title="Switchboard is ready"
        onClose={onClose}
        footer={
          <button className="btn primary" onClick={onClose} data-testid="license-done">
            Start adding accounts
          </button>
        }
      >
        <div className="upgrade-success">
          <span className="success-ring">
            <Check size={22} />
          </span>
          <p>Your licence is active on this computer. Every service and any number of accounts are unlocked.</p>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={`Start your ${TRIAL_DAYS} days free`} onClose={onClose}>
      <div className="upgrade">
        <p className="upgrade-lead">
          Free for your first month, then <strong>{PRICE} once</strong> for lifetime access. No monthly fees, and you can cancel during the
          free month without paying anything.
        </p>
        <ul className="upgrade-perks">
          <li>
            <Check size={14} /> Unlimited accounts on all 18 services
          </li>
          <li>
            <Check size={14} /> Lifetime access, every 1.x update included
          </li>
          <li>
            <Check size={14} /> Use it on up to 3 of your computers
          </li>
        </ul>
        <button className="btn primary wide" onClick={() => void api.openCheckout()} data-testid="buy-pro">
          <Sparkles size={15} /> Start free month
        </button>

        <form className="key-form" onSubmit={(e) => void activate(e)}>
          <label htmlFor="license-key">
            <KeyRound size={13} /> Already started? Paste your licence key
          </label>
          <div className="key-row">
            <input
              id="license-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="btn" disabled={!key.trim() || busy} data-testid="activate-key">
              {busy ? 'Checking…' : 'Activate'}
            </button>
          </div>
          {error && <div className="form-error">{error}</div>}
        </form>
      </div>
    </Modal>
  )
}

export function LicenseSection({ state, onLicense }: { state: AppState; onLicense: () => void }) {
  const l = state.license
  const [removing, setRemoving] = useState(false)
  if (l.plan === 'licensed') {
    return (
      <div className="settings-section">
        <h4>Licence</h4>
        <div className="row">
          <div className="row-text">
            <strong>Active on this computer</strong>
            <small>
              Key ending {l.keyHint}
              {l.email ? ` · ${l.email}` : ''}
            </small>
          </div>
          <button
            className="btn"
            disabled={removing}
            onClick={() => {
              setRemoving(true)
              void api.removeLicense().finally(() => setRemoving(false))
            }}
            title="Frees this computer's activation so you can use the key on another one"
          >
            {removing ? 'Removing…' : 'Remove from this computer'}
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="settings-section">
      <h4>Licence</h4>
      <div className="row">
        <div className="row-text">
          <strong>{l.required ? 'No licence on this computer' : 'Not needed yet'}</strong>
          <small>
            {l.required
              ? `One month free, then ${PRICE} once for lifetime access.`
              : `Switchboard is open to everyone while checkout is being set up.`}
          </small>
        </div>
        <button className="btn primary" onClick={onLicense}>
          {l.required ? 'Start free month' : 'Enter a key'}
        </button>
      </div>
    </div>
  )
}
