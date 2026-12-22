import type { ModelEntry, StoneId } from '../types/thanos'

/**
 * Display preference for each stone's primary model, matching THANOS's roster.
 *
 * Routing still chooses among enabled models by capability/role/priority; this
 * map only keeps the chamber cards from surfacing an arbitrary first registry
 * entry when several models share a capability.
 */
export const STONE_PRIMARY_MODEL_ID: Record<StoneId, string> = {
  space: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  mind: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  reality: 'nvidia/nemotron-3.5-super-vl:free',
  power: 'recursive/flint-v1.1:free',
  time: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  soul: 'z-ai/glm-5.3:free',
}

export function resolveStoneDisplayModel(
  assignedModels: ModelEntry[],
  stoneId: StoneId,
): ModelEntry | undefined {
  const enabled = assignedModels.filter(
    (model) => model.is_enabled && model.capabilities.includes(stoneId),
  )
  const preferred = enabled.find(
    (model) => model.model_id === STONE_PRIMARY_MODEL_ID[stoneId],
  )
  if (preferred) return preferred

  const primary = enabled
    .filter((model) => model.role_type === 'primary')
    .sort(
      (a, b) =>
        a.priority - b.priority || a.display_name.localeCompare(b.display_name),
    )[0]

  return primary ?? enabled[0]
}