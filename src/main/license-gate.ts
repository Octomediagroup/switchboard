import { app } from 'electron'
import { LICENSE_REQUIRED } from '@shared/license'

/**
 * Whether a licence key is needed to add accounts.
 *
 * Checkout isn't live yet, so this is off and the app runs unlocked. Tests
 * turn it on with SWITCHBOARD_REQUIRE_LICENSE; that override is ignored in a
 * packaged build, so it can't be used to change a real install's behaviour.
 */
export function licenseRequired(): boolean {
  if (!app.isPackaged && process.env.SWITCHBOARD_REQUIRE_LICENSE === '1') return true
  return LICENSE_REQUIRED
}
