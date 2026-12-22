import { memo, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Layers,
  Paperclip,
  RefreshCw,
} from 'lucide-react'
import type { ChatMessage, InfinityStone, StoneId } from '../types/thanos'
import { modelDisplayName } from '../lib/modelName'

interface ChatThreadProps {
  messages: ChatMessage[]
  stones: InfinityStone[]
  isExecuting: boolean
  onRegenerate: (assistantMessageId: string) => void
  onOpenSettings?: () => void
}

interface MessageCardProps {
  msg: ChatMessage
  stoneLookup: Map<StoneId, InfinityStone>
  copied: boolean
  isExecuting: boolean
  onCopy: (id: string, text: string) => void
  onRegenerate: (id: string) => void
  onOpenSettings?: () => void
}

function extractReadableMessage(raw: string): string {
  const trimmed = raw.trim()
  const tryParse = (str: string): string | null => {
    try {
      const parsed = JSON.parse(str)
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>
        if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim()
        if (obj.error && typeof obj.error === 'object') {
          const nested = obj.error as Record<string, unknown>
          if (typeof nested.message === 'string' && nested.message.trim()) return nested.message.trim()
        }
        if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail.trim()
        if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim()
      }
    } catch {
      // not pure JSON
    }
    return null
  }
  const direct = tryParse(trimmed)
  if (direct) return direct
  const jsonStart = trimmed.indexOf('{')
  if (jsonStart > 0) {
    const nested = tryParse(trimmed.slice(jsonStart))
    if (nested) {
      const prefix = trimmed.slice(0, jsonStart).replace(/[:\-\s]+$/, '').trim()
      return prefix ? `${prefix}: ${nested}` : nested
    }
  }
  return trimmed
}

function summarizeFriendlyError(raw: string): string {
  const readable = extractReadableMessage(raw)
  const lower = readable.toLowerCase()
  if (lower.includes('no compatible') || lower.includes('no enabled')) {
    return `${readable} Open Providers to assign an enabled model supporting the required Stone or modality.`
  }
  if (lower.includes('api key') || lower.includes('401') || lower.includes('403') || lower.includes('credentials')) {
    return 'Provider authentication failed or key is missing. Open Providers to verify your API key.'
  }
  if (lower.includes('rate limit') || lower.includes('429') || lower.includes('quota')) {
    return 'All compatible standby models hit provider rate limits. Try again shortly or add another standby provider in Providers.'
  }
  if (lower.includes('traceback') || lower.includes('internal server error')) {
    return 'Upstream provider execution failed unexpectedly. Try regenerating or switching models in Providers.'
  }
  return readable
}

interface FallbackCopy {
  summary: string
  detail: string
}

/**
 * The backend sometimes embeds provider JSON / stack traces in `reason`.
 * Keep only a clean classification in the visible banner; raw detail is
 * restricted to the collapsible diagnostics block.
 */
function fallbackCopy(raw: string, classification: string): FallbackCopy {
  let source = raw.trim()
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      const extracted = [parsed.error, parsed.message, parsed.detail, parsed.status]
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
        .join(' ')
      if (extracted) source = extracted
    }
  } catch {
    // Plain string reason; keep it for the collapsible details.
  }

  const lower = source.toLowerCase()
  let label = 'provider error'
  if (lower.includes('404') || lower.includes('not found') || lower.includes('function ... not found')) {
    label = '404 unavailable'
  } else if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    label = 'rate limit'
  } else if (lower.includes('401') || lower.includes('403') || lower.includes('api key') || lower.includes('authentication')) {
    label = 'authentication error'
  } else if (lower.includes('timeout') || lower.includes('timed out')) {
    label = 'provider timeout'
  }

  const normalizedClassification = classification.toLowerCase()
  if (normalizedClassification.includes('not_found') || normalizedClassification.includes('404')) {
    label = '404 unavailable'
  } else if (normalizedClassification.includes('rate') || normalizedClassification.includes('quota')) {
    label = 'rate limit'
  } else if (normalizedClassification.includes('auth') || normalizedClassification.includes('401') || normalizedClassification.includes('403')) {
    label = 'authentication error'
  }

  return { summary: `fallback due to ${label}`, detail: raw }
}

const MessageCard = memo(function MessageCard({
  msg,
  stoneLookup,
  copied,
  isExecuting,
  onCopy,
  onRegenerate,
  onOpenSettings,
}: MessageCardProps) {
  const isUser = msg.role === 'user'

  return (
    <article
      className={`rounded-2xl p-4 sm:p-5 ${
        isUser
          ? 'ml-auto max-w-[88%] border border-white/10 bg-white/[0.04]'
          : 'metallic-shell w-full'
      }`}
    >
      {/* Message header: role + model attribution + stones */}
      {!isUser ? (
        <div className="relative mb-3 overflow-hidden rounded-2xl border border-[#C6A15B]/25 bg-[linear-gradient(180deg,rgba(198,161,91,0.13),rgba(11,10,12,0.42))] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F8EFE4]">
                THANOS
              </span>
              <span className="font-mono-code text-[8px] uppercase tracking-[0.22em] text-[#C6A15B]/90">
                Response
              </span>

              {msg.modelName && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#0b0a0c]/45 px-2.5 py-0.5 text-[11px] text-neutral-200">
                  <Cpu className="h-3 w-3 text-amber-300" />
                  {modelDisplayName(msg.modelName)}
                  {msg.provider && <span className="text-neutral-500">· {msg.provider}</span>}
                </span>
              )}
            </div>

            {!isUser && msg.parallelModels && msg.parallelModels.length > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                <Layers className="h-3 w-3" />
                Synthesized ({msg.parallelModels.length} models)
              </span>
            )}
          </div>

          {msg.stonesUsed && msg.stonesUsed.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Stones engaged">
              {msg.stonesUsed.map((sid) => {
                const stone = stoneLookup.get(sid)
                return (
                  <span
                    key={sid}
                    title={stone?.name ?? sid}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] uppercase tracking-wider"
                    style={{
                      borderColor: `${stone?.hex_color ?? '#C6A15B'}55`,
                      color: stone?.hex_color ?? '#F8EFE4',
                      backgroundColor: `${stone?.hex_color ?? '#C6A15B'}12`,
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: stone?.hex_color ?? '#C6A15B',
                        boxShadow: `0 0 6px ${stone?.glow_color ?? 'rgba(198,161,91,0.5)'}`,
                      }}
                    />
                    {stone?.name ?? sid}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              You
            </span>
          </div>
        </div>
      )}

      {/* User attachments */}
      {isUser && msg.attachments && msg.attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {msg.attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0b0a0c]/40 px-2 py-0.5 text-[11px] text-neutral-300"
            >
              <Paperclip className="h-3 w-3 text-neutral-400" />
              {att.name}
            </span>
          ))}
        </div>
      )}

      {/* Fallback notice if any occurred */}
      {!isUser && msg.fallbackEvents && msg.fallbackEvents.length > 0 && (
        <div className="mb-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <div className="flex items-center gap-1.5 font-medium">
            <ArrowRightLeft className="h-3.5 w-3.5 text-amber-400" />
            Automatic Failover Applied
          </div>
          <ul className="mt-1 space-y-1.5 text-amber-200/80">
            {msg.fallbackEvents.map((evt, idx) => {
              const copy = fallbackCopy(evt.reason, evt.classification)
              return (
                <li key={`${evt.from_model_id}-${idx}`} className="leading-snug">
                  Switched from <code className="font-mono-code">{evt.from_model_id}</code>{' '}
                  <span className="text-amber-300/70">→</span>{' '}
                  <code className="font-mono-code">{evt.to_model_id ?? 'standby'}</code> ({copy.summary})
                  <details className="group mt-1 border-l border-[#C6A15B]/30 pl-2">
                    <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[10px] uppercase tracking-wider text-amber-200/75 transition hover:text-amber-100">
                      <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
                      Details
                    </summary>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/30 p-2 text-[10px] leading-relaxed text-amber-100/70">
                      {JSON.stringify(
                        {
                          provider: evt.provider,
                          classification: evt.classification,
                          reason: evt.reason,
                          attempt: evt.attempt,
                          timestamp: evt.timestamp,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {/* Content (also preserves partial content when an error interrupts mid-stream) */}
      {msg.content && (
        isUser ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-100">
            {msg.content}
          </p>
        ) : (
          <div className="thanos-prose overflow-x-auto text-sm leading-relaxed text-neutral-200">
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
              {msg.content}
            </ReactMarkdown>
            {msg.isStreaming && (
              <span className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-amber-300 align-middle" />
            )}
          </div>
        )
      )}

      {/* Error banner (shown cleanly alongside any partial content) */}
      {msg.error && (
        <div
          className={`${msg.content ? 'mt-3 ' : ''}flex flex-wrap items-start justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="font-medium">
                {msg.content ? 'Stream interrupted (partial response preserved)' : 'Execution could not complete'}
              </p>
              <p className="mt-0.5 text-red-200/80">{summarizeFriendlyError(msg.error)}</p>
            </div>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="shrink-0 rounded-lg border border-red-400/35 bg-red-500/15 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-red-100 transition hover:bg-red-500/25"
            >
              Configure Providers
            </button>
          )}
        </div>
      )}

      {/* Assistant Actions */}
      {!isUser && !msg.isStreaming && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/6 px-0.5 pt-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {msg.stonesUsed && msg.stonesUsed.length > 0
              ? msg.stonesUsed.map((sid) => {
                  const stone = stoneLookup.get(sid)
                  const label = (stone?.name ?? sid).replace(' Stone', '').toUpperCase()
                  const color = stone?.hex_color ?? '#C6A15B'
                  return (
                    <span
                      key={sid}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-code text-[8px] uppercase tracking-[0.12em]"
                      style={{
                        borderColor: `${color}66`,
                        color,
                        backgroundColor: `${color}12`,
                      }}
                    >
                      <span
                        className="h-1 w-1 rounded-full"
                        style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
                      />
                      {label}
                    </span>
                  )
                })
              : null}
            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono-code text-[8px] uppercase tracking-[0.1em] text-white/55">
              <Cpu className="h-2.5 w-2.5 text-[#C6A15B]" />
              {modelDisplayName(msg.modelName)}
              {msg.provider && <span className="text-white/35">· {msg.provider}</span>}
            </span>
          </div>
          <div className="flex items-center gap-2">
          {msg.content && (
            <button
              type="button"
              onClick={() => onCopy(msg.id, msg.content)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] text-neutral-400 transition hover:bg-white/5 hover:text-white"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={isExecuting}
            onClick={() => onRegenerate(msg.id)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] text-neutral-400 transition hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Regenerate
          </button>
          </div>
        </div>
      )}
    </article>
  )
})

export function ChatThread({
  messages,
  stones,
  isExecuting,
  onRegenerate,
  onOpenSettings,
}: ChatThreadProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const stoneLookup = useMemo(
    () => new Map<StoneId, InfinityStone>(stones.map((s) => [s.id, s])),
    [stones],
  )

  if (messages.length === 0) return null

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800)
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  return (
    <section
      aria-label="Conversation Thread"
      className="mx-auto mb-5 w-full max-w-3xl space-y-4"
    >
      {messages.map((msg) => (
        <MessageCard
          key={msg.id}
          msg={msg}
          stoneLookup={stoneLookup}
          copied={copiedId === msg.id}
          isExecuting={isExecuting}
          onCopy={handleCopy}
          onRegenerate={onRegenerate}
          onOpenSettings={onOpenSettings}
        />
      ))}
    </section>
  )
}
