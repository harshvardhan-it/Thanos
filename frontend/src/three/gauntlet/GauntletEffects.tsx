import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { ExecutionStage, InfinityStone, StoneId } from '../../types/thanos'
import type { SnapPhase } from './GauntletSnapAnimation'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  getSocketOrientation,
} from './socketAnchors'

interface GauntletEffectsProps {
  stones: InfinityStone[]
  activeStones: StoneId[]
  stage: ExecutionStage
  /** 0..1 energy from the cinematic snap sequence. */
  snapEnergy?: number
  /** Phase from the cinematic snap sequence. */
  snapPhase?: SnapPhase
  /** Epoch incremented each time a new execution channeling sequence starts. */
  placementCycle: number
  /** Timestamps (elapsed seconds in Three clock) when each socket finishes locking in, or null. */
  lockedTimesRef: React.MutableRefObject<Partial<Record<StoneId, number>>>
  reducedMotion: boolean
}

const MOTE_COUNT = 18

/**
 * Lightweight GPU-friendly 3D energy effects inside GauntletCanvas:
 * - Per-socket lock-in pulse ring when each stone seats
 * - Subtle instanced floating energy motes around active sockets
 * - Expanding 3D snap shockwave strictly when `stage === 'snap_success'`
 */
export function GauntletEffects({
  stones,
  activeStones,
  stage,
  snapEnergy = 0,
  snapPhase = 'idle',
  lockedTimesRef,
  reducedMotion,
}: GauntletEffectsProps) {
  const pulseRingRefs = useRef<Partial<Record<StoneId, THREE.Mesh>>>({})
  const shockwaveGroupRef = useRef<THREE.Group>(null)
  const shockRingOuterRef = useRef<THREE.Mesh>(null)
  const shockRingInnerRef = useRef<THREE.Mesh>(null)
  const motesRef = useRef<THREE.InstancedMesh>(null)
  const snapStartRef = useRef<number | null>(null)
  const wasContactRef = useRef(false)

  const dummy = useMemo(() => new THREE.Object3D(), [])
  const stoneColorMap = useMemo(() => {
    const map: Partial<Record<StoneId, THREE.Color>> = {}
    for (const s of stones) {
      map[s.id] = new THREE.Color(s.hex_color)
    }
    return map
  }, [stones])

  const moteSeeds = useMemo(
    () =>
      Array.from({ length: MOTE_COUNT }, (_, idx) => ({
        angle: (idx / MOTE_COUNT) * Math.PI * 2,
        speed: 0.65 + (idx % 5) * 0.14,
        radius: 0.56 + (idx % 4) * 0.14,
        yOffset: -0.15 + ((idx * 0.19) % 0.85),
        scale: 0.9 + (idx % 3) * 0.35,
      })),
    []
  )

  const snapTriggered = snapPhase !== 'idle'
  const snapContact = snapPhase === 'contact' || snapPhase === 'aftermath'
  const isExecuting =
    stage === 'analyzing' ||
    stage === 'channeling' ||
    stage === 'executing' ||
    stage === 'failover'

  useEffect(() => {
    if (!snapTriggered) {
      snapStartRef.current = null
      wasContactRef.current = false
      return
    }
    if (snapContact && !wasContactRef.current) {
      snapStartRef.current = null
    }
    wasContactRef.current = snapContact
  }, [snapTriggered, snapContact])

  useFrame((state) => {
    const now = state.clock.elapsedTime

    // 1. Per-socket arrival lock-in ring burst
    for (const stoneId of ORDERED_SOCKET_STONES) {
      const ring = pulseRingRefs.current[stoneId]
      if (!ring) continue
      const lockedAt = lockedTimesRef.current[stoneId]
      const mat = ring.material as THREE.MeshBasicMaterial

      if (lockedAt == null || reducedMotion) {
        ring.visible = false
        continue
      }

      const age = now - lockedAt
      if (age < 0 || age > 0.72) {
        ring.visible = false
        continue
      }

      ring.visible = true
      const p = age / 0.72
      const easeOut = 1 - Math.pow(1 - p, 3)
      const scale = 0.8 + easeOut * 1.9
      ring.scale.setScalar(scale)
      mat.opacity = (1 - p) * 0.75
    }

    // 2. Modest instanced energy motes swirling lightly while channeling/executing
    if (motesRef.current) {
      const showMotes = !reducedMotion && (isExecuting || snapTriggered)
      motesRef.current.visible = showMotes
      if (showMotes) {
        const activeList = activeStones.length > 0 ? activeStones : ORDERED_SOCKET_STONES
        for (let i = 0; i < MOTE_COUNT; i++) {
          const seed = moteSeeds[i]
          const theta = seed.angle + now * seed.speed
          const s = seed.scale * (snapTriggered ? 1 + snapEnergy * 0.8 : 0.9)
          dummy.position.set(
            Math.cos(theta) * seed.radius,
            seed.yOffset + Math.sin(now * 1.4 + i) * 0.08,
            Math.sin(theta) * 0.24 + 0.22
          )
          dummy.scale.setScalar(s)
          dummy.updateMatrix()
          motesRef.current.setMatrixAt(i, dummy.matrix)

          const stoneId = activeList[i % activeList.length]
          const c = stoneColorMap[stoneId]
          if (c) {
            motesRef.current.setColorAt(i, c)
          }
        }
        motesRef.current.instanceMatrix.needsUpdate = true
        if (motesRef.current.instanceColor) {
          motesRef.current.instanceColor.needsUpdate = true
        }
      }
    }

    // 3. Expanding golden shockwave strictly on snap_success
    if (shockwaveGroupRef.current && shockRingOuterRef.current && shockRingInnerRef.current) {
      if (snapContact && !reducedMotion) {
        if (snapStartRef.current == null) {
          snapStartRef.current = now
        }
        const elapsed = now - snapStartRef.current
        if (elapsed <= 1.25) {
          shockwaveGroupRef.current.visible = true
          const p = elapsed / 1.25
          const ease = 1 - Math.pow(1 - p, 3)
          shockRingOuterRef.current.scale.setScalar(0.35 + ease * 2.8)
          shockRingInnerRef.current.scale.setScalar(0.2 + ease * 2.1)
          ;(shockRingOuterRef.current.material as THREE.MeshBasicMaterial).opacity =
            Math.max(0, (1 - p) * 0.82)
          ;(shockRingInnerRef.current.material as THREE.MeshBasicMaterial).opacity =
            Math.max(0, (1 - p) * 0.58)
        } else {
          shockwaveGroupRef.current.visible = false
        }
      } else {
        shockwaveGroupRef.current.visible = false
      }
    }
  })

  return (
    <group name="gauntlet_effects_group">
      {/* Per-socket insertion lock-in pulses */}
      {ORDERED_SOCKET_STONES.map((stoneId) => {
        const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
        const color = stones.find((s) => s.id === stoneId)?.hex_color ?? '#fbbf24'
        const quat = getSocketOrientation(anchor.outwardNormal)
        return (
          <mesh
            key={stoneId}
            ref={(el) => {
              if (el) pulseRingRefs.current[stoneId] = el
            }}
            position={[
              anchor.localPosition[0] + anchor.outwardNormal[0] * 0.025,
              anchor.localPosition[1] + anchor.outwardNormal[1] * 0.025,
              anchor.localPosition[2] + anchor.outwardNormal[2] * 0.025,
            ]}
            quaternion={quat}
            visible={false}
          >
            <ringGeometry args={[anchor.socketRadius * 0.85, anchor.socketRadius * 1.15, 28]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )
      })}

      {/* Controlled ambient energy motes */}
      <instancedMesh ref={motesRef} args={[undefined, undefined, MOTE_COUNT]} frustumCulled={false} visible={false}>
        <octahedronGeometry args={[0.014, 0]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.78}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </instancedMesh>

      {/* Expanding 3D Snap Shockwave */}
      <group ref={shockwaveGroupRef} position={[0, 0.15, 0.3]} visible={false}>
        <mesh ref={shockRingOuterRef}>
          <ringGeometry args={[0.42, 0.48, 48]} />
          <meshBasicMaterial
            color="#f5c451"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh ref={shockRingInnerRef}>
          <ringGeometry args={[0.25, 0.31, 40]} />
          <meshBasicMaterial
            color="#fef3c7"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
    </group>
  )
}
