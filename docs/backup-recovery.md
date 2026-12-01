# VUTTA RADIO — Backup & Recovery

## 1. What exists

| Data | Backup method |
|---|---|
| SQLite database (users, tracks, playlists, programmes, schedule, content, stats, logs) | `VACUUM INTO` snapshot (consistent copy, safe while running) |
| Playlist `.m3u8` files | File copy |
| Site content | Included in DB + `content.json` |
| Uploaded music files | **Not** auto-backed up — copy `MUSIC_DIR` separately (files are large) |

## 2. Create a backup

### From the admin dashboard
Admin → Backup & restore → label (optional) → **Create backup now**.
Result: `BACKUP_DIR/vutta-backup-<timestamp>-<label>/` containing
`database.db`, `meta.json`, `playlists/`, `content.json`.

### From the host (cron-friendly)
```bash
PROJECT_DIR=/srv/vutta-radio BACKUP_DIR=/srv/backups /srv/vutta-radio/scripts/backup.sh
```
Recommended cron (daily 03:15, keep 14 days):
```
15 3 * * * PROJECT_DIR=/srv/vutta-radio BACKUP_DIR=/srv/backups /srv/vutta-radio/scripts/backup.sh
15 4 * * * find /srv/backups -maxdepth 1 -name 'host-backup-*' -mtime +14 -exec rm -rf {} +
```
Also rsync `MUSIC_DIR` somewhere off-host.

## 3. Restore

### Database (from admin backup)
```bash
# stop the API (systemctl stop vutta-radio or docker stop, as applicable)
scripts/restore.sh /srv/backups/vutta-backup-<timestamp>   # interactive, keeps a pre-restore copy
# restart the API
```
`restore.sh` refuses to run until you type RESTORE and keeps
`vutta-radio.db.pre-restore.<epoch>` next to the target.

### Playlists
Copy the backup's `playlists/` over `PLAYLIST_DIR`. Liquidsoap hot-reloads
(watch mode); the next admin playlist change rewrites them anyway.

### Full disaster recovery (new host)
1. Install Node 22+, clone/copy the project, `cd server && npm install`.
2. Restore `.env` (from your secret manager — it is never backed up).
3. Restore `database.db` → `server/data/vutta-radio.db`.
4. Restore/point `MUSIC_DIR` (all uploaded audio) and `PLAYLIST_DIR`.
5. `npm start` → verify `/api/health`.
6. Bring up `streaming/docker-compose.yml` with the same `streaming/.env`
   secrets; verify `http://host:8000/status-json.xsl`.
7. Deploy `web/` (Pages) if also migrating.

## 4. Verification drill (recommended monthly)

1. Create a backup in the dashboard.
2. Run `restore.sh` against a **copy** of the project in a scratch directory.
3. `npm test` in the scratch copy — 50 tests must pass.
4. Compare row counts: `sqlite3 restored.db 'SELECT COUNT(*) FROM tracks;'`.

## 5. Security notes

- Backups contain password hashes — store them with 600/700 permissions and
  never in a public bucket.
- `.env` and `streaming/.env` are excluded from backups by design; keep them
  in a secret manager.
