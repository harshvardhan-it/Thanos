import type { StoneId } from '../types/thanos'

export interface SocketAnchorSpec {
  stoneId: StoneId
  nodeName: string
  fallbackPosition: [number, number, number]
  socketRadius: number
}

export interface StoneAssetSpec {
  id: StoneId
  glbPath: string
  socketNodeName: string
  silhouetteSpec: string
  /** Height in world units after the loader normalises the asset's bounding box. */
  targetHeight: number
}

export const GAUNTLET_GLB_PATH = '/assets/gauntlet.glb'

export const GAUNTLET_RIG_NODES = {
  palm: 'Palm',
  cuff: 'ForearmCuff',
  thumb: 'Thumb',
  index: 'Index',
  middle: 'Middle',
  ring: 'Ring',
  pinky: 'Pinky',
} as const

/**
 * Six anatomical socket anchors calibrated to Reference B (left-handed dorsal view):
 * - Thumb (Time) on the right side
 * - Knuckles running right-to-left from Index (Space) -> Middle (Soul) -> Ring (Reality) -> Pinky (Power)
 * - Center dorsal filigree medallion (Mind)
 */
export const STONE_SOCKET_ANCHORS: Record<StoneId, SocketAnchorSpec> = {
  time: {
    stoneId: 'time',
    nodeName: 'socket_time',
    fallbackPosition: [0.49, -0.09, 0.145],
    socketRadius: 0.088,
  },
  power: {
    stoneId: 'power',
    nodeName: 'socket_power',
    fallbackPosition: [0.29, 0.34, 0.21],
    socketRadius: 0.092,
  },
  space: {
    stoneId: 'space',
    nodeName: 'socket_space',
    fallbackPosition: [0.06, 0.39, 0.235],
    socketRadius: 0.098,
  },
  reality: {
    stoneId: 'reality',
    nodeName: 'socket_reality',
    fallbackPosition: [-0.18, 0.36, 0.215],
    socketRadius: 0.092,
  },
  soul: {
    stoneId: 'soul',
    nodeName: 'socket_soul',
    fallbackPosition: [-0.39, 0.29, 0.18],
    socketRadius: 0.085,
  },
  mind: {
    stoneId: 'mind',
    nodeName: 'socket_mind',
    fallbackPosition: [-0.05, 0.03, 0.265],
    socketRadius: 0.148,
  },
}

/**
 * Individual gemstone specifications derived from Reference C:
 * Each Stone has a distinct silhouette, cut/fracture geometry, proportions, and inner glow.
 */
export const STONE_ASSET_SPECS: Record<StoneId, StoneAssetSpec> = {
  space: {
    id: 'space',
    glbPath: '/assets/stones/space.glb',
    socketNodeName: 'socket_space',
    silhouetteSpec:
      'Tall asymmetric blue shard with a lean, jagged crown, flared girdle and a deep-faceted body',
    targetHeight: 1.12,
  },
  mind: {
    id: 'mind',
    glbPath: '/assets/stones/mind.glb',
    socketNodeName: 'socket_mind',
    silhouetteSpec:
      'Compact chunky gold octahedral stone with a broad table, clipped corners and a squat silhouette',
    targetHeight: 1.12,
  },
  reality: {
    id: 'reality',
    glbPath: '/assets/stones/reality.glb',
    socketNodeName: 'socket_reality',
    silhouetteSpec:
      'Wide angular red diamond fragment with an S-curved waist, faceted arms and a pointed culet',
    targetHeight: 1.12,
  },
  power: {
    id: 'power',
    glbPath: '/assets/stones/power.glb',
    socketNodeName: 'socket_power',
    silhouetteSpec:
      'Tall violet crystal with broad shoulders, fluted sides and a flat crowned top',
    targetHeight: 1.12,
  },
  time: {
    id: 'time',
    glbPath: '/assets/stones/time.glb',
    socketNodeName: 'socket_time',
    silhouetteSpec:
      'Narrow upright green stepped prism with a tiered girdle and a sharp peak',
    targetHeight: 1.12,
  },
  soul: {
    id: 'soul',
    glbPath: '/assets/stones/soul.glb',
    socketNodeName: 'socket_soul',
    silhouetteSpec:
      'Small tilted orange cushion-cut fragment with a low, wide profile and soft-stacked facets',
    targetHeight: 1.12,
  },
}
