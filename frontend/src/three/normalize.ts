import { Box3, type Object3D, Vector3 } from 'three'

export interface NormalizedTransform {
  scale: number
  position: Vector3
}

/**
 * Uniformly scale an object so its bounding-box height equals `targetHeight`
 * and re-centre it on X/Z, with the base sitting near y=0.
 *
 * This is what keeps six differently-proportioned crystals on one shelf (and
 * inside six differently sized sockets) without hand-tuned per-asset scales.
 */
export function normalisedTransform(
  object: Object3D,
  targetHeight: number,
): NormalizedTransform {
  object.updateMatrixWorld(true)
  const box = new Box3().setFromObject(object)
  const size = new Vector3()
  const center = new Vector3()
  box.getSize(size)
  box.getCenter(center)

  const scale = targetHeight / (size.y || 1)
  return {
    scale,
    position: new Vector3(-center.x * scale, -center.y * scale, -center.z * scale),
  }
}
