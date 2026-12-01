# VUTTA RADIO — ADMINISTRATOR MANUAL

Log in at `/admin/` on the API origin (Express) or the site origin proxied to
the API. Sessions last 12 h (`SESSION_TTL_HOURS`); use "Logout" on shared
computers.

## 1. Roles

| Role | Can do |
|---|---|
| Super Administrator | Everything, including user management and super_admin creation |
| Administrator | All content/music/settings management, user management |
| Radio Manager | Programmes, schedule, playlists, podcasts, presenters, stats |
| RJ / Presenter | Dashboard, now-playing view, own schedule visibility |

The first account must be created via `npm run bootstrap-admin` (Express) or
`POST /api/auth/bootstrap` (Workers, only while no users exist). There are **no
default credentials** anywhere in this project.

## 2. Modules (16)

1. **Dashboard** — live/offline state, listeners now, now playing, current programme, quick actions.
2. **Now Playing** — current Icecast metadata poll.
3. **Station settings** — station name, tagline, contact details, social links.
4. **Streaming settings** — Icecast host/mounts for the status poll and public stream URL.
5. **Audio library** — upload audio tracks (magic-byte validated), edit metadata, delete.
6. **Playlists** — create playlists, add library tracks, reorder, set the fallback playlist, export M3U.
7. **Podcasts** — add episodes by audio URL, Bengali/Hindi/English language tag, episode number, publish/draft toggle, delete. Drafts are hidden from the public site.
8. **AutoDJ controls** — skip/status commands to Liquidsoap telnet (works only from the streaming host; the Workers API honestly returns 501 here).
9. **Programmes** — create shows with description, language, host.
10. **Schedule** — weekly grid; live-RJ slots flagged `LIVE`; overlaps are rejected.
11. **Presenters / RJ** — profiles with bio, shows, social links.
12. **Listener statistics** — current listeners, 24 h/7 d connects, daily aggregates (listener events + Icecast snapshots).
13. **Website content** — per-page sections (Home welcome, About, Advertise).
14. **Contact messages** — inbox with new/read/archived status, delete.
15. **User management** — create staff, reset passwords, deactivate; last-active-super-admin and self-lockout protections.
16. **System logs / Backup & restore** — audit + system logs; JSON backup download and restore.

## 3. Daily workflows

**Publish a podcast episode**
Podcasts → fill Title, Audio URL (https), Language, Episode #, Description →
"Publish now" checked → Add. The episode appears on `/podcasts.html`
immediately. Unpublish any time with the toggle.

**Weekly schedule** — Programmes → create shows; Schedule → drag-free grid:
pick programme, day, start/end time (IST), mark `LIVE` for RJ slots. Overlaps
return a clear error.

**Go live as an RJ** — see `RJ-BROADCASTING-MANUAL.md`. Live slots should be
scheduled as `LIVE` so the website shows the correct programme.

**Handle a contact message** — Contact messages → open → mark Read → reply by
email → Archive.

**User offboarding** — User management → deactivate (sessions die) → delete
after retention needs pass.

## 4. Security practices

- Never share admin accounts; each person gets their own.
- Passwords: 12+ characters with letters and numbers; change on suspicion via
  change-password or a super-admin reset.
- CSRF is automatic (dashboard sends the token); never bypass the dashboard to
  call write APIs from scripts without understanding CSRF.
- Check System logs weekly for unexpected logins or role changes.
- Download a JSON backup before big changes (Backup & restore).

## 5. What the dashboard cannot do (by design)

- It cannot force playback: audio commands act only on the streaming host's
  Liquidsoap telnet socket.
- It cannot show a fake live status: when Icecast is unreachable the dashboard
  and the public site both show OFFLINE.
- It cannot host audio files: podcasts reference external audio URLs; music
  lives in the streaming host's `MUSIC_DIR`.
