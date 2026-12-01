# VUTTA RADIO — DEPLOYMENT GUIDE

This project has three independently deployable parts. **Audio streaming is
never hosted on Cloudflare Pages or Workers** — continuous broadcasting
requires an always-on process on a Linux host you control.

| Part | Technology | Can be free? | 24/7 audio? |
|---|---|---|---|
| Website + PWA | `web/` → Cloudflare Pages (or any static host) | Yes | No (it is a website) |
| REST API + Admin DB | A: `server/` (Node 22 + SQLite) or B: `workers-api/` (Cloudflare Workers + D1) | Yes | No (it is an API) |
| Audio streaming | `streaming/` (Icecast + Liquidsoap via Docker Compose) | Needs an always-on Linux host | **Yes — this is the only part that streams** |

---

## 1. Website (Cloudflare Pages)

1. Cloudflare Dashboard → Workers & Pages → Create → Pages.
2. Upload the `web/` directory directly ("Direct Upload") or connect a Git
   repository with **build command: none** and **output directory: `web`**.
3. No build step is required. `manifest.webmanifest`, `sw.js`, `_headers` ship
   as-is.
4. Note the final origin (e.g. `https://vuttaradio.pages.dev`).

The site calls the API on the **same origin** under `/api/*`. Two options:

- **Same-origin proxy (recommended):** add a Pages `_redirects` rule
  ` /api/* https://<api-host>/api/:splat 200` (proxied), or use a Worker route.
- **Workers backend:** deploy the Workers API on a `workers.dev` subdomain and
  proxy `/api/*` to it from the Pages project (Functions or `_redirects`).

## 2a. API option A — Express + SQLite (always-on host)

Runs on the same Linux host as the streaming stack (simplest).

```bash
cd server
npm install
npm run migrate
npm run bootstrap-admin     # interactive secure first-admin (or npm run seed)
cp ../.env.example ../.env  # then set every value; NEVER commit .env
npm start                   # listens on :3000; put behind nginx/Caddy for TLS
```

Health check: `GET /api/health` → `{"status":"ok",...}`.

## 2b. API option B — Cloudflare Workers + D1

```bash
cd workers-api
npx wrangler login
npx wrangler d1 create vutta_db          # copy database_id into wrangler.toml
npx wrangler d1 migrations apply vutta_db --remote
npx wrangler secret put SESSION_SECRET    # 32+ random bytes
npx wrangler deploy
```

Then, in `wrangler.toml [vars]`:

- `ALLOWED_ORIGIN` — comma-separated list of site origins allowed by CORS
  (e.g. `https://vuttaradio.pages.dev,http://localhost:8788`).
- `STREAM_STATUS_URL` — internal URL of Icecast's `status-json.xsl`
  (e.g. `http://<stream-host>:8000/status-json.xsl`). Leave empty until the
  streaming host exists; the API then reports the station honestly as offline.
- `STREAM_PUBLIC_URL` — the public stream URL handed to the player
  (e.g. `https://stream.example.in/live`).
- `COOKIE_SECURE` — `true` in production (HTTPS only).
- `SESSION_TTL_HOURS` — admin session lifetime (default 12).

First admin (no default credentials exist anywhere in the project):

```bash
curl -X POST https://<worker>/api/auth/bootstrap \
  -H 'content-type: application/json' \
  -d '{"username":"<choose>","email":"<you>@example.in","password":"<12+ chars, letters+numbers>"}'
```

This endpoint is permanently locked (`403 already_initialized`) once one admin
exists. Rate limit: 5 attempts/hour.

Local development: `npx wrangler dev` + `npx wrangler d1 migrations apply vutta_db --local`.

## 3. Streaming (always-on Linux host — the only part that broadcasts audio)

Requirements: Docker + Docker Compose v2, ports 8000 (listeners) and 8005
(RJ encoders) reachable as configured.

```bash
cd streaming
cp .env.example .env
# set: ICECAST_SOURCE_PASSWORD, ICECAST_RELAY_PASSWORD, ICECAST_ADMIN_PASSWORD,
#      LIVE_BROADCAST_PASSWORD, MUSIC_DIR, PLAYLIST_DIR (absolute host paths)
docker compose up -d --build
docker compose ps                  # both services "healthy"
curl http://localhost:8000/status-json.xsl
```

Services:

- **icecast** — port 8000. Mount `/autodj` (Liquidsoap feed) and `/live`
  (RJ encoder feed, fallback-priority configured so live takes over AutoDJ).
- **liquidsoap** — AutoDJ reading `PLAYLIST_DIR/*.m3u8`, harbor source on
  :8005 for live RJs, telnet control on 127.0.0.1:1234.

Restart/recovery: `restart: unless-stopped` is set on both services. Logs:
`docker compose logs -f icecast liquidsoap`.

**Honest limitation:** Cloudflare Pages and Workers cannot run Icecast or
Liquidsoap. Until you deploy this stack on an always-on host and verify it,
the platform reports itself as OFFLINE — nothing in the UI fakes a live
status.

## 4. Wiring the parts together

1. Deploy the website (step 1) → note origin.
2. Deploy the API (2a or 2b) → set `ALLOWED_ORIGIN` to the website origin.
3. Deploy streaming (step 3) → set the API's `STREAM_STATUS_URL` and
   `STREAM_PUBLIC_URL` (option A: `.env`; option B: `wrangler.toml`).
4. Upload music files into `MUSIC_DIR` on the streaming host, then create
   playlists in Admin → Playlists and export them as M3U into `PLAYLIST_DIR`
   (`GET /api/playlists/:id/m3u` gives the exact content for Liquidsoap).
5. Open the site, press play: the player connects to `STREAM_PUBLIC_URL`.

## 5. Backups

- Option A: Admin → Backup & restore (download/upload JSON) and
  `scripts/backup.sh` (SQLite + playlists).
- Option B: `GET /api/admin/backup` (JSON export) and
  `POST /api/admin/restore`; D1 also supports time travel on paid plans —
  do not rely on it; export regularly.

## 6. Pre-flight checklist

- [ ] `GET /api/health` returns 200 on the deployed API.
- [ ] First admin created via bootstrap/seed; password stored in a manager.
- [ ] `COOKIE_SECURE=true` (Workers) / HTTPS termination (Express) in prod.
- [ ] `docker compose ps` shows icecast + liquidsoap healthy (if deployed).
- [ ] Player shows **LIVE** only when Icecast is actually reachable.
- [ ] `ALLOWED_ORIGIN` lists only your own origins.
