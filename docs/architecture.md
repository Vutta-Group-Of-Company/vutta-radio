# VUTTA RADIO — System Architecture

## 1. Components

| Component | Technology | Responsibility |
|---|---|---|
| Website + PWA | Static HTML/CSS/JS, Service Worker | Public radio site (9 pages), installable app, offline shell |
| Admin dashboard | Static SPA (`web/admin/`) | 15 modules; talks only to the REST API |
| REST API | Node.js 22, Express 4 | Auth, RBAC, content, music, schedule, stats, AutoDJ control |
| Database | SQLite (built-in `node:sqlite`, WAL) | Users, sessions, tracks, playlists, programmes, schedule, presenters, content, stats, logs |
| Streaming server | Icecast 2 (Docker) | Listener connections, mounts, AutoDJ↔live fallback, status JSON |
| AutoDJ engine | Liquidsoap 2.2 (Docker) | Continuous rotation, crossfade, fallback playlist, live harbor, telnet control |
| Live broadcasting | Harbor input (Icecast `/live` + Liquidsoap harbor :8005) | RJ encoders connect; automatic takeover |
| Backups | `VACUUM INTO` + file copies; host scripts | Point-in-time restore capability |

## 2. Data flow

### Listener playback
1. Player (`web/assets/js/player.js`) asks `GET /api/now-playing`.
2. Backend polls `http://ICECAST_HOST:PORT/status-json.xsl` (3 s timeout) and
   returns honest state: `online`, `isLive`, `title`, `artist`, `listeners`,
   `streamUrl` (the **public** Icecast URL from `ICECAST_PUBLIC_*`).
3. The `<audio>` element connects **directly to Icecast** — audio never
   transits the API.
4. If Icecast is unreachable the API answers `online:false` with a notice; the
   player shows **Offline** and retries with exponential backoff. It never
   fakes playback.

### AutoDJ
1. Admin uploads tracks → validated (magic bytes, extension match, size) →
   stored under `MUSIC_DIR`.
2. Admin builds playlists → backend rewrites `playlists/<slug>.m3u8` **and**
   the two files Liquidsoap watches: `main.m3u8` (active fallback playlist)
   and `fallback.m3u8`.
3. Liquidsoap `playlist(reload_mode="watch")` picks up changes without
   restart; `fallback(rotation, safety)` guarantees no silence.
4. Liquidsoap encodes MP3 128 kbps 44.1 kHz stereo → Icecast mount `/autodj`.

### Live RJ takeover
- Icecast `/live` mount is configured with `fallback-mount=/autodj` and
  `fallback-override=1`.
- No live source → listeners receive `/autodj`.
- RJ encoder connects (source password) → listeners are **moved** to `/live`.
- RJ disconnects → listeners are **moved back** to `/autodj` automatically.
- A single source password prevents competing sources from hijacking the
  mount; the Liquidsoap harbor accepts only one live connection.

### AutoDJ control
- Admin dashboard → AutoDJ controls → `POST /api/autodj/command` with a
  whitelist (`autodj.skip`, `autodj.get_status`, `uptime`, …).
- Backend opens a TCP connection to Liquidsoap's telnet interface
  (`LIQUIDSOAP_TELNET_HOST:PORT`), sends the command, returns the raw output.
- When Liquidsoap is not running the endpoint returns HTTP 502 with an
  explanatory error — no fake success.

## 3. Why these choices

- **SQLite + node:sqlite**: zero native compilation, zero-cost, single-file
  backups (`VACUUM INTO`), sufficient for a station's admin workload; WAL mode
  for concurrent readers.
- **No frontend build step**: the site is plain static files — directly
  deployable to Cloudflare Pages, trivially cacheable, no supply chain.
- **Express 4 only dependency** on the server: minimal audit surface
  (`npm audit` = 0 vulnerabilities), everything else is Node stdlib
  (scrypt, crypto-random sessions, HMAC-free signed nothing — sessions are
  DB rows, revocable).
- **Icecast fallback-mount** rather than application-level switching: the
  AutoDJ↔live transition happens at the stream level with no listener
  interruption and no dependence on the API being up.
- **Playlist files as the API→Liquidsoap contract**: simple, observable
  (`.m3u8` files on disk), and Liquidsoap's `watch` reload removes restart
  needs.

## 4. Security boundaries

- Browser gets: public pages, public read-only API (`station`, `programmes`,
  `schedule`, `presenters`, `now-playing`, `content`, `contact` POST) and its
  own session. Nothing else.
- Admin API: session cookie (HttpOnly, SameSite=Lax, Secure in production)
  + CSRF token (double data path: DB-stored per-session token, sent via
  `X-CSRF-Token`) + role check on every route.
- Streaming secrets live only in the streaming containers' environment
  (`streaming/.env`, injected at runtime into generated configs with mode 600).
- Uploads: extension allowlist, magic-byte check, extension/content
  consistency, size cap, random stored filename, path-join confinement.

## 5. Scaling path (future)

- Move DB to Postgres (migrations are plain SQL; repository layer is small).
- Multiple Icecast relays for listener scale (Icecast supports relaying).
- Multiple AutoDJ instances per mount for channel expansion.
- CDN in front of the static site is already the default (Cloudflare).
