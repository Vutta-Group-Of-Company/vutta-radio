# VUTTA RADIO — SECURITY AUDIT

Scope: `server/` (Express + SQLite), `workers-api/` (Cloudflare Workers + D1),
`web/` (static site + PWA), `streaming/` (Icecast/Liquidsoap configs).
Audit date: 2026-12-01. All findings below were verified by inspection and by
executed automated tests (see `TEST-REPORT.md`).

## 1. Authentication & sessions

| Control | Implementation | Verdict |
|---|---|---|
| Password hashing | Express: scrypt (per-user salt). Workers: PBKDF2-SHA-256, 100,000 iterations, 16-byte salt, constant-time compare | PASS |
| Password policy | Minimum 12 characters with letters + digits on every create/reset/bootstrap path | PASS (tested) |
| Session storage | Random 32-byte IDs; server-side session table; expiry checked on every request | PASS |
| Cookie flags | `HttpOnly; SameSite=Lax`; `Secure` when `COOKIE_SECURE=true` / behind HTTPS | PASS |
| Session TTL | 12 h default (`SESSION_TTL_HOURS`); Express regenerate-on-login | PASS |
| Logout | Server-side session destruction; cookie cleared | PASS (tested) |
| First-admin setup | Bootstrap allowed **only while the users table is empty**, then permanently `403 already_initialized`; rate limited 5/h; no default credentials exist anywhere | PASS (tested) |
| Reset password | Invalidates all existing sessions of the target user | PASS (tested) |

## 2. Authorization (RBAC)

- Four roles: `super_admin`, `administrator`, `radio_manager`, `rj`.
- Every admin endpoint carries explicit role middleware. A regression where
  `POST/PUT/DELETE /api/users` lacked role checks was **found by the test
  suite and fixed**; re-tests confirm an RJ receives `403`.
- Only a super_admin can create or grant `super_admin`.
- Last-active-super-admin and self-lockout (demote/deactivate/delete own
  account) are refused with `409` — tested.
- Anonymous requests to protected endpoints receive `401` (before role
  evaluation); insufficient roles receive `403` — tested.

## 3. CSRF

- Express: CSRF middleware on all state-changing `/api` requests with a
  per-session token; the dashboard sends `X-CSRF-Token`.
- Workers: `X-CSRF-Token` required for every non-GET request with a session;
  missing/wrong token → `403` — tested (missing, wrong, and correct token).
- Cross-site forms cannot read the token (SameSite=Lax + token comparison).

## 4. Injection & input validation

| Threat | Mitigation | Verdict |
|---|---|---|
| SQL injection | 100% prepared/parameterized statements in both backends; no string-built SQL with user data | PASS (injection-resistance test) |
| XSS | No `innerHTML` with untrusted data without `escapeHtml()`; API returns JSON only | PASS (code review) |
| Path traversal | Upload filenames are sanitized (`safeFilename`); media root containment tested | PASS (tested) |
| Malicious restore payloads | Restore validates every column against a whitelist → `400` on unknown columns — tested | PASS |
| Mass assignment | Explicit field whitelists on all update handlers | PASS |
| Oversized bodies | Express JSON limit 1 MB; raw audio upload limit; 413 on excess | PASS |
| Header injection | Settings/content keys validated by regex; values length-capped | PASS |

## 5. Rate limiting

| Bucket | Limit | Tested |
|---|---|---|
| Login (Express) | 10 / 15 min per IP | PASS |
| Login (Workers) | 10 / 15 min, D1-backed (survives isolate restarts) | PASS |
| Bootstrap (Workers) | 5 / hour | PASS |
| Contact | 5 / hour per IP | PASS (both) |
| Listener ping | 120 / hour per IP | PASS |
| General API (Express) | 300 / min | PASS |

## 6. Secrets management

- `.env.example` files contain **placeholders only**; no real credentials in
  the repository (automated scan for `password|secret|key|token = "…"` found
  no hardcoded values in source).
- Streaming credentials (Icecast source/admin, live source password) are read
  from `streaming/.env` at container start by entrypoint scripts that render
  the config at runtime — passwords are not baked into images or config files.
- Workers secrets via `wrangler secret put` (not in `wrangler.toml`).
- The browser never receives any credential: the player gets only the public
  stream URL; admin SPA gets a session cookie + short-lived CSRF token.
- Source passwords never appear in frontend JavaScript (verified by grep).

## 7. HTTP security headers

Both backends send: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`.
Cloudflare Pages `_headers` mirrors these — header presence asserted in tests.

## 8. CORS

- Workers API: origin-echo **only** for origins listed in `ALLOWED_ORIGIN`,
  with `Access-Control-Allow-Credentials: true`; disallowed origins get no
  CORS headers and the browser blocks the response — tested (allowed,
  disallowed, preflight).
- Express API: designed for same-origin (`/api` behind the same host);
  credentials cookies are SameSite=Lax, so foreign origins cannot use them.

## 9. PWA privacy

- The service worker **never caches** `/api/*`, `/admin*`, or any audio stream
  — enforced by early returns in `sw.js` and verified in code review.
- Offline page never claims the radio is playing; the player displays an
  honest OFFLINE state when the stream is unreachable.

## 10. Dependency audit

- `server/`: `npm audit` → **0 vulnerabilities** (2026-12-01).
- `workers-api/`: zero runtime dependencies (framework-free); `npm audit` →
  **0 vulnerabilities**.
- `web/`: no third-party runtime JavaScript at all.

## 11. Audit logging

Admin actions (create/update/delete of users, programmes, podcasts,
presenters, playlists, contact, AutoDJ commands, logins) are written to
`audit_logs` with user, action, detail, IP, timestamp; internal failures to
`system_logs`. Both retrievable via admin endpoints — tested.

## 12. Residual risks (honest disclosure)

1. **Streaming host security** is the operator's responsibility: keep the
   host patched, firewall ports 8000/8005, and use strong
   `LIVE_BROADCAST_PASSWORD`/`ICECAST_ADMIN_PASSWORD` values.
2. **Express deployment TLS** must be terminated by a reverse proxy (nginx /
   Caddy) — the Node server itself does not do HTTPS.
3. **D1 rate-limit granularity** is per-key per-window; a determined attacker
   rotating IPs can dilute per-IP limits (true of any per-IP limiter).
4. **Podcast audio URLs** point to external hosting; serve them only over
   HTTPS and from hosts you control.
