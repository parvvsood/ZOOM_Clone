# Zoom Clone

A full-stack Zoom-inspired video conferencing web application built with **Next.js (App Router)**, **FastAPI**, **WebSockets**, **WebRTC**, and **SQLite**.

> **Status:** Milestone 6 (Issue #14) — Complete dashboard, pre-join lobby, WebRTC peer mesh, WebSocket signaling, participants & host controls, and automated verification suite.

---

## Core Capabilities

- **Zoom-Inspired Dashboard (`/`)**: Left sidebar navigation, quick-action cards (New Meeting, Join, Schedule, Share/Invite), and live Upcoming & Recent meeting lists.
- **Instant & Scheduled Meetings**: Generates unique formatted meeting codes (`XXX-XXX-XXXX`) and shareable invite URLs (`/join/XXX-XXX-XXXX`) with UTC scheduling and SQLite persistence.
- **Pre-Join Lobby (`/join/[code]`)**: Accepts meeting IDs or full invitation links, validates room availability, requires a display name, and provides local camera/mic preview & device toggles before joining.
- **Real-Time Meeting Room (`/room/[code]`)**: Peer-to-peer WebRTC mesh over FastAPI WebSockets supporting audio mute/unmute, video on/off, screen sharing, dynamic responsive video grid, and a Zoom-style bottom control bar.
- **Participants Panel & Host Controls**: Live participant roster with server-verified `host_token` controls (`Mute`, `Mute All`, `Remove`, `End Meeting for All`).
- **Responsive Design**: Adaptive layouts across desktop, tablet, and mobile viewports.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | Next.js (App Router), React, TypeScript, Tailwind CSS, `lucide-react` |
| **Real-Time Media** | WebRTC (`RTCPeerConnection` mesh, `getUserMedia`, `getDisplayMedia`) |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic v2, Pydantic Settings |
| **Signaling** | FastAPI WebSockets (`/ws/rooms/{code}`) |
| **Database** | SQLite + SQLAlchemy ORM |
| **Testing** | `pytest`, `httpx`, Node.js built-in test runner (`node --test`), ESLint, `tsc --noEmit` |

---

## Architecture Overview

See [docs/architecture.md](docs/architecture.md) for the complete system diagram, SQLite schema, REST API contract, and WebSocket signaling protocol.

```text
Next.js Frontend (/, /join/[code], /room/[code])
   ├── HTTP/JSON (REST) ──▶ FastAPI (/api/meetings) ──▶ SQLite (SQLAlchemy)
   └── WS/WSS Signaling ──▶ FastAPI (/ws/rooms/{code}) ──▶ In-Memory Room/Peer Registry
   └── Peer-to-Peer WebRTC Media Mesh (Audio / Video / Screen Share)
```

---

## Repository Structure

```text
ZOOM-Clone/
├── .github/
│   └── ISSUE_TEMPLATE/
│       └── task.md           # Issue specification template
├── backend/                  # FastAPI + Pydantic Settings backend (health & CORS)
├── frontend/                 # Next.js App Router + TypeScript + Tailwind CSS frontend
├── docs/
│   └── architecture.md       # System architecture & signaling specification
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Node.js** `>= 20` and **npm**
- **Python** `>= 3.11`
- **Git**

---

## Local Setup

### 1. Backend (`backend/`)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1   # On macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```

Verify the backend health endpoint:

```powershell
Invoke-RestMethod http://localhost:8000/api/health
# Expected: @{ status = "ok" }
```

`backend/.env.example` variables:

```env
APP_ENV=development
DATABASE_URL=sqlite:///./zoom_clone.db
CORS_ORIGINS=http://localhost:3000
```

### 2. Frontend (`frontend/`)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

`frontend/.env.example` variables:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
NEXT_PUBLIC_WS_BASE_URL=ws://localhost:8000
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"}]
```

---

## Automated Verification & Testing

Every documented check runs from a clean local state without requiring a pre-populated database or physical camera/microphone hardware.

### Backend Verification (`backend/`)

Activate the virtual environment first (`.venv\Scripts\Activate.ps1` on Windows PowerShell or `source .venv/bin/activate` on macOS/Linux), then run:

```powershell
cd backend
python -m pytest -v
python -m compileall -q app tests
```

The backend suite uses isolated temporary SQLite databases via `pytest` `tmp_path` fixtures covering ORM constraints, legacy SQLite schema upgrades, REST validation/authorization, and WebSocket signaling/host controls.

### Frontend Verification (`frontend/`)

```powershell
cd frontend
npm test
npm run lint
npx tsc --noEmit
npm run build
```

- `npm test`: Runs Node's test runner (`node --test`) across meeting parsing/validation, REST API client, dashboard actions, pre-join media fallbacks, WebRTC signaling/negotiation/cleanup, room grid layouts, and host controls tests.
- `npm run lint`: Runs ESLint (`eslint-config-next`).
- `npx tsc --noEmit`: Runs strict TypeScript typechecking.
- `npm run build`: Builds the optimized Next.js production bundle.

---

## Development Roadmap

| Order | Issue | Milestone |
| --- | --- | --- |
| 1 | `#1` Repo Initialization, Structure & Docs | 1. Project Foundation |
| 2 | `#2` Frontend & Backend Scaffolding + Env Config | 1. Project Foundation |
| 3 | `#3` Zoom-Inspired Design System & Responsive Layout Shell | 2. Dashboard and UI |
| 4 | `#4` Dashboard Action Cards, Upcoming & Recent Panels (UI) | 2. Dashboard and UI |
| 5 | `#5` Join Meeting & Schedule Meeting Modals (UI) | 2. Dashboard and UI |
| 6 | `#6` SQLite Database & SQLAlchemy Models | 3. Backend and Database |
| 7 | `#7` Meeting REST API Endpoints & Pydantic Validation | 3. Backend and Database |
| 8 | `#8` Frontend API Client & Live Dashboard Integration | 4. Meeting Workflows |
| 9 | `#9` End-to-End New, Schedule & Join/Pre-Join Flows | 4. Meeting Workflows |
| 10 | `#10` FastAPI WebSocket Signaling Server & Room Manager | 5. Real-Time Video Conferencing |
| 11 | `#11` WebRTC Peer Engine & Local Media Controls | 5. Real-Time Video Conferencing |
| 12 | `#12` Meeting Room UI, Video Grid & Bottom Toolbar | 5. Real-Time Video Conferencing |
| 13 | `#13` Participants Panel & Server-Enforced Host Controls | 5. Real-Time Video Conferencing |
| 14 | `#14` Automated Backend & Frontend Test Suite | 6. Testing and Deployment |
| 15 | `#15` Production Hardening, Deployment Config & Final Docs | 6. Testing and Deployment |
