# Project THANOS

**Harness Every Intelligence.**

Project THANOS (`v0.5.0`) is a local-first multi-model AI orchestration platform inspired by the Infinity Gauntlet. It dynamically analyzes prompts, maps required capabilities across the six Infinity Stones (**Space**, **Mind**, **Reality**, **Power**, **Time**, **Soul**), routes tasks across hosted free-tier AI providers (**NVIDIA NIM**, **OpenRouter**, **Hugging Face**), executes failover and parallel synthesis, streams real tokens over NDJSON/WebSocket, and drives a real-state 3D Infinity Gauntlet and six-chamber Cosmic Artifact Atelier.

---

## Current Project Status

| Phase | Area | Status | Notes |
| --- | --- | --- | --- |
| **Phase 1** | Foundation | **Implemented** | FastAPI + SQLite core, React + TypeScript + Vite + Tailwind + Framer Motion + GSAP + R3F frontend shell |
| **Phase 2** | 3D Visual Atelier | **Implemented** | Sculpted procedural MCU left-hand Infinity Gauntlet (`buildGauntlet.ts`), 6 custom gemstone `.glb` assets, tailored contoured sockets, camera dolly inspector, and coordinated six-stone flight wave |
| **Phase 3** | Provider & Registry | **Implemented** | Asynchronous HTTPX adapters (NVIDIA NIM, OpenRouter, Hugging Face), AES-256-GCM key storage, connectivity probing, SQLite CRUD & live catalog seeding |
| **Phase 4** | Orchestration Engine | **Implemented** | Deterministic `CapabilityDetector`, `TaskRouter`, `FailoverManager`, `CircuitBreakerManager`, parallel multi-model execution & synthesis, SQLite telemetry logs |
| **Phase 5** | Streaming & Persistence | **Implemented** | Real incremental NDJSON streaming + WebSocket support, SQLite conversations/messages, History sidebar, lightweight provider health monitor, stop/disconnect recovery |
| **Phase 6** | Deployment Templates | **Template Ready (Local Only)** | `vercel.json`, `render.yaml`, `backend/Dockerfile`, and `.github/workflows/ci.yml` included with environment placeholders; not deployed remotely (no live hosting credentials configured) |

---

## Architecture Overview

### Backend (`backend/app`)
- **Framework**: FastAPI (`APP_VERSION = "0.5.0"` in `app/core/config.py`), SQLite via `aiosqlite`, async HTTPX, Pydantic v2 settings.
- **Security**: Provider keys are encrypted at rest with AES-256-GCM (`HKDF-SHA256` derived from `THANOS_SECRET_KEY`, minimum 16 chars; no silent insecure fallback) and masked in every API response.
- **API & Telemetry**:
  - `GET /api/health` — DB status, provider summary, `APP_VERSION`, and phase list
  - `GET /api/health/details`, `POST /api/health/check` — Model latency & circuit-breaker diagnostics
  - `GET /api/stones` — Six Infinity Stone metadata & capabilities
  - `GET/PUT /api/providers`, `POST /api/providers/{provider}/test`, `GET /api/providers/{provider}/catalog` — Provider config, real connectivity checks, live catalog listing
  - `GET/POST/PATCH/DELETE /api/models`, `POST /api/models/seed` — Centralized Model Registry CRUD & idempotent catalog seeding
  - `GET/POST/PATCH/DELETE /api/conversations` — Conversation & message history persistence
  - `POST /api/chat/stream`, `POST /api/chat/execute`, `POST /api/chat/stop/{execution_id}`, `WS /ws/chat` — Streaming & orchestrated execution

### Frontend (`frontend/src`)
- **Unified 3D Rendering**:
  - **Idle / Overview (`AtelierCollectionStage.tsx`)**: Single shared WebGL context (`@react-three/drei` `<View>`) renders the Hero Infinity Gauntlet above six tall vertical chambers (`Space`, `Mind`, `Reality`, `Power`, `Time`, `Soul`).
  - **Active Focus / Flight / Snap (`CosmicAtelierCanvas.tsx`)**: Smooth `1400 ms cubic-bezier(0.55, 0, 0.22, 1)` camera dolly (`1250 ms` return), coordinated staggered six-stone execution flight (`executionPlacementQueue.ts`), manual 1-stone assembly (`Assemble stone`), Skip Flight control, and finger-thumb Snap strictly gated on backend `snap_success` and all six stones seated.
  - **Accessible Fallbacks**: Full UI functionality under `prefers-reduced-motion` and a non-WebGL `3D Gauntlet Socket Telemetry Mode` fallback.

---

## 3D Asset Pipeline

- **Gemstones (`frontend/public/assets/stones/{space,mind,reality,power,time,soul}.glb`)**:
  - Procedural glTF 2.0 crystal geometry generated via `frontend/scripts/build_stones.py` (standard library only; regenerate via `npm run build:stones`).
  - Each Stone renders with custom mineral shaders (`gemMaterial.ts`) and per-socket normalization using explicit `targetGemHeight` anchors and `computeSocketGemFit` in `frontend/src/three/gauntlet/socketAnchors.ts`.
- **Infinity Gauntlet**:
  - Actively rendered by the high-detail procedural articulated left-hand MCU rig (`frontend/src/three/gauntlet/buildGauntlet.ts` + `materials.ts` with 6 metallic PBR finishes and parent-child socket assemblies: Mind on dorsal palm, Time on thumb, Power on index, Space on middle, Reality on ring, Soul on pinky).
  - No external `gauntlet.glb` is required; an optional validated `/assets/gauntlet.glb` exposing all six `socket_*` node names is supported automatically when placed in `frontend/public/assets/`.

---

## Quickstart (Local Development)

### 1. Environment Variables
Copy `.env.example` to `.env` (or `backend/.env`) and fill in your values. Never commit real `.env` files.

```bash
cp .env.example .env
```

- `THANOS_SECRET_KEY` (minimum 16 characters; also accepts legacy `SECRET_KEY`) — **required** for encrypting provider keys in SQLite and **mandatory** in production (`THANOS_ENV=production`).
- `NVIDIA_NIM_API_KEY` / `NVIDIA_NIM_BASE_URL` (also accepts `NVIDIA_API_KEY` / `NVIDIA_BASE_URL`)
- `OPENROUTER_API_KEY` / `OPENROUTER_BASE_URL`
- `HUGGINGFACE_API_KEY` / `HUGGINGFACE_BASE_URL` (also accepts `HUGGINGFACE_API_TOKEN`)
- `THANOS_CORS_ORIGINS` — comma-separated allowed frontend origins (defaults to `http://localhost:5173,http://127.0.0.1:5173`)
- `THANOS_AUTO_SEED_ON_STARTUP` — `false` by default; set `true` to automatically import configured provider catalogs on startup
- `VITE_API_BASE_URL` — empty in local dev (uses Vite `/api` proxy); set to backend base URL when deploying frontend separately

### 2. Backend Setup & Run
> Backend tests require `backend/.venv` (which includes `pytest`, `pytest-asyncio`, and `respx`).

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

### 3. Seeding Models (Idempotent)
On a fresh database, no models are invented by default. Register models in the **Providers → Model Registry** drawer, or run the idempotent CLI seeder from `backend/`:

```powershell
# Preview models discovered from configured providers (does not write SQLite)
.\.venv\Scripts\python -m app.registry.seeder --dry-run

# Seed up to 3 verified catalog models per configured provider (skips existing user models)
.\.venv\Scripts\python -m app.registry.seeder --limit 3

# Or import from a local JSON preset file matching ModelCreateRequest[]
.\.venv\Scripts\python -m app.registry.seeder --from-file path\to\models.json
```

### 4. Frontend Setup & Run
> **Windows PowerShell note**: If PowerShell blocks `npm` (`npm.ps1` execution policy), use `npm.cmd` (e.g. `npm.cmd run dev`).

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open `http://127.0.0.1:5173/`.

### 5. Admin Bootstrap & Abuse Limits

New self-registered accounts are **standard users only**; they never receive the `admin` scope. Existing database users are non-admin unless explicitly granted. To create an admin or grant/reset one:

```powershell
cd backend
.\.venv\Scripts\python.exe scripts/create_admin.py --username your-admin-name
```

The password is prompted interactively. Add `--reset-password` to rotate an existing admin's password. Old JWTs issued before this change may still carry `admin` until they expire (7 days). Rotate `THANOS_JWT_SECRET` and restart to invalidate all existing tokens immediately. If `THANOS_JWT_SECRET` is unset, JWT auth falls back to `THANOS_SECRET_KEY`; rotating that also rotates the provider-key encryption key, so after restart you must re-save/re-encrypt provider credentials (there is no automatic re-encryption). Prefer a separate `THANOS_JWT_SECRET` and leave `THANOS_SECRET_KEY` unchanged. Rotating either secret requires a restart; changing the environment alone does not invalidate live tokens.

Self-registration is open by default but rate-limited (5 registrations/IP/hour, 50 global/hour). Set `THANOS_REGISTRATION_CODE` to require an invite code. Chat usage is capped per user/IP/global per day to protect provider credits; tune `THANOS_CHAT_PER_USER_PER_MINUTE`, `THANOS_CHAT_PER_USER_PER_DAY`, `THANOS_CHAT_PER_IP_PER_MINUTE`, and `THANOS_GLOBAL_CHAT_PER_DAY`. Requests also have per-request caps (10 attachments, 512k text chars, 2M image chars, 1M attachment total, 1.5M history chars) so one request cannot consume a large share of inference credits. The counters are in-process, so keep one worker or externalize them before scaling. The public `/api/executions` endpoint is disabled; execution logs remain internal server-side diagnostics.

---

## Testing, Secret Hygiene & Build Verification

```powershell
# Secret hygiene check (repo root)
python scripts/check_secrets.py

# Backend tests (must use backend/.venv so pytest + respx are available)
backend\.venv\Scripts\python -m pytest -q

# Frontend typecheck, unit tests, and production bundle
cd frontend
npx tsc --noEmit
npm.cmd test -- --run
npm.cmd run build
```

---

## Deployment Configuration & Known Limitations

- **Deployment Templates**: `vercel.json` (frontend SPA + `/api` rewrite placeholder), `render.yaml` (Render Docker web service), and `backend/Dockerfile` are included as ready-to-customize templates.
- **CORS & API Base URL**: In production, set `THANOS_CORS_ORIGINS` on the backend to your Vercel domain and either configure `VITE_API_BASE_URL` or update the Render destination URL inside `vercel.json`.
- **Known Limitations**:
  - Live AI execution requires valid user-supplied provider API keys in `.env` or via the Providers drawer (`awaiting_key` until configured).
  - Deployment configs use placeholder URLs/secrets; live Vercel/Render deployments have not been provisioned or verified in this local-first environment.
- **Security Policy**: Never commit real `.env` files or copy keys into `.env.example`. Always rotate any credential accidentally placed in shared files.
