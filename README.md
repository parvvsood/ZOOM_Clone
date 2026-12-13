# Zoom Clone — Real-Time Video Conferencing Application

A full-stack Zoom-inspired video conferencing web application built with **Next.js (App Router)**, **React 19**, **Tailwind CSS v4**, **FastAPI**, **SQLAlchemy**, **SQLite**, and **WebRTC** peer-to-peer mesh over **FastAPI WebSockets**.

> **Status:** Milestone 6 Complete (Issues #1–#15) — Feature-complete, verified with automated suites and local end-to-end smoke checks, and ready for containerized local evaluation or cloud deployment ([Deployment Guide](docs/deployment.md)).

---

## Project Overview & Architecture

The application provides frictionless video meetings without requiring user registration or accounts:

```text
+-----------------------------------------------------------------------+
|                    Next.js (App Router) Frontend                      |
|  - Dashboard (/)          - Pre-Join Lobby (/join/[code])             |
|  - Meeting Room (/room/[code])                                        |
|  - Typed REST Client      - WebRTC Mesh Manager + WS Client           |
+--------------------+----------------------------------+---------------+
                     | HTTPS / JSON (REST)              | WSS / JSON (Signaling)
                     v                                  v
+-----------------------------------------------------------------------+
|                       Python FastAPI Backend                          |
|  - /api/health & /api/meetings/*    - /ws/rooms/{code}                |
|  - Pydantic v2 Schemas              - In-Memory SignalingManager      |
|  - SHA-256 Token Auth               - Meeting Lifecycle Service       |
+------------------------------------+----------------------------------+
                                     | SQLAlchemy 2.x ORM
                                     v
+-----------------------------------------------------------------------+
|                          SQLite Database                              |
|  - meetings (code, status, timestamps, host_token_hash, ...)          |
|  - participants (meeting_id, display_name, role, participant_token_hash)|
+-----------------------------------------------------------------------+
```

- **Host & Guest Security:** Creating a meeting returns a one-time `host_token`, and joining returns a `participant_token`. Only SHA-256 hashes are persisted in SQLite (`host_token_hash`, `participant_token_hash`), and clients hold raw credentials solely in browser `sessionStorage`—never in URLs, query strings, `localStorage`, or logs.
- **WebRTC Mesh:** Audio, video, and screen-sharing streams flow directly peer-to-peer (`RTCPeerConnection`) while FastAPI WebSockets handle room presence, SDP offer/answer relay, ICE candidate exchange, and server-enforced host controls.

See [docs/architecture.md](docs/architecture.md) for detailed architecture diagrams and design rationale.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js `16.5.1` (App Router), React `19.3.1`, TypeScript `^5`, Tailwind CSS `4.3.3`, `lucide-react` |
| **Backend** | Python 3.12+, FastAPI, Uvicorn (`uvicorn[standard]`), SQLAlchemy 2.x, Pydantic v2, `pydantic-settings`, `python-dotenv` |
| **Real-Time Media** | WebRTC (`RTCPeerConnection`, `getUserMedia`, `getDisplayMedia`) + FastAPI WebSockets |
| **Database** | SQLite (with SQLAlchemy ORM & `PRAGMA foreign_keys=ON`) |
| **Testing** | Backend: `pytest`, `httpx`; Frontend: `node --test`, ESLint (`eslint-config-next`), `tsc --noEmit` |
| **Containers & Docs** | Docker (`docker/backend.Dockerfile`, `frontend/Dockerfile`), Docker Compose (`docker-compose.yml`), [docs/deployment.md](docs/deployment.md) |

---

## Features & User Walkthrough

### Core Capabilities
- **Zoom-Inspired Dashboard (`/`):** Live local clock, contextual greeting, 4 quick-action cards (**New Meeting**, **Join Meeting**, **Schedule**, **Share Invite**), plus live **Upcoming** and **Recent** meeting lists backed by FastAPI + SQLite.
- **Instant & Scheduled Meetings:** Generates unique `XXX-XXX-XXXX` meeting codes, enforces future scheduling validation in local time converted to UTC, and refreshes upcoming lists automatically.
- **Pre-Join Lobby (`/join/[code]`):** Displays meeting metadata, validates normalized meeting IDs or URLs, handles ended/missing rooms cleanly, previews local camera/mic via `getUserMedia` with audio-only/listen-only fallback if permissions are denied, and cleans up media tracks on unmount.
- **Live Meeting Room (`/room/[code]`):** Responsive adaptive video grid (1, 2, 3–4, and 5+ participants), dedicated screen-sharing presentation stage, avatar fallbacks when video is off, mute badges, live duration timer, connection indicator, and mobile-friendly bottom toolbar.
- **Participants Panel & Server-Enforced Host Controls:** Searchable participant drawer with live mic/cam/screen indicators plus WebSocket host actions (`mute_peer`, `mute_all`, `kick_peer`, `end_meeting`) authenticated against `host_token_hash` and revoking participant tokens on kick/end.

### Walkthrough
1. **Create or Schedule:** On `/`, click **New Meeting** for an instant room (redirecting to `/join/[code]`) or **Schedule** to set title, optional description, date, start time, and duration.
2. **Invite Others:** Copy `/join/[code]` via **Share Invite** or inside the meeting room top bar.
3. **Enter Pre-Join Lobby:** Open `/join/[code]`, test camera/microphone permissions, enter a display name (2–50 chars), and click **Join Meeting** (calls `POST /api/meetings/{code}/join` with optional `X-Host-Token`).
4. **Collaborate in `/room/[code]`:** The browser connects to `/ws/rooms/{code}`, sends the JSON `authenticate` frame, negotiates peer WebRTC connections, and toggles mic/camera/screen share or host controls via the bottom toolbar and Participants panel.
5. **Leave or End:** Guests can leave cleanly; hosts can **End Meeting for All** (with confirmation), terminating the session in SQLite and disconnecting all peers back to the dashboard.

---

## API Endpoint Summary

### REST API (`/api/...`)
| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Health check returning `{"status": "ok"}`. |
| `POST /api/meetings` | Public | Create an instant or scheduled meeting (`201`); returns one-time raw `host_token`. |
| `GET /api/meetings` | Public | List `{ "upcoming": [...], "recent": [...] }`; supports optional `?category=upcoming\|recent`. |
| `GET /api/meetings/{code}` | Public | Retrieve normalized meeting details and non-secret participant info. |
| `POST /api/meetings/{code}/join` | Optional `X-Host-Token` | Register a participant record (`host` or `guest`) and issue a session `participant_token`. |
| `PATCH /api/meetings/{code}` | Required `X-Host-Token` | Update title, description, schedule time, or duration for a scheduled meeting. |
| `POST /api/meetings/{code}/end` | Required `X-Host-Token` | Mark meeting `ended`, set `ended_at`, close active participant records, and revoke tokens. |

### WebSocket Signaling (`/ws/rooms/{code}`)
1. **Handshake:** Client opens `/ws/rooms/{code}` and sends an `authenticate` JSON frame containing `participant_id`, `participant_token`, optional `host_token`, and initial media states. Server responds with `room_state` and broadcasts `peer_joined`.
2. **WebRTC Relay & Media State:** Private relay for `webrtc_offer`, `webrtc_answer`, and `ice_candidate` (`target_peer_id` validated); self-only `media_state_update` broadcasts `peer_media_updated`.
3. **Host Controls:** `mute_peer`, `mute_all`, `kick_peer`, and `end_meeting` are enforced server-side (`force_mute`, `kicked`, `meeting_ended`, `host_action_ack`, `error`).

---

## Local Setup Instructions

### Prerequisites
- **Python 3.12+**
- **Node.js 20+** and **npm**
- **Git**

### 1. Backend (FastAPI + SQLite)
```bash
cd backend
python -m venv .venv
```
Activate the virtual environment:
- **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies, configure local env (optional, defaults already work), and run the server:
```bash
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
*(In PowerShell, use `Copy-Item .env.example .env`.)*
Verify health at `http://localhost:8000/api/health`.

### 2. Frontend (Next.js)
In a second terminal:
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```
*(In PowerShell, use `Copy-Item .env.example .env.local`.)*
Open `http://localhost:3000`.

---

## Docker Setup (One-Command Local Evaluation)

The repository includes multi-stage / non-root `docker/backend.Dockerfile`, `frontend/Dockerfile`, and root `docker-compose.yml`:
- Persists SQLite data across container restarts using the named Docker volume `backend_data` mounted at `/app/data`.
- Runs `uvicorn` with `--workers 1` to match in-memory `SignalingManager` room state.
- Passes `NEXT_PUBLIC_*` build args cleanly without baking secrets into images.

Run both services locally with Docker:
```bash
docker compose up --build
```
Then open `http://localhost:3000` (frontend) and `http://localhost:8000/api/health` (backend).

Stop containers (keeping database volume) or remove volume:
```bash
docker compose down
# docker compose down -v   # Also deletes persistent SQLite volume
```

---

## Environment Variable Reference

### Backend (`backend/.env`)
| Variable | Default (Dev) | Production Requirement |
| --- | --- | --- |
| `APP_ENV` | `development` | Set to `production` (`development`, `test`, `staging`, `production` accepted). |
| `DATABASE_URL` | `sqlite:///./zoom_clone.db` | Point to persistent disk path (e.g. `sqlite:////app/data/zoom_clone.db`) or PostgreSQL URL. |
| `CORS_ORIGINS` | `http://localhost:3000` | Explicit comma-separated `http(s)://` origins (no trailing slash). Wildcard `*` is rejected by `Settings` validation because credentials are enabled. |

### Frontend (`frontend/.env.local` / Build Args)
| Variable | Default (Dev) | Production Requirement |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | Must use `https://` backend URL in production. |
| `NEXT_PUBLIC_WS_BASE_URL` | `ws://localhost:8000` | Must use `wss://` backend URL in production (`webrtc-config.ts` also auto-upgrades non-local `http`/`ws` URLs when served over HTTPS). |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public frontend `https://` origin used to validate/share invite URLs. |
| `NEXT_PUBLIC_ICE_SERVERS` | `[{"urls":"stun:stun.l.google.com:19302"}]` | JSON array of STUN/TURN `RTCIceServer` entries. Never put long-lived static secrets into `NEXT_PUBLIC_*`; use short-lived ephemeral TURN credentials minted per session if deploying behind strict NATs. |

---

## Testing & Build Commands

### Backend Verification
From `backend/` (with `.venv` activated):
```bash
python -m pytest -v
python -m compileall -q app tests
```

### Frontend Verification
From `frontend/`:
```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

---

## Deployment Guide

See **[docs/deployment.md](docs/deployment.md)** for complete step-by-step instructions to deploy:
- **Next.js Frontend** on **Vercel** (`NEXT_PUBLIC_*` build-time rules, HTTPS/WSS setup).
- **FastAPI + WebSocket Backend** on **Render** or **Railway** (single-worker WebSocket constraint, explicit `CORS_ORIGINS`, persistent disk configuration, health check `/api/health`).
- **STUN/TURN Relay Guidance** and credential security recommendations.

---

## Known Limitations & Evaluation Notes

- **In-Memory Signaling (`--workers 1`):** Active room membership and WebSocket relays live in `SignalingManager` RAM, restricting the backend to a single worker process unless coordinated with Redis Pub/Sub.
- **WebRTC P2P Mesh Scaling:** Best suited for small-to-medium meetings (~2–8 participants). Larger rooms would benefit from an SFU (e.g. LiveKit or mediasoup).
- **SQLite on Free Cloud Tiers:** Ephemeral container storage resets on deploy/restart; persistent meeting history in cloud deployments requires attaching a persistent volume/disk or switching `DATABASE_URL` to managed PostgreSQL.
- **NAT Traversal:** Public STUN handles most home/office networks; external symmetric NATs or enterprise firewalls require a TURN server configured in `NEXT_PUBLIC_ICE_SERVERS`.
- **Docker Verification Note:** Docker configuration files (`docker/backend.Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`) are provided ready for use; local Docker image builds depend on having Docker Engine installed on the evaluation machine.

---

## Repository Structure

```text
ZOOM-Clone/
├── docker/
│   └── backend.Dockerfile
├── backend/
│   ├── app/
│   │   ├── api/routes/          # health.py, meetings.py, rooms.py (WS)
│   │   ├── core/                # config.py (CORS/env validation), database.py, security.py
│   │   ├── models/              # SQLAlchemy Meeting & Participant models
│   │   ├── schemas/             # Pydantic REST & WebSocket schemas
│   │   ├── services/            # meeting_service.py, signaling_manager.py
│   │   └── main.py              # FastAPI app factory & lifespan
│   ├── tests/                   # pytest test suites (DB, REST API, WebSockets, prod config)
│   ├── .dockerignore
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/                 # App Router pages (/, /join/[code], /room/[code], ...)
│   │   ├── components/          # UI shell, dashboard cards/modals, pre-join, meeting room
│   │   ├── hooks/               # useMediaDevices.ts, useWebRTC.ts
│   │   └── lib/                 # api.ts, meeting-utils.ts, webrtc-manager.ts, tests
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
