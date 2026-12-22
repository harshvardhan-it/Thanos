import type {
  AuthTokenResponse,
  AuthUser,
  ChatExecuteRequest,
  ConversationDetail,
  ConversationSummary,
  DiscoveredModel,
  ExecutionEvent,
  ExecutionTelemetry,
  HealthDetailsResponse,
  InfinityStone,
  ModelCreatePayload,
  ModelEntry,
  ProviderId,
  ProviderListResponse,
  ProviderPublicView,
  ProviderTestResponse,
  SystemHealth,
} from '../types/thanos'

const API_BASE = import.meta.env.VITE_API_BASE_URL || ''
const AUTH_TOKEN_STORAGE_KEY = 'thanos_auth_token'
let cachedAuthToken: string | null = null

export function getAuthToken(): string | null {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)?.trim()
      if (stored) {
        cachedAuthToken = stored
        return stored
      }
      return cachedAuthToken
    } catch {
      return cachedAuthToken
    }
  }
  return cachedAuthToken
}

export function setAuthToken(token: string | null): void {
  const cleaned = token?.trim() || null
  cachedAuthToken = cleaned
  if (typeof window !== 'undefined') {
    try {
      if (cleaned) {
        window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, cleaned)
      } else {
        window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
      }
    } catch {
      // Ignore storage write errors in constrained environments
    }
  }
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
    ...init,
  })
  if (!response.ok) {
    let detail = response.statusText
    try {
      const body = (await response.json()) as { detail?: string }
      if (body?.detail) detail = body.detail
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail || `Request failed (${response.status})`)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

export function registerUser(
  username: string,
  password: string,
): Promise<AuthTokenResponse> {
  return requestJson<AuthTokenResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
}

export function loginUser(
  username: string,
  password: string,
): Promise<AuthTokenResponse> {
  return requestJson<AuthTokenResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
}

export function fetchCurrentUser(): Promise<AuthUser> {
  return requestJson<AuthUser>('/api/auth/me')
}

export function fetchSystemHealth(): Promise<SystemHealth> {
  return requestJson<SystemHealth>('/api/health')
}

export function fetchStones(): Promise<InfinityStone[]> {
  return requestJson<InfinityStone[]>('/api/stones')
}

export function fetchProviders(): Promise<ProviderListResponse> {
  return requestJson<ProviderListResponse>('/api/providers')
}

export function updateProvider(
  provider: ProviderId,
  payload: {
    enabled?: boolean
    base_url?: string
    api_key?: string
    clear_stored_key?: boolean
  },
): Promise<ProviderPublicView> {
  return requestJson<ProviderPublicView>(`/api/providers/${provider}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function testProvider(provider: ProviderId): Promise<ProviderTestResponse> {
  return requestJson<ProviderTestResponse>(`/api/providers/${provider}/test`, {
    method: 'POST',
  })
}

export function fetchProviderCatalog(provider: ProviderId): Promise<DiscoveredModel[]> {
  return requestJson<DiscoveredModel[]>(`/api/providers/${provider}/catalog`)
}

export function fetchModels(): Promise<ModelEntry[]> {
  return requestJson<ModelEntry[]>('/api/models')
}

export function createModel(payload: ModelCreatePayload): Promise<ModelEntry> {
  return requestJson<ModelEntry>('/api/models', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateModel(
  modelId: string,
  payload: Partial<ModelCreatePayload>,
): Promise<ModelEntry> {
  return requestJson<ModelEntry>(
    `/api/models/${encodeURIComponent(modelId).replace(/%2F/g, '/')}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export function deleteModel(modelId: string): Promise<void> {
  return requestJson<void>(
    `/api/models/${encodeURIComponent(modelId).replace(/%2F/g, '/')}`,
    {
      method: 'DELETE',
    },
  )
}

export function mapBackendTelemetry(
  raw: ExecutionEvent['telemetry'],
): ExecutionTelemetry {
  return {
    executionId: raw.execution_id,
    conversationId: raw.conversation_id,
    stage: raw.stage,
    capabilities: raw.capabilities ?? [],
    activeStones: raw.active_stones ?? [],
    selectedModelId: raw.selected_model_id,
    selectedModelName: raw.selected_model_name,
    provider: raw.provider,
    parallelModels: raw.parallel_models ?? [],
    fallbackEvents: raw.fallback_events ?? [],
    synthesisStatus: raw.synthesis_status,
    statusMessage: raw.status_message ?? '',
    latencyMs: raw.latency_ms,
  }
}

export function fetchConversations(query?: string): Promise<ConversationSummary[]> {
  const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
  return requestJson<ConversationSummary[]>(`/api/conversations${qs}`)
}

export function fetchConversation(conversationId: string): Promise<ConversationDetail> {
  return requestJson<ConversationDetail>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
  )
}

export function renameConversation(
  conversationId: string,
  title: string,
): Promise<ConversationSummary> {
  return requestJson<ConversationSummary>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    },
  )
}

export function deleteConversation(conversationId: string): Promise<void> {
  return requestJson<void>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
    { method: 'DELETE' },
  )
}

export function fetchHealthDetails(): Promise<HealthDetailsResponse> {
  return requestJson<HealthDetailsResponse>('/api/health/details')
}

export function triggerHealthCheck(): Promise<HealthDetailsResponse> {
  return requestJson<HealthDetailsResponse>('/api/health/check', { method: 'POST' })
}

export async function streamChatExecution(
  payload: ChatExecuteRequest,
  options: {
    onEvent: (event: ExecutionEvent) => void
    signal?: AbortSignal
  },
): Promise<void> {
  const response = await fetch(`${API_BASE}/api/chat/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(payload),
    signal: options.signal,
  })

  if (!response.ok) {
    let detail = response.statusText
    try {
      const body = (await response.json()) as { detail?: string }
      if (body?.detail) detail = body.detail
    } catch {
      // ignore
    }
    throw new Error(detail || `Execution failed (${response.status})`)
  }

  if (!response.body) {
    const text = await response.text()
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      options.onEvent(JSON.parse(trimmed) as ExecutionEvent)
    }
    return
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      options.onEvent(JSON.parse(trimmed) as ExecutionEvent)
    }
  }

  if (buffer.trim()) {
    options.onEvent(JSON.parse(buffer.trim()) as ExecutionEvent)
  }
}

export function stopChatExecution(
  executionId: string,
): Promise<{ execution_id: string; cancelled: boolean }> {
  return requestJson<{ execution_id: string; cancelled: boolean }>(
    `/api/chat/stop/${encodeURIComponent(executionId)}`,
    { method: 'POST' },
  )
}
