import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { Canvas, createPortal, useFrame } from '@react-three/fiber'
import { PerspectiveCamera, View } from '@react-three/drei'
import { StudioEnvironment } from './StudioEnvironment'
import * as THREE from 'three'
import { ATELIER_STONE_COLORS, ATELIER_STONE_ORDER } from '../data/stoneLore'
import type { ExecutionTelemetry, InfinityStone, StoneId } from '../types/thanos'
import { ChamberStoneScene } from './ChamberStoneScene'
import {
  cloneAndPrepareGem,
} from './gemMaterial'
import { GauntletMesh } from './gauntlet/GauntletMesh'
import type { BuiltProceduralGauntlet } from './gauntlet/buildGauntlet'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  computeSocketGemFit,
} from './gauntlet/socketAnchors'
import { normalisedTransform } from './normalize'
import type { AssetAvailabilityState } from './useAssetAvailability'

export type InspectGauntletAngle =
  | 'front'
  | 'rear'
  | 'left'
  | 'right'
  | 'three_quarter'
  | 'sockets'

const INSPECT_ANGLE_PRESETS: Record<
  InspectGauntletAngle,
  { rotation: [number, number, number]; cameraPos: [number, number, number]; fov: number }
> = {
  front: { rotation: [0, 0, 0], cameraPos: [0, 0.0, 4.75], fov: 36 },
  rear: { rotation: [0, Math.PI, 0], cameraPos: [0, 0.0, 4.75], fov: 36 },
  left: { rotation: [0, Math.PI / 2, 0], cameraPos: [0, 0.0, 4.75], fov: 36 },
  right: { rotation: [0, -Math.PI / 2, 0], cameraPos: [0, 0.0, 4.75], fov: 36 },
  three_quarter: { rotation: [0.14, -0.58, 0.04], cameraPos: [0, 0.0, 4.65], fov: 36 },
  sockets: { rotation: [0.22, -0.22, 0], cameraPos: [0.02, 0.16, 2.24], fov: 35 },
}

interface AtelierCollectionStageProps {
  stones: InfinityStone[]
  telemetry: ExecutionTelemetry
  assets: AssetAvailabilityState
  assembledStones: StoneId[]
  gauntletFocusView: boolean
  reducedMotion: boolean
  gauntletTrackRef: MutableRefObject<HTMLDivElement | null>
  stoneTrackRefs?: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  hoveredStone?: StoneId | null
  inspectAngle?: InspectGauntletAngle | null
}

class ViewErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    return this.state.hasError ? null : this.props.children
  }
}

function useTrackHasSize(trackRef: MutableRefObject<HTMLElement | null>): boolean {
  const [hasSize, setHasSize] = useState(false)

  useEffect(() => {
    const el = trackRef.current
    if (!el) {
      setHasSize(false)
      return
    }
    const check = () => {
      const rect = el.getBoundingClientRect()
      setHasSize(rect.width > 4 && rect.height > 4)
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [trackRef, trackRef.current])

  return hasSize
}

function StoneTrackView({
  stoneId,
  trackRef,
  hovered,
  assembled,
  reducedMotion,
}: {
  stoneId: StoneId
  trackRef: MutableRefObject<HTMLDivElement | null>
  hovered: boolean
  assembled: boolean
  reducedMotion: boolean
}) {
  const hasSize = useTrackHasSize(trackRef as MutableRefObject<HTMLElement | null>)
  if (!trackRef.current) return null

  return (
    <View track={trackRef as MutableRefObject<HTMLElement>} visible={hasSize}>
      <Suspense fallback={null}>
        <ChamberStoneScene
          stoneId={stoneId}
          hovered={hovered}
          assembled={assembled}
          reducedMotion={reducedMotion}
        />
      </Suspense>
    </View>
  )
}

function GauntletTrackView({
  trackRef,
  stones,
  assembledStones,
  activeStones,
  gauntletFocusView,
  reducedMotion,
  stonesReady,
}: {
  trackRef: MutableRefObject<HTMLDivElement | null>
  stones: InfinityStone[]
  assembledStones: StoneId[]
  activeStones: StoneId[]
  gauntletFocusView: boolean
  reducedMotion: boolean
  stonesReady: Record<StoneId, boolean>
}) {
  const hasSize = useTrackHasSize(trackRef as MutableRefObject<HTMLElement | null>)
  if (!trackRef.current) return null

  return (
    <View track={trackRef as MutableRefObject<HTMLElement>} visible={hasSize}>
      <Suspense fallback={null}>
        <HeroGauntletScene
          stones={stones}
          assembledStones={assembledStones}
          activeStones={activeStones}
          gauntletFocusView={gauntletFocusView}
          reducedMotion={reducedMotion}
          stonesReady={stonesReady}
        />
      </Suspense>
    </View>
  )
}

function MountedStoneInHeroSocket({
  stoneId,
  allUnited,
  gemAnchor,
}: {
  stoneId: StoneId
  allUnited: boolean
  gemAnchor: THREE.Group
}) {
  const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
  const colorHex = ATELIER_STONE_COLORS[stoneId]

  const { clone, norm, fitScale, dispose } = useMemo(() => {
    const res = cloneAndPrepareGem(new THREE.Object3D(), colorHex, {
      coreIntensity: allUnited ? 2.6 : 2.1,
      stoneId,
    })
    const computedNorm = normalisedTransform(res.clone, anchor.targetGemHeight)
    const fit = computeSocketGemFit(res.clone, computedNorm.scale, anchor)
    return { ...res, norm: computedNorm, fitScale: fit }
  }, [colorHex, anchor, stoneId, allUnited])

  useEffect(() => {
    return () => dispose()
  }, [dispose])

  return createPortal(
    <group scale={fitScale}>
      <group scale={norm.scale} position={norm.position}>
        <primitive object={clone} />
      </group>
    </group>,
    gemAnchor
  )
}

function HeroGauntletScene({
  stones,
  assembledStones,
  activeStones,
  gauntletFocusView,
  reducedMotion,
  stonesReady,
  inspectAngle = null,
}: {
  stones: InfinityStone[]
  assembledStones: StoneId[]
  activeStones: StoneId[]
  gauntletFocusView: boolean
  reducedMotion: boolean
  stonesReady: Record<StoneId, boolean>
  inspectAngle?: InspectGauntletAngle | null
}) {
  const groupRef = useRef<THREE.Group>(null)
  const [builtRig, setBuiltRig] = useState<BuiltProceduralGauntlet | null>(null)
  const handleBuilt = useCallback((rig: BuiltProceduralGauntlet) => {
    setBuiltRig(rig)
  }, [])
  const allUnited = assembledStones.length >= 6
  const inspectPreset = inspectAngle ? INSPECT_ANGLE_PRESETS[inspectAngle] : null

  useFrame((state) => {
    if (!groupRef.current) return
    if (inspectPreset) {
      groupRef.current.position.set(0, -0.02, 0)
      groupRef.current.rotation.set(...inspectPreset.rotation)
      return
    }
    if (reducedMotion) {
      groupRef.current.position.y = 0.0
      groupRef.current.rotation.y = gauntletFocusView ? -0.22 : -0.1
      return
    }
    const t = state.clock.elapsedTime
    groupRef.current.position.y = 0.0 + Math.sin(t * 1.1) * 0.022
    groupRef.current.rotation.y =
      (gauntletFocusView ? -0.22 : -0.1) + Math.sin(t * 0.65) * 0.06
  })

  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={inspectPreset ? inspectPreset.cameraPos : [0, 0.02, gauntletFocusView ? 3.55 : 4.22]}
        fov={inspectPreset ? inspectPreset.fov : 37}
      />
      <ambientLight intensity={0.48} color="#fff2d8" />
      <hemisphereLight args={['#ffe8bd', '#2d1e0d', 0.9]} />
      <directionalLight position={[3.2, 4.4, 4.2]} intensity={2.6} color="#ffedc4" />
      <directionalLight position={[0.4, 0.8, 4.8]} intensity={1.6} color="#ffe0ad" />
      <directionalLight position={[-3.6, 1.6, 2.2]} intensity={1.15} color="#b4ceff" />
      <directionalLight position={[-0.6, 3.0, -3.8]} intensity={1.85} color="#f5b942" />
      <directionalLight position={[2.8, -1.2, -3.6]} intensity={1.2} color="#ffd79c" />

      {allUnited && (
        <pointLight position={[0, 0.1, 1.5]} intensity={2.2} distance={4} color="#c6a15b" />
      )}

      <StudioEnvironment />

      <group
        ref={groupRef}
        position={[0, inspectPreset ? 0.0 : 0.0, 0]}
        rotation={inspectPreset ? inspectPreset.rotation : [0.04, -0.1, 0]}
        scale={inspectPreset ? 0.94 : gauntletFocusView ? 0.95 : 0.91}
      >
        <GauntletMesh
          stones={stones}
          activeStones={activeStones.length > 0 ? activeStones : assembledStones}
          executing={assembledStones.length > 0}
          isSuccess={false}
          onBuilt={handleBuilt}
        />
        {builtRig &&
          ORDERED_SOCKET_STONES.map((stoneId) => {
            if (!assembledStones.includes(stoneId) || (!inspectAngle && !stonesReady[stoneId])) {
              return null
            }
            return (
              <Suspense key={stoneId} fallback={null}>
                <MountedStoneInHeroSocket
                  stoneId={stoneId}
                  allUnited={allUnited}
                  gemAnchor={builtRig.sockets[stoneId].gemAnchor}
                />
              </Suspense>
            )
          })}
      </group>
    </>
  )
}



/**
 * Renders the Infinity Gauntlet hero stage AND all six Stone chamber 3D crystals directly
 * inside their corresponding DOM chamber boxes via a single shared WebGL context (`View.Port`).
 */
export function AtelierCollectionStage({
  stones,
  telemetry,
  assets,
  assembledStones,
  gauntletFocusView,
  reducedMotion,
  gauntletTrackRef,
  stoneTrackRefs,
  hoveredStone = null,
  inspectAngle = null,
}: AtelierCollectionStageProps) {
  const [mounted, setMounted] = useState(false)
  const [tracksReady, setTracksReady] = useState(false)
  const [contextLost, setContextLost] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    setMounted(true)
    // Refs are assigned during the commit, after the first render. Re-render
    // once more so `<View>` can mount its tracked 3D scenes inside the cards.
    const id = window.setTimeout(() => setTracksReady(true), 0)
    return () => {
      window.clearTimeout(id)
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!contextLost || attempt >= 2) return
    const timer = window.setTimeout(() => {
      cleanupRef.current?.()
      cleanupRef.current = null
      setContextLost(false)
      setAttempt((prev) => prev + 1)
    }, 650)
    return () => window.clearTimeout(timer)
  }, [contextLost, attempt])

  if (inspectAngle) {
    return (
      <ViewErrorBoundary>
        <div
          data-testid={`gauntlet-inspect-${inspectAngle}`}
          className="fixed inset-0 z-40"
        >
          <Canvas
            dpr={[1, 1.5]}
            resize={{ debounce: 0 }}
            gl={{
              antialias: true,
              alpha: true,
              powerPreference: 'high-performance',
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.16,
            }}
          >
            <Suspense fallback={null}>
              <HeroGauntletScene
                stones={stones}
                assembledStones={assembledStones}
                activeStones={assembledStones}
                gauntletFocusView
                reducedMotion
                stonesReady={assets.stonesReady}
                inspectAngle={inspectAngle}
              />
            </Suspense>
          </Canvas>
          <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-[#C6A15B]/35 bg-[#0b0a0c]/85 px-4 py-1.5 font-mono text-[11px] tracking-[0.22em] text-[#C6A15B] uppercase">
            Gauntlet Geometry Review · {inspectAngle.replace('_', '-')}
          </div>
        </div>
      </ViewErrorBoundary>
    )
  }

  return (
    <ViewErrorBoundary>
      {mounted && (
        <Canvas
          key={`atelier-canvas-${attempt}`}
          dpr={attempt === 0 ? [1, 1.5] : 1}
          resize={{ debounce: 50 }}
          gl={{
            antialias: attempt === 0,
            alpha: true,
            powerPreference: 'default',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.16,
          }}
          onCreated={({ gl }) => {
            const canvas = gl.domElement
            const onLost = (event: Event) => {
              event.preventDefault()
              setContextLost(true)
            }
            const onRestored = () => {
              setContextLost(false)
            }
            canvas.addEventListener('webglcontextlost', onLost, false)
            canvas.addEventListener('webglcontextrestored', onRestored, false)
            cleanupRef.current = () => {
              canvas.removeEventListener('webglcontextlost', onLost, false)
              canvas.removeEventListener('webglcontextrestored', onRestored, false)
            }
          }}
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 15,
            opacity: contextLost ? 0 : 1,
          }}
        >
          {tracksReady && (
            <GauntletTrackView
              trackRef={gauntletTrackRef}
              stones={stones}
              assembledStones={assembledStones}
              activeStones={telemetry.activeStones}
              gauntletFocusView={gauntletFocusView}
              reducedMotion={reducedMotion}
              stonesReady={assets.stonesReady}
            />
          )}
          {tracksReady &&
            stoneTrackRefs &&
            ATELIER_STONE_ORDER.map((stoneId) => {
              if (!assets.stonesReady[stoneId]) return null
              return (
                <StoneTrackView
                  key={stoneId}
                  stoneId={stoneId}
                  trackRef={stoneTrackRefs[stoneId]}
                  hovered={hoveredStone === stoneId}
                  assembled={assembledStones.includes(stoneId)}
                  reducedMotion={reducedMotion}
                />
              )
            })}
        </Canvas>
      )}
    </ViewErrorBoundary>
  )
}

/**
 * Single shared WebGL `<Canvas>` rendering all six chamber gems via `<View>`
 * when the hero gauntlet is temporarily using `CosmicAtelierCanvas` (e.g. Gauntlet focus mode).
 */
export function SharedStoneViewsCanvas({
  stoneTrackRefs,
  stonesReady,
  hoveredStone = null,
  assembledStones,
  reducedMotion,
}: {
  stoneTrackRefs: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  stonesReady: Record<StoneId, boolean>
  hoveredStone?: StoneId | null
  assembledStones: StoneId[]
  reducedMotion: boolean
}) {
  const [tracksReady, setTracksReady] = useState(false)
  const [contextLost, setContextLost] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const id = window.setTimeout(() => setTracksReady(true), 0)
    return () => {
      window.clearTimeout(id)
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!contextLost || attempt >= 2) return
    const timer = window.setTimeout(() => {
      cleanupRef.current?.()
      cleanupRef.current = null
      setContextLost(false)
      setAttempt((prev) => prev + 1)
    }, 650)
    return () => window.clearTimeout(timer)
  }, [contextLost, attempt])

  return (
    <ViewErrorBoundary>
      <Canvas
        key={`shared-stones-canvas-${attempt}`}
        dpr={attempt === 0 ? [1, 1.5] : 1}
        resize={{ debounce: 50 }}
        gl={{
          antialias: attempt === 0,
          alpha: true,
          powerPreference: 'default',
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement
          const onLost = (event: Event) => {
            event.preventDefault()
            setContextLost(true)
          }
          const onRestored = () => {
            setContextLost(false)
          }
          canvas.addEventListener('webglcontextlost', onLost, false)
          canvas.addEventListener('webglcontextrestored', onRestored, false)
          cleanupRef.current = () => {
            canvas.removeEventListener('webglcontextlost', onLost, false)
            canvas.removeEventListener('webglcontextrestored', onRestored, false)
          }
        }}
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 15,
          opacity: contextLost ? 0 : 1,
        }}
      >
        {tracksReady &&
          ATELIER_STONE_ORDER.map((stoneId) => {
            if (!stonesReady[stoneId]) return null
            return (
              <StoneTrackView
                key={stoneId}
                stoneId={stoneId}
                trackRef={stoneTrackRefs[stoneId]}
                hovered={hoveredStone === stoneId}
                assembled={assembledStones.includes(stoneId)}
                reducedMotion={reducedMotion}
              />
            )
          })}
      </Canvas>
    </ViewErrorBoundary>
  )
}
