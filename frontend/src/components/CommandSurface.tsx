import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowUp,
  Paperclip,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import type { ExecutionMode, InfinityStone, ModelEntry } from '../types/thanos'
import { modelDisplayName } from '../lib/modelName'

const ALL_STONE_DOTS = [
  '#2379F5', // Space
  '#F5D51B', // Mind
  '#D83232', // Reality
  '#A848F5', // Power
  '#22C55E', // Time
  '#F08A2D', // Soul
]

interface CommandSurfaceProps {
  mode: ExecutionMode
  onModeChange: (mode: ExecutionMode) => void
  useAllStones?: boolean
  onUseAllStonesChange?: (enabled: boolean) => void
  models: ModelEntry[]
  selectedModelId: string
  onSelectedModelChange: (modelId: string) => void
  selectedStone: InfinityStone | null
  isExecuting: boolean
  embedded?: boolean
  forceExpanded?: boolean
  onCollapseRequest?: () => void
  onOpenSettings?: () => void
  onSubmitPrompt: (prompt: string, files: File[]) => void
  onStopExecution: () => void
}

export function CommandSurface({
  mode,
  onModeChange,
  useAllStones = false,
  onUseAllStonesChange,
  models,
  selectedModelId,
  onSelectedModelChange,
  selectedStone,
  isExecuting,
  embedded: _embedded = false,
  forceExpanded = false,
  onCollapseRequest,
  onOpenSettings,
  onSubmitPrompt,
  onStopExecution,
}: CommandSurfaceProps) {
  const [prompt, setPrompt] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [manualExpanded, setManualExpanded] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const enabledModels = models.filter((m) => m.is_enabled)
  const hasEnabledModels = enabledModels.length > 0
  const hasDraft = prompt.trim().length > 0 || files.length > 0
  const sendInteractive = hasEnabledModels && !isExecuting
  const activeManualModel =
    enabledModels.find((m) => m.model_id === selectedModelId) ?? enabledModels[0]
  const expanded = Boolean(
    forceExpanded || manualExpanded || prompt.length > 0 || files.length > 0 || isExecuting,
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setManualExpanded(true)
        window.setTimeout(() => textareaRef.current?.focus(), 60)
      } else if (e.key === 'Escape' && expanded && !prompt.trim() && files.length === 0 && !forceExpanded) {
        setManualExpanded(false)
        onCollapseRequest?.()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [expanded, prompt, files.length, forceExpanded, onCollapseRequest])

  const expandAndFocus = () => {
    setManualExpanded(true)
    window.setTimeout(() => {
      textareaRef.current?.focus()
    }, 90)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (isExecuting || !hasEnabledModels) return
    if (!prompt.trim() && files.length === 0) return
    onSubmitPrompt(prompt.trim(), files)
    setPrompt('')
    setFiles([])
  }

  const removeFile = (targetName: string, targetSize: number) => {
    setFiles((prev) => prev.filter((f) => !(f.name === targetName && f.size === targetSize)))
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl justify-center px-2 sm:px-0">
      <div className="w-full">
        <motion.form
          onSubmit={handleSubmit}
          transition={{ duration: 0.44, ease: [0.22, 1, 0.36, 1] }}
          className={`metallic-shell relative overflow-hidden transition-colors ${expanded ? 'command-expanded-shell' : ''} ${
            expanded
              ? 'w-full rounded-2xl px-3.5 py-2.5 focus-within:border-[#C6A15B]/55'
              : 'mx-auto flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border-[#C6A15B]/45 shadow-[0_0_26px_rgba(198,161,91,0.22)] hover:scale-105 hover:border-[#C6A15B]/80'
          }`}
          onClick={() => {
            if (!expanded) expandAndFocus()
          }}
        >
        {/* Top Mode & Focus Header (unrolls smoothly when expanded) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 transition-all duration-300 ${
            expanded
              ? 'mb-2 max-h-28 opacity-100'
              : 'pointer-events-none hidden max-h-0 overflow-hidden opacity-0'
          }`}
        >
          <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0b0a0c]/40 p-0.5">
            <button
              type="button"
              aria-pressed={mode === 'auto'}
              onClick={() => onModeChange('auto')}
              className={`min-h-10 rounded-full px-3 py-0.5 text-[11px] font-medium transition sm:min-h-8 ${
                mode === 'auto'
                  ? 'bg-white/12 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Auto Orchestrate
            </button>
            <button
              type="button"
              aria-pressed={mode === 'manual'}
              onClick={() => onModeChange('manual')}
              className={`min-h-10 rounded-full px-3 py-0.5 text-[11px] font-medium transition sm:min-h-8 ${
                mode === 'manual'
                  ? 'bg-white/12 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              Manual Model
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-neutral-400">
            {useAllStones ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A15B]/40 bg-[#C6A15B]/12 px-2.5 py-0.5 text-[#F8EFE4]">
                <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                  {ALL_STONE_DOTS.map((hex) => (
                    <span
                      key={hex}
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: hex, boxShadow: `0 0 6px ${hex}` }}
                    />
                  ))}
                </span>
                All 6 Stones Engaged
              </span>
            ) : selectedStone ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-neutral-200">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: selectedStone.hex_color,
                    boxShadow: `0 0 8px ${selectedStone.glow_color}`,
                  }}
                />
                Focus: {selectedStone.name}
              </span>
            ) : mode === 'manual' ? (
              <span className="hidden min-h-8 items-center gap-1.5 self-center rounded-full px-2 py-1 text-[#C6A15B]/90 sm:inline-flex">
                <Sparkles className="h-3 w-3 text-[#C6A15B]" />
                {activeManualModel
                  ? `Manual Target: ${modelDisplayName(activeManualModel.display_name)}`
                  : 'Manual Target · Select Model'}
              </span>
            ) : (
              <span className="hidden min-h-8 items-center gap-1.5 self-center rounded-full px-2 py-1 text-neutral-400 sm:inline-flex">
                <Sparkles className="h-3 w-3 text-[#C6A15B]" />
                Dynamic Stone Routing Ready
              </span>
            )}

            {!forceExpanded && !isExecuting && !prompt && files.length === 0 && (
              <button
                type="button"
                aria-label="Collapse search bar"
                onClick={(e) => {
                  e.stopPropagation()
                  setManualExpanded(false)
                  onCollapseRequest?.()
                }}
                className="flex h-10 w-10 items-center justify-center self-center rounded-full text-neutral-400 transition hover:bg-white/10 hover:text-white sm:h-8 sm:w-8"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {!hasEnabledModels && expanded && (
          <div
            data-testid="empty-registry-banner"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100"
          >
            <span>
              No enabled AI models registered. Configure a provider API key and register at least one model to execute prompts.
            </span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSettings()
                }}
                className="shrink-0 min-h-8 rounded-lg border border-[#C6A15B]/60 bg-[#C6A15B]/20 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#F8EFE4] transition hover:bg-[#C6A15B]/35"
              >
                Open Providers
              </button>
            )}
          </div>
        )}

        {/* Core Input Row: Search Orb Icon sits centered before expansion, then leads the field */}
        <div
          className={
            expanded
              ? 'grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-2.5'
              : 'flex h-full w-full items-center justify-center'
          }
        >
          <motion.button
            layout="position"
            type="button"
            aria-label={expanded ? 'Command search icon' : 'Expand search prompt'}
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation()
              if (!expanded) expandAndFocus()
            }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className={`flex shrink-0 items-center justify-center rounded-full transition-colors ${
              expanded
                ? 'h-8 w-8 bg-[#C6A15B]/15 text-[#C6A15B]'
                : 'h-full w-full text-[#C6A15B]'
            }`}
          >
            <Search className="h-4 w-4" />
          </motion.button>

          <textarea
            ref={textareaRef}
            aria-label="Prompt input"
            value={prompt}
            onFocus={() => setManualExpanded(true)}
            onChange={(e) => {
              if (!expanded) setManualExpanded(true)
              setPrompt(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit(e)
              } else if (e.key === 'Escape' && !forceExpanded && !prompt && files.length === 0) {
                setManualExpanded(false)
                onCollapseRequest?.()
              }
            }}
            rows={1}
            style={expanded ? { width: '100%', minWidth: 0 } : undefined}
            placeholder={
              useAllStones
                ? 'Unleash all 6 Infinity Stones concurrently...'
                : mode === 'manual'
                  ? 'Ask directly using your selected model...'
                  : 'Ask anything — THANOS orchestrates the optimal Stones...'
            }
            className={`resize-none bg-transparent text-sm leading-relaxed text-[#F8EFE4] placeholder:text-neutral-500 focus:outline-none transition-all duration-300 ${
              expanded
                ? 'min-w-0 w-full py-1 opacity-100'
                : 'pointer-events-none absolute w-0 h-0 opacity-0'
            }`}
          />
        </div>

        {files.length > 0 && expanded && (
          <div className="mb-1.5 mt-1 flex flex-wrap gap-1.5 px-2">
            {files.map((file) => (
              <span
                key={`${file.name}-${file.size}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-neutral-300"
              >
                {file.name}
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => removeFile(file.name, file.size)}
                  className="text-neutral-500 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Bottom Controls Row */}
        <div
          className={`flex flex-wrap items-center justify-between gap-y-2 border-t border-white/6 px-1 transition-all duration-300 ${
            expanded
              ? 'mt-1.5 max-h-28 pt-2 opacity-100'
              : 'pointer-events-none hidden max-h-0 overflow-hidden border-t-0 opacity-0'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? [])
                if (picked.length > 0) {
                  setFiles((prev) => [...prev, ...picked])
                  setManualExpanded(true)
                }
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1 text-xs text-neutral-300 transition hover:bg-white/[0.07] hover:text-white"
            >
              <Paperclip className="h-3.5 w-3.5" />
              Attach
            </button>

            <button
              type="button"
              aria-pressed={useAllStones}
              aria-label="Use all Infinity Stones"
              title={
                useAllStones
                  ? 'All 6 Infinity Stones engaged concurrently — click to return to adaptive routing'
                  : 'Engage all 6 Infinity Stones concurrently and synthesize their outputs'
              }
              onClick={() => {
                const next = !useAllStones
                onUseAllStonesChange?.(next)
                if (next && mode === 'manual') {
                  onModeChange('auto')
                }
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                useAllStones
                  ? 'border-[#C6A15B]/70 bg-[#C6A15B]/18 text-[#F8EFE4] shadow-[0_0_16px_rgba(198,161,91,0.28)]'
                  : 'border-white/8 bg-white/[0.03] text-neutral-300 hover:border-[#C6A15B]/40 hover:bg-[#C6A15B]/10 hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                {ALL_STONE_DOTS.map((hex) => (
                  <span
                    key={hex}
                    className={`h-1.5 w-1.5 rounded-full transition-opacity ${
                      useAllStones ? 'opacity-100' : 'opacity-75'
                    }`}
                    style={{
                      backgroundColor: hex,
                      boxShadow: useAllStones ? `0 0 6px ${hex}` : undefined,
                    }}
                  />
                ))}
              </span>
              <span>All Stones</span>
            </button>

            {mode === 'manual' ? (
              <select
                value={selectedModelId}
                onChange={(e) => onSelectedModelChange(e.target.value)}
                aria-label="Select manual model"
                className="h-9 rounded-lg border border-white/10 bg-[#0b0a0c]/50 px-2.5 py-1 text-xs text-neutral-200 focus:outline-none"
              >
                {enabledModels.length === 0 ? (
                  <option value="">No registered models</option>
                ) : (
                  enabledModels.map((m) => (
                    <option key={m.model_id} value={m.model_id}>
                      {modelDisplayName(m.display_name)} ({m.provider})
                    </option>
                  ))
                )}
              </select>
            ) : (
              <button
                type="button"
                onClick={onOpenSettings}
                disabled={!onOpenSettings}
                aria-label="Open model registry"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/8 bg-[#0b0a0c]/30 px-2.5 py-1 text-xs text-neutral-400 transition hover:border-[#C6A15B]/45 hover:bg-[#C6A15B]/10 hover:text-[#F8EFE4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Registry ({enabledModels.length} active)</span>
              </button>
            )}
            {mode === 'manual' && (
              <button
                type="button"
                onClick={onOpenSettings}
                disabled={!onOpenSettings}
                aria-label="Open model registry"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/8 bg-[#0b0a0c]/30 px-2.5 py-1 text-xs text-neutral-400 transition hover:border-[#C6A15B]/45 hover:bg-[#C6A15B]/10 hover:text-[#F8EFE4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Registry</span>
              </button>
            )}
          </div>

          {isExecuting ? (
            <button
              type="button"
              onClick={onStopExecution}
              aria-label="Stop generation"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/15 px-3 text-xs font-medium text-red-200 transition hover:bg-red-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!hasEnabledModels}
              aria-label={
                !hasEnabledModels
                  ? 'Submit disabled: register an active model in Providers first'
                  : prompt.trim() || files.length > 0
                    ? 'Submit prompt'
                    : 'Type a prompt to send'
              }
              title={
                !hasEnabledModels
                  ? 'No active models registered — open Providers to add a key and register a model.'
                  : prompt.trim() || files.length > 0
                    ? 'Submit prompt'
                    : 'Type a prompt in the field above to send.'
              }
              className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition ${
                sendInteractive && hasDraft
                  ? '!border-[#C6A15B] !bg-[#C6A15B] !text-[#0b0a0c] shadow-[0_0_22px_rgba(198,161,91,0.28)] hover:!bg-[#D8B97A]'
                  : sendInteractive
                    ? 'border-[#C6A15B]/35 bg-[#C6A15B]/12 text-[#C6A15B]/65 hover:border-[#C6A15B]/55'
                    : 'cursor-not-allowed border-white/8 bg-white/5 text-neutral-600'
              }`}
              style={
                sendInteractive && hasDraft
                  ? { backgroundColor: '#C6A15B', color: '#0b0a0c', borderColor: '#C6A15B' }
                  : undefined
              }
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </motion.form>
      </div>
    </div>
  )
}
