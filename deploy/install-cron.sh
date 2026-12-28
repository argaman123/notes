#!/usr/bin/env bash
# Install (or refresh) the nightly backup cron job for the current user. Safe to run repeatedly.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
LINE="25 3 * * * $REPO/deploy/backup.sh >> $REPO/data/backups/backup.log 2>&1"
mkdir -p "$REPO/data/backups"
( crontab -l 2>/dev/null | grep -v "$REPO/deploy/backup.sh" || true; echo "$LINE" ) | crontab -
crontab -l | grep backup.sh
