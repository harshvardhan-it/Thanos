import { AnimatePresence, motion } from 'framer-motion'
import { Check, Cpu } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { ATELIER_STONE_COLORS, STONE_STORYTELLING } from '../data/stoneLore'
import { modelDisplayName } from '../lib/modelName'
import { resolveStoneDisplayModel } from '../data/stoneModelPreferences'
import { STONE_ASSET_SPECS } from '../three/assetManifest'
import { isWebGLAvailable, usePrefersReducedMotion } from '../three/capabilities'
import { StoneGemCanvas } from '../three/StoneGemCanvas'
import type { InfinityStone, ModelEntry, StoneId } from '../types/thanos'

interface StoneAlcoveCardProps {
  stone: InfinityStone
  index: number
  selected: boolean
  channeled: boolean
  assembled?: boolean
  assetReady: boolean
  assignedModels: ModelEntry[]
  dimmed?: boolean
  compact?: boolean
  rackResponsive?: boolean
  sharedStage?: boolean
  crystalTrackRef?: MutableRefObject<HTMLDivElement | null>
  onHoverStone?: (stoneId: StoneId | null) => void
  onSelect: (stone: InfinityStone) => void
}

/**
 * Long architectural Stone Chamber card matching the wireframe blueprint:
 * Top Spotlight emitter & beam -> Middle 3D glowing Stone window (tracked by R3F View)
 * -> Bottom 4 divider rows (Stone Name, Capability, Another Name, Model Name).
 */
export function StoneAlcoveCard({
  stone,
  index,
  selected,
  channeled,
  assembled = false,
  assetReady,
  assignedModels,
  dimmed = false,
  compact = false,
  rackResponsive = false,
  sharedStage = false,
  crystalTrackRef,
  onHoverStone,
  onSelect,
}: StoneAlcoveCardProps) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const reducedMotion = usePrefersReducedMotion()
  const webglAvailable = useMemo(() => isWebGLAvailable(), [])
  const parallaxRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null)

  const lore = STONE_STORYTELLING[stone.id]
  const accentColor = ATELIER_STONE_COLORS[stone.id] ?? stone.hex_color
  const emphasized = selected || channeled || assembled
  const active = hovered || focused
  const enabledModels = assignedModels.filter((m) => m.is_enabled)
  const displayModel = resolveStoneDisplayModel(assignedModels, stone.id)
  const orderedModels = displayModel
    ? [displayModel, ...enabledModels.filter((m) => m.model_id !== displayModel.model_id)]
    : enabledModels
  const assignedLabel =
    orderedModels.length > 0
      ? orderedModels.slice(0, 2).map((m) => modelDisplayName(m.display_name)).join(', ')
      : 'No models assigned'
  const detailsOpen = active && !selected

  useEffect(() => {
    if (!detailsOpen || typeof window === 'undefined') {
      setTooltipPos(null)
      return
    }
    const updatePosition = () => {
      const btn = buttonRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) {
        setTooltipPos(null)
        return
      }
      const vw = window.innerWidth
      const vh = window.innerHeight
      const tooltipW = 224
      const estH = 168

      if (rackResponsive && vw >= 1024) {
        // Place desktop ChatWorkbench rack tooltips cleanly beside the rack column so
        // overflow-y-auto never clips top cards (DEF-006).
        const isLeftRack = rect.left < vw * 0.5
        const left = isLeftRack
          ? Math.min(vw - tooltipW - 12, rect.right + 10)
          : Math.max(12, rect.left - tooltipW - 10)
        const top = Math.max(68, Math.min(vh - estH - 12, rect.top))
        setTooltipPos({ top, left })
        return
      }

      // Overview Stone cards: nudge Reality (index 2) leftward and Power (index 3) rightward
      // so popovers clear the central Hero Gauntlet silhouette (DEF-012).
      let left = rect.left + rect.width * 0.5 - tooltipW * 0.5
      if (index === 0) left = rect.left
      else if (index === 5) left = rect.right - tooltipW
      else if (index === 2 && vw >= 1024) left = rect.left - tooltipW * 0.55
      else if (index === 3 && vw >= 1024) left = rect.right - tooltipW * 0.45

      left = Math.max(12, Math.min(vw - tooltipW - 12, left))
      const top =
        rect.top >= estH + 18
          ? rect.top - estH - 8
          : Math.min(vh - estH - 12, rect.bottom + 8)
      setTooltipPos({ top, left })
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [detailsOpen, index, rackResponsive])

  const handlePointerMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (reducedMotion || dimmed) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = (e.clientX - rect.left) / rect.width - 0.5
    const ny = (e.clientY - rect.top) / rect.height - 0.5
    if (parallaxRef.current) {
      parallaxRef.current.style.transform = `translate3d(${(-nx * 10).toFixed(1)}px, ${(-ny * 8).toFixed(1)}px, 0)`
    }
  }

  const handleHoverChange = (isOver: boolean) => {
    setHovered(isOver)
    onHoverStone?.(isOver ? stone.id : null)
    if (!isOver && parallaxRef.current) {
      parallaxRef.current.style.transform = 'translate3d(0px, 0px, 0)'
    }
  }

  const firstWord = stone.name.replace(' Stone', '').toUpperCase()
  const plaqueLabel = lore.plaqueLabel
  const modelLabel = modelDisplayName(displayModel?.display_name, 'Unassigned')

  const tooltipEdgeClasses = [
    index % 2 === 0 ? 'left-0 translate-x-0' : 'right-0 left-auto translate-x-0',
    index % 3 === 0
      ? 'sm:left-0 sm:right-auto sm:translate-x-0'
      : index % 3 === 2
        ? 'sm:left-auto sm:right-0 sm:translate-x-0'
        : 'sm:left-1/2 sm:right-auto sm:-translate-x-1/2',
    index === 0
      ? 'lg:left-0 lg:right-auto lg:translate-x-0'
      : index === 5
        ? 'lg:left-auto lg:right-0 lg:translate-x-0'
        : 'lg:left-1/2 lg:right-auto lg:-translate-x-1/2',
  ].join(' ')

  const tooltipNode = (
    <AnimatePresence>
      {detailsOpen && (
        <motion.div
          role="tooltip"
          initial={reducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
          transition={{ duration: 0.25 }}
          style={
            tooltipPos
              ? { position: 'fixed', top: tooltipPos.top, left: tooltipPos.left, zIndex: 35 }
              : undefined
          }
          className={`pointer-events-none w-56 rounded-2xl border border-white/15 bg-[#0b0a0c]/96 p-3 shadow-2xl backdrop-blur-md ${
            tooltipPos ? '' : `absolute bottom-full z-30 mb-2 ${tooltipEdgeClasses}`
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-display text-xs font-semibold tracking-[0.14em]"
              style={{ color: accentColor }}
            >
              {firstWord} STONE
            </span>
            <span className="font-mono-code text-[9px] uppercase tracking-wider text-[#C6A15B]">
              {lore.artifact}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-white/85">{lore.shortDomain}</p>

          <div className="mt-2 border-t border-white/10 pt-1.5">
            <ul className="space-y-0.5 text-[10px] text-white/85">
              {lore.functions.slice(0, 3).map((fn) => (
                <li key={fn} className="flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full" style={{ background: accentColor }} />
                  <span>{fn}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-1.5 text-[10px]">
            <span className="inline-flex min-w-0 items-center gap-1 truncate text-white/75">
              <Cpu className="h-3 w-3 shrink-0" style={{ color: accentColor }} />
              <span className="truncate">
                {enabledModels.length > 0 ? assignedLabel : 'No models assigned'}
              </span>
            </span>
            <span className="shrink-0 text-[9px] text-white/45">Inspect</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  return (
    <div className="relative flex flex-col sm:h-full sm:min-h-0">
      {tooltipPos && typeof document !== 'undefined'
        ? createPortal(tooltipNode, document.body)
        : tooltipNode}

      {/* Unified Long Vertical Obsidian & Gold Stone Chamber */}
      <motion.button
        ref={buttonRef}
        type="button"
        onClick={() => onSelect(stone)}
        onMouseEnter={() => handleHoverChange(true)}
        onMouseMove={handlePointerMove}
        onMouseLeave={() => handleHoverChange(false)}
        onFocus={() => {
          setFocused(true)
          onHoverStone?.(stone.id)
        }}
        onBlur={() => {
          setFocused(false)
          onHoverStone?.(null)
        }}
        aria-label={`${stone.name} (${index + 1}/6): ${plaqueLabel} — ${stone.title}`}
        aria-pressed={selected}
        data-channeled={channeled ? 'true' : 'false'}
        className={`group relative flex flex-col overflow-hidden rounded-2xl border text-center transition-all duration-250 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A15B]/70 ${
          rackResponsive
            ? 'h-11 min-h-11 w-full justify-center px-0.5 sm:px-1.5 lg:h-full lg:min-h-[136px] lg:justify-start lg:px-0'
            : compact
              ? 'h-[132px] sm:h-[136px]'
              : 'h-[146px] sm:h-full sm:min-h-[250px] lg:min-h-0'
        } ${dimmed ? 'opacity-45' : 'opacity-100'}`}
        style={{
          background:
            'linear-gradient(180deg, rgba(16,14,19,0.92) 0%, rgba(8,8,12,0.95) 55%, rgba(6,6,9,0.98) 100%)',
          borderColor: emphasized
            ? accentColor
            : active
              ? `${accentColor}aa`
              : 'rgba(198, 161, 91, 0.22)',
          boxShadow: emphasized
            ? `0 10px 28px rgba(0,0,0,0.75), 0 0 24px ${accentColor}38, inset 0 1px 0 rgba(255,255,255,0.12)`
            : active
              ? `0 10px 24px rgba(0,0,0,0.7), 0 0 20px ${accentColor}2b, inset 0 1px 0 rgba(255,255,255,0.1)`
              : 'inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 22px rgba(0,0,0,0.55)',
        }}
      >
        {/* Compact horizontal Stone chip below lg in ChatWorkbench so ChatThread keeps full vertical space */}
        {rackResponsive && (
          <div className="relative z-10 flex w-full items-center justify-center gap-0.5 sm:gap-1 lg:hidden">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full sm:h-2 sm:w-2"
              style={{
                backgroundColor: accentColor,
                boxShadow: `0 0 8px ${accentColor}`,
              }}
            />
            <span className="truncate font-display text-[9px] font-semibold tracking-normal text-[#F8EFE4] sm:text-[11px] sm:tracking-wide">
              {stone.name.replace(' Stone', '')}
            </span>
            {assembled && (
              <Check className="hidden h-2.5 w-2.5 shrink-0 sm:inline-block" style={{ color: accentColor }} />
            )}
          </div>
        )}

        {/* Spotlight cone radiating down from the top fixture onto the floating Stone */}
        <span
          ref={parallaxRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[62%] transition-transform duration-250 will-change-transform ${
            rackResponsive ? 'hidden lg:block' : ''
          }`}
          style={{
            background: `radial-gradient(ellipse 68% 82% at 50% 6%, ${accentColor}40 0%, ${accentColor}12 46%, transparent 78%)`,
            opacity: active || emphasized ? 1 : 0.65,
          }}
        />

        {/* Top Architectural Spotlight Emitter Fixture inside chamber */}
        <div
          className={`relative z-10 shrink-0 flex-col items-center ${
            rackResponsive ? 'hidden lg:flex' : 'flex'
          } ${compact ? 'pt-0.5 sm:pt-1' : 'pt-1.5 sm:pt-2'}`}
        >
          <div className="flex w-12 items-center justify-center rounded-full border border-[#C6A15B]/45 bg-[#16130f] py-0.5 shadow-sm sm:w-14">
            <span
              className="h-1 w-7 rounded-full sm:w-8"
              style={{
                backgroundColor: accentColor,
                boxShadow: `0 0 10px ${accentColor}, 0 4px 16px ${accentColor}`,
              }}
            />
          </div>
          {assembled && (
            <span
              title="Assembled in Gauntlet socket"
              className="absolute right-2 top-2 inline-flex h-4 w-4 items-center justify-center rounded-full"
              style={{ backgroundColor: `${accentColor}30`, color: accentColor }}
            >
              <Check className="h-2.5 w-2.5" />
            </span>
          )}
        </div>

        {/* Glass bloom, fine filigree frame, floor bounce and dust haze */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[5] rounded-[inherit] bg-[linear-gradient(115deg,rgba(255,255,255,0.10),transparent_30%,transparent_70%,rgba(255,255,255,0.04))]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[5] rounded-[inherit] opacity-[0.20]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.65) 0.55px, transparent 0.75px)',
            backgroundSize: '6px 6px',
          }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-1.5 bottom-12 z-[5] h-14 rounded-[inherit] bg-[radial-gradient(ellipse_at_center,rgba(198,161,91,0.16),transparent_70%)] blur-xl ${
            rackResponsive ? 'hidden lg:block' : ''
          }`}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className={`pointer-events-none absolute inset-0 z-[15] h-full w-full opacity-50 ${
            rackResponsive ? 'hidden lg:block' : ''
          }`}
        >
          <g
            fill="none"
            stroke="#C6A15B"
            strokeWidth="0.35"
            vectorEffect="non-scaling-stroke"
          >
            <path d="M1 1H15V9H1" />
            <circle cx="8" cy="8" r="1.4" fill="#C6A15B" stroke="none" />
            <path d="M99 1H85V9H99" />
            <circle cx="92" cy="8" r="1.4" fill="#C6A15B" stroke="none" />
            <path d="M1 99H15V91H1" />
            <circle cx="8" cy="92" r="1.4" fill="#C6A15B" stroke="none" />
            <path d="M99 99H85V91H99" />
            <circle cx="92" cy="92" r="1.4" fill="#C6A15B" stroke="none" />
          </g>
        </svg>

        {/* Middle Chamber Window containing the Stone itself (3D View tracked OR fallback GLB crystal badge) */}
        <div
          ref={(el) => {
            if (crystalTrackRef) crystalTrackRef.current = el
          }}
          className={`relative z-10 min-h-0 flex-1 w-full items-center justify-center ${
            rackResponsive ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {!webglAvailable ? (
                    <div className="flex flex-col items-center justify-center gap-1 px-1">
                      <span
                        className="h-3.5 w-3.5 rotate-45 sm:h-4 sm:w-4"
                        style={{
                          border: `1.5px solid ${accentColor}`,
                          boxShadow: `0 0 10px ${accentColor}75`,
                        }}
                      />
                      <span className="truncate font-mono-code text-[8px] text-white/65 sm:text-[9px]">
                        {STONE_ASSET_SPECS[stone.id].glbPath.split('/').pop()}
                      </span>
                    </div>
                  ) : !assetReady ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 64 80"
                      className="h-[62%] max-h-[104px] w-auto drop-shadow-[0_0_18px_rgba(198,161,91,0.22)]"
                    >
                      <polygon
                        points="32,4 59,24 51,68 13,68 5,24"
                        fill={accentColor}
                        fillOpacity={0.12}
                        stroke={accentColor}
                        strokeWidth={1.1}
                        opacity={0.9}
                      />
                      <polygon points="32,4 59,24 32,42" fill={accentColor} fillOpacity={0.26} stroke="none" />
                      <polygon points="32,42 51,68 32,68" fill={accentColor} fillOpacity={0.16} stroke="none" />
                      <polygon points="32,42 13,68 32,68" fill={accentColor} fillOpacity={0.12} stroke="none" />
                      <polygon points="32,4 5,24 32,42" fill={accentColor} fillOpacity={0.18} stroke="none" />
                      <polygon points="32,42 59,24 32,68" fill={accentColor} fillOpacity={0.14} stroke="none" />
                      <path
                        d="M32 4V42M5 24L32 42L59 24"
                        fill="none"
                        stroke={accentColor}
                        strokeOpacity={0.55}
                        strokeWidth={0.8}
                      />
                    </svg>
                  ) : sharedStage ? null : (
                    <div className="relative z-10 flex min-h-0 flex-1 w-full items-center justify-center self-stretch">
                                <StoneGemCanvas
                        stoneId={stone.id}
                        hovered={hovered}
                        assembled={assembled}
                        reducedMotion={reducedMotion}
                      />
                    </div>
                  )}
        </div>

        {/* Bottom plaque: stone name · capability heading · artifact · live model */}
        <div
          className={`relative z-10 w-full shrink-0 border-t border-[#C6A15B]/25 bg-[linear-gradient(180deg,rgba(198,161,91,0.06),rgba(11,10,12,0.92))] leading-tight backdrop-blur-sm ${
            rackResponsive ? 'hidden lg:block' : ''
          } ${
            compact
              ? 'px-1.5 py-1.5 text-[8.5px]'
              : 'px-2 pb-2 pt-1.5 text-[9px] sm:px-2.5 sm:pb-2 sm:pt-1.5 sm:text-[10px]'
          }`}
        >
          {/* Row 1: Stone name */}
          <div
            className={`truncate font-display font-semibold tracking-[0.02em] text-white ${compact ? 'text-[10px]' : 'text-[11px] sm:text-[12px]'}`}
            data-asset-ready={assetReady ? 'true' : 'false'}
          >
            {stone.name}
          </div>

          {/* Row 2: capability heading */}
          <div className={`truncate border-t border-white/12 font-mono-code tracking-[0.14em] text-[#F8EFE4]/95 ${compact ? 'mt-0.5 pt-0.5 text-[8px]' : 'mt-1 pt-1 text-[8px] sm:text-[9px]'}`}>
            {lore.shortDomain}
          </div>

          {/* Row 3: artifact */}
          <div
            className={`truncate border-t border-white/10 font-mono-code tracking-[0.03em] ${compact ? 'mt-0.5 pt-0.5 text-[8.5px]' : 'mt-0.5 pt-0.5 text-[9px] sm:mt-1 sm:pt-1 sm:text-[10px]'}`}
            style={{ color: accentColor }}
          >
            {lore.artifact}
          </div>

          {/* Row 4: assigned model (centered container with min-w-0 truncate span for proper ellipsis) */}
          <div
            className={`flex items-center justify-center gap-1.5 border-t border-white/10 font-mono-code font-medium ${compact ? 'mt-0.5 pt-0.5 text-[8.5px]' : 'mt-0.5 pt-0.5 text-[9px] sm:mt-1 sm:pt-1 sm:text-[10px]'}`}
            style={{
              color: enabledModels.length > 0 ? '#F8EFE4' : 'rgba(248,239,228,0.48)',
            }}
          >
            {enabledModels.length > 0 && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: accentColor, boxShadow: `0 0 6px ${accentColor}` }}
              />
            )}
            <span className="min-w-0 truncate">{modelLabel}</span>
          </div>
        </div>
      </motion.button>
    </div>
  )
}
