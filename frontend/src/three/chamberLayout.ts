import * as THREE from 'three'
import type { StoneId } from '../types/thanos'
import { ATELIER_STONE_ORDER } from '../data/stoneLore'

export interface ChamberTransform {
  stoneId: StoneId
  index: number
  position: [number, number, number]
  crystalPosition: [number, number, number]
}

export const GAUNTLET_ALTAR_POSITION: [number, number, number] = [0, 1.24, -0.85]
export const GAUNTLET_ALTAR_SCALE = 0.96
export const GAUNTLET_ALTAR_ROTATION: [number, number, number] = [0.05, -0.1, 0]

export const GAUNTLET_EXECUTION_ALTAR_POSITION: [number, number, number] = [0, 1.72, -0.85]
export const GAUNTLET_EXECUTION_ALTAR_SCALE = 1.1

export type ChamberLayoutMode = 'overview' | 'execution'

export function getExecutionAltarPose(isMobile: boolean): {
  position: [number, number, number]
  scale: number
} {
  return isMobile
    ? { position: [0, 0.38, -0.55], scale: 0.8 }
    : { position: GAUNTLET_EXECUTION_ALTAR_POSITION, scale: GAUNTLET_EXECUTION_ALTAR_SCALE }
}

/**
 * Computes exact CSS `cubic-bezier(x1, y1, x2, y2)` easing via Newton-Raphson + binary fallback.
 * Used for the 1400ms `(0.55, 0, 0.22, 1)` atelier dolly transition.
 */
export function solveCubicBezier(
  t: number,
  p1x = 0.55,
  p1y = 0,
  p2x = 0.22,
  p2y = 1
): number {
  if (t <= 0) return 0
  if (t >= 1) return 1

  const sampleCurveX = (u: number) => ((1 - 3 * p2x + 3 * p1x) * u * u + (3 * p2x - 6 * p1x) * u + 3 * p1x) * u
  const sampleCurveY = (u: number) => ((1 - 3 * p2y + 3 * p1y) * u * u + (3 * p2y - 6 * p1y) * u + 3 * p1y) * u
  const sampleDerivX = (u: number) => (3 * (1 - 3 * p2x + 3 * p1x) * u + 2 * (3 * p2x - 6 * p1x)) * u + 3 * p1x

  let u = t
  for (let i = 0; i < 6; i++) {
    const err = sampleCurveX(u) - t
    if (Math.abs(err) < 1e-5) break
    const dx = sampleDerivX(u)
    if (Math.abs(dx) < 1e-6) break
    u -= err / dx
  }

  // Clamp/bisect safety if derivative was flat
  let lo = 0
  let hi = 1
  if (u < 0 || u > 1 || Math.abs(sampleCurveX(u) - t) > 1e-4) {
    u = t
    for (let i = 0; i < 12; i++) {
      const x = sampleCurveX(u)
      if (Math.abs(x - t) < 1e-5) break
      if (t > x) lo = u
      else hi = u
      u = (lo + hi) * 0.5
    }
  }

  return sampleCurveY(u)
}

/**
 * World coordinates for each of the six architectural chambers:
 * - Desktop/Tablet: 6 horizontal chambers in a shallow concave arc below the Gauntlet altar.
 * - Mobile (< 640px): 2 columns x 3 rows arrangement so every chamber stays cleanly framed.
 */
export function getChamberTransform(
  stoneId: StoneId,
  isMobile: boolean,
  aspect = 1.6,
  mode: ChamberLayoutMode = 'overview',
): ChamberTransform {
  const index = Math.max(0, ATELIER_STONE_ORDER.indexOf(stoneId))

  if (isMobile) {
    const col = index % 2 // 0 (left of Gauntlet) or 1 (right of Gauntlet)
    const row = Math.floor(index / 2) // 0, 1, 2
    const x = col === 0 ? (mode === 'execution' ? -1.14 : -1.35) : mode === 'execution' ? 1.14 : 1.35
    const y = mode === 'execution' ? 1.26 - row * 1.18 : 0.96 - row * 0.68
    const z = 0.25
    return {
      stoneId,
      index,
      position: [x, y, z],
      crystalPosition: [x, y + 0.03, z],
    }
  }

  if (mode === 'execution') {
    // Six smaller pedestal chambers in one row, lowered to leave the gauntlet dominant.
    const spacing = aspect < 1.15 ? 1.1 : aspect < 1.42 ? 1.22 : 1.26
    const x = (index - 2.5) * spacing
    const norm = (index - 2.5) / 2.5
    const z = 0.38 + norm * norm * 0.08
    const y = -0.92
    return {
      stoneId,
      index,
      position: [x, y, z],
      crystalPosition: [x, y + 0.05, z],
    }
  }

  // Desktop & Tablet horizontal row closely framing the six large glowing Stones without plaque overlap (DEF-004)
  const spacing = aspect < 1.15 ? 1.16 : aspect < 1.42 ? 1.34 : 1.44
  const x = (index - 2.5) * spacing
  const norm = (index - 2.5) / 2.5
  const z = 0.25 + norm * norm * 0.12
  const y = -0.58

  return {
    stoneId,
    index,
    position: [x, y, z],
    crystalPosition: [x, y + 0.05, z],
  }
}

export interface CameraTargetPose {
  position: THREE.Vector3
  lookAt: THREE.Vector3
}

/**
 * Returns hero overview camera framing adapted cleanly for desktop, tablet, and mobile viewports.
 */
export function getOverviewCameraPose(aspect: number, isMobile: boolean): CameraTargetPose {
  if (isMobile) {
    return {
      position: new THREE.Vector3(0, 0.28, 6.25),
      lookAt: new THREE.Vector3(0, 0.28, 0),
    }
  }
  const distance = aspect < 1.15 ? 9.6 : aspect < 1.48 ? 8.4 : 7.55
  return {
    position: new THREE.Vector3(0, 0.26, distance),
    lookAt: new THREE.Vector3(0, 0.16, -0.1),
  }
}

/**
 * Execution framing keeps the elevated gauntlet and the six lower pedestals in one
 * centered composition without making the gauntlet crop at the top.
 */
export function getExecutionCameraPose(aspect: number, isMobile: boolean): CameraTargetPose {
  if (isMobile) {
    const distance = Math.max(6.75, 5.05 / Math.max(aspect, 0.56))
    return {
      position: new THREE.Vector3(0, -0.06, distance),
      lookAt: new THREE.Vector3(0, -0.06, 0),
    }
  }
  const distance = aspect < 1.15 ? 10.2 : aspect < 1.48 ? 9.45 : 8.85
  return {
    position: new THREE.Vector3(0, 0.58, distance),
    lookAt: new THREE.Vector3(0, 0.55, -0.1),
  }
}

export function getInspectCameraPose(
  stoneId: StoneId,
  isMobile: boolean,
  aspect = 1.6
): CameraTargetPose {
  const chamber = getChamberTransform(stoneId, isMobile, aspect)
  const [cx, cy, cz] = chamber.crystalPosition

  if (isMobile) {
    return {
      position: new THREE.Vector3(cx, cy - 0.12, cz + 2.35),
      lookAt: new THREE.Vector3(cx, cy - 0.28, cz),
    }
  }

  // Left-shifted lookAt projects the 3D crystal comfortably on the right side (~62% viewport width)
  return {
    position: new THREE.Vector3(cx - 0.56, cy + 0.08, cz + 2.28),
    lookAt: new THREE.Vector3(cx - 0.52, cy + 0.02, cz),
  }
}

/**
 * Returns hero close-up framing centered on the Infinity Gauntlet altar.
 */
export function getGauntletHeroPose(isMobile: boolean): CameraTargetPose {
  return {
    position: new THREE.Vector3(0, GAUNTLET_ALTAR_POSITION[1] + 0.04, isMobile ? 3.55 : 3.05),
    lookAt: new THREE.Vector3(0, GAUNTLET_ALTAR_POSITION[1] - 0.05, GAUNTLET_ALTAR_POSITION[2]),
  }
}
