import * as THREE from 'three'
import type { StoneId } from '../types/thanos'

export interface PreparedGemMaterials {
  shellMaterials: THREE.MeshPhysicalMaterial[]
  coreMaterials: THREE.MeshStandardMaterial[]
}

let cachedGlowTexture: THREE.DataTexture | null = null
let cachedCrustTextures: {
  roughnessMap: THREE.DataTexture
  bumpMap: THREE.DataTexture
} | null = null

/**
 * Shared radial Gaussian glow DataTexture for soft volumetric Stone aura sprites.
 */
export function getCosmicGlowTexture(): THREE.DataTexture {
  if (cachedGlowTexture) return cachedGlowTexture

  const size = 128
  const data = new Uint8Array(size * size * 4)
  const center = (size - 1) * 0.5

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - center) / center
      const dy = (y - center) / center
      const dist = Math.sqrt(dx * dx + dy * dy)
      const falloff = Math.max(0, 1 - dist)
      const intensity = Math.pow(falloff, 2.0)
      const idx = (y * size + x) * 4
      data[idx] = 255
      data[idx + 1] = 255
      data[idx + 2] = 255
      data[idx + 3] = Math.round(intensity * 255)
    }
  }

  cachedGlowTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  cachedGlowTexture.needsUpdate = true
  return cachedGlowTexture
}

function getMineralCrustTextures(): {
  roughnessMap: THREE.DataTexture
  bumpMap: THREE.DataTexture
} {
  if (cachedCrustTextures) return cachedCrustTextures

  const size = 128
  const roughData = new Uint8Array(size * size * 4)
  const bumpData = new Uint8Array(size * size * 4)

  const hash2D = (ix: number, iy: number) => {
    let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + 918273) | 0
    n = Math.imul(n ^ (n >>> 13), 1274126177) | 0
    return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff
  }

  const smooth2D = (x: number, y: number, period: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const ix0 = ((x0 % period) + period) % period
    const iy0 = ((y0 % period) + period) % period
    const ix1 = (ix0 + 1) % period
    const iy1 = (iy0 + 1) % period
    const a = hash2D(ix0, iy0)
    const b = hash2D(ix1, iy0)
    const c = hash2D(ix0, iy1)
    const d = hash2D(ix1, iy1)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
  }

  // Smooth crystal cleavage striations & cohesive internal mineral grain (eliminates white sparkle speckles)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size
      const striation = Math.sin((nx * 6 + ny * 3) * Math.PI * 2) * 0.5 + 0.5
      const vein = smooth2D(nx * 10, ny * 10, 10)
      const crystal = smooth2D(nx * 24, ny * 24, 24)
      const r = Math.round(62 + vein * 65 + crystal * 35)
      const b = Math.round(108 + striation * 18 + vein * 18)
      const idx = (y * size + x) * 4
      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = r
      roughData[idx + 3] = 255
      bumpData[idx] = bumpData[idx + 1] = bumpData[idx + 2] = b
      bumpData[idx + 3] = 255
    }
  }

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat)
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.needsUpdate = true

  const bumpMap = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat)
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.needsUpdate = true

  cachedCrustTextures = { roughnessMap, bumpMap }
  return cachedCrustTextures
}

interface ShardSpec {
  offset: [number, number, number]
  scale: [number, number, number]
  rot: [number, number, number]
  seed: number
  detail: number
  clipStrength: number
}

interface StoneMineralRecipe {
  overallScale: [number, number, number]
  overallRot: [number, number, number]
  shards: ShardSpec[]
}

/**
 * Hand-tuned angular multi-shard crystal recipes sculpted directly from the
 * six Infinity Stones in `media_1797483360726_1adf11d0.jpg` — zero UV ring stripes.
 */
const STONE_MINERAL_RECIPES: Record<StoneId, StoneMineralRecipe> = {
  // 1. SPACE: Tall cobalt crystal spire with angular upper pyramid + stepped lower shoulder
  space: {
    overallScale: [0.82, 1.14, 0.78],
    overallRot: [0.05, 0.15, -0.08],
    shards: [
      { offset: [0, 0.04, 0], scale: [0.68, 1.05, 0.64], rot: [0.1, 0.4, -0.06], seed: 11, detail: 2, clipStrength: 0.36 },
      { offset: [0.16, -0.18, 0.08], scale: [0.52, 0.65, 0.48], rot: [-0.2, 0.9, 0.28], seed: 23, detail: 2, clipStrength: 0.34 },
      { offset: [-0.14, -0.12, -0.05], scale: [0.46, 0.72, 0.46], rot: [0.24, -0.5, -0.22], seed: 37, detail: 2, clipStrength: 0.32 },
    ],
  },
  // 2. MIND: Upright jagged golden mineral crystal with crisp crown facets
  mind: {
    overallScale: [0.92, 1.08, 0.84],
    overallRot: [0.06, -0.18, 0.08],
    shards: [
      { offset: [0, 0, 0], scale: [0.78, 0.96, 0.72], rot: [0.25, 0.65, 0.12], seed: 41, detail: 2, clipStrength: 0.38 },
      { offset: [-0.18, 0.16, 0.06], scale: [0.48, 0.56, 0.48], rot: [-0.35, 1.1, -0.18], seed: 53, detail: 2, clipStrength: 0.35 },
      { offset: [0.18, -0.14, 0.08], scale: [0.5, 0.58, 0.48], rot: [0.45, -0.8, 0.32], seed: 67, detail: 2, clipStrength: 0.35 },
    ],
  },
  // 3. REALITY: Asymmetric jagged blood-ruby shard leaning up-right with irregular clefts
  reality: {
    overallScale: [0.88, 1.12, 0.8],
    overallRot: [-0.06, 0.22, -0.16],
    shards: [
      { offset: [0.04, 0.06, 0], scale: [0.7, 1.02, 0.6], rot: [0.2, 0.2, -0.28], seed: 79, detail: 2, clipStrength: 0.38 },
      { offset: [-0.2, 0.12, 0.08], scale: [0.46, 0.62, 0.45], rot: [-0.3, 0.9, 0.36], seed: 89, detail: 2, clipStrength: 0.35 },
      { offset: [0.16, -0.22, -0.06], scale: [0.52, 0.56, 0.48], rot: [0.55, -0.4, 0.2], seed: 97, detail: 2, clipStrength: 0.35 },
    ],
  },
  // 4. POWER: Craggy violet-magenta cluster balanced cleanly for both cards and round bezel seating
  power: {
    overallScale: [0.98, 1.02, 0.88],
    overallRot: [0.06, -0.14, 0.04],
    shards: [
      { offset: [0, 0.02, 0], scale: [0.82, 0.9, 0.76], rot: [0.15, 0.5, 0.1], seed: 109, detail: 2, clipStrength: 0.38 },
      { offset: [-0.22, 0.14, 0.08], scale: [0.5, 0.52, 0.48], rot: [0.4, 1.2, -0.28], seed: 127, detail: 2, clipStrength: 0.36 },
      { offset: [0.22, -0.08, 0.08], scale: [0.5, 0.52, 0.48], rot: [-0.45, 0.6, 0.35], seed: 139, detail: 2, clipStrength: 0.36 },
    ],
  },
  // 5. TIME: Upright emerald prism chunk with steep upper bevel & deep green mineral base
  time: {
    overallScale: [0.88, 1.1, 0.84],
    overallRot: [0.04, 0.1, 0.06],
    shards: [
      { offset: [0, 0.02, 0], scale: [0.74, 0.98, 0.68], rot: [0.08, 0.3, 0.05], seed: 151, detail: 2, clipStrength: 0.34 },
      { offset: [0.18, 0.2, 0.06], scale: [0.46, 0.56, 0.46], rot: [-0.25, 0.8, -0.2], seed: 163, detail: 2, clipStrength: 0.32 },
      { offset: [-0.16, -0.16, 0.08], scale: [0.5, 0.58, 0.48], rot: [0.35, -0.6, 0.24], seed: 179, detail: 2, clipStrength: 0.32 },
    ],
  },
  // 6. SOUL: Compact tilted burnt-amber mineral nugget with ember glow & crisp diagonal facets
  soul: {
    overallScale: [0.92, 0.88, 0.82],
    overallRot: [0.1, -0.16, 0.42],
    shards: [
      { offset: [0, 0, 0], scale: [0.78, 0.72, 0.68], rot: [0.22, 0.45, 0.12], seed: 193, detail: 2, clipStrength: 0.35 },
      { offset: [0.18, 0.12, 0.06], scale: [0.46, 0.46, 0.45], rot: [-0.3, 1.0, 0.28], seed: 211, detail: 2, clipStrength: 0.33 },
    ],
  },
}

/**
 * Produces an angular planar-cleaved crystal polyhedron using deterministic spatial
 * crystal-plane quantization (zero sinusoidal bands or pole pinching).
 */
function createAngularShardGeometry(spec: ShardSpec, scaleMul = 1): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.56 * scaleMul, spec.detail)
  const pos = geo.getAttribute('position')

  // Generate 7 fixed cleavage normals from seed so shared positions deform identically
  const planes: [number, number, number][] = []
  for (let p = 0; p < 7; p++) {
    const a = spec.seed * 1.37 + p * 2.39996
    const y = 1 - ((p + 0.5) / 7) * 2
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    planes.push([Math.cos(a) * r, y, Math.sin(a) * r])
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const len = Math.sqrt(x * x + y * y + z * z) || 1
    const nx = x / len
    const ny = y / len
    const nz = z / len

    // Project along dominant cleavage planes to carve asymmetric flat crystal faces
    let maxAlign = 0
    let secondAlign = 0
    for (const [px, py, pz] of planes) {
      const d = Math.abs(nx * px + ny * py + nz * pz)
      if (d > maxAlign) {
        secondAlign = maxAlign
        maxAlign = d
      } else if (d > secondAlign) {
        secondAlign = d
      }
    }

    const stepOffset = 1.0 - spec.clipStrength * (maxAlign - 0.55) + 0.12 * (secondAlign - 0.4)
    pos.setXYZ(
      i,
      x * stepOffset * spec.scale[0],
      y * stepOffset * spec.scale[1],
      z * stepOffset * spec.scale[2]
    )
  }

  pos.needsUpdate = true
  geo.computeVertexNormals()
  return geo
}

/**
 * Builds a fractured, multi-shard dark-mineral crystal with blazing inner plasma core,
 * matching the silhouette and internal glow depth of the supplied reference photo while
 * keeping the caller contract identical.
 */
export function cloneAndPrepareGem(
  _sourceScene: THREE.Object3D,
  colorHex: string,
  options?: {
    coreIntensity?: number
    opacity?: number
    stoneId?: StoneId
  }
): {
  clone: THREE.Object3D
  materials: PreparedGemMaterials
  dispose: () => void
} {
  const stoneId = options?.stoneId ?? 'space'
  const recipe = STONE_MINERAL_RECIPES[stoneId] ?? STONE_MINERAL_RECIPES.space

  const root = new THREE.Group()
  root.scale.set(...recipe.overallScale)
  root.rotation.set(...recipe.overallRot)

  const tint = new THREE.Color(colorHex)
  // Deep rich mineral crystal shell with crisp clearcoat reflections + saturated core
  const deepMineral = tint.clone().multiplyScalar(0.24)
  const hotCoreColor = tint.clone().lerp(new THREE.Color('#ffffff'), 0.22)
  const crust = getMineralCrustTextures()

  const coreIntensity = options?.coreIntensity ?? 3.1
  const baseOpacity = options?.opacity ?? 1

  const shellMat = new THREE.MeshPhysicalMaterial({
    name: `${stoneId}_mineral_shell`,
    color: deepMineral,
    emissive: tint,
    emissiveIntensity: 0.18,
    roughness: 0.18,
    roughnessMap: crust.roughnessMap,
    bumpMap: crust.bumpMap,
    bumpScale: 0.011,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    ior: 2.35,
    reflectivity: 1.0,
    specularIntensity: 1.0,
    specularColor: tint.clone().lerp(new THREE.Color('#ffffff'), 0.65),
    envMapIntensity: 2.2,
    flatShading: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72 * baseOpacity,
    depthWrite: false,
  })

  const coreMat = new THREE.MeshStandardMaterial({
    name: `${stoneId}_plasma_core`,
    color: hotCoreColor,
    emissive: tint.clone().lerp(new THREE.Color('#ffffff'), 0.14),
    emissiveIntensity: coreIntensity,
    roughness: 0.18,
    metalness: 0.0,
    flatShading: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: baseOpacity,
    depthWrite: baseOpacity >= 0.99,
  })

  const createdGeometries: THREE.BufferGeometry[] = []

  recipe.shards.forEach((shard, idx) => {
    const shellGeo = createAngularShardGeometry(shard, 1.0)
    createdGeometries.push(shellGeo)
    const shellMesh = new THREE.Mesh(shellGeo, shellMat)
    shellMesh.name = `${stoneId}_shell_shard_${idx}`
    shellMesh.position.set(...shard.offset)
    shellMesh.rotation.set(...shard.rot)
    root.add(shellMesh)

    const coreGeo = createAngularShardGeometry(shard, idx === 0 ? 0.56 : 0.44)
    createdGeometries.push(coreGeo)
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    coreMesh.name = `${stoneId}_core_shard_${idx}`
    coreMesh.position.set(...shard.offset)
    coreMesh.rotation.set(...shard.rot)
    root.add(coreMesh)
  })

  const dispose = () => {
    shellMat.dispose()
    coreMat.dispose()
    for (const geo of createdGeometries) {
      geo.dispose()
    }
  }

  return {
    clone: root,
    materials: { shellMaterials: [shellMat], coreMaterials: [coreMat] },
    dispose,
  }
}

/**
 * Dynamically updates internal plasma intensity and outer crystal rim opacity.
 */
export function updatePreparedGemGlow(
  materials: PreparedGemMaterials,
  coreIntensity: number,
  shellEmissiveIntensity: number,
  opacity = 1
): void {
  const isFaded = opacity < 0.99
  for (const core of materials.coreMaterials) {
    core.emissiveIntensity = coreIntensity
    core.opacity = isFaded ? opacity * 0.52 : opacity
    core.transparent = true
    core.depthWrite = !isFaded
  }
  for (const shell of materials.shellMaterials) {
    shell.emissiveIntensity = shellEmissiveIntensity
    shell.opacity = (isFaded ? 0.5 : 0.72) * opacity
  }
}
