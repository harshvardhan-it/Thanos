import { Canvas } from '@react-three/fiber'
import { ChamberStoneScene } from './ChamberStoneScene'
import type { StoneId } from '../types/thanos'

interface StoneGemCanvasProps {
  stoneId: StoneId
  hovered: boolean
  assembled: boolean
  reducedMotion: boolean
}

/**
 * One small WebGL viewport per chamber. This avoids the shared `View` scissor
 * problem when six card tracks plus the hero share a single canvas: each gem
 * gets its own camera and cannot be clipped by another panel.
 */
export function StoneGemCanvas({
  stoneId,
  hovered,
  assembled,
  reducedMotion,
}: StoneGemCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0.05, 2.05], fov: 38 }}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    >
      <ChamberStoneScene
        stoneId={stoneId}
        hovered={hovered}
        assembled={assembled}
        reducedMotion={reducedMotion}
      />
    </Canvas>
  )
}