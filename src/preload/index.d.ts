import type { SwitchboardAPI } from '../shared/types'

declare global {
  interface Window {
    switchboard: SwitchboardAPI
  }
}

export {}
