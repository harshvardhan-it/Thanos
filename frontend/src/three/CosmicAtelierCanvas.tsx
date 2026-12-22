import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber'
import {
  ContactShadows,
  useGLTF,
} from '@react-three/drei'
import { StudioEnvironment } from './StudioEnvironment'
import gsap from 'gsap'
import * as THREE from 'three'
import type { ExecutionTelemetry, InfinityStone, StoneId } from '../types/thanos'
import { ATELIER_STONE_COLORS } from '../data/stoneLore'
import { GAUNTLET_GLB_PATH } from './assetManifest'
import { normalisedTransform } from './normalize'
import { cloneAndPrepareGem, updatePreparedGemGlow } from './gemMaterial'
import { GauntletMesh } from './gauntlet/GauntletMesh'
import type { BuiltProceduralGauntlet } from './gauntlet/buildGauntlet'
import { GauntletSnapAnimation, type SnapPhase } from './gauntlet/GauntletSnapAnimation'
import { GauntletEffects } from './gauntlet/GauntletEffects'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  computeSocketGemFit,
  validateGlbSockets,
} from './gauntlet/socketAnchors'
import {
  computeFlightLandingMatrix,
  decomposeFlightLanding,
} from './landingTransform'
import {
  GAUNTLET_ALTAR_POSITION,
  GAUNTLET_ALTAR_ROTATION,
  GAUNTLET_ALTAR_SCALE,
  getChamberTransform,
  getExecutionAltarPose,
  solveCubicBezier,
} from './chamberLayout'
import {
  AtelierCameraController,
  type AtelierCameraMode,
} from './AtelierCameraController'
import { ChamberVault } from './ChamberVault'
import { ExecutionAura, ExecutionFloorGlow, EnergyTrails } from './ExecutionAtmosphere'
import type { AssetAvailabilityState } from './useAssetAvailability'

export interface CosmicAtelierCanvasProps {
  stones: InfinityStone[]
  telemetry: ExecutionTelemetry
  assets: AssetAvailabilityState
  hoveredStone: StoneId | null
  inspectedStone: StoneId | null
  assembledStones: StoneId[]
  assemblingStone: StoneId | null
  flyingExecutionStones?: StoneId[]
  landedExecutionStones?: StoneId[]
  allUnited: boolean
  cameraMode: AtelierCameraMode
  executionMode?: boolean
  isMobile: boolean
  reducedMotion: boolean
  onSelectStone: (stone: InfinityStone) => void
  onHoverStone: (stoneId: StoneId | null) => void
  onAssemblyComplete: (stoneId: StoneId) => void
  onExecutionStoneLanded?: (stoneId: StoneId) => void
  onSnapContact?: () => void
  onSnapSequenceComplete?: () => void
}

class ThreeErrorBoundary extends Component<
  { fallback: ReactNode; resetKey?: number; onError?: (err: Error) => void; children: ReactNode },
  { hasError: boolean; lastResetKey?: number }
> {
  state: { hasError: boolean; lastResetKey?: number } = { hasError: false, lastResetKey: undefined }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  static getDerivedStateFromProps(
    props: { resetKey?: number },
    state: { hasError: boolean; lastResetKey?: number },
  ) {
    if (props.resetKey !== state.lastResetKey) {
      return { hasError: false, lastResetKey: props.resetKey }
    }
    return null
  }

  componentDidCatch(error: Error) {
    console.warn('[THANOS 3D] Execution stage error:', error)
    this.props.onError?.(error)
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}

function MountedSocketGem({
  stoneId,
  isActive,
  allUnited,
  isSuccess,
  gemAnchor,
  reducedMotion,
}: {
  stoneId: StoneId
  isActive: boolean
  allUnited: boolean
  isSuccess: boolean
  gemAnchor: THREE.Group
  reducedMotion: boolean
}) {
  const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
  const colorHex = ATELIER_STONE_COLORS[stoneId]

  // Start at the flight's landing glow so the remount is visually continuous; the
  // effect below eases into the active/success/inactive target.
  const { clone, materials, norm, fitScale, dispose } = useMemo(() => {
    const res = cloneAndPrepareGem(new THREE.Object3D(), colorHex, { coreIntensity: 2.25, stoneId })
    const computedNorm = normalisedTransform(res.clone, anchor.targetGemHeight)
    const fit = computeSocketGemFit(res.clone, computedNorm.scale, anchor)
    updatePreparedGemGlow(res.materials, 2.25, 0.34, 1)
    return { ...res, norm: computedNorm, fitScale: fit }
  }, [colorHex, anchor, stoneId])

  const glowRef = useRef({ core: 2.25, shell: 0.34, opacity: 1 })

  useEffect(() => {
    return () => {
      dispose()
    }
  }, [dispose])

  useEffect(() => {
    updatePreparedGemGlow(
      materials,
      glowRef.current.core,
      glowRef.current.shell,
      glowRef.current.opacity,
    )
    const core = isSuccess ? 2.75 : isActive || allUnited ? 2.35 : 1.55
    const shell = isSuccess ? 0.4 : isActive || allUnited ? 0.34 : 0.2
    const tl = gsap.timeline({ delay: reducedMotion ? 0 : 0.12 })
    tl.to(
      glowRef.current,
      {
        core,
        shell,
        opacity: 1,
        duration: reducedMotion ? 0.01 : 0.55,
        ease: 'power2.out',
        onUpdate: () =>
          updatePreparedGemGlow(
            materials,
            glowRef.current.core,
            glowRef.current.shell,
            glowRef.current.opacity,
          ),
      },
      0,
    )
    return () => {
      tl.kill()
    }
  }, [materials, isActive, allUnited, isSuccess, reducedMotion])

  return createPortal(
    <group scale={fitScale}>
      <group scale={norm.scale} position={norm.position}>
        <primitive object={clone} />
      </group>
    </group>,
    gemAnchor
  )
}

/**
 * Continuous world-space flight from the originating chamber pedestal straight
 * into the live Gauntlet socket transform. Handles both manual 1-stone assembly
 * and coordinated staggered six-stone execution waves.
 */
function WorldSpaceFlightGem({
  stoneId,
  gauntletGroupRef,
  rigRef,
  assemblyStartRef,
  sharedCameraCurve,
  delaySec = 0,
  durationSec = 1.35,
  isMobile,
  reducedMotion,
  executionMode = false,
  onComplete,
}: {
  stoneId: StoneId
  gauntletGroupRef: React.RefObject<THREE.Group>
  rigRef: React.MutableRefObject<BuiltProceduralGauntlet | null>
  assemblyStartRef?: React.MutableRefObject<number | null>
  sharedCameraCurve?: THREE.QuadraticBezierCurve3
  delaySec?: number
  durationSec?: number
  isMobile: boolean
  reducedMotion: boolean
  executionMode?: boolean
  onComplete: (stoneId: StoneId) => void
}) {
  const { size } = useThree()
  const aspect = size.width / Math.max(size.height, 1)
  const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
  const chamber = useMemo(
    () => getChamberTransform(stoneId, isMobile, aspect, executionMode ? 'execution' : 'overview'),
    [stoneId, isMobile, aspect, executionMode]
  )
  const colorHex = ATELIER_STONE_COLORS[stoneId]

  const flightRef = useRef<THREE.Group>(null)
  const spinRef = useRef<THREE.Group>(null)
  const localStartRef = useRef<number | null>(null)
  const doneRef = useRef(false)
  const localCurve = useMemo(
    () =>
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(...chamber.crystalPosition),
        new THREE.Vector3(0, 1, 1),
        new THREE.Vector3(...GAUNTLET_ALTAR_POSITION)
      ),
    [chamber.crystalPosition]
  )

  const { clone, materials, norm, socketNormalized, socketFit, dispose } = useMemo(() => {
    const res = cloneAndPrepareGem(new THREE.Object3D(), colorHex, { coreIntensity: 2.9, stoneId })
    // Normalized at targetHeight 0.96 (matches open cosmic crystal size); smoothly interpolated to socket size in flight
    const computedNorm = normalisedTransform(res.clone, 0.96)
    const socketNormalized = normalisedTransform(res.clone, anchor.targetGemHeight)
    const fit = computeSocketGemFit(res.clone, socketNormalized.scale, anchor)
    return {
      ...res,
      norm: computedNorm,
      socketNormalized,
      socketFit: new THREE.Vector3(fit[0], fit[1], fit[2]),
    }
  }, [colorHex, stoneId, anchor])

  useEffect(() => {
    return () => {
      dispose()
    }
  }, [dispose])

  const startQuat = useMemo(() => new THREE.Quaternion(), [])
  const tmpPos = useMemo(() => new THREE.Vector3(), [])
  const tmpQuat = useMemo(() => new THREE.Quaternion(), [])

  useEffect(() => {
    doneRef.current = false
    localStartRef.current = null
  }, [stoneId, delaySec])

  useFrame((state) => {
    const group = flightRef.current
    const altar = gauntletGroupRef.current
    if (!group || !altar || doneRef.current) return

    if (localStartRef.current == null) {
      localStartRef.current = state.clock.elapsedTime
    }
    if (assemblyStartRef && assemblyStartRef.current == null) {
      assemblyStartRef.current = localStartRef.current
    }

    // Refresh the exact landing transform every frame so the floating Gauntlet stays synchronized.
    // The flight and mounted gem use different normalizations (chamber height vs socket target +
    // per-stone fit); composing them here prevents a scale/position pop at the snap.
    const gemAnchor = rigRef.current?.sockets[stoneId]?.gemAnchor
    if (!gemAnchor) return
    gemAnchor.updateWorldMatrix(true, false)
    const landing = decomposeFlightLanding(
      computeFlightLandingMatrix({
        gemAnchorWorld: gemAnchor.matrixWorld.clone(),
        socketFit,
        socketNormalized,
        flightNormalized: norm,
      }),
    )
    localCurve.v0.set(...chamber.crystalPosition)
    localCurve.v2.copy(landing.position)
    localCurve.v1.set(
      (localCurve.v0.x + localCurve.v2.x) * 0.45,
      Math.max(localCurve.v0.y, localCurve.v2.y) + (executionMode ? 1.15 : 0.95),
      Math.max(localCurve.v0.z, localCurve.v2.z) + 1.25,
    )

    if (sharedCameraCurve) {
      sharedCameraCurve.v0.copy(localCurve.v0)
      sharedCameraCurve.v1.copy(localCurve.v1)
      sharedCameraCurve.v2.copy(localCurve.v2)
    }

    const elapsedSinceStart = state.clock.elapsedTime - localStartRef.current
    if (elapsedSinceStart < delaySec) {
      // Wait cleanly in originating chamber before staggered launch
      group.position.set(...chamber.crystalPosition)
      group.quaternion.copy(startQuat)
      group.scale.set(1, 1, 1)
      return
    }

    const elapsed = elapsedSinceStart - delaySec
    const dur = reducedMotion ? 0.04 : durationSec
    const rawT = Math.min(1, elapsed / dur)
    const eased = solveCubicBezier(rawT, 0.55, 0, 0.22, 1)

    localCurve.getPoint(eased, tmpPos)
    group.position.copy(tmpPos)

    tmpQuat.slerpQuaternions(startQuat, landing.quaternion, eased)
    group.quaternion.copy(tmpQuat)

    const sx = THREE.MathUtils.lerp(1, landing.scale.x, eased)
    const sy = THREE.MathUtils.lerp(1, landing.scale.y, eased)
    const sz = THREE.MathUtils.lerp(1, landing.scale.z, eased)
    group.scale.set(sx, sy, sz)

    if (spinRef.current && !reducedMotion) {
      spinRef.current.rotation.y = (1 - eased) * Math.PI * 2.2
    }

    updatePreparedGemGlow(materials, 2.25 + Math.sin(rawT * Math.PI) * 0.6, 0.34, 1)

    if (rawT >= 1 && !doneRef.current) {
      doneRef.current = true
      // Pin the final matrix exactly; the interpolated values are at the landing target but
      // the composed transform is the source of truth for the mount handoff.
      group.position.copy(landing.position)
      group.quaternion.copy(landing.quaternion)
      group.scale.copy(landing.scale)
      onComplete(stoneId)
    }
  })

  return (
    <group ref={flightRef} position={chamber.crystalPosition}>
      <group ref={spinRef}>
        <group scale={norm.scale} position={norm.position}>
          <primitive object={clone} />
        </group>
      </group>
    </group>
  )
}

function OptionalValidatedGlb({ onValidated }: { onValidated: (valid: boolean) => void }) {
  const gltf = useGLTF(GAUNTLET_GLB_PATH)
  const validation = useMemo(() => validateGlbSockets(gltf.scene), [gltf.scene])

  useEffect(() => {
    onValidated(validation.valid)
  }, [validation.valid, onValidated])

  if (!validation.valid) return null
  return <primitive object={gltf.scene} />
}

function CosmicVaultScene({
  stones,
  telemetry,
  assets,
  hoveredStone,
  inspectedStone,
  assembledStones,
  assemblingStone,
  flyingExecutionStones = [],
  landedExecutionStones = [],
  allUnited,
  cameraMode,
  executionMode = false,
  isMobile,
  reducedMotion,
  onSelectStone,
  onHoverStone,
  onAssemblyComplete,
  onExecutionStoneLanded,
  onSnapContact,
  onSnapSequenceComplete,
}: CosmicAtelierCanvasProps) {
  const altarGroupRef = useRef<THREE.Group>(null)
  const rigRef = useRef<BuiltProceduralGauntlet | null>(null)
  const [builtRig, setBuiltRig] = useState<BuiltProceduralGauntlet | null>(null)
  const lockedTimesRef = useRef<Partial<Record<StoneId, number>>>({})
  const dustRef = useRef<THREE.InstancedMesh>(null)
  const assemblyStartRef = useRef<number | null>(null)
  const recoilRef = useRef<number>(0)
  const [glbValid, setGlbValid] = useState(false)

  const altarPose = executionMode ? getExecutionAltarPose(isMobile) : null

  const assemblingCurve = useMemo(
    () =>
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1, 1),
        new THREE.Vector3(...(altarPose?.position ?? GAUNTLET_ALTAR_POSITION)),
      ),
    [altarPose?.position[0], altarPose?.position[1], altarPose?.position[2]],
  )

  const stage = telemetry.stage
  const isExecuting =
    stage === 'analyzing' ||
    stage === 'channeling' ||
    stage === 'executing' ||
    stage === 'failover'
  const isSuccess = stage === 'snap_success'

  // The snap runs once the six-flight wave has physically landed (or the
  // gauntlet was manually united). It deliberately does not wait for every
  // socket to be occupied, because a one-stone execution still needs the
  // visible snap; empty sockets simply receive the same cinematic energy.
  const snapReady =
    isSuccess &&
    flyingExecutionStones.length === 0 &&
    (landedExecutionStones.length >= ORDERED_SOCKET_STONES.length || allUnited)

  const [snapPhase, setSnapPhase] = useState<SnapPhase>('idle')
  const [snapEnergy, setSnapEnergy] = useState(0)

  const handleSnapPhase = useCallback((phase: SnapPhase, energy: number) => {
    setSnapPhase(phase)
    setSnapEnergy(energy)
  }, [])

  const handleSnapContact = useCallback(() => {
    onSnapContact?.()
  }, [onSnapContact])

  const handleSnapSequenceComplete = useCallback(() => {
    onSnapSequenceComplete?.()
  }, [onSnapSequenceComplete])

  const altarBasePosition: [number, number, number] = altarPose
    ? altarPose.position
    : isMobile
      ? [0, 0.34, -0.55]
      : GAUNTLET_ALTAR_POSITION
  const altarScale = altarPose ? altarPose.scale : isMobile ? 0.68 : GAUNTLET_ALTAR_SCALE

  const dustSeeds = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        x: ((i * 1.37) % 10) - 5,
        y: ((i * 0.79) % 4.4) - 1.1,
        z: ((i * 1.13) % 4.5) - 2.2,
        speed: 0.25 + (i % 5) * 0.08,
        scale: 0.65 + (i % 3) * 0.25,
      })),
    []
  )
  const dustDummy = useMemo(() => new THREE.Object3D(), [])

  // Populate instanced dust matrices immediately on mount (independent of reducedMotion)
  useEffect(() => {
    if (!dustRef.current) return
    for (let i = 0; i < dustSeeds.length; i++) {
      const seed = dustSeeds[i]
      dustDummy.position.set(seed.x, seed.y, seed.z)
      dustDummy.scale.setScalar(seed.scale)
      dustDummy.updateMatrix()
      dustRef.current.setMatrixAt(i, dustDummy.matrix)
    }
    dustRef.current.instanceMatrix.needsUpdate = true
  }, [dustSeeds, dustDummy])

  // Effective mounted sockets inside the Gauntlet:
  // ONLY user-assembled stones plus execution stones whose 3D flight actually completed!
  const mountedStones = useMemo(() => {
    const set = new Set<StoneId>(assembledStones)
    for (const s of landedExecutionStones) set.add(s)
    return ORDERED_SOCKET_STONES.filter((id) => set.has(id))
  }, [assembledStones, landedExecutionStones])

  const effectiveSnapSuccess =
    isSuccess && mountedStones.length >= ORDERED_SOCKET_STONES.length && flyingExecutionStones.length === 0

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!new URLSearchParams(window.location.search).has('debugSnap')) return
    ;(window as unknown as { __thanosSceneDebug?: unknown }).__thanosSceneDebug = {
      hasRig: Boolean(builtRig),
      snapReady,
      snapPhase,
      snapEnergy,
      isSuccess,
      effectiveSnapSuccess,
      allUnited,
      landed: landedExecutionStones.length,
      flying: flyingExecutionStones.length,
      mounted: mountedStones.length,
    }
  }, [
    builtRig,
    snapReady,
    snapPhase,
    snapEnergy,
    isSuccess,
    effectiveSnapSuccess,
    allUnited,
    landedExecutionStones,
    flyingExecutionStones,
    mountedStones,
  ])

  const activeSet = useMemo(() => new Set(telemetry.activeStones), [telemetry.activeStones])
  const executionActiveStones = useMemo(
    () => (isExecuting ? telemetry.activeStones : mountedStones),
    [isExecuting, telemetry.activeStones, mountedStones],
  )
  const auraStage = effectiveSnapSuccess ? 'snap_success' : isSuccess ? 'executing' : stage

  // Clear assembly timer when assemblingStone starts/stops
  useEffect(() => {
    assemblyStartRef.current = null
  }, [assemblingStone])

  const handleBuilt = useCallback((rig: BuiltProceduralGauntlet) => {
    rigRef.current = rig
    setBuiltRig(rig)
  }, [])

  const handleWrappedComplete = useCallback(
    (stoneId: StoneId) => {
      recoilRef.current = 0.06
      lockedTimesRef.current[stoneId] = performance.now() / 1000
      onAssemblyComplete(stoneId)
    },
    [onAssemblyComplete]
  )

  // The cinematic snap is driven by <GauntletSnapAnimation /> above. The old
    // GSAP finger timeline is intentionally removed: it competed with the new
    // quaternion-based phase sequence and snapped all fingers at once.

  // Ambient floating Gauntlet + vault dust motes
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    recoilRef.current = THREE.MathUtils.lerp(recoilRef.current, 0, 1 - Math.exp(-8 * dt))

    if (altarGroupRef.current) {
      const floatY = reducedMotion ? 0 : Math.sin(t * 1.05) * 0.025
      altarGroupRef.current.position.y = altarBasePosition[1] + floatY - recoilRef.current
      altarGroupRef.current.position.z = altarBasePosition[2] - recoilRef.current * 0.5
    }

    if (dustRef.current && !reducedMotion) {
      for (let i = 0; i < dustSeeds.length; i++) {
        const seed = dustSeeds[i]
        dustDummy.position.set(
          seed.x + Math.sin(t * seed.speed + i) * 0.16,
          seed.y + Math.cos(t * seed.speed * 0.7 + i) * 0.12,
          seed.z
        )
        dustDummy.scale.setScalar(seed.scale)
        dustDummy.updateMatrix()
        dustRef.current.setMatrixAt(i, dustDummy.matrix)
      }
      dustRef.current.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      <fogExp2 attach="fog" args={['#0b0a0c', 0.042]} />

      <ambientLight intensity={0.44} color="#f8efe4" />
      <hemisphereLight args={['#ffe8bd', '#101426', 0.85]} />

      {/* Warm forged gold key light */}
      <directionalLight
        position={[3.8, 5.2, 4.6]}
        intensity={2.6}
        color="#ffedc6"
        castShadow
        shadow-mapSize-width={512}
        shadow-mapSize-height={512}
      />
      {/* Front soft fill on the Gauntlet dorsal plates & chambers */}
      <directionalLight position={[0.2, 1.8, 5.2]} intensity={1.55} color="#ffdca3" />
      {/* Cool rim light separating silhouettes */}
      <directionalLight position={[-4.5, 2.2, -2.5]} intensity={1.15} color="#9fc2ff" />

      {/* Six-stone united harmonic aura */}
      {(allUnited || effectiveSnapSuccess) && (
        <pointLight
          position={[0, GAUNTLET_ALTAR_POSITION[1] + 0.1, 0.85]}
          intensity={effectiveSnapSuccess ? 3.2 : 2.1}
          distance={5.5}
          color="#c6a15b"
        />
      )}

      {/* Studio reflection dome */}
      <StudioEnvironment />

      {/* Camera Controller (1400ms cubic-bezier(.55,0,.22,1) + flight follow + Snap wave) */}
      <AtelierCameraController
        mode={cameraMode}
        inspectedStoneId={inspectedStone}
        assemblingCurve={assemblingCurve}
        assemblyStartRef={assemblyStartRef}
        isSuccess={effectiveSnapSuccess}
        isMobile={isMobile}
        reducedMotion={reducedMotion}
      />

      {/* Deep cosmic nebula starfield without any flat floor horizon seam */}
      <instancedMesh ref={dustRef} args={[undefined, undefined, dustSeeds.length]} frustumCulled={false}>
        <octahedronGeometry args={[0.016, 0]} />
        <meshBasicMaterial
          color="#d7c294"
          transparent
          opacity={0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </instancedMesh>

      {/* Centerpiece Infinity Gauntlet Altar (hidden when inspecting individual Stone to prevent cuff photobombing - DEF-013) */}
      <group
        ref={altarGroupRef}
        visible={cameraMode !== 'inspect'}
        position={altarBasePosition}
        rotation={GAUNTLET_ALTAR_ROTATION}
        scale={altarScale}
      >
        {assets.gauntletReady && (
          <Suspense fallback={null}>
            <OptionalValidatedGlb onValidated={setGlbValid} />
          </Suspense>
        )}

        {(!assets.gauntletReady || !glbValid) && (
          <GauntletMesh
            stones={stones}
            activeStones={
              isExecuting
                ? telemetry.activeStones
                : mountedStones
            }
            executing={isExecuting || mountedStones.length > 0}
            isSuccess={effectiveSnapSuccess}
            snapEnergy={snapEnergy}
            onBuilt={handleBuilt}
          />
        )}

        <GauntletSnapAnimation
          rig={builtRig}
          active={snapReady}
          sequenceKey={telemetry.executionId ?? undefined}
          reducedMotion={reducedMotion}
          onPhase={handleSnapPhase}
          onContact={handleSnapContact}
          onComplete={handleSnapSequenceComplete}
        />

        {/* Mounted Infinity Stones physically locked into hierarchical sockets */}
        {builtRig &&
          mountedStones.map((stoneId) => {
            if (!assets.stonesReady[stoneId] || assemblingStone === stoneId) return null
            return (
              <Suspense key={stoneId} fallback={null}>
                <MountedSocketGem
                  stoneId={stoneId}
                  isActive={activeSet.has(stoneId) || (!isExecuting && mountedStones.includes(stoneId))}
                  allUnited={allUnited || mountedStones.length >= ORDERED_SOCKET_STONES.length}
                  isSuccess={effectiveSnapSuccess}
                  gemAnchor={builtRig.sockets[stoneId].gemAnchor}
                  reducedMotion={reducedMotion}
                />
              </Suspense>
            )
          })}

        <GauntletEffects
          stones={stones}
          activeStones={isExecuting ? telemetry.activeStones : mountedStones}
          stage={effectiveSnapSuccess ? 'snap_success' : isSuccess ? 'executing' : stage}
          snapEnergy={snapEnergy}
          snapPhase={snapPhase}
          placementCycle={mountedStones.length}
          lockedTimesRef={lockedTimesRef}
          reducedMotion={reducedMotion}
        />

        {/* Persistent orbital rings, socket bloom, and warm gauntlet light */}
        <ExecutionAura
          activeStones={executionActiveStones}
          stage={auraStage}
          snapEnergy={snapEnergy}
          reducedMotion={reducedMotion}
        />
      </group>

      {/* Floor/ambient bounce & energy lanes hidden during individual Stone inspect mode */}
      {cameraMode !== 'inspect' && (
        <>
          <ExecutionFloorGlow
            executionMode={executionMode}
            reducedMotion={reducedMotion}
          />

          {/* Golden energy lanes from each pedestal into the gauntlet */}
          <EnergyTrails
            activeStones={executionActiveStones}
            executionMode={executionMode}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
          />
        </>
      )}

      {/* Six Illuminated Display Chambers */}
      <ChamberVault
        stones={stones}
        stonesReady={assets.stonesReady}
        hoveredStone={hoveredStone}
        inspectedStone={inspectedStone}
        assembledStones={mountedStones}
        assemblingStone={assemblingStone}
        flyingStones={flyingExecutionStones}
        channeledStones={telemetry.activeStones}
        allUnited={allUnited}
        isMobile={isMobile}
        reducedMotion={reducedMotion}
        executionMode={executionMode}
        onSelectStone={onSelectStone}
        onHoverStone={onHoverStone}
      />

      {/* Coordinated Six-Stone Execution Flight Wave */}
      {flyingExecutionStones.map((stoneId, idx) => {
        if (!assets.stonesReady[stoneId]) return null
        return (
          <Suspense key={`exec-flight-${stoneId}`} fallback={null}>
            <WorldSpaceFlightGem
              stoneId={stoneId}
              gauntletGroupRef={altarGroupRef}
              rigRef={rigRef}
              delaySec={isSuccess ? idx * 0.18 : idx * 0.16}
              durationSec={isSuccess ? 1.15 : 0.72}
              isMobile={isMobile}
              reducedMotion={reducedMotion}
              executionMode={executionMode}
              onComplete={(landed) => {
                lockedTimesRef.current[landed] = performance.now() / 1000
                recoilRef.current = 0.045
                onExecutionStoneLanded?.(landed)
              }}
            />
          </Suspense>
        )
      })}

      {/* Continuous World-Space Flying Stone during Manual 1-Stone Assembly */}
      {assemblingStone && assets.stonesReady[assemblingStone] && (
        <Suspense fallback={null}>
          <WorldSpaceFlightGem
            stoneId={assemblingStone}
            gauntletGroupRef={altarGroupRef}
            rigRef={rigRef}
            assemblyStartRef={assemblyStartRef}
            sharedCameraCurve={assemblingCurve}
            delaySec={0}
            durationSec={1.35}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
            executionMode={executionMode}
            onComplete={handleWrappedComplete}
          />
        </Suspense>
      )}

      <ContactShadows
        position={[0, -1.32, 0.25]}
        opacity={0.5}
        scale={11}
        blur={2.2}
        far={2.6}
        color="#050403"
      />
    </>
  )
}

export function CosmicAtelierCanvas(props: CosmicAtelierCanvasProps) {
  const [contextLost, setContextLost] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  // If context loss persists during a rapid stage swap (e.g., Chromium reclaiming slots from
  // the overview canvas), trigger up to 2 clean remount retries with lighter GL settings.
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

  const handleBoundaryError = useCallback(() => {
    if (attempt >= 2) return
    window.setTimeout(() => {
      setContextLost(false)
      setAttempt((prev) => prev + 1)
    }, 350)
  }, [attempt])

  const handleManualRetry = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null
    setContextLost(false)
    setAttempt((prev) => prev + 1)
  }, [])

  const fallbackBanner = (
    <div
      data-testid="webgl-fallback-stage"
      className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border border-[#C6A15B]/25 bg-[#0b0a0c]/85 p-6 text-center text-xs text-[#F8EFE4]/70"
    >
      <p>
        WebGL Atelier context unavailable — Stone capabilities, orchestration &amp; execution controls remain active.
      </p>
      <button
        type="button"
        onClick={handleManualRetry}
        className="rounded-full border border-[#C6A15B]/45 bg-[#C6A15B]/12 px-3.5 py-1 text-[11px] font-medium text-[#F8EFE4] transition hover:border-[#C6A15B] hover:bg-[#C6A15B]/25"
      >
        Retry 3D Stage
      </button>
    </div>
  )

  return (
    <ThreeErrorBoundary
      resetKey={attempt}
      onError={handleBoundaryError}
      fallback={fallbackBanner}
    >
      <div className="relative h-full w-full">
        {/* Keep Canvas mounted while contextLost=true so Chromium's webglcontextrestored can fire */}
        <div
          className={`h-full w-full ${contextLost ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        >
          <Canvas
            key={`cosmic-canvas-${attempt}`}
            shadows={attempt === 0}
            dpr={attempt === 0 ? [1, 1.5] : 1}
            resize={{ debounce: 50 }}
            style={{ display: 'block', width: '100%', height: '100%' }}
            camera={{ position: [0, 0.28, 8.75], fov: 38 }}
            gl={{
              antialias: attempt === 0,
              alpha: true,
              powerPreference: 'default',
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.14,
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
          >
            <CosmicVaultScene {...props} />
          </Canvas>
        </div>
        {contextLost && <div className="absolute inset-0 z-10">{fallbackBanner}</div>}
      </div>
    </ThreeErrorBoundary>
  )
}
