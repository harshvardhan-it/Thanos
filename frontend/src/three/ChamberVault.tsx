import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import type { InfinityStone, StoneId } from '../types/thanos'
import {
  ATELIER_STONE_COLORS,
  ATELIER_STONE_ORDER,
  STONE_STORYTELLING,
} from '../data/stoneLore'
import { normalisedTransform } from './normalize'
import {
  cloneAndPrepareGem,
  getCosmicGlowTexture,
  updatePreparedGemGlow,
} from './gemMaterial'
import { getChamberTransform } from './chamberLayout'

interface ChamberVaultProps {
  stones: InfinityStone[]
  stonesReady: Record<StoneId, boolean>
  hoveredStone: StoneId | null
  inspectedStone: StoneId | null
  assembledStones: StoneId[]
  assemblingStone: StoneId | null
  flyingStones?: StoneId[]
  channeledStones: StoneId[]
  allUnited: boolean
  isMobile: boolean
  reducedMotion: boolean
  executionMode?: boolean
  onSelectStone: (stone: InfinityStone) => void
  onHoverStone: (stoneId: StoneId | null) => void
}

const CRYSTAL_FLOAT_PHASE: Record<StoneId, number> = {
  space: 0.0,
  mind: 1.05,
  reality: 2.1,
  power: 3.15,
  time: 4.2,
  soul: 5.25,
}

interface SingleChamberProps {
  stone: InfinityStone
  assetReady: boolean
  isHovered: boolean
  isInspected: boolean
  isDimmedByFocus: boolean
  isAssembled: boolean
  isAssemblingThis: boolean
  isChanneled: boolean
  allUnited: boolean
  isMobile: boolean
  reducedMotion: boolean
  executionMode: boolean
  onSelectStone: (stone: InfinityStone) => void
  onHoverStone: (stoneId: StoneId | null) => void
}

function ChamberCrystal({
  stoneId,
  colorHex,
  isHovered,
  isInspected,
  isDimmedByFocus,
  isAssembled,
  isChanneled,
  reducedMotion,
}: {
  stoneId: StoneId
  colorHex: string
  isHovered: boolean
  isInspected: boolean
  isDimmedByFocus: boolean
  isAssembled: boolean
  isChanneled: boolean
  reducedMotion: boolean
}) {
  const spinRef = useRef<THREE.Group>(null)
  const scaleRef = useRef<THREE.Group>(null)
  const ringRef = useRef<THREE.Mesh>(null)
  const particlesRef = useRef<THREE.Group>(null)

  const { clone, materials, norm, dispose } = useMemo(() => {
    const res = cloneAndPrepareGem(new THREE.Object3D(), colorHex, {
      coreIntensity: 2.2,
      stoneId,
    })
    const computedNorm = normalisedTransform(res.clone, 1.06)
    return { ...res, norm: computedNorm }
  }, [colorHex, stoneId])

  useEffect(() => {
    return () => {
      dispose()
    }
  }, [dispose])

  useEffect(() => {
    if (isAssembled) {
      updatePreparedGemGlow(materials, 0.35, 0.02, 0.14)
      return
    }
    const core = isDimmedByFocus
      ? 0.45
      : isChanneled
        ? 3.0
        : isInspected
          ? 2.7
          : isHovered
            ? 2.5
            : 2.1
    const shell = isDimmedByFocus
      ? 0.02
      : isChanneled
        ? 0.16
        : isInspected
          ? 0.14
          : isHovered
            ? 0.12
            : 0.1
    const opacity = isDimmedByFocus ? 0.32 : 1
    updatePreparedGemGlow(materials, core, shell, opacity)
  }, [materials, isHovered, isInspected, isDimmedByFocus, isAssembled, isChanneled])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const spin = spinRef.current
    const sc = scaleRef.current
    if (!spin || !sc) return

    if (!reducedMotion) {
      const rotSpeed = isInspected ? 0.45 : isHovered ? 0.52 : 0.2
      spin.rotation.y += dt * rotSpeed
      spin.position.y = Math.sin(t * 1.25 + CRYSTAL_FLOAT_PHASE[stoneId]) * 0.042
    } else {
      spin.position.y = 0
    }

    const desiredScale = isAssembled
      ? 0.65
      : isInspected
        ? 1.15
        : isHovered
          ? 1.1
          : isDimmedByFocus
            ? 0.92
            : 1.0
    const nextScale = THREE.MathUtils.lerp(sc.scale.x, desiredScale, 1 - Math.exp(-8 * dt))
    sc.scale.setScalar(nextScale)

    if (ringRef.current && !reducedMotion) {
      ringRef.current.rotation.z += dt * (stoneId === 'time' ? 0.6 : -0.35)
      ringRef.current.rotation.x = Math.PI * 0.42 + Math.sin(t * 0.9) * 0.08
    }
    if (particlesRef.current && !reducedMotion) {
      particlesRef.current.rotation.y -= dt * 0.85
    }
  })

  return (
    <group ref={scaleRef}>
      <group ref={spinRef}>
        <group scale={norm.scale} position={norm.position}>
          <primitive object={clone} />
        </group>

        {/* Time & Reality orbital energy filaments */}
        {(stoneId === 'time' || stoneId === 'reality') && !isAssembled && (
          <mesh ref={ringRef}>
            <torusGeometry args={[0.42, 0.0045, 8, 40]} />
            <meshBasicMaterial
              color={colorHex}
              transparent
              opacity={isDimmedByFocus ? 0.05 : isHovered || isInspected ? 0.42 : 0.16}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}

        {/* Power Stone ambient violet spark particles */}
        {stoneId === 'power' && !isAssembled && (
          <group ref={particlesRef}>
            {[0, 1, 2, 3, 4, 5].map((pIdx) => {
              const a = (pIdx / 6) * Math.PI * 2
              return (
                <mesh
                  key={pIdx}
                  position={[
                    Math.cos(a) * 0.4,
                    (pIdx % 2 === 0 ? 1 : -1) * 0.14,
                    Math.sin(a) * 0.4,
                  ]}
                >
                  <octahedronGeometry args={[0.014, 0]} />
                  <meshBasicMaterial
                    color={colorHex}
                    transparent
                    opacity={isDimmedByFocus ? 0.08 : 0.72}
                    blending={THREE.AdditiveBlending}
                    depthWrite={false}
                  />
                </mesh>
              )
            })}
          </group>
        )}
      </group>
    </group>
  )
}

function CosmicSpecimenChamber({
  stone,
  assetReady,
  isHovered,
  isInspected,
  isDimmedByFocus,
  isAssembled,
  isAssemblingThis,
  isChanneled,
  allUnited,
  isMobile,
  reducedMotion,
  executionMode,
  onSelectStone,
  onHoverStone,
}: SingleChamberProps) {
  const { size } = useThree()
  const aspect = size.width / Math.max(size.height, 1)
  const colorHex = ATELIER_STONE_COLORS[stone.id]
  const layout = useMemo(
    () => getChamberTransform(stone.id, isMobile, aspect, executionMode ? 'execution' : 'overview'),
    [stone.id, isMobile, aspect, executionMode]
  )
  const auraSpriteRef = useRef<THREE.Sprite>(null)
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const lightRef = useRef<THREE.PointLight>(null)
  const glowTex = useMemo(() => getCosmicGlowTexture(), [])

  const chamberScale = executionMode
    ? isMobile
      ? 0.48
      : aspect < 1.15
        ? 0.68
        : 0.78
    : isMobile
      ? 0.56
      : aspect < 1.15
        ? 0.8
        : 1.0
  const plaqueWidth = useMemo(() => {
    const fovRad = THREE.MathUtils.degToRad(38)
    const execCamZ = isMobile
      ? Math.max(6.75, 5.05 / Math.max(aspect, 0.56))
      : aspect < 1.15
        ? 10.2
        : aspect < 1.48
          ? 9.45
          : 8.85
    const dz = Math.max(1, execCamZ - layout.position[2])
    const visibleH = 2 * dz * Math.tan(fovRad / 2)
    const pxPerUnit = size.height / Math.max(visibleH, 0.1)
    if (isMobile) {
      const maxEdgeHalf = size.width / 2 - Math.abs(layout.position[0]) * pxPerUnit - 10
      return Math.round(THREE.MathUtils.clamp(maxEdgeHalf * 1.9, 78, 96))
    }
    const desktopSpacing = aspect < 1.15 ? 1.1 : aspect < 1.42 ? 1.22 : 1.26
    return Math.round(THREE.MathUtils.clamp(desktopSpacing * pxPerUnit * 0.86, 76, 112))
  }, [aspect, isMobile, layout.position, size.height, size.width])
  const lore = STONE_STORYTELLING[stone.id]
  const isIdle = executionMode && !isChanneled && !isAssembled && !isAssemblingThis
  const focusDimmed = isDimmedByFocus || isIdle
  const statusLabel = isAssemblingThis
    ? 'IN FLIGHT'
    : isChanneled
      ? 'CHANNELED'
      : isAssembled
        ? 'SEALED'
        : 'IDLE'
  const statusColor = isAssemblingThis || isChanneled ? colorHex : isAssembled ? '#c6a15b' : '#4a4032'
  const statusOpacity = isAssemblingThis || isChanneled ? 0.95 : isAssembled ? 0.55 : 0.2

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const alpha = 1 - Math.exp(-10 * dt)

    const targetLight = focusDimmed
      ? 0.16
      : isAssembled
        ? 0.35
        : isInspected
          ? 2.8
          : isHovered
            ? 2.35
            : allUnited
              ? 1.8
              : 1.4

    const targetAura = focusDimmed
      ? 0.08
      : isAssembled
        ? 0.1
        : isInspected
          ? 0.88
          : isHovered
            ? 0.78
            : 0.56

    const targetHalo = focusDimmed
      ? 0.04
      : isHovered || isInspected || isChanneled
        ? 0.52
        : 0.24

    if (lightRef.current) {
      lightRef.current.intensity = THREE.MathUtils.lerp(lightRef.current.intensity, targetLight, alpha)
    }
    if (auraSpriteRef.current) {
      const mat = auraSpriteRef.current.material as THREE.SpriteMaterial
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetAura, alpha)
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = THREE.MathUtils.lerp(haloMatRef.current.opacity, targetHalo, alpha)
    }
  })

  return (
    <group
      position={layout.position}
      scale={chamberScale}
      visible={!isDimmedByFocus}
      name={`chamber_${stone.id}`}
    >
      {/* Overhead recessed Spotlight fixture + soft downward cone beam illuminating each Stone chamber */}
      <group position={[0, 0.55, -0.04]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.16, 0.015, 8, 24]} />
          <meshStandardMaterial color="#c6a15b" metalness={0.88} roughness={0.28} />
        </mesh>
        <mesh position={[0, -0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.135, 20]} />
          <meshBasicMaterial color={colorHex} transparent opacity={focusDimmed ? 0.15 : 0.72} />
        </mesh>
        <mesh position={[0, -0.45, 0]}>
          <cylinderGeometry args={[0.13, 0.46, 0.9, 24, 1, true]} />
          <meshBasicMaterial
            color={colorHex}
            transparent
            opacity={focusDimmed ? 0.02 : isHovered || isInspected ? 0.16 : 0.07}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      {/* Volumetric cosmic nebula aura directly behind & around the floating gemstone */}
      <sprite
        ref={auraSpriteRef}
        position={[0, 0.05, -0.22]}
        scale={[1.9, 1.9, 1]}
      >
        <spriteMaterial
          map={glowTex}
          color={colorHex}
          transparent
          opacity={0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Subtle diffuse bottom glow mist (no sharp ring discs) */}
      <sprite position={[0, -0.56, -0.05]} scale={[1.35, 0.35, 1]}>
        <spriteMaterial
          ref={haloMatRef as never}
          map={glowTex}
          color={colorHex}
          transparent
          opacity={0.28}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Colored Rim Point Light illuminating nearby crystal facets and floor haze */}
      <pointLight
        ref={lightRef}
        position={[0, 0.12, 0.52]}
        intensity={1.4}
        distance={2.6}
        color={colorHex}
      />

      {executionMode && (
        <>
          {/* Low plinth and an obsidian-glass display niche seated flush on the plinth top (y = -0.60). */}
          <mesh position={[0, -0.66, 0.02]}>
            <boxGeometry args={[1.18, 0.12, 0.78]} />
            <meshStandardMaterial color="#14110d" metalness={0.75} roughness={0.38} />
          </mesh>
          <mesh position={[0, -0.596, 0.02]}>
            <boxGeometry args={[1.04, 0.01, 0.70]} />
            <meshBasicMaterial
              color={statusColor}
              transparent
              opacity={statusOpacity}
              depthWrite={false}
            />
          </mesh>

          {/* Back, side, top and front glass leaves flush with [-0.515..0.515] x [-0.591..0.585] x [-0.35..0.40] */}
          <mesh position={[0, -0.003, -0.35]}>
            <planeGeometry args={[1.03, 1.176]} />
            <meshPhysicalMaterial
              color="#0b0a0c"
              transparent
              opacity={focusDimmed ? 0.035 : 0.075}
              roughness={0.04}
              metalness={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[-0.515, -0.003, 0.025]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[0.75, 1.176]} />
            <meshPhysicalMaterial
              color="#0b0a0c"
              transparent
              opacity={focusDimmed ? 0.03 : 0.065}
              roughness={0.04}
              metalness={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0.515, -0.003, 0.025]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[0.75, 1.176]} />
            <meshPhysicalMaterial
              color="#0b0a0c"
              transparent
              opacity={focusDimmed ? 0.03 : 0.065}
              roughness={0.04}
              metalness={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.585, 0.025]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.03, 0.75]} />
            <meshPhysicalMaterial
              color="#0b0a0c"
              transparent
              opacity={focusDimmed ? 0.025 : 0.055}
              roughness={0.04}
              metalness={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, -0.003, 0.4]}>
            <planeGeometry args={[1.01, 1.158]} />
            <meshPhysicalMaterial
              color="#0b0a0c"
              transparent
              opacity={focusDimmed ? 0.035 : 0.085}
              roughness={0.045}
              metalness={0}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>

          {/* Antique-gold frame seated flush on plinth top (y=-0.60) with top/bottom/corner rails */}
          <mesh position={[0, 0.585, 0.402]}>
            <boxGeometry args={[1.048, 0.018, 0.022]} />
            <meshStandardMaterial color="#c6a15b" metalness={0.9} roughness={0.22} />
          </mesh>
          <mesh position={[0, -0.591, 0.402]}>
            <boxGeometry args={[1.048, 0.018, 0.022]} />
            <meshStandardMaterial color="#c6a15b" metalness={0.9} roughness={0.22} />
          </mesh>
          <mesh position={[-0.515, -0.003, 0.402]}>
            <boxGeometry args={[0.018, 1.194, 0.022]} />
            <meshStandardMaterial color="#c6a15b" metalness={0.9} roughness={0.22} />
          </mesh>
          <mesh position={[0.515, -0.003, 0.402]}>
            <boxGeometry args={[0.018, 1.194, 0.022]} />
            <meshStandardMaterial color="#c6a15b" metalness={0.9} roughness={0.22} />
          </mesh>
          <mesh position={[0, -0.56, 0.406]}>
            <boxGeometry args={[0.56, 0.008, 0.014]} />
            <meshBasicMaterial
              color={statusColor}
              transparent
              opacity={statusOpacity * 0.85}
              depthWrite={false}
            />
          </mesh>

          {/* HTML plaque top-anchored directly below plinth front lip, sized to never overlap adjacent pedestals */}
          <Html
            position={[0, -0.77, 0.42]}
            style={{ pointerEvents: 'none', transform: 'translate3d(-50%, 0, 0)' }}
          >
            <div
              style={{
                width: plaqueWidth,
                background: 'rgba(11,10,12,0.92)',
                border: '1px solid rgba(198,161,91,0.38)',
                borderRadius: 6,
                padding: isMobile ? '2.5px 4px' : '3px 5px',
                color: '#F8EFE4',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: isMobile ? 7 : 7.5,
                lineHeight: isMobile ? 1.25 : 1.3,
                letterSpacing: isMobile ? '0.03em' : '0.05em',
                textAlign: 'center',
                boxShadow: '0 0 18px rgba(198,161,91,0.12)',
              }}
            >
              <div style={{ color: '#c6a15b', fontSize: isMobile ? 7 : 7.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lore.number} | {stone.name}
              </div>
              <div style={{ fontSize: isMobile ? 6.5 : 7, color: '#e8d9c4', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lore.artifact}
              </div>
              <div style={{ color: statusColor, fontSize: isMobile ? 6 : 6.5, opacity: statusOpacity + 0.1 }}>
                {statusLabel}
              </div>
            </div>
          </Html>
        </>
      )}

      {/* Accessible invisible hit target */}
      <mesh
        position={[0, 0.05, 0.08]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectStone(stone)
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          onHoverStone(stone.id)
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'pointer'
          }
        }}
        onPointerOut={(e) => {
          e.stopPropagation()
          onHoverStone(null)
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'auto'
          }
        }}
      >
        <boxGeometry args={[1.05, 1.15, 0.7]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Floating Upright Crystal GLB */}
      {assetReady && !isAssemblingThis && (
        <group position={[0, 0.05, 0]}>
          <Suspense fallback={null}>
            <ChamberCrystal
              stoneId={stone.id}
              colorHex={colorHex}
              isHovered={isHovered}
              isInspected={isInspected}
              isDimmedByFocus={focusDimmed}
              isAssembled={isAssembled}
              isChanneled={isChanneled}
              reducedMotion={reducedMotion}
            />
          </Suspense>
        </group>
      )}
    </group>
  )
}

/**
 * Renders the six bare floating Infinity Stones in dark cosmic space with intense
 * internal plasma energy and soft colored nebula auras.
 */
export function ChamberVault({
  stones,
  stonesReady,
  hoveredStone,
  inspectedStone,
  assembledStones,
  assemblingStone,
  flyingStones = [],
  channeledStones,
  allUnited,
  isMobile,
  reducedMotion,
  executionMode = false,
  onSelectStone,
  onHoverStone,
}: ChamberVaultProps) {
  const assembledSet = useMemo(() => new Set(assembledStones), [assembledStones])
  const channeledSet = useMemo(() => new Set(channeledStones), [channeledStones])
  const flyingSet = useMemo(() => new Set(flyingStones), [flyingStones])

  return (
    <group name="cosmic_atelier_chambers">
      {ATELIER_STONE_ORDER.map((stoneId) => {
        const stone = stones.find((s) => s.id === stoneId)
        if (!stone) return null
        const isInspected = inspectedStone === stoneId
        const isDimmedByFocus = inspectedStone != null && inspectedStone !== stoneId

        return (
          <CosmicSpecimenChamber
            key={stoneId}
            stone={stone}
            assetReady={stonesReady[stoneId]}
            isHovered={hoveredStone === stoneId}
            isInspected={isInspected}
            isDimmedByFocus={isDimmedByFocus}
            isAssembled={assembledSet.has(stoneId)}
            isAssemblingThis={assemblingStone === stoneId || flyingSet.has(stoneId)}
            isChanneled={channeledSet.has(stoneId)}
            allUnited={allUnited}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
            executionMode={executionMode ?? false}
            onSelectStone={onSelectStone}
            onHoverStone={onHoverStone}
          />
        )
      })}
    </group>
  )
}
