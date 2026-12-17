import type { SwfApi } from './index'

declare global {
  interface Window {
    swfApi: SwfApi
  }
}

export {}
