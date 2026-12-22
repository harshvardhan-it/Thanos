import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * Generates a warm gold + cool rim studio PMREM environment texture directly on
 * the active WebGLRenderer without `@react-three/drei`'s `<EnvironmentPortal>`,
 * avoiding virtual-scene CubeCamera teardown crashes across stage transitions.
 */
export function StudioEnvironment() {
  const { gl, scene } = useThree()

  useEffect(() => {
    const ctx = gl.getContext?.()
    if (!ctx || ctx.isContextLost?.()) return

    const width = 128
    const height = 64
    const data = new Uint8Array(width * height * 4)

    for (let y = 0; y < height; y++) {
      const v = y / (height - 1)
      const phi = (1 - v) * Math.PI
      const sinPhi = Math.sin(phi)
      const dirY = Math.cos(phi)

      for (let x = 0; x < width; x++) {
        const u = x / (width - 1)
        const theta = (u - 0.5) * Math.PI * 2
        const dirX = sinPhi * Math.sin(theta)
        const dirZ = sinPhi * Math.cos(theta)

        // Base dark obsidian vault tone
        let r = 18
        let g = 15
        let b = 20

        // Warm overhead softbox (gold highlights on dorsal armor & facets)
        const topGlow = Math.max(0, dirY) ** 2.4
        r += topGlow * 235
        g += topGlow * 205
        b += topGlow * 145

        // Front-fill softbox
        const frontGlow = Math.max(0, dirZ) ** 2.8
        r += frontGlow * 185
        g += frontGlow * 145
        b += frontGlow * 85

        // Right warm gold rim
        const rightRim = Math.max(0, dirX) ** 3.2
        r += rightRim * 175
        g += rightRim * 128
        b += rightRim * 58

        // Left cool rim for silhouette separation
        const leftRim = Math.max(0, -dirX) ** 3.0
        r += leftRim * 95
        g += leftRim * 130
        b += leftRim * 195

        const idx = (y * width + x) * 4
        data[idx] = Math.min(255, Math.round(r))
        data[idx + 1] = Math.min(255, Math.round(g))
        data[idx + 2] = Math.min(255, Math.round(b))
        data[idx + 3] = 255
      }
    }

    const equirect = new THREE.DataTexture(data, width, height, THREE.RGBAFormat)
    equirect.mapping = THREE.EquirectangularReflectionMapping
    equirect.colorSpace = THREE.SRGBColorSpace
    equirect.needsUpdate = true

    let pmrem: THREE.PMREMGenerator | null = null
    let envTarget: THREE.WebGLRenderTarget | null = null
    const prevEnv = scene.environment

    try {
      pmrem = new THREE.PMREMGenerator(gl)
      pmrem.compileEquirectangularShader()
      envTarget = pmrem.fromEquirectangular(equirect)
      scene.environment = envTarget.texture
    } catch {
      // Fall back cleanly to scene lights if PMREM cannot compile during lost context
    } finally {
      equirect.dispose()
      pmrem?.dispose()
    }

    return () => {
      if (envTarget && scene.environment === envTarget.texture) {
        scene.environment = prevEnv
      }
      envTarget?.dispose()
    }
  }, [gl, scene])

  return null
}
