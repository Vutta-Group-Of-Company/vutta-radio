# VUTTA RADIO — Security Documentation

## 1. Threat model (summary)

| Threat | Control |
|---|---|
| Credential theft via DB compromise | scrypt password hashing (N=16384, r=8, p=1, 64-byte key, per-user salt) |
| Session hijacking | 256-bit random session IDs, HttpOnly + SameSite=Lax (+ Secure behind TLS) cookies, 12 h expiry, DB-stored and revocable (password change/logout kills sessions) |
| CSRF | Per-session CSRF token, required on every state-changing request for privileged roles, sent via `X-CSRF-Token`; same-site cookie as second layer |
| XSS | No `innerHTML` with unescaped data in site pages (`escapeHtml` everywhere), strict CSP in `web/_headers`, `X-Content-Type-Options: nosniff` |
| SQL injection | 100% prepared statements (node:sqlite); dynamic identifiers come only from server-side allowlists |
| Brute force / abuse | Per-IP sliding-window rate limits: login 10/min, contact 5/min, API 300/min (tunable via env) |
| Malicious uploads | Extension allowlist (mp3/aac/ogg/wav/flac), magic-byte sniffing, extension↔content consistency, size cap (default 80 MB), randomised stored names, confined storage path |
| Clickjacking | `X-Frame-Options: DENY`, `frame-ancestors 'none'` in CSP |
| Path traversal | Slug/section/filename validators (`^[A-Za-z0-9._-]`, no `..`), path-prefix containment before file writes/deletes |
| Secret leakage | All secrets via env vars or chmod-600 generated files; generated Icecast/Liquidsoap configs are written at container start; admin API never returns credentials; secret scan in CI (see testing report) |
| Privilege escalation | 4 fixed roles, `requireRole()` on every admin route; only Super Admin can create/modify users or reset passwords; self-deactivation guard |

## 2. Roles

| Role | Capabilities |
|---|---|
| Super Administrator | Everything + user management, backups, logs |
| Administrator | Everything except creating Super Admins (UI enforces; API: user creation is Super-Admin-only) |
| Radio Manager | Station settings, streaming settings view, music, playlists, programmes, schedule, presenters, content, AutoDJ controls, stats |
| RJ / Presenter | Dashboard, Now Playing, Schedule view only |

## 3. Secrets inventory

| Secret | Where it lives | Never appears in |
|---|---|---|
| Admin/RJ passwords | scrypt hashes in SQLite | Browser, repo, logs |
| `SESSION_SECRET` | env var or `server/data/.session-secret` (600) | Frontend |
| Icecast source/admin/relay passwords | `streaming/.env` → rendered into container config at start | Frontend, repo |
| Live broadcast (harbor) password | `streaming/.env` → Liquidsoap secrets.liq (600) | Frontend, repo |

RJs receive the **live broadcast password out-of-band** from the administrator;
it is the only credential a non-admin ever needs, and it only permits
broadcasting, not administration.

## 4. HTTP response headers

API (Express): `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
`Permissions-Policy`, `Cross-Origin-Opener-Policy`; `X-Powered-By` removed.
Static site (`web/_headers`, applied by Cloudflare Pages): the same set plus a
CSP (`default-src 'self'; media-src 'self' *; connect-src 'self' *`).

## 5. Auditing

- `audit_logs`: every login (success/failure with IP), logout, password
  change, user changes, track/playlist/programme/schedule CRUD, content
  edits, AutoDJ commands, backup creation.
- `system_logs`: application errors/warnings (including Icecast reachability).
- Admin → System logs exposes both (Super Admin/Administrator only).

## 6. Reporting a vulnerability

Contact the station administrator through the details on the Contact page.
Please do not test vulnerabilities against production streams.
