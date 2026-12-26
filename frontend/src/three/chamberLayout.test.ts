import { describe, expect, it } from 'vitest'
import { ATELIER_STONE_ORDER } from '../data/stoneLore'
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

  it('spaces mobile execution chambers and plaques without vertical or center overlap', () => {
    const transforms = ATELIER_STONE_ORDER.map((id) =>
      getChamberTransform(id, true, 0.74, 'execution'),
    )
    const mobileChamberScale = 0.48
    const boxHeight = 1.314 * mobileChamberScale
    const plaqueAllowance = 0.42

    // Left column (Space, Reality, Time) and Right column (Mind, Power, Soul)
    for (const colOffset of [0, 1]) {
      const row0 = transforms[colOffset]
      const row1 = transforms[colOffset + 2]
      const row2 = transforms[colOffset + 4]

      expect(row0.position[0]).toBe(row1.position[0])
      expect(row1.position[0]).toBe(row2.position[0])
      expect(row0.position[1] - row1.position[1]).toBeGreaterThan(boxHeight + plaqueAllowance)
      expect(row1.position[1] - row2.position[1]).toBeGreaterThan(boxHeight + plaqueAllowance)
    }

    const mobileCam = getExecutionCameraPose(0.74, true)
    expect(mobileCam.position.z).toBeGreaterThanOrEqual(6.75)
  })
})