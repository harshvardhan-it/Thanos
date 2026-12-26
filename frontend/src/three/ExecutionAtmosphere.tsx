import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { StoneId } from '../types/thanos'
import { ATELIER_STONE_COLORS, ATELIER_STONE_ORDER } from '../data/stoneLore'
import { getChamberTransform, getExecutionAltarPose } from './chamberLayout'
import { getCosmicGlowTexture } from './gemMaterial'

interface EnergyTrailsProps {
  activeStones: StoneId[]
  executionMode: boolean
  isMobile: boolean
  reducedMotion: boolean
}

/**
 * Golden/lit energy lanes from each execution pedestal into the gauntlet altar.
 * Active lanes burn brighter; idle lanes stay as faint structural seams.
 */
export function EnergyTrails({
  activeStones,
  executionMode,
  isMobile,
  reducedMotion,
}: EnergyTrailsProps) {
  const { size } = useThree()
  const aspect = size.width / Math.max(size.height, 1)
  const altarPosition = getExecutionAltarPose(isMobile).position

  const lanes = useMemo(() => {
    if (!executionMode) return []
    return ATELIER_STONE_ORDER.map((stoneId) => {
      const chamber = getChamberTransform(stoneId, isMobile, aspect, 'execution')
      const start = new THREE.Vector3(
        chamber.position[0],
        chamber.position[1] - (isMobile ? 0.08 : 0.34),
        chamber.position[2] + 0.08,
      )
      const end = new THREE.Vector3(
        altarPosition[0],
        altarPosition[1] - 0.12,
        altarPosition[2] - 0.25,
      )
      const control = new THREE.Vector3(
        chamber.position[0] * 0.35,
        isMobile ? (chamber.position[1] + altarPosition[1]) * 0.5 + 0.22 : 0.72,
        -0.45,
      )
      const curve = new THREE.QuadraticBezierCurve3(start, control, end)
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(28))
      const material = new THREE.LineBasicMaterial({
        color: new THREE.Color(ATELIER_STONE_COLORS[stoneId]),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const outerMaterial = new THREE.LineBasicMaterial({
        color: 0xc6a15b,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      return {
        stoneId,
        line: new THREE.Line(geometry, material),
        outer: new THREE.Line(geometry, outerMaterial),
      }
    })
  }, [executionMode, aspect, isMobile, altarPosition[0], altarPosition[1], altarPosition[2]])

  useEffect(
    () => () => {
      for (const lane of lanes) {
        lane.line.geometry.dispose()
        lineMaterialDispose(lane.line.material)
        lane.outer.geometry.dispose()
        lineMaterialDispose(lane.outer.material)
      }
    },
    [lanes],
  )

  useFrame((state) => {
    if (!executionMode || reducedMotion) {
      for (const lane of lanes) {
        lane.line.visible = false
        lane.outer.visible = false
      }
      return
    }
    const t = state.clock.elapsedTime
    const active = new Set(activeStones)
    lanes.forEach((lane, idx) => {
      const isActive = active.has(lane.stoneId)
      const base = isActive ? 0.42 : 0.07
      lane.line.visible = true
      lane.outer.visible = true
      lane.line.material.opacity = base * (0.72 + 0.28 * Math.sin(t * 2.1 + idx * 1.7))
      lane.outer.material.opacity = base * 0.42
    })
  })

  return (
    <group name="execution_energy_trails">
      {lanes.map((lane) => (
        <group key={lane.stoneId}>
          <primitive object={lane.outer} frustumCulled={false} />
          <primitive object={lane.line} frustumCulled={false} />
        </group>
      ))}
    </group>
  )
}

function lineMaterialDispose(material: THREE.Material | undefined) {
  material?.dispose()
}

interface ExecutionAuraProps {
  activeStones: StoneId[]
  stage: string
  snapEnergy: number
  reducedMotion: boolean
}

/**
 * Persistent orbital rings, socket bloom, and warm point light for the
 * active gauntlet while it is being driven by the orchestration engine.
 */
export function ExecutionAura({
  activeStones,
  stage,
  snapEnergy,
  reducedMotion,
}: ExecutionAuraProps) {
  const ringOuterRef = useRef<THREE.Mesh>(null)
  const ringInnerRef = useRef<THREE.Mesh>(null)
  const haloRef = useRef<THREE.Sprite>(null)
  const lightRef = useRef<THREE.PointLight>(null)
  const glowTexture = useMemo(() => getCosmicGlowTexture(), [])
  const activeCount = activeStones.length
  const isActive =
    activeCount > 0 &&
    (stage === 'analyzing' ||
      stage === 'channeling' ||
      stage === 'executing' ||
      stage === 'failover' ||
      stage === 'snap_success' ||
      snapEnergy > 0.01)
  const motionScale = reducedMotion ? 0.2 : 1

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const target = isActive ? 1 : 0
    const alpha = 1 - Math.exp(-8 * dt)

    if (ringOuterRef.current) {
      ringOuterRef.current.rotation.z += dt * 0.11 * motionScale
      ringOuterRef.current.rotation.x = Math.PI * 0.5 + Math.sin(t * 0.35 * motionScale) * 0.06
      ;(ringOuterRef.current.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.lerp(
          (ringOuterRef.current.material as THREE.MeshBasicMaterial).opacity,
          target * 0.3,
          alpha,
        )
    }
    if (ringInnerRef.current) {
      ringInnerRef.current.rotation.z -= dt * 0.17 * motionScale
      ringInnerRef.current.rotation.x = Math.PI * 0.5 + 0.22 + Math.sin(t * 0.27 * motionScale) * 0.05
      ;(ringInnerRef.current.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.lerp(
          (ringInnerRef.current.material as THREE.MeshBasicMaterial).opacity,
          target * 0.22,
          alpha,
        )
    }
    if (haloRef.current) {
      const material = haloRef.current.material as THREE.SpriteMaterial
      material.opacity = THREE.MathUtils.lerp(material.opacity, target * (0.24 + snapEnergy * 0.2), alpha)
      const scale = 3.2 + Math.sin(t * 1.15) * 0.12 + snapEnergy * 0.6
      haloRef.current.scale.set(scale, scale, 1)
    }
    if (lightRef.current) {
      lightRef.current.intensity = THREE.MathUtils.lerp(
        lightRef.current.intensity,
        target * (0.8 + activeCount * 0.18 + snapEnergy * 2.1),
        alpha,
      )
    }
  })

  return (
    <group name="execution_aura">
      <mesh ref={ringOuterRef} visible={false}>
        <torusGeometry args={[1.22, 0.006, 8, 144]} />
        <meshBasicMaterial
          color="#f0c56b"
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh ref={ringInnerRef} visible={false}>
        <torusGeometry args={[1.62, 0.004, 8, 144]} />
        <meshBasicMaterial
          color="#c6a15b"
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <sprite ref={haloRef} position={[0, 0.18, 0.42]} scale={[3.2, 3.2, 1]}>
        <spriteMaterial
          map={glowTexture}
          color="#c6a15b"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
      <pointLight ref={lightRef} position={[0, 0.95, 1.05]} intensity={0} distance={6} color="#c6a15b" />
    </group>
  )
}

interface ExecutionFloorGlowProps {
  executionMode: boolean
  reducedMotion: boolean
}

/** Faint floor/ambient bounce that anchors the pedestal row and gauntlet. */
export function ExecutionFloorGlow({ executionMode, reducedMotion }: ExecutionFloorGlowProps) {
  const glowTexture = useMemo(() => getCosmicGlowTexture(), [])
  const spriteRef = useRef<THREE.Sprite>(null)

  useFrame((state, delta) => {
    if (!spriteRef.current) return
    const target = executionMode && !reducedMotion ? 0.16 : 0
    const material = spriteRef.current.material as THREE.SpriteMaterial
    material.opacity = THREE.MathUtils.lerp(material.opacity, target, 1 - Math.exp(-6 * delta))
    const t = state.clock.elapsedTime
    const s = 7.4 + Math.sin(t * 0.55) * 0.18
    spriteRef.current.scale.set(s, s * 0.42, 1)
  })

  return (
    <sprite ref={spriteRef} position={[0, -1.28, 0.16]} scale={[7.4, 3.1, 1]}>
      <spriteMaterial
        map={glowTexture}
        color="#c6a15b"
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </sprite>
  )
}