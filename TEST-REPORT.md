# VUTTA RADIO — TEST REPORT

All results below are from **actually executed commands** in the development
sandbox (Linux, Node v22.23.5, npm 10.9.9) on 2026-12-01. Nothing in this
report is projected or assumed. Statuses: PASS / FAIL / BLOCKED / NOT
IMPLEMENTED / NOT TESTED.

## 1. Backend A — `server/` (Express + SQLite)

Command: `cd server && npm test` → **55 tests, 55 pass, 0 fail** (1.8 s).

| Area | Result |
|---|---|
| Authentication (login, wrong password, lockout, logout, change-password) | PASS |
| CSRF (missing/wrong token rejected, valid accepted) | PASS |
| RBAC (4 roles; users API denied to RJ; last-super-admin protection) | PASS |
| Content CRUD (programmes, presenters, schedule incl. conflict detection) | PASS |
| Music (track upload with magic-byte validation, playlists, M3U export) | PASS |
| Podcasts (CRUD, publish visibility, slug conflicts, role denial) | PASS |
| Listener events (ping, disconnect, aggregation, validation) | PASS |
| Contact workflow (public submit, validation, rate limit, admin triage) | PASS |
| Icecast client (status parsing, offline handling with honest notice) | PASS |
| Security (headers, rate limits, SQL-injection resistance, path traversal, secret permissions) | PASS |
| Migrations (idempotent, versioned, count-consistent) | PASS |
| Backups (create/list, file permissions) | PASS |

`npm audit` → **0 vulnerabilities**.

## 2. Backend B — `workers-api/` (Cloudflare Workers + D1)

Command: `cd workers-api && npm test` → **41 tests, 41 pass, 0 fail** (0.8 s).
Tests run against a D1-API-compatible in-memory shim (real D1 exists only on
Cloudflare's cloud).

| Suite | Tests | Result |
|---|---|---|
| 01 health + auth (bootstrap once + lockout, weak credentials, login, rate limit 10/15min, email login, logout invalidation, change-password, 401s) | 10 | PASS |
| 02 RBAC + users (role restrictions, dup 409 case-insensitive, last-super-admin, deactivated login, reset-password session kill, delete) | 6 | PASS |
| 03 content CRUD (RJs, programmes, schedule + overnight conflicts, playlists + tracks + fallback + M3U, podcasts + visibility, pagination) | 7 | PASS |
| 04 now-playing / stream / listeners (real HTTP fixture serving Icecast JSON, honest offline + unconfigured, IST now/next, listener aggregation, broadcast 501) | 6 | PASS |
| 05 security (CSRF, CORS allow/deny/preflight, headers, 404/405, contact rate limit + workflow, settings whitelist, site content, backup/restore round-trip + column injection rejection, audit logs, stats) | 11 | PASS |

`npm audit` → **0 vulnerabilities** (zero runtime dependencies).

Bugs found and fixed by this suite during development: missing RBAC on users
routes, `/api/auth/me` session resolution, uncaught HttpError propagation,
URLSearchParams-vs-object query parsing, case-insensitive duplicate detection,
three incorrect test expectations (401 vs 403 semantics).

## 3. Frontend / PWA — `web/`

| Check | Method | Result |
|---|---|---|
| JS syntax (api.js, main.js, player.js, i18n.js, admin.js, sw.js) | `node --check` | PASS (all files) |
| JSON validity (manifest, en/hi/bn lang files) | JSON parse | PASS |
| Static serving of new pages + assets | Real Express server smoke test | PASS (`/podcasts.html`, `/advertise.html`, `/assets/lang/bn.json`, `/assets/js/i18n.js` → 200) |
| API integration | Real server: `/api/health` 200, `/api/podcasts` 200, `/api/listeners` anonymous 401 | PASS |
| Responsive layout / visual rendering | No browser in sandbox | **BLOCKED** (no GUI browser; layout is CSS mobile-first, visually untested) |
| Service worker install / PWA install prompt | Requires Chrome + real origin | **BLOCKED** (sw.js logic reviewed; registration wired on every page) |
| Browser audio playback of live stream | Requires reachable Icecast server | **BLOCKED** (player handles offline honestly — verified via the API responses it consumes) |
| i18n translation application in browser | Requires browser | NOT TESTED (files valid; mechanism is data-attribute based) |

## 4. Database

| Check | Result |
|---|---|
| Schema applies cleanly (SQLite migrations 001+002) | PASS (migrations run on every server boot; idempotency test) |
| D1 migrations apply via D1-API shim | PASS (every workers test) |
| Foreign keys / constraints | PASS |
| CRUD data integrity across 18 tables | PASS (55 + 41 tests) |
| D1 applied on real Cloudflare cloud | **BLOCKED** (requires Cloudflare account + wrangler deploy) |

## 5. Streaming infrastructure

| Check | Status | Reason |
|---|---|---|
| Icecast config validation | **BLOCKED** | Template is rendered from env by entrypoint; no icecast2 binary in sandbox |
| Icecast source connection, mount, metadata | **BLOCKED** | Requires Docker/Icecast |
| Liquidsoap AutoDJ playback, transitions, fallback | **BLOCKED** | Requires Docker/Liquidsoap |
| Live RJ (BUTT/Mixxx) connection | **BLOCKED** | Requires running Icecast + encoder |
| Docker Compose build | **BLOCKED** | No Docker daemon in sandbox |
| 24/7 streaming operation | **BLOCKED** | Requires deployed always-on host; never claimed by this project |

## 6. Deployment

| Check | Status |
|---|---|
| Workers API deployed to Cloudflare | **BLOCKED** — requires Cloudflare account authorization (not available in sandbox) |
| D1 migrations applied remotely | **BLOCKED** — same |
| Pages deployment | **BLOCKED** — same |
| Health endpoint on deployed API | NOT TESTED remotely (locally verified only) |

## Summary

| Category | Executed | Passed | Failed | Blocked | Not tested |
|---|---|---|---|---|---|
| Backend A (Express) | 55 | 55 | 0 | — | — |
| Backend B (Workers) | 41 | 41 | 0 | — | — |
| Frontend checks | 11 | 11 | 0 | 3 | 1 |
| Streaming | 0 | — | — | 5 | — |
| Cloud deployment | 0 | — | — | 3 | — |

**Total executed: 107 checks, 107 passed, 0 failed.**
