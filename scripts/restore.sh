#!/usr/bin/env bash
# VUTTA RADIO — restore a database backup created by backup.sh or the admin UI.
# Usage: ./restore.sh <backup-dir-or-database-file>
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
SRC="${1:?usage: ./restore.sh <backup-dir-or-database-file>}"

if [ -d "$SRC" ]; then
  SRC="$SRC/database.db"
fi
[ -f "$SRC" ] || { echo "Backup file not found: $SRC"; exit 1; }

TARGET="$PROJECT_DIR/server/data/vutta-radio.db"

echo "This will OVERWRITE $TARGET with $SRC after stopping the API."
read -r -p "Type RESTORE to continue: " ack
[ "$ack" = "RESTORE" ] || { echo "Aborted."; exit 1; }

if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet vutta-radio 2>/dev/null; then
  echo "[restore] stopping service…"
  sudo systemctl stop vutta-radio
fi

cp "$TARGET" "$TARGET.pre-restore.$(date +%s)" || true
cp "$SRC" "$TARGET"

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files | grep -q vutta-radio; then
  echo "[restore] starting service…"
  sudo systemctl start vutta-radio
fi

echo "[restore] done. Previous database kept next to the target."
