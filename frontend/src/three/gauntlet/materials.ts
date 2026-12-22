import * as THREE from 'three'

export interface GauntletMaterialSet {
  /** Main forged weathered metallic gold armor shell. */
  burnishedGold: THREE.MeshPhysicalMaterial
  /** Secondary aged darker gold-bronze for overlapping armor plates, thenar/hypothenar & flanks. */
  agedBronze: THREE.MeshPhysicalMaterial
  /** Brighter chiseled champagne-gold bezels, beaded Mind collar, finger filigree & cuff lattice. */
  filigreeGold: THREE.MeshPhysicalMaterial
  /** Darker oxidized bronze for recessed armor valleys, cuff plaque wells, and socket cavities. */
  recessedBronze: THREE.MeshPhysicalMaterial
  /** Articulated dark bronze-iron for finger hinge joints and separators. */
  jointGunmetal: THREE.MeshPhysicalMaterial
  /** Deep dark brown metallic inner sleeve & palm articulation lining. */
  innerLining: THREE.MeshPhysicalMaterial
  /** Disposes procedural textures and PBR materials on unmount. */
  dispose: () => void
}

/**
 * Generates deterministic weathered antique-bronze patina diffuse, roughness, and bump
 * DataTextures matching the hammered mottled bronze-gold finish in the Gauntlet reference photo.
 */
function createWeatheredBronzeTextures(): {
  albedoMap: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  bumpMap: THREE.DataTexture
} {
  const size = 256
  const totalPixels = size * size
  const albedoData = new Uint8Array(totalPixels * 4)
  const roughData = new Uint8Array(totalPixels * 4)
  const bumpData = new Uint8Array(totalPixels * 4)

  // Smooth 2D value-noise helper so roughness/bump maps avoid row-constant scanline streaks
  const hash2D = (ix: number, iy: number): number => {
    let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + 731947) | 0
    n = Math.imul(n ^ (n >>> 13), 1274126177) | 0
    return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff
  }

  const valueNoise2D = (x: number, y: number, period: number): number => {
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

  for (let y = 0; y < size; y++) {
    const ny = y / size

    for (let x = 0; x < size; x++) {
      const nx = x / size
      const idx = (y * size + x) * 4

      // Pure seamless 2D multi-octave mottled bronze oxidation (zero periodic stripes)
      const patinaLow = valueNoise2D(nx * 5 + 1.7, ny * 5 + 3.1, 5) - 0.5
      const patinaMid = valueNoise2D(nx * 14 + 4.3, ny * 14 + 2.9, 14) - 0.5
      const microHammer = valueNoise2D(nx * 44, ny * 44, 44) - 0.5
      const fineNoise = hash2D(x, y) - 0.5
      const shade =
        0.89 + patinaLow * 0.14 + patinaMid * 0.08 + microHammer * 0.04 + fineNoise * 0.015

      albedoData[idx] = Math.max(110, Math.min(255, Math.round(230 * shade)))
      albedoData[idx + 1] = Math.max(85, Math.min(255, Math.round(188 * shade)))
      albedoData[idx + 2] = Math.max(45, Math.min(220, Math.round(115 * shade)))
      albedoData[idx + 3] = 255

      const roughVal = Math.max(
        45,
        Math.min(225, Math.round(116 - patinaLow * 42 + patinaMid * 26 + microHammer * 18))
      )
      const bumpVal = Math.max(
        40,
        Math.min(225, Math.round(128 + patinaMid * 26 + microHammer * 16))
      )

      roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = roughVal
      roughData[idx + 3] = 255

      bumpData[idx] = bumpData[idx + 1] = bumpData[idx + 2] = bumpVal
      bumpData[idx + 3] = 255
    }
  }

  const albedoMap = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat)
  albedoMap.colorSpace = THREE.SRGBColorSpace
  albedoMap.wrapS = albedoMap.wrapT = THREE.RepeatWrapping
  albedoMap.repeat.set(2.5, 2.5)
  albedoMap.needsUpdate = true

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat)
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.repeat.set(2.5, 2.5)
  roughnessMap.needsUpdate = true

  const bumpMap = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat)
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(2.5, 2.5)
  bumpMap.needsUpdate = true

  return { albedoMap, roughnessMap, bumpMap }
}

/**
 * Creates a reusable, disposable PBR material suite tuned directly to the
 * weathered antique bronze & champagne-gold Uru armor in the reference Gauntlet photo.
 */
export function createGauntletMaterialSet(): GauntletMaterialSet {
  const { albedoMap, roughnessMap, bumpMap } = createWeatheredBronzeTextures()

  const burnishedGold = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_burnished_gold',
    color: new THREE.Color('#c49952'),
    map: albedoMap,
    metalness: 0.87,
    roughness: 0.34,
    roughnessMap,
    bumpMap,
    bumpScale: 0.011,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
    reflectivity: 0.94,
    envMapIntensity: 1.75,
  })

  const agedBronze = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_aged_bronze',
    color: new THREE.Color('#916934'),
    map: albedoMap,
    metalness: 0.82,
    roughness: 0.43,
    roughnessMap,
    bumpMap,
    bumpScale: 0.014,
    clearcoat: 0.16,
    clearcoatRoughness: 0.4,
    reflectivity: 0.88,
    envMapIntensity: 1.45,
  })

  const filigreeGold = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_filigree_gold',
    color: new THREE.Color('#e8cc88'),
    map: albedoMap,
    metalness: 0.93,
    roughness: 0.21,
    roughnessMap,
    bumpMap,
    bumpScale: 0.005,
    clearcoat: 0.38,
    clearcoatRoughness: 0.2,
    reflectivity: 1.0,
    envMapIntensity: 1.98,
  })

  const recessedBronze = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_recessed_bronze',
    color: new THREE.Color('#4a3217'),
    map: albedoMap,
    metalness: 0.78,
    roughness: 0.57,
    roughnessMap,
    bumpMap,
    bumpScale: 0.013,
    clearcoat: 0.1,
    clearcoatRoughness: 0.52,
    envMapIntensity: 1.1,
  })

  const jointGunmetal = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_joint_gunmetal',
    color: new THREE.Color('#2c2015'),
    metalness: 0.82,
    roughness: 0.44,
    roughnessMap,
    clearcoat: 0.16,
    clearcoatRoughness: 0.4,
    envMapIntensity: 1.0,
  })

  const innerLining = new THREE.MeshPhysicalMaterial({
    name: 'gauntlet_inner_lining',
    color: new THREE.Color('#1c140e'),
    metalness: 0.62,
    roughness: 0.68,
    roughnessMap,
    clearcoat: 0.08,
    clearcoatRoughness: 0.58,
    envMapIntensity: 0.72,
  })

  const dispose = () => {
    burnishedGold.dispose()
    agedBronze.dispose()
    filigreeGold.dispose()
    recessedBronze.dispose()
    jointGunmetal.dispose()
    innerLining.dispose()
    albedoMap.dispose()
    roughnessMap.dispose()
    bumpMap.dispose()
  }

  return {
    burnishedGold,
    agedBronze,
    filigreeGold,
    recessedBronze,
    jointGunmetal,
    innerLining,
    dispose,
  }
}
