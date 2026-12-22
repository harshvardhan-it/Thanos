import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { cloneAndPrepareGem } from './gemMaterial'
import { normalisedTransform } from './normalize'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  computeSocketGemFit,
} from './gauntlet/socketAnchors'
import { computeFlightLandingMatrix, decomposeFlightLanding } from './landingTransform'

function normMatrix(
  transform: { scale: number; position: THREE.Vector3 },
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    transform.position.clone(),
    new THREE.Quaternion(),
    new THREE.Vector3(transform.scale, transform.scale, transform.scale),
  )
}

function expectMatrixClose(actual: THREE.Matrix4, expected: THREE.Matrix4) {
  for (let i = 0; i < 16; i += 1) {
    expect(actual.elements[i]).toBeCloseTo(expected.elements[i], 6)
  }
}

describe('gauntlet landing transform', () => {
  it('lands the world-space flight exactly on the mounted gem transform', () => {
    for (const stoneId of ORDERED_SOCKET_STONES) {
      const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
      const prepared = cloneAndPrepareGem(new THREE.Object3D(), '#ffffff', { stoneId })

      const flightNorm = normalisedTransform(prepared.clone, 0.96)
      const socketNorm = normalisedTransform(prepared.clone, anchor.targetGemHeight)
      const fit = computeSocketGemFit(prepared.clone, socketNorm.scale, anchor)
      const fitVector = new THREE.Vector3(fit[0], fit[1], fit[2])

      // Synthetic but non-uniform socket world transform (position, tilt, altar scale).
      const gemAnchor = new THREE.Group()
      gemAnchor.position.set(0.12, 0.2, 0.34)
      gemAnchor.rotation.set(0.2, -0.35, 0.1)
      gemAnchor.scale.setScalar(0.68)
      gemAnchor.updateMatrixWorld(true)

      const landing = decomposeFlightLanding(
        computeFlightLandingMatrix({
          gemAnchorWorld: gemAnchor.matrixWorld,
          socketFit: fitVector,
          socketNormalized: socketNorm,
          flightNormalized: flightNorm,
        }),
      )
      const flightMatrix = new THREE.Matrix4().compose(
        landing.position,
        landing.quaternion,
        landing.scale,
      )

      const mountedMatrix = gemAnchor.matrixWorld
        .clone()
        .multiply(new THREE.Matrix4().makeScale(fit[0], fit[1], fit[2]))
        .multiply(normMatrix(socketNorm))

      expectMatrixClose(
        flightMatrix.clone().multiply(normMatrix(flightNorm)),
        mountedMatrix,
      )

      prepared.dispose()
    }
  })
})