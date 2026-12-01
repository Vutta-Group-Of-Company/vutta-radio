#!/usr/bin/env bash
# VUTTA RADIO — host-level backup script (cron-friendly).
# Backs up the SQLite database, playlist files and the .env (mode 600).
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
BACKUP_ROOT="${BACKUP_DIR:-$PROJECT_DIR/backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="$BACKUP_ROOT/host-backup-$STAMP"

mkdir -p "$DEST"

echo "[backup] copying database…"
sqlite3 "$PROJECT_DIR/server/data/vutta-radio.db" ".backup '$DEST/database.db'" 2>/dev/null \
  || cp "$PROJECT_DIR/server/data/vutta-radio.db" "$DEST/database.db"

echo "[backup] copying playlists…"
if [ -d "$PROJECT_DIR/server/data/playlists" ]; then
  cp -r "$PROJECT_DIR/server/data/playlists" "$DEST/playlists"
fi


echo "[backup] done: $DEST"
ls -la "$DEST"
