# VUTTA RADIO — Administrator Manual

Log in at `https://your-site/admin/`. The dashboard menu shows only the
modules your role permits (see `docs/security.md` for the role matrix).

## 1. Dashboard
Live overview: stream status (ON AIR / OFFLINE — honest, from Icecast),
current listeners, now-playing metadata, current programme, up-next, and
quick actions.

## 2. Now Playing
What is on air right now: source (LIVE vs AutoDJ), metadata, listeners,
programme context, and the public stream URL. Refresh to re-poll Icecast.

## 3. Station settings
Station name, tagline, description, **public stream URL**, contact details,
address, timezone, default language, social links. These feed the public
website header/footer and About page.

## 4. Streaming settings
Reference view of the Icecast endpoints (public stream, AutoDJ mount, live
mount), Liquidsoap telnet coordinates and reachability, and a summary of the
live-RJ connection procedure. Passwords are never shown — they live only in
the streaming server environment.

## 5. Audio library
- **Upload**: title + artist + file (mp3, aac, ogg, wav, flac; magic-byte
  validated). Files are stored in `MUSIC_DIR` (the folder mounted into
  Liquidsoap).
- Edit metadata, delete tracks (auto-removed from playlists and disk).

## 6. Playlists
Create playlists (random/sequential mode, crossfade seconds). Add/remove
tracks, delete playlists. The playlist marked **FALLBACK** is what AutoDJ
plays 24/7 — the backend rewrites `main.m3u8`/`fallback.m3u8` on every change
and Liquidsoap hot-reloads them (no restart). The fallback playlist cannot be
deleted; promote another playlist first.

## 7. AutoDJ controls
Skip the current AutoDJ track, query status/uptime via the Liquidsoap telnet
interface. If AutoDJ is not reachable you get an explicit error (HTTP 502) —
that means the streaming container is not running or telnet is not exposed.

## 8. Programmes
Create radio shows (title, language, description, host RJ), activate/hide,
delete. Deleted programmes remove their schedule slots.

## 9. Schedule
Weekly grid (Mon–Sun, IST). Add slots: programme, day, start–end, playlist
(optional; default = AutoDJ fallback), and **LIVE** flag with the RJ user.
Overlapping slots are rejected. The public Schedule page and the Now/Next API
derive from this table.

## 10. Presenters / RJ
Public presenter profiles: name, bio, shows, social links, show/hide.

## 11. Listener statistics
Current listeners (per mount), recorded peak, 24h average, and a 24h history
chart of recorded snapshots. Snapshots are stored when you click "Record
snapshot now" (or via `POST /api/stats/snapshot` from cron). When Icecast is
offline the module says so and shows recorded history only.

## 12. Website content
Edit the text blocks of Home, About, Privacy and Terms. Saved content is
live on the public pages immediately.

## 13. Contact messages
Read, mark read, archive messages sent from the public contact form.

## 14. User management (Super Admin / Administrator)
Create users with roles (Administrator, Radio Manager, RJ — Super Admins can
also create Super Admins), enable/disable accounts, reset passwords (kills the
user's sessions). Password policy: ≥ 10 chars, letters and numbers.

## 15. System logs
- **Audit log**: who did what, when, from which IP.
- **System log**: application errors/warnings.

## 16. Backup & restore
Create a backup with one click (database via `VACUUM INTO` + playlist files +
content JSON, stored in `BACKUP_DIR`). Restore procedure:
`docs/backup-recovery.md`.

## Routine checklist
- Weekly: create a backup; review audit log.
- Before a live show: check Streaming settings (Icecast reachable) and give
  the RJ their connection details (rj-manual.md).
- After adding music: verify the fallback playlist has content (AutoDJ keeps
  playing even if empty, but rotation needs tracks).
