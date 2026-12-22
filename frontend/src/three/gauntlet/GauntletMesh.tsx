import { useEffect, useMemo } from 'react'
import type { InfinityStone, StoneId } from '../../types/thanos'
import { buildProceduralGauntlet, type BuiltProceduralGauntlet } from './buildGauntlet'
import { ORDERED_SOCKET_STONES } from './socketAnchors'

interface GauntletMeshProps {
  stones: InfinityStone[]
  activeStones: StoneId[]
  executing: boolean
  isSuccess: boolean
  /** 0..1 energy from the cinematic snap sequence. */
  snapEnergy?: number
  onBuilt?: (rig: BuiltProceduralGauntlet) => void
}

/**
 * Renders the procedural bronze-gold Infinity Gauntlet mesh hierarchy and updates
 * subtle socket bezel energy rings to match active AI telemetry.
 */
export function GauntletMesh({
  stones,
  activeStones,
  executing,
  isSuccess,
  snapEnergy = 0,
  onBuilt,
}: GauntletMeshProps) {
  const gauntlet = useMemo(() => buildProceduralGauntlet(), [])

  useEffect(() => {
    onBuilt?.(gauntlet)
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('debugSnap')
    ) {
      ;(window as unknown as { __thanosGauntletDebug?: unknown }).__thanosGauntletDebug = {
        built: true,
        sockets: Object.keys(gauntlet.sockets),
      }
    }
  }, [gauntlet, onBuilt])

  useEffect(() => {
    return () => {
      gauntlet.dispose()
    }
  }, [gauntlet])

  useEffect(() => {
    const activeSet = new Set(activeStones)
    for (const stoneId of ORDERED_SOCKET_STONES) {
      const socket = gauntlet.sockets[stoneId]
      const meta = stones.find((s) => s.id === stoneId)
      const isActive = activeSet.has(stoneId)
      if (meta) {
        socket.glowMat.color.set(meta.hex_color)
      }
      const baseOpacity =
        isSuccess
          ? 0.35
          : executing
            ? isActive
              ? 0.85
              : 0.32
            : 0.16
      socket.glowMat.opacity = Math.min(1, baseOpacity + snapEnergy * 0.65)
    }
  }, [gauntlet, stones, activeStones, executing, isSuccess, snapEnergy])

  return <primitive object={gauntlet.root} />
}
