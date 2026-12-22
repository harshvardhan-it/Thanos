import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera } from '@react-three/drei'
import * as THREE from 'three'
import { ATELIER_STONE_COLORS, ATELIER_STONE_ORDER } from '../data/stoneLore'
import type { StoneId } from '../types/thanos'
import { normalisedTransform } from './normalize'
import {
  cloneAndPrepareGem,
  getCosmicGlowTexture,
  updatePreparedGemGlow,
} from './gemMaterial'

/**
 * One small WebGL viewport per chamber. The gem is a procedural angular shard
 * recipe, so this viewport stays self-contained and gives every card a reliable
 * camera/frustum instead of relying on a shared canvas scissor.
 */
export function ChamberStoneScene({
  stoneId,
  hovered,
  assembled,
  reducedMotion,
}: {
  stoneId: StoneId
  hovered: boolean
  assembled: boolean
  reducedMotion: boolean
}) {
  const colorHex = ATELIER_STONE_COLORS[stoneId]
  const spinRef = useRef<THREE.Group>(null)
  const scaleRef = useRef<THREE.Group>(null)
  const glowTex = useMemo(() => getCosmicGlowTexture(), [])
  const viewportSize = useThree((s) => s.size)

  const { clone, materials, norm, sphereRadius, dispose } = useMemo(() => {
    const res = cloneAndPrepareGem(new THREE.Object3D(), colorHex, {
      coreIntensity: 3.4,
      stoneId,
    })
    const unitNorm = normalisedTransform(res.clone, 1.0)
    res.clone.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(res.clone)
    const sphere = new THREE.Sphere()
    box.getBoundingSphere(sphere)
    return {
      ...res,
      norm: unitNorm,
      sphereRadius: Math.max(sphere.radius * unitNorm.scale, 0.001),
    }
  }, [colorHex, stoneId])

  // Frustum-exact scaling: fit the 3D crystal bounding sphere inside 68% of the narrower frustum axis
  // so no rotation angle or hover scale ever clips ChamberStoneScene viewport margins (DEF-005).
  const camZ = 2.18
  const fovDeg = 38
  const aspect =
    viewportSize.width > 0 && viewportSize.height > 0
      ? viewportSize.width / viewportSize.height
      : 1.35
  const visibleH = 2 * camZ * Math.tan((fovDeg * Math.PI) / 360)
  const visibleW = visibleH * aspect
  const safeDiameter = Math.min(visibleH * 0.68, visibleW * 0.66)
  const fitScale = safeDiameter / (sphereRadius * 2)

  useEffect(() => {
    return () => dispose()
  }, [dispose])

  useEffect(() => {
    if (assembled) {
      updatePreparedGemGlow(materials, 0.45, 0.04, 0.36)
      return
    }
    updatePreparedGemGlow(materials, hovered ? 3.8 : 3.0, hovered ? 0.18 : 0.1, 1)
  }, [materials, hovered, assembled])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const spin = spinRef.current
    const sc = scaleRef.current
    if (!spin || !sc) return

    if (!reducedMotion) {
      spin.rotation.y += dt * (hovered ? 0.65 : 0.26)
      spin.position.y = Math.sin(state.clock.elapsedTime * 1.4 + ATELIER_STONE_ORDER.indexOf(stoneId)) * 0.04
    } else {
      spin.position.y = 0
    }

    const desiredScale = (assembled ? 0.84 : hovered ? 1.09 : 1.0) * fitScale
    const nextScale = THREE.MathUtils.lerp(sc.scale.x, desiredScale, 1 - Math.exp(-9 * dt))
    sc.scale.setScalar(nextScale)
  })

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 0.04, camZ]} fov={fovDeg} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[2.2, 3.0, 2.6]} intensity={1.85} color="#ffffff" />
      <directionalLight position={[-2.2, 0.5, -1.6]} intensity={1.1} color={colorHex} />
      <pointLight
        position={[0, 0.2, 1.3]}
        intensity={hovered ? 2.8 : 1.75}
        distance={4}
        color={colorHex}
      />

      <sprite position={[0, 0, -0.35]} scale={[1.95, 1.95, 1]}>
        <spriteMaterial
          map={glowTex}
          color={colorHex}
          transparent
          opacity={assembled ? 0.12 : hovered ? 0.58 : 0.34}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      <group ref={scaleRef} scale={fitScale}>
        <group ref={spinRef}>
          <group scale={norm.scale} position={norm.position}>
            <primitive object={clone} />
          </group>
        </group>
      </group>
    </>
  )
}