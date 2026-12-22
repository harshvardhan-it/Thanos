import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Cpu, Sparkles, X } from 'lucide-react'
import { ATELIER_STONE_COLORS, ATELIER_STONE_ORDER, STONE_STORYTELLING } from '../data/stoneLore'
import { usePrefersReducedMotion } from '../three/capabilities'
import { modelDisplayName } from '../lib/modelName'
import type { InfinityStone, ModelEntry, StoneId } from '../types/thanos'

interface StoneDetailPanelProps {
  stone: InfinityStone | null
  models: ModelEntry[]
  assembledStones?: StoneId[]
  assemblingStone?: StoneId | null
  onAssembleStone?: (stoneId: StoneId) => void
  onPrev?: () => void
  onNext?: () => void
  onOpenSettings: () => void
  onClose: () => void
}

export function StoneDetailPanel({
  stone,
  models,
  assembledStones = [],
  assemblingStone = null,
  onAssembleStone,
  onPrev,
  onNext,
  onOpenSettings,
  onClose,
}: StoneDetailPanelProps) {
  const reducedMotion = usePrefersReducedMotion()
  const dialogRef = useRef<HTMLElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  // Capture trigger focus & restore cleanly when dialog closes
  useEffect(() => {
    if (!stone) return
    returnFocusRef.current = document.activeElement as HTMLElement | null
    const focusTimer = window.setTimeout(() => {
      const dialog = dialogRef.current
      if (!dialog) return
      const firstFocusable = dialog.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      firstFocusable?.focus()
    }, 20)
    return () => {
      window.clearTimeout(focusTimer)
      returnFocusRef.current?.focus?.()
    }
  }, [Boolean(stone)])

  useEffect(() => {
    if (!stone) return
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        )
        if (focusables.length > 0) {
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault()
            last.focus()
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first.focus()
          }
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [stone, onClose, onPrev, onNext])

  if (!stone) return null

  const lore = STONE_STORYTELLING[stone.id]
  const accentColor = ATELIER_STONE_COLORS[stone.id] ?? stone.hex_color
  const assignedModels = models.filter((m) => m.capabilities.includes(stone.id))
  const isAssembled = assembledStones.includes(stone.id)
  const isAssemblingThis = assemblingStone === stone.id
  const stoneIdx = Math.max(0, ATELIER_STONE_ORDER.indexOf(stone.id))

  const groupMotion = (delay: number) =>
    reducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.42, delay, ease: [0.22, 1, 0.36, 1] as const },
        }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-40 pointer-events-none">
        {/* PUFFLE-style directional obsidian backdrop shade: leaves focused 3D crystal sharp on right (desktop) / top (mobile) */}
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.65 }}
          onClick={onClose}
          className="pointer-events-auto absolute inset-0 backdrop-blur-[2px] atelier-shade-mobile md:atelier-shade-desktop"
        />

        {/* Editorial staggered inspection panel */}
        <motion.aside
          ref={dialogRef}
          key={stone.id}
          role="dialog"
          aria-modal="true"
          initial={reducedMotion ? undefined : { opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, x: -12 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.38 }}
          aria-label={`${stone.name} capability details`}
          className="pointer-events-auto absolute bottom-3 left-3 right-3 flex max-h-[66dvh] flex-col overflow-hidden rounded-2xl border border-[#F8EFE4]/14 bg-[#0b0a0c]/94 p-4 shadow-[0_24px_70px_rgba(0,0,0,0.88)] backdrop-blur-xl sm:p-5 md:bottom-auto md:left-10 md:right-auto md:top-1/2 md:max-h-[84dvh] md:w-[448px] md:-translate-y-1/2"
        >
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {/* Group 1: Stone Number + Status + Close */}
          <motion.div {...groupMotion(0.08)} className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: accentColor,
                  boxShadow: `0 0 14px ${accentColor}`,
                }}
              />
              <span className="whitespace-nowrap font-mono-code text-[9.5px] uppercase tracking-[0.16em] text-[#C6A15B] sm:text-[10px] sm:tracking-[0.2em]">
                Chamber {lore.number} / 06
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className="whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] uppercase tracking-[0.16em]"
                style={{
                  borderColor: isAssembled ? `${accentColor}70` : 'rgba(248,239,228,0.16)',
                  color: isAssembled ? accentColor : 'rgba(248,239,228,0.62)',
                  backgroundColor: isAssembled ? `${accentColor}16` : 'rgba(248,239,228,0.04)',
                }}
              >
                {isAssembled ? 'Mounted' : 'In Chamber'}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close stone details"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-[#F8EFE4]/60 transition hover:bg-[#F8EFE4]/10 hover:text-[#F8EFE4] md:h-9 md:w-9"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>

          {/* Group 2: Editorial Heading & Cosmic Story */}
          <motion.div {...groupMotion(0.16)} className="mt-3 border-b border-[#F8EFE4]/12 pb-3.5">
            <h2
              id="stone-detail-heading"
              className="font-serif-editorial text-3xl font-normal tracking-tight text-[#F8EFE4] sm:text-4xl"
            >
              {stone.name.replace(' Stone', '')}{' '}
              <span className="italic" style={{ color: accentColor }}>
                Stone
              </span>
            </h2>
            <p
              className="mt-1 font-mono-code text-[10px] uppercase tracking-[0.22em]"
              style={{ color: accentColor }}
            >
              {lore.capabilityHeading}
            </p>
            <p className="mt-1 font-mono-code text-[9px] uppercase tracking-[0.16em] text-[#F8EFE4]/55">
              {lore.plaqueLabel}
            </p>
            <p className="mt-2 font-serif-editorial text-sm italic text-[#F8EFE4]/90">
              {lore.headline}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#F8EFE4]/65">{lore.chronicle}</p>
          </motion.div>

          {/* Group 3: Functions & Live Compatible Backend Models */}
          <motion.div {...groupMotion(0.24)} className="mt-3.5 grid gap-3.5 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-[#F8EFE4]/55">
                <Sparkles className="h-3 w-3" style={{ color: accentColor }} />
                Capabilities
              </p>
              <ul className="space-y-1 text-[11px] text-[#F8EFE4]/88">
                {lore.functions.map((fn) => (
                  <li key={fn} className="flex items-center gap-2">
                    <span
                      className="h-1 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: accentColor }}
                    />
                    <span>{fn}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.16em] text-[#F8EFE4]/55">
                  <Cpu className="h-3 w-3 shrink-0 text-[#C6A15B]" />
                  AI Models ({assignedModels.length})
                </p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-8 shrink-0 whitespace-nowrap text-[10px] uppercase tracking-wider text-[#C6A15B] hover:underline"
                >
                  Configure
                </button>
              </div>
              {assignedModels.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#F8EFE4]/15 bg-[#0b0a0c]/40 p-2.5 text-[11px] text-[#F8EFE4]/60">
                  No configured model mapped to {stone.name}. Open Providers to assign models.
                </div>
              ) : (
                <ul className="max-h-28 space-y-1.5 overflow-y-auto pr-0.5">
                  {assignedModels.map((m) => (
                    <li
                      key={m.model_id}
                      className="flex items-center justify-between rounded-lg border border-[#F8EFE4]/10 bg-[#0b0a0c]/45 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#F8EFE4]">{modelDisplayName(m.display_name)}</p>
                        <p className="font-mono-code text-[9px] text-[#F8EFE4]/50">
                          {m.provider} · {m.role_type}
                        </p>
                      </div>
                      <span
                        className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[9px] font-medium ${
                          m.is_enabled
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/5 text-[#F8EFE4]/45'
                        }`}
                      >
                        {m.is_enabled ? 'active' : 'off'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
          </div>

          {/* Group 4: Sticky CTA + Prev/Next/Back navigation */}
          <motion.div {...groupMotion(0.32)} className="mt-3 shrink-0 border-t border-[#F8EFE4]/12 pt-3">
            {onAssembleStone && (
              <button
                type="button"
                disabled={isAssembled || isAssemblingThis}
                onClick={() => onAssembleStone(stone.id)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium uppercase tracking-[0.2em] transition min-h-11 disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  borderColor: isAssembled ? `${accentColor}55` : '#C6A15B',
                  backgroundColor: isAssembled
                    ? `${accentColor}15`
                    : 'rgba(198, 161, 91, 0.16)',
                  color: isAssembled ? accentColor : '#F8EFE4',
                }}
              >
                {isAssembled ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Assembled in Socket
                  </>
                ) : isAssemblingThis ? (
                  <>Channeling to Gauntlet…</>
                ) : (
                  <>Assemble stone</>
                )}
              </button>
            )}

            <div className="mt-2.5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#F8EFE4]/70">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-11 items-center gap-1.5 py-1 transition hover:text-[#C6A15B] md:min-h-9"
              >
                <ArrowLeft className="h-3 w-3" />
                Back to collection
              </button>

              <div className="flex items-center gap-2">
                {onPrev && (
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Previous stone"
                    className="grid h-11 w-11 place-items-center rounded-full border border-[#F8EFE4]/20 transition hover:border-[#C6A15B] hover:text-[#C6A15B] md:h-9 md:w-9"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                )}
                <span className="min-w-[40px] text-center font-mono-code text-[10px] text-[#F8EFE4]/55">
                  {String(stoneIdx + 1).padStart(2, '0')} / 06
                </span>
                {onNext && (
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Next stone"
                    className="grid h-11 w-11 place-items-center rounded-full border border-[#F8EFE4]/20 transition hover:border-[#C6A15B] hover:text-[#C6A15B] md:h-9 md:w-9"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.aside>
      </div>
    </AnimatePresence>
  )
}
