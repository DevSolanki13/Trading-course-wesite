#!/usr/bin/env bash
set -euo pipefail

# Automated compressed PostgreSQL backup script for VPS cron.
# Usage:
#   chmod +x deploy/backup-db.sh
#   DATABASE_URL="postgresql://academy_user:pass@127.0.0.1:5432/academy_db" bash deploy/backup-db.sh
#
# Cron example (daily at 02:15 UTC):
#   15 2 * * * cd /var/www/indianxtrade-academy && /bin/bash deploy/backup-db.sh >> /var/log/academy-backup.log 2>&1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$SCRIPT_DIR")"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/indianxtrade-academy}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/academy_db_${TIMESTAMP}.sql.gz"

# Load DATABASE_URL from .env if not already exported
if [[ -z "${DATABASE_URL:-}" && -f "${APP_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${APP_DIR}/.env"
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "[backup] ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "[backup] Creating compressed backup at ${BACKUP_FILE}..."
pg_dump "$DATABASE_URL" --no-owner --no-acl | gzip -9 > "$BACKUP_FILE"
chmod 600 "$BACKUP_FILE"

echo "[backup] Cleaning up backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -type f -name "academy_db_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[backup] Backup complete: $(du -h "$BACKUP_FILE" | cut -f1)"
