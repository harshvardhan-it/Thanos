import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
  createModel,
  deleteModel,
  fetchProviderCatalog,
  testProvider,
  triggerHealthCheck,
  updateModel,
  updateProvider,
} from '../lib/api'
import type {
  ConnectivityStatus,
  DiscoveredModel,
  HealthDetailsResponse,
  InfinityStone,
  ModelEntry,
  ProviderId,
  ProviderPublicView,
  ProviderTestResponse,
  RoleType,
  StoneId,
} from '../types/thanos'
import { useModalDialog } from './useModalDialog'
import { modelDisplayName } from '../lib/modelName'
import { usePrefersReducedMotion } from '../three/capabilities'

interface ProviderDrawerProps {
  open: boolean
  onClose: () => void
  providers: ProviderPublicView[]
  encryptionConfigured: boolean
  models: ModelEntry[]
  stones: InfinityStone[]
  healthDetails?: HealthDetailsResponse | null
  backendError: string | null
  onRefresh: () => Promise<void>
}

const STATUS_STYLES: Record<ConnectivityStatus, { label: string; classes: string }> = {
  connected: {
    label: 'Connected',
    classes: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300',
  },
  configured: {
    label: 'Configured',
    classes: 'border-sky-500/35 bg-sky-500/12 text-sky-300',
  },
  awaiting_key: {
    label: 'Awaiting Key',
    classes: 'border-amber-500/35 bg-amber-500/12 text-amber-300',
  },
  invalid_credentials: {
    label: 'Invalid Credentials',
    classes: 'border-red-500/40 bg-red-500/15 text-red-300',
  },
  rate_limited: {
    label: 'Rate Limited',
    classes: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
  },
  unavailable: {
    label: 'Unavailable',
    classes: 'border-rose-500/35 bg-rose-500/12 text-rose-300',
  },
}

export function ProviderDrawer({
  open,
  onClose,
  providers,
  encryptionConfigured,
  models,
  stones,
  healthDetails,
  backendError,
  onRefresh,
}: ProviderDrawerProps) {
  const [tab, setTab] = useState<'providers' | 'models' | 'health'>('providers')
  const [checkingHealth, setCheckingHealth] = useState(false)
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({})
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({})
  const [busyProvider, setBusyProvider] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResponse>>({})
  const [catalogModels, setCatalogModels] = useState<Record<string, DiscoveredModel[]>>({})
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)

  // Model Registry form state
  const [modelId, setModelId] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [modelProvider, setModelProvider] = useState<ProviderId>('openrouter')
  const [modelRole, setModelRole] = useState<RoleType>('primary')
  const [modelPriority, setModelPriority] = useState(10)
  const [modelContext, setModelContext] = useState('')
  const [selectedCaps, setSelectedCaps] = useState<StoneId[]>(['mind'])
  const [supportsVision, setSupportsVision] = useState(false)
  const [submittingModel, setSubmittingModel] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  const reducedMotion = usePrefersReducedMotion()
  useModalDialog(drawerRef, open, onClose)

  const handleSaveProvider = async (provider: ProviderPublicView) => {
    setActionError(null)
    setActionNotice(null)
    setBusyProvider(provider.provider)
    try {
      const apiKey = keyDrafts[provider.provider]?.trim()
      const baseUrl = urlDrafts[provider.provider]?.trim()
      await updateProvider(provider.provider, {
        api_key: apiKey || undefined,
        base_url: baseUrl || undefined,
      })
      setKeyDrafts((prev) => ({ ...prev, [provider.provider]: '' }))
      setActionNotice(`${provider.display_name} settings updated. Run Test Connection to verify.`)
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update provider')
    } finally {
      setBusyProvider(null)
    }
  }

  const handleToggleProvider = async (provider: ProviderPublicView) => {
    setActionError(null)
    setBusyProvider(provider.provider)
    try {
      await updateProvider(provider.provider, { enabled: !provider.enabled })
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to toggle provider')
    } finally {
      setBusyProvider(null)
    }
  }

  const handleClearKey = async (provider: ProviderPublicView) => {
    setActionError(null)
    setBusyProvider(provider.provider)
    try {
      await updateProvider(provider.provider, { clear_stored_key: true })
      setActionNotice(`Cleared stored key for ${provider.display_name}.`)
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to clear stored key')
    } finally {
      setBusyProvider(null)
    }
  }

  const handleTestProvider = async (provider: ProviderPublicView) => {
    setActionError(null)
    setActionNotice(null)
    setBusyProvider(provider.provider)
    try {
      const result = await testProvider(provider.provider)
      setTestResults((prev) => ({ ...prev, [provider.provider]: result }))
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Connection test failed')
    } finally {
      setBusyProvider(null)
    }
  }

  const handleLoadCatalog = async (provider: ProviderPublicView) => {
    setActionError(null)
    setBusyProvider(provider.provider)
    try {
      const list = await fetchProviderCatalog(provider.provider)
      setCatalogModels((prev) => ({ ...prev, [provider.provider]: list.slice(0, 25) }))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load catalog')
    } finally {
      setBusyProvider(null)
    }
  }

  const handlePrefillFromCatalog = (item: DiscoveredModel) => {
    setModelId(item.model_id)
    setDisplayName(item.display_name)
    setModelProvider(item.provider)
    setModelContext(item.context_window ? String(item.context_window) : '')
    setSupportsVision(item.input_modalities.includes('image'))
    setTab('models')
  }

  const toggleCap = (id: StoneId) => {
    setSelectedCaps((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const handleCreateModel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!modelId.trim() || !displayName.trim() || selectedCaps.length === 0) return
    setActionError(null)
    setActionNotice(null)
    setSubmittingModel(true)
    try {
      await createModel({
        model_id: modelId.trim(),
        display_name: displayName.trim(),
        provider: modelProvider,
        capabilities: selectedCaps,
        context_window: modelContext.trim() ? Number(modelContext) : null,
        input_modalities: supportsVision ? ['text', 'image'] : ['text'],
        output_modalities: ['text'],
        role_type: modelRole,
        priority: modelPriority,
        is_enabled: true,
      })
      setModelId('')
      setDisplayName('')
      setModelContext('')
      setActionNotice('Model registered in SQLite Model Registry.')
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to register model')
    } finally {
      setSubmittingModel(false)
    }
  }

  const handleToggleModelEnabled = async (m: ModelEntry) => {
    setActionError(null)
    try {
      await updateModel(m.model_id, { is_enabled: !m.is_enabled })
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update model')
    }
  }

  const handleToggleModelRole = async (m: ModelEntry) => {
    setActionError(null)
    try {
      await updateModel(m.model_id, {
        role_type: m.role_type === 'primary' ? 'standby' : 'primary',
      })
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to change model role')
    }
  }

  const handleToggleModelStone = async (m: ModelEntry, stoneId: StoneId) => {
    setActionError(null)
    const nextCaps = m.capabilities.includes(stoneId)
      ? m.capabilities.filter((c) => c !== stoneId)
      : [...m.capabilities, stoneId]
    try {
      await updateModel(m.model_id, { capabilities: nextCaps })
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update Stone mapping')
    }
  }

  const handlePriorityChange = async (m: ModelEntry, delta: number) => {
    setActionError(null)
    const nextPriority = Math.max(1, m.priority + delta)
    try {
      await updateModel(m.model_id, { priority: nextPriority })
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update priority')
    }
  }

  const handleDeleteModel = async (m: ModelEntry) => {
    setActionError(null)
    try {
      await deleteModel(m.model_id)
      await onRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete model')
    }
  }

  const handleManualHealthCheck = async () => {
    setActionError(null)
    setCheckingHealth(true)
    try {
      await triggerHealthCheck()
      await onRefresh()
      setActionNotice('Lightweight provider health check complete.')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Health check failed')
    } finally {
      setCheckingHealth(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={reducedMotion ? { duration: 0 } : undefined}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-[#0b0a0c]/70 backdrop-blur-sm"
          />
          <motion.aside
            ref={drawerRef}
            initial={reducedMotion ? false : { x: '100%' }}
            animate={{ x: 0 }}
            exit={reducedMotion ? undefined : { x: '100%' }}
            transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 32 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="provider-drawer-title"
            className="fixed right-0 top-0 z-50 flex h-full w-full max-w-xl flex-col overflow-x-hidden border-l border-white/10 bg-[#0b0a0c] p-4 shadow-2xl sm:p-6"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-4">
              <div className="min-w-0">
                <h2 id="provider-drawer-title" className="font-display text-lg font-semibold text-white">
                  Providers &amp; Model Registry
                </h2>
                <p className="text-xs text-neutral-400">
                  Keys stay encrypted at rest on the backend · Never exposed to frontend
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-white/5 hover:text-white sm:h-9 sm:w-9"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Tabs */}
            <div
              role="tablist"
              aria-label="Provider settings sections"
              className="mt-4 grid grid-cols-3 gap-1.5 border-b border-white/8 pb-3 sm:flex sm:gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'providers'}
                onClick={() => setTab('providers')}
                className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-[11px] font-medium transition sm:px-3.5 sm:text-xs ${
                  tab === 'providers'
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                }`}
              >
                Providers ({providers.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'models'}
                onClick={() => setTab('models')}
                className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-[11px] font-medium transition sm:px-3.5 sm:text-xs ${
                  tab === 'models'
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                }`}
              >
                Registry ({models.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'health'}
                onClick={() => setTab('health')}
                className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-[11px] font-medium transition sm:px-3.5 sm:text-xs ${
                  tab === 'health'
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                }`}
              >
                Health Monitor
              </button>
            </div>

            <div className="mt-4 flex-1 space-y-4 overflow-y-auto overflow-x-hidden pr-1">
              {backendError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                  <div className="flex items-center gap-2 font-medium">
                    <ShieldAlert className="h-4 w-4 text-red-400" />
                    Backend Unreachable
                  </div>
                  <p className="mt-1 text-red-300/80">{backendError}</p>
                </div>
              )}

              {actionError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {actionError}
                </div>
              )}

              {actionNotice && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                  {actionNotice}
                </div>
              )}

              {tab === 'health' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#12141a]/90 p-4">
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Lightweight Health Monitor
                      </p>
                      <p className="text-[11px] text-neutral-400">
                        Probes metadata endpoints only — zero inference quota consumed
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={checkingHealth}
                      onClick={handleManualHealthCheck}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/15 px-3 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-400/25 disabled:opacity-50"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      {checkingHealth ? 'Checking…' : 'Check Now'}
                    </button>
                  </div>

                  {healthDetails?.providers.map((ph) => (
                    <div
                      key={ph.provider}
                      className="rounded-xl border border-white/8 bg-[#0b0a0c]/35 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-white">{ph.display_name}</span>
                        <span className="text-[11px] text-neutral-300">
                          {ph.status}
                          {ph.rate_limited ? ' · rate limited' : ''}
                          {ph.last_latency_ms != null
                            ? ` · ${Math.round(ph.last_latency_ms)}ms`
                            : ''}
                        </span>
                      </div>
                      {ph.last_success_at && (
                        <p className="mt-1 text-[10px] text-emerald-300/80">
                          Last success: {new Date(ph.last_success_at).toLocaleString()}
                        </p>
                      )}
                      {ph.last_failure_at && (
                        <p className="mt-0.5 text-[10px] text-red-300/80">
                          Last failure: {new Date(ph.last_failure_at).toLocaleString()}
                        </p>
                      )}
                    </div>
                  ))}

                  {healthDetails && healthDetails.models.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                        Model Circuit Breakers
                      </p>
                      {healthDetails.models.map((mh) => (
                        <div
                          key={mh.model_id}
                          className="rounded-xl border border-white/8 bg-[#0b0a0c]/35 p-3 text-[11px]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-neutral-100">{modelDisplayName(mh.display_name)}</span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${
                                mh.circuit_state === 'open'
                                  ? 'border-red-500/40 bg-red-500/15 text-red-300'
                                  : mh.circuit_state === 'half_open'
                                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              }`}
                            >
                              circuit: {mh.circuit_state} · {mh.status}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono-code text-[10px] text-neutral-500">
                            {mh.model_id} · failures: {mh.consecutive_failures}
                            {mh.last_latency_ms != null
                              ? ` · ${Math.round(mh.last_latency_ms)}ms`
                              : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : tab === 'providers' ? (
                <>
                  <div
                    className={`rounded-xl border p-3.5 text-xs ${
                      encryptionConfigured
                        ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-200'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      {encryptionConfigured ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                      )}
                      {encryptionConfigured
                        ? 'AES-256-GCM Key Encryption Active'
                        : 'THANOS_SECRET_KEY Not Set'}
                    </div>
                    <p className="mt-1 text-[11px] opacity-85">
                      {encryptionConfigured
                        ? 'API keys entered here are encrypted before saving to SQLite.'
                        : 'Set a 16+ character THANOS_SECRET_KEY in .env to save UI-entered keys in SQLite, or configure provider keys directly in .env.'}
                    </p>
                  </div>

                  {providers.map((p) => {
                    const style = STATUS_STYLES[p.status] ?? STATUS_STYLES.awaiting_key
                    const testResult = testResults[p.provider]
                    const catalog = catalogModels[p.provider]
                    const isBusy = busyProvider === p.provider

                    return (
                      <div
                        key={p.provider}
                        className="rounded-xl border border-white/10 bg-[#12141a]/90 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-white">
                                {p.display_name}
                              </h3>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${style.classes}`}
                              >
                                {p.status === 'connected' ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <KeyRound className="h-3 w-3" />
                                )}
                                {style.label}
                              </span>
                            </div>
                            <p className="mt-0.5 flex items-center gap-1.5 font-mono-code text-[10.5px] text-neutral-400">
                              {p.configured ? (
                                <>
                                  <span className="shrink-0">Key:</span>
                                  <span className="min-w-0 max-w-[140px] truncate" title={p.masked_key ?? undefined}>
                                    {p.masked_key}
                                  </span>
                                  <span className="shrink-0 whitespace-nowrap">({p.key_source})</span>
                                </>
                              ) : (
                                'No API key configured'
                              )}
                            </p>
                          </div>

                          <button
                            type="button"
                            aria-pressed={p.enabled}
                            onClick={() => handleToggleProvider(p)}
                            disabled={isBusy}
                            className={`min-h-9 shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              p.enabled
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border-white/10 bg-white/5 text-neutral-400'
                            }`}
                          >
                            {p.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                          <input
                            type="password"
                            autoComplete="off"
                            value={keyDrafts[p.provider] ?? ''}
                            onChange={(e) =>
                              setKeyDrafts((prev) => ({
                                ...prev,
                                [p.provider]: e.target.value,
                              }))
                            }
                            placeholder={
                              p.configured ? 'Enter new key to rotate…' : 'Paste API key…'
                            }
                            aria-label={`${p.display_name} API key`}
                            className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-amber-400/40 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={urlDrafts[p.provider] ?? p.base_url}
                            onChange={(e) =>
                              setUrlDrafts((prev) => ({
                                ...prev,
                                [p.provider]: e.target.value,
                              }))
                            }
                            aria-label={`${p.display_name} base URL`}
                            className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-3 py-1.5 font-mono-code text-[11px] text-neutral-300 focus:border-amber-400/40 focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSaveProvider(p)}
                            className="rounded-lg border border-amber-400/30 bg-amber-400/15 px-3 py-1.5 text-[11px] font-medium text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-50"
                          >
                            Save Config
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTestProvider(p)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:bg-white/10 disabled:opacity-50"
                          >
                            <Activity className="h-3.5 w-3.5 text-sky-400" />
                            Test Connection
                          </button>
                          {p.configured && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleLoadCatalog(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0b0a0c]/30 px-2.5 py-1.5 text-[11px] text-neutral-300 transition hover:bg-white/10"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Catalog
                            </button>
                          )}
                          {p.key_source === 'database' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleClearKey(p)}
                              className="ml-auto text-[11px] text-neutral-400 hover:text-red-300"
                            >
                              Clear Stored Key
                            </button>
                          )}
                        </div>

                        {(testResult?.message || p.last_message) && (
                          <p className="text-[11px] text-neutral-400">
                            {testResult
                              ? `${testResult.message}${
                                  testResult.latency_ms
                                    ? ` (${Math.round(testResult.latency_ms)}ms)`
                                    : ''
                                }`
                              : p.last_message}
                          </p>
                        )}

                        {catalog && catalog.length > 0 && (
                          <div className="rounded-lg border border-white/8 bg-[#0b0a0c]/40 p-2.5">
                            <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                              Verified Models (Click to Register)
                            </p>
                            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                              {catalog.map((item) => (
                                <button
                                  key={item.model_id}
                                  type="button"
                                  onClick={() => handlePrefillFromCatalog(item)}
                                  className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-neutral-200 hover:border-amber-400/40 hover:text-white"
                                >
                                  + {item.model_id}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </>
              ) : (
                <>
                  {/* Register New Model Form */}
                  <form
                    onSubmit={handleCreateModel}
                    className="space-y-3 rounded-xl border border-white/10 bg-[#121015]/90 p-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F8EFE4]">
                      <Plus className="h-4 w-4 text-[#C6A15B]" />
                      Register Model to Stones
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        value={modelId}
                        onChange={(e) => setModelId(e.target.value)}
                        placeholder="Model ID (e.g. vendor/model-name)"
                        aria-label="Model ID"
                        className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Display Name"
                        aria-label="Display Name"
                        className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none"
                      />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4">
                      <label className="flex flex-col gap-1 text-[10px] text-neutral-400">
                        Provider
                        <select
                          value={modelProvider}
                          onChange={(e) => setModelProvider(e.target.value as ProviderId)}
                          aria-label="Model Provider"
                          className="rounded-lg border border-white/10 bg-[#0b0a0c]/60 px-2.5 py-1.5 text-xs text-white focus:border-[#C6A15B]/50 focus:outline-none"
                        >
                          <option value="openrouter">OpenRouter</option>
                          <option value="nvidia_nim">NVIDIA NIM</option>
                          <option value="huggingface">Hugging Face</option>
                        </select>
                      </label>

                      <label className="flex flex-col gap-1 text-[10px] text-neutral-400">
                        Role
                        <select
                          value={modelRole}
                          onChange={(e) => setModelRole(e.target.value as RoleType)}
                          aria-label="Model Role"
                          className="rounded-lg border border-white/10 bg-[#0b0a0c]/60 px-2.5 py-1.5 text-xs text-white focus:border-[#C6A15B]/50 focus:outline-none"
                        >
                          <option value="primary">Primary</option>
                          <option value="standby">Standby</option>
                        </select>
                      </label>

                      <label className="flex flex-col gap-1 text-[10px] text-neutral-400">
                        Priority
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          value={modelPriority}
                          onChange={(e) => setModelPriority(Number(e.target.value) || 100)}
                          placeholder="Priority"
                          aria-label="Priority"
                          className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-2.5 py-1.5 text-xs text-white focus:border-[#C6A15B]/50 focus:outline-none"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-[10px] text-neutral-400">
                        Context
                        <input
                          type="number"
                          min={1}
                          value={modelContext}
                          onChange={(e) => setModelContext(e.target.value)}
                          placeholder="Context (opt.)"
                          aria-label="Context Window"
                          className="rounded-lg border border-white/10 bg-[#0b0a0c]/40 px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-[#C6A15B]/50 focus:outline-none"
                        />
                      </label>
                    </div>

                    <div>
                      <p className="mb-1.5 text-[11px] text-neutral-400">
                        Assign Infinity Stones (Capabilities):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {stones.map((stone) => {
                          const active = selectedCaps.includes(stone.id)
                          return (
                            <button
                              key={stone.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => toggleCap(stone.id)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
                                active
                                  ? 'border-white/30 bg-white/12 text-white'
                                  : 'border-white/10 bg-[#0b0a0c]/30 text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: stone.hex_color }}
                              />
                              {stone.id}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[11px] text-neutral-300">
                        <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
                          <input
                            type="checkbox"
                            checked={supportsVision}
                            onChange={(e) => setSupportsVision(e.target.checked)}
                            className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-white/25 bg-[#0b0a0c] transition checked:border-[#C6A15B] checked:bg-[#C6A15B]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A15B]/60"
                          />
                          {supportsVision && (
                            <CheckCircle2 className="pointer-events-none absolute h-3 w-3 text-[#C6A15B]" />
                          )}
                        </span>
                        Supports image input (Space Stone)
                      </label>

                      <button
                        type="submit"
                        disabled={
                          submittingModel ||
                          selectedCaps.length === 0 ||
                          !modelId.trim() ||
                          !displayName.trim()
                        }
                        className="min-h-9 rounded-lg border border-[#C6A15B]/45 bg-[#C6A15B]/15 px-3.5 py-1.5 text-xs font-medium text-[#F8EFE4] transition hover:bg-[#C6A15B]/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Add Model
                      </button>
                    </div>
                  </form>

                  {/* Registered Models List */}
                  <div className="space-y-2.5">
                    {models.length === 0 ? (
                      <div className="rounded-xl border border-white/8 bg-[#0b0a0c]/30 p-5 text-center text-xs text-neutral-400">
                        No models registered yet. Add a model above or import one from a
                        connected provider catalog.
                      </div>
                    ) : (
                      models.map((m) => (
                        <div
                          key={m.model_id}
                          className="space-y-2.5 rounded-xl border border-white/10 bg-[#121015]/85 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Cpu className="h-3.5 w-3.5 text-[#C6A15B]" />
                                <span className="text-xs font-semibold text-white">
                                  {modelDisplayName(m.display_name)}
                                </span>
                                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-neutral-300">
                                  {m.provider}
                                </span>
                                <button
                                  type="button"
                                  aria-pressed={m.role_type === 'primary'}
                                  onClick={() => handleToggleModelRole(m)}
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                    m.role_type === 'primary'
                                      ? 'border-[#C6A15B]/45 bg-[#C6A15B]/15 text-[#F8EFE4]'
                                      : 'border-white/10 bg-[#0b0a0c]/40 text-neutral-400'
                                  }`}
                                >
                                  {m.role_type}
                                </button>
                              </div>
                              <p className="mt-0.5 font-mono-code text-[10px] text-neutral-400">
                                <span>{m.model_id}</span>
                                {m.context_window ? (
                                  <span className="whitespace-nowrap">{` · ${m.context_window.toLocaleString()} ctx`}</span>
                                ) : null}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-pressed={m.is_enabled}
                                onClick={() => handleToggleModelEnabled(m)}
                                className={`rounded-md border px-2 py-0.5 text-[10px] ${
                                  m.is_enabled
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                    : 'border-white/10 bg-white/5 text-neutral-500'
                                }`}
                              >
                                {m.is_enabled ? 'Enabled' : 'Disabled'}
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${modelDisplayName(m.display_name)}`}
                                onClick={() => handleDeleteModel(m)}
                                className="rounded-md p-1 text-neutral-500 hover:bg-red-500/10 hover:text-red-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              {stones.map((stone) => {
                                const assigned = m.capabilities.includes(stone.id)
                                return (
                                  <button
                                    key={stone.id}
                                    type="button"
                                    aria-pressed={assigned}
                                    onClick={() => handleToggleModelStone(m, stone.id)}
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition ${
                                      assigned
                                        ? 'border-white/25 bg-white/10 text-white'
                                        : 'border-white/6 bg-[#0b0a0c]/25 text-neutral-500'
                                    }`}
                                  >
                                    <span
                                      className="h-1.5 w-1.5 rounded-full"
                                      style={{ backgroundColor: stone.hex_color }}
                                    />
                                    {stone.id}
                                  </button>
                                )
                              })}
                            </div>

                            <div className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                              <span>Priority:</span>
                              <button
                                type="button"
                                aria-label={`Decrease priority for ${modelDisplayName(m.display_name)}`}
                                onClick={() => handlePriorityChange(m, -5)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded border border-white/15 hover:bg-white/10 sm:h-7 sm:w-7"
                              >
                                -
                              </button>
                              <span className="min-w-[2.2ch] text-center font-mono-code text-neutral-200">{m.priority}</span>
                              <button
                                type="button"
                                aria-label={`Increase priority for ${modelDisplayName(m.display_name)}`}
                                onClick={() => handlePriorityChange(m, 5)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded border border-white/15 hover:bg-white/10 sm:h-7 sm:w-7"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}
