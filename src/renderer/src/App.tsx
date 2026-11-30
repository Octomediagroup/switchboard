import { useCallback, useEffect, useRef, useState } from 'react'
import { PLATFORMS, type PlatformId } from '@shared/platforms'
import type { Snapshot, UICommand } from '@shared/types'
import { api, nextPaint } from './api'
import { AddAccountDialog, ConfirmDialog, LicenseDialog, QuickSwitcher, RenameDialog, SettingsDialog } from './components/Dialogs'
import { Sidebar } from './components/Sidebar'
import { Toolbar } from './components/Toolbar'
import { ViewHost } from './components/ViewHost'

type Dialog =
  | { kind: 'add'; platform?: PlatformId }
  | { kind: 'rename'; id: string }
  | { kind: 'remove'; id: string }
  | { kind: 'logout'; id: string }
  | { kind: 'settings' }
  | { kind: 'switcher' }
  | { kind: 'license' }

function useSnapshot(): Snapshot | null {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  useEffect(() => {
    let alive = true
    void api.getSnapshot().then((s) => alive && setSnap(s))
    const offs = [
      api.onState((state) => setSnap((prev) => (prev ? { ...prev, state } : prev))),
      api.onRuntime((runtime) => setSnap((prev) => (prev ? { ...prev, runtime } : prev))),
      api.onFullscreen((fullscreen) => setSnap((prev) => (prev ? { ...prev, env: { ...prev.env, fullscreen } } : prev)))
    ]
    return () => {
      alive = false
      offs.forEach((off) => off())
    }
  }, [])
  return snap
}

/** Applies the theme from Settings ("system" follows macOS). */
function useTheme(theme: string | undefined): void {
  useEffect(() => {
    if (!theme) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = resolved
    }
    apply()
    if (theme !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

export default function App() {
  const snap = useSnapshot()
  useTheme(snap?.state.settings.theme)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [backdrop, setBackdrop] = useState<string | null>(null)
  const dialogRef = useRef<Dialog | null>(null)
  const opening = useRef(false)

  /**
   * The account page is a native view drawn above this UI. To show a dialog we
   * swap it for a still picture, hide the live view, then open the dialog.
   */
  const snapRef = useRef<Snapshot | null>(null)
  snapRef.current = snap

  const open = useCallback(async (requested: Dialog) => {
    let next = requested
    const st = snapRef.current?.state
    if (next.kind === 'add' && st && st.license.required && st.license.plan === 'unlicensed') {
      next = { kind: 'license' }
    }
    if (dialogRef.current) {
      dialogRef.current = next
      setDialog(next)
      return
    }
    if (opening.current) return
    opening.current = true
    try {
      const picture = await api.captureActive().catch(() => null)
      setBackdrop(picture)
      if (picture) await nextPaint()
      await api.setOverlay(true)
      dialogRef.current = next
      setDialog(next)
    } finally {
      opening.current = false
    }
  }, [])

  const close = useCallback(() => {
    dialogRef.current = null
    setDialog(null)
    void api.setOverlay(false).then(() => requestAnimationFrame(() => setBackdrop(null)))
  }, [])

  useEffect(
    () =>
      api.onCommand((cmd: UICommand) => {
        switch (cmd.type) {
          case 'add-account':
            void open({ kind: 'add', platform: cmd.platform })
            break
          case 'rename-account':
            void open({ kind: 'rename', id: cmd.id })
            break
          case 'remove-account':
            void open({ kind: 'remove', id: cmd.id })
            break
          case 'logout-account':
            void open({ kind: 'logout', id: cmd.id })
            break
          case 'open-settings':
            void open({ kind: 'settings' })
            break
          case 'license':
            void open({ kind: 'license' })
            break
          case 'quick-switch':
            if (dialogRef.current?.kind === 'switcher') close()
            else void open({ kind: 'switcher' })
            break
        }
      }),
    [open, close]
  )

  // Window title (Mission Control, Window menu) names the active account.
  const activeTitle = (() => {
    const a = snap?.state.accounts.find((x) => x.id === snap.state.activeAccountId)
    return a ? `${a.name} – ${PLATFORMS[a.platform].name}` : 'Switchboard'
  })()
  useEffect(() => {
    document.title = activeTitle
  }, [activeTitle])

  // A dialog about an account that no longer exists closes itself (and un-hides the view).
  const missing = !!snap && !!dialog && 'id' in dialog && !snap.state.accounts.some((a) => a.id === dialog.id)
  useEffect(() => {
    if (missing) close()
  }, [missing, close])

  if (!snap) return <div className="app" />

  const { state, runtime, env } = snap
  const account = state.accounts.find((a) => a.id === state.activeAccountId) ?? null
  const rt = account ? runtime[account.id] : undefined
  const icon = account ? (rt?.favicon ?? state.platformIcons[account.platform] ?? null) : null
  const collapsed = state.settings.sidebarCollapsed
  const dialogAccount = dialog && 'id' in dialog ? state.accounts.find((a) => a.id === dialog.id) : undefined

  const classes = ['app']
  if (collapsed) classes.push('collapsed')
  if (env.platform === 'darwin') classes.push('mac')
  if (env.fullscreen) classes.push('fullscreen')
  if (state.accounts.length) classes.push('has-accounts')

  return (
    <div className={classes.join(' ')}>
      <Sidebar
        state={state}
        runtime={runtime}
        onAdd={(platform) => void open({ kind: 'add', platform })}
        onSettings={() => void open({ kind: 'settings' })}
        onSearch={() => void open({ kind: 'switcher' })}
        onLicense={() => void open({ kind: 'license' })}
      />
      <main className="main">
        <Toolbar
          account={account}
          runtime={rt}
          icon={icon}
          collapsed={collapsed}
          onToggleSidebar={() => void api.updateSettings({ ...state.settings, sidebarCollapsed: !collapsed })}
        />
        <ViewHost
          state={state}
          account={account}
          runtime={rt}
          icon={icon}
          snapshot={backdrop}
          onAdd={(platform) => void open({ kind: 'add', platform })}
        />
      </main>

      {dialog?.kind === 'add' && (
        <AddAccountDialog state={state} initialPlatform={dialog.platform} onClose={close} onNeedsLicense={() => void open({ kind: 'license' })} />
      )}
      {dialog?.kind === 'license' && <LicenseDialog state={state} onClose={close} />}
      {dialog?.kind === 'rename' && dialogAccount && <RenameDialog account={dialogAccount} onClose={close} />}
      {(dialog?.kind === 'remove' || dialog?.kind === 'logout') && dialogAccount && (
        <ConfirmDialog account={dialogAccount} kind={dialog.kind} onClose={close} />
      )}
      {dialog?.kind === 'settings' && (
        <SettingsDialog state={state} env={env} onClose={close} onLicense={() => void open({ kind: 'license' })} />
      )}
      {dialog?.kind === 'switcher' && <QuickSwitcher state={state} runtime={runtime} onClose={close} />}
    </div>
  )
}
