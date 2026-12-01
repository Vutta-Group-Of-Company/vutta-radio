# VUTTA RADIO — API DOCUMENTATION

Two backend implementations expose the same API surface:

| | A: `server/` (Express + SQLite) | B: `workers-api/` (Cloudflare Workers + D1) |
|---|---|---|
| Auth | session cookie `vutta_session` (HttpOnly, SameSite=Lax) + `X-CSRF-Token` on writes | same |
| Password hashing | scrypt | PBKDF2-SHA-256, 100k iterations |
| Roles | `super_admin`, `administrator`, `radio_manager`, `rj` | same |
| Rate limiting | in-memory | D1-backed (`rate_limit_hits`) |

Unless noted: writes require `X-CSRF-Token`; role-gated endpoints return
`401` when anonymous and `403` when the role is insufficient. Validation
errors are `400 {error, fields}`. Unknown routes → `404`, wrong method → `405`.

Notation: 🔓 public · 🔒 authenticated · 🛡 role (`SA` super_admin,
`AD` administrator, `RM` radio_manager, `RJ` rj).

## Health

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/health` | 🔓 | Liveness. `{status:"ok", service, time}` |

## Auth

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/api/auth/login` | 🔓 (rate limited) | Body `{username, password}` (username or email). Sets session cookie, returns `{user, csrf_token}`. |
| POST | `/api/auth/logout` | 🔓 | Destroys the session if present. Always succeeds. |
| GET | `/api/auth/me` | 🔓* | Returns `{user, csrf_token}` or `{user:null}`. *Workers resolves the session internally. |
| POST | `/api/auth/change-password` | 🔒 | `{currentPassword, newPassword}` (min 12 chars, letters+numbers). |
| POST | `/api/auth/bootstrap` | 🔓 (rate limited 5/h) | Workers API only. Creates the first `super_admin` **only while the users table is empty**, else `403 already_initialized`. |
| POST | `/api/login`, `/api/logout`, `/api/me` | — | Express API's equivalent paths (legacy shape). |

## Users (Express: `/api/users` · Workers: `/api/users`)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/users` | 🛡 SA/AD | List users. |
| POST | `/api/users` | 🛡 SA/AD | Create. Only SA creates `super_admin`. Duplicate username/email (case-insensitive) → `409`. |
| PUT/PATCH | `/api/users/:id` | 🛡 SA/AD | Update role/display/`is_active`. Cannot demote/deactivate/delete the last active super_admin → `409`; cannot change own account → `409`. |
| POST | `/api/users/:id/reset-password` | 🛡 SA (A) / SA-AD (B) | Sets a new password and invalidates the user's sessions. |
| DELETE | `/api/users/:id` | 🛡 SA/AD | Delete (with the protections above). |

## RJ / Presenters

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/rjs`, `/api/presenters` | 🔓 | Active presenters (`?all=1` for managers). |
| GET | `/api/presenters/:id` | 🔓 | Single profile. |
| POST | `/api/rjs`, `/api/presenters` | 🛡 SA/AD/RM | Create `{name, bio?, shows?, photo?, socialLinks?}`. |
| PUT | `/api/rjs/:id`, `/api/presenters/:id` | 🛡 SA/AD/RM | Update. |
| DELETE | `/api/rjs/:id`, `/api/presenters/:id` | 🛡 SA/AD | Delete. |

## Programmes

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/programs`, `/api/programmes` | 🔓 | List (`?all=1` for managers). |
| POST | `/api/programs` | 🛡 SA/AD/RM | `{title, description?, language?, hostName?}`. Explicit duplicate slug → `409`. |
| PUT | `/api/programs/:id` | 🛡 SA/AD/RM | Update. |
| DELETE | `/api/programs/:id` | 🛡 SA/AD | Delete. |

## Schedule

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/schedule` | 🔓 | Weekly schedule; Workers also serves `/api/schedule/now-next`-style now/next via `/api/schedule` response fields. |
| GET | `/api/schedule/now-next` | 🔓 | Express: `{now, next}` in IST, incl. `starts_in` minutes. |
| POST | `/api/schedule` | 🛡 SA/AD/RM | `{programmeId, dayOfWeek, startTime, endTime, isLive?}`. Overlap (incl. overnight slots) → `409 schedule_conflict`. |
| DELETE | `/api/schedule/:id` | 🛡 SA/AD/RM | Remove slot. |

## Playlists / Audio library

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/playlists` | 🔒 | List playlists (Workers public list; detail incl. tracks). |
| GET | `/api/playlists/:idOrSlug` | 🔒/🔓 | Detail with tracks. |
| GET | `/api/playlists/:idOrSlug/m3u` | 🔓 (Workers) | `#EXTM3U` export for Liquidsoap playlist reload. |
| POST | `/api/playlists` | 🛡 SA/AD/RM | `{name, mode?, isFallback?}` — only one fallback. |
| POST | `/api/playlists/:id/tracks` | 🛡 SA/AD/RM | Append by `trackId` or inline `{title, artist?, mediaUrl}`. |
| DELETE | `/api/playlists/:id/tracks/:trackId` | 🛡 SA/AD/RM | Remove track from playlist. |
| PUT | `/api/playlists/:id` | 🛡 SA/AD/RM | Rename / set fallback. |
| DELETE | `/api/playlists/:id` | 🛡 SA/AD/RM | Delete. |
| GET/POST | `/api/tracks` | 🔒 / 🛡 | Audio library; upload is a raw audio body with metadata headers (Express validates magic bytes). |

## Podcasts

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/podcasts` | 🔓 | Published episodes (`limit≤100`, `offset`). Managers may pass `?all=true` (A) / `?all=1` (B). |
| GET | `/api/podcasts/:idOrSlug` | 🔓 | Single published episode; drafts `404` for anonymous. |
| POST | `/api/podcasts` | 🛡 SA/AD/RM | `{title, audioUrl, description?, durationSeconds?, episodeNumber?, language?, published?, slug?}`. Duplicate slug → `409`. |
| PATCH/PUT | `/api/podcasts/:id` | 🛡 SA/AD/RM | Partial update (publish/unpublish). |
| DELETE | `/api/podcasts/:id` | 🛡 SA/AD/RM | Delete. |

## Now playing / stream status

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/now-playing` | 🔓 | Live metadata from Icecast. `{online/live, artist, title, listeners, streamUrl, programme}`. When Icecast is unreachable it returns `online:false` plus an honest `notice` — **never a faked status**. |
| GET | `/api/stream/status` | 🔓 | Workers: stream configuration + reachability. Honest `offline`/`unconfigured` messages. |
| GET | `/api/broadcast/now-playing` | 🔓 | Legacy alias (Workers). |

## Listeners

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/api/listeners` | 🔓 (rate limited: 120/h per IP) | Player ping `{mount?, event: "connect"|"disconnect"}`. |
| GET | `/api/listeners` | 🛡 SA/AD/RM | `{currentListeners, connects24h, connects7d, daily[]}`. |
| GET | `/api/stats/listeners`, `/api/stats/history` | 🛡 SA/AD/RM | Express: Icecast snapshot stats + history. |

## Settings & content

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/settings` | 🔓 | Public station settings subset only (name, tagline, socials, stream info). Secrets are never exposed. |
| PUT | `/api/settings` | 🛡 SA/AD/RM | Upsert settings (Workers: key pattern `^[a-z0-9_]{2,64}$`, value ≤ 2000 chars). |
| GET | `/api/content/:page` | 🔓 | Website content sections (`about`, `advertise`, …). |
| PUT | `/api/content/:page` | 🛡 SA/AD/RM | Upsert sections. |

## Contact

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/api/contact` | 🔓 (rate limited 5/h) | `{name, email, subject, message}`. |
| GET | `/api/contact` | 🛡 SA/AD/RM (B) / SA-AD (A) | List with status counts; `?status=new|read|archived`. |
| PUT | `/api/contact/:id` | 🛡 manager | Update status. |
| DELETE | `/api/contact/:id` | 🛡 SA/AD | Delete. |

## Admin (Workers API)

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/admin/stats` | 🛡 SA/AD | Row counts across all tables. |
| GET | `/api/admin/logs?kind=audit|system` | 🛡 SA/AD | Audit/system logs. |
| GET | `/api/admin/backup` | 🛡 SA/AD | Full JSON export (attachment). |
| POST | `/api/admin/restore` | 🛡 SA/AD | Upsert-by-id restore; unknown columns → `400`. |

## Broadcast control (honest by design)

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/api/broadcast/command` | — | Workers returns **501** with instructions: Liquidsoap commands must go to the telnet control socket (127.0.0.1:1234) on the streaming host. |
| POST | `/api/autodj/command`, `/api/autodj/skip` | 🛡 manager | Express: executes whitelisted Liquidsoap telnet commands from the streaming host. |

## Error codes

`400` validation · `401` unauthenticated · `403` forbidden / CSRF / bootstrap
lock · `404` not found · `405` method not allowed · `409` conflict (duplicates,
schedule overlap, protected admin) · `429` rate limited (includes
`retryAfter`) · `500` unexpected (logged to system logs) · `501` not
applicable in this environment (Workers broadcast commands).
