#!/usr/bin/env bash
# Nightly backup: Postgres (pg_dump custom format, compressed) + uploads dir.
# Writes /srv/ilm-mate/backups/daily/<stamp>; on Sundays (or if the newest weekly
# set is older than 7 days) the set is also hard-linked into backups/weekly/.
# Keeps 14 daily + 8 weekly sets. Scheduled by ilm-mate-backup.timer (04:00 Asia/Tashkent).
set -euo pipefail
umask 077

ROOT=${ILM_ROOT:-/srv/ilm-mate}
DEST=${BACKUP_DIR:-$ROOT/backups}
UPLOADS=${UPLOAD_DIR:-$ROOT/data/uploads}
CONTAINER=${DB_CONTAINER:-ilm-mate-db}
DB_USER=ilm_mate
DB_NAME=ilm_mate
KEEP_DAILY=${KEEP_DAILY:-14}
KEEP_WEEKLY=${KEEP_WEEKLY:-8}
LOG=$DEST/backup.log

mkdir -p "$DEST/daily" "$DEST/weekly"
chmod 700 "$DEST"
log() { echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') $*" | tee -a "$LOG"; }
trap 'log "FAILED (line $LINENO)"' ERR

STAMP=$(TZ=Asia/Tashkent date '+%Y%m%d-%H%M%S')
SET=$DEST/daily/$STAMP
mkdir -p "$SET.partial"
log "start $STAMP"

docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc -Z 6 > "$SET.partial/ilm_mate.dump"
# Sanity check: the archive must have a readable table of contents.
docker exec -i "$CONTAINER" pg_restore -l < "$SET.partial/ilm_mate.dump" > /dev/null

if [ -d "$UPLOADS" ]; then
  tar -C "$(dirname "$UPLOADS")" -czf "$SET.partial/uploads.tar.gz" "$(basename "$UPLOADS")"
else
  log "warn: no uploads dir at $UPLOADS"
fi
mv "$SET.partial" "$SET"
log "daily $STAMP: $(du -sh "$SET" | cut -f1) (db $(du -h "$SET/ilm_mate.dump" | cut -f1))"

# Weekly: Sunday (Tashkent), or no weekly set within the last 7 days.
newest_weekly=$(find "$DEST/weekly" -mindepth 1 -maxdepth 1 -type d -mtime -7 | head -1)
if [ "$(TZ=Asia/Tashkent date +%u)" = 7 ] || [ -z "$newest_weekly" ]; then
  cp -al "$SET" "$DEST/weekly/$STAMP"
  log "weekly $STAMP"
fi

prune() { # dir keep
  find "$1" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort -r | tail -n +"$(($2 + 1))" | while read -r d; do
    rm -rf -- "$d"; log "pruned ${d#"$DEST"/}"
  done
}
rm -rf "$DEST"/daily/*.partial 2>/dev/null || true
prune "$DEST/daily" "$KEEP_DAILY"
prune "$DEST/weekly" "$KEEP_WEEKLY"
log "done $STAMP"
