export type StoneId = 'mind' | 'reality' | 'space' | 'soul' | 'time' | 'power'

export type ProviderId = 'nvidia_nim' | 'openrouter' | 'huggingface'

export type ConnectivityStatus =
  | 'connected'
  | 'configured'
  | 'unavailable'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'awaiting_key'

export type AvailabilityStatus =
  | 'available'
  | 'degraded'
  | 'unavailable'
  | 'awaiting_key'
  | 'unknown'

export type RoleType = 'primary' | 'standby'

export interface InfinityStone {
  id: StoneId
  name: string
  title: string
  color_name: string
  hex_color: string
  glow_color: string
  tagline: string
  capabilities: string[]
  keywords: string[]
}

export interface ProviderStatusSummary {
  provider: string
  configured: boolean
  status: ConnectivityStatus | string
}

export interface SystemHealth {
  status: string
  service: string
  version: string
  database: string
  providers: Record<string, ProviderStatusSummary>
  stones_count: number
  available_phases: string[]
}

export interface ProviderPublicView {
  provider: ProviderId
  display_name: string
  enabled: boolean
  base_url: string
  configured: boolean
  masked_key: string
  key_source: 'database' | 'env' | 'none'
  status: ConnectivityStatus
  last_message?: string | null
  encryption_configured: boolean
}

export interface ProviderListResponse {
  encryption_configured: boolean
  providers: ProviderPublicView[]
}

export interface DiscoveredModel {
  model_id: string
  display_name: string
  provider: ProviderId
  context_window?: number | null
  input_modalities: string[]
  output_modalities: string[]
}

export interface ProviderTestResponse {
  provider: ProviderId
  status: ConnectivityStatus
  message: string
  latency_ms?: number | null
  discovered_models_count: number
  sample_models: DiscoveredModel[]
}

export interface ModelEntry {
  model_id: string
  display_name: string
  provider: ProviderId
  capabilities: StoneId[]
  context_window?: number | null
  input_modalities: string[]
  output_modalities: string[]
  api_config: Record<string, unknown>
  supported_params: string[]
  is_enabled: boolean
  role_type: RoleType
  priority: number
  availability_status: AvailabilityStatus
  updated_at: string
}

export interface ModelCreatePayload {
  model_id: string
  display_name: string
  provider: ProviderId
  capabilities: StoneId[]
  context_window?: number | null
  input_modalities?: string[]
  output_modalities?: string[]
  is_enabled?: boolean
  role_type?: RoleType
  priority?: number
}

export type ExecutionMode = 'auto' | 'manual'

export type ExecutionStage =
  | 'idle'
  | 'analyzing'
  | 'channeling'
  | 'executing'
  | 'failover'
  | 'snap_success'
  | 'failed'

export interface FallbackEvent {
  from_model_id: string
  to_model_id?: string | null
  provider: string
  reason: string
  classification: string
  attempt: number
  timestamp: string
}

export interface ExecutionTelemetry {
  executionId?: string | null
  conversationId?: string | null
  stage: ExecutionStage
  capabilities?: string[]
  activeStones: StoneId[]
  selectedModelId?: string | null
  selectedModelName?: string | null
  provider?: string | null
  parallelModels?: string[]
  fallbackEvents: FallbackEvent[]
  synthesisStatus?: string
  statusMessage: string
  latencyMs?: number | null
}

export interface BackendTelemetryPayload {
  execution_id?: string | null
  conversation_id?: string | null
  stage: ExecutionStage
  capabilities?: string[]
  active_stones: StoneId[]
  selected_model_id?: string | null
  selected_model_name?: string | null
  provider?: string | null
  parallel_models?: string[]
  fallback_events?: FallbackEvent[]
  synthesis_status?: string
  status_message: string
  latency_ms?: number | null
}

export interface ExecutionEvent {
  type: 'stage' | 'chunk' | 'complete' | 'error' | 'cancelled'
  execution_id: string
  telemetry: BackendTelemetryPayload
  chunk?: string | null
  content?: string | null
  error?: string | null
}

export interface AttachmentPayload {
  name: string
  content_type: string
  size_bytes: number
  text_content?: string
  image_data_url?: string
}

export interface ChatExecuteRequest {
  prompt: string
  mode: ExecutionMode
  selected_model_id?: string | null
  preferred_stone?: StoneId | null
  use_all_stones?: boolean
  conversation_id?: string | null
  replace_assistant_message_id?: string | null
  client_request_id?: string | null
  persist_conversation?: boolean
  history: { role: string; content: string }[]
  attachments: AttachmentPayload[]
}

export interface ConversationSummary {
  id: string
  title: string
  mode: string
  selected_model_id?: string | null
  created_at: string
  updated_at: string
  last_message_at?: string | null
  message_count: number
}

export interface MessageRecord {
  id: string
  conversation_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  attachments: { name: string; content_type: string; size_bytes: number }[]
  selected_model?: string | null
  actual_model?: string | null
  provider?: string | null
  capabilities: string[]
  stones: StoneId[]
  execution_id?: string | null
  execution_meta: Record<string, unknown>
  created_at: string
}

export interface ConversationDetail extends ConversationSummary {
  messages: MessageRecord[]
}

export interface ProviderHealthSnapshot {
  provider: ProviderId
  display_name: string
  enabled: boolean
  configured: boolean
  status: ConnectivityStatus
  rate_limited: boolean
  last_latency_ms?: number | null
  last_success_at?: string | null
  last_failure_at?: string | null
  last_message?: string | null
}

export interface ModelHealthSnapshot {
  model_id: string
  display_name: string
  provider: ProviderId
  status: string
  circuit_state: 'closed' | 'open' | 'half_open' | string
  consecutive_failures: number
  circuit_open_until?: string | null
  last_latency_ms?: number | null
  last_error?: string | null
  last_success_at?: string | null
  last_failure_at?: string | null
  last_checked_at?: string | null
}

export interface HealthDetailsResponse {
  checked_at: string
  scheduled_interval_seconds: number
  providers: ProviderHealthSnapshot[]
  models: ModelHealthSnapshot[]
}

export interface AttachmentPreview {
  id: string
  name: string
  size: number
  type: string
  previewUrl?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: string
  attachments?: AttachmentPreview[]
  stonesUsed?: StoneId[]
  modelId?: string | null
  modelName?: string | null
  provider?: string | null
  parallelModels?: string[]
  fallbackEvents?: FallbackEvent[]
  isStreaming?: boolean
  error?: string | null
}

export interface AuthUser {
  id: string
  username: string
  created_at: string
}

export interface AuthTokenResponse {
  access_token: string
  token_type: string
  user: AuthUser
}
