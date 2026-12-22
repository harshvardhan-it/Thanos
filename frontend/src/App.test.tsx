import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MutableRefObject } from 'react'
import { App } from './App'
import { ChatWorkbench } from './components/ChatWorkbench'
import { ChatThread } from './components/ChatThread'
import { GauntletStage } from './components/GauntletStage'
import { STONES_BASELINE } from './data/stonesFallback'
import { setAuthToken } from './lib/api'
import type { StoneId } from './types/thanos'
import { isWebGLAvailable } from './three/capabilities'
import { STONE_ASSET_SPECS, STONE_SOCKET_ANCHORS } from './three/assetManifest'
import type {
  ChatMessage,
  ConversationDetail,
  ConversationSummary,
  ExecutionTelemetry,
  ModelEntry,
  ProviderPublicView,
} from './types/thanos'

const MOCK_PROVIDERS: ProviderPublicView[] = [
  {
    provider: 'nvidia_nim',
    display_name: 'NVIDIA NIM',
    enabled: true,
    base_url: 'https://integrate.api.nvidia.com/v1',
    configured: false,
    masked_key: '',
    key_source: 'none',
    status: 'awaiting_key',
    encryption_configured: true,
  },
  {
    provider: 'openrouter',
    display_name: 'OpenRouter',
    enabled: true,
    base_url: 'https://openrouter.ai/api/v1',
    configured: true,
    masked_key: 'sk-o********9876',
    key_source: 'database',
    status: 'connected',
    encryption_configured: true,
  },
  {
    provider: 'huggingface',
    display_name: 'Hugging Face',
    enabled: true,
    base_url: 'https://router.huggingface.co/v1',
    configured: false,
    masked_key: '',
    key_source: 'none',
    status: 'awaiting_key',
    encryption_configured: true,
  },
]

const MOCK_MODELS: ModelEntry[] = [
  {
    model_id: 'deepseek/deepseek-r1:free',
    display_name: 'DeepSeek R1 Free',
    provider: 'openrouter',
    capabilities: ['mind', 'power'],
    context_window: 64000,
    input_modalities: ['text'],
    output_modalities: ['text'],
    api_config: {},
    supported_params: [],
    is_enabled: true,
    role_type: 'primary',
    priority: 10,
    availability_status: 'unknown',
    updated_at: '2026-12-16T00:00:00Z',
  },
]

const MOCK_CONVERSATIONS: ConversationSummary[] = [
  {
    id: 'conv-1',
    title: 'Saved Architecture Chat',
    mode: 'auto',
    selected_model_id: null,
    created_at: '2026-12-16T00:00:00Z',
    updated_at: '2026-12-16T00:05:00Z',
    last_message_at: '2026-12-16T00:05:00Z',
    message_count: 2,
  },
]

const MOCK_CONV_DETAIL: ConversationDetail = {
  ...MOCK_CONVERSATIONS[0],
  messages: [
    {
      id: 'm1',
      conversation_id: 'conv-1',
      role: 'user',
      content: 'Design a reliable queue',
      attachments: [],
      capabilities: [],
      stones: [],
      execution_meta: {},
      created_at: '2026-12-16T00:04:00Z',
    },
    {
      id: 'm2',
      conversation_id: 'conv-1',
      role: 'assistant',
      content: 'Loaded persisted response from SQLite.',
      attachments: [],
      selected_model: 'deepseek/deepseek-r1:free',
      actual_model: 'deepseek/deepseek-r1:free',
      provider: 'openrouter',
      capabilities: ['reasoning'],
      stones: ['mind'],
      execution_id: 'exec-saved',
      execution_meta: { model_name: 'DeepSeek R1 Free' },
      created_at: '2026-12-16T00:05:00Z',
    },
  ],
}

describe('Project THANOS Asset-Ready 3D Stage & Stone Showcase', () => {
  beforeEach(() => {
    setAuthToken('test-session-jwt')
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    )

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('/assets/')) {
          return new Response('', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        }
        if (url.includes('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              id: 'usr-test-default',
              username: 'test.user',
              created_at: '2026-12-16T00:00:00Z',
            }),
            { status: 200 },
          )
        }
        if (url.includes('/api/health/details')) {
          return new Response(
            JSON.stringify({
              checked_at: '2026-12-16T00:00:00Z',
              scheduled_interval_seconds: 300,
              providers: [
                {
                  provider: 'openrouter',
                  display_name: 'OpenRouter',
                  enabled: true,
                  configured: true,
                  status: 'connected',
                  rate_limited: false,
                  last_latency_ms: 95,
                },
              ],
              models: [
                {
                  model_id: 'deepseek/deepseek-r1:free',
                  display_name: 'DeepSeek R1 Free',
                  provider: 'openrouter',
                  status: 'healthy',
                  circuit_state: 'closed',
                  consecutive_failures: 0,
                  last_latency_ms: 95,
                },
              ],
            }),
            { status: 200 },
          )
        }
        if (url.includes('/api/health')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              service: 'Project THANOS Orchestrator',
              version: '0.5.0',
              database: 'connected',
              providers: {
                nvidia_nim: { provider: 'nvidia_nim', configured: false, status: 'awaiting_key' },
                openrouter: { provider: 'openrouter', configured: true, status: 'connected' },
                huggingface: { provider: 'huggingface', configured: false, status: 'awaiting_key' },
              },
              stones_count: 6,
              available_phases: [
                'phase_1_foundation',
                'phase_2_visual',
                'phase_3_ai_integration',
                'phase_4_orchestration',
                'phase_5_reliability',
              ],
            }),
            { status: 200 },
          )
        }
        if (url.includes('/api/conversations/conv-1')) {
          if (init?.method === 'DELETE') return new Response(null, { status: 204 })
          return new Response(JSON.stringify(MOCK_CONV_DETAIL), { status: 200 })
        }
        if (url.includes('/api/conversations')) {
          return new Response(JSON.stringify(MOCK_CONVERSATIONS), { status: 200 })
        }
        if (url.includes('/api/providers')) {
          return new Response(
            JSON.stringify({
              encryption_configured: true,
              providers: MOCK_PROVIDERS,
            }),
            { status: 200 },
          )
        }
        if (url.includes('/api/models')) {
          return new Response(JSON.stringify(MOCK_MODELS), { status: 200 })
        }
        if (url.includes('/api/chat/stream')) {
          const ndjson = [
            JSON.stringify({
              type: 'stage',
              execution_id: 'exec-1',
              telemetry: {
                execution_id: 'exec-1',
                conversation_id: 'conv-new',
                stage: 'analyzing',
                active_stones: ['power'],
                status_message: 'Detected programming capability.',
              },
            }),
            JSON.stringify({
              type: 'chunk',
              execution_id: 'exec-1',
              chunk: 'Incremental ',
              telemetry: {
                execution_id: 'exec-1',
                conversation_id: 'conv-new',
                stage: 'executing',
                active_stones: ['power'],
                selected_model_id: 'deepseek/deepseek-r1:free',
                selected_model_name: 'DeepSeek R1 Free',
                provider: 'openrouter',
                status_message: 'Streaming...',
              },
            }),
            JSON.stringify({
              type: 'chunk',
              execution_id: 'exec-1',
              chunk: 'streamed answer.',
              telemetry: {
                execution_id: 'exec-1',
                conversation_id: 'conv-new',
                stage: 'executing',
                active_stones: ['power'],
                selected_model_id: 'deepseek/deepseek-r1:free',
                selected_model_name: 'DeepSeek R1 Free',
                provider: 'openrouter',
                status_message: 'Streaming...',
              },
            }),
            JSON.stringify({
              type: 'complete',
              execution_id: 'exec-1',
              content: 'Incremental streamed answer.',
              telemetry: {
                execution_id: 'exec-1',
                conversation_id: 'conv-new',
                stage: 'snap_success',
                active_stones: ['power'],
                selected_model_id: 'deepseek/deepseek-r1:free',
                selected_model_name: 'DeepSeek R1 Free',
                provider: 'openrouter',
                fallback_events: [],
                status_message: 'Completed via DeepSeek R1 Free.',
                latency_ms: 210,
              },
            }),
          ].join('\n')
          return new Response(ndjson, { status: 200 })
        }
        return new Response(JSON.stringify(STONES_BASELINE), { status: 200 })
      }),
    )
  })

  it('renders asset-ready Gauntlet stage, WebGL fallback, and Plush-Shelf Stone alcoves', async () => {
    render(<App />)
    expect(await screen.findByText('THANOS')).toBeInTheDocument()
    expect(screen.getByText('Harness Every Intelligence.')).toBeInTheDocument()
    expect(
      screen.getByRole('region', { name: /Infinity Gauntlet 3D Stage/i }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('webgl-fallback-stage')).toBeInTheDocument()

    for (const stone of STONES_BASELINE) {
      expect(
        screen.getByRole('button', {
          name: (accessibleName) => accessibleName.startsWith(`${stone.name} (`),
        }),
      ).toBeInTheDocument()
      expect(screen.getByText(`${stone.id}.glb`)).toBeInTheDocument()
    }

    await waitFor(() => {
      expect(screen.getByText(/Registry \(1 active\)/i)).toBeInTheDocument()
      expect(screen.getByTestId('procedural-gauntlet-active')).toBeInTheDocument()
    })
  })

  it('shows compact hover capability popover and opens StoneDetailPanel on Stone selection', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText(/Registry \(1 active\)/i)).toBeInTheDocument()
    })

    const powerBtn = screen.getByRole('button', {
      name: (accessibleName) => accessibleName.startsWith('Power Stone ('),
    })
    fireEvent.mouseEnter(powerBtn)
    expect(screen.getByRole('tooltip')).toHaveTextContent('DeepSeek R1 Free')

    fireEvent.click(powerBtn)
    expect(
      screen.getByRole('dialog', { name: 'Power Stone capability details' }),
    ).toBeInTheDocument()
  })

  it('opens HistorySidebar as an accessible modal dialog and closes on Escape', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Open conversation history/i }))
    const historyDialog = await screen.findByRole('dialog', { name: 'Conversations' })
    expect(historyDialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Conversations' })).not.toBeInTheDocument()
    })
  })

  it('requires inline delete confirmation in HistorySidebar before deleting', async () => {
    const deleteFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'usr-test-default', username: 'test.user', created_at: '2026-12-16T00:00:00Z' }),
          { status: 200 },
        )
      }
      if (url.includes('/api/conversations/conv-1') && init?.method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
      if (url.includes('/api/health/details')) {
        return new Response(JSON.stringify({ generated_at: new Date().toISOString(), providers: [], models: [] }), { status: 200 })
      }
      if (url.includes('/api/health')) {
        return new Response(JSON.stringify({ status: 'ok', service: 'Project THANOS Orchestrator', version: '0.5.0', database: 'connected', providers: {}, stones_count: 6, available_phases: ['phase_1_foundation'] }), { status: 200 })
      }
      if (url.includes('/api/stones')) return new Response(JSON.stringify(STONES_BASELINE), { status: 200 })
      if (url.includes('/api/providers')) return new Response(JSON.stringify({ encryption_configured: true, providers: MOCK_PROVIDERS }), { status: 200 })
      if (url.includes('/api/models')) return new Response(JSON.stringify(MOCK_MODELS), { status: 200 })
      if (url.includes('/api/conversations')) return new Response(JSON.stringify(MOCK_CONVERSATIONS), { status: 200 })
      return new Response(JSON.stringify({}), { status: 200 })
    })
    vi.stubGlobal('fetch', deleteFetch)

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open conversation history' }))
    await waitFor(() => expect(screen.getByText('Saved Architecture Chat')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Delete Saved Architecture Chat' }))
    expect(deleteFetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/conversations/conv-1'), expect.objectContaining({ method: 'DELETE' }))

    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete Saved Architecture Chat' }))
    await waitFor(() => {
      expect(deleteFetch).toHaveBeenCalledWith(expect.stringContaining('/api/conversations/conv-1'), expect.objectContaining({ method: 'DELETE' }))
    })
  })

  it('loads and switches conversations cleanly via HistorySidebar', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open conversation history' }))

    await waitFor(() => {
      expect(screen.getByText('Saved Architecture Chat')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Saved Architecture Chat'))
    await waitFor(() => {
      expect(screen.getByText('Loaded persisted response from SQLite.')).toBeInTheDocument()
    })
  })

  it('opens lazy ProviderDrawer and displays Health Monitor tab', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText(/Registry \(1 active\)/i)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open provider settings' }))
    const drawerDialog = await screen.findByRole('dialog', { name: 'Providers & Model Registry' })
    expect(drawerDialog).toHaveAttribute('aria-modal', 'true')

    const healthTab = screen.getByRole('tab', { name: /Health Monitor/i })
    expect(healthTab).toHaveAttribute('aria-selected', 'false')
    fireEvent.click(healthTab)
    expect(healthTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/Lightweight Health Monitor/i)).toBeInTheDocument()
    expect(screen.getByText(/circuit: closed/i)).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Providers & Model Registry' })).not.toBeInTheDocument()
    })
  })

  it('streams incremental chunks without duplication in the embedded chat view', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText(/Registry \(1 active\)/i)).toBeInTheDocument()
    })

    const input = screen.getByPlaceholderText(/Ask anything/i)
    fireEvent.change(input, { target: { value: 'Write a python script' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit prompt' }))

    await waitFor(() =>
      expect(screen.queryByTestId('gauntlet-shockwave')).not.toBeInTheDocument(),
    )
    await waitFor(() => {
      expect(screen.getByText('Incremental streamed answer.')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Incremental streamed answer.')).toHaveLength(1)
  })

  it('keeps the screen-space shockwave in the overview gauntlet stage', async () => {
    const telemetry: ExecutionTelemetry = {
      stage: 'snap_success',
      activeStones: STONES_BASELINE.map((stone) => stone.id),
      fallbackEvents: [],
      selectedModelName: 'Test Model',
      provider: 'openrouter',
      latencyMs: 12,
      statusMessage: 'Execution complete.',
    }

    render(
      <GauntletStage
        stones={STONES_BASELINE}
        telemetry={telemetry}
        assembledStones={STONES_BASELINE.map((stone) => stone.id)}
      />,
    )

    expect(screen.getByTestId('gauntlet-shockwave')).toBeInTheDocument()
    // The ring must fade even when reduced motion is on, never stay as a stuck circle.
    await waitFor(() =>
      expect(screen.getByTestId('gauntlet-shockwave')).toHaveStyle({ opacity: '0' }),
    )
  })

  it('arranges all six stone panels in three-left / three-right racks while executing', () => {
    const stoneTrackRefs = STONES_BASELINE.reduce((acc, stone) => {
      acc[stone.id] = { current: null } as MutableRefObject<HTMLDivElement | null>
      return acc
    }, {} as Record<StoneId, MutableRefObject<HTMLDivElement | null>>)
    const stonesReady = STONES_BASELINE.reduce((acc, stone) => {
      acc[stone.id] = true
      return acc
    }, {} as Record<StoneId, boolean>)

    render(
      <ChatWorkbench
        stones={STONES_BASELINE}
        selectedStone={null}
        channeledStones={[]}
        assembledStones={[]}
        stonesReady={stonesReady}
        models={[]}
        stoneTrackRefs={stoneTrackRefs}
        onHoverStone={vi.fn()}
        onSelectStone={vi.fn()}
        chat={<div data-testid="workbench-chat">chat</div>}
        chatRevision="0"
        command={<div data-testid="workbench-command">command</div>}
        detail={null}
        isExecuting
      />,
    )

    expect(screen.getByTestId('workbench-chat')).toBeInTheDocument()

    const left = screen.getByTestId('stone-rack-left')
    const right = screen.getByTestId('stone-rack-right')
    expect(within(left).getAllByRole('button')).toHaveLength(3)
    expect(within(right).getAllByRole('button')).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: /Stone/i })).toHaveLength(6)
    expect(screen.getByTestId('workbench-command')).toBeInTheDocument()
  })

  it('preserves partial content alongside interruption error in ChatThread', () => {
    const messages: ChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: 'Explain streams',
        createdAt: '2026-12-16T00:00:00Z',
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Partial response before drop',
        createdAt: '2026-12-16T00:00:02Z',
        modelName: 'DeepSeek R1',
        provider: 'openrouter',
        stonesUsed: ['power'],
        error: 'Stream interrupted after partial response: ReadError',
      },
    ]

    render(
      <ChatThread
        messages={messages}
        stones={STONES_BASELINE}
        isExecuting={false}
        onRegenerate={vi.fn()}
      />,
    )

    expect(screen.getByText('Partial response before drop')).toBeInTheDocument()
    expect(screen.getByText(/partial response preserved/i)).toBeInTheDocument()
  })

  it('only renders shockwave on snap_success and shows failure state on failed', () => {
    const executingTelemetry: ExecutionTelemetry = {
      stage: 'executing',
      activeStones: ['power'],
      selectedModelName: 'Qwen Coder',
      fallbackEvents: [],
      statusMessage: 'Executing via OpenRouter',
    }

    const { rerender } = render(
      <GauntletStage stones={STONES_BASELINE} telemetry={executingTelemetry} />,
    )
    expect(screen.queryByTestId('gauntlet-shockwave')).not.toBeInTheDocument()

    rerender(
      <GauntletStage
        stones={STONES_BASELINE}
        telemetry={{ ...executingTelemetry, stage: 'snap_success', latencyMs: 420 }}
      />,
    )
    expect(screen.getByTestId('gauntlet-shockwave')).toBeInTheDocument()

    rerender(
      <GauntletStage
        stones={STONES_BASELINE}
        telemetry={{ ...executingTelemetry, stage: 'failed', statusMessage: 'Failed' }}
      />,
    )
    expect(screen.queryByTestId('gauntlet-shockwave')).not.toBeInTheDocument()
    expect(screen.getByTestId('gauntlet-failure-state')).toBeInTheDocument()
  })

  it('defines distinct Reference-C gemstone specs and Reference-B left-hand socket anchors', () => {
    const specs = Object.values(STONE_ASSET_SPECS)
    expect(new Set(specs.map((s) => s.silhouetteSpec)).size).toBe(6)
    expect(specs.every((s) => s.targetHeight > 0)).toBe(true)
    expect(STONE_SOCKET_ANCHORS.time.fallbackPosition[0]).toBeGreaterThan(0)
    expect(STONE_SOCKET_ANCHORS.power.fallbackPosition[0]).toBeGreaterThan(0)
    expect(STONE_SOCKET_ANCHORS.soul.fallbackPosition[0]).toBeLessThan(0)
    expect(STONE_SOCKET_ANCHORS.mind.socketRadius).toBeGreaterThan(
      STONE_SOCKET_ANCHORS.space.socketRadius,
    )
  })

  it('supports cosmic inspector wrapping navigation, Back to collection, and assembly status tracking', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByTestId('atelier-assembly-pill')).toHaveTextContent('Assembled 0/6')
    })

    const spaceBtn = screen.getByRole('button', {
      name: (n) => n.startsWith('Space Stone ('),
    })
    fireEvent.click(spaceBtn)

    const panel = screen.getByRole('dialog', { name: 'Space Stone capability details' })
    expect(panel).toHaveAttribute('aria-modal', 'true')
    expect(panel).toHaveTextContent('MULTIMODAL INTELLIGENCE')
    expect(panel).toHaveTextContent('01 / 06')

    // Previous from 01 wraps around cleanly to 06 Soul Stone
    fireEvent.click(screen.getByRole('button', { name: 'Previous stone' }))
    expect(
      screen.getByRole('dialog', { name: 'Soul Stone capability details' }),
    ).toHaveTextContent('06 / 06')

    // Next from 06 wraps back to 01 Space Stone
    fireEvent.click(screen.getByRole('button', { name: 'Next stone' }))
    expect(
      screen.getByRole('dialog', { name: 'Space Stone capability details' }),
    ).toHaveTextContent('01 / 06')

    // Triggering "Assemble stone" initiates assembly and increments Assembled count
    fireEvent.click(screen.getByRole('button', { name: /Assemble stone/i }))
    await waitFor(() => {
      expect(screen.getByTestId('atelier-assembly-pill')).toHaveTextContent('Assembled 1/6')
    })

    // Back to collection if another is selected (and Escape key closes modal cleanly)
    fireEvent.click(screen.getByRole('button', { name: (n) => n.startsWith('Mind Stone (') }))
    expect(
      screen.getByRole('dialog', { name: 'Mind Stone capability details' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Back to collection/i }))
    expect(
      screen.queryByRole('dialog', { name: 'Mind Stone capability details' }),
    ).not.toBeInTheDocument()

    // Search Expand: starts collapsed orb, clicks to unroll field with sliding icon, and collapses cleanly
    const expandBtn = screen.getByRole('button', { name: 'Expand search prompt' })
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(expandBtn)
    expect(screen.getByRole('button', { name: 'Command search icon' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Collapse search bar' }))
    expect(screen.getByRole('button', { name: 'Expand search prompt' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  it('blocks prompt submission and shows Providers CTA when the model registry is empty', async () => {
    const emptyFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/health/details')) {
        return new Response(
          JSON.stringify({ generated_at: new Date().toISOString(), providers: [], models: [] }),
          { status: 200 },
        )
      }
      if (url.includes('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'Project THANOS Orchestrator',
            version: '0.5.0',
            database: 'connected',
            providers: {},
            stones_count: 6,
            available_phases: ['phase_1_foundation'],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/api/stones')) {
        return new Response(JSON.stringify(STONES_BASELINE), { status: 200 })
      }
      if (url.includes('/api/providers')) {
        return new Response(
          JSON.stringify({ encryption_configured: true, providers: MOCK_PROVIDERS }),
          { status: 200 },
        )
      }
      if (url.includes('/api/models')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      if (url.includes('/api/conversations')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    })
    vi.stubGlobal('fetch', emptyFetch)

    render(<App />)
    await waitFor(() => {
      expect(screen.getByTestId('atelier-assembly-pill')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Expand search prompt' }))
    const textarea = screen.getByPlaceholderText(/Ask anything/i)
    fireEvent.change(textarea, { target: { value: 'Try executing without models' } })

    const banner = await screen.findByTestId('empty-registry-banner')
    expect(banner).toHaveTextContent(/No enabled AI models registered/i)

    const disabledSubmit = screen.getByRole('button', {
      name: /Submit disabled: register an active model in Providers first/i,
    })
    expect(disabledSubmit).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Open Providers' }))
    expect(
      await screen.findByRole('heading', { name: /Providers & Model Registry/i }),
    ).toBeInTheDocument()
  })

  it('reuses original user prompt across repeated Regenerate actions without duplicating turns', async () => {
    const streamPayloads: Array<Record<string, unknown>> = []
    let callIdx = 0
    const baseFetch = globalThis.fetch as unknown as (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => Promise<Response>

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/api/chat/stream')) {
          callIdx += 1
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          streamPayloads.push(body)
          const execId = `exec-regen-${callIdx}`
          const answer = `Regenerated Answer v${callIdx}`
          const ndjson = [
            JSON.stringify({
              type: 'complete',
              execution_id: execId,
              content: answer,
              telemetry: {
                execution_id: execId,
                conversation_id: 'conv-regen',
                stage: 'snap_success',
                active_stones: ['mind'],
                selected_model_id: 'deepseek/deepseek-r1:free',
                selected_model_name: 'DeepSeek R1 Free',
                provider: 'openrouter',
                status_message: 'Completed',
              },
            }),
          ].join('\n')
          return new Response(ndjson, { status: 200 })
        }
        return baseFetch(input, init)
      }),
    )

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Expand search prompt' }))
    const textarea = screen.getByPlaceholderText(/Ask anything/i)
    fireEvent.change(textarea, { target: { value: 'Original reasoning question' } })
    fireEvent.submit(textarea.closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('Regenerated Answer v1')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Original reasoning question')).toHaveLength(1)

    // Return to chat if ExecutionView overlay is active, then click Regenerate #1
    const returnBtn = screen.queryByRole('button', { name: /Return to chat/i })
    if (returnBtn) fireEvent.click(returnBtn)

    fireEvent.click(await screen.findByRole('button', { name: /Regenerate/i }))
    await waitFor(() => {
      expect(screen.getByText('Regenerated Answer v2')).toBeInTheDocument()
    })
    expect(screen.queryByText('Regenerated Answer v1')).not.toBeInTheDocument()
    expect(screen.getAllByText('Original reasoning question')).toHaveLength(1)
    expect(streamPayloads[1]?.replace_assistant_message_id).toBe('assistant-exec-regen-1')

    // Click Regenerate #2 (again without reload)
    const returnBtn2 = screen.queryByRole('button', { name: /Return to chat/i })
    if (returnBtn2) fireEvent.click(returnBtn2)

    fireEvent.click(await screen.findByRole('button', { name: /Regenerate/i }))
    await waitFor(() => {
      expect(screen.getByText('Regenerated Answer v3')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Original reasoning question')).toHaveLength(1)
    expect(streamPayloads[2]?.replace_assistant_message_id).toBe('assistant-exec-regen-2')
  })

  it('releases temporary WebGL probe context immediately in isWebGLAvailable', () => {
    const loseContext = vi.fn()
    const origGetContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext } : null,
      ),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    const hadWebGL = (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext
    ;(window as unknown as { WebGLRenderingContext: unknown }).WebGLRenderingContext = function () {}

    try {
      expect(isWebGLAvailable()).toBe(true)
      expect(loseContext).toHaveBeenCalledTimes(1)
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (hadWebGL === undefined) {
        delete (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext
      } else {
        ;(window as unknown as { WebGLRenderingContext: unknown }).WebGLRenderingContext = hadWebGL
      }
    }
  })

  it('renders LoginPage when signed out, supports account creation & sign-in, and isolates chat history across signed-in accounts', async () => {
    setAuthToken(null)
    window.localStorage.clear()

    const perUserConversations: Record<string, ConversationSummary[]> = {}
    const seenTokensByEndpoint: Record<string, string[]> = { list: [], stream: [] }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const reqHeaders = new Headers(init?.headers)
        const authHeader = reqHeaders.get('Authorization') ?? ''

        if (url.includes('/api/auth/register')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as { username: string }
          const uname = body.username.toLowerCase()
          return new Response(
            JSON.stringify({
              access_token: `jwt-${uname}`,
              token_type: 'bearer',
              user: { id: `usr-${uname}`, username: uname, created_at: '2026-12-22T00:00:00Z' },
            }),
            { status: 201 },
          )
        }
        if (url.includes('/api/auth/login')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as { username: string }
          const uname = body.username.toLowerCase()
          return new Response(
            JSON.stringify({
              access_token: `jwt-${uname}`,
              token_type: 'bearer',
              user: { id: `usr-${uname}`, username: uname, created_at: '2026-12-22T00:00:00Z' },
            }),
            { status: 200 },
          )
        }
        if (url.includes('/api/auth/me')) {
          const uname = authHeader.replace(/^Bearer jwt-/, '')
          if (!uname) return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 })
          return new Response(
            JSON.stringify({ id: `usr-${uname}`, username: uname, created_at: '2026-12-22T00:00:00Z' }),
            { status: 200 },
          )
        }

        if (url.includes('/api/health/details')) {
          return new Response(JSON.stringify({ generated_at: new Date().toISOString(), providers: [], models: [] }), { status: 200 })
        }
        if (url.includes('/api/health')) {
          return new Response(JSON.stringify({ status: 'ok', service: 'Project THANOS Orchestrator', version: '0.5.0', database: 'connected', providers: {}, stones_count: 6, available_phases: ['phase_1_foundation'] }), { status: 200 })
        }
        if (url.includes('/api/stones')) return new Response(JSON.stringify(STONES_BASELINE), { status: 200 })
        if (url.includes('/api/providers')) return new Response(JSON.stringify({ encryption_configured: true, providers: MOCK_PROVIDERS }), { status: 200 })
        if (url.includes('/api/models')) return new Response(JSON.stringify(MOCK_MODELS), { status: 200 })

        if (url.includes('/api/conversations')) {
          seenTokensByEndpoint.list.push(authHeader)
          return new Response(JSON.stringify(perUserConversations[authHeader] ?? []), { status: 200 })
        }

        if (url.includes('/api/chat/stream')) {
          seenTokensByEndpoint.stream.push(authHeader)
          perUserConversations[authHeader] = [
            {
              id: `conv-${authHeader}`,
              title: 'Tony Stark private thread',
              mode: 'auto',
              selected_model_id: 'openrouter/deepseek/deepseek-r1',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              last_message_at: new Date().toISOString(),
              message_count: 2,
            },
          ]
          return new Response(
            JSON.stringify({
              type: 'complete',
              execution_id: 'exec-tony-1',
              content: 'Private reply for Tony',
              telemetry: {
                execution_id: 'exec-tony-1',
                conversation_id: `conv-${authHeader}`,
                stage: 'snap_success',
                capabilities: ['mind'],
                active_stones: ['mind'],
                selected_model_id: 'openrouter/deepseek/deepseek-r1',
                selected_model_name: 'DeepSeek R1',
                provider: 'openrouter',
                parallel_models: [],
                fallback_events: [],
                synthesis_status: 'not_applicable',
                status_message: 'Completed',
              },
            }),
            { status: 200 },
          )
        }

        return new Response(JSON.stringify({}), { status: 200 })
      }),
    )

    render(<App />)

    // Signed out -> LoginPage is rendered
    expect(screen.getByRole('tab', { name: 'Sign In' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open conversation history' })).not.toBeInTheDocument()

    // Switch to Create Account and register Tony
    fireEvent.click(screen.getByRole('tab', { name: 'Create Account' }))
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'tony.stark' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ironman123' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!)

    // Workspace loads with Tony's isolated session
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open conversation history' })).toBeInTheDocument()
    })
    expect(window.localStorage.getItem('thanos_auth_token')).toBe('jwt-tony.stark')

    fireEvent.click(await screen.findByRole('button', { name: 'Expand search prompt' }))
    const textarea = screen.getByPlaceholderText(/Ask anything/i)
    fireEvent.change(textarea, { target: { value: 'Hello from Tony' } })
    fireEvent.submit(textarea.closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('Private reply for Tony')).toBeInTheDocument()
    })
    expect(seenTokensByEndpoint.stream).toContain('Bearer jwt-tony.stark')

    // Sign out -> returns cleanly to LoginPage and wipes active session
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Sign In' })).toBeInTheDocument()
    })
    expect(window.localStorage.getItem('thanos_auth_token')).toBeNull()

    // Sign in as Steve -> completely clean isolated history
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'steve.rogers' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'captain123' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Sign In' }).closest('form')!)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open conversation history' })).toBeInTheDocument()
    })
    expect(screen.queryByText('Private reply for Tony')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open conversation history' }))
    await waitFor(() => {
      expect(screen.getByText('No saved threads yet')).toBeInTheDocument()
      expect(screen.queryByText('Tony Stark private thread')).not.toBeInTheDocument()
    })
    expect(seenTokensByEndpoint.list).toContain('Bearer jwt-steve.rogers')
  })

  it('toggles All Infinity Stones on CommandSurface and sends use_all_stones in stream request', async () => {
    const streamBodies: Array<Record<string, unknown>> = []
    const baseFetch = globalThis.fetch as unknown as (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => Promise<Response>

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/api/chat/stream')) {
          streamBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
          return new Response(
            JSON.stringify({
              type: 'complete',
              execution_id: 'exec-all-6',
              content: 'Unified all-stones response',
              telemetry: {
                execution_id: 'exec-all-6',
                conversation_id: 'conv-all-6',
                stage: 'snap_success',
                capabilities: ['reasoning'],
                active_stones: ['space', 'mind', 'reality', 'power', 'time', 'soul'],
                selected_model_id: 'deepseek/deepseek-r1:free',
                selected_model_name: 'DeepSeek R1 Free',
                provider: 'openrouter',
                parallel_models: ['Model 1', 'Model 2'],
                fallback_events: [],
                synthesis_status: 'synthesized',
                status_message: 'Completed',
              },
            }),
            { status: 200 },
          )
        }
        return baseFetch(input, init)
      }),
    )

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Expand search prompt' }))

    const allStonesBtn = screen.getByRole('button', { name: /Use all Infinity Stones/i })
    expect(allStonesBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(allStonesBtn)

    expect(allStonesBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('All 6 Stones Engaged')).toBeInTheDocument()

    const textarea = screen.getByPlaceholderText(/Unleash all 6 Infinity Stones/i)
    fireEvent.change(textarea, { target: { value: 'Combine every Stone' } })
    fireEvent.submit(textarea.closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('Unified all-stones response')).toBeInTheDocument()
    })
    expect(streamBodies[0]?.use_all_stones).toBe(true)
    expect(streamBodies[0]?.preferred_stone).toBeNull()
  })
})
