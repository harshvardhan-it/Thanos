import { useEffect, useState } from 'react'
import type { StoneId } from '../types/thanos'
import { GAUNTLET_GLB_PATH } from './assetManifest'

export interface AssetAvailabilityState {
  checked: boolean
  gauntletReady: boolean
  stonesReady: Record<StoneId, boolean>
}

const INITIAL_STONES_READY: Record<StoneId, boolean> = {
  mind: true,
  reality: true,
  space: true,
  soul: true,
  time: true,
  power: true,
}

async function probeBinaryAsset(url: string, defaultOnNetworkError: boolean): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' })
    if (!res.ok) return res.status >= 500 ? defaultOnNetworkError : false
    const ctype = (res.headers.get('content-type') || '').toLowerCase()
    // Vite SPA fallback serves index.html (text/html) for missing files in public/
    if (ctype.includes('text/html')) return false
    return true
  } catch {
    return defaultOnNetworkError
  }
}

export function useAssetAvailability(): AssetAvailabilityState {
  const [state, setState] = useState<AssetAvailabilityState>({
    checked: false,
    gauntletReady: false,
    stonesReady: INITIAL_STONES_READY,
  })

  useEffect(() => {
    let active = true

    async function checkAll() {
      const gauntletOk = await probeBinaryAsset(GAUNTLET_GLB_PATH, false)
      if (!active) return

      setState({
        checked: true,
        gauntletReady: gauntletOk,
        stonesReady: INITIAL_STONES_READY,
      })
    }

    void checkAll()
    return () => {
      active = false
    }
  }, [])

  return state
}
