# THANOS — Harness Every Intelligence.

**An interactive AI orchestration experience inspired by the Infinity Gauntlet.**

THANOS brings six specialized AI capabilities together through an interactive 3D Infinity Gauntlet. Each Infinity Stone represents a different intelligence role, working with hosted AI models to analyze prompts, route tasks, execute inference, and coordinate responses.

**Instagram project post:** [View on Instagram](https://www.instagram.com/p/DhSxiilAUs6/)

This isn't just another AI chat interface. It's an experiment in combining **immersive 3D interaction, multi-model AI orchestration, real-time streaming, and intelligent failover** into one cohesive experience.

---

## ✨ The Experience

Six Infinity Stones. Six specialized capabilities. One unified AI experience.

| Infinity Stone | Intelligence Role                                |
| -------------- | ------------------------------------------------ |
| 🔵 **Space**   | Spatial reasoning and contextual understanding   |
| 🟡 **Mind**    | Reasoning, analysis, and problem-solving         |
| 🔴 **Reality** | Creative generation and transformation           |
| 🟣 **Power**   | Coding, technical execution, and problem-solving |
| 🟢 **Time**    | Sequential reasoning and temporal analysis       |
| 🟠 **Soul**    | Contextual understanding and synthesis           |

Each stone has its own model configuration and execution role. The orchestration engine determines which capabilities a task needs and routes work accordingly.

## 💎 What Makes THANOS Different?

### 1. Interactive 3D Infinity Gauntlet

The visual centerpiece is a procedurally constructed, articulated Infinity Gauntlet.

- Detailed left-hand gauntlet geometry with metallic PBR materials.
- Six custom gemstone assets with individual materials.
- Precisely positioned gemstone sockets.
- Cinematic camera transitions and focused inspection.
- Coordinated six-stone flight and assembly animations.
- Finger-and-thumb snapping interaction.
- Backend execution state drives the stone activation sequence.
- Reduced-motion and non-WebGL fallback experiences.

### 2. Multi-Model AI Orchestration

THANOS connects to multiple hosted AI inference providers:

- **NVIDIA NIM**
- **OpenRouter**
- **Hugging Face Inference**

Instead of treating every request as a generic chat prompt, the orchestration engine analyzes task requirements and routes execution through the configured model registry.

Core components include:

- Capability detection
- Task routing
- Model registry
- Provider adapters
- Circuit breakers
- Automatic failover
- Parallel execution and response synthesis

### 3. Real-Time AI Execution

The application supports:

- Incremental NDJSON response streaming
- WebSocket-based execution
- Execution cancellation
- Provider health checks
- Model availability and connectivity diagnostics
- Conversation and message persistence

The gauntlet's execution sequence is connected to actual backend execution state rather than being a purely decorative animation.

### 4. A Unified Application

The experience combines the interactive 3D environment with a functional AI workspace.

- AI chat interface
- Six-stone execution visualization
- Model and provider management
- Conversation history
- Configurable inference models
- Execution feedback and status

---

## 🏗️ Architecture

```mermaid
flowchart TD
    A[User Prompt] --> B[React Frontend]
    B --> C[FastAPI Backend]
    C --> D[Capability Detector]
    D --> E[Task Router]
    E --> F[Model Registry]
    F --> G[Failover Manager]
    G --> H[NVIDIA NIM]
    G --> I[OpenRouter]
    G --> J[Hugging Face]
    H --> K[Response Synthesis]
    I --> K
    J --> K
    K --> L[Streaming Response]
    L --> B
    B --> M[3D Gauntlet Experience]
```

### Technology Stack

| Layer            | Technologies                                   |
| ---------------- | ---------------------------------------------- |
| Frontend         | React 18, TypeScript, Vite                     |
| Styling & Motion | Tailwind CSS 4, Framer Motion, GSAP            |
| 3D Rendering     | Three.js, React Three Fiber, Drei              |
| Backend          | Python, FastAPI, Pydantic                      |
| Database         | SQLite, aiosqlite                              |
| AI Integration   | NVIDIA NIM, OpenRouter, Hugging Face           |
| Networking       | HTTPX, NDJSON, WebSockets                      |
| Security         | JWT authentication, AES-256-GCM key encryption |
| Testing          | Pytest, Vitest, TypeScript                     |

---

## 🎨 3D Asset Engineering

The gauntlet is built with a procedural geometry pipeline rather than relying entirely on a pre-made 3D model.

**Infinity Gauntlet**

- Procedural articulated left-hand geometry.
- Metallic material system with multiple PBR finishes.
- Six parent-child socket assemblies.
- Dedicated gemstone placement anchors.

**Infinity Stones**

- Six individually generated glTF 2.0 gemstone assets.
- Custom mineral materials and shaders.
- Per-socket geometry normalization.
- Coordinated animation and placement.

The six sockets are mapped as follows:

| Socket        | Stone   |
| ------------- | ------- |
| Dorsal palm   | Mind    |
| Thumb         | Time    |
| Index finger  | Power   |
| Middle finger | Space   |
| Ring finger   | Reality |
| Pinky         | Soul    |

---

## ⚙️ Getting Started

### Prerequisites

- Python 3.11+
- Node.js and npm
- Git
- API keys from at least one supported AI provider for live inference

### 1. Clone the Repository

```bash
git clone https://github.com/harshvardhan-it/Thanos.git
cd Thanos
```

### 2. Configure Environment Variables

Copy the example environment file:

```powershell
Copy-Item .env.example .env
```

Configure the required application secrets and any provider credentials.

| Variable              | Purpose                                          |
| --------------------- | ------------------------------------------------ |
| `THANOS_SECRET_KEY`   | Encrypts stored provider credentials             |
| `THANOS_JWT_SECRET`   | Optional independent JWT signing secret          |
| `NVIDIA_NIM_API_KEY`  | NVIDIA NIM access                                |
| `OPENROUTER_API_KEY`  | OpenRouter access                                |
| `HUGGINGFACE_API_KEY` | Hugging Face access                              |
| `THANOS_CORS_ORIGINS` | Allowed frontend origins                         |
| `VITE_API_BASE_URL`   | Backend URL when frontend is deployed separately |

Use strong secrets in production. Never commit actual API keys or `.env` files. `THANOS_SECRET_KEY` also accepts the legacy `SECRET_KEY` alias.

### 3. Start the Backend

```powershell
cd backend

python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

Backend runs at:

`http://127.0.0.1:8000`

### 4. Start the Frontend

Open another terminal:

```powershell
cd frontend

npm.cmd install
npm.cmd run dev
```

Open:

`http://127.0.0.1:5173`

**Windows note:** If PowerShell blocks `npm.ps1`, use `npm.cmd` instead.

### 5. Configure AI Models

1. Open the application.
2. Navigate to the Providers and Model Registry interface.
3. Configure at least one supported provider.
4. Add or seed available models.
5. Test provider connectivity.
6. Start an AI execution.

Live inference requires valid provider credentials and currently available models.

---

## 🔐 Security & Reliability

Security and reliability are part of the application architecture.

- Standard users do not receive administrator privileges through registration.
- Administrator access requires explicit database-backed provisioning.
- JWT authentication and scope-based authorization.
- Provider API keys encrypted at rest.
- Provider endpoint allowlisting and request validation.
- Request-size and attachment limits.
- Per-user, per-IP, and global inference usage limits.
- Circuit breakers and model failover.
- Public execution-log access disabled.

**Admin provisioning:** new registrations are standard users. Create or grant the first admin from the backend directory with:

```powershell
.\.venv\Scripts\python.exe scripts/create_admin.py --username your-admin-name
```

The password is prompted interactively; add `--reset-password` to rotate an existing admin's password. Old JWTs issued before a security change can retain their old scopes until expiry, so rotate `THANOS_JWT_SECRET` and restart to invalidate them. If `THANOS_JWT_SECRET` is unset, JWT falls back to `THANOS_SECRET_KEY`; rotating that also rotates the provider-key encryption key, so re-save/re-encrypt provider credentials afterward.

**Operational defaults:** chat is limited to 20/user/minute, 100/user/day, 30/IP/minute, and 200 global/day; registration is limited to 5/IP/hour and 50 global/hour. Requests are capped at 10 attachments, 512k text chars, 2M image chars, 1M attachment total, and 1.5M history chars. Counters are in-process and intended for a single worker; persistent production storage, distributed rate limiting, and backup/recovery infrastructure require additional deployment configuration.

---

## 🧪 Development & Testing

Run backend tests:

```powershell
cd backend
.\.venv\Scripts\python -m pytest -q
```

Run frontend checks:

```powershell
cd frontend

npx tsc --noEmit
npm.cmd test -- --run
npm.cmd run build
```

Check repository secret hygiene from the project root:

```powershell
python scripts/check_secrets.py
```

---

## 🌐 Live Deployment

- Frontend: https://thanos-frontend.onrender.com
- Backend: https://thanos-backend-52pg.onrender.com
- API docs: https://thanos-backend-52pg.onrender.com/docs

The frontend is served as a Render static site and the backend as a Render Docker web service. The backend seeds the curated model roster (`backend/models/thanors_roster.json`) on startup; the live registry currently has seven OpenRouter models. Free Render web services spin down after inactivity, and the SQLite database is ephemeral on the free plan, so users/conversations reset on redeploy/restart. Provider credentials are configured in Render.

---

## 🚧 Project Status

THANOS has completed its core implementation and engineering validation phases.

| Area                                    | Status           |
| --------------------------------------- | ---------------- |
| 3D Gauntlet & gemstone assets           | Implemented      |
| Interactive camera and animation system | Implemented      |
| Six-stone orchestration                 | Implemented      |
| AI provider integrations                | Implemented      |
| Model registry and failover             | Implemented      |
| Streaming and WebSocket execution       | Implemented      |
| Authentication and security hardening   | Implemented      |
| Automated test suites                   | Implemented      |
| Deployment templates                    | Available        |
| Live public deployment                  | Live (free tier) |

The repository includes Render, Vercel, Docker, and CI configuration templates; the live deployment is documented above.

---

## 🛠️ Roadmap

### Completed

- [x] Build the interactive 3D Infinity Gauntlet.
- [x] Create six custom gemstone assets.
- [x] Implement multi-provider AI integrations.
- [x] Build capability detection and intelligent task routing.
- [x] Implement streaming, failover, and circuit breakers.
- [x] Connect execution state to the 3D experience.
- [x] Implement authentication and security hardening.
- [x] Complete deployment configuration (Render, Vercel, Docker, CI).
- [x] Provision and verify a live public deployment (Render static frontend + Docker backend).
- [x] Seed the curated model roster in the deployed container and verify the model list.

### Next

- [ ] Continue visual refinement and cross-device performance optimization.
- [ ] Move SQLite to persistent storage or external Postgres so data survives redeploys.
- [ ] Add automated smoke checks for the live deployment.

---

## 👨‍💻 About the Project

THANOS is an independent engineering project exploring how multi-model AI systems can be presented through immersive and interactive interfaces. It pairs a procedural Three.js Infinity Gauntlet with a FastAPI orchestration backend: six stone-specific capabilities, hosted NVIDIA NIM/OpenRouter/Hugging Face providers, streaming execution, failover, and a model registry seeded from a curated roster.

The goal is simple:

**Make AI orchestration something people can see, interact with, and experience — not just another conversation window.**

The live app runs on Render's free tier: a static frontend and a Docker backend, with the curated model roster seeded at startup. Free-tier SQLite is ephemeral, so account/conversation data resets on redeploy/restart; persistent storage is the next engineering step. See Live Deployment above for the public links.

Built with curiosity, engineering, and a little Infinity Gauntlet inspiration.

**Repository:** [github.com/harshvardhan-it/Thanos](https://github.com/harshvardhan-it/Thanos)

---

<p align="center">
  <strong>THANOS — Harness Every Intelligence.</strong><br />
  Six Stones. One Gauntlet. Infinite Possibilities.
</p>