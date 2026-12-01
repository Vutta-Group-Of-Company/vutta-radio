# VUTTA RADIO — Testing Report

Environment: Debian 13 sandbox, Node.js v22.23.5, npm 10.9.9.
Test command: `cd server && npm test` (node:test runner).

## 1. Executed and PASSED (this sandbox)

**Suite total: 50 tests, 50 passed, 0 failed (`npm test`, TAP output).**

| Area | Tests | Evidence |
|---|---|---|
| Auth | login success/failure, session cookie + CSRF issuance, logout destroys session, password change kills other sessions | 01-auth-rbac.test.js |
| RBAC | anonymous→401, rj→403 on manager routes, manager→403 on admin routes, super_admin user creation | 01-auth-rbac.test.js |
| CSRF | missing token→403, valid token→200 on PUT /api/station | 01-auth-rbac.test.js |
| Content & contact | public content GET, section validation, persistence, contact form validation (email, min length), admin-only message list | 02-content-contact.test.js |
| Schedule logic | slot creation, overlap rejection (409), end<=start rejection, now/next computed in IST | 02 + 04 test suites |
| Audio library | upload rejection (non-audio bytes), extension/content mismatch rejection, real WAV upload (201) stored on disk + DB, deletion removes file | 03-music.test.js |
| Playlists | create with fallback flag, add/remove tracks, reorder (positions rewritten), fallback-protect deletion, mode switch | 03-music.test.js |
| Liquidsoap integration files | `main.m3u8`/`fallback.m3u8` regenerated on every playlist mutation, content matches DB | 03-music.test.js |
| Icecast status client | JSON parsing (single/multi mount), live-mount preference, honest offline state when unreachable | 04-icecast-stats.test.js |
| Live status via HTTP | test fixture served status-json on a real local HTTP server; client fetched, parsed, reported LIVE metadata | 04-icecast-stats.test.js |
| Listener stats | snapshot recording, history query, per-mount counts | 04-icecast-stats.test.js |
| AutoDJ control | command whitelist (arbitrary command→400), unreachable telnet→502 with explanatory error | 04-icecast-stats.test.js |
| Backups | create → database.db + meta.json + content.json + playlists/, list backups | 04-icecast-stats.test.js |
| Security headers | nosniff, DENY, referrer-policy, no X-Powered-By | 05-security.test.js |
| Rate limiting | limiter unit test (429 after max), headers present on /api/login | 05-security.test.js |
| Input hardening | malformed JSON→400, SQL-injection probe safe, path traversal rejected, oversized message→400 | 05-security.test.js |
| Secrets | generated secret file chmod 600, not web-servable (404) | 05-security.test.js |
| Audit | login_success/login_failed recorded with IP | 05-security.test.js |
| Password storage | scrypt format verified, no plaintext | 05-security.test.js |
| Migrations | idempotent second run, PRAGMA user_version = 1 | 05-security.test.js |
| Dependency audit | `npm audit` → **0 vulnerabilities** | CLI |
| Config validation | docker-compose YAML valid (PyYAML), Icecast XML template well-formed (xml.dom.minidom), manifest.webmanifest valid JSON, sw.js/admin.js/player.js pass `node --check` | CLI |
| Fixtures are real audio | test WAV decoded by FFmpeg (bundled binary), 1.0 s of audio stream verified | CLI |
| End-to-end smoke | fresh seed → `node src/index.js` → all 14 web routes HTTP 200 → admin login → CSRF-protected station update → now/next (Evening Waves LIVE 18:00–20:00 IST) → now-playing honestly offline → real audio upload 201 | CLI session log |

## 2. BLOCKED (infrastructure unavailable in this sandbox) — with exact commands

| Check | Why blocked | Run on a Docker host with |
|---|---|---|
| Real Icecast mount listening test | No Docker daemon (no root; dockerd requires root, `start-dockerd` refuses), no icecast2/liquidsoap binaries installable (apt requires root; no deb cache) | `cd streaming && docker compose up -d --build` then: `curl -s http://localhost:8000/status-json.xsl` |
| Actual audio playback end-to-end (listener hears AutoDJ) | Needs a running Icecast | `ffplay http://STREAM_HOST:8000/live` (or open the website player) |
| Liquidsoap config live-check | Needs the liquidsoap binary/container | `docker compose run --rm liquidsoap liquidsoap --check /etc/liquidsoap/liquidsoap.liq` |
| Live RJ encoder → Icecast → listener takeover | Needs Icecast + an encoder | Follow docs/rj-manual.md with Butt; verify `/api/now-playing` shows `isLive:true` and fallback returns after disconnect |
| AutoDJ skip against real Liquidsoap | Needs the container + telnet | Admin → AutoDJ controls → Skip |
| Cloudflare Pages deploy | External account ownership required (no credentials in sandbox) | docs/deployment.md §2 |
| Browser PWA install & service-worker runtime | No GUI browser in sandbox | Chrome DevTools → Application → Manifest/Service Workers; Lighthouse PWA audit |
| Docker image builds | No daemon | `docker compose build` |

All configuration that these checks would exercise was validated statically:
Icecast XML well-formed, Liquidsoap syntax reviewed against Liquidsoap 2.2
grammar (the config is plain: playlist/fallback/crossfade/input.harbor/
output.icecast/server.register), compose YAML parsed, entrypoint scripts
`bash -n` clean.

## 3. Honest status of the audio chain

- The **player → API → Icecast status** chain is implemented and tested
  (offline + live fixture paths).
- The **player → real Icecast audio** chain is implemented (player connects to
  `stream_url` returned by the API) but **not verified in this sandbox**
  because no Icecast server could run here. The website correctly shows
  OFFLINE whenever the stream server is absent — this was verified.
- No simulated/dummy audio is ever presented as "live radio".
