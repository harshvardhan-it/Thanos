# THANOS — Phase 5: Production Readiness Remediation & Hardening Report

**Date:** 2026-12-22  
**Repository:** `D:\Projects\Thanos`  
**Phase:** Phase 5 — Remediation of Phase 4 Open Defects (`DEF-P4-007`, `DEF-P4-009`, `DEF-P4-006`, `DEF-P4-008`)  
**Verdict:** **READY FOR STAGING / PRE-PRODUCTION DEPLOYMENT** *(Code remediation complete — `PASS`; external Hugging Face billing & upstream NVIDIA vision safety `503` remain `BLOCKED` external dependencies documented below)*

---

## 1. Original Root Causes of Addressed Defects

| Defect | Priority | Original Root Cause |
|---|---|---|
| **DEF-P4-007** — Broken model availability & misleading health | **P0** | `seeder.py` grabbed the first 3 alphabetically-sorted `/models` entries without filtering non-chat models (`bigcode/starcoder2-15b`, `fastino/gliner2-pii`, `google/gemma-3-12b-it`, `scaledown/toolcall-fast:free`) and kept HTTP-402 Hugging Face models active; `HealthMonitorService.get_health_details()` ignored `model_health` and reported `connected` even when 100% of a provider's enabled models failed inference. |
| **DEF-P4-009** — Security gaps (SSRF, redirects, JWT auth, chunked size bypass) | **P0** | `ProviderUpdateRequest.base_url` had no scheme, allowlist, private/metadata IP, or DNS-rebinding checks; `httpx.AsyncClient` allowed redirects; no HS256 JWT enforcement guarded sensitive routes in production; `RequestSizeLimitMiddleware` checked only `Content-Length`, bypassing chunked transfer encoding; raw upstream account IDs/JSON `user_id` appeared in error strings. |
| **DEF-P4-006** — Regenerate duplicated user turns | **P1** | `App.tsx` `handleRegenerate` called `runPromptPipeline`, which always appended a new `userMessage` in React state and persisted another `"user"` row in SQLite (`OrchestrationEngine.stream_events`). |
| **DEF-P4-008** — Half-open models outranked healthy standbys | **P1** | `TaskRouter._route_auto()` sorted solely by `(cooldown_penalty, -stone_coverage, role_rank, priority, len(capabilities))` without considering `circuit_state == "half_open"` or `consecutive_failures`, allowing chronically broken NIM `404` models to rank first every 60 seconds; `CircuitBreakerManager` used flat cooldowns on repeated half-open failures. |

---

## 2. Files Modified & Rationale

| File | Rationale / Summary of Change | Status |
|---|---|---|
| [backend/app/core/config.py](file:///d:/Projects/Thanos/backend/app/core/config.py) | Separated local dev vs production security policy (`is_production`, `auth_required`, `effective_jwt_secret`, `allow_local_mock_providers`, `thanos_require_auth`, `thanos_jwt_secret`), strictly rejecting local mocks in production and requiring strong secrets when auth is active. | **PASS** |
| [backend/app/core/auth.py](file:///d:/Projects/Thanos/backend/app/core/auth.py) | Implemented HS256 JWT signing & verification (`create_access_token`, `verify_jwt_token`), scope-based authorization (`require_authenticated`, `require_scope`), and WebSocket JWT authentication (`authenticate_websocket`), rejecting `alg: none`, expired, malformed, or insufficient-scope requests. | **PASS** |
| [backend/app/core/security.py](file:///d:/Projects/Thanos/backend/app/core/security.py) | Added `validate_provider_base_url()` enforcing `https://`, strict per-provider host allowlists (`integrate.api.nvidia.com`, `openrouter.ai`, `router.huggingface.co`, `api-inference.huggingface.co`), blocking IP literals, metadata/RFC1918/loopback ranges, embedded credentials, and DNS rebinding (`socket.getaddrinfo` public IP validation). | **PASS** |
| [backend/app/core/middleware.py](file:///d:/Projects/Thanos/backend/app/core/middleware.py) | Replaced `Content-Length`-only middleware with pure ASGI `RequestSizeLimitMiddleware` enforcing cumulative byte caps across `Transfer-Encoding: chunked` streams (`413`), negative/malformed `Content-Length` (`400`), and JSON `Content-Type` validation (`415`); added bounded client tracking in `SlidingWindowRateLimitMiddleware`. | **PASS** |
| [backend/app/providers/config_manager.py](file:///d:/Projects/Thanos/backend/app/providers/config_manager.py) | Applied `validate_provider_base_url()` on `update_provider()` (with DNS check) and sanitized `get_resolved_config()` so stored invalid URLs never forward API keys. | **PASS** |
| [backend/app/providers/base.py](file:///d:/Projects/Thanos/backend/app/providers/base.py) & [openrouter.py](file:///d:/Projects/Thanos/backend/app/providers/openrouter.py) | Enabled `follow_redirects=False` on every `httpx.AsyncClient` request (blocking `3xx` SSRF redirects), enforced `_validate_outbound_url()` prior to outbound dispatch, and added `sanitize_error_detail()` redacting bearer tokens, key prefixes, account IDs, and `user_id` fields. | **PASS** |
| [backend/app/api/routes/providers.py](file:///d:/Projects/Thanos/backend/app/api/routes/providers.py), [models.py](file:///d:/Projects/Thanos/backend/app/api/routes/models.py), [conversations.py](file:///d:/Projects/Thanos/backend/app/api/routes/conversations.py), [monitoring.py](file:///d:/Projects/Thanos/backend/app/api/routes/monitoring.py), [chat.py](file:///d:/Projects/Thanos/backend/app/api/routes/chat.py) | Added `Depends(require_authenticated)`, `Depends(require_scope("admin"))` on provider/model mutations, `authenticate_websocket` on `/api/ws/chat`, and HTTP `400` handling for `ProviderUrlValidationError`; kept `/api/health` and `/api/stones` public. | **PASS** |
| [backend/app/registry/seeder.py](file:///d:/Projects/Thanos/backend/app/registry/seeder.py) | Filtered non-chat/incompatible catalog IDs (`embed`, `rerank`, `gliner`, `nemoguard`, `safety-guard`, `detector`, `nvclip`, `translate`, `starcoder2`, `toolcall`, `calibration`) and improved `-omni` vision capability inference. | **PASS** |
| [backend/app/monitoring/health_monitor.py](file:///d:/Projects/Thanos/backend/app/monitoring/health_monitor.py) | Reconciled `ProviderHealthSnapshot` against `model_health` so providers whose enabled models all fail inference downgrade cleanly (`rate_limited` on 402/429, `unavailable` on 404/timeout) instead of falsely reporting `connected`. | **PASS** |
| [backend/app/orchestration/circuit_breaker.py](file:///d:/Projects/Thanos/backend/app/orchestration/circuit_breaker.py) & [task_router.py](file:///d:/Projects/Thanos/backend/app/orchestration/task_router.py) | Added `get_health_summary_map()`, exponential cooldown backoff on repeated half-open probe failures, and `health_tier` ranking in `_route_auto()` (`closed/healthy [0] < degraded [1] < half_open [2]`) so healthy models always outrank repeatedly failing half-open models. | **PASS** |
| [backend/app/schemas/execution.py](file:///d:/Projects/Thanos/backend/app/schemas/execution.py), [conversations/service.py](file:///d:/Projects/Thanos/backend/app/conversations/service.py), [orchestration/engine.py](file:///d:/Projects/Thanos/backend/app/orchestration/engine.py) | Added `replace_assistant_message_id` and `ConversationService.replace_assistant_message()` matching by DB `id` or `execution_id` (`assistant-<exec_id>`), updating assistant turns in place without appending duplicate user messages. | **PASS** |
| [frontend/src/types/thanos.ts](file:///d:/Projects/Thanos/frontend/src/types/thanos.ts) & [frontend/src/App.tsx](file:///d:/Projects/Thanos/frontend/src/App.tsx) | Updated `handleRegenerate` and `runPromptPipeline` to slice pre-turn `history`, reuse the original user turn, stream replacements into the target assistant slot, and pass `replace_assistant_message_id` cleanly across repeated regenerations. | **PASS** |
| [backend/tests/test_phase4_acceptance.py](file:///d:/Projects/Thanos/backend/tests/test_phase4_acceptance.py), [test_phase5_hardening.py](file:///d:/Projects/Thanos/backend/tests/test_phase5_hardening.py), [test_phase6_config_seeder_and_secrets.py](file:///d:/Projects/Thanos/backend/tests/test_phase6_config_seeder_and_secrets.py), [frontend/src/App.test.tsx](file:///d:/Projects/Thanos/frontend/src/App.test.tsx) | Added deterministic tests for SSRF/DNS rebinding/redirects, JWT/scopes/WebSocket auth, chunked size limits, error sanitization, repeated Regenerate persistence, half-open ranking & recovery, seeder filtering, and health reconciliation. | **PASS** |

---

## 3. Model Registry Before / After (`backend/data/thanos.db`)

- **Before (`17` models):** Included broken non-chat/404/timeout NVIDIA NIM entries (`bigcode/starcoder2-15b`, `fastino/gliner2-pii`, `google/gemma-3-12b-it`), incompatible tool-only OpenRouter entry (`scaledown/toolcall-fast:free`), rate-limited/unverified OpenRouter entries (`z-ai/glm-5.3:free`, `google/gemma-4-31b-it:free`, `prime-intellect/intellect-4:free`, empty-output `nvidia/nemotron-3.5-lightning:free`), and 4 HTTP-402 Hugging Face entries (`deepseek-ai/DeepSeek-V4.1-Flash-1214`, `Qwen/Qwen4-35B-A3B`, `mistralai/NemoChonk-Nano-95B-A7B-Preview`, `thinkingmachines/Inkling-2-Mini`).
- **After (`9` curated verified models — `12` broken/incompatible models removed):** Zero non-chat, 404, 402, or tool-only entries remain active; every Stone retains dedicated cross-provider coverage across verified `nvidia_nim` (`4`) and `openrouter` (`5`) models.

---

## 4. Actual Inference Evidence Across Tested Models (Live Probes)

| Provider | Model ID | Non-Streaming Chat | Streaming Chat | Multimodal `image_url` | Verdict |
|---|---|---|---|---|---|
| `nvidia_nim` | `nvidia/nemotron-3-ultra-550b-a55b` | **PASS** (`1428ms`, `'OK'`) | **PASS** (`1329ms`, `'OK'`) | N/A (`text`) | **PASS** (Registered: Mind/Soul Primary) |
| `nvidia_nim` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | **PASS** (`2311ms`, `'OK'`) | **PASS** (`1354ms`, `'OK'`) | **BLOCKED** (Upstream HTTP `503`: `content safety screening is temporarily unavailable`) | **PASS (Text/Stream) / BLOCKED (Live Image Safety Upstream)** |
| `nvidia_nim` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | **PASS** (`1509ms`, `'OK'`) | **PASS** (`1464ms`, `'OK'`) | **BLOCKED** (Upstream HTTP `503`) | **PASS (Text/Stream) / BLOCKED (Live Image Safety Upstream)** |
| `nvidia_nim` | `qwen/qwen4-35b-a3b` | **PASS** (`9608ms`, `'OK'`) | **PASS** (`8447ms`, `'OK'`) | N/A (`text`) | **PASS** (Registered: Power/Soul Standby) |
| `nvidia_nim` | `nvidia/nemotron-3.5-lightning-30b-a3b` | **FAIL** (Empty content at `max_tokens=128`) | `SKIP` | N/A | Rejected (not registered) |
| `nvidia_nim` | `google/gemma-3-4b-it` | **FAIL** (`HTTP 404 Function Not found for account`) | `SKIP` | N/A | Rejected (not registered) |
| `nvidia_nim` | `nvidia/nemotron-3.5-bolt-e4b`, `moonshotai/kimi-k3.1-pro`, `minimaxai/minimax-m3.1-flash`, `z-ai/glm-5.3-flash`, `stepfun-ai/step-5-preview` | **FAIL** (`Timeout > 15s`) | `SKIP` | N/A | Rejected (not registered) |
| `openrouter` | `nvidia/nemotron-3-ultra-550b-a55b:free` | **PASS** (`1752ms`, `'OK'`) | **PASS** (`1278ms`, `'OK'`) | N/A (`text`) | **PASS** (Registered: Standby across Mind/Power/Soul/Time) |
| `openrouter` | `nvidia/nemotron-3.5-super-vl:free` | **PASS** (`1953ms`, `'OK'`) | **PASS** (`1344ms`, `'OK'`) | **BLOCKED** (Upstream Nvidia HTTP `503`: `content safety screening is temporarily unavailable`) | **PASS (Text/Stream) / BLOCKED (Live Image Safety Upstream)** |
| `openrouter` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | **PASS** (`1559ms`, `'OK'`) | **PASS** (`1577ms`, `'OK'`) | **BLOCKED** (Upstream HTTP `503`) | **PASS (Text/Stream) / BLOCKED (Live Image Safety Upstream)** |
| `openrouter` | `recursive/flint-v1.1:free` | **PASS** (`7668ms`, `'OK'`) | **PASS** (`4802ms`, `'OK'`) | N/A (`text`) | **PASS** (Registered: Power Primary; note 1 transient empty stream during live Power check triggered clean failover to `nemotron-3-ultra-550b-a55b:free`) |
| `openrouter` | `~recursive/flint-latest:free` | **PASS** (`7996ms`, `'OK'`) | **PASS** (`7201ms`, `'OK'`) | N/A (`text`) | **PASS** (Registered: Time/Mind/Power Standby) |
| `openrouter` | `nvidia/nemotron-3.5-lightning:free` | **FAIL** (Empty content at `max_tokens=128`) | `SKIP` | N/A | Removed from registry |
| `openrouter` | `prime-intellect/intellect-4:free`, `liquid/lfm-3-1.7b:free`, `particle-ai/particle-1:free`, `~z-ai/glm-latest:free`, `z-ai/glm-5.3:free`, `google/gemma-4-26b-a4b-it:free`, `google/gemma-4-31b-it:free` | **FAIL** (`HTTP 429 rate_limited`) | `SKIP` | N/A | Removed / not added |
| `huggingface` | `meta-llama/Llama-3.1-8B-Instruct`, `Qwen/Qwen4-35B-A3B` | **BLOCKED** (`HTTP 402` — Inference Providers credits / 3D-Secure billing required) | `SKIP` | N/A | **BLOCKED** (External account billing; HF models removed from active routing) |

---

## 5. Per-Stone Primary & Standby Matrix (Post-Remediation)

| Stone | Primary (`p=10`) | Standby 1 (`p=20`) | Standby 2 (`p=25..35`) | Provider(s) | Actual Inference (Live Post-Fix) | Streaming (Live Post-Fix) |
|---|---|---|---|---|---|---|
| **Space** | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | OpenRouter + NVIDIA NIM | **PASS** (`2.80s` text; live `image_url` **BLOCKED** upstream HTTP `503`) | **PASS** (`24` chunks, `fb=0`) |
| **Mind** | `nvidia/nemotron-3-ultra-550b-a55b` | `nvidia/nemotron-3-ultra-550b-a55b:free` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | NVIDIA NIM + OpenRouter | **PASS** (`1.58s` NIM live + Browser Turn 1 `"Paris"`) | **PASS** (`2` chunks, `fb=0`) |
| **Reality** | `nvidia/nemotron-3.5-super-vl:free` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | OpenRouter + NVIDIA NIM | **PASS** (`6.92s`, parallel `partial_fallback` preserved verified primary result) | **PASS** (`1.34s` stream probe verified) |
| **Power** | `recursive/flint-v1.1:free` | `nvidia/nemotron-3-ultra-550b-a55b:free` | `qwen/qwen4-35b-a3b` | OpenRouter + NVIDIA NIM | **PASS** (`17.37s`, live automatic failover `flint-v1.1` empty stream → `nemotron-3-ultra:free` returned Python code) | **PASS** (`4` chunks, `fb=1`) |
| **Time** | `nvidia/nemotron-3.5-super-vl:free` | `nvidia/nemotron-3.5-super-vl-120b-a12b` / `nvidia/nemotron-3-ultra-550b-a55b:free` | `~recursive/flint-latest:free` | OpenRouter + NVIDIA NIM | **PASS** (`4.54s`) | **PASS** (`7` chunks, `fb=0`) |
| **Soul** | `nvidia/nemotron-3-ultra-550b-a55b` | `nvidia/nemotron-3-ultra-550b-a55b:free` | `qwen/qwen4-35b-a3b` | NVIDIA NIM + OpenRouter | **PASS** (`1.63s`, returned `'12'`) | **PASS** (`1` chunk, `fb=0`) |

---

## 6. Security Fixes & Attack-Path Verification Results

Verified deterministically in `tests/test_phase5_hardening.py`:

| Security Control / Attack Vector | Implementation | Test Result |
|---|---|---|
| Cloud metadata SSRF (`169.254.169.254` HTTP/HTTPS), Loopback (`127.0.0.1`, `localhost`, `[::1]`), Private RFC1918 (`10.0.0.5`, `172.16.0.1`, `192.168.1.10`) | `validate_provider_base_url()` rejects all IP literals & internal hosts (`400`) | **PASS** (13 parametrized attack URLs) |
| Arbitrary external host / non-HTTPS / `ftp://` / embedded credentials / query strings | Strict per-provider host allowlist + `https` requirement (`400`) | **PASS** |
| DNS Rebinding (`getaddrinfo` resolving allowlisted host to `169.254.169.254`) | `validate_provider_base_url(..., check_dns=True)` verifies all resolved IPs are public global | **PASS** |
| HTTP `302` Redirect SSRF to metadata endpoint | `follow_redirects=False` on all `httpx.AsyncClient` requests (`3xx` blocked before redirect, key never sent) | **PASS** |
| Production JWT Auth (`THANOS_ENV=production`) | Missing token (`401`), malformed (`401`), `alg: "none"` (`401`), tampered signature (`401`), expired (`401`), wrong scope (`403`), WebSocket auth rejection (`WebSocketDisconnect` 1008), valid admin JWT (`200`), local mock URL blocked in prod (`400`) | **PASS** |
| Chunked transfer-encoding body limit (`> max_bytes` without `Content-Length`), invalid `Content-Length`, `Content-Type` | Pure ASGI `RequestSizeLimitMiddleware` returns `413` on oversized chunked streams, `400` on `-5`, `415` on non-JSON POST | **PASS** |
| Secret & account ID error redaction | `sanitize_error_detail()` strips `nvapi-*`, `sk-or-v1-*`, `Bearer ...`, `account '...'`, and `"user_id": "..."` | **PASS** |

---

## 7. Regenerate Persistence Test Results

- **Backend (`test_regenerate_reuses_user_turn_across_repeated_regenerations` — PASS):**
  - Initial prompt (`"Explain deductive logic"`) → `Answer v1` (`message_count == 2`).
  - Regenerate #1 (`replace_assistant_message_id="assistant-<exec1>"`) → `Answer v2`, `message_count == 2` (`1` user, `1` assistant).
  - Regenerate #2 (`replace_assistant_message_id="assistant-<exec2>"`) → `Answer v3`, `message_count == 2` (`1` user, `1` assistant).
- **Frontend Vitest (`App.test.tsx` — PASS):** Verified submitting `"Original reasoning question"` + 1st Regenerate + 2nd Regenerate sends `replace_assistant_message_id` cleanly, updates assistant response in place, and maintains `getAllByText('Original reasoning question').toHaveLength(1)`.
- **Live Browser + SQLite (`1440×900`, `http://localhost:5173/` — PASS):**
  - Prompt `"What is the capital of France?"` → `Nemotron 3 Ultra 550B (NIM)` → `2` articles (`1` user + `1` assistant).
  - Regenerate #1 → `2` articles total (`NO` duplicate user turn).
  - Regenerate #2 → `2` articles total (`NO` duplicate user turn).
  - Full `page.reload()` + History reload → `"What is the capital of France? 2 messages · auto"` loaded `2` articles (`1` user + `1` assistant), followed by clean persistent delete (`countAfterReload: 0`).

---

## 8. Circuit-Breaker & Half-Open Ranking Test Results

Verified in `test_half_open_model_demoted_behind_healthy_models_and_recovers_on_success` (`test_phase5_hardening.py`) and `test_six_stone_failover_scenarios_a_through_f` (`test_phase4_acceptance.py`):
- Failing primary (`priority=10`) trips `open`, transitions to `half_open` after cooldown, and is ranked **behind** healthy `closed` standby (`priority=20`): **PASS**.
- Single failed probe re-opens with exponential backoff rather than permanently disabling the model (`is_model_available()` returns `True` after next cooldown): **PASS**.
- Successful `half_open` probe (`record_success`) resets `consecutive_failures = 0`, `circuit_state = 'closed'`, restoring primary ranking: **PASS**.
- All Scenarios A–F (`429`, `402`, `5xx`, timeout, `401/403`, unsupported capability, empty completion, streaming recovery, deferred same-provider failover, all candidates failing) across all 6 Stones: **PASS**.

---

## 9. Backend & Frontend Regression Results

All verification commands executed **after final edits**:

| Suite / Check | Command | Exact Result | Status |
|---|---|---|---|
| **Backend Pytest** | `Set-Location d:\Projects\Thanos\backend; .\.venv\Scripts\pytest.exe -v` | **61 passed**, 1 Starlette httpx deprecation warning in `72.21s` | **PASS** |
| **TypeScript Check** | `Set-Location d:\Projects\Thanos\frontend; npx tsc --noEmit` | **0 errors** | **PASS** |
| **Frontend Vitest** | `Set-Location d:\Projects\Thanos\frontend; npm.cmd test -- --run` | **5 test files, 30 passed** in `10.10s` | **PASS** |
| **Production Build** | `Set-Location d:\Projects\Thanos\frontend; npm.cmd run build` | `vite build` succeeded in `12.03s` (`dist/`) | **PASS** |
| **Live 6-Stone Streaming** | `POST /api/chat/stream` across all 6 Stones (`task-1019`) | All 6/6 Stones reached `snap_success` (`1.58s–17.37s`) | **PASS** |
| **Live Browser Regression** | `1440×900` & `390×844` (`http://localhost:5173/`) | `0` console errors; `0` mobile overflow across Overview & Providers drawer (`3` tabs); Regenerate & History clean *(note 2 expected `HEAD /assets/gauntlet.glb` dev-reload `ERR_ABORTED` & 1 `DELETE` transition `ERR_ABORTED` where backend delete succeeded)* | **PASS** |

---

## 10. Remaining External Blockers

1. **Hugging Face Inference Billing (`BLOCKED` — External Account):** Live inference on Hugging Face Router returns `HTTP 402` (`Add a card and verify it with 3D Secure to get $0.10 in monthly Inference Providers credits...`). All dead HF models were removed from active routing so user requests never stall on HTTP 402.
2. **Upstream Multimodal `image_url` Screening (`BLOCKED` — External Upstream):** All 4 multimodal vision models (`nemotron-3.5-super-vl` & `nemotron-3-nano-omni` on NIM and OpenRouter) succeed on text chat & streaming, but live `data:image/png` `image_url` requests returned upstream NVIDIA `HTTP 503` (`content safety screening is temporarily unavailable`).
3. **Production Deployment Auth Integration Note:** Backend enforces strict HS256 JWT authentication when `THANOS_ENV=production` or `THANOS_REQUIRE_AUTH=true`. Prior to public browser exposure, pair the backend with an auth/session issuer or reverse-proxy Bearer token injection so browser clients attach valid JWTs (while local `development` continues working seamlessly without a login gate).

---

## 11. Final Readiness Verdict

**Verdict: PASS FOR STAGING / PRE-PRODUCTION — APPLICATION REMEDIATION COMPLETE**

Every code defect from Phase 4 (`DEF-P4-007`, `DEF-P4-009`, `DEF-P4-006`, `DEF-P4-008`) has been remediated and verified with live 6-stone execution (`6/6` `snap_success`), live UI Regenerate & History verification (`0` duplicate turns, `0` mobile overflow, `0` console errors), `61/61` backend pytest tests, `30/30` frontend Vitest tests, TypeScript check, and Vite production build. Public production cutover requires only external operational steps: setting `THANOS_ENV=production` with strong `THANOS_SECRET_KEY`/`THANOS_JWT_SECRET`, wiring client JWT delivery for browser users, and adding Hugging Face billing credits if Hugging Face Inference is desired alongside NVIDIA NIM and OpenRouter.
