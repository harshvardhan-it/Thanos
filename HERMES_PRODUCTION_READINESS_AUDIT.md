# THANOS — Independent Production Readiness Audit

**Project:** THANOS — Infinity Gauntlet AI Platform (`v0.5.0`)
**Location:** `D:\Projects\Thanos`
**Audit mode:** STRICT READ-ONLY inspection and verification
**Audit date:** 2026-12-23 (India Standard Time)
**Auditor role:** Principal Architect / Backend-Frontend / AI Infrastructure / Security / DevOps-SRE / DBA / Performance / QA Lead
**Deliverable:** This report, plus `HERMES_PRODUCTION_BLOCKER_REGISTER.md`, `HERMES_DEPLOYMENT_READINESS_CHECKLIST.md`, and `HERMES_FINAL_VERDICT.md`.

---

## 0. VERDICT IN ONE PARAGRAPH

**THANOS is not ready for public production, and it is not ready for uncontrolled staging.** The core orchestration, failover, streaming, persistence, and UI foundations are real and largely well tested: all 76 backend tests and all 33 frontend tests pass, TypeScript is clean, the production build succeeds, and an isolated live instance completed a full mock-provider execution, restart-persistence check, and security probes. Anonymous admin escalation and cross-user execution-log exposure (the first two reported problems) have now been remediated; however, significant blockers remain, including the provided Render deployment's lack of persistent disk, managed database/backup strategy, placeholder CORS/backend URLs, proxy-header configuration, and a health endpoint that returns HTTP 200 even when the database is degraded. There is also no git history or tagged release, so safe rollback is not currently possible. **Final verdict: A. NOT READY** (see `HERMES_FINAL_VERDICT.md`).

> **Post-fix update (2026-12-23):** The three reported issues are fixed and regression-tested: registration/login no longer grant admin (`is_admin` defaults 0; admin via `scripts/create_admin.py`), `GET /api/executions` is removed (404), and per-user/per-IP/global chat quotas plus registration limits/invite codes and per-request attachment/history size caps now protect inference spend and bound large requests. The remaining P0/P1 blockers — ephemeral SQLite/no backup, placeholder deployment/health, monitoring, VCS/rollback, persistent spend ledger/multi-worker counters, proxy/XFF hardening — are unchanged. Overall verdict remains A. NOT READY for public production. Full backend suite: 76 passed.

---

## 1. SCOPE, RULES AND EVIDENCE DISCIPLINE

### 1.1 What this audit did

- Read the repository, all Phase 1–5 reports, the visual audit, deployment templates, CI, schemas, routes, orchestration, providers, persistence, frontend auth/streaming/3D code, and tests.
- Inspected `git status`/`git log`; confirmed the repository has **no commits** and the entire project is untracked.
- Ran the existing non-destructive checks:
  - `backend/.venv/Scripts/pytest.exe -v` → **65 passed, 1 warning, 83.10 s, exit 0**.
  - `npx.cmd tsc --noEmit` → **exit 0, 0 errors**.
  - `npm.cmd test -- --run` → **5 test files / 33 tests passed, 12.77 s, exit 0**.
  - `npm.cmd run build` → **exit 0**, built in 14.72 s.
- Started an isolated audit instance with a **temporary SQLite database**, a local mock OpenAI-compatible provider, dummy keys, and `THANOS_REQUIRE_AUTH=true`. No production data, real provider credentials, or external accounts were used.
- Executed live API probes for authentication, registration/scope, cross-user log exposure, SSRF URL validation, oversized requests, chunked-body limits, rate limiting, `X-Forwarded-For` behaviour, login brute force, restart persistence, and production secret enforcement.
- Checked production-config startup failures for missing/short secrets.
- Performed a browser smoke test of the production build at 390×844 and 1440×900 (login page, horizontal overflow, canvas count).
- Did **not** modify source, configuration, environment files, database records/schemas, migrations, dependencies, or deployments. Did **not** push, deploy, or consume real inference credits.

### 1.2 Evidence labels used below

| Label | Meaning |
|---|---|
| `LIVE` | Executed against the isolated audit instance with real HTTP/WebSocket behavior. |
| `TEST` | Existing test suite passed (or a specific test asserts the behavior). |
| `CODE` | Direct source inspection; behavior is deterministic from the code. |
| `PRIOR` | Claimed by a Phase report or visual audit; not independently re-executed in this session. |
| `NOT VERIFIED` | Could not be checked without external credentials, deployment, or destructive/live-provider calls. |

### 1.3 Secrets

`D:\Projects\Thanos\.env` exists and contains real credentials. It is gitignored (`.gitignore:2`), but it was **not printed or copied**. The audit instance explicitly overrode provider keys to empty and used dummy values. If this working tree or any artifact has been shared, rotate every key in `.env` and treat them as exposed. No secret values appear in this report.

---

## 2. CURRENT PROJECT STATE

### 2.1 Repository and history

- Branch: `master`.
- `git log`: **fatal: your current branch 'master' does not have any commits yet**.
- `git status --short`: the entire project is untracked (`backend/`, `frontend/`, reports, `render.yaml`, `vercel.json`, `.github/`, etc.). There is no commit, tag, release, or diff-based rollback point.
- `.env` is present and gitignored; `.env.example` contains placeholders only.
- `backend/data/thanos.db` exists locally but is gitignored (`backend/data/`).

**Implication:** Every change is currently an uncommitted working-tree state. Rollback means restoring files/backups, not reverting a commit. This is a P1 operational gap for any real deployment.

### 2.2 Entry points and architecture

- Backend: FastAPI app in `backend/app/main.py`; Uvicorn in `backend/Dockerfile:20`; routes under `backend/app/api/routes/`; orchestration in `backend/app/orchestration/`; providers in `backend/app/providers/`; persistence in `backend/app/conversations/service.py` and `backend/app/core/database.py`.
- Frontend: React 18 + TypeScript + Vite 6 + Tailwind 4 + Framer Motion + GSAP + React Three Fiber; entry `frontend/src/main.tsx`, app `frontend/src/App.tsx`; build output `frontend/dist`.
- Database: SQLite via `aiosqlite` at `backend/data/thanos.db` by default (`backend/app/core/config.py:36`, `database.py:11-117`).
- Providers: NVIDIA NIM, OpenRouter, Hugging Face Inference Router (`backend/app/providers/`).
- Model registry: SQLite `model_registry` with capabilities, role/priority, context window, modalities, and `api_config` (`database.py:68-82`).
- Execution: `OrchestrationEngine.stream_events` → `TaskRouter` → `FailoverManager` → provider adapters → optional synthesis → persistence/events (`backend/app/orchestration/engine.py:213-912`).
- Reports: `THANOS_PHASE_1..5_*.md` and `THANOS_COMPLETE_VISUAL_AUDIT.md` are historical evidence, not truth. Their test counts are stale in places (Phase 5 claims 61 backend / 30 frontend; this audit measured **65 / 33**).

### 2.3 Environment and deployment assets

- `render.yaml`: Render Docker web service, free plan, `THANOS_ENV=production`, `THANOS_SECRET_KEY` sync:false, CORS placeholder `https://your-thanos-frontend.vercel.app`, provider keys sync:false. **No disk, no managed database, no proxy/workers/health-status configuration.**
- `vercel.json`: Vite build, `/api/(.*)` rewrite to `https://your-thanos-backend.onrender.com` (placeholder), SPA fallback.
- `backend/Dockerfile`: Python 3.11-slim, copies `app`, creates `/app/data`, runs single `uvicorn` on `0.0.0.0:8000` as root. No `--proxy-headers`, `--forwarded-allow-ips`, workers, healthcheck, non-root user, or read-only root filesystem.
- `.github/workflows/ci.yml`: runs on `push`/`pull_request` to `main`, but the repo is `master` with no commits; CI would not run as configured.
- `README.md` itself says deployment templates are placeholders and not remotely provisioned/verified.

---

## 3. VERIFICATION LOG (ACTUAL RESULTS)

| Check | Command / method | Result | Status |
|---|---|---|---|
| Backend tests | `backend/.venv/Scripts/pytest.exe -v` | **65 passed, 1 warning (Starlette httpx deprecation), 83.10 s, exit 0** | PASS |
| TypeScript | `npx.cmd tsc --noEmit` | exit 0, 0 errors | PASS |
| Frontend unit/component tests | `npm.cmd test -- --run` | 5 files / 33 tests passed, 12.77 s, exit 0 | PASS |
| Production build | `npm.cmd run build` | exit 0, 14.72 s; chunks incl. vendor-three 683.90 kB (176.32 kB gzip), vendor-r3f 369.58 kB (118.36 gzip), vendor-markdown 346.54 kB (105.29 gzip), index 115.19 kB (33.95 gzip) | PASS (performance note P3) |
| Unauthenticated protected routes | Live: `GET /api/providers`, `POST /api/chat/execute`, `GET /api/executions` | **401** each | PASS (with auth enabled) |
| Self-registration scopes | Live: register `auditalice` | **201**; JWT claims `scopes: ["orchestrate","admin"]` | **FAIL (P0-01)** |
| Cross-user log read | Live: user B `GET /api/executions` after user A execution | **200**, count=1, includes A's `conversation_id`, `status`, `actual_model_id`, `error_detail` | **FAIL (P1-01)** |
| Cross-user conversation read | Live: user B `GET /api/conversations/{A's id}` | **404** | PASS (owner scoping works for conversations) |
| Restart persistence | Live: kill API, restart with same temp DB, re-fetch conversation | **200**, `message_count: 2`, roles `['user','assistant']`; B still **404** | PASS |
| SSRF provider URLs | Live: metadata IP, RFC1918, plain HTTP internal, unlisted host, lookalike host | all **400** | PASS |
| Oversized history | Live: 4.77 MB / 50 turns × 100 KB with 2M-context mock model | **200** (accepted; only context/body limits applied) | **FAIL for cost/resource controls (P1-02)** |
| Prompt length | Live: 100,001-char prompt | **422** | PASS |
| Chunked body limit | Live: 11 MB chunked, no Content-Length | **413** with exact limit message | PASS |
| Rate limit | Live: 140 requests to `/api/chat/stream` with fixed XFF | **401 ×120, 429 ×20**, first 429 at request 121 | PASS for per-identifier limit |
| Rate-limit bypass via XFF | Live: 130 requests with unique XFF, no auth | **401 ×130, no 429** | **FAIL / risk (P1-03)** — shows the bucket is keyed by the forwarded/socket identity and can be split/spoofed when trusted |
| Login brute force | Live: 20 bad logins | **401 ×20, no 429** | **FAIL (P2-03)** — no login rate limit/lockout |
| Production secret enforcement | Startup with `THANOS_ENV=production`, no secret | **ValidationError: THANOS_SECRET_KEY must be configured…** | PASS |
| Production weak secret | Startup with 5-char secret | **ValidationError: must be at least 16 characters** | PASS |
| Browser smoke (login) | Built preview at 390×844 and 1440×900 | `innerWidth == scrollWidth` (no H-overflow); 0 canvas on login page; login UI rendered | PASS (smoke only) |
| Real-provider inference | Not attempted (credits/consent) | **NOT VERIFIED** in this session; prior reports claim live NIM/OpenRouter probes, HF 402, multimodal upstream 503 | EXTERNAL / PRIOR |
| Full 7-viewport interactive browser matrix | Not independently re-run | **PRIOR** (Phase 1–3 evidence); smoke only here | PARTIAL |
| Load/concurrency soak | Not run | **NOT VERIFIED** | OUT OF SCOPE |

### 3.1 Live audit instance details

- Isolated DB: temporary `audit3.db`; provider pointed at a local mock on `127.0.0.1:8768/v1`; dummy key `audit-dummy-key`; `THANOS_ENV=development`, `THANOS_REQUIRE_AUTH=true`, ephemeral JWT secret, real provider keys explicitly empty.
- The mock logged the exact provider request bodies, which was used to prove history role forwarding.
- No real API credits were consumed. The mock returns a deterministic string and streams chunks.
- After probes, the API/mock/preview processes were temporary and outside the repository.

---

## 4. DOMAIN ASSESSMENTS

Scores are 0–10 and are **not** a substitute for the blocker register. A high score never hides a P0/P1.

### A. Application architecture — 7/10

**Verified:** clear frontend/backend separation; provider adapters share an OpenAI-compatible transport; async FastAPI/HTTPX; staged execution events; startup/shutdown lifecycle; configuration validation; layered tests. `main.py:28-91` wires lifespan, CORS, size/rate middleware, routers, and a sanitized 500 handler. `engine.py:213-912` implements the full user→router→stone→provider→failover→synthesis→persistence path.

**Weaknesses:** process-local state (`_ACTIVE_EXECUTIONS` in `engine.py:50-85`, provider cooldowns in `circuit_breaker.py:80-87`) prevents safe horizontal scaling; `/api/executions` has no owner filter; `history` is trusted as supplied; there is no explicit API contract schema/OpenAPI gate beyond Pydantic; some routes duplicate auth dependencies. Hidden localhost assumptions exist in dev defaults (`config.py:37`, `vercel.json`/`render.yaml` placeholders) but not in the production code path.

**Not verified:** multi-worker/horizontal behavior, deadlock/race soak, API contract compatibility matrix.

### B. AI orchestration and Infinity Stones — 7/10

**Verified:** six stones and routing logic exist; capability detection, manual routing, circuit breaker, failover, partial-stream protection, and parallel synthesis are implemented and covered by 65 tests. Live mock execution produced `snap_success` and persisted 2 messages. Phase 5 reports a per-stone primary/standby matrix with live NIM/OpenRouter probes, but those are `PRIOR`, not re-run here.

**Weaknesses / risks:**
- Provider diversity is effectively two usable providers in the reported environment (NIM + OpenRouter); Hugging Face is blocked by HTTP 402 billing. A single provider outage is survivable via failover; loss of both usable providers is a total outage by design.
- Multimodal `image_url` was blocked upstream by NVIDIA content-safety 503 in prior probes; text/streaming passed.
- `use_all_stones` can fan out to six models, increasing cost/latency; no per-user budget.
- Real model IDs/capabilities were not re-verified this session; model health/circuit state is SQLite-backed and process-local for provider cooldowns.
- The mock only proves transport/orchestration, not model-specific capabilities, context limits, or streaming edge cases.

**Not verified:** current live inference on every registered model, real multimodal safety behavior, provider failover under real outages, cost per stone.

### C. Security — 4/10

**Verified:** HS256-only JWT verification with exp/subject/signature checks; `alg:none` and tampered/expired tokens rejected live (401); SSRF URL allowlist/private-IP/redirect blocking live (400); chunked size limit live (413); conversation ownership scoping live (B gets 404); provider keys encrypted at rest (AES-GCM, tested); masked keys in public views; sanitized 500 handler; production secret startup enforcement.

**Critical gaps:** anonymous registration grants `admin` (P0-01); `/api/executions` is global (P1-01); `history` roles are unvalidated (P2-01); token storage is `localStorage` with no CSP and 7-day lifetime (P2-02); no login rate limit/lockout (P2-03); admin scope is effectively “every user” (P0-01/P1-04); dev-mode `require_scope` returns `None` when no principal, so admin endpoints are open if auth is disabled/misconfigured (`auth.py:256-272`); deployment lacks proxy/header configuration, making rate-limit identity and spoofing topology-dependent (P1-03).

**Not verified:** CSRF (not applicable to Bearer in browser, but cookie migration would need it), XSS in rich markdown/HTML rendering, dependency CVEs, secrets in logs (no log values printed), WAF/bot protection, MFA.

### D. Database and persistence — 5/10

**Verified:** SQLite schema with foreign keys, owner-scoped conversations, cascade delete, transactional message appends/replacements, restart persistence (2 messages survived restart), unique IDs, and migration via additive `ALTER TABLE`/`CREATE INDEX IF NOT EXISTS`. Tests cover CRUD, search, rename, cascade delete, concurrency/duplicate guard, and partial-stream persistence.

**Weaknesses:** single SQLite file with no WAL/busy_timeout/backup configuration (`database.py:197-207`); additive startup migrations are not versioned and assume a single worker/process; no restore drill; no managed backup; `/api/executions` has no owner scope; concurrent regenerations for the same conversation are not serialized (only identical `client_request_id` is guarded, `engine.py:50-85`); legacy rows with `owner_id='legacy-local'` would be invisible to JWT users (schema default vs `DEFAULT_LOCAL_USER_ID='default-local'`).

**Not verified:** crash-consistency under power loss, backup/restore timing, DB lock behavior under concurrent writes, multi-node recovery.

### E. Frontend and user experience — 8/10

**Verified:** production build and 33 tests pass; TypeScript clean; login page renders at 390×844 and 1440×900 with no horizontal overflow; 0 canvas on login; component tests cover streaming without duplication, regenerate without duplicating the user turn, account isolation, drawer/health tab, and all-stones routing. Phase reports claim full 7-viewport matrices and live browser regressions.

**Weaknesses:** token in `localStorage` (XSS exfiltration), no CSP, external Google Fonts, 7-day token lifetime, no refresh/rotation; `streamChatExecution` parses NDJSON without per-line error handling (`api.ts:278-298`), so one malformed line can abort the stream; history is capped to the last 10 messages client-side (`App.tsx:359-364`), silently dropping older context; no per-attachment size/client quota (the server body cap is the only backstop); no offline/retry UX for stream interruption.

**Not verified:** full interactive matrix across all seven viewports in this session, screen-reader/axe audit, touch/gesture audit, real device GPU performance, visual regression after the latest build.

### F. 3D rendering and animation — 8/10

**Verified:** code has a single shared Canvas pattern, context-loss/restore handling, disposal of cloned gems/GSAP timelines, preallocated camera vectors, reduced-motion paths, and a WebGL fallback. Build/test pass. Phase 3 reports a 5-second normal-motion snap capture and multi-viewport checks.

**Weaknesses:** bundle is heavy for mobile (vendor-three 683.9 kB raw / 176.3 kB gzip, vendor-r3f 369.6 / 118.4, vendor-markdown 346.5 / 105.3); initial 3D chunk is lazy but substantial; `OptionalValidatedGlb` uses `useGLTF` without explicit unload/dispose (cached asset is intentional, but memory on low-end mobile is a concern); no independent frame-time/memory/GPU measurement this session; visual analysis of screenshots was blocked by unavailable vision credits.

**Not verified:** sustained FPS/frame time on RTX 3050 4 GB vs mobile GPUs, memory leaks over long sessions, thermal/battery impact, actual 5-second snap playback on the user's hardware, accessibility of animation controls.

### G. Performance and scalability — 6/10

**Verified:** production build succeeds; tests cover concurrent execution/duplicate guard and partial streams; mock execution latency ~0.6–0.7 s including orchestration; rate limit 120/min per identifier; body cap 10 MB; per-model timeout 35 s; same-model retries 1 plus failover.

**Weaknesses:** no load test, no per-user quota, no spend cap, no queue/backpressure; 10 MB bodies are buffered in memory (`middleware.py:66-99`); parallel six-model fan-out and 35 s timeouts can amplify cost/latency; rate limit is per IP/forwarded identity and not per user; SQLite writes serialize; no provider connection pooling (a new `httpx.AsyncClient` per request in `base.py:344/422`), which adds TLS/setup overhead; no cache for catalogs/model health beyond DB.

**Not verified:** throughput/p99 under concurrent users, provider connection reuse, GPU/CPU/memory usage, cost per 1k tokens, behavior at 100+ concurrent streams.

### H. Deployment and infrastructure — 3/10

**Verified:** Docker build/run path exists; production secret enforcement works (missing/short secret fails startup); CORS is explicit; provider URL validation is strict; SQLite works locally and across restart.

**Critical gaps:** no persistent disk/managed DB (P0-02); placeholder CORS/backend URLs (P1-04); no proxy headers/forwarded IP trust (P1-03); single worker and process-local state (P2-05); health returns 200 with `degraded` DB (P1-05); runs as root, no read-only root/no healthcheck/no graceful shutdown wiring (P2-06/P3); no CI on the actual branch/no commits (P3-02); no rollback point (P1-06).

**Not verified:** actual Render/Vercel deployment, TLS termination, real proxy headers, cold start, spin-down/spin-up data behavior, horizontal scaling, container resource limits, image scanning.

### I. Testing quality — 8/10

**Verified:** 65 backend tests and 33 frontend tests pass; tests cover SSRF/DNS/redirects, JWT/scope/WebSocket auth, chunked limits, error sanitization, regenerate persistence, half-open recovery, seeder filtering, health reconciliation, per-user conversation isolation, concurrent execution/duplicate guard, partial-stream interruption, and config/secret hygiene. The suite is not purely mock-permissive: several tests use live-ish FastAPI TestClient flows and a mock OpenAI server.

**Coverage gaps (real):** no test for `/api/executions` ownership, self-registration scope, history role validation, per-history-turn/attachment size limits, XFF/rate-limit topology, production deployment disk/backup/restore, health-status code, multi-worker behavior, or real-provider failover. Many tests use mocks; they prove logic, not live provider behavior.

**Not verified:** mutation coverage, fuzz testing, dependency/SCA/SAST, accessibility automation, browser visual regression, load testing.

---

## 5. CRITICAL PRODUCTION QUESTIONS (1–18)

| # | Question | Answer | Evidence / status |
|---|---|---|---|
| 1 | Can an unauthenticated user access sensitive operations? | **Yes, via self-registration.** Anyone can `POST /api/auth/register` and receive a token with `admin`. Protected routes themselves return 401 without a token. | LIVE: registration 201, scopes include `admin`; B deleted A's model 204. In dev with auth disabled, admin routes are also open (`auth.py:256-272`). P0-01. |
| 2 | Can a user manipulate provider configuration to cause SSRF? | **Not through the validated update path.** Metadata IP, RFC1918, loopback, plain HTTP, unlisted hosts, lookalikes, embedded credentials, query/fragment, and redirects are rejected (400). Outbound calls re-validate with DNS. Residual TOCTOU/DNS-rebinding between validation and connect is possible; IP pinning would harden it. | LIVE: five attack URLs 400. CODE: `security.py:48-123`, `base.py:178-193`. Residual P2-08. |
| 3 | Can API keys leak through frontend responses, logs, or errors? | **Not observed in tested paths.** Provider views mask keys; 500 handler is generic; error extraction redacts tokens/account IDs. But `api_config` is returned in `ModelEntry`, so if a key is ever stored there it would leak; registration/admin can write arbitrary `api_config`. No secret was printed by this audit. | CODE/TEST: `config_manager.py:154-167`, `base.py:196-223`, `models.py:25-38`, `routes/models.py:40-52`. Add a regression test asserting no key material in `/api/models` and logs. P3-04. |
| 4 | Can a provider outage cause the entire AI platform to become unavailable? | **One provider outage: no, failover should work.** **All usable providers unavailable: yes, total outage** (by design). HF is currently blocked by 402, leaving NIM + OpenRouter as the practical diversity. | TEST: six-stone failover A–F, 402/429/5xx/timeout/401/empty/partial cases. PRIOR: live per-stone matrix. External dependency limitation. |
| 5 | Can the system return false success after failed inference? | **No observed path.** A `complete`/`snap_success` event is emitted only after a non-empty provider response; all-fail yields `error` and an empty assistant row/log. Partial streams persist partial content and a `partial_interrupted` status, not a false full success. | CODE `engine.py:581-676`; TEST `test_partial_stream_interruption_preserves_partial_text_and_does_not_splice`, empty-completion failover. |
| 6 | Can concurrent requests cause duplicated or corrupted conversation data? | **Identical `client_request_id` is guarded** per process. **Different regenerate requests for the same conversation are not serialized**; concurrent appends/updates could race, and SQLite write locking may produce errors under load. No live concurrency soak. | CODE `engine.py:50-85, 213-912`; TEST duplicate guard/concurrent execution. P2-04. |
| 7 | Can interrupted streaming leave inconsistent execution state? | **Partial content is persisted and logged as `partial_interrupted`**; the user turn is not duplicated; no spliced fallback. If the client disconnects before any assistant row, the conversation can be left with an unanswered user turn (UX/consistency, not corruption). | CODE `engine.py:603-676`; TEST partial-stream test. P3-05. |
| 8 | Can retries create uncontrolled API usage or cost? | **Yes, within bounded per-request retries.** Same-model retries (1) plus failover across candidates and six-way parallel fan-out can multiply provider calls. There is no per-user/day budget, spend cap, or quota; 4.77 MB / 50 turns was accepted with a large-context model. Rate limit is per identifier and can be split via XFF when trusted. | LIVE: 4.77 MB/50 turns 200; 120/min then 429; unique XFF no 429; fixed XFF 429 at 121. CODE `failover_manager.py:86-117`, `engine.py:792-849`, `middleware.py:113-153`. P1-02/P1-03. |
| 9 | Can a user exhaust server resources? | **Yes, partially.** A 10 MB body is buffered in memory per request; 50 history turns/attachments are allowed without per-item limits; 10 MB plus concurrency can exhaust memory/CPU. Chat rate limit is 120/min per identifier; login is unlimited. The mock showed 4.77 MB accepted. | LIVE 4.77 MB 200; 11 MB chunked 413; 20 logins 401 no 429. CODE `middleware.py:17-99`, `schemas/execution.py:41-59`. P1-02/P2-03. |
| 10 | Can a database failure corrupt or lose conversations? | **Not observed in normal operation.** SQLite commits per write; restart persistence passed. But a DB failure during a request can leave a user message without an assistant row; no backup/restore was tested; ephemeral deployment loses the whole file on redeploy. | LIVE restart 200/2 messages. CODE `database.py:197-207`, `engine.py:524-579`. P0-02/P2-04. |
| 11 | Can the application restart and recover cleanly? | **Yes for the audited single-instance SQLite flow:** conversations/messages survived a full API restart and remained owner-scoped. In-flight executions are process-local and would be lost on restart; no graceful drain/rollback of partial executions. | LIVE kill/restart/check. CODE `main.py:28-46`, `engine.py:787-790`. P2-06. |
| 12 | Can the application operate securely with real production domains? | **Not as configured.** CORS/backend URLs are placeholders; no proxy header/trust config; no persistent disk; health returns 200 when degraded; registration is open. With correct secrets/CORS/proxy config and the P0/P1 fixes, the code can operate, but the templates are not production-ready. | CODE `render.yaml:14-15`, `vercel.json:12-16`, `Dockerfile:20`, `health.py:38-53`; README admits placeholders. P0-02/P1-04. |
| 13 | Is production authentication actually functional from browser to backend? | **Mechanism works:** no token → 401; valid token → 200; tampered/expired/alg-none → 401; user scoping works. Browser delivery uses `localStorage` Bearer tokens, no CSP, 7-day lifetime; production wiring must ensure the frontend sends the token and CORS allows the exact origin. Not verified against a real deployed domain. | LIVE API probes; CODE `api.ts:21-60`, `index.html:1-19`, `auth.py`. P2-02. |
| 14 | Are all six stones usable with verified models? | **Prior evidence: yes for text/streaming across six stones with NIM/OpenRouter; HF blocked by 402; multimodal upstream 503.** This session: orchestration verified with a mock, not real models. Real per-stone model verification is **PRIOR/NOT VERIFIED** here. | PRIOR Phase 5 matrix; TEST failover; LIVE mock. External limitation. |
| 15 | Is monitoring sufficient to diagnose production failures? | **No.** Health/metadata endpoints exist, but no metrics/traces/alerting/error reporting; `/api/health` returns 200 with `degraded`; no log aggregation/retention; no per-user or cost telemetry; no audit log of admin actions. | CODE `health.py:14-53`, `health_monitor.py:51-200`, `main.py:75-81`. P1-05. |
| 16 | Can the deployment be rolled back safely? | **No current safe rollback.** No git commits/tags/release artifacts; no DB migration/backup/restore plan; additive startup migrations and SQLite file make schema/data rollback risky. P1-06. | `git log` no commits; `git status` all untracked; `database.py:130-194`. |
| 17 | Is there a realistic database backup and recovery strategy? | **No.** No backup job, no WAL/archive, no restore drill, no managed DB, no RPO/RTO. SQLite local file only. P0-02. | `render.yaml` no disk; `Dockerfile:16`; `database.py`. |
| 18 | Are external provider dependencies clearly handled when unavailable? | **Code handles failover/circuit breaking/retries and partial streams; provider-specific availability is external.** HF 402 and NVIDIA multimodal 503 are documented external blockers; no real outage was induced this session. | PRIOR/tests; LIVE mock only. External dependency limitation. |

---

## 6. FINDINGS

Legend: **C** = confirmed by live/test evidence; **S** = suspected/risk from code or platform behavior; **U** = unverified assumption; **X** = external dependency limitation; **O** = optional improvement.

### P0 — Critical

#### P0-01 — Anonymous self-registration grants `admin` (confirmed, security)

- **Category:** Authentication / authorization / privilege escalation.
- **Files:** `backend/app/api/routes/auth.py:36-78` (register issues `scopes=("orchestrate","admin")` at lines 69-74); `backend/app/core/auth.py:256-272` (`require_scope` trusts the token claim); `frontend/src/components/LoginPage.tsx:91-104,171-186` (public “Create Account”).
- **Evidence:** LIVE registration returned 201; decoded JWT payload contained `scopes: ["orchestrate","admin"]`. LIVE user B deleted user A's model with `DELETE /api/models/mock-chat-2` → 204. The frontend explicitly offers registration with no invite/approval.
- **Root cause:** Registration is public and mints the same admin scope as login; there is no role column, invite code, approval flow, or default non-admin scope.
- **Impact:** Any anonymous visitor can create an account, obtain admin, modify/delete the shared model registry, change provider settings (subject to URL validation), and disrupt other users. In a multi-tenant deployment this is full tenant admin. It also enables spam/account abuse.
- **Reproduction:** `curl -X POST /api/auth/register -H 'Content-Type: application/json' -d '{"username":"x","password":"xxxxxxxx"}'`; decode token or call an admin endpoint (e.g., `DELETE /api/models/{id}` owned by another user).
- **Recommended correction:** Disable public registration or require invite/approval; add an explicit `role` (`user`/`admin`) and issue `orchestrate` only on register; require `admin` claim/role for provider/model mutation; optionally require email verification. Add a test that a newly registered user cannot delete/update models/providers.
- **Verification:** Register → assert scopes lack `admin`; attempt admin mutation → 403; approved admin account can still administer.
- **Confidence:** High.

#### P0-02 — Ephemeral SQLite, no persistent disk/managed DB/backup/restore (confirmed, data loss)

- **Category:** Database / deployment / data durability.
- **Files:** `render.yaml:1-21` (no `disk`/`mountPath`, no database service); `backend/Dockerfile:16-20` (creates `/app/data`, no volume); `backend/app/core/database.py:11-117,130-194,197-207` (SQLite file, additive startup migrations, no WAL/backup); `README.md:127-133` (templates not deployed).
- **Evidence:** CONFIG: no persistent disk or Postgres service; SQLite is a local file. LIVE restart within the same container/temp DB passed, but that does not test redeploy/container replacement. No backup/restore command or drill exists.
- **Root cause:** The architecture assumes a persistent local filesystem; the Render template does not provide one, and the app has no DB migration/backup orchestration.
- **Impact:** Redeploy, restart, crash, or free-tier spin-down can erase all users/conversations/provider settings. No RPO/RTO. Recovery would require manual file restoration from an unknown backup.
- **Reproduction:** Deploy the template, create a conversation, redeploy/restart the service, check history; or inspect Render service disk settings (none configured).
- **Recommended correction:** Use managed PostgreSQL (recommended) with migrations, automated backups/PITR, and a restore drill; if SQLite must remain, attach a persistent volume and run scheduled encrypted backups with tested restores. Move state/queues off-process before scaling. Define RPO/RTO.
- **Verification:** Deploy to staging, create data, redeploy/restart, verify persistence; restore a backup into a clean environment and verify row counts/checksums; measure RPO/RTO.
- **Confidence:** High (config/platform fact).

### P1 — High-impact production blockers

#### P1-01 — Any authenticated user can read all execution logs (confirmed, cross-tenant exposure)

- **Category:** Authorization / data privacy / telemetry.
- **Files:** `backend/app/orchestration/engine.py:875-912` (`SELECT * FROM execution_logs` with no owner filter); `backend/app/api/routes/chat.py:193-200` (`/api/executions` only `require_authenticated`); schema includes `conversation_id`, `message_id`, `error_detail` (`schemas/execution.py:109-126`).
- **Evidence:** LIVE user A completed an execution; user B `GET /api/executions?limit=10` returned 200 with count=1 and A's `conversation_id`, `status`, `actual_model_id`, and (in a prior failed run) `error_detail`. User B could not read A's conversation directly (404), so the leak is telemetry/linkage, not full chat content.
- **Root cause:** The log query and endpoint are global; ownership is enforced only on conversations/messages, not execution logs.
- **Impact:** Cross-tenant metadata leakage (who used the system, when, which conversation/model, failure details) and reconnaissance for targeted attacks. If `error_detail` ever includes prompts or account data, impact increases.
- **Reproduction:** Two accounts; A executes; B calls `GET /api/executions`; observe A's `conversation_id`/status.
- **Recommended correction:** Add `owner_id` to execution logs (or join conversations) and filter every query by the JWT subject; return only the caller's logs; require an explicit admin/audit scope for global logs; redact `error_detail`/free text by default; add tests for cross-tenant access.
- **Verification:** A executes, B calls `/api/executions` → empty/403; admin explicit scope can see global logs; test both.
- **Confidence:** High.

#### P1-02 — Unbounded per-turn/attachment size and no per-user spend/quota enable cost/resource exhaustion (confirmed, live 4.77 MB accepted)

- **Category:** Resource exhaustion / cost control / input validation.
- **Files:** `backend/app/schemas/execution.py:41-59` (`history` max 50 but no per-content max; `attachments` max 10 but no size/content cap; prompt max 100000); `backend/app/core/middleware.py:17-99` (buffers up to 10 MB in memory); `backend/app/orchestration/engine.py:792-849` (parallel up to 6 models, 35 s); `backend/app/orchestration/failover_manager.py:86-117` (retries); `backend/app/core/config.py:49-50` (10 MB/120 defaults).
- **Evidence:** LIVE 4.77 MB / 50 × 100 KB history accepted (200) after raising the mock model context to 2,000,000; 11 MB chunked body → 413; prompt 100,001 → 422. The 10 MB cap is global per request, not per user/day; no spend/quota.
- **Root cause:** Limits are only global body/prompt/model-context; there is no per-turn, per-attachment, per-user, or per-tenant quota, and no spend cap.
- **Impact:** A caller can force large provider payloads and parallel/multi-model costs, exhaust memory/CPU, and consume free-tier quota. With multiple IPs or XFF splitting, aggregate cost can be significant.
- **Reproduction:** Send 50 × 100 KB history with a large-context model → 200; send 11 MB chunked → 413; repeat across identifiers.
- **Recommended correction:** Enforce max per history turn/attachment (bytes/tokens), total input tokens, per-user/per-day requests and spend, concurrency limits, and provider budgets; stream/parse without buffering 10 MB; return 413/422 early; add alerts at spend thresholds.
- **Verification:** Oversized per-turn/attachment → 413/422; per-user quota → 429/402 after N; load test memory/latency; spend alert test.
- **Confidence:** High.

#### P1-03 — Rate limiting is per resolved client identity and depends on proxy/XFF trust; login is unlimited (confirmed/mixed)

- **Category:** Abuse / rate limiting / deployment configuration.
- **Files:** `backend/app/core/middleware.py:102-153` (bucket key `request.client.host`, paths `/api/chat/execute`, `/api/chat/stream`, `/test`); `backend/Dockerfile:20` (uvicorn without `--proxy-headers`/`--forwarded-allow-ips`); `backend/app/api/routes/auth.py:81-112` (login has no limiter); `backend/app/core/config.py:50` (120/min).
- **Evidence:** LIVE: 140 requests with a fixed XFF → 401 ×120 then 429 ×20 (first at 121). LIVE: 130 requests with unique XFF and no auth → 401 ×130, no 429, showing the bucket is split by the forwarded identity when the peer is trusted. LIVE: 20 bad logins → 401 ×20, no 429. CODE: login is not in `_is_rate_limited_path`.
- **Root cause:** The limiter is a single in-process per-IP/forwarded-IP sliding window; it is not per-user, not distributed, and does not cover login/registration/model/provider catalog endpoints. Uvicorn's proxy/XFF trust is not explicitly configured in the container, so the identity behind a production proxy depends on the platform/network.
- **Impact:** An attacker can rotate XFF (where trusted) to bypass chat limits, or many users behind one proxy IP share one bucket and can lock each other out. Login brute force is unlimited. No distributed rate limit/lockout.
- **Reproduction:** Send 130 requests with unique XFF (no 429) vs fixed XFF (429 at 121); attempt 20 logins (all 401). Deploy behind the intended proxy and inspect the effective client IP.
- **Recommended correction:** Put a trusted reverse proxy/API gateway in front with per-IP/per-user quotas; configure uvicorn `--proxy-headers --forwarded-allow-ips=<exact proxy CIDRs>` (or equivalent) and strip inbound XFF; rate limit login/registration with lockout/backoff; use a shared store (Redis) if multiple workers; add per-user quotas after auth; return `Retry-After`.
- **Verification:** Through the production proxy, confirm the rate-limit key is the real client IP and XFF spoofing does not bypass; login N attempts → 429/lockout; multi-worker consistency test.
- **Confidence:** Medium-High (live behavior confirmed; production topology needs deployment verification).

#### P1-04 — Deployment templates are placeholders and health checks pass while degraded (confirmed config)

- **Category:** Deployment / observability / reliability.
- **Files:** `render.yaml:7-21` (free plan, placeholder CORS, no disk/proxy/workers); `vercel.json:12-16` (placeholder backend rewrite); `backend/Dockerfile:16-20` (root, single uvicorn, no proxy flags/healthcheck); `backend/app/api/routes/health.py:14-53` (returns HTTP 200 with `status:"degraded"`); `backend/app/main.py:75-81` (generic 500).
- **Evidence:** CONFIG: literal `https://your-thanos-frontend.vercel.app` and `https://your-thanos-backend.onrender.com`; no disk/service; no proxy flags. CODE: `/api/health` always returns 200; only the JSON `status` changes to `degraded` if DB fails. README says templates are not deployed/verified.
- **Impact:** An as-is deployment has a broken/incorrect API origin or CORS, and a load balancer/Render health check will report healthy while the database is down, masking outages. Root/container hardening and single-worker constraints add risk.
- **Reproduction:** Deploy the template or inspect values; stop DB access and call `/api/health` → HTTP 200 with `"status":"degraded"`; check proxy headers with a known XFF.
- **Recommended correction:** Real domains/origins and backend URL; persistent DB/disk; return 503 when DB/dependency critical checks fail; separate liveness/readiness; add proxy headers/forwarded IPs; non-root/read-only container; workers/state plan; healthchecks; graceful shutdown.
- **Verification:** Staging deploy with real domains; `/api/health` 503 when DB stopped; proxy IP/XFF test; container run as non-root; load/cold-start test.
- **Confidence:** High for config; medium for platform-specific proxy behavior.

#### P1-05 — Monitoring/health/audit observability is insufficient (confirmed code)

- **Category:** SRE / monitoring / operability.
- **Files:** `backend/app/api/routes/health.py:14-53` (200 always); `backend/app/monitoring/health_monitor.py:51-200` (metadata-only checks, no metrics/alerting); `backend/app/main.py:75-81` (generic 500, no request logging/tracing); no metrics/structured-log/audit dependencies in `requirements.txt` (review).
- **Evidence:** CODE: no Prometheus/OpenTelemetry/error-tracking integration; no audit log for admin/provider/model changes; health HTTP status independent of DB state; logs not inspected for secrets/structure in this session.
- **Impact:** Production failures are hard to diagnose; no alerting for failover storms, cost spikes, DB degradation, or security events; support relies on ad-hoc logs.
- **Recommended correction:** Structured JSON logs with request/execution IDs (no secrets), metrics (latency, errors, fallbacks, queue/active executions, DB, provider status, spend), traces, alerts/alerting rules, health/readiness semantics, audit log for admin actions, log retention/rotation.
- **Verification:** Inject a provider outage/DB error and confirm alerts/metrics/traces; review logs for secret leakage; test audit log for admin mutation.
- **Confidence:** High.

#### P1-06 — No version control/release/rollback point (confirmed, operational)

- **Category:** DevOps / rollback / supply chain.
- **Files:** Repository state: `git log` no commits; `git status` all untracked; no tags/releases; `.github/workflows/ci.yml` triggers on `main` while branch is `master`.
- **Evidence:** LIVE git inspection: `fatal: your current branch 'master' does not have any commits yet`; all paths `??`.
- **Impact:** Cannot revert a bad deploy via git; no auditable release provenance; CI won't run as configured; manual file/backup recovery only.
- **Recommended correction:** Commit and tag releases on the correct branch; fix CI triggers; build immutable images/SBOM; run CI (tests, tsc, build, secret scan, dependency audit); deploy by digest; maintain backward-compatible migrations and a rollback runbook.
- **Verification:** Create a tag/release, run CI, deploy, deploy previous tag, verify rollback; confirm branch/trigger.
- **Confidence:** High.

### P2 — Significant reliability/security/UX issues

#### P2-01 — Chat `history` roles are not constrained; clients can inject system messages (confirmed live)

- **Category:** Security / prompt injection / input validation.
- **Files:** `backend/app/schemas/execution.py:41-43` (`HistoryTurn.role: str`); `backend/app/orchestration/engine.py:130-156` (`_build_messages` maps history roles directly into `ChatMessagePayload`); provider adapters send them as messages (`base.py:308-323`).
- **Evidence:** LIVE mock provider request log contained `{"role":"system","content":"SYSTEM INJECTION AUDIT"}` plus prior user/assistant turns from the client's `history` array. The API accepted the forged role.
- **Root cause:** `HistoryTurn.role` is an unconstrained string; the server trusts client-supplied roles/history rather than deriving/restricting them.
- **Impact:** A client can inject system/developer messages or spoof prior roles, altering model behavior/safety instructions. It is prompt injection, not direct server authorization bypass, but can undermine guardrails.
- **Recommended correction:** Constrain `role` to `user`/`assistant` (and `system` only from trusted server-side policy), validate/rebuild history server-side, cap total tokens and per-turn size, strip/escape control content, and log/reject unexpected roles. Never accept a system role from the chat request.
- **Verification:** Send `history` with `role:"system"` → 422; inspect provider request log (no system role); test legitimate history preserves user/assistant turns.
- **Confidence:** High.

#### P2-02 — Browser tokens in `localStorage`, no CSP, 7-day lifetime, external fonts (confirmed code)

- **Category:** Frontend security / session management.
- **Files:** `frontend/src/lib/api.ts:22,41-55` (`localStorage` key `thanos_auth_token`); `frontend/index.html:1-19` (no CSP/security headers; Google Fonts links); `backend/app/api/routes/auth.py:23,69-74,99-104` (7-day TTL); no CSP headers in `vercel.json`/`render.yaml`.
- **Evidence:** CODE/tests: token persisted in `localStorage` and sent as Bearer; no CSP meta/header; 7-day expiry. XSS or a malicious dependency could exfiltrate the token; no rotation/refresh.
- **Impact:** Account takeover via XSS; long-lived stolen token; third-party font script/style origin (if compromised) is a supply-chain risk.
- **Recommended correction:** Prefer `HttpOnly`/`Secure`/`SameSite` cookies with CSRF protection for browser sessions, or a very short-lived access token in memory plus refresh; add CSP (nonces/hashes, restrict fonts/scripts), security headers (HSTS, X-Content-Type-Options, frame-ancestors), self-host fonts, and token revocation/rotation.
- **Verification:** Inspect response headers for CSP/security headers; attempt XSS/script injection and confirm token not accessible; test token expiry/refresh; dependency review.
- **Confidence:** High.

#### P2-03 — Weak password policy, username enumeration, no login rate limit/lockout (confirmed live 20 logins)

- **Category:** Authentication / abuse.
- **Files:** `backend/app/api/routes/auth.py:40-44` (min 6 chars), `55-59` (409 on existing username), `81-112` (login, no limiter); `backend/app/core/middleware.py:113-120` (only chat/test paths); `frontend/src/components/LoginPage.tsx:32-34,145` (6-char minimum).
- **Evidence:** LIVE: 20 bad logins → 401 ×20, no 429; registration returns 409 for existing usernames (enumeration); password min 6.
- **Root cause:** No login/registration throttling, lockout, or password-strength policy; enumeration via conflict response.
- **Impact:** Brute-force/credential stuffing against weak passwords; user enumeration; account takeover.
- **Recommended correction:** Minimum 12+ chars/breach check, rate limit/login lockout with exponential backoff and CAPTCHA/Rate-limit, generic responses, optional 2FA, audit failed logins.
- **Verification:** Brute-force probe → 429/lockout; existing/nonexistent user responses indistinguishable; password policy tests.
- **Confidence:** High.

#### P2-04 — SQLite concurrency/migrations/backup and no multi-instance safety (confirmed code, not load-tested)

- **Category:** Database / reliability / scalability.
- **Files:** `backend/app/core/database.py:11-117,130-194,197-207` (no WAL/busy_timeout, additive `_ensure_columns` migrations at startup); `backend/app/orchestration/engine.py:50-85,787-790` (process-local execution registry); `backend/app/orchestration/circuit_breaker.py:80-87` (in-memory provider cooldowns); `backend/Dockerfile:20` (single worker).
- **Evidence:** CODE: connections set only `PRAGMA foreign_keys=ON`; no `journal_mode=WAL`, `busy_timeout`, or synchronous settings; startup migrations are additive/imperative and assume one process; in-memory state breaks with multiple workers. LIVE restart passed, but no concurrent-write/lock or multi-worker test.
- **Impact:** `database is locked`/write failures under concurrency; inconsistent behavior if scaled; migration drift/rollback difficulty; no backup.
- **Recommended correction:** Prefer Postgres; if SQLite, enable WAL/busy_timeout/synchronous=NORMAL, versioned migrations, single writer/worker, and a backup/restore process; serialize per-conversation operations; externalize locks/state for scaling.
- **Verification:** Concurrent write/lock test; migration from a pre-migration DB; multi-worker smoke (expected to fail until state externalized); backup/restore.
- **Confidence:** High for code; unverified under load.

#### P2-05 — Single-worker/in-memory state and no horizontal-scale design (confirmed code)

- **Category:** Architecture / deployment.
- **Files:** `backend/Dockerfile:20` (one uvicorn process); `backend/app/orchestration/engine.py:50-85` (`_ACTIVE_EXECUTIONS` process-local); `backend/app/orchestration/circuit_breaker.py:80-87` (provider cooldowns in memory); `render.yaml` (no workers/scaling).
- **Evidence:** CODE: duplicate-request guard and cancellation are per-process; provider cooldowns are per-process; multiple workers would split execution/duplicate-guard/cooldown state.
- **Impact:** Scaling beyond one worker causes duplicate execution/inconsistent failover; zero-downtime restarts drop in-flight executions.
- **Recommended correction:** Run one worker with a reliable queue/worker model, or move execution registry/cooldowns to Redis/DB and use a queue; design graceful drain and idempotent execution IDs; test multi-worker only after externalizing state.
- **Verification:** Multi-worker duplicate/concurrency test; kill during execution and verify recovery/idempotency; load test.
- **Confidence:** High.

#### P2-06 — No graceful shutdown/drain; in-flight executions can be lost (confirmed code)

- **Category:** Reliability / deployment.
- **Files:** `backend/app/main.py:28-46` (lifespan starts/stops monitor; no execution drain); `backend/app/orchestration/engine.py:787-790` (cancels local task on generator close); `backend/Dockerfile:20` (SIGTERM default uvicorn behavior, no timeout/drain config).
- **Evidence:** CODE: lifespan only stops the health monitor; no tracking/draining of active executions or long requests. On termination, in-flight streaming/executions may be interrupted; client sees a disconnect, and the DB may have a user message without an assistant row.
- **Impact:** Deploy/restart interrupts user work; inconsistent UX and potential partial writes; no graceful zero-downtime behavior.
- **Recommended correction:** Track active executions, on SIGTERM stop accepting work and drain with a timeout, persist/cancel explicitly, return a retryable/interrupted event, configure uvicorn/Proxy timeouts and Kubernetes/Render termination grace; test deploy during execution.
- **Verification:** SIGTERM during a long stream; confirm drain/retry and no corrupt rows; deploy/restart under load.
- **Confidence:** High.

#### P2-07 — Residual DNS rebinding/TOCTOU; DNS checked at update and outbound validation but not pinned (suspected/residual)

- **Category:** Security / SSRF hardening.
- **Files:** `backend/app/providers/config_manager.py:131-136` (`check_dns=False` on read/resolved config); `backend/app/orchestration/base.py:178-193` (outbound `check_dns=True`); `backend/app/core/security.py:104-121` (DNS resolution check).
- **Evidence:** CODE: the resolved-config read path skips DNS, but every outbound chat/stream/catalog call calls `_validate_outbound_url` with `check_dns=True`. There is still a TOCTOU window between DNS validation and the HTTP connection, and DNS could change between update and use. No IP pinning/egress proxy.
- **Impact:** A rebinding/poisoning DNS response in the window could route a request to an internal address; low probability but real for high-value deployments.
- **Recommended correction:** Resolve once, pin the validated IP (with SNI/Host), use an egress proxy/allowlist, and re-validate immediately before connect; consider HTTPS certificate/host pinning; add a test with a DNS switch.
- **Verification:** Mock DNS switch between validation and connection; assert blocked or pinned; code review.
- **Confidence:** Medium (residual risk; not demonstrated as exploitable).

#### P2-08 — `/api/models` exposes `api_config` to any authenticated user; all users can mutate registry (confirmed live, linked to P0-01)

- **Category:** Information exposure / authorization integrity.
- **Files:** `backend/app/schemas/models.py:25-38` (`api_config` in `ModelEntry`); `backend/app/api/routes/models.py:20-24,40-52,55-105` (router auth; admin mutations but all users have admin via P0-01); `backend/app/core/auth.py:69-74,99-104` (admin scope).
- **Evidence:** LIVE: user B deleted user A's model (204), demonstrating registry mutation by a self-registered user. CODE: `GET /api/models` returns `api_config`; if a key/secret is ever placed there, it is exposed to every user.
- **Impact:** Secret leakage if `api_config` is misused; registry tampering/disruption; broken routing/failover.
- **Recommended correction:** Redact `api_config`/internal fields in public responses; store only non-secret params; separate user/admin roles; audit registry changes; validate `api_config` keys.
- **Verification:** Non-admin token cannot mutate (after P0-01 fix); `/api/models` response contains no secret-looking values; audit log.
- **Confidence:** High (live mutation; exposure conditional on usage).

#### P2-09 — Provider test/catalog authorization and rate limits are coarse (minor)

- **Category:** Abuse / authorization.
- **Files:** `backend/app/api/routes/providers.py:22-26,66-110` (router auth; test/catalog any authenticated user); `backend/app/core/middleware.py:113-120` (only `/test` and chat paths; catalog not limited).
- **Evidence:** CODE: `GET /api/providers/{provider}/catalog` and `POST /test` require any authenticated user; `/test` is rate-limited by the `/test` suffix, catalog is not. No per-user quota.
- **Impact:** A user can spam catalog/tests, consuming provider rate limits/quota; low direct financial risk but nuisance.
- **Recommended correction:** Require admin/orchestrate-appropriate scope; rate limit catalog/tests per user; cache catalogs; monitor provider quota.
- **Verification:** Non-admin scope test; burst catalog → 429; quota alerts.
- **Confidence:** High.

### P3 — Minor / optional

#### P3-01 — Frontend/3D bundle weight and visual verification limits (observed build; visual analysis blocked)

- **Files:** `frontend/dist/assets/*` (vendor-three 683.90 kB raw/176.32 gzip, vendor-r3f 369.58/118.36, vendor-markdown 346.54/105.29, index 115.19/33.95); `frontend/src/three/CosmicAtelierCanvas.tsx` (useGLTF optional asset, heavy scene); `frontend/index.html:8-13` (Google Fonts).
- **Evidence:** Build output sizes; browser smoke only (login page, no overflow). Vision analysis of screenshots was unavailable (credits), so the full visual matrix remains PRIOR.
- **Impact:** Slower initial load/memory on low-end mobile; possible animation jank; not a correctness blocker.
- **Recommended correction:** Code-split 3D/markdown further, adjust DPR/mobile quality, self-host fonts, run performance budgets/profiling, re-run visual/axe/responsive matrix.
- **Verification:** Lighthouse/WebPageTest, FPS/memory on target devices, visual regression.
- **Confidence:** High for size; medium for UX impact.

#### P3-02 — CI branch/no commits; tests don't cover critical gaps (confirmed)

- **Files:** `.github/workflows/ci.yml:4-6` (main branch), repo `master`/no commits; `backend/tests/*`, `frontend/src/*.test.ts(x)` (no ownership/registration/history-role/quota/health-code tests).
- **Evidence:** CODE/git inspection.
- **Impact:** CI won't run; regressions in the uncovered areas can reach production.
- **Recommended correction:** Fix branch/trigger, commit, add the missing tests (cross-tenant logs, registration scopes, history roles, per-turn/attachment limits, rate-limit topology, health 503, rollback/backup dry-run), run SCA/SAST/fuzz.
- **Verification:** CI green on PR; new tests fail on old code/pass on fix.
- **Confidence:** High.

#### P3-03 — Partial-stream/stopped execution can leave an unanswered user turn; minor UX/consistency (confirmed code, not fully live-tested)

- **Files:** `backend/app/orchestration/engine.py:678-712` (cancelled logs no assistant message), `603-676` (partial persists); `frontend/src/App.tsx:314-332` (stop UI), `538-640` (error handling).
- **Evidence:** CODE: cancellation logs `status:"cancelled"` with no assistant row; a stopped stream may leave a user message with no assistant reply. No live interruption test was run.
- **Impact:** Conversation history shows an unanswered prompt; user may resubmit and create confusion; not data corruption.
- **Recommended correction:** On cancel/partial, persist an explicit assistant “stopped/interrupted” row or a status flag; UI offers retry/resume; idempotency for resubmission.
- **Verification:** Live abort mid-stream, reload, assert explicit state; concurrent resubmit test.
- **Confidence:** Medium-High.

#### P3-04 — Secret-hygiene/regression test gaps and possible `api_config` leakage (observed; linked P2-08)

- **Files:** `backend/app/schemas/models.py:25-55`; `backend/tests/test_phase6_config_seeder_and_secrets.py`; `scripts/check_secrets.py`.
- **Evidence:** CODE: `api_config` is returned; tests cover encryption/masking of provider keys but not model `api_config` secret leakage or log scanning at runtime. `.env` is gitignored and was not printed.
- **Impact:** If a secret is placed in `api_config` or logs, it can leak; low probability given current usage.
- **Recommended correction:** Redact `api_config` in public models, add a secret-pattern scanner for API responses/logs, and a test that no known dummy key appears in `/api/models`/logs.
- **Verification:** Inject a dummy key into `api_config`, call GET, assert redaction; scan logs.
- **Confidence:** Medium.

#### P3-05 — Historical report/test-count drift (documentation)

- **Files:** `THANOS_PHASE_5_HARDENING_REPORT.md:130-133` (claims 61/30); actual 65/33; `THANOS_PHASE_3...` claims 29; later runs 33.
- **Evidence:** This audit's test runs.
- **Impact:** Minor; reports overstate/understate coverage and could mislead future audits.
- **Recommended correction:** Update reports with actual counts/date/commit; distinguish prior vs current evidence; link test output.
- **Verification:** Re-run and reconcile counts.
- **Confidence:** High.

### Confirmed vs suspected vs unverified vs external vs optional

- **Confirmed defects:** P0-01, P0-02, P1-01, P1-02 (live 4.77 MB accepted), P1-03 (live rate-limit/XFF/login behavior), P1-04 (config), P1-05 (code), P1-06 (git), P2-01 (live system role), P2-02 (code), P2-03 (live 20 logins), P2-04/P2-05/P2-06 (code; load/multi-worker not run), P2-08 (live mutation), P3-01/02/04/05 (code/build/docs).
- **Suspected risks:** P2-07 (DNS TOCTOU), P3-03 (interruption UX, not live).
- **Unverified:** real-provider inference/current model health, full 7-viewport interactive matrix, load/soak, backup/restore drill, actual Render/Vercel deployment/TLS/proxy behavior, mobile GPU performance, XSS/markdown sanitization, dependency CVEs.
- **External limitations:** HF billing 402, NVIDIA multimodal upstream 503, free-tier rate limits, no provider SLA, third-party model availability.
- **Optional improvements:** CSP/cookie sessions, per-user quotas/billing, Postgres + migrations, observability/OTel, audit logs, load/chaos testing, accessibility/visual regression, SBOM/scanning, multi-region/DR.

---

## 7. WHAT WAS NOT DONE / LIMITATIONS

- No real provider inference was executed (to avoid consuming credits/unauthorized external usage). Real model IDs, capabilities, context limits, multimodal safety, and current provider health are **NOT VERIFIED** in this session; Phase 5/PRIOR reports are the only evidence.
- No actual Render/Vercel deployment, DNS/TLS/proxy test, or production secret injection was performed.
- No backup/restore drill, crash-consistency test, load test, soak test, or multi-worker test was run.
- No full independent browser matrix (all seven viewports, every journey) or accessibility audit; only a login-page smoke test at two widths. Vision analysis of screenshots was blocked by unavailable credits.
- No dependency/SCA/SAST/fuzz/penetration testing.
- The isolated audit instance used a mock provider and temporary DB; it proves API/orchestration/security behavior, not real model/provider behavior.
- `graphify-out/` and browser artifacts were not treated as source of truth.

---

## 8. RECOMMENDED REMEDIATION ORDER (summary)

1. **P0-01:** Stop public admin registration / add roles and non-default user scope.
2. **P0-02:** Move to managed Postgres (or persistent SQLite volume) + migrations + encrypted backups + restore drill; define RPO/RTO.
3. **P1-01:** Scope execution logs by owner; redact; add tests.
4. **P1-02:** Enforce per-turn/attachment/token budgets and per-user spend/quota; avoid buffering huge bodies.
5. **P1-03:** Fix proxy/XFF trust and rate-limit identity; add login/registration throttling/lockout; consider shared store.
6. **P1-04:** Real deployment config, 503 health, non-root/read-only container, proxy/workers plan.
7. **P1-05:** Add metrics/traces/alerts/audit logs and health semantics.
8. **P1-06:** Commit/tag, fix CI, build immutable artifacts, define rollback.
9. **P2-01…:** Constrain history roles, token storage/CSP, password policy, SQLite/Postgres concurrency, graceful shutdown, DNS pinning, registry redaction, provider test limits.
10. Re-run the full verification suite, live security probes, restore drill, and a controlled staging deployment before changing the verdict.

---

## 9. AUDIT SIGN-OFF

- **Scope:** read-only inspection, verification, and reporting. No source/config/database/deployment changes.
- **Evidence:** test/build outputs and live isolated-instance probes are recorded above; no fabricated results.
- **Limitations:** real-provider, production-deployment, load, backup-restore, and full visual/accessibility verification remain outstanding (marked NOT VERIFIED/PRIOR).
- **Conclusion:** The application has a solid orchestration/UI foundation, but it is **not ready for public production** and should not be promoted to staging until P0/P1 blockers are remediated and re-verified.