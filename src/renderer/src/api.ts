import type { SwitchboardAPI } from '@shared/types'

export const api: SwitchboardAPI = window.switchboard

export const isMac = navigator.userAgent.includes('Macintosh')
export const mod = isMac ? '⌘' : 'Ctrl+'

/** Wait for the browser to paint (used before hiding the live view behind a dialog). */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  // ipcRenderer.invoke wraps errors as "Error invoking remote method '...': Error: <msg>"
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}
