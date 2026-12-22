import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { motion } from 'framer-motion'
import { History, LogOut, Settings2, Shield } from 'lucide-react'
import { ChatThread } from './components/ChatThread'
import { ChatWorkbench } from './components/ChatWorkbench'
import { CommandSurface } from './components/CommandSurface'
import { GauntletStage } from './components/GauntletStage'
import { HistorySidebar } from './components/HistorySidebar'
import { LoginPage } from './components/LoginPage'
import { StoneDetailPanel } from './components/StoneDetailPanel'
import { StoneShowcase } from './components/StoneShowcase'
import { ATELIER_STONE_ORDER } from './data/stoneLore'
import { STONES_BASELINE } from './data/stonesFallback'
import type { AtelierCameraMode } from './three/AtelierCameraController'
import { isWebGLAvailable } from './three/capabilities'
import { useAssetAvailability } from './three/useAssetAvailability'
import {
  deleteConversation,
  fetchConversation,
  fetchConversations,
  fetchCurrentUser,
  fetchHealthDetails,
  fetchModels,
  fetchProviders,
  fetchStones,
  fetchSystemHealth,
  getAuthToken,
  mapBackendTelemetry,
  renameConversation,
  setAuthToken,
  stopChatExecution,
  streamChatExecution,
} from './lib/api'
import type {
  AttachmentPayload,
  AuthUser,
  ChatMessage,
  ConversationSummary,
  ExecutionMode,
  ExecutionTelemetry,
  FallbackEvent,
  HealthDetailsResponse,
  InfinityStone,
  ModelEntry,
  ProviderPublicView,
  StoneId,
  SystemHealth,
} from './types/thanos'

const ProviderDrawer = lazy(() =>
  import('./components/ProviderDrawer').then((mod) => ({ default: mod.ProviderDrawer })),
)

const INITIAL_TELEMETRY: ExecutionTelemetry = {
  stage: 'idle',
  activeStones: [],
  fallbackEvents: [],
  statusMessage: 'Select a Stone or submit a prompt to engage orchestration.',
}

async function encodeAttachment(file: File): Promise<AttachmentPayload> {
  const base: AttachmentPayload = {
    name: file.name,
    content_type: file.type || 'application/octet-stream',
    size_bytes: file.size,
  }

  if (file.type.startsWith('image/')) {
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => resolve('')
      reader.readAsDataURL(file)
    })
    if (dataUrl) base.image_data_url = dataUrl
    return base
  }

  if (
    file.type.startsWith('text/') ||
    /\.(txt|md|py|ts|tsx|js|json|csv|yaml|yml|sql|log)$/i.test(file.name)
  ) {
    try {
      const text = await file.text()
      base.text_content = text.slice(0, 40000)
    } catch {
      // ignore unreadable files
    }
  }
  return base
}

export function App() {
  const [stones, setStones] = useState<InfinityStone[]>(STONES_BASELINE)
  const [selectedStone, setSelectedStone] = useState<InfinityStone | null>(null)
  const [health, setHealth] = useState<SystemHealth | null>(null)
  const [healthDetails, setHealthDetails] = useState<HealthDetailsResponse | null>(null)
  const [providers, setProviders] = useState<ProviderPublicView[]>([])
  const [encryptionConfigured, setEncryptionConfigured] = useState(false)
  const [models, setModels] = useState<ModelEntry[]>([])
  const [selectedModelId, setSelectedModelId] = useState('')
  const [backendError, setBackendError] = useState<string | null>(null)
  const [mode, setMode] = useState<ExecutionMode>('auto')
  const [useAllStones, setUseAllStones] = useState(false)

  // Authentication & session state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authChecking, setAuthChecking] = useState<boolean>(() => Boolean(getAuthToken()))

  // Conversation persistence & history sidebar state
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [conversationsLoading, setConversationsLoading] = useState(false)
  const [conversationsError, setConversationsError] = useState<string | null>(null)
  const [historySearch, setHistorySearch] = useState('')

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [telemetry, setTelemetry] = useState<ExecutionTelemetry>(INITIAL_TELEMETRY)
  const assetAvailability = useAssetAvailability()

  const [hoveredStone, setHoveredStone] = useState<StoneId | null>(null)
  const [assembledStones, setAssembledStones] = useState<StoneId[]>([])
  const [assemblingStone, setAssemblingStone] = useState<StoneId | null>(null)
  const [gauntletFocusView, setGauntletFocusView] = useState(false)
  const [searchForceExpanded, setSearchForceExpanded] = useState(false)
  const inspectGauntletActive = useMemo(() => {
    if (typeof window === 'undefined') return false
    const raw = new URLSearchParams(window.location.search).get('inspectGauntlet')
    return (
      raw === 'front' ||
      raw === 'rear' ||
      raw === 'left' ||
      raw === 'right' ||
      raw === 'three_quarter' ||
      raw === 'sockets'
    )
  }, [])
  const stoneTrackRefs = useMemo<Record<StoneId, MutableRefObject<HTMLDivElement | null>>>(
    () => ({
      space: { current: null },
      mind: { current: null },
      reality: { current: null },
      power: { current: null },
      time: { current: null },
      soul: { current: null },
    }),
    [],
  )
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  )
  const debugSnap = new URLSearchParams(window.location.search).has('debugSnap')

  useEffect(() => {
    if (!debugSnap) return
    // QA-only: jump straight to a fully seated six-stone snap so the cinematic
    // sequence can be inspected without waiting for backend orchestration.
    setMessages([
      {
        id: 'debug-user',
        role: 'user',
        content: 'Debug snap sequence',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'debug-assistant',
        role: 'assistant',
        content: 'The gauntlet snaps. Watch the thumb/middle-finger sequence and stone release.',
        createdAt: new Date().toISOString(),
        isStreaming: false,
      },
    ])
    setTelemetry({
      ...INITIAL_TELEMETRY,
      stage: 'snap_success',
      executionId: 'debug-snap',
      activeStones: STONES_BASELINE.map((stone) => stone.id),
      statusMessage: 'Debug snap sequence',
    })
    setAssembledStones(STONES_BASELINE.map((stone) => stone.id))
    setSelectedStone(null)
    setAssemblingStone(null)
    setExecutionSceneDismissed(false)
  }, [debugSnap])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = (e: MediaQueryListEvent) => setIsMobileLayout(e.matches)
    setIsMobileLayout(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const abortControllerRef = useRef<AbortController | null>(null)
  const activeExecutionIdRef = useRef<string | null>(null)
  const isSubmittingRef = useRef(false)

  const loadConversationsList = useCallback(async (query?: string) => {
    setConversationsLoading(true)
    setConversationsError(null)
    try {
      const items = await fetchConversations(query)
      setConversations(items)
    } catch (err) {
      setConversationsError(
        err instanceof Error ? err.message : 'Unable to load conversation history',
      )
    } finally {
      setConversationsLoading(false)
    }
  }, [])

  const refreshData = useCallback(async () => {
    try {
      const [healthData, stonesData, providerData, modelData, detailsData] =
        await Promise.all([
          fetchSystemHealth(),
          fetchStones(),
          fetchProviders(),
          fetchModels(),
          fetchHealthDetails().catch(() => null),
        ])
      setHealth(healthData)
      if (stonesData.length === 6) {
        setStones(stonesData)
      }
      setProviders(providerData.providers)
      setEncryptionConfigured(providerData.encryption_configured)
      setModels(modelData)
      setHealthDetails(detailsData)
      setSelectedModelId((prev) => {
        if (prev && modelData.some((m) => m.model_id === prev && m.is_enabled)) return prev
        return modelData.find((m) => m.is_enabled)?.model_id ?? ''
      })
      setBackendError(null)
    } catch (err) {
      setBackendError(
        err instanceof Error ? err.message : 'Unable to reach THANOS backend API',
      )
    }
  }, [])

  useEffect(() => {
    const token = getAuthToken()
    if (!token) {
      setAuthChecking(false)
      return
    }
    let cancelled = false
    setAuthChecking(true)
    fetchCurrentUser()
      .then((user) => {
        if (!cancelled) {
          setAuthUser(user)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthToken(null)
          setAuthUser(null)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthChecking(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!authUser) return
    void refreshData()
    void loadConversationsList()
  }, [authUser, refreshData, loadConversationsList])

  useEffect(() => {
    if (!historyOpen || !authUser) return
    const timer = setTimeout(() => {
      void loadConversationsList(historySearch)
    }, 180)
    return () => clearTimeout(timer)
  }, [authUser, historySearch, historyOpen, loadConversationsList])

  const configuredProvidersCount = providers.length
    ? providers.filter((p) => p.configured).length
    : health
      ? Object.values(health.providers).filter((p) => p.configured).length
      : 0

  const isExecuting =
    telemetry.stage === 'analyzing' ||
    telemetry.stage === 'channeling' ||
    telemetry.stage === 'executing' ||
    telemetry.stage === 'failover'

  const isSnapSuccess = telemetry.stage === 'snap_success'
  const [executionSceneDismissed, setExecutionSceneDismissed] = useState(false)
  const showExecutionScene = (isExecuting || isSnapSuccess) && !executionSceneDismissed

  useEffect(() => {
    if (isExecuting || isSnapSuccess) {
      setExecutionSceneDismissed(false)
    }
  }, [isExecuting, isSnapSuccess])

  const handleStopExecution = useCallback(() => {
    const execId = activeExecutionIdRef.current
    if (execId) {
      void stopChatExecution(execId).catch(() => undefined)
    }
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    activeExecutionIdRef.current = null
    isSubmittingRef.current = false
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
    )
    setTelemetry({
      stage: 'idle',
      activeStones: [],
      fallbackEvents: [],
      statusMessage: 'Execution stopped by user.',
    })
  }, [])

  const runPromptPipeline = async (
    prompt: string,
    files: File[],
    options?: {
      regenerateAssistantMessageId?: string
      historyOverride?: { role: string; content: string }[]
    },
  ) => {
    if (isSubmittingRef.current || isExecuting) return
    isSubmittingRef.current = true

    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller
    activeExecutionIdRef.current = null

    const clientRequestId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `req-${crypto.randomUUID()}`
        : `req-${Date.now()}-${Math.random().toString(16).slice(2)}`

    const regenerateTargetId = options?.regenerateAssistantMessageId ?? null
    const now = new Date().toISOString()
    const promptText = prompt || `Analyze ${files.length} attached file(s)`

    const historyPayload =
      options?.historyOverride ??
      messages
        .filter((m) => m.content && !m.error)
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }))

    if (regenerateTargetId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === regenerateTargetId
            ? {
                ...m,
                content: '',
                isStreaming: true,
                error: null,
                fallbackEvents: undefined,
                parallelModels: undefined,
              }
            : m,
        ),
      )
    } else {
      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: promptText,
        createdAt: now,
        attachments: files.map((f, idx) => ({
          id: `att-${Date.now()}-${idx}`,
          name: f.name,
          size: f.size,
          type: f.type,
        })),
      }
      setMessages((prev) => [...prev, userMessage])
    }

    setTelemetry({
      stage: 'analyzing',
      conversationId: activeConversationId,
      activeStones: useAllStones
        ? [...ATELIER_STONE_ORDER]
        : selectedStone
          ? [selectedStone.id]
          : [],
      fallbackEvents: [],
      statusMessage: useAllStones
        ? 'Engaging all 6 Infinity Stones concurrently…'
        : 'Dispatching request to THANOS Orchestrator…',
    })

    let accumulatedChunks = ''
    let activeSlotId = regenerateTargetId

    try {
      const encodedAttachments = await Promise.all(files.map(encodeAttachment))

      await streamChatExecution(
        {
          prompt: promptText,
          mode,
          selected_model_id: mode === 'manual' ? selectedModelId || null : null,
          preferred_stone: useAllStones ? null : (selectedStone?.id ?? null),
          use_all_stones: useAllStones,
          conversation_id: activeConversationId,
          replace_assistant_message_id: regenerateTargetId,
          client_request_id: clientRequestId,
          persist_conversation: true,
          history: historyPayload,
          attachments: encodedAttachments,
        },
        {
          signal: controller.signal,
          onEvent: (event) => {
            activeExecutionIdRef.current = event.execution_id
            const nextTelemetry = mapBackendTelemetry(event.telemetry)
            setTelemetry(nextTelemetry)

            if (nextTelemetry.conversationId) {
              setActiveConversationId((prev) => prev ?? nextTelemetry.conversationId ?? null)
            }

            const streamMsgId = `assistant-${event.execution_id}`
            const matchId = activeSlotId ?? streamMsgId

            if (event.type === 'chunk' && event.chunk) {
              accumulatedChunks += event.chunk
              setMessages((prev) => {
                const idx = prev.findIndex((m) => m.id === matchId || m.id === streamMsgId)
                if (idx >= 0) {
                  const updated = [...prev]
                  updated[idx] = {
                    ...updated[idx],
                    id: streamMsgId,
                    content: accumulatedChunks,
                    stonesUsed: nextTelemetry.activeStones,
                    modelId: nextTelemetry.selectedModelId,
                    modelName: nextTelemetry.selectedModelName,
                    provider: nextTelemetry.provider,
                    fallbackEvents: nextTelemetry.fallbackEvents,
                    isStreaming: true,
                    error: null,
                  }
                  return updated
                }
                return [
                  ...prev,
                  {
                    id: streamMsgId,
                    role: 'assistant',
                    content: accumulatedChunks,
                    createdAt: new Date().toISOString(),
                    stonesUsed: nextTelemetry.activeStones,
                    modelId: nextTelemetry.selectedModelId,
                    modelName: nextTelemetry.selectedModelName,
                    provider: nextTelemetry.provider,
                    fallbackEvents: nextTelemetry.fallbackEvents,
                    isStreaming: true,
                  },
                ]
              })
              activeSlotId = streamMsgId
            } else if (event.type === 'complete') {
              const finalContent = event.content ?? accumulatedChunks
              setMessages((prev) => {
                const idx = prev.findIndex((m) => m.id === matchId || m.id === streamMsgId)
                const finalized: ChatMessage = {
                  id: streamMsgId,
                  role: 'assistant',
                  content: finalContent,
                  createdAt: new Date().toISOString(),
                  stonesUsed: nextTelemetry.activeStones,
                  modelId: nextTelemetry.selectedModelId,
                  modelName: nextTelemetry.selectedModelName,
                  provider: nextTelemetry.provider,
                  parallelModels: nextTelemetry.parallelModels,
                  fallbackEvents: nextTelemetry.fallbackEvents,
                  isStreaming: false,
                  error: null,
                }
                if (idx >= 0) {
                  const updated = [...prev]
                  updated[idx] = finalized
                  return updated
                }
                return [...prev, finalized]
              })
              activeSlotId = streamMsgId
            } else if (event.type === 'error') {
              const partialContent = event.content ?? accumulatedChunks
              setMessages((prev) => {
                const idx = prev.findIndex((m) => m.id === matchId || m.id === streamMsgId)
                const errMessage: ChatMessage = {
                  id: streamMsgId,
                  role: 'assistant',
                  content: partialContent,
                  createdAt: new Date().toISOString(),
                  stonesUsed: nextTelemetry.activeStones,
                  modelId: nextTelemetry.selectedModelId,
                  modelName: nextTelemetry.selectedModelName,
                  provider: nextTelemetry.provider,
                  fallbackEvents: nextTelemetry.fallbackEvents,
                  isStreaming: false,
                  error: event.error ?? nextTelemetry.statusMessage,
                }
                if (idx >= 0) {
                  const updated = [...prev]
                  updated[idx] = errMessage
                  return updated
                }
                return [...prev, errMessage]
              })
              activeSlotId = streamMsgId
            }
          },
        },
      )
      void loadConversationsList(historySearch)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      const message = err instanceof Error ? err.message : 'Orchestration request failed.'
      setTelemetry({
        stage: 'failed',
        conversationId: activeConversationId,
        activeStones: selectedStone ? [selectedStone.id] : [],
        fallbackEvents: [],
        statusMessage: message,
      })
      setMessages((prev) => {
        const idx = activeSlotId ? prev.findIndex((m) => m.id === activeSlotId) : -1
        const fallbackErr: ChatMessage = {
          id: activeSlotId ?? `assistant-err-${Date.now()}`,
          role: 'assistant',
          content: accumulatedChunks,
          createdAt: new Date().toISOString(),
          isStreaming: false,
          error: message,
        }
        if (idx >= 0) {
          const updated = [...prev]
          updated[idx] = fallbackErr
          return updated
        }
        return [...prev, fallbackErr]
      })
    } finally {
      activeExecutionIdRef.current = null
      isSubmittingRef.current = false
    }
  }

  const handleSelectConversation = async (conversationId: string) => {
    handleStopExecution()
    try {
      const detail = await fetchConversation(conversationId)
      setActiveConversationId(detail.id)
      setSelectedModelId(detail.selected_model_id ?? '')
      if (detail.mode === 'auto' || detail.mode === 'manual') {
        setMode(detail.mode)
      }
      setMessages(
        detail.messages.map((m) => {
          const meta = m.execution_meta ?? {}
          return {
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.created_at,
            attachments: m.attachments.map((att, idx) => ({
              id: `${m.id}-att-${idx}`,
              name: att.name,
              size: att.size_bytes,
              type: att.content_type,
            })),
            stonesUsed: m.stones,
            modelId: m.actual_model ?? m.selected_model,
            modelName:
              typeof meta.model_name === 'string'
                ? meta.model_name
                : m.actual_model ?? m.selected_model,
            provider: m.provider,
            parallelModels: Array.isArray(meta.parallel_models)
              ? (meta.parallel_models as string[])
              : undefined,
            fallbackEvents: Array.isArray(meta.fallback_events)
              ? (meta.fallback_events as FallbackEvent[])
              : undefined,
            error: typeof meta.error === 'string' ? meta.error : null,
          }
        }),
      )
      setTelemetry(INITIAL_TELEMETRY)
      setHistoryOpen(false)
    } catch (err) {
      setConversationsError(
        err instanceof Error ? err.message : 'Unable to open conversation',
      )
    }
  }

  const handleModeChange = (nextMode: ExecutionMode) => {
    setMode(nextMode)
    if (nextMode === 'manual') {
      setUseAllStones(false)
    }
  }

  const handleNewConversation = () => {
    handleStopExecution()
    setActiveConversationId(null)
    setMessages([])
    setTelemetry(INITIAL_TELEMETRY)
    setSelectedStone(null)
    setHistoryOpen(false)
  }

  const handleAuthenticated = (_token: string, user: AuthUser) => {
    setAuthUser(user)
    setAuthChecking(false)
    setActiveConversationId(null)
    setMessages([])
    setTelemetry(INITIAL_TELEMETRY)
    setSelectedStone(null)
    setHistorySearch('')
    setConversations([])
    setHistoryOpen(false)
  }

  const handleLogout = () => {
    handleStopExecution()
    setAuthToken(null)
    setAuthUser(null)
    setActiveConversationId(null)
    setMessages([])
    setTelemetry(INITIAL_TELEMETRY)
    setSelectedStone(null)
    setHistorySearch('')
    setConversations([])
    setHistoryOpen(false)
    setSettingsOpen(false)
  }

  const handleRegenerate = (assistantMessageId: string) => {
    const idx = messages.findIndex((m) => m.id === assistantMessageId)
    if (idx <= 0) return
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        const priorHistory = messages
          .slice(0, i)
          .filter((m) => m.content && !m.error)
          .slice(-10)
          .map((m) => ({ role: m.role, content: m.content }))
        void runPromptPipeline(messages[i].content, [], {
          regenerateAssistantMessageId: assistantMessageId,
          historyOverride: priorHistory,
        })
        return
      }
    }
  }

  const hasConversation = messages.length > 0
  const chatRevision = messages
    .map((message) => `${message.id}:${message.content.length}:${message.isStreaming ? 1 : 0}`)
    .join('|')

  const cameraMode: AtelierCameraMode = assemblingStone
    ? 'assembling'
    : selectedStone
      ? 'inspect'
      : isExecuting || telemetry.stage === 'snap_success' || gauntletFocusView
        ? 'gauntlet'
        : 'collection'

  const handleAssembleStone = useCallback(
    (stoneId: StoneId) => {
      if (assembledStones.includes(stoneId) || assemblingStone) return
      setSelectedStone(null)
      setHoveredStone(null)
      setAssemblingStone(stoneId)
    },
    [assembledStones, assemblingStone],
  )

  const handleAssemblyComplete = useCallback((stoneId: StoneId) => {
    setAssembledStones((prev) => (prev.includes(stoneId) ? prev : [...prev, stoneId]))
    setAssemblingStone(null)
  }, [])

  useEffect(() => {
    if (!assemblingStone || isWebGLAvailable()) return
    const timer = window.setTimeout(() => {
      handleAssemblyComplete(assemblingStone)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [assemblingStone, handleAssemblyComplete])

  const handleStepStone = useCallback(
    (dir: -1 | 1) => {
      if (!selectedStone) return
      const curIdx = ATELIER_STONE_ORDER.indexOf(selectedStone.id)
      const nextIdx = (curIdx + dir + ATELIER_STONE_ORDER.length) % ATELIER_STONE_ORDER.length
      const nextId = ATELIER_STONE_ORDER[nextIdx]
      const found = stones.find((s) => s.id === nextId)
      if (found) setSelectedStone(found)
    },
    [selectedStone, stones],
  )

  const handleSnapComplete = useCallback(() => {
    setExecutionSceneDismissed(true)
  }, [])

  const handleActivateCompleteGauntlet = useCallback(() => {
    setGauntletFocusView(true)
    setSearchForceExpanded(true)
    window.setTimeout(() => {
      const inputEl = document.querySelector<HTMLTextAreaElement>(
        'textarea[placeholder*="Ask anything"]',
      )
      inputEl?.focus()
    }, 80)
  }, [])

  const isAtelierOverview = !hasConversation

  if (authChecking) {
    return (
      <div className="thanos-atmosphere flex min-h-dvh w-full items-center justify-center">
        <div className="rounded-2xl border border-[#C6A15B]/25 bg-[#0b0a0c]/85 px-6 py-4 text-xs tracking-wide text-[#F8EFE4]/75">
          Verifying vault session…
        </div>
      </div>
    )
  }

  if (!authUser) {
    return <LoginPage onAuthenticated={handleAuthenticated} />
  }

  return (
    <div
      className={`thanos-atmosphere relative flex flex-col overflow-x-hidden ${
        isAtelierOverview
          ? 'min-h-dvh overflow-y-auto lg:h-dvh lg:overflow-hidden'
          : 'h-dvh overflow-hidden'
      }`}
    >
      {/* Top Minimal Obsidian Atelier Navigation */}
      <header className="relative z-20 flex w-full shrink-0 items-center justify-between gap-2 px-3 py-2.5 sm:px-7 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open conversation history"
            className="glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#F8EFE4]/80 transition hover:border-[#C6A15B]/50 hover:text-[#F8EFE4]"
          >
            <History className="h-4 w-4" />
          </button>

          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <img
              src="/assets/logo-gauntlet.png"
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-8 w-8 shrink-0 rounded-lg object-contain drop-shadow-[0_0_14px_rgba(198,161,91,0.22)] sm:h-9 sm:w-9"
            />
            <div className="min-w-0 truncate">
              <span className="whitespace-nowrap font-serif-editorial text-sm font-medium tracking-[0.24em] text-[#F8EFE4] sm:tracking-[0.26em]">
                THANOS
              </span>
              <span className="hidden whitespace-nowrap text-[11px] text-[#F8EFE4]/55 lg:inline">
                {' '}
                · Harness Every Intelligence.
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Assembled Stones & Collection / Gauntlet toggle with tactile count bump */}
          <motion.button
            key={assembledStones.length}
            initial={assembledStones.length > 0 ? { scale: 0.93 } : false}
            animate={{ scale: [0.93, 1.05, 1] }}
            transition={{ duration: 0.38, ease: 'easeOut' }}
            type="button"
            onClick={() => {
              setSelectedStone(null)
              setGauntletFocusView((prev) => !prev)
            }}
            data-testid="atelier-assembly-pill"
            className="glass-pill inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] text-[#F8EFE4]/85 transition hover:border-[#C6A15B]/55 sm:gap-2 sm:px-3"
          >
            <Shield className="h-3.5 w-3.5 shrink-0 text-[#C6A15B]" />
            <span className="hidden font-mono-code text-[10px] tracking-[0.16em] text-[#C6A15B] sm:inline">
              {gauntletFocusView ? 'Collection' : 'Gauntlet'}
            </span>
            <span className="hidden text-[#F8EFE4]/35 sm:inline">·</span>
            <span className="font-mono-code text-[10px]">
              Assembly
            </span>
            <span className="sr-only">Assembled {assembledStones.length}/6</span>
          </motion.button>

          <div className="glass-pill hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] lg:flex">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                health?.status === 'ok'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                  : 'bg-[#C6A15B]'
              }`}
            />
            <span className="text-[#F8EFE4]/75">
              {health?.status === 'ok'
                ? `Engine Online · ${configuredProvidersCount}/3 Keys · ${models.length} Models`
                : 'Connecting Engine'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open provider settings"
            className="glass-pill inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-medium text-[#F8EFE4]/85 transition hover:border-[#C6A15B]/50 hover:text-[#F8EFE4] sm:px-3"
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0 text-[#C6A15B]" />
            <span className="hidden sm:inline">Providers</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title={`Signed in as ${authUser.username} — Sign out`}
            className="glass-pill inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-medium text-[#F8EFE4]/80 transition hover:border-[#C6A15B]/50 hover:text-[#F8EFE4] sm:px-3"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0 text-[#C6A15B]" />
            <span className="hidden font-mono-code text-[11px] md:inline">
              {authUser.username}
            </span>
          </button>
        </div>
      </header>

      {/* Main Cosmic Artifact Atelier Stage + Integrated Orchestration Workspace */}
      <main
        className={`relative z-10 flex w-full flex-1 flex-col items-center px-0 sm:px-0 lg:px-0 ${
          isAtelierOverview ? 'min-h-0 justify-between pb-2.5 sm:pb-3.5' : 'min-h-0 justify-start p-0'
        }`}
      >
        {isAtelierOverview ? (
          <>
            {!selectedStone && !inspectGauntletActive && (
              <div className="pointer-events-none shrink-0 px-2 text-center">
                <p className="font-mono-code text-[8px] uppercase tracking-[0.12em] text-[#C6A15B]/85 sm:text-[10px] sm:tracking-[0.3em]">
                  Cosmic Artifact Atelier · Select A Chamber To Enter
                </p>
                <h1 className="sr-only">Harness Every Intelligence.</h1>
              </div>
            )}

            {/* Unified 3D atelier: hero gauntlet above six stone chambers */}
            <section
              aria-label="Infinity Gauntlet Stage"
              className="flex w-full shrink-0 justify-center"
            >
              <GauntletStage
                stones={stones}
                telemetry={telemetry}
                assets={assetAvailability}
                compact={false}
                hoveredStone={hoveredStone}
                inspectedStone={selectedStone?.id ?? null}
                assembledStones={assembledStones}
                assemblingStone={assemblingStone}
                cameraMode={cameraMode}
                isMobile={isMobileLayout}
                gauntletFocusView={gauntletFocusView}
                stoneTrackRefs={stoneTrackRefs}
                onSelectStone={(clicked) =>
                  setSelectedStone((prev) => (prev?.id === clicked.id ? null : clicked))
                }
                onHoverStone={setHoveredStone}
                onAssemblyComplete={handleAssemblyComplete}
                onActivateCompleteGauntlet={handleActivateCompleteGauntlet}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            </section>

            {/* Six Long Vertical Stone Chambers (Spotlight + Live 3D Stone + 4 Specimen Rows) */}
            {!selectedStone && !assemblingStone && !inspectGauntletActive && (
              <div className="w-full min-h-0 shrink-0 pt-1 sm:shrink sm:flex-1">
                <StoneShowcase
                  stones={stones}
                  selectedStone={selectedStone}
                  channeledStones={telemetry.activeStones}
                  assembledStones={assembledStones}
                  stonesReady={assetAvailability.stonesReady}
                  models={models}
                  dimmed={isExecuting || assemblingStone != null}
                  hoveredStone={hoveredStone}
                  renderSharedCanvas={gauntletFocusView}
                  stoneTrackRefs={stoneTrackRefs}
                  onHoverStone={setHoveredStone}
                  onSelectStone={(clicked) =>
                    setSelectedStone((prev) => (prev?.id === clicked.id ? null : clicked))
                  }
                />
              </div>
            )}

            <ChatThread
              messages={messages}
              stones={stones}
              isExecuting={isExecuting}
              onRegenerate={handleRegenerate}
              onOpenSettings={() => setSettingsOpen(true)}
            />

            {!selectedStone && !inspectGauntletActive && (
              <div className="mt-2 w-full shrink-0 pb-1">
                <CommandSurface
                  mode={mode}
                  onModeChange={handleModeChange}
                  useAllStones={useAllStones}
                  onUseAllStonesChange={setUseAllStones}
                  models={models}
                  selectedModelId={selectedModelId}
                  onSelectedModelChange={setSelectedModelId}
                  selectedStone={selectedStone}
                  isExecuting={isExecuting}
                  embedded={false}
                  forceExpanded={searchForceExpanded}
                  onCollapseRequest={() => setSearchForceExpanded(false)}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onSubmitPrompt={runPromptPipeline}
                  onStopExecution={handleStopExecution}
                />
              </div>
            )}

            <StoneDetailPanel
              stone={selectedStone}
              models={models}
              assembledStones={assembledStones}
              assemblingStone={assemblingStone}
              onAssembleStone={handleAssembleStone}
              onPrev={() => handleStepStone(-1)}
              onNext={() => handleStepStone(1)}
              onOpenSettings={() => setSettingsOpen(true)}
              onClose={() => setSelectedStone(null)}
            />
          </>
        ) : (
          <ChatWorkbench
            stones={stones}
            selectedStone={selectedStone}
            channeledStones={telemetry.activeStones}
            assembledStones={assembledStones}
            stonesReady={assetAvailability.stonesReady}
            models={models}
            hoveredStone={hoveredStone}
            stoneTrackRefs={stoneTrackRefs}
            telemetry={telemetry}
            assets={assetAvailability}
            onHoverStone={setHoveredStone}
            onSelectStone={(clicked) =>
              setSelectedStone((prev) => (prev?.id === clicked.id ? null : clicked))
            }
            stage={
              showExecutionScene ? (
                <GauntletStage
                  stones={stones}
                  telemetry={telemetry}
                  assets={assetAvailability}
                  compact={false}
                  hoveredStone={hoveredStone}
                  inspectedStone={selectedStone?.id ?? null}
                  assembledStones={assembledStones}
                  assemblingStone={assemblingStone}
                  cameraMode="execution"
                  isMobile={isMobileLayout}
                  gauntletFocusView={gauntletFocusView}
                  stoneTrackRefs={stoneTrackRefs}
                  onSelectStone={(clicked) =>
                    setSelectedStone((prev) => (prev?.id === clicked.id ? null : clicked))
                  }
                  onHoverStone={setHoveredStone}
                  onAssemblyComplete={handleAssemblyComplete}
                  onActivateCompleteGauntlet={handleActivateCompleteGauntlet}
                  onSnapComplete={handleSnapComplete}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              ) : undefined
            }
            showExecution={showExecutionScene}
            isComplete={isSnapSuccess}
            chatRevision={chatRevision}
            onReturnToChat={() => setExecutionSceneDismissed(true)}
            onStopExecution={handleStopExecution}
            chat={
              <ChatThread
                messages={messages}
                stones={stones}
                isExecuting={isExecuting}
                onRegenerate={handleRegenerate}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            }
            command={
              <CommandSurface
                mode={mode}
                onModeChange={handleModeChange}
                useAllStones={useAllStones}
                onUseAllStonesChange={setUseAllStones}
                models={models}
                selectedModelId={selectedModelId}
                onSelectedModelChange={setSelectedModelId}
                selectedStone={selectedStone}
                isExecuting={isExecuting}
                embedded
                forceExpanded={hasConversation || searchForceExpanded}
                onCollapseRequest={() => setSearchForceExpanded(false)}
                onOpenSettings={() => setSettingsOpen(true)}
                onSubmitPrompt={runPromptPipeline}
                onStopExecution={handleStopExecution}
              />
            }
            detail={
              selectedStone ? (
                <StoneDetailPanel
                  stone={selectedStone}
                  models={models}
                  assembledStones={assembledStones}
                  assemblingStone={assemblingStone}
                  onAssembleStone={handleAssembleStone}
                  onPrev={() => handleStepStone(-1)}
                  onNext={() => handleStepStone(1)}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onClose={() => setSelectedStone(null)}
                />
              ) : null
            }
            isExecuting={isExecuting}
          />
        )}
      </main>

      <HistorySidebar
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        loading={conversationsLoading}
        error={conversationsError}
        searchQuery={historySearch}
        onSearchChange={setHistorySearch}
        onRetryLoad={() => void loadConversationsList(historySearch)}
        onSelectConversation={(id) => void handleSelectConversation(id)}
        onRenameConversation={async (id, title) => {
          await renameConversation(id, title)
          await loadConversationsList(historySearch)
        }}
        onDeleteConversation={async (id) => {
          await deleteConversation(id)
          if (activeConversationId === id) {
            handleNewConversation()
          }
          await loadConversationsList(historySearch)
        }}
        onNewConversation={handleNewConversation}
        currentUsername={authUser.username}
        onLogout={handleLogout}
      />

      {settingsOpen && (
        <Suspense fallback={null}>
          <ProviderDrawer
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            providers={providers}
            encryptionConfigured={encryptionConfigured}
            models={models}
            stones={stones}
            healthDetails={healthDetails}
            backendError={backendError}
            onRefresh={refreshData}
          />
        </Suspense>
      )}
    </div>
  )
}

export default App
