import * as THREE from 'three'

export interface NormalizedTransformInput {
  scale: number
  position: THREE.Vector3
}

export interface LandingTransformInputs {
  /** World transform of the socket's gemAnchor, including the altar scale/rotation. */
  gemAnchorWorld: THREE.Matrix4
  /** Per-axis fit computed for the mounted gem, local to the gemAnchor. */
  socketFit: THREE.Vector3
  /** Normalization used by MountedSocketGem (target gem height). */
  socketNormalized: NormalizedTransformInput
  /** Normalization used by the world-space flight (chamber height). */
  flightNormalized: NormalizedTransformInput
}

function normalizedMatrix({ scale, position }: NormalizedTransformInput): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    position.clone(),
    new THREE.Quaternion(),
    new THREE.Vector3(scale, scale, scale),
  )
}

/**
 * Computes the flight group transform that makes the flying stone's final world
 * matrix identical to the mounted gem's world matrix.
 *
 * The flight normalizes its clone to the chamber height and the mounted gem
 * normalizes it to the socket target height plus a socket-fit scale. Those
 * produce different local scales, so a naive final `mountScale` lands with a
 * visible scale pop. This composes the two hierarchies and inverts the flight
 * normalization so the handoff is exact.
 */
export function computeFlightLandingMatrix(
  input: LandingTransformInputs,
): THREE.Matrix4 {
  const fit = new THREE.Matrix4().makeScale(
    input.socketFit.x,
    input.socketFit.y,
    input.socketFit.z,
  )
  const mounted = input.gemAnchorWorld
    .clone()
    .multiply(fit)
    .multiply(normalizedMatrix(input.socketNormalized))

  return mounted.multiply(normalizedMatrix(input.flightNormalized).invert())
}

export interface DecomposedLandingTransform {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  scale: THREE.Vector3
}

export function decomposeFlightLanding(
  matrix: THREE.Matrix4,
): DecomposedLandingTransform {
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  matrix.decompose(position, quaternion, scale)
  return { position, quaternion, scale }
}