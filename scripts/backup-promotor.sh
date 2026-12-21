#!/usr/bin/env bash
set -euo pipefail

# Backup harian PostgreSQL + folder UPLOAD_DIR untuk PROMOTOR PLN
# Contoh cron (tiap jam 02:00 pagi):
#   0 2 * * * /path/to/PLN_PROMOTOR_V1/scripts/backup-promotor.sh >> /var/log/promotor-backup.log 2>&1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "[ERROR] DATABASE_URL tidak ditemukan di environment atau $ENV_FILE" >&2
  exit 1
fi

UPLOAD_DIR="${UPLOAD_DIR:-$APP_DIR/storage/uploads}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/promotor}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/uploads"

DB_BACKUP_FILE="$BACKUP_DIR/db/promotor-db-$STAMP.dump"
UPLOAD_BACKUP_FILE="$BACKUP_DIR/uploads/promotor-uploads-$STAMP.tar.gz"

echo "[$STAMP] Memulai backup database PostgreSQL..."
pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-acl --file="$DB_BACKUP_FILE"

if [[ -d "$UPLOAD_DIR" ]]; then
  echo "[$STAMP] Memulai backup folder upload ($UPLOAD_DIR)..."
  tar -czf "$UPLOAD_BACKUP_FILE" -C "$(dirname "$UPLOAD_DIR")" "$(basename "$UPLOAD_DIR")"
else
  echo "[$STAMP] Folder upload belum ada ($UPLOAD_DIR), dilewati."
fi

# Hapus backup lama sesuai masa retensi
find "$BACKUP_DIR/db" -type f -name "promotor-db-*.dump" -mtime "+$RETENTION_DAYS" -delete
find "$BACKUP_DIR/uploads" -type f -name "promotor-uploads-*.tar.gz" -mtime "+$RETENTION_DAYS" -delete

echo "[$STAMP] Backup selesai:"
echo "  - DB     : $DB_BACKUP_FILE"
if [[ -f "$UPLOAD_BACKUP_FILE" ]]; then
  echo "  - Upload : $UPLOAD_BACKUP_FILE"
fi
