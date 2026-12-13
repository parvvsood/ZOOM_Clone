# Production Deployment Guide

This guide covers deploying the **Zoom Clone** application to production using **Vercel** for the Next.js frontend and **Render** or **Railway** for the FastAPI + WebSocket backend.

> **Status Note:** This document provides verified configuration and architectural requirements. Live cloud deployment has not been executed from this repository environment and should be verified end-to-end once provisioned.

---

## 1. Production Architecture Checklist

- **HTTPS + WSS Required:** Browser WebRTC APIs (`getUserMedia`, `getDisplayMedia`) and secure WebSocket signaling (`wss://`) require HTTPS in non-localhost environments.
- **Explicit CORS Origins:** `backend/app/core/config.py` forbids wildcard (`*`) CORS origins when `allow_credentials=True` and requires at least one explicit `http(s)://` origin when `APP_ENV=production`.
- **Single Backend Worker:** `SignalingManager` holds active rooms and peer WebSockets in process memory (`--workers 1`). Running multiple worker processes without Redis pub/sub will split rooms across workers.
- **Persistent SQLite Disk or External DB:** Ephemeral container filesystems reset on redeploy/restart; mount a persistent disk for SQLite or switch `DATABASE_URL` to a managed PostgreSQL database for durable multi-deploy history.
- **STUN + TURN for Real Networks:** Public STUN works for ~80% of consumer networks, while symmetric NATs and corporate firewalls require a TURN relay.

---

## 2. Backend Deployment (Render or Railway)

### Option A: Render (Python or Docker Web Service)

1. Connect the repository in Render and create a **Web Service**:
   - **Root Directory:** `backend`
   - **Runtime:** Python 3.12 (or **Docker** using `docker/backend.Dockerfile`)
   - **Build Command (Python runtime):** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT` *(keep single worker `--workers 1`)*
   - **Health Check Path:** `/api/health`
2. Attach a **Persistent Disk** (paid Render plan feature; mount path e.g. `/var/data`) so SQLite persists across restarts and deploys.
3. Configure **Environment Variables**:

```env
APP_ENV=production
DATABASE_URL=sqlite:////var/data/zoom_clone.db
CORS_ORIGINS=https://your-app.vercel.app
```

*(Multiple frontend origins such as Vercel preview domains can be comma-separated without trailing slashes: `https://your-app.vercel.app,https://your-preview.vercel.app`.)*

### Option B: Railway (Docker or Railpack)

1. Create a new Railway service pointing at `/backend` as Root Directory with the **Railpack** builder (`pip install -r requirements.txt`, start command `sh -c "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"`, healthcheck `/api/health`). *(Keeping the Docker file at `docker/backend.Dockerfile` ensures Railway uses Railpack natively instead of auto-detecting Docker.)*
2. Attach a persistent **Volume** mounted at `/app/data`.
3. Configure **Variables**:

```env
APP_ENV=production
DATABASE_URL=sqlite:////app/data/zoom_clone.db
CORS_ORIGINS=https://your-app.vercel.app
```

4. Ensure Railway's public domain terminates TLS (`https://` and `wss://`) and routes to `$PORT`.

---

## 3. Frontend Deployment (Vercel)

1. Import the repository into Vercel and set:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Next.js
   - **Build Command:** `npm run build`
2. Configure **Environment Variables** in Vercel Project Settings:

```env
NEXT_PUBLIC_API_BASE_URL=https://your-backend.onrender.com
NEXT_PUBLIC_WS_BASE_URL=wss://your-backend.onrender.com
NEXT_PUBLIC_APP_URL=https://your-app.vercel.app
NEXT_PUBLIC_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"}]
```

> **Important (`NEXT_PUBLIC_*`):** Next.js inlines `NEXT_PUBLIC_*` values into client bundles at **build time**. Any change to `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WS_BASE_URL`, `NEXT_PUBLIC_APP_URL`, or `NEXT_PUBLIC_ICE_SERVERS` requires a fresh Vercel deployment to take effect.

3. After Vercel finishes deploying, confirm the exact production origin (`https://your-app.vercel.app`) matches the backend's `CORS_ORIGINS` without a trailing `/`.

---

## 4. STUN & TURN Server Configuration

Default configuration uses Google's public STUN server:

```env
NEXT_PUBLIC_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"}]
```

To configure TURN relay support (recommended for external multi-network evaluations):

```env
NEXT_PUBLIC_ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.example.com:3478","username":"<ephemeral-user>","credential":"<ephemeral-credential>"}]
```

### TURN Security Best Practices

- **Client Exposure Warning:** Any value inside `NEXT_PUBLIC_ICE_SERVERS` is embedded into public browser JavaScript and visible in DevTools.
- **Never Embed Long-Lived Static Secrets:** Use a managed TURN provider (such as Metered, Twilio Network Traversal Service, or Cloudflare Calls TURN) or self-hosted `coturn` configured for short-lived time-limited HMAC REST credentials (`use-auth-secret`) minted per session by a server endpoint.
- **Host & Participant Token Hygiene:** Both `host_token` and `participant_token` are stored SHA-256 hashed on the backend and kept only in browser `sessionStorage` on the client—never in URLs, query parameters, `localStorage`, or logs.

---

## 5. Platform Limitations & Paid Infrastructure Notes

| Area | Limitation / Production Requirement |
| --- | --- |
| **SQLite Persistence on Free Tiers** | Render free web services spin down after inactivity and wipe local filesystem state on every restart/deploy; persistent SQLite requires a paid persistent disk/volume or switching `DATABASE_URL` to managed PostgreSQL. |
| **WebSocket Concurrency & Scaling** | `SignalingManager` stores rooms in local RAM, limiting the backend to 1 Uvicorn worker/instance. Horizontal scaling requires a shared coordinator such as Redis Pub/Sub. |
| **TURN Relay Cost** | Public STUN servers are free, whereas TURN media relay servers consume bandwidth and typically require a paid quota or self-hosted VPS (`coturn`). |
| **WebRTC Mesh Bandwidth** | Peer-to-peer mesh scales well for 2–8 participants; larger rooms require a Selective Forwarding Unit (SFU) such as LiveKit or mediasoup. |
