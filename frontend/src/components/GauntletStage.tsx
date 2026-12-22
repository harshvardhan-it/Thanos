import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { motion } from 'framer-motion'
import gsap from 'gsap'
import { AlertTriangle, ArrowRightLeft, Box, Cpu, FastForward, Sparkles, Zap } from 'lucide-react'
import { ATELIER_STONE_COLORS } from '../data/stoneLore'
import type { AtelierCameraMode } from '../three/AtelierCameraController'
import { isWebGLAvailable, usePrefersReducedMotion } from '../three/capabilities'
import type { InspectGauntletAngle } from '../three/AtelierCollectionStage'
import { useExecutionPlacementQueue } from '../three/executionPlacementQueue'
import { ORDERED_SOCKET_STONES } from '../three/gauntlet/socketAnchors'
import type { AssetAvailabilityState } from '../three/useAssetAvailability'
import type { ExecutionTelemetry, InfinityStone, StoneId } from '../types/thanos'

const CosmicAtelierCanvas = lazy(() =>
  import('../three/CosmicAtelierCanvas').then((mod) => ({
    default: mod.CosmicAtelierCanvas,
  })),
)

const AtelierCollectionStage = lazy(() =>
  import('../three/AtelierCollectionStage').then((mod) => ({
    default: mod.AtelierCollectionStage,
  })),
)

interface GauntletStageProps {
  stones: InfinityStone[]
  telemetry: ExecutionTelemetry
  assets?: AssetAvailabilityState
  compact?: boolean
  hoveredStone?: StoneId | null
  inspectedStone?: StoneId | null
  assembledStones?: StoneId[]
  assemblingStone?: StoneId | null
  cameraMode?: AtelierCameraMode
  isMobile?: boolean
  gauntletFocusView?: boolean
  stoneTrackRefs?: Record<StoneId, MutableRefObject<HTMLDivElement | null>>
  onSelectStone?: (stone: InfinityStone) => void
  onHoverStone?: (stoneId: StoneId | null) => void
  onAssemblyComplete?: (stoneId: StoneId) => void
  onActivateCompleteGauntlet?: () => void
  onSnapComplete?: () => void
  onOpenSettings?: () => void
  onRegisterStageNode?: (el: HTMLElement | null) => void
}

const DEFAULT_ASSETS: AssetAvailabilityState = {
  checked: false,
  gauntletReady: false,
  stonesReady: {
    mind: false,
    reality: false,
    space: false,
    soul: false,
    time: false,
    power: false,
  },
}

const STAGE_LABEL: Record<ExecutionTelemetry['stage'], string> = {
  idle: 'Standby',
  analyzing: 'Analyzing Task & Capabilities',
  channeling: 'Channeling Selected Stones',
  executing: 'Executing Model',
  failover: 'Failover Engaged',
  snap_success: 'Execution Complete',
  failed: 'Execution Halted',
}

export function GauntletStage({
  stones,
  telemetry,
  assets = DEFAULT_ASSETS,
  compact = false,
  hoveredStone = null,
  inspectedStone = null,
  assembledStones = [],
  assemblingStone = null,
  cameraMode = 'collection',
  isMobile = false,
  gauntletFocusView = false,
  stoneTrackRefs,
  onSelectStone,
  onHoverStone,
  onAssemblyComplete,
  onActivateCompleteGauntlet,
  onSnapComplete,
  onOpenSettings,
  onRegisterStageNode,
}: GauntletStageProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shockwaveRef = useRef<HTMLDivElement>(null)
  const gauntletTrackRef = useRef<HTMLDivElement | null>(null)
  const webglSupported = useMemo(() => isWebGLAvailable(), [])
  const reducedMotion = usePrefersReducedMotion()
  const debugSnap =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('debugSnap')

  const isError = telemetry.stage === 'failed'
  const isSuccess = telemetry.stage === 'snap_success'
  const isFailover = telemetry.stage === 'failover'
  const isProcessing =
    telemetry.stage === 'analyzing' ||
    telemetry.stage === 'channeling' ||
    telemetry.stage === 'executing' ||
    isFailover

  const placement = useExecutionPlacementQueue(
    telemetry.stage,
    telemetry.executionId ?? undefined,
    assembledStones,
    reducedMotion || !webglSupported,
  )

  const allUnited = assembledStones.length >= 6
  const canShockwave = isSuccess && (placement.allSixLanded || allUnited)
  const executionMode = isProcessing || isSuccess
  const effectiveCameraMode = !compact && executionMode ? 'execution' : cameraMode

  const inspectAngle = useMemo<InspectGauntletAngle | null>(() => {
    if (typeof window === 'undefined') return null
    const raw = new URLSearchParams(window.location.search).get('inspectGauntlet')
    if (
      raw === 'front' ||
      raw === 'rear' ||
      raw === 'left' ||
      raw === 'right' ||
      raw === 'three_quarter' ||
      raw === 'sockets'
    ) {
      return raw
    }
    return null
  }, [])

  const effectiveAssembled = useMemo(() => {
    if (!inspectAngle) return assembledStones
    const showEmpty = new URLSearchParams(window.location.search).get('empty') === '1'
    return showEmpty ? [] : ORDERED_SOCKET_STONES
  }, [inspectAngle, assembledStones])

  // Collection grid View mode is active on idle overview (or during ?inspectGauntlet QA mode)
  const useChamberViewMode =
    webglSupported &&
    (Boolean(inspectAngle) ||
      (!compact &&
        !gauntletFocusView &&
        inspectedStone == null &&
        assemblingStone == null &&
        !isProcessing &&
        !isSuccess &&
        !isError &&
        Boolean(stoneTrackRefs)))

  const fallbackDisplayedStones = useMemo(() => {
    const set = new Set<StoneId>([...assembledStones, ...placement.landedStones, ...telemetry.activeStones])
    return stones.filter((s) => set.has(s.id))
  }, [stones, assembledStones, placement.landedStones, telemetry.activeStones])
  const noopSelect = () => {}
  const noopHover = () => {}
  const noopComplete = () => {}

  // Fire once the backend has confirmed success AND every stone has physically
  // landed. The 3D snap sequence runs 5s; hand back to chat only when it
  // completes (with a conservative fallback if WebGL/sequence is unavailable).
  const snapSettle = isSuccess && (placement.allSixLanded || allUnited)
  const snapCompleteHandledRef = useRef(false)
  const snapCompleteAtRef = useRef<number | null>(null)
  const [snapCompleteAt, setSnapCompleteAt] = useState<number | null>(null)
  const [snapContacted, setSnapContacted] = useState(false)
  const markSnapComplete = useCallback(() => {
    if (snapCompleteAtRef.current != null) return
    snapCompleteAtRef.current = performance.now()
    setSnapCompleteAt(snapCompleteAtRef.current)
  }, [])
  const handleSnapContact = useCallback(() => {
    setSnapContacted(true)
  }, [])
  const handleSnapSequenceComplete = useCallback(() => {
    snapCompleteHandledRef.current = true
    markSnapComplete()
    if (!debugSnap) {
      onSnapComplete?.()
    }
  }, [debugSnap, markSnapComplete, onSnapComplete])

  useEffect(() => {
    if (!snapSettle) {
      snapCompleteHandledRef.current = false
      snapCompleteAtRef.current = null
      setSnapCompleteAt(null)
      setSnapContacted(false)
      return
    }
    if (snapCompleteHandledRef.current) return
    if (debugSnap) {
      // Preserve QA ?debugSnap scene across full snap playback until explicit Return to chat.
      if (reducedMotion) markSnapComplete()
      return
    }
    const delayMs = reducedMotion
      ? webglSupported
        ? 1800
        : 250
      : webglSupported
        ? 18000
        : 2500
    const timer = window.setTimeout(
      () => {
        if (snapCompleteHandledRef.current) return
        snapCompleteHandledRef.current = true
        markSnapComplete()
        onSnapComplete?.()
      },
      delayMs,
    )
    return () => window.clearTimeout(timer)
  }, [snapSettle, reducedMotion, webglSupported, debugSnap, markSnapComplete, onSnapComplete])

  // Screen-space shockwave is hidden until exact 3D finger contact (or immediate under reducedMotion / non-WebGL).
  useEffect(() => {
    const el = shockwaveRef.current
    if (!el || !canShockwave) return
    if (!reducedMotion && webglSupported && !snapContacted) {
      gsap.set(el, { scale: 0.4, opacity: 0 })
      return
    }
    const tl = gsap.timeline()
    tl.fromTo(
      el,
      { scale: 0.4, opacity: 0.88 },
      {
        scale: 2.35,
        opacity: 0,
        duration: reducedMotion ? 0.01 : 1.15,
        ease: 'power2.out',
      },
    )
    return () => {
      tl.kill()
    }
  }, [canShockwave, reducedMotion, webglSupported, snapContacted])

  useEffect(() => {
    if (!debugSnap || typeof window === 'undefined') return
    ;(window as unknown as { __thanosStageDebug?: unknown }).__thanosStageDebug = {
      stage: telemetry.stage,
      snapSettle,
      allUnited,
      assembled: assembledStones.length,
      flying: placement.flyingQueue.length,
      landed: placement.landedStones.length,
      webglSupported,
      canShockwave,
      snapCompleteAt,
    }
  }, [
    debugSnap,
    telemetry.stage,
    snapSettle,
    allUnited,
    assembledStones.length,
    placement.flyingQueue.length,
    placement.landedStones.length,
    webglSupported,
    canShockwave,
    snapCompleteAt,
  ])

  return (
    <div
      ref={containerRef}
      data-stage={telemetry.stage}
      className={`relative flex w-full flex-col items-center justify-center ${
        compact ? 'max-w-3xl' : 'max-w-none'
      }`}
    >
      {/* Screen-space shockwave strictly triggered on backend-confirmed snap_success & 3D contact */}
      {canShockwave && (
        <div
          ref={shockwaveRef}
          data-testid="gauntlet-shockwave"
          aria-hidden="true"
          style={{ opacity: 0 }}
          className="pointer-events-none fixed top-1/2 left-1/2 z-30 h-52 w-52 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#C6A15B]/80 shadow-[0_0_70px_rgba(198,161,91,0.55)]"
        />
      )}

      {/* Stage Window: Collection View.Port (Hero Gauntlet + 6 In-Chamber Stones) OR Full 3D Dolly/Flight Canvas */}
      <div
        ref={onRegisterStageNode}
        role="region"
        aria-label={`Infinity Gauntlet 3D Stage — ${STAGE_LABEL[telemetry.stage]}`}
        className="relative w-full"
      >
        {webglSupported ? (
          useChamberViewMode && stoneTrackRefs ? (
            <>
              <div
                ref={gauntletTrackRef}
                className={
                  inspectAngle
                    ? 'mx-auto h-[58dvh] min-h-[340px] max-h-[600px] w-full max-w-3xl'
                    : 'mx-auto h-[164px] w-full max-w-2xl sm:h-[250px] lg:h-[34dvh] lg:min-h-[268px] lg:max-h-[345px]'
                }
              />
              <Suspense fallback={null}>
                <AtelierCollectionStage
                  stones={stones}
                  telemetry={telemetry}
                  assets={assets}
                  assembledStones={effectiveAssembled}
                  gauntletFocusView={gauntletFocusView}
                  reducedMotion={reducedMotion}
                  gauntletTrackRef={gauntletTrackRef}
                  stoneTrackRefs={inspectAngle ? undefined : stoneTrackRefs}
                  hoveredStone={hoveredStone}
                  inspectAngle={inspectAngle}
                />
              </Suspense>
            </>
          ) : (
            <div
              className={`w-full transition-all duration-500 ${
                compact ? 'h-[210px] sm:h-[245px]' : 'h-[62dvh] min-h-[340px]'
              }`}
            >
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center font-serif-editorial text-xs tracking-wider text-[#F8EFE4]/55">
                    Focusing…
                  </div>
                }
              >
                <CosmicAtelierCanvas
                  stones={stones}
                  telemetry={telemetry}
                  assets={assets}
                  hoveredStone={hoveredStone}
                  inspectedStone={inspectedStone}
                  assembledStones={assembledStones}
                  assemblingStone={assemblingStone}
                  flyingExecutionStones={placement.flyingQueue}
                  landedExecutionStones={placement.landedStones}
                  allUnited={allUnited}
                  cameraMode={effectiveCameraMode}
                  executionMode={executionMode}
                  isMobile={isMobile}
                  reducedMotion={reducedMotion}
                  onSelectStone={onSelectStone ?? noopSelect}
                  onHoverStone={onHoverStone ?? noopHover}
                  onAssemblyComplete={onAssemblyComplete ?? noopComplete}
                  onExecutionStoneLanded={placement.completeFlight}
                  onSnapContact={handleSnapContact}
                  onSnapSequenceComplete={handleSnapSequenceComplete}
                />
              </Suspense>
            </div>
          )
        ) : (
          <div
            data-testid="webgl-fallback-stage"
            className="mx-auto flex max-w-md flex-col items-center justify-center rounded-2xl border border-[#C6A15B]/25 bg-[#0e0c0a]/85 px-5 py-6 text-center"
          >
            <Box className="mb-2 h-6 w-6 text-[#C6A15B]" />
            <p className="font-serif-editorial text-sm font-medium text-[#F8EFE4]">
              3D Gauntlet Socket Telemetry Mode
            </p>
            <p className="mt-1 text-[11px] text-[#F8EFE4]/60">
              WebGL context unavailable on this device; execution telemetry &amp; orchestration remain active.
            </p>
            {fallbackDisplayedStones.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {fallbackDisplayedStones.map((s) => (
                  <span
                    key={s.id}
                    className="rounded-full border px-2.5 py-0.5 text-[10px] font-medium"
                    style={{
                      borderColor: ATELIER_STONE_COLORS[s.id] ?? s.hex_color,
                      color: ATELIER_STONE_COLORS[s.id] ?? s.hex_color,
                    }}
                  >
                    {s.name} Locked
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {assets.checked && !assets.gauntletReady && (
          <div className="sr-only" data-testid="procedural-gauntlet-active">
            Procedural 3D Infinity Gauntlet active
          </div>
        )}
      </div>

      {/* Six-Stone United Activation Notice */}
      {allUnited && !isProcessing && !isSuccess && inspectedStone == null && !assemblingStone && (
        <motion.div
          initial={reducedMotion ? undefined : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          data-testid="six-stones-united-banner"
          className="pointer-events-auto z-20 mt-1 flex flex-wrap items-center justify-center gap-3 rounded-full border border-[#C6A15B]/45 bg-[#0b0a0c]/90 px-4 py-1 text-center shadow-[0_0_28px_rgba(198,161,91,0.22)] backdrop-blur-md"
        >
          <span className="font-mono-code text-[10px] uppercase tracking-[0.2em] text-[#C6A15B]">
            THE SIX STONES ARE UNITED. THE GAUNTLET IS COMPLETE.
          </span>
          {onActivateCompleteGauntlet && (
            <button
              type="button"
              onClick={onActivateCompleteGauntlet}
              className="rounded-full bg-[#C6A15B] px-3 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0b0a0c] transition hover:bg-[#dec07d]"
            >
              Channel All Stones
            </button>
          )}
        </motion.div>
      )}

      {/* Transparent Live Execution Telemetry (shown cleanly during orchestration, completion, failure, or chat mode) */}
      {(isProcessing || isSuccess || isError || compact) && (
        <motion.div
          key={telemetry.stage}
          initial={reducedMotion ? false : { opacity: 0.6, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          className="mt-1.5 flex flex-col items-center gap-1 text-center"
        >
          <div
            data-testid={isError ? 'gauntlet-failure-state' : 'gauntlet-telemetry-pill'}
            className={`glass-pill inline-flex flex-wrap items-center justify-center gap-2 rounded-full px-3.5 py-1 text-[11px] ${
              isError
                ? 'border-red-500/35 text-red-200'
                : isFailover
                  ? 'border-amber-500/40 text-amber-200'
                  : isSuccess
                    ? 'border-emerald-500/35 text-emerald-200'
                    : 'text-[#F8EFE4]/85'
            }`}
          >
            {isError ? (
              <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
            ) : isFailover ? (
              <ArrowRightLeft className="h-3.5 w-3.5 text-amber-400" />
            ) : isProcessing ? (
              <Zap className="h-3.5 w-3.5 animate-pulse text-[#C6A15B]" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-[#C6A15B]" />
            )}

            <span className="font-medium">{STAGE_LABEL[telemetry.stage]}</span>

            {telemetry.selectedModelName && (
              <>
                <span className="text-[#F8EFE4]/35">•</span>
                <span className="inline-flex items-center gap-1 text-[#F8EFE4]">
                  <Cpu className="h-3 w-3 text-[#C6A15B]" />
                  {telemetry.selectedModelName}
                  {telemetry.provider ? (
                    <span className="text-[#F8EFE4]/55">({telemetry.provider})</span>
                  ) : null}
                </span>
              </>
            )}

            {telemetry.parallelModels && telemetry.parallelModels.length > 1 && (
              <>
                <span className="text-[#F8EFE4]/35">•</span>
                <span className="text-[#C6A15B]">
                  Parallel ({telemetry.parallelModels.length})
                </span>
              </>
            )}

            {telemetry.latencyMs != null && (
              <>
                <span className="text-[#F8EFE4]/35">•</span>
                <span className="font-mono-code text-[10px] text-[#F8EFE4]/60">
                  {Math.round(telemetry.latencyMs)}ms
                </span>
              </>
            )}
          </div>

          {telemetry.statusMessage && (
            <p className="max-w-lg text-[11px] text-[#F8EFE4]/75">{telemetry.statusMessage}</p>
          )}

          {snapSettle && (
            <div
              role="status"
              aria-live="polite"
              data-testid="snap-completion-status"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A15B]/55 bg-[#C6A15B]/14 px-3 py-0.5 font-mono-code text-[10px] uppercase tracking-[0.16em] text-[#F8EFE4] shadow-[0_0_24px_rgba(198,161,91,0.28)]"
            >
              <span className="h-2 w-2 rounded-full bg-[#C6A15B]" />
              {snapCompleteAt != null || reducedMotion
                ? 'Snap Complete · All 6 Stones Sealed'
                : 'Gauntlet Snap · Channeling Six Stones'}
            </div>
          )}

          {placement.flyingQueue.length > 0 && (isProcessing || isSuccess) && (
            <button
              type="button"
              data-testid="skip-flight-btn"
              onClick={placement.skipFlight}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A15B]/45 bg-[#C6A15B]/12 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#C6A15B] transition hover:bg-[#C6A15B]/25"
            >
              <FastForward className="h-3 w-3" />
              Skip Flight ({6 - placement.flyingQueue.length}/6 Seated)
            </button>
          )}

          {isError && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/15 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-red-200 transition hover:bg-red-500/25"
            >
              Configure Providers &amp; Models
            </button>
          )}

          {telemetry.fallbackEvents.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {telemetry.fallbackEvents.map((evt, idx) => (
                <span
                  key={`${evt.from_model_id}-${idx}`}
                  className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200"
                >
                  Failover #{evt.attempt}: {evt.from_model_id} →{' '}
                  {evt.to_model_id ?? 'next standby'} ({evt.classification})
                </span>
              ))}
            </div>
          )}
        </motion.div>
      )}
    </div>
  )
}
