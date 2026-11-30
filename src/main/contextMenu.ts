import { Menu, clipboard, shell, type BaseWindow, type MenuItemConstructorOptions, type WebContents } from 'electron'

export function isWebUrl(url: string): boolean {
  try {
    const p = new URL(url).protocol
    return p === 'https:' || p === 'http:'
  } catch {
    return false
  }
}

export function openExternalSafe(url: string): void {
  if (isWebUrl(url) || /^mailto:/i.test(url) || /^tel:/i.test(url)) void shell.openExternal(url)
}

/** Right-click menu for website content (Electron has none by default). */
export function attachContextMenu(wc: WebContents, getWindow: () => BaseWindow | null): void {
  wc.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = []
    const sep = () => {
      if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' })
    }

    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
        items.push({ label: suggestion, click: () => wc.replaceMisspelling(suggestion) })
      }
      if (!params.dictionarySuggestions.length) items.push({ label: 'No Guesses Found', enabled: false })
      items.push({
        label: 'Learn Spelling',
        click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord)
      })
      sep()
    }

    if (params.linkURL && isWebUrl(params.linkURL)) {
      items.push({ label: 'Open Link in Browser', click: () => openExternalSafe(params.linkURL) })
      items.push({ label: 'Copy Link', click: () => clipboard.writeText(params.linkURL) })
      sep()
    }

    if (params.mediaType === 'image' && params.srcURL) {
      items.push({ label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) })
      if (isWebUrl(params.srcURL) || params.srcURL.startsWith('blob:')) {
        items.push({ label: 'Save Image As…', click: () => wc.downloadURL(params.srcURL) })
      }
      sep()
    }

    if (params.isEditable) {
      items.push(
        { label: 'Cut', accelerator: 'CmdOrCtrl+X', enabled: params.editFlags.canCut, click: () => wc.cut() },
        { label: 'Copy', accelerator: 'CmdOrCtrl+C', enabled: params.editFlags.canCopy, click: () => wc.copy() },
        { label: 'Paste', accelerator: 'CmdOrCtrl+V', enabled: params.editFlags.canPaste, click: () => wc.paste() },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: () => wc.selectAll() }
      )
      sep()
    } else if (params.selectionText.trim()) {
      items.push({ label: 'Copy', accelerator: 'CmdOrCtrl+C', click: () => wc.copy() })
      sep()
    }

    const history = wc.navigationHistory
    items.push(
      { label: 'Back', enabled: history.canGoBack(), click: () => history.goBack() },
      { label: 'Forward', enabled: history.canGoForward(), click: () => history.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { type: 'separator' },
      { label: 'Inspect Element', click: () => wc.inspectElement(params.x, params.y) }
    )

    const win = getWindow()
    Menu.buildFromTemplate(items).popup(win ? { window: win } : {})
  })
}
