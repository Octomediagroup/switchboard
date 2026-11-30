/**
 * Platform registry. Everything platform-specific lives here so adding or
 * tuning a service never means touching the window or view code.
 *
 * IDs are stored in users' saved state: never rename or remove an existing ID.
 */

export type PlatformId =
  | 'whatsapp'
  | 'telegram'
  | 'linkedin'
  | 'x'
  | 'instagram'
  | 'discord'
  | 'messenger'
  | 'facebook'
  | 'snapchat'
  | 'threads'
  | 'tiktok'
  | 'reddit'
  | 'twitch'
  | 'kick'
  | 'slack'
  | 'teams'
  | 'gmail'
  | 'outlook'

export type PlatformCategory = 'messaging' | 'social' | 'creators' | 'work'

export const CATEGORIES: { id: PlatformCategory; label: string }[] = [
  { id: 'messaging', label: 'Messaging' },
  { id: 'social', label: 'Social' },
  { id: 'creators', label: 'Creators & streaming' },
  { id: 'work', label: 'Work & email' }
]

export interface PlatformDef {
  id: PlatformId
  name: string
  category: PlatformCategory
  /** Page loaded when the account opens and when you press Home. */
  homeUrl: string
  /** Badge color for the fallback monogram (before the site's own icon is known). */
  color: string
  /** Text color on top of `color`. */
  ink: string
  /** Short letters for the fallback badge. */
  monogram: string
  /** Hostnames (and their subdomains) that belong to this platform. */
  hosts: string[]
  /** Maximum accounts allowed in one workspace. `null` = no limit. */
  maxAccounts: number | null
  /** Shown in the add-account dialog when relevant. */
  note?: string
}

const MICROSOFT_HOSTS = ['microsoft.com', 'microsoftonline.com', 'live.com', 'office.com', 'office365.com', 'cloud.microsoft', 'skype.com', 'outlook.com']

export const PLATFORMS: Record<PlatformId, PlatformDef> = {
  // ---------------------------------------------------------------- messaging
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    category: 'messaging',
    homeUrl: 'https://web.whatsapp.com/',
    color: '#1f9d55',
    ink: '#ffffff',
    monogram: 'WA',
    hosts: ['whatsapp.com', 'whatsapp.net'],
    maxAccounts: null,
    note: 'Works for WhatsApp and WhatsApp Business numbers. Keep "Stay logged in" ticked when you scan the code.'
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    category: 'messaging',
    homeUrl: 'https://web.telegram.org/a/',
    color: '#2a8bd6',
    ink: '#ffffff',
    monogram: 'TG',
    hosts: ['telegram.org'],
    maxAccounts: null
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    category: 'messaging',
    homeUrl: 'https://discord.com/app',
    color: '#5560d6',
    ink: '#ffffff',
    monogram: 'DC',
    hosts: ['discord.com', 'discordapp.com', 'discord.gg', 'discordapp.net'],
    maxAccounts: null
  },
  messenger: {
    id: 'messenger',
    name: 'Messenger',
    category: 'messaging',
    homeUrl: 'https://www.facebook.com/messages/',
    color: '#7b55e0',
    ink: '#ffffff',
    monogram: 'MS',
    hosts: ['facebook.com', 'messenger.com', 'fbcdn.net', 'fbsbx.com'],
    maxAccounts: null,
    note: 'Meta closed messenger.com in 2026, so Messenger opens your chats on facebook.com/messages. Sign in with your Facebook account.'
  },
  snapchat: {
    id: 'snapchat',
    name: 'Snapchat',
    category: 'messaging',
    homeUrl: 'https://www.snapchat.com/web',
    color: '#e8c400',
    ink: '#141414',
    monogram: 'SC',
    hosts: ['snapchat.com', 'snap.com', 'sc-cdn.net', 'sc-static.net'],
    maxAccounts: null
  },

  // ---------------------------------------------------------------- social
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    category: 'social',
    homeUrl: 'https://www.linkedin.com/feed/',
    color: '#1d5fa8',
    ink: '#ffffff',
    monogram: 'LI',
    hosts: ['linkedin.com'],
    maxAccounts: null,
    note: 'Each LinkedIn account runs in its own sealed session. LinkedIn asks people to keep one personal account, so use extra accounts carefully.'
  },
  x: {
    id: 'x',
    name: 'X',
    category: 'social',
    homeUrl: 'https://x.com/home',
    color: '#2b2f36',
    ink: '#ffffff',
    monogram: 'X',
    hosts: ['x.com', 'twitter.com'],
    maxAccounts: null
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    category: 'social',
    homeUrl: 'https://www.instagram.com/',
    color: '#c2336b',
    ink: '#ffffff',
    monogram: 'IG',
    hosts: ['instagram.com'],
    maxAccounts: null
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook',
    category: 'social',
    homeUrl: 'https://www.facebook.com/',
    color: '#1f5bd1',
    ink: '#ffffff',
    monogram: 'FB',
    hosts: ['facebook.com', 'fbcdn.net', 'fbsbx.com'],
    maxAccounts: null
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    category: 'social',
    homeUrl: 'https://www.threads.com/',
    color: '#30343b',
    ink: '#ffffff',
    monogram: 'TH',
    hosts: ['threads.com', 'threads.net'],
    maxAccounts: null
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    category: 'social',
    homeUrl: 'https://www.tiktok.com/',
    color: '#24262c',
    ink: '#ffffff',
    monogram: 'TT',
    hosts: ['tiktok.com', 'tiktokv.com', 'tiktokcdn.com'],
    maxAccounts: null
  },
  reddit: {
    id: 'reddit',
    name: 'Reddit',
    category: 'social',
    homeUrl: 'https://www.reddit.com/',
    color: '#d9481b',
    ink: '#ffffff',
    monogram: 'RD',
    hosts: ['reddit.com', 'redd.it', 'redditmedia.com', 'redditstatic.com'],
    maxAccounts: null
  },

  // ---------------------------------------------------------------- creators
  twitch: {
    id: 'twitch',
    name: 'Twitch',
    category: 'creators',
    homeUrl: 'https://www.twitch.tv/',
    color: '#7a4fd6',
    ink: '#ffffff',
    monogram: 'TW',
    hosts: ['twitch.tv', 'ttvnw.net', 'jtvnw.net'],
    maxAccounts: null
  },
  kick: {
    id: 'kick',
    name: 'Kick',
    category: 'creators',
    homeUrl: 'https://kick.com/',
    color: '#2f8f1a',
    ink: '#ffffff',
    monogram: 'KK',
    hosts: ['kick.com'],
    maxAccounts: null
  },

  // ---------------------------------------------------------------- work & email
  slack: {
    id: 'slack',
    name: 'Slack',
    category: 'work',
    homeUrl: 'https://app.slack.com/client',
    color: '#5a2a5c',
    ink: '#ffffff',
    monogram: 'SL',
    hosts: ['slack.com', 'slack-edge.com'],
    maxAccounts: null
  },
  teams: {
    id: 'teams',
    name: 'Teams',
    category: 'work',
    homeUrl: 'https://teams.microsoft.com/',
    color: '#4b53bc',
    ink: '#ffffff',
    monogram: 'MT',
    hosts: ['teams.microsoft.com', 'teams.live.com', ...MICROSOFT_HOSTS],
    maxAccounts: null
  },
  gmail: {
    id: 'gmail',
    name: 'Gmail',
    category: 'work',
    homeUrl: 'https://mail.google.com/mail/',
    color: '#c5362b',
    ink: '#ffffff',
    monogram: 'GM',
    hosts: ['google.com', 'googleusercontent.com', 'gstatic.com'],
    maxAccounts: null,
    note: 'Google occasionally refuses sign-in from desktop apps. If it does, use "Open in browser" for that account.'
  },
  outlook: {
    id: 'outlook',
    name: 'Outlook',
    category: 'work',
    homeUrl: 'https://outlook.office.com/mail/',
    color: '#1565c0',
    ink: '#ffffff',
    monogram: 'OL',
    hosts: MICROSOFT_HOSTS,
    maxAccounts: null,
    note: 'Works with personal Outlook/Hotmail and Microsoft 365 work accounts.'
  }
}

/**
 * Sidebar order. Existing platforms keep their original relative order so
 * ⌘1…⌘9 shortcuts don't move around for people upgrading.
 */
export const PLATFORM_ORDER: PlatformId[] = [
  'whatsapp',
  'telegram',
  'discord',
  'messenger',
  'snapchat',
  'linkedin',
  'x',
  'instagram',
  'facebook',
  'threads',
  'tiktok',
  'reddit',
  'twitch',
  'kick',
  'slack',
  'teams',
  'gmail',
  'outlook'
]

export function platformsIn(category: PlatformCategory): PlatformId[] {
  return PLATFORM_ORDER.filter((id) => PLATFORMS[id].category === category)
}

export function isPlatformId(value: unknown): value is PlatformId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLATFORMS, value)
}

/** Sign-in providers that platforms open in a popup ("Continue with Google/Apple/..."). */
export const AUTH_POPUP_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'idmsa.apple.com',
  'login.live.com',
  'login.microsoftonline.com',
  'facebook.com'
]

export function hostMatches(hostname: string, domains: string[]): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '')
  return domains.some((d) => h === d || h.endsWith('.' + d))
}

/**
 * Reads an unread count from a page title such as "(3) WhatsApp",
 * "(12+) Home / X" or Gmail's "Inbox (1,204) - name@gmail.com - Gmail".
 */
/**
 * Sites that put an unread count in their page title. For these, Switchboard
 * posts its own account-labelled notification from that count and tells the
 * site notifications are off, so there are no duplicates. Every other site keeps
 * the browser's own built-in notifications. Either way the page is never modified.
 */
export const TITLE_COUNT_PLATFORMS: ReadonlySet<PlatformId> = new Set<PlatformId>(['whatsapp', 'discord', 'gmail', 'linkedin', 'x'])

export function unreadFromTitle(title: string): number {
  const match = /\((\d{1,3}(?:,\d{3})*|\d{1,6})\+?\)/.exec(title)
  if (!match) return 0
  const n = Number.parseInt(match[1].replace(/,/g, ''), 10)
  return Number.isFinite(n) ? n : 0
}
