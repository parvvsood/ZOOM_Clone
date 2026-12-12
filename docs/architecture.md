# System Architecture

This document defines the architecture, data model, signaling protocol, and technical decisions for the **Zoom Clone** video conferencing platform.

---

## 1. High-Level System Architecture

```text
+-------------------------------------------------------------------+
|                   Next.js (App Router) Frontend                   |
|  - Dashboard (/)          - Pre-Join Lobby (/join/[code])         |
|  - Meeting Room (/room/[code])                                    |
|  - Typed REST Client      - WebRTC Mesh Manager + WS Client       |
+-------------------+-----------------------------+-----------------+
                    | HTTP / JSON (REST)          | WS / WSS (Signaling)
                    v                             v
+-------------------------------------------------------------------+
|                     Python FastAPI Backend                        |
|  - REST Routers (/api/meetings)   - WS Endpoint (/ws/rooms/{code})|
|  - Pydantic Schemas               - In-Memory Room/Peer Registry  |
|  - Host Token Verification        - Meeting Lifecycle Service     |
+-----------------------------------+-------------------------------+
                                    | SQLAlchemy ORM
                                    v
+-------------------------------------------------------------------+
|                         SQLite Database                           |
|  - meetings (id, meeting_code, title, description, scheduled_at,  |
|              duration_minutes, status, host_name, host_token,     |
|              created_at, started_at, ended_at)                    |
|  - participants (id, meeting_id, display_name, role, joined_at,   |
|                  left_at)                                         |
+-------------------------------------------------------------------+
```

---

## 2. Core Architectural Decisions

### Lightweight Host Authorization Without Friction

User accounts and authentication flows are intentionally omitted so guests can join meetings immediately with a display name. To enforce host privileges securely without login:

1. Creating or starting a meeting generates a random server-side `host_token`.
2. The `host_token` is returned once to the creator and stored client-side in `sessionStorage`.
3. Public meeting list/detail endpoints never expose `host_token`.
4. Protected REST operations (`PATCH /api/meetings/{code}`, `POST /api/meetings/{code}/end`) and privileged WebSocket host actions (`mute_peer`, `mute_all`, `kick_peer`, `end_meeting`) verify the submitted `host_token` on the backend.

### WebRTC Peer-to-Peer Mesh Topology

For small-to-medium meetings (2–8 participants), a peer-to-peer WebRTC mesh orchestrated over FastAPI WebSockets avoids dedicated SFU infrastructure while keeping SDP offer/answer negotiation, ICE candidate exchange, and media track lifecycle transparent.

- **Glare Prevention:** Peers use a deterministic initiator rule (e.g., newly joined peer or lexicographically greater peer ID initiates `webrtc_offer`) so simultaneous offers do not collide.
- **STUN Configuration:** ICE servers are configured via `NEXT_PUBLIC_ICE_SERVERS` (defaulting to Google public STUN in local development).

---

## 3. Database Schema (SQLite + SQLAlchemy)

SQLite runs with `PRAGMA foreign_keys=ON`.

### `meetings`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | Integer (PK) | Auto-increment primary key |
| `meeting_code` | String (Unique, Indexed) | Formatted `XXX-XXX-XXXX` identifier |
| `title` | String | Meeting title |
| `description` | Text (Nullable) | Optional meeting agenda/notes |
| `scheduled_at` | DateTime (UTC) | Scheduled or instant start timestamp |
| `duration_minutes` | Integer | Planned duration in minutes |
| `status` | String | `scheduled` \| `active` \| `ended` |
| `host_name` | String | Display name of the host |
| `host_token` | String | Server-generated secret token (never returned on public reads) |
| `created_at` | DateTime (UTC) | Record creation timestamp |
| `started_at` | DateTime (UTC, Nullable) | Timestamp when room became active |
| `ended_at` | DateTime (UTC, Nullable) | Timestamp when meeting ended |

### `participants`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | Integer (PK) | Auto-increment primary key |
| `meeting_id` | Integer (FK -> `meetings.id`) | Associated meeting |
| `display_name` | String | Participant display name entered in pre-join/join |
| `role` | String | `host` \| `participant` |
| `joined_at` | DateTime (UTC) | Join timestamp |
| `left_at` | DateTime (UTC, Nullable) | Leave/disconnect timestamp |

---

## 4. REST API Contract (Planned)

| Method & Path | Purpose | Auth |
| --- | --- | --- |
| `GET /api/health` | Service liveness check (`{"status": "ok"}`) | Public |
| `POST /api/meetings` | Create instant or scheduled meeting; returns `host_token` | Public |
| `GET /api/meetings` | List `upcoming` and `recent` meetings | Public |
| `GET /api/meetings/{code}` | Fetch normalized meeting metadata | Public |
| `POST /api/meetings/{code}/join` | Validate active/scheduled status and register participant | Public |
| `PATCH /api/meetings/{code}` | Update scheduled meeting details | `host_token` |
| `POST /api/meetings/{code}/end` | Mark meeting as `ended` with `ended_at` | `host_token` |

---

## 5. WebSocket Signaling Protocol (`/ws/rooms/{code}`)

An in-memory `SignalingManager` maintains active rooms and connected peers (`participant_id`, `display_name`, `is_host`, `audio_enabled`, `video_enabled`, `screen_sharing`, `websocket`).

### Client -> Server Events

- `join_room` — Register peer presence and initial media flags (plus optional `host_token`).
- `webrtc_offer` — Targeted SDP offer (`target_peer_id`, `sdp`).
- `webrtc_answer` — Targeted SDP answer (`target_peer_id`, `sdp`).
- `ice_candidate` — Targeted ICE candidate (`target_peer_id`, `candidate`).
- `media_state_update` — Broadcast mic, camera, and screen-sharing toggles.
- `host_action` — Host-only command (`mute_peer`, `mute_all`, `kick_peer`, `end_meeting`) verified against `host_token`.

### Server -> Client Events

- `room_state` — Snapshot of existing peers and host info sent on join.
- `peer_joined` — Notification when a new peer enters the room.
- `peer_left` — Notification when a peer disconnects or is removed.
- `webrtc_offer` / `webrtc_answer` / `ice_candidate` — Relayed signaling payloads with sender peer ID.
- `peer_media_updated` — Broadcast of a peer's updated mic/cam/screen state.
- `host_command` — Directed or room-wide enforcement (`force_mute`, `kicked`, `meeting_ended`).
- `error` — Validation or authorization failure payload.

---

## 6. Monorepo Structure

```text
ZOOM-Clone/
├── .github/ISSUE_TEMPLATE/   # Engineering task template
├── backend/                  # FastAPI + SQLAlchemy + WebSocket signaling server
├── frontend/                 # Next.js (App Router) + TypeScript + Tailwind CSS
├── docs/                     # Architecture and design documentation
├── .gitignore
└── README.md
```
