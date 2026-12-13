<div align="center">

# Zoom Clone

### Real-time peer-to-peer video conferencing without signup friction

[![Live App on Vercel](https://img.shields.io/badge/Live_App-Vercel-0E71EB?style=for-the-badge&logo=vercel&logoColor=white)](https://zoom-clone-frontend-nine.vercel.app)
[![Backend API on Railway](https://img.shields.io/badge/Backend_API-Railway-FF742E?style=for-the-badge&logo=railway&logoColor=white)](https://zoom-clone-backend-production-96460597.up.railway.app/api/health)
[![Swagger API Docs](https://img.shields.io/badge/API_Docs-Swagger_UI-10B981?style=for-the-badge&logo=fastapi&logoColor=white)](https://zoom-clone-backend-production-96460597.up.railway.app/docs)
[![Docker CI](https://img.shields.io/github/actions/workflow/status/parvvsood/ZOOM_Clone/docker-verify.yml?branch=main&style=for-the-badge&label=Docker_CI&logo=githubactions&logoColor=white)](https://github.com/parvvsood/ZOOM_Clone/actions/workflows/docker-verify.yml)

![Next.js](https://img.shields.io/badge/Next.js_16.5-111827?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-0EA5E9?style=flat-square&logo=react&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_v4-38BDF8?style=flat-square&logo=tailwindcss&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite_+_SQLAlchemy-003B57?style=flat-square&logo=sqlite&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC_Mesh_+_WSS-0E71EB?style=flat-square&logo=webrtc&logoColor=white)

<br/>

[Live Links](#live-links) &nbsp;·&nbsp; [Features](#features--user-walkthrough) &nbsp;·&nbsp; [Architecture](#architecture--security) &nbsp;·&nbsp; [Tech Stack](#tech-stack) &nbsp;·&nbsp; [API](#api--signaling-reference) &nbsp;·&nbsp; [Local Setup](#quick-start-local-setup) &nbsp;·&nbsp; [Docker](#docker-one-command-evaluation) &nbsp;·&nbsp; [Tests](#testing--build-verification)

</div>

---

## Live Links

> [!TIP]
> Deployed live on free-tier infrastructure (**Vercel Hobby** + **Railway** with a persistent SQLite volume at `/app/data`). Open the web app to launch an instant room, schedule a meeting, or share a `/join/XXX-XXX-XXXX` invite link.

| Resource | Purpose | Link |
| --- | --- | --- |
| **Frontend Web App** | Next.js App Router dashboard, pre-join lobby, and live video rooms | [**zoom-clone-frontend-nine.vercel.app**](https://zoom-clone-frontend-nine.vercel.app) |
| **Backend Base URL** | FastAPI REST API + `wss://` WebSocket signaling server | [**zoom-clone-backend-production-96460597.up.railway.app**](https://zoom-clone-backend-production-96460597.up.railway.app) |
| **Health Check** | Live uptime & service readiness probe (`{"status":"ok"}`) | [**`/api/health`**](https://zoom-clone-backend-production-96460597.up.railway.app/api/health) |
| **Interactive API Docs** | FastAPI OpenAPI / Swagger UI | [**`/docs`**](https://zoom-clone-backend-production-96460597.up.railway.app/docs) |
| **Design & Ops Docs** | System architecture and cloud deployment guide | [**Architecture**](docs/architecture.md) · [**Deployment Guide**](docs/deployment.md) |

---

## Features & User Walkthrough

Frictionless browser-to-browser meetings with zero account registration required.

<table>
<tr>
<td width="50%" valign="top">

### Workspace Dashboard (`/`)
- **Live Local Clock & Greeting** with timezone-aware status
- **Quick Actions:** `New Meeting` (instant room), `Join Meeting` (ID or link), `Schedule` (future meetings normalized to UTC), and `Share Invite`
- **Live Meeting Panels:** Real-time **Upcoming** & **Recent** meetings backed by FastAPI + SQLite (`Start`, `Copy Link`, `End`)

### Pre-Join Lobby (`/join/[code]`)
- **Validated Room Lookup:** Normalizes `XXX-XXX-XXXX` codes or invite URLs and detects ended/invalid rooms cleanly
- **Camera & Mic Preview:** `getUserMedia` device toggle before joining, plus **audio-only / listen-only fallback** when permissions are denied
- **Automatic Cleanup:** Stops acquired media tracks on leave/unmount

</td>
<td width="50%" valign="top">

### Live Meeting Room (`/room/[code]`)
- **Adaptive Responsive Grid:** Dynamic layouts for **1, 2, 3–4, and 5+** participants, with initial-avatar fallbacks and mute indicators
- **Screen-Sharing Stage:** Dedicated presentation layout when sharing your screen via `getDisplayMedia`
- **Meeting Controls:** Responsive bottom toolbar for mic mute, camera toggle, screen share, live duration timer, and connection status

### Participants & Host Controls
- **Searchable Participants Drawer:** Live mic, camera, and screen-sharing indicators with `(You)` and `Host` badges
- **Server-Enforced Host Actions:** `mute_peer`, `mute_all`, `kick_peer`, and `end_meeting` (with confirmation) authenticated via `host_token_hash`

</td>
</tr>
</table>

### End-to-End Flow
1. **Create or Schedule:** On [`/`](https://zoom-clone-frontend-nine.vercel.app), click **New Meeting** for an instant room or **Schedule** to set a title, optional description, date, start time, and duration.
2. **Share Invite:** Copy `/join/XXX-XXX-XXXX` via **Share Invite** or from inside the room header.
3. **Pre-Join Lobby:** Open `/join/[code]`, preview your mic/camera, enter a display name (2–50 chars), and click **Join Meeting** (`POST /api/meetings/{code}/join`).
4. **Live Room (`/room/[code]`):** Connects over `wss://.../ws/rooms/{code}`, completes the JSON `authenticate` handshake, negotiates WebRTC peer connections (`RTCPeerConnection`), and streams audio/video/screen peer-to-peer.
5. **Leave or End:** Guests can leave cleanly; hosts can **End Meeting for All**, persisting `ended` status in SQLite, revoking participant tokens, and redirecting all peers to the dashboard.

---

## Architecture & Security

```mermaid
flowchart LR
    FE["Next.js App Router Frontend
    Dashboard (/) · Pre-Join (/join/[code]) · Room (/room/[code])"]
    API["FastAPI Backend
    /api/health · /api/meetings/* · /ws/rooms/{code}
    SignalingManager · SHA-256 Token Auth"]
    DB[("SQLite Database
    meetings · participants
    PRAGMA foreign_keys=ON")]
    P2P(("WebRTC Peer Mesh
    Audio · Video · Screen Share"))

    FE -- "HTTPS / JSON (REST + X-Host-Token)" --> API
    FE <-- "WSS / JSON (Auth, SDP, ICE, Host Controls)" --> API
    API -- "SQLAlchemy 2.x ORM" --> DB
    FE <-. "RTCPeerConnection (STUN / TURN)" .-> P2P
```

> [!IMPORTANT]
> **Credential & Token Security**
> - **One-Time Tokens:** Creating a meeting issues a one-time `host_token`, and joining issues a `participant_token`.
> - **Hashed Persistence:** Only SHA-256 hashes (`host_token_hash`, `participant_token_hash`) are persisted in SQLite and verified with constant-time `hmac.compare_digest`.
> - **Client Isolation:** Active tokens live strictly in browser `sessionStorage`—never in URLs, query parameters, `localStorage`, or logs.

See [**docs/architecture.md**](docs/architecture.md) for architecture diagrams and design rationale.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js `16.5.1` (App Router), React `19.3.1`, TypeScript `^5`, Tailwind CSS `4.3.3`, `lucide-react` |
| **Backend** | Python `3.12+`, FastAPI, Uvicorn (`uvicorn[standard]`), SQLAlchemy `2.x`, Pydantic `v2`, `pydantic-settings`, `python-dotenv` |
| **Real-Time Media** | WebRTC (`RTCPeerConnection`, `getUserMedia`, `getDisplayMedia`) + FastAPI WebSockets |
| **Database** | SQLite with SQLAlchemy ORM, `PRAGMA foreign_keys=ON`, and persistent Railway volume (`/app/data`) |
| **Verification** | Backend: `pytest`, `httpx`, `compileall` · Frontend: `node --test`, ESLint (`eslint-config-next`), `tsc --noEmit` |
| **Containers & CI** | Docker (`docker/backend.Dockerfile`, `frontend/Dockerfile`), Docker Compose (`docker-compose.yml`), GitHub Actions |

---

## API & Signaling Reference

### REST Endpoints (`/api/...`)
| Method & Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Health probe returning `{"status": "ok"}` |
| `POST /api/meetings` | Public | Create instant or scheduled meeting (`201`); returns one-time raw `host_token` |
| `GET /api/meetings` | Public | List `{ "upcoming": [...], "recent": [...] }` (optional `?category=upcoming\|recent`) |
| `GET /api/meetings/{code}` | Public | Normalized meeting details and non-secret participant metadata |
| `POST /api/meetings/{code}/join` | Optional `X-Host-Token` | Register `host` or `guest` participant and issue a `participant_token` |
| `PATCH /api/meetings/{code}` | Required `X-Host-Token` | Update title, description, schedule time, or duration of a scheduled meeting |
| `POST /api/meetings/{code}/end` | Required `X-Host-Token` | Mark meeting `ended`, set `ended_at`, close active participants, and revoke tokens |

### WebSocket Signaling (`/ws/rooms/{code}`)
1. **Authentication Handshake:** Client connects to `/ws/rooms/{code}` and sends an `authenticate` frame (`participant_id`, `participant_token`, optional `host_token`, initial media states). Server replies with `room_state` and broadcasts `peer_joined`.
2. **Targeted WebRTC Relay & Media Sync:** Relays `webrtc_offer`, `webrtc_answer`, and `ice_candidate` privately to `target_peer_id`; validates self-only `media_state_update` and broadcasts `peer_media_updated`.
3. **Server-Enforced Host Controls:** `mute_peer`, `mute_all`, `kick_peer`, and `end_meeting` emit `force_mute`, `kicked`, `meeting_ended`, `host_action_ack`, or structured `error` frames.

---

## Quick Start (Local Setup)

### Prerequisites
- **Python 3.12+**
- **Node.js 20+** and **npm**
- **Git**

### 1. Start the Backend (FastAPI + SQLite)
```bash
cd backend
python -m venv .venv
```
Activate the virtual environment:
- **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies, copy env defaults, and launch Uvicorn:
```bash
pip install -r requirements.txt
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
Verify health at [`http://localhost:8000/api/health`](http://localhost:8000/api/health).

### 2. Start the Frontend (Next.js)
In a second terminal:
```bash
cd frontend
npm install
cp .env.example .env.local # PowerShell: Copy-Item .env.example .env.local
npm run dev
```
Open [`http://localhost:3000`](http://localhost:3000) in your browser.

---

## Docker (One-Command Evaluation)

The repository includes non-root multi-stage container builds in [`docker/backend.Dockerfile`](docker/backend.Dockerfile), [`frontend/Dockerfile`](frontend/Dockerfile), and [`docker-compose.yml`](docker-compose.yml):
- Persists SQLite across restarts using Docker volume `backend_data` mounted at `/app/data`.
- Runs Uvicorn single-worker (`--workers 1`) to match in-memory `SignalingManager` room state.
- Passes public `NEXT_PUBLIC_*` build arguments without baking secrets into images.

```bash
docker compose up --build
```
- **Frontend:** `http://localhost:3000`
- **Backend Health:** `http://localhost:8000/api/health`

```bash
docker compose down        # Keep SQLite volume
# docker compose down -v   # Delete persistent SQLite volume too
```

---

## Environment Variable Reference

### Backend (`backend/.env`)
| Variable | Local Default | Production Requirement |
| --- | --- | --- |
| `APP_ENV` | `development` | Set to `production` (`development`, `test`, `staging`, `production` allowed). |
| `DATABASE_URL` | `sqlite:///./zoom_clone.db` | Point to persistent volume path (e.g. `sqlite:////app/data/zoom_clone.db`) or PostgreSQL URL. |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated explicit `http(s)://` origins (no trailing `/`). Wildcard `*` is rejected with credentials enabled. |

### Frontend (`frontend/.env.local` / Build Args)
| Variable | Local Default | Production Requirement |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | Set to `https://` backend URL (`https://zoom-clone-backend-production-96460597.up.railway.app`). |
| `NEXT_PUBLIC_WS_BASE_URL` | `ws://localhost:8000` | Set to `wss://` backend URL (`webrtc-config.ts` also upgrades non-local `http`/`ws` on HTTPS pages). |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Set to your public frontend `https://` origin (`https://zoom-clone-frontend-nine.vercel.app`). |
| `NEXT_PUBLIC_ICE_SERVERS` | `[{"urls":"stun:stun.l.google.com:19302"}]` | JSON array of STUN/TURN `RTCIceServer` objects. Never embed long-lived static TURN secrets into client bundles; mint short-lived ephemeral credentials if adding TURN. |

---

## Testing & Build Verification

### Backend (`backend/` with `.venv` active)
```bash
python -m pytest -v
python -m compileall -q app tests
```

### Frontend (`frontend/`)
```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

---

## Deployment & Evaluation Notes

> [!NOTE]
> Complete cloud setup instructions (Vercel + Render/Railway, persistent SQLite volumes, HTTPS/WSS, explicit CORS, and STUN/TURN relay guidance) are documented in **[docs/deployment.md](docs/deployment.md)**.

- **In-Memory Signaling (`--workers 1`):** Active room membership lives in `SignalingManager` process memory, so the backend runs as a single Uvicorn worker unless scaled with Redis Pub/Sub.
- **WebRTC Mesh Scaling:** Peer-to-peer mesh is designed for ~2–8 participants; larger rooms would move to an SFU (e.g. LiveKit or mediasoup).
- **SQLite Volume Persistence:** Keeping `docker/backend.Dockerfile` outside `/backend` lets Railway build `/backend` natively via **Railpack** while persisting `/app/data/zoom_clone.db` on a mounted Railway volume (`500 MB` free limit).
- **NAT Traversal:** Public Google STUN handles most consumer/office networks; external symmetric NATs or strict corporate firewalls require configuring a TURN relay in `NEXT_PUBLIC_ICE_SERVERS`.
- **Docker Evaluation Note:** Local `docker compose up --build` requires Docker Engine on the evaluation machine; container builds and Compose validation are verified in GitHub Actions via [`docker-verify.yml`](.github/workflows/docker-verify.yml).

---

<details>
<summary><strong>Repository Structure</strong></summary>

```text
ZOOM-Clone/
├── .github/workflows/
│   └── docker-verify.yml        # GitHub Actions Docker Buildx & Compose validation
├── docker/
│   └── backend.Dockerfile       # Backend container (kept outside /backend so Railway uses Railpack)
├── backend/
│   ├── app/
│   │   ├── api/routes/          # health.py, meetings.py
│   │   ├── api/ws/              # rooms.py (WebSocket signaling endpoint)
│   │   ├── core/                # config.py, database.py, security.py
│   │   ├── models/              # SQLAlchemy Meeting & Participant models
│   │   ├── schemas/             # Pydantic REST & WebSocket schemas
│   │   ├── services/            # meeting_service.py, signaling_manager.py
│   │   └── main.py              # FastAPI app factory & lifespan
│   ├── tests/                   # pytest suites (DB, REST API, WebSockets, prod config)
│   ├── .dockerignore
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/                 # App Router pages (/, /join/[code], /room/[code], ...)
│   │   ├── components/          # UI shell, dashboard cards/modals, pre-join, meeting room
│   │   ├── hooks/               # useMediaDevices.ts, useWebRTC.ts
│   │   └── lib/                 # api.ts, meeting-utils.ts, webrtc-manager.ts & unit tests
│   ├── .dockerignore
│   ├── .env.example
│   ├── Dockerfile
│   └── package.json
├── docs/
│   ├── architecture.md
│   └── deployment.md
├── docker-compose.yml
└── README.md
```

</details>
