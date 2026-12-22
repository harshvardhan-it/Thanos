import { Suspense, lazy, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft } from 'lucide-react'
import type { MutableRefObject, ReactNode } from 'react'
import { ATELIER_STONE_ORDER } from '../data/stoneLore'
import type { ExecutionTelemetry, InfinityStone, ModelEntry, StoneId } from '../types/thanos'
import { usePrefersReducedMotion, isWebGLAvailable } from '../three/capabilities'
import type { AssetAvailabilityState } from '../three/useAssetAvailability'
import { StoneAlcoveCard } from './StoneAlcoveCard'

const AtelierCollectionStage = lazy(() =>
  import('../three/AtelierCollectionStage').then((mod) => ({
    default: mod.AtelierCollectionStage,
  })),
)

interface ChatWorkbenchProps {
  stones: InfinityStone[]
  selectedStone: InfinityStone | null
  channeledStones: StoneId[]
  assembledStones: StoneId[]
  stonesReady: Record<StoneId, boolean>
  models: ModelEntry[]
  hoveredStone?: StoneId | null
  stoneTrackRefs: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  onHoverStone: (stoneId: StoneId | null) => void
  onSelectStone: (stone: InfinityStone) => void
  stage?: ReactNode
  chat: ReactNode
  chatRevision: string
  command: ReactNode
  detail: ReactNode
  isExecuting: boolean
  showExecution?: boolean
  isComplete?: boolean
  telemetry?: ExecutionTelemetry
  assets?: AssetAvailabilityState
  onReturnToChat?: () => void
  onStopExecution?: () => void
}

interface RackColumnProps {
  testId: string
  stones: InfinityStone[]
  selectedStone: InfinityStone | null
  channeledStones: StoneId[]
  assembledStones: StoneId[]
  stonesReady: Record<StoneId, boolean>
  models: ModelEntry[]
  stoneTrackRefs: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  onHoverStone: (stoneId: StoneId | null) => void
  onSelectStone: (stone: InfinityStone) => void
}

function RackColumn({
  testId,
  stones,
  selectedStone,
  channeledStones,
  assembledStones,
  stonesReady,
  models,
  stoneTrackRefs,
  onHoverStone,
  onSelectStone,
}: RackColumnProps) {
  return (
    <div
      data-testid={testId}
      className="grid min-h-0 grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#0b0a0c]/25 p-1 lg:h-full lg:grid-cols-1 lg:grid-rows-3 lg:gap-2 lg:overflow-y-auto lg:rounded-2xl lg:p-2"
    >
      {stones.map((stone, idx) => (
        <motion.div
          key={stone.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: idx * 0.045, ease: 'easeOut' }}
          className="relative min-w-0 lg:h-full lg:min-h-0"
        >
          <StoneAlcoveCard
            stone={stone}
            index={idx}
            selected={selectedStone?.id === stone.id}
            channeled={channeledStones.includes(stone.id)}
            assembled={assembledStones.includes(stone.id)}
            assetReady={stonesReady[stone.id]}
            assignedModels={models.filter((m) => m.capabilities.includes(stone.id))}
            dimmed={false}
            compact
            rackResponsive
            sharedStage={Boolean(stoneTrackRefs)}
            crystalTrackRef={stoneTrackRefs?.[stone.id]}
            onHoverStone={onHoverStone}
            onSelect={onSelectStone}
          />
        </motion.div>
      ))}
    </div>
  )
}

/** Chat workbench: compact gauntlet pinned above, six stone chambers in a
 *  fixed left/right rack, and a self-scrolling conversation column. */
export function ChatWorkbench({
  stones,
  selectedStone,
  channeledStones,
  assembledStones,
  stonesReady,
  models,
  hoveredStone = null,
  stoneTrackRefs,
  onHoverStone,
  onSelectStone,
  stage,
  chat,
  chatRevision,
  command,
  detail,
  showExecution = false,
  isComplete = false,
  telemetry,
  assets,
  onReturnToChat,
  onStopExecution,
}: ChatWorkbenchProps) {
  const leftStones = ATELIER_STONE_ORDER.slice(0, 3)
    .map((id) => stones.find((stone) => stone.id === id))
    .filter((stone): stone is InfinityStone => Boolean(stone))
  const rightStones = ATELIER_STONE_ORDER.slice(3)
    .map((id) => stones.find((stone) => stone.id === id))
    .filter((stone): stone is InfinityStone => Boolean(stone))

  const chatScrollRef = useRef<HTMLDivElement>(null)
  const gauntletTrackRef = useRef<HTMLDivElement | null>(null)
  const reducedMotion = usePrefersReducedMotion()
  const show3D = Boolean(telemetry && assets && isWebGLAvailable())

  // Keep the newest assistant reply visible whenever the execution scene hands
  // control back to chat or a new message/stream tick lands.
  useEffect(() => {
    const el = chatScrollRef.current
    if (!el) return
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'auto' })
    } else {
      el.scrollTop = el.scrollHeight
    }
  }, [chatRevision, isComplete, showExecution])

  if (showExecution) {
    return (
      <ExecutionView
        stage={stage}
        isComplete={isComplete}
        onReturnToChat={onReturnToChat}
        onStopExecution={onStopExecution}
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {show3D && (
        <Suspense fallback={null}>
          <AtelierCollectionStage
            stones={stones}
            telemetry={telemetry!}
            assets={assets!}
            assembledStones={assembledStones}
            gauntletFocusView={false}
            reducedMotion={reducedMotion}
            gauntletTrackRef={gauntletTrackRef}
            stoneTrackRefs={stoneTrackRefs}
            hoveredStone={hoveredStone}
          />
        </Suspense>
      )}

      {/* Compact orbital gauntlet pinned above the workspace. */}
      <div className="relative z-10 mx-auto w-full max-w-5xl shrink-0 px-2 pt-1">
        <div
          ref={gauntletTrackRef}
          className="relative h-[96px] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b0a0c]/40 sm:h-[124px] lg:h-[160px]"
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(198,161,91,0.12),transparent_62%)]" />
            <div className="absolute left-1/2 top-1/2 h-32 w-32 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#C6A15B]/15" />
            <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#C6A15B]/10" />
            <div className="absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-[#C6A15B]/35 to-transparent" />
            <div className="absolute inset-x-3 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C6A15B]/20 to-transparent" />
          </div>
          {!show3D && (
            <div className="relative flex h-full items-center justify-center font-mono-code text-[9px] uppercase tracking-[0.24em] text-white/25">
              Gauntlet preview unavailable
            </div>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-[auto_minmax(0,1fr)] gap-2 overflow-hidden px-2 py-2 sm:px-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)_minmax(0,0.8fr)] lg:grid-rows-1">
        <RackColumn
          testId="stone-rack-left"
          stones={leftStones}
          selectedStone={selectedStone}
          channeledStones={channeledStones}
          assembledStones={assembledStones}
          stonesReady={stonesReady}
          models={models}
          stoneTrackRefs={stoneTrackRefs}
          onHoverStone={onHoverStone}
          onSelectStone={onSelectStone}
        />

        <div className="col-span-2 row-start-2 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0a0c]/20 lg:col-span-1 lg:col-start-2 lg:row-start-1">
          <div ref={chatScrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">{chat}</div>
          <div className="shrink-0 border-t border-white/10 bg-[#0b0a0c]/90">
            {command}
          </div>
          {detail}
        </div>

        <RackColumn
          testId="stone-rack-right"
          stones={rightStones}
          selectedStone={selectedStone}
          channeledStones={channeledStones}
          assembledStones={assembledStones}
          stonesReady={stonesReady}
          models={models}
          stoneTrackRefs={stoneTrackRefs}
          onHoverStone={onHoverStone}
          onSelectStone={onSelectStone}
        />
      </div>
    </div>
  )
}

function ExecutionView({
  stage,
  isComplete,
  onReturnToChat,
  onStopExecution,
}: {
  stage?: ReactNode
  isComplete: boolean
  onReturnToChat?: () => void
  onStopExecution?: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0a0c]">
      <div className="min-h-0 flex-1 overflow-hidden">{stage}</div>
      <div className="shrink-0 border-t border-white/10 bg-[#0b0a0c]">
        <div className="flex items-center justify-between gap-3 px-3 py-2 sm:px-5">
          <p className="font-mono-code text-[9px] uppercase tracking-[0.2em] text-white/30 sm:text-[10px]">
            {isComplete ? 'Assembly sealed · ready to return' : 'Execution active · six pedestals locked'}
          </p>
          <div className="flex items-center gap-2">
            {isComplete ? (
              onReturnToChat && (
                <button
                  type="button"
                  onClick={onReturnToChat}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A15B]/40 px-3 py-1.5 text-[10px] font-medium text-[#F8EFE4]/90 transition hover:border-[#C6A15B]/70 hover:text-[#F8EFE4]"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Return to chat
                </button>
              )
            ) : (
              onStopExecution && (
                <button
                  type="button"
                  onClick={onStopExecution}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/10 px-3 py-1.5 text-[10px] font-medium text-red-200/90 transition hover:border-red-400/70 hover:bg-red-500/20"
                >
                  <span className="h-2 w-2 rounded-sm bg-red-400" />
                  Stop execution
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  )
}