import { describe, expect, it } from 'vitest'
import {
  getChamberTransform,
  getExecutionAltarPose,
  getExecutionCameraPose,
} from './chamberLayout'

describe('chamber layout modes', () => {
  it('keeps the overview chamber row high and lowers execution pedestals', () => {
    const overview = getChamberTransform('space', false, 1.6, 'overview')
    const execution = getChamberTransform('space', false, 1.6, 'execution')

    expect(overview.position[1]).toBe(-0.58)
    expect(execution.position[1]).toBe(-0.92)
    expect(execution.position[0]).toBeGreaterThan(overview.position[0])
  })

  it('raises the gauntlet altar and uses a wider execution camera', () => {
    const altar = getExecutionAltarPose(false)
    expect(altar.position[1]).toBe(1.72)
    expect(altar.scale).toBe(1.1)

    const overview = getExecutionCameraPose(1.6, false)
    expect(overview.position.y).toBe(0.58)
    expect(overview.lookAt.y).toBe(0.55)
    expect(overview.position.z).toBe(8.85)
  })
})