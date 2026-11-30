# Switchboard

**Every account signed in, side by side.** Run many WhatsApp, Telegram, Discord, Instagram and Slack
accounts at once on macOS, Windows and Linux. Free for 30 days, then $20 once.

**Download and docs: [multiaccount.space](https://multiaccount.space)**

[Download](https://multiaccount.space/download) · [Setup guide](https://multiaccount.space/guide) · [All-in-one messengers compared](https://multiaccount.space/all-in-one-messenger-app) · [Support](https://multiaccount.space/support)

Made by [Octo Media](https://octomedia.agency).

## About

One clean window for all your messaging, social, creator and work accounts, with as many
accounts per service as you need. Each account runs in its own fully isolated, persistent browser
session, signs in on the platform's own official page, and stays signed in between launches.

**Supported (18):**
- **Messaging:** WhatsApp (and WhatsApp Business), Telegram, Discord, Messenger, Snapchat
- **Social:** LinkedIn, X, Instagram, Facebook, Threads, TikTok, Reddit
- **Creators and streaming:** Twitch, Kick
- **Work and email:** Slack, Teams, Gmail, Outlook

Built with Electron 45, React 19 and TypeScript.

**Platforms.** Switchboard runs on macOS, Windows and Linux. The code already branches on
the platform (window chrome, menus, shortcuts), so the only per-OS part is the installer:

- macOS: `npm run dist` on a Mac -> `.dmg` and `.zip`
- Windows: `npm run dist:win` on Windows -> `Switchboard-<version>-setup.exe` and a portable `.exe`
- Linux: `npm run dist:linux` on Linux -> `.AppImage` and `.deb`

The easiest way to get all three at once is the bundled GitHub Actions workflow
(`.github/workflows/release.yml`): push a tag like `v1.3.0` and it builds macOS, Windows and
Linux on GitHub's runners and attaches every installer to a GitHub Release. Each OS is built on
its own runner, so the binaries are the real thing, not cross-compiled.

**Licensing.** Switchboard is sold at <https://multiaccount.space> as a 30-day free month that
becomes a one-time $20 charge. Dodo Payments issues the licence key at checkout and runs the
trial and the charge; the app only asks Dodo's public licence API whether a key is still valid.
There is no account, no server of ours, and no password stored anywhere.

`LICENSE_REQUIRED` in `src/shared/license.ts` is **false** until checkout is live, so the app
runs unlocked for everyone. Flip it to `true` the day the Dodo product goes live. Accounts people
have already added are never removed, whatever the licence says.

---

## Install on your Mac

You need **Node.js 20 or newer** once, to build the app. Get the LTS installer from
<https://nodejs.org> (or `brew install node`).

```bash
cd switchboard
./scripts/install-mac.sh
```

The script installs the build tools, builds `Switchboard.app` for your Mac (Apple Silicon or
Intel), copies it to **/Applications** and opens it. The first run takes a few minutes.

### Updating (keeps every account signed in)

Unzip the new version over the old folder and run the installer again:

```bash
cd ~ && unzip -oq ~/Downloads/switchboard-1.1.0.zip && cd ~/switchboard && bash scripts/install-mac.sh
```

Only the app in /Applications is replaced. Your accounts live in
`~/Library/Application Support/Switchboard`, which the new version reuses as-is. Before
installing, the script quits Switchboard cleanly and saves a backup copy of that folder to
`~/Library/Application Support/Switchboard Backups/` (the two newest backups are kept).

After an update macOS may ask whether Switchboard can use **"Switchboard Safe Storage"**.
Enter your Mac password and click **Always Allow**: that key unlocks your saved logins. (If you
ever click Deny by mistake, quit Switchboard, copy the latest backup folder back over
`Switchboard`, open the app again and choose Always Allow.)

Prefer to do it by hand?

```bash
npm ci
npm run dist          # creates dist/Switchboard-1.0.0-arm64.dmg (+ .zip)
```

### Moving to another Mac (keeps every account signed in)

On the old Mac:

```bash
bash ~/switchboard/scripts/transfer-export.sh
```

It quits Switchboard, reads the "Switchboard Safe Storage" key from your Keychain (macOS asks for
your password), and creates `~/Switchboard-Transfer.dmg`: an AES-256 encrypted image, with a
password you choose, that holds your accounts folder, the app, that key and an import script.
Nothing on the old Mac is changed. Copy the file to the new Mac (AirDrop or USB), open it, then:

```bash
bash "/Volumes/Switchboard Transfer/import.sh"
```

The key is what makes cookie-based logins (LinkedIn, Instagram, X, Gmail) work there; copying
the folder alone would sign those out. Afterwards, never use **Log out** on the old Mac: for most
services that ends the session on the server, which signs the new Mac out too. Don't run
Switchboard on both Macs at once, and delete the transfer file once everything works.

### First launch

1. **Add an account**: pick a platform, type a name (for example *Matt* or *Abhishek*), press
   **Add and sign in**.
2. **Sign in on the platform's own page.** WhatsApp and Telegram show a QR code to scan with your
   phone; LinkedIn, X and Instagram show their normal login forms. OTP and two-factor codes work
   exactly as in a browser. Keep WhatsApp's "Stay logged in on this browser" ticked.
3. macOS will ask to **allow notifications** for Switchboard. Allow them to get message alerts.
4. After you rebuild the app, macOS may ask whether Switchboard can use
   **"Switchboard Safe Storage"** in your Keychain. Click **Always Allow**. This key encrypts your
   saved sessions on disk; if you deny it, accounts will need to sign in again.

## Using it

| Action | How |
| --- | --- |
| Switch account | Click it in the sidebar, or **⌘1 … ⌘9**, or **⌘K** to search |
| Next / previous account | **Ctrl+Tab** / **Ctrl+Shift+Tab** |
| Add account | **⌘N**, the **+ Add account** button, or the **+** next to a platform name |
| Rename, mute, reorder, log out, remove | Right-click the account (or the **⋯** button in the toolbar) |
| Collapse the sidebar | Sidebar button in the toolbar, or **Ctrl+⌘S** |
| Reload / zoom | **⌘R**, **⌘+**, **⌘−**, **⌘0** (zoom is remembered per account) |
| Open the current page in your browser | **Open in browser** in the toolbar, or **⇧⌘O** |
| Settings | **⌘,** or the gear icon |

- **Unread badges** come from the site's tab title (for example "(3) WhatsApp"). The Dock icon
  shows the total across unmuted accounts.
- **Notifications** appear as native macOS notifications labelled with the account
  ("Matt · WhatsApp"). Clicking one jumps straight to that account. Mute any account from its
  right-click menu or the bell in the toolbar.
- **Closing the window** keeps Switchboard running in the background so messages keep arriving
  (change this in Settings). Quit with **⌘Q**.
- **If a site refuses to load**, Switchboard shows the reason with **Try again** and
  **Open in browser** buttons. It also retries on its own when your connection comes back or your
  Mac wakes from sleep, and recovers automatically from a crashed page.

## What is stored, and where

Everything stays on your Mac in `~/Library/Application Support/Switchboard/`:

- `switchboard-state.json`: account names, order, and your settings. **No passwords, no tokens.**
- `Partitions/acct-<id>/`: one folder per account holding that account's cookies, local storage
  and cache, exactly like a separate browser profile. Removing an account deletes its folder.

Switchboard never sees your password. Sign-in happens entirely on the platform's own page, inside
that account's private session.

## Security model

- **Hard session isolation.** Every account uses its own persistent Chromium partition
  (`persist:acct-<uuid>`). Cookies, storage, service workers and cache are never shared between
  accounts.
- **Encrypted cookies at rest.** The `EnableCookieEncryption` Electron fuse encrypts cookies with a
  key held in the macOS Keychain.
- **Websites run untouched.** Account pages get no preload and no injected script, so every
  built-in browser function is the real one, exactly as in Chrome. Anti-bot checks ("verify you
  are human") look for modified pages, and services forbid modifying their client. A test fails
  if any built-in function is ever replaced. Pages run sandboxed with context isolation and no
  Node.js, and the app's own UI accepts commands only from its own window.
- **Notifications without touching the page.** WhatsApp, Discord, Gmail, LinkedIn and X put an
  unread count in their title; Switchboard posts its own notification from that count, labelled
  with the account ("Work · WhatsApp, 3 new messages"), and tells the site notifications are off
  so there are no duplicates. Every other service keeps the browser's built-in notifications.
- **Minimal permissions.** Sites may write to the clipboard and go fullscreen, and show their own
  notifications where Switchboard is not already providing them.
  Microphone and camera are allowed only for the platform's own domain and still go through the
  macOS permission prompt. Everything else (location, USB, screen capture and so on) is denied.
- **Links.** Links to other websites open in your default browser. Sign-in popups (Google, Apple,
  Microsoft, Facebook) open in a small window that shares the account's session.
- **Hardened binary.** `RunAsNode`, `NODE_OPTIONS` and the Node inspector are disabled with
  Electron fuses. The UI ships with a strict Content-Security-Policy.
- **No automation.** No scraping, bulk messaging, automated outreach or login bypass. Switchboard
  only displays the official websites.

## Known limits

- **LinkedIn: multiple accounts, with a caveat.** Switchboard holds several LinkedIn accounts, each
  in its own session, like every other service. LinkedIn's own terms ask people to keep a single
  personal account, so that is a policy choice, not a technical one. To cap it again, set
  `maxAccounts` on `linkedin` in `src/shared/platforms.ts`.
- **Google sign-in** (Gmail, or "Continue with Google" on other sites) is occasionally refused by
  Google inside desktop apps. Use the platform's own email/phone login, or **Open in browser**.
- **Messenger** now lives at facebook.com/messages (Meta closed messenger.com in April 2026), so
  you sign in with a Facebook account.
- **Screen sharing** in Discord, Slack or Teams calls is not supported yet; voice and video are.
- **Unread badges** depend on the site putting a count in its title. WhatsApp, Gmail, Discord,
  LinkedIn and X do; if a site doesn’t, its built-in notifications still work.
- **Account-labelled notifications** say how many new messages arrived, not who sent them, because
  Switchboard no longer reads anything from inside the page. Some sites show a one-time "turn on
  notifications" banner; dismiss it.
- **Voice and video calls** work only where the platform supports them on the web.
- **Distribution.** The build is signed ad hoc, which is right for your own Mac. Other people get
  a macOS warning on first open and have to click **Open Anyway** in System Settings once; the
  download page on the website walks through it. To remove the warning, sign with an Apple
  Developer ID ($99/year) and notarize (set `mac.identity` and `hardenedRuntime: true` in
  `electron-builder.yml`). Homebrew will not accept unsigned casks after September 2026.

---

## Development

```bash
npm install
npm run dev          # hot-reloading dev build (uses a separate "Switchboard Dev" data folder)
npm run typecheck
npm test             # builds, then runs the end-to-end suite
npm run test:live    # optional: loads the real sites and checks each shows its sign-in page
OLD_ROOT=/path/to/previous/build npx playwright test tests/upgrade.spec.ts   # upgrade keeps sessions
```

The end-to-end suite drives the real app against local stand-in pages and checks: per-account
cookie and storage isolation, persistence across restarts, instant switching, view alignment,
unread badges (including Gmail-style "1,204" counts), native notifications and click-through,
muting, Discord accounts, the LinkedIn limit, external link
handling, the load-failure fallback, crash recovery, dialogs, rename/reorder, quick switch, theme,
removal, log-out, and that websites cannot reach the app's API.

## Architecture

```
┌──────────────────────────── BrowserWindow (one per app) ─────────────────────────────┐
│  UI renderer (React)                    │  WebContentsView per account               │
│  sidebar · toolbar · dialogs            │  partition persist:acct-<uuid>             │
│  preload/index.ts → window.switchboard  │  preload/service.ts (notification bridge)  │
└───────────────▲─────────────────────────┴───────────────▲────────────────────────────┘
                │ typed IPC (sender-checked)               │ notify / close only
┌───────────────┴──────────────────────────────────────────┴───────────────────────────┐
│ Main process                                                                         │
│  controller.ts  window, accounts, menus, settings, Dock badge                       │
│  views.ts       creates/positions/shows views, tracks title/unread/favicon/errors,   │
│                 link policy, auto-retry, crash recovery                              │
│  sessions.ts    partition naming, Chrome user agent, permission policy, wipe/delete │
│  notifications  web notifications → native macOS notifications                      │
│  store.ts       local JSON state, atomic writes                                      │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

The account pages are native views layered over the UI, so switching only flips visibility
(well under a millisecond in tests) and background accounts stay connected. When a dialog opens,
the UI shows a still picture of the current page and hides the live view, so dialogs never end up
underneath a website.

```
src/
  shared/platforms.ts   platform registry (URLs, domains, categories, limits) ← add platforms here
  shared/types.ts       shared types + IPC contract
  main/                 main process (see diagram)
  preload/index.ts      UI bridge (contextBridge)
  preload/service.ts    sandboxed notification bridge for website views
  renderer/src/         React UI (App, Sidebar, Toolbar, ViewHost, Dialogs)
tests/                  end-to-end tests + local fixture server
build/                  app icon, macOS entitlements
scripts/                install-mac.sh, make-icon.py
```

### Adding another platform

Add an entry to `PLATFORMS` and `PLATFORM_ORDER` in `src/shared/platforms.ts` (name, category,
home URL, domains, optional account limit). The sidebar, dialogs, menus and session handling
pick it up automatically. Never rename or remove an existing platform ID: it is stored in
people's saved accounts.
