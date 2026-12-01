# VUTTA RADIO

**Your Voice, Your Music, Your World.**
A VUTTA Group Of Company initiative — India.

A complete, professional internet-radio platform: public radio website, PWA,
HTML5 live player, secure REST API + admin dashboard (16 modules), SQLite
database with migrations, a Cloudflare Workers + D1 backend alternative, a
podcast section, Bengali/Hindi/English interface languages, and a full
Icecast + Liquidsoap streaming stack (24/7 AutoDJ with automatic live-RJ
takeover and fallback).

---

## 1. System architecture (one paragraph)

```
[Listeners] ──HTTP──▶ [Static website + PWA]  (Cloudflare Pages or any static host)
     │                      │  fetch /api/*                    ▲
     │                      ▼                                  │ /api/now-playing (polls Icecast)
     │              [Node.js REST API + Admin]  ◀── session/CSRF ┘
     │              (Express + node:sqlite)  ──writes──▶ playlists/*.m3u8 (shared volume)
     │                                                       │ watch
     └── HTTP audio stream ──▶ [Icecast] ◀──source── [Liquidsoap AutoDJ]
                                  ▲ mount /live          mount /autodj, harbor :8005
                                  └── live RJ encoder (Butt / Mixxx / RadioDJ)
```

Key separation: **the website is static** (it can run on Cloudflare Pages for
free). **Continuous audio broadcasting requires an always-on process**
(Icecast + Liquidsoap) — that is impossible on static hosting and must run on
a small always-on Linux host via Docker Compose (`streaming/docker-compose.yml`).
The backend API can run anywhere Node.js 22+ runs (same host as the streaming
stack is simplest). The website and the API are fully decoupled: set
`API_BASE`/reverse-proxy path if you host them on different origins.

## 2. Repository layout

```
vutta-radio/
├── web/                      # Static website + PWA (deploy to Cloudflare Pages)
│   ├── index.html …          #   Home, Live, About, Programmes, Schedule,
│   │                         #   Presenters, Podcasts, Advertise, Contact,
│   │                         #   Privacy, Terms, offline
│   ├── admin/                #   Admin dashboard SPA (login-gated, 16 modules)
│   ├── assets/               #   CSS, JS (player/api/main/i18n), icons, lang/
│   ├── manifest.webmanifest  #   PWA manifest
│   ├── sw.js                 #   Service worker (never caches API/stream/admin)
│   └── _headers              #   Cloudflare Pages security headers
├── server/                   # Backend REST API option A (Node.js 22+, Express)
│   ├── src/                  #   app, config, sqlite DB + migrations,
│   │                         #   middleware (auth/CSRF/rate-limit/validation),
│   │                         #   routes, services (icecast, playlists, audio, backup)
│   ├── scripts/              #   seed.js, bootstrap-admin.js
│   ├── test/                 #   55 automated tests (node:test)
│   └── package.json
├── workers-api/              # Backend REST API option B (Cloudflare Workers + D1)
│   ├── src/                  #   framework-free router/handlers for Workers
│   ├── migrations/           #   D1 SQL migrations
│   ├── test/                 #   41 automated tests (node:test, D1 shim)
│   └── wrangler.toml
├── streaming/                # Always-on streaming stack (Docker Compose)
│   ├── icecast/              #   Icecast config template + Dockerfile + entrypoint
│   ├── liquidsoap/           #   AutoDJ config + Dockerfile + entrypoint
│   ├── docker-compose.yml
│   └── .env.example
├── docs/                     # Architecture, security, admin manual, RJ manual,
│                             # backup/recovery, testing report, deployment
├── scripts/                  # icon generator, backup.sh, restore.sh
├── .env.example              # backend + compose environment template
├── DEPLOYMENT.md             # step-by-step deployment (Pages/Workers/D1/Docker)
├── API-DOCUMENTATION.md      # every endpoint of both backends
├── ADMIN-MANUAL.md           # administrator handbook
├── RJ-BROADCASTING-MANUAL.md # Butt/Mixxx live broadcast setup
├── SECURITY-AUDIT.md         # security review and results
├── TEST-REPORT.md            # executed test results
└── FINAL-REPORT.md           # verified implementation & test results
```

## 3. Requirements

- Node.js ≥ 22.5 (uses the built-in `node:sqlite` module — no native deps)
- Docker + Docker Compose v2 (for the streaming stack, on the always-on host)
- A free Cloudflare Pages account (optional — any static hosting works)

## 4. Installation

### 4.1 Backend API

```bash
cd server
npm install            # express only; npm audit: 0 vulnerabilities
npm run migrate        # applies SQL migrations (auto-run on boot too)
npm run seed           # creates admin, demo RJ, programmes, weekly schedule
npm start              # http://localhost:3000
```

The seed generates a strong admin password and writes it to
`server/data/.bootstrap-admin-password` (chmod 600) **only if** `ADMIN_PASSWORD`
is not set. Read it, store it in a password manager, delete the file. You can
also create/reset the super admin interactively at any time:

```bash
npm run bootstrap-admin
```

Then log in at `http://localhost:3000/admin/`.

### 4.2 Environment

Copy `.env.example` to `.env` (project root) and set:

- `ICECAST_PUBLIC_HOST` / `ICECAST_PUBLIC_PORT` — the public address listeners'
  players will connect to (the website only receives this URL from the API).
- `ICECAST_HOST` / `ICECAST_PORT` — where the API finds Icecast's status page
  internally (`http://host:port/status-json.xsl`).
- `MUSIC_DIR` / `PLAYLIST_DIR` — media folders shared with the Liquidsoap
  container (see `streaming/.env.example`; both `.env` files must agree).
- Optional: `SESSION_SECRET` (else auto-generated with mode 600).

All secrets stay server-side. No credentials are ever sent to the browser —
the player only receives the public stream URL.

### 4.3 Streaming stack (always-on host)

```bash
cd streaming
cp .env.example .env
# set ICECAST_SOURCE_PASSWORD, ICECAST_RELAY_PASSWORD, ICECAST_ADMIN_PASSWORD,
# LIVE_BROADCAST_PASSWORD, MUSIC_DIR, PLAYLIST_DIR (absolute host paths)
docker compose up -d --build
docker compose ps          # both services healthy
curl http://localhost:8000/status-json.xsl   # Icecast status (JSON)
```

What comes up:

- **Icecast** on port 8000 — public listener mounts:
  - `/live` — what players tune to; falls back to `/autodj` automatically
  - `/autodj` — Liquidsoap's continuous AutoDJ feed
- **Liquidsoap** — AutoDJ + live harbor on port 8005, telnet control on
  127.0.0.1:1234 (used by the admin dashboard's AutoDJ module).

### 4.4 Website (Cloudflare Pages or any static host)

```bash
# push the web/ directory as the Pages build output (no build step needed)
#   Pages project → "Upload assets" or connect a Git repo with output dir "web"
```

If the API runs on a different origin, the site needs it on the same origin
path `/api` (use a reverse proxy or a Pages redirect rule) — `web/assets/js/api.js`
reads `window.API_BASE` if you need to point it elsewhere.

Set `PUBLIC_URL` in the backend `.env` to the site's final URL.

### 4.5 Workers + D1 backend alternative (zero-cost, no always-on host for the API)

`workers-api/` is a Cloudflare Workers implementation of the same REST API on
Cloudflare D1 (free plan). It hosts the API and admin data but **not** the
audio stream — Icecast/Liquidsoap still need an always-on host.

```bash
cd workers-api
npm install -g wrangler          # or: npx wrangler
wrangler d1 create vutta_db      # paste the id into wrangler.toml
wrangler d1 migrations apply vutta_db --remote
wrangler secret put SESSION_SECRET
wrangler deploy
wrangler d1 execute vutta_db --remote --command "SELECT COUNT(*) FROM users"
# First admin: POST /api/auth/bootstrap (allowed only while the users table is empty)
```

See `DEPLOYMENT.md` for the full procedure and `API-DOCUMENTATION.md` for all
endpoints.

### 4.6 Verify

```bash
cd server && npm test                        # 55 tests: API, auth, RBAC, security, DB, podcasts, listeners
curl http://localhost:3000/api/health        # {"status":"ok",...}
cd ../workers-api && npm test                # 41 tests against a D1-compatible shim
```

## 5. Daily operation

| Task | Where |
|---|---|
| Upload music, build playlists | Admin → Audio library / Playlists |
| Publish podcast episodes | Admin → Podcasts |
| Programmes & weekly schedule | Admin → Programmes / Schedule |
| Go live as an RJ | See `docs/rj-manual.md` (encoder → Icecast `/live`) |
| Skip AutoDJ track | Admin → AutoDJ controls → Skip |
| Listener statistics | Admin → Listener statistics |
| Edit site content | Admin → Website content |
| Users & roles | Admin → User management (Super Admin only) |
| Backup / restore | Admin → Backup & restore + `scripts/backup.sh` |

## 6. Testing

```bash
cd server
npm test        # node:test — 55 tests, all public
cd ../workers-api
npm test        # node:test — 41 tests, all public
```

Covers: authentication, CSRF, RBAC (4 roles), input validation, rate limiting,
security headers, SQL-injection resistance, path traversal, upload validation
(magic-byte checks), playlist→M3U generation, Icecast status parsing, now/next
schedule logic, backups, migrations idempotency, audit logging, password
hashing (scrypt on Express / PBKDF2-SHA-256 on Workers), podcasts, listener
events, CORS, and the secure first-admin bootstrap.

`docs/testing-report.md` records which streaming checks were executed here and
which are BLOCKED (no Docker daemon / Icecast binary in the development
sandbox) with the exact commands to run them on a Docker host.

## 7. Free-tier deployment reality (read this)

- Static website + PWA: **free** (Cloudflare Pages).
- API: free on any small always-on host (run beside the streaming stack).
- 24/7 audio: **requires an always-on process** — static hosting cannot do it.
  The Docker Compose stack runs on any Linux VM/container host you control.
  Bandwidth for streaming is your host's; nothing in this project depends on a
  paid service.

## 8. Documentation

- `docs/architecture.md` — components, data flow, design decisions
- `docs/deployment.md` — Cloudflare Pages + streaming host, step by step
- `docs/security.md` — threat model, controls, secrets management
- `docs/admin-manual.md` — every dashboard module explained
- `docs/rj-manual.md` — how RJs broadcast live (Butt/Mixxx settings)
- `docs/backup-recovery.md` — backup, restore, disaster recovery
- `docs/testing-report.md` — executed tests and blocked items

## 9. License / credits

Application code: © 2026 VUTTA Radio, A VUTTA Group Initiative. Built with
open-source software (Node.js, Express, SQLite, Icecast, Liquidsoap, FFmpeg).
