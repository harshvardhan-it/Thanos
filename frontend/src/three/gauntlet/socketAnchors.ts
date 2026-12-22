import * as THREE from 'three'
import type { StoneId } from '../../types/thanos'
import { STONE_SOCKET_ANCHORS } from '../assetManifest'

export type SocketParentAssembly = 'palm' | 'pinky' | 'ring' | 'middle' | 'index' | 'thumb'

export type SocketContourShape = 'oval' | 'cushion' | 'teardrop' | 'round' | 'octagon'

export interface GauntletSocketAnchor {
  stoneId: StoneId
  nodeName: string
  /** Anatomical sub-assembly that physically owns and carries this socket. */
  parentAssembly: SocketParentAssembly
  /** Tailored bezel outline matching this gemstone's lower crystalline footprint. */
  contour: SocketContourShape
  /** Local position inside the owning assembly (`palmGroup`, `finger.root`, or `thumb.proximal`). */
  parentLocalPosition: [number, number, number]
  /** Unit outward-facing normal inside the owning assembly. */
  parentOutwardNormal: [number, number, number]
  /** Local position inside the Gauntlet hand root group at rest pose (dorsal face +Z, thumb +X). */
  localPosition: [number, number, number]
  /** Unit outward-facing normal direction inside hand root group at rest pose. */
  outwardNormal: [number, number, number]
  /** Inner radius of the bezel rim in Gauntlet local units. */
  socketRadius: number
  /** Recess depth of the inner cavity behind the bezel lip. */
  socketDepth: number
  /** Axial offset along +normal for the mounted stone's center so ~20% of the stone sits recessed inside the cavity. */
  seatOffsetZ: number
  /** Number of sculpted gold retaining claws gripping this stone's waist. */
  clawCount: number
  /** Target normalized vertical size of the mounted Stone GLB inside this socket. */
  targetGemHeight: number
  /** Aspect stretch [x, y, z] inside the custom socket frame. */
  mountScale: [number, number, number]
  /** Placement sequence order when channeling all six Stones. */
  sequenceIndex: number
}

export interface SocketWorldTransform {
  stoneId: StoneId
  worldPosition: THREE.Vector3
  worldNormal: THREE.Vector3
  worldQuaternion: THREE.Quaternion
  socketRadius: number
}

const UP_AXIS = new THREE.Vector3(0, 0, 1)

function normalizeTuple(v: [number, number, number]): [number, number, number] {
  const vec = new THREE.Vector3(v[0], v[1], v[2]).normalize()
  return [vec.x, vec.y, vec.z]
}

/**
 * MCU Avengers: Infinity War left-hand anatomical socket definitions (dorsal +Z view, fingertips +Y, thumb +X):
 * - Little finger knuckle (Pinky, left -X): Soul (Orange) -> parented to pinky assembly
 * - Ring finger knuckle: Reality (Red) -> parented to ring assembly
 * - Middle finger knuckle: Space (Blue) -> parented to middle assembly
 * - Index finger knuckle: Power (Purple) -> parented to index assembly
 * - Thumb dorsal armor (Thumb, right +X): Time (Green) -> parented to thumb proximal assembly
 * - Back of hand central plate: Mind (Yellow) -> parented to dorsal palm assembly
 */
export const GAUNTLET_SOCKET_ANCHORS: Record<StoneId, GauntletSocketAnchor> = {
  soul: {
    stoneId: 'soul',
    nodeName: STONE_SOCKET_ANCHORS.soul.nodeName,
    parentAssembly: 'pinky',
    contour: 'cushion',
    parentLocalPosition: [0.0, -0.02, 0.148],
    parentOutwardNormal: normalizeTuple([0.0, 0.09, 0.996]),
    localPosition: [-0.405, 0.325, 0.162],
    outwardNormal: normalizeTuple([-0.24, 0.09, 0.966]),
    socketRadius: 0.078,
    socketDepth: 0.048,
    seatOffsetZ: 0.012,
    clawCount: 4,
    targetGemHeight: 0.128,
    mountScale: [1, 1, 0.78],
    sequenceIndex: 0,
  },
  reality: {
    stoneId: 'reality',
    nodeName: STONE_SOCKET_ANCHORS.reality.nodeName,
    parentAssembly: 'ring',
    contour: 'teardrop',
    parentLocalPosition: [0.0, -0.018, 0.164],
    parentOutwardNormal: normalizeTuple([0.0, 0.1, 0.995]),
    localPosition: [-0.178, 0.384, 0.199],
    outwardNormal: normalizeTuple([-0.1, 0.1, 0.99]),
    socketRadius: 0.086,
    socketDepth: 0.052,
    seatOffsetZ: 0.013,
    clawCount: 4,
    targetGemHeight: 0.14,
    mountScale: [1, 1, 0.78],
    sequenceIndex: 1,
  },
  space: {
    stoneId: 'space',
    nodeName: STONE_SOCKET_ANCHORS.space.nodeName,
    parentAssembly: 'middle',
    contour: 'cushion',
    parentLocalPosition: [0.0, -0.016, 0.174],
    parentOutwardNormal: normalizeTuple([0.0, 0.1, 0.995]),
    localPosition: [0.058, 0.408, 0.216],
    outwardNormal: normalizeTuple([0.02, 0.1, 0.995]),
    socketRadius: 0.092,
    socketDepth: 0.056,
    seatOffsetZ: 0.014,
    clawCount: 4,
    targetGemHeight: 0.15,
    mountScale: [1, 1, 0.78],
    sequenceIndex: 2,
  },
  power: {
    stoneId: 'power',
    nodeName: STONE_SOCKET_ANCHORS.power.nodeName,
    parentAssembly: 'index',
    contour: 'round',
    parentLocalPosition: [0.0, -0.018, 0.162],
    parentOutwardNormal: normalizeTuple([0.0, 0.09, 0.996]),
    localPosition: [0.296, 0.368, 0.188],
    outwardNormal: normalizeTuple([0.16, 0.09, 0.983]),
    socketRadius: 0.086,
    socketDepth: 0.052,
    seatOffsetZ: 0.013,
    clawCount: 4,
    targetGemHeight: 0.152,
    mountScale: [1.02, 1.04, 0.8],
    sequenceIndex: 3,
  },
  time: {
    stoneId: 'time',
    nodeName: STONE_SOCKET_ANCHORS.time.nodeName,
    parentAssembly: 'thumb',
    contour: 'octagon',
    parentLocalPosition: [0.032, 0.088, 0.082],
    parentOutwardNormal: normalizeTuple([0.28, 0.04, 0.959]),
    localPosition: [0.495, 0.095, 0.114],
    outwardNormal: normalizeTuple([0.42, 0.02, 0.907]),
    socketRadius: 0.078,
    socketDepth: 0.062,
    seatOffsetZ: 0.011,
    clawCount: 4,
    targetGemHeight: 0.142,
    mountScale: [1.02, 1.02, 0.78],
    sequenceIndex: 4,
  },
  mind: {
    stoneId: 'mind',
    nodeName: STONE_SOCKET_ANCHORS.mind.nodeName,
    parentAssembly: 'palm',
    contour: 'oval',
    parentLocalPosition: [-0.036, -0.01, 0.214],
    parentOutwardNormal: normalizeTuple([0.0, 0.04, 0.999]),
    localPosition: [-0.036, -0.01, 0.214],
    outwardNormal: normalizeTuple([0.0, 0.04, 0.999]),
    socketRadius: 0.14,
    socketDepth: 0.066,
    seatOffsetZ: 0.016,
    clawCount: 6,
    targetGemHeight: 0.278,
    mountScale: [1.06, 1.04, 0.78],
    sequenceIndex: 5,
  },
}

export const ORDERED_SOCKET_STONES: StoneId[] = [
  'soul',
  'reality',
  'space',
  'power',
  'time',
  'mind',
]

/**
 * Computes a quaternion orienting local +Z onto the given outward socket normal.
 */
export function getSocketOrientation(outwardNormal: [number, number, number]): THREE.Quaternion {
  const normal = new THREE.Vector3(
    outwardNormal[0],
    outwardNormal[1],
    outwardNormal[2]
  ).normalize()
  return new THREE.Quaternion().setFromUnitVectors(UP_AXIS, normal)
}

/**
 * Converts a local socket anchor inside `rootObject` (or an actual hierarchical socket node)
 * into world-space coordinates and orientation.
 */
export function getSocketWorldTransform(
  rootObject: THREE.Object3D,
  anchor: GauntletSocketAnchor,
  socketNode?: THREE.Object3D
): SocketWorldTransform {
  if (socketNode) {
    socketNode.updateWorldMatrix(true, false)
    const worldPosition = new THREE.Vector3()
    const worldQuaternion = new THREE.Quaternion()
    socketNode.getWorldPosition(worldPosition)
    socketNode.getWorldQuaternion(worldQuaternion)
    const worldNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuaternion).normalize()
    return {
      stoneId: anchor.stoneId,
      worldPosition,
      worldNormal,
      worldQuaternion,
      socketRadius: anchor.socketRadius,
    }
  }

  rootObject.updateWorldMatrix(true, false)

  const worldPosition = new THREE.Vector3(...anchor.localPosition).applyMatrix4(
    rootObject.matrixWorld
  )

  const worldQuaternion = new THREE.Quaternion()
  rootObject.getWorldQuaternion(worldQuaternion)
  const localOrientation = getSocketOrientation(anchor.outwardNormal)
  worldQuaternion.multiply(localOrientation)

  const worldNormal = new THREE.Vector3(...anchor.outwardNormal)
    .applyQuaternion(rootObject.getWorldQuaternion(new THREE.Quaternion()))
    .normalize()

  return {
    stoneId: anchor.stoneId,
    worldPosition,
    worldNormal,
    worldQuaternion,
    socketRadius: anchor.socketRadius,
  }
}

/**
 * Fits a normalized crystal clone inside its tailored socket bezel so narrow crystals
 * don't look starved and wide crystals never spill past the retaining claws.
 */
export function computeSocketGemFit(
  clone: THREE.Object3D,
  normScale: number,
  anchor: GauntletSocketAnchor
): [number, number, number] {
  clone.updateMatrixWorld(true)
  const size = new THREE.Box3().setFromObject(clone).getSize(new THREE.Vector3())
  const rawW = Math.max(size.x * normScale, 0.001)
  const rawH = Math.max(size.y * normScale, 0.001)

  const maxW = anchor.socketRadius * (anchor.contour === 'oval' ? 1.54 : 1.58)
  const minW = anchor.socketRadius * (anchor.contour === 'oval' ? 1.25 : 1.22)
  const maxH = anchor.socketRadius * (anchor.contour === 'oval' ? 2.22 : 1.92)

  let sx = anchor.mountScale[0]
  let sy = anchor.mountScale[1]
  const sz = anchor.mountScale[2]

  if (rawH * sy > maxH) {
    const k = maxH / (rawH * sy)
    sx *= k
    sy *= k
  }
  if (rawW * sx > maxW) {
    const k = maxW / (rawW * sx)
    sx *= k
    sy *= k
  } else if (rawW * sx < minW) {
    sx *= Math.min(1.42, minW / (rawW * sx))
  }

  return [sx, sy, sz]
}

export interface ValidatedGlbSockets {
  valid: boolean
  nodes: Partial<Record<StoneId, THREE.Object3D>>
  missing: StoneId[]
}

/**
 * Checks whether an optional GLB scene defines all six expected socket anchor nodes.
 */
export function validateGlbSockets(rootObject: THREE.Object3D): ValidatedGlbSockets {
  const nodes: Partial<Record<StoneId, THREE.Object3D>> = {}
  const missing: StoneId[] = []

  for (const stoneId of ORDERED_SOCKET_STONES) {
    const nodeName = GAUNTLET_SOCKET_ANCHORS[stoneId].nodeName
    const found = rootObject.getObjectByName(nodeName)
    if (found) {
      nodes[stoneId] = found
    } else {
      missing.push(stoneId)
    }
  }

  return {
    valid: missing.length === 0,
    nodes,
    missing,
  }
}
