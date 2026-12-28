#!/usr/bin/env bash
# Nightly snapshot: a consistent copy of data/notes.db, gzipped, the last 30 kept.
# Installed as a user cron job by deploy/install-cron.sh.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$REPO/data/backups"; STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
if [[ -f "$REPO/data/notes.db" ]]; then
  python3 -c "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close()" \
    "$REPO/data/notes.db" "$OUT/notes-$STAMP.db"
  gzip -f "$OUT/notes-$STAMP.db"
fi
ls -1t "$OUT"/notes-*.db.gz 2>/dev/null | tail -n +31 | xargs -r rm -f
echo "$(date -Is) backup ok: $OUT/notes-$STAMP.db.gz"
