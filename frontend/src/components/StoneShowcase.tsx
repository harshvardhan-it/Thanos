import { lazy, Suspense, useMemo, type MutableRefObject } from 'react'
import { ATELIER_STONE_ORDER } from '../data/stoneLore'
import { isWebGLAvailable, usePrefersReducedMotion } from '../three/capabilities'
import type { InfinityStone, ModelEntry, StoneId } from '../types/thanos'
import { StoneAlcoveCard } from './StoneAlcoveCard'

const SharedStoneViewsCanvas = lazy(() =>
  import('../three/AtelierCollectionStage').then((mod) => ({
    default: mod.SharedStoneViewsCanvas,
  })),
)

interface StoneShowcaseProps {
  stones: InfinityStone[]
  selectedStone: InfinityStone | null
  channeledStones: StoneId[]
  assembledStones?: StoneId[]
  stonesReady: Record<StoneId, boolean>
  models: ModelEntry[]
  dimmed?: boolean
  hoveredStone?: StoneId | null
  renderSharedCanvas?: boolean
  stoneTrackRefs?: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  onHoverStone?: (stoneId: StoneId | null) => void
  onSelectStone: (stone: InfinityStone) => void
}

export function StoneShowcase({
  stones,
  selectedStone,
  channeledStones,
  assembledStones = [],
  stonesReady,
  models,
  dimmed = false,
  hoveredStone = null,
  renderSharedCanvas = false,
  stoneTrackRefs,
  onHoverStone,
  onSelectStone,
}: StoneShowcaseProps) {
  const webglAvailable = useMemo(() => isWebGLAvailable(), [])
  const reducedMotion = usePrefersReducedMotion()
  const orderedStones = ATELIER_STONE_ORDER.map((id) => stones.find((s) => s.id === id)).filter(
    (s): s is InfinityStone => Boolean(s),
  )

  return (
    <section
      aria-label="The Six Infinity Stones Cosmic Chambers"
      className="mx-auto w-full max-w-6xl sm:flex sm:h-full sm:min-h-0 sm:flex-col"
    >
      {renderSharedCanvas && webglAvailable && stoneTrackRefs && (
        <Suspense fallback={null}>
          <SharedStoneViewsCanvas
            stoneTrackRefs={stoneTrackRefs}
            stonesReady={stonesReady}
            hoveredStone={hoveredStone}
            assembledStones={assembledStones}
            reducedMotion={reducedMotion}
          />
        </Suspense>
      )}
      {/* 2x3 grid on mobile (<640px), 3x2 on tablet portrait (640-1023px), single 6-chamber row on desktop (>=1024px) */}
      <div className="grid w-full grid-cols-2 gap-2 px-2.5 sm:grid sm:h-full sm:grid-cols-3 sm:grid-rows-2 sm:gap-2.5 sm:px-5 lg:grid-cols-6 lg:grid-rows-1 lg:gap-3.5 lg:px-4">
        {orderedStones.map((stone, idx) => (
          <StoneAlcoveCard
            key={stone.id}
            stone={stone}
            index={idx}
            selected={selectedStone?.id === stone.id}
            channeled={channeledStones.includes(stone.id)}
            assembled={assembledStones.includes(stone.id)}
            assetReady={stonesReady[stone.id]}
            assignedModels={models.filter((m) => m.capabilities.includes(stone.id))}
            dimmed={dimmed}
            sharedStage={Boolean(stoneTrackRefs)}
            crystalTrackRef={stoneTrackRefs?.[stone.id]}
            onHoverStone={onHoverStone}
            onSelect={onSelectStone}
          />
        ))}
      </div>
    </section>
  )
}
