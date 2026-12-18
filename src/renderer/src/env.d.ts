/// <reference types="vite/client" />

import type { BondlineApi } from '@shared/types'

declare global {
  interface Window {
    bondline: BondlineApi
  }
}

export {}
