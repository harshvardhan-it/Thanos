import { describe, expect, it } from 'vitest'
import type { ModelEntry } from '../types/thanos'
import { resolveStoneDisplayModel } from './stoneModelPreferences'

function makeModel(
  modelId: string,
  displayName: string,
  capabilities: ModelEntry['capabilities'],
  roleType: ModelEntry['role_type'] = 'primary',
  priority = 10,
  isEnabled = true,
): ModelEntry {
  return {
    model_id: modelId,
    display_name: displayName,
    provider: 'openrouter',
    capabilities,
    context_window: 1000000,
    input_modalities: ['text'],
    output_modalities: ['text'],
    api_config: {},
    supported_params: [],
    is_enabled: isEnabled,
    role_type: roleType,
    priority,
    availability_status: 'available',
    updated_at: '2026-01-01T00:00:00Z',
  } as ModelEntry
}

describe('stone display model preference', () => {
  const models = [
    makeModel('z-ai/glm-5.3:free', 'GLM 5.3', ['mind', 'soul', 'time', 'power']),
    makeModel(
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
      'Nemotron 3 Nano Omni',
      ['reality', 'space'],
    ),
    makeModel('nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra', [
      'mind',
      'soul',
      'time',
      'power',
    ]),
    makeModel('nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL', [
      'reality',
      'space',
      'time',
    ]),
    makeModel('recursive/flint-v1.1:free', 'Recursive: Flint 1.1', ['power']),
  ]

  it('shows the roster primary for each stone, not the first registry entry', () => {
    expect(resolveStoneDisplayModel(models, 'space')?.model_id).toBe(
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    )
    expect(resolveStoneDisplayModel(models, 'mind')?.model_id).toBe(
      'nvidia/nemotron-3-ultra-550b-a55b:free',
    )
    expect(resolveStoneDisplayModel(models, 'reality')?.model_id).toBe(
      'nvidia/nemotron-3.5-super-vl:free',
    )
    expect(resolveStoneDisplayModel(models, 'power')?.model_id).toBe(
      'recursive/flint-v1.1:free',
    )
    expect(resolveStoneDisplayModel(models, 'time')?.model_id).toBe(
      'nvidia/nemotron-3-ultra-550b-a55b:free',
    )
    expect(resolveStoneDisplayModel(models, 'soul')?.model_id).toBe(
      'z-ai/glm-5.3:free',
    )
  })

  it('falls back to the first enabled primary when the preferred model is disabled', () => {
    const disabledSuper = models.map((model) =>
      model.model_id === 'nvidia/nemotron-3.5-super-vl:free'
        ? { ...model, is_enabled: false }
        : model,
    )

    expect(resolveStoneDisplayModel(disabledSuper, 'reality')?.model_id).toBe(
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    )
  })

  it('falls back to any enabled model when no primary exists', () => {
    const standbyOnly = models.map((model) => ({
      ...model,
      role_type: 'standby' as const,
      is_enabled: model.model_id !== 'recursive/flint-v1.1:free',
    }))

    expect(resolveStoneDisplayModel(standbyOnly, 'power')?.model_id).toBe(
      'z-ai/glm-5.3:free',
    )
  })

  it('returns undefined when nothing is enabled', () => {
    const disabled = models.map((model) => ({ ...model, is_enabled: false }))

    expect(resolveStoneDisplayModel(disabled, 'mind')).toBeUndefined()
  })
})