/** Licence settings. */

/**
 * Switchboard is sold as a 30-day free month, taken on the website, which then
 * becomes a one-time charge. The trial and the charge both live in Dodo
 * Payments: the key it issues at checkout is what unlocks the app, and Dodo
 * disables that key if the trial is cancelled or refunded.
 *
 * Until checkout is live this stays false, so the app runs unlocked for
 * everyone. Flipping it to true turns the key into a requirement.
 */
export const LICENSE_REQUIRED = false

/** Free days before the one-time charge. Shown in the app; Dodo enforces it. */
export const TRIAL_DAYS = 30

/** Price shown in the app. The website is the source of truth for checkout. */
export const PRICE = '$20'

/** Opens the website's buy page, which forwards to the current checkout link. */
export const BUY_URL = 'https://multiaccount.space/buy'
export const SITE_URL = 'https://multiaccount.space'
export const MANAGE_URL = 'https://multiaccount.space/manage'

/** Dodo Payments public licence API (no secret key involved). */
export const LICENSE_API = 'https://live.dodopayments.com'

export interface LicenseInfo {
  /** 'licensed' once a key is active on this Mac. */
  plan: 'unlicensed' | 'licensed'
  /** Last characters of the key, for display. */
  keyHint: string | null
  email: string | null
  activatedAt: number | null
  /** False while checkout isn't live: the app runs without a key. */
  required: boolean
}

export type ActivateResult = { ok: true } | { ok: false; error: string }
