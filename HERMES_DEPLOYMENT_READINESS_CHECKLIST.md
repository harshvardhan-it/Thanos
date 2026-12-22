# THANOS — Deployment Readiness Checklist

**Project:** THANOS Infinity Gauntlet AI Platform (`v0.5.0`)
**Location:** `D:\Projects\Thanos`
**Audit date:** 2026-12-23
**Status:** **NO DEPLOYMENT PERFORMED.** This is a pre-deployment readiness checklist based on read-only inspection and isolated live probes. Every item is a requirement, not a claim that the current repository satisfies it.

**How to use:** Work top to bottom. `FAIL`/`UNVERIFIED` items are blockers until fixed and re-verified. Do not mark an item PASS without a command, log, URL, or test output. The current repository is **NOT READY** for production (see `HERMES_FINAL_VERDICT.md`).

> **Post-fix update (2026-12-23):** P0-01 and P1-01 are fixed in code and regression-tested (non-admin scopes/legacy migration, `/api/executions` 404, non-owner delete 403, chat/WS quotas). P1-02/P1-03 are partial: per-request attachment/history caps and chat quotas are in-process and reset on restart; persistent spend ledger, multi-worker counters, proxy/XFF hardening, and the remaining deployment/data blockers are open. Re-run this checklist after deployment/data fixes; pre-fix FAIL rows below are not current security state.

**Legend:** PASS = verified in this audit; FAIL = current evidence shows a gap; UNVERIFIED = requires deployment/live provider/load test; N/A = not applicable.

---

## 0. PRE-DEPLOYMENT GATE (do not skip)

- [ ] **P0-01** Public registration disabled or invite/approval; new users receive `orchestrate` only, not `admin`.
  - Current: **FAIL** — registration 201 with JWT scopes `["orchestrate","admin"]`; non-owner model delete 204.
  - Required: auth changes + tests; register → assert no admin; admin mutation → 403 for new user.
- [ ] **P0-02** Persistent managed database (recommended: PostgreSQL) or persistent volume; migrations; encrypted backups; restore drill; RPO/RTO defined.
  - Current: **FAIL** — SQLite local file, no disk/DB/backup in `render.yaml`/`Dockerfile`; same-container restart passes but redeploy/restore not tested.
  - Required: DB provisioning, migration run, backup schedule, restore into clean environment, row-count/checksum verification.
- [ ] **P1-01** `/api/executions` scoped to the JWT subject; global logs admin-only/explicit scope; `error_detail` redacted.
  - Current: **FAIL** — user B sees user A's `conversation_id`/status/model/error detail.
  - Required: owner filter/join + tests.
- [ ] **P1-02** Per-turn/attachment/token limits and per-user/day spend/quota; early 413/422; no unbounded 10 MB buffering.
  - Current: **FAIL** — 4.77 MB / 50 turns accepted (200); 11 MB chunked 413; no per-user quota.
  - Required: schema/parser limits, quotas, load test.
- [ ] **P1-03** Trusted proxy/XFF configuration; rate-limit identity is the real client IP; login/registration throttling/lockout; shared store if multi-worker.
  - Current: **FAIL/PARTIAL** — fixed XFF 429 at 121; unique XFF 130 requests no 429; 20 bad logins 401 no 429; Dockerfile lacks proxy flags.
  - Required: gateway/proxy config, uvicorn proxy headers/trusted CIDRs, login limits, load test through proxy.
- [ ] **P1-04** Real domains/origins/backend URL; 503 on critical health failure; non-root/read-only container; workers/state plan; graceful shutdown.
  - Current: **FAIL** — placeholder CORS/backend; health 200 with `degraded`; root/single uvicorn; no drain.
  - Required: config replacement, health semantics, container hardening, deployment smoke.
- [ ] **P1-05** Metrics/traces/alerts/structured logs/audit log; health/readiness semantics; secret-free logs.
  - Current: **FAIL** — metadata-only health monitor, generic 500, no audit/alerting integration found.
  - Required: instrumentation, alerts, audit, log review.
- [ ] **P1-06** Commit/tag/release; CI on correct branch; immutable artifacts; rollback runbook; CI green.
  - Current: **FAIL** — no commits, all untracked; CI triggers on `main` vs `master`.
  - Required: git hygiene, CI, build/deploy by digest, rollback drill.
- [ ] **P2-01** `history` roles constrained to `user`/`assistant` (system server-owned); client system injection rejected.
  - Current: **FAIL** — mock log contains client-supplied system message.
  - Required: schema validation + provider-log test.
- [ ] **P2-02/P2-03** Secure token storage/CSP/password policy/login lockout.
  - Current: **FAIL** — localStorage token, no CSP, 6-char minimum, unlimited login attempts.
  - Required: session/token design, CSP/HSTS, password policy, throttle/lockout, tests.
- [ ] **P2-04/P2-05/P2-06** DB concurrency/versioned migrations/backups; multi-worker/state design or single-worker drain; graceful shutdown.
  - Current: **FAIL/PARTIAL** — no WAL/busy_timeout/versioned migrations; process-local state; single worker; no drain.
  - Required: DB/state design, concurrency/soak/kill-during-execution tests.
- [ ] **P2-07/P2-08/P2-09** DNS pinning/egress if required; redact model `api_config`; provider test/catalog per-user limits.
  - Current: **FAIL/PARTIAL** — no IP pinning; `api_config` exposed; coarse provider limits.
  - Required: hardening/redaction/limits/tests.
- [ ] **Load/soak, backup restore, provider outage, streaming interruption/duplicate regenerate, rollback drills.**
  - Current: **NOT RUN**.
  - Required: pass at target concurrency and documented SLOs.

---

## 1. INFRASTRUCTURE AND DEPLOYMENT

- [ ] **Hosting topology decided:** frontend static host (Vercel) + API host (Render) + managed PostgreSQL + object/storage if attachments are persisted.
  - Current: templates assume this but with placeholders and no DB/disk.
  - Required: provision accounts/domains, DNS, TLS, firewall, resource limits.
- [ ] **Environment separation:** dev/staging/prod secrets and DBs; no production keys in dev/CI.
  - Current: `.env` local; no deployed environments verified.
  - Required: secret manager per environment; rotation; no secrets in images/build logs.
- [ ] **Build reproducibility:** lockfiles, pinned base image, no `latest`, reproducible build, SBOM/scan.
  - Current: `package-lock.json`, `requirements.txt`, Python 3.11-slim; not verified for reproducibility.
  - Required: CI build, image digest, dependency audit, lockfile check.
- [ ] **Runtime config:** `THANOS_ENV=production`; strong `THANOS_SECRET_KEY`/`THANOS_JWT_SECRET` (≥32 chars, separate); `THANOS_CORS_ORIGINS` exact HTTPS origins; `THANOS_DB_PATH` persistent; `THANOS_ALLOW_LOCAL_MOCK_PROVIDERS=false`; mock/debug flags off.
  - Current: `render.yaml` has production env but placeholders and no disk; secrets sync:false; no explicit JWT key/worker/proxy settings.
  - Required: set real values in secret manager; validate startup (missing/short secrets must fail); assert mock providers disabled.
- [ ] **Proxy/headers:** trusted reverse proxy/API gateway; strip inbound `X-Forwarded-For`/`Forwarded`; configure uvicorn `--proxy-headers --forwarded-allow-ips=<exact proxy CIDRs>` (or platform equivalent); correct `X-Forwarded-Proto`; rate-limit identity verified.
  - Current: Dockerfile CMD lacks proxy flags; no platform proxy config verified.
  - Required: staging test with known client IPs and spoofed XFF; confirm real IP and no bypass.
- [ ] **Workers/scaling:** one worker with durable queue/externalized state, or multi-worker only after registry/cooldowns/duplicate guard move to shared storage.
  - Current: single uvicorn; process-local `_ACTIVE_EXECUTIONS`/circuit cooldowns.
  - Required: scaling design; multi-worker test; load test.
- [ ] **Container hardening:** non-root user, read-only root filesystem (with writable data/temp paths), dropped capabilities, resource limits, no shell/debug endpoints, healthcheck.
  - Current: root, no read-only/limits/healthcheck in Dockerfile.
  - Required: Dockerfile/compose/K8s manifest changes; image scan; runtime test.
- [ ] **Network/egress:** outbound allowlist for providers; no unnecessary inbound; egress proxy/firewall; private IP/metadata blocked; DNS pinning/egress controls if SSRF is high-risk.
  - Current: app URL validation exists; no platform egress controls verified.
  - Required: egress rules; SSRF tests; DNS switch test.
- [ ] **TLS/domains:** HTTPS everywhere, valid certs, HSTS, secure cookies, exact CORS origins (no wildcards with credentials).
  - Current: templates placeholders; no live TLS/CORS verified.
  - Required: deploy domains, curl TLS/CORS preflight, check headers.
- [ ] **Health/readiness:** `/api/health` returns 503 when critical dependencies fail; separate liveness/readiness; Render healthCheckPath; startup/shutdown probes.
  - Current: health returns 200 even with `status:"degraded"`; `/api/health/details` requires auth.
  - Required: change semantics; test DB down → 503; deploy healthcheck.
- [ ] **Graceful shutdown:** stop accepting requests, drain in-flight executions/requests with timeout, persist/cancel explicitly, release DB/provider connections; configure termination grace.
  - Current: lifespan stops monitor only; no drain; single uvicorn.
  - Required: shutdown hooks/queue drain; SIGTERM test during stream; deploy under load.
- [ ] **Logging/observability platform:** log aggregation, metrics, traces, alerting, dashboards, retention, PII/secret redaction.
  - Current: app logs to stdout; no aggregation/metrics/alerts found.
  - Required: integrate monitoring; define SLOs/alerts; test synthetic failures.

---

## 2. AUTHENTICATION AND AUTHORIZATION

- [ ] **Registration policy:** disabled, invite-only, or approval/email verification; no anonymous admin.
  - Current: **FAIL** — public registration grants admin.
  - Required: policy + role issuance + tests.
- [ ] **Roles/permissions:** explicit `user`/`admin` (or scopes) stored server-side; default non-admin; admin endpoints enforce role/scope; no client-supplied role.
  - Current: **FAIL** — registration mints admin; `require_scope` trusts token claim.
  - Required: DB role/claim, issuance, tests.
- [ ] **JWT:** strong separate secrets (≥32 chars), HS256 or RS256/EdDSA; `exp` short; `iat`/`nbf`/`aud`/`iss` as appropriate; reject `alg:none`/algorithm confusion; revocation/rotation; no secrets in frontend.
  - Current: HS256, 7-day token, separate secrets enforced at startup; `alg:none`/tamper/expired rejected live.
  - Required: shorten access/refresh, add revocation/rotation if needed; test algorithm/key rotation.
- [ ] **Token storage:** `HttpOnly`+`Secure`+`SameSite` cookie with CSRF, or short-lived in-memory access token + secure refresh; no long-lived `localStorage` bearer token.
  - Current: **FAIL** — localStorage bearer token, 7 days, no CSP.
  - Required: session design; CSRF; CSP; token revocation; test XSS/cookie flags.
- [ ] **Login/registration abuse:** rate limit, exponential backoff, lockout, CAPTCHA/bot defense, generic errors, password policy (≥12/breach check), optional 2FA, audit.
  - Current: **FAIL** — 20 bad logins all 401, no 429; 6-char min; registration 409 enumerates.
  - Required: controls + tests.
- [ ] **WebSocket auth:** token validated on connect; unauthorized close; no cross-user subscriptions; origin/Cookie handling; reconnect safety.
  - Current: tests cover WebSocket auth; live not re-run.
  - Required: live WebSocket unauthorized/valid test; multi-tab/reconnect test.
- [ ] **CORS/CSP/headers:** exact origins, methods, headers; no credential wildcard; CSP/HSTS/frame-ancestors/X-Content-Type-Options; no external untrusted scripts/fonts or self-host them.
  - Current: CORS explicit but placeholder; no CSP/security headers; Google Fonts.
  - Required: headers/origins; browser preflight/security test.
- [ ] **Secret handling:** `.env` gitignored; no secrets in frontend/build/reports/logs; encrypted provider keys; key rotation; leak scan; rotate any exposed credential.
  - Current: `.env` ignored, encryption/masking tests, no secrets printed in audit; but `api_config` exposure risk.
  - Required: secret scan, redaction, rotation drill, log/response scanner.

---

## 3. SECURITY / APPLICATION PROTECTION

- [ ] **SSRF/provider URLs:** HTTPS allowlist, no private/loopback/link-local/metadata IPs, no IP literals/embedded credentials/query-fragment tricks, redirect handling, DNS rebinding/pinning/egress; test metadata/HTTP/lookalike/unlisted hosts.
  - Current: **PASS** for static attacks (live 400s); **residual** DNS TOCTOU (P2-07).
  - Required: DNS pin/egress; DNS switch test; redirect/rebinding test.
- [ ] **Input validation:** schema limits for prompt/history/attachments/tokens/temperature/top_p/max_tokens; per-turn/attachment sizes; reject unknown fields/roles; no uncontrolled history roles; file type/size if uploads.
  - Current: partial — prompt 100k, history 50, attachments 10, body 10 MB; no per-item/token/spend limits; system role accepted.
  - Required: extend validation/quotas; tests for per-item/system/oversized.
- [ ] **Request size/streaming:** early 413/422, streaming without unbounded buffering, timeout/backpressure, no OOM; chunked and Content-Length both enforced.
  - Current: **PASS** — 11 MB chunked 413; 4.77 MB accepted; 100,001 prompt 422.
  - Required: per-item/quotas; memory/load test; streaming abort test.
- [ ] **Rate limiting:** per-IP/per-user/per-route; login/registration/model/provider; shared store if scaled; `Retry-After`; no XFF spoofing; DDoS/bot basics.
  - Current: partial — chat/test 120/min per identity; login open; XFF-dependent.
  - Required: gateway/app limits + tests through proxy.
- [ ] **Authorization:** owner checks on every resource (conversations, messages, executions, models, providers, settings); no IDOR; admin-only sensitive routes; audit log; tests for cross-tenant reads/deletes.
  - Current: conversations/messages owner-scoped (B 404); execution logs global (P1-01); registry mutations all-admin (P0-01/P2-08).
  - Required: scope/fix/tests.
- [ ] **Error handling:** sanitized 500s, no stack/tokens/secrets/prompts; provider error redaction; client-safe messages; logging without secrets; correlation IDs.
  - Current: generic 500; redaction helpers; no secrets observed; `api_config`/logs risks.
  - Required: error/response/log scanner; tests.
- [ ] **XSS/markdown/HTML:** sanitize any user/markdown/HTML rendered in chat; CSP; no `dangerouslySetInnerHTML` with unsanitized content; dependency audit.
  - Current: not independently audited this session.
  - Required: code review/SAST/DAST/CSP; test markdown/HTML.
- [ ] **CSRF:** if cookie sessions are introduced, CSRF tokens/`SameSite`/origin checks; Bearer-only APIs need a clear browser policy.
  - Current: Bearer in localStorage; no cookie CSRF.
  - Required: if cookie migration, CSRF controls; document.
- [ ] **Dependencies/supply chain:** SCA/audit, pinned/lockfiles, no vulnerable packages, SBOM, image scan, update policy.
  - Current: not run this session.
  - Required: `npm audit`/OSV/pip-audit/Trivy; remediate critical/high.
- [ ] **Secrets/keys:** provider keys encrypted at rest; masked in responses/logs; no keys in frontend/build; rotation; per-user isolation; no `api_config` secret leakage.
  - Current: encryption/masking tests; `api_config` exposure risk; no secrets printed.
  - Required: redact/scan/rotation drill.

---

## 4. DATABASE AND PERSISTENCE

- [ ] **Database choice:** managed PostgreSQL recommended; if SQLite, persistent volume + single writer + WAL/busy_timeout/synchronous settings.
  - Current: SQLite local file; no persistent disk; no WAL/busy_timeout; additive startup migrations.
  - Required: provisioning/migration/settings; test.
- [ ] **Schema/migrations:** versioned migrations, forward/backward compatibility, no destructive auto-migrations on boot, backup before migration, rollback plan.
  - Current: `_ensure_columns`/`CREATE INDEX IF NOT EXISTS` at startup; additive; not versioned; single worker assumption.
  - Required: migration tool/CI; migration from pre-release DB; rollback test.
- [ ] **Backups:** automated scheduled encrypted backups; retention; off-host; PITR/point-in-time if supported; restore drills; RPO/RTO; verification (row counts/checksums); alert on backup failure.
  - Current: **FAIL** — no backup/restore tooling or drill.
  - Required: backup job + restore drill; measure.
- [ ] **Transactions/integrity:** atomic message append/replace, conversation delete cascade, foreign keys, unique IDs, no partial duplicates; regenerate/updates safe; concurrent access tested.
  - Current: transactions/cascades in code/tests; concurrent regenerate/DB lock not load-tested; partial-stream persistence covered.
  - Required: concurrency/lock/duplicate-regenerate tests; crash consistency test.
- [ ] **Indexes/query performance:** indexes on owner/conversation/timestamps/logs; paginate logs; avoid full scans; query plan review; connection pooling.
  - Current: schema indexes; log endpoint global/no pagination? (`/api/executions?limit` exists); not load-tested.
  - Required: EXPLAIN/query plan; load test; pagination/limits.
- [ ] **Connection lifecycle:** pool size/timeouts, retries, health checks, no leaks, graceful close; SQLite single-writer behavior understood.
  - Current: aiosqlite connections per request/operations; no pool tuning; no crash/lock test.
  - Required: pool/timeout config; load/leak test.
- [ ] **Data classification/retention:** what is stored (prompts, histories, attachments, logs), encryption at rest, retention/deletion, user data export/removal, backups contain sensitive data.
  - Current: prompts/messages/logs stored; no retention/encryption-at-rest policy verified.
  - Required: policy, encryption (managed DB/TDE or app-level), retention/deletion tests.
- [ ] **Backup/restore drill:** restore into clean staging, verify counts/checksums/foreign keys, measure time, document RPO/RTO.
  - Current: **NOT RUN**.
  - Required: drill + sign-off.

---

## 5. AI PROVIDERS AND ORCHESTRATION

- [ ] **Model/provider configuration:** actual model IDs, capabilities, context limits, modalities, streaming support, quotas; model health/registry validation; HF 402/NVIDIA 503 documented; no stale/misconfigured models.
  - Current: prior per-stone matrix; live real inference NOT VERIFIED this session; HF blocked by 402; multimodal upstream 503.
  - Required: live provider/model probes (with cost approval), failover matrix, health checks.
- [ ] **Failover/retry/timeout:** provider-specific timeouts, retries, circuit breaker, half-open, partial-stream handling, false-success prevention, cost/latency bounds.
  - Current: **PASS** in tests/mock; live provider outages not induced.
  - Required: outage drill (one provider down, all providers down), partial stream, timeout/429/5xx/401, cost/latency measurement.
- [ ] **Provider credentials:** encrypted at rest, per-user/provider isolation, masked in responses/logs, rotation, least privilege, no cross-tenant key use.
  - Current: encryption/masking tests; all users admin (P0-01) affects provider config; `api_config` risk.
  - Required: roles/redaction/rotation/test.
- [ ] **Cost/quota:** per-user/day/month budgets, model/token costs, provider spend alerts, concurrency limits, cache where appropriate, no uncontrolled retries/fan-out.
  - Current: **FAIL** — no per-user spend/quota; 4.77 MB accepted; six-way parallel possible.
  - Required: quotas/budgets/alerts/load test.
- [ ] **Prompt injection/security:** constrain history roles, server-owned system prompts, sanitize/validate attachments, provider-side guardrails where available, logging/audit, no secret leakage to models unnecessarily.
  - Current: **FAIL** — client system role accepted (P2-01).
  - Required: validation/rebuild history; tests.
- [ ] **Streaming/stop/regenerate:** server-sent/NDJSON events, stop/cancel, partial persistence, regenerate idempotency, duplicate guard, no false success, UI consistency.
  - Current: **PASS** in tests/mock; live streaming/stop/duplicate regenerate not fully exercised with real providers.
  - Required: live streaming/stop/regenerate/concurrency drills; UI tests.
- [ ] **External dependency handling:** provider outages/billing/rate limits; fallback models; degraded-mode UX; alerting; no silent false success.
  - Current: code failover/circuit; external 402/503 documented; no live outage drill.
  - Required: outage/fallback drill; UX/monitoring.
- [ ] **Data/attachment handling:** attachment size/type/storage, scanning if files, no PII/secrets in logs, provider data retention/ZDR where required.
  - Current: attachments schema; storage/scanning not verified.
  - Required: clarify storage; size/type/scan; privacy review.

---

## 6. FRONTEND, 3D, AND USER EXPERIENCE

- [ ] **Build/typecheck/tests:** `tsc --noEmit`, Vitest, production build, CI, no console errors/overflow in key flows.
  - Current: **PASS** — 33 tests, tsc 0, build 0; browser login smoke at 390/1440 no H-overflow.
  - Required: full interactive/responsive/axe/visual matrix; CI.
- [ ] **Auth flow:** login/register, token storage, expiry/refresh, logout, cross-browser, no token leakage, protected routes, session persistence policy.
  - Current: login/register UI + API tests; localStorage/7-day/CSP gaps (P2-02).
  - Required: secure session design; browser E2E; expiry/logout tests.
- [ ] **Chat/streaming/stop/regenerate:** new conversation, prompt, model/stone selection, streaming, stop, regenerate without duplicate user turn, history, error/retry, attachments, context limits.
  - Current: component tests for no-duplicate streaming/regenerate; full live journey not independently re-run.
  - Required: E2E with mock/real provider (approved), stop/regenerate/concurrency, error recovery.
- [ ] **Responsive/accessibility:** 1920×1080, 1440×900, 1280×720, 1024×768, 768×1024, 390×844, 360×800; no overflow/clipping; keyboard/focus/screen reader; reduced motion; touch targets.
  - Current: login-page smoke at 390/1440; full matrix PRIOR; axe not run.
  - Required: full matrix/axe/keyboard/touch; fix; visual regression.
- [ ] **3D/WebGL:** canvas lifecycle/context loss/restore, disposal, resize, reduced motion, FPS/memory on target devices, bundle/initial load, fallback.
  - Current: code review/build/tests; no independent FPS/memory/visual verification; vision analysis unavailable.
  - Required: profiling on RTX 3050/mobile, context-loss/resize/leak tests, fallback, performance budget.
- [ ] **Frontend secrets/CSP:** no API keys/secrets in bundle; CSP/HSTS/headers; self-host fonts; dependency audit; error reporting without secrets.
  - Current: no CSP, external fonts; no secrets in source identified; build not scanned.
  - Required: headers/self-host fonts/SCA/bundle secret scan.
- [ ] **UX/error states:** loading, empty, error, retry, offline, partial stream, stop, regenerate, rate limit/quota, provider unavailable; consistent messaging.
  - Current: component/error tests; full UX matrix PRIOR.
  - Required: E2E/error-state matrix; accessibility.

---

## 7. PERFORMANCE AND RELIABILITY

- [ ] **Load/soak:** target concurrent users/streams; p50/p95/p99 latency, error rate, throughput, CPU/memory/GPU, provider cost; no false success; rate limits behave.
  - Current: **NOT RUN**.
  - Required: load/soak at SLO; fix bottlenecks; document limits.
- [ ] **Streaming latency/timeouts:** time-to-first-token, full response, provider/model timeouts, cancellation, reconnect, no hangs.
  - Current: mock ~0.6 s; no real/load measurement.
  - Required: timed streaming tests; provider latency budgets.
- [ ] **Resource limits:** memory (buffering/parallelism/fan-out), CPU, disk, connections, SQLite locks; per-user concurrency; OOM/413 behavior.
  - Current: 10 MB buffer; 4.77 MB accepted; no load/soak.
  - Required: memory/concurrency tests; quotas.
- [ ] **Database performance:** connection pool, indexes, query plans, write throughput, lock behavior, backup impact.
  - Current: schema/indexes; no load/lock/backup-impact test.
  - Required: load/query-plan/backup-impact tests.
- [ ] **Provider reliability:** failover, circuit breaker, retries, rate limits, latency, cost; no uncontrolled retries; partial streams.
  - Current: tests/mock; no live outage drill.
  - Required: outage/fallback/retry drill; SLOs.
- [ ] **Deployment behavior:** cold start, spin-down/spin-up, rolling deploy, zero-downtime, in-flight execution drain, restarts, autoscaling (if any).
  - Current: single instance/SQLite; no deployment test.
  - Required: deploy/restart/cold-start/drain tests under load.

---

## 8. MONITORING, LOGGING, AND AUDIT

- [ ] **Health/readiness:** critical dependency checks; 503 when degraded; separate liveness/readiness; alerting on failures; startup/shutdown probes.
  - Current: health 200 even when `degraded`; details endpoint auth'd.
  - Required: status codes/probes/alerting; test DB down.
- [ ] **Metrics:** request rate/latency/errors, executions by stone/model/provider, fallback/retry/circuit, active/queue, DB, provider quota/spend, GPU/CPU/memory, rate limits.
  - Current: no metrics integration found.
  - Required: instrument/dashboard/alert; synthetic tests.
- [ ] **Traces/logs:** correlation IDs across request/execution/provider; structured logs; no secrets/PII; retention/rotation; log aggregation.
  - Current: app logs; no aggregation/secret review in session.
  - Required: tracing/logging standard; secret scan; drill.
- [ ] **Alerts/incident response:** provider outage, failover storm, cost spike, DB degradation, auth/security anomalies, backup failure, deployment failures; runbooks/ownership/on-call.
  - Current: no alerting/runbooks found.
  - Required: alert rules/runbooks; game day.
- [ ] **Audit log:** auth logins/failures, admin actions (provider/model/settings), executions, deletions, permission changes; tamper-evident/retention; access controls.
  - Current: no audit integration found.
  - Required: audit log/tests/retention.
- [ ] **Security monitoring:** rate limits/lockouts, SSRF attempts, JWT anomalies, cross-tenant access attempts, dependency/secret scans; alerting.
  - Current: app rate limit only; no security monitoring found.
  - Required: monitoring/tests; incident runbook.

---

## 9. ROLLBACK AND DISASTER RECOVERY

- [ ] **Release/versioning:** commit/tag/release, immutable image/digest, deployment manifest, environment parity, no uncommitted prod changes.
  - Current: **FAIL** — no commits/tags; CI wrong branch.
  - Required: git/tag/CI/immutable build; rollback runbook.
- [ ] **Database rollback:** backward-compatible migrations, backup before deploy, restore/rollback plan, data integrity checks, RPO/RTO.
  - Current: **FAIL** — additive startup migrations, no backup/rollback plan.
  - Required: migration/rollback/restore drill; compatibility test.
- [ ] **Application rollback:** redeploy previous image/digest, verify health/login/chat/streaming/persistence, invalidate sessions/keys as appropriate, communicate.
  - Current: not tested; no release artifacts.
  - Required: rollback drill with DB/schema compatibility; verification checklist.
- [ ] **Disaster recovery:** off-host backups, restore into clean environment, RPO/RTO, documentation, ownership, regular drills, encryption/key recovery.
  - Current: **FAIL/NOT RUN**.
  - Required: DR plan + drill + sign-off.
- [ ] **Data migration/export:** user data export/removal, retention/deletion, backup encryption, key management.
  - Current: not verified.
  - Required: policy/tests if promised.

---

## 10. POST-DEPLOYMENT VALIDATION

- [ ] Smoke: `/api/health` 200/ready, login, register policy, model catalog, provider test (non-destructive), chat/stream for each stone or a representative set, stop, regenerate, history, error path.
- [ ] Security: unauthenticated 401, tampered/expired JWT 401, cross-user conversation/log access 403/empty, SSRF URL 400, oversized 413/422, rate limit/lockout, CSRF/CSP/headers, secret scan.
- [ ] Persistence: create conversation, restart/deploy, verify history; backup restore drill; delete/cascade.
- [ ] Providers: one-provider-down failover; all-down degraded/alert; partial stream/interruption; no false success; cost/latency within SLO.
- [ ] Concurrency: duplicate `client_request_id`, simultaneous regenerate, multiple users, streaming stop, load/soak.
- [ ] Frontend/3D: build/tsc/tests, key flows at target viewports, WebGL/context loss, reduced motion, mobile performance, no console errors.
- [ ] Monitoring: dashboards/alerts firing in synthetic tests; logs/traces complete; audit entries for admin actions.
- [ ] Rollback: deploy previous version, verify, document; data integrity.
- [ ] Sign-off: engineering, security, DB/backup, ops/SRE, and product/owner review with a dated rollback plan.

---

## 11. CURRENT STATUS SUMMARY

| Area | Current | Blocking? |
|---|---|---|
| Public registration/roles | FAIL (admin) | Yes — P0-01 |
| Persistence/backup/restore | FAIL (ephemeral SQLite/no backup) | Yes — P0-02 |
| Cross-user execution logs | FAIL (global) | Yes — P1-01 |
| Input/spend quotas | FAIL (global body/prompt only) | Yes — P1-02 |
| Rate limit/proxy/login throttle | FAIL/PARTIAL | Yes — P1-03 |
| Deployment config/health/container | FAIL (placeholders/200 degraded/root/single) | Yes — P1-04 |
| Monitoring/audit | FAIL (metadata-only/no audit) | Yes — P1-05 |
| VCS/release/rollback/CI | FAIL (no commits/wrong branch) | Yes — P1-06 |
| History role validation | FAIL (system injection) | Staging gate — P2-01 |
| Token storage/CSP/password/login policy | FAIL | Staging gate — P2-02/P2-03 |
| DB concurrency/migrations/state/drain | FAIL/PARTIAL | Staging gate — P2-04/P2-05/P2-06 |
| DNS pinning/api_config redaction/provider limits | FAIL/PARTIAL | Public gate — P2-07/P2-08/P2-09 |
| Load/soak, outage, interruption, rollback/restore drills | NOT RUN | Required before staging/public |
| Tests/build/typecheck | PASS (65 backend / 33 frontend; tsc 0; build 0) | No |
| Static SSRF/JWT/size-limit checks | PASS (with residual DNS TOCTOU) | No (residual P2-07) |
| Conversation ownership (direct read) | PASS (B 404) | No |
| Restart persistence (same instance/container) | PASS | No (does not cover redeploy/backup) |

**Bottom line:** Do not deploy to production. Do not promote to staging with real users/data until P0/P1 and high-impact P2 blockers are fixed and verified. The current build/test results prove the code compiles and its unit/integration logic passes; they do not prove deployment durability, cross-tenant isolation, production authentication, provider behavior under real load, or recoverability.