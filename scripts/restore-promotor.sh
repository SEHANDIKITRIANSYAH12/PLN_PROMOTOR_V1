#!/usr/bin/env bash
set -euo pipefail

# Restore PostgreSQL + folder UPLOAD_DIR untuk PROMOTOR PLN
# Pemakaian:
#   ./scripts/restore-promotor.sh <file.dump> [file-uploads.tar.gz] [--yes]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [[ $# -lt 1 ]]; then
  echo "Pemakaian: $0 <file.dump> [file-uploads.tar.gz] [--yes]" >&2
  exit 1
fi

DB_DUMP="$1"
UPLOAD_ARCHIVE="${2:-}"
AUTO_YES="false"

if [[ "${2:-}" == "--yes" ]]; then
  UPLOAD_ARCHIVE=""
  AUTO_YES="true"
elif [[ "${3:-}" == "--yes" ]]; then
  AUTO_YES="true"
fi

if [[ ! -f "$DB_DUMP" ]]; then
  echo "[ERROR] File dump database tidak ditemukan: $DB_DUMP" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "[ERROR] DATABASE_URL tidak ditemukan di environment atau $ENV_FILE" >&2
  exit 1
fi

UPLOAD_DIR="${UPLOAD_DIR:-$APP_DIR/storage/uploads}"

if [[ "$AUTO_YES" != "true" ]]; then
  echo "PERINGATAN: Restore akan menimpa data PostgreSQL pada DATABASE_URL saat ini."
  read -r -p "Ketik 'RESTORE' untuk melanjutkan: " CONFIRM
  if [[ "$CONFIRM" != "RESTORE" ]]; then
    echo "Dibatalkan."
    exit 1
  fi
fi

echo "Memulihkan database dari $DB_DUMP..."
pg_restore --dbname="$DATABASE_URL" --clean --if-exists --no-owner --no-acl "$DB_DUMP"

if [[ -n "$UPLOAD_ARCHIVE" ]]; then
  if [[ ! -f "$UPLOAD_ARCHIVE" ]]; then
    echo "[ERROR] File arsip upload tidak ditemukan: $UPLOAD_ARCHIVE" >&2
    exit 1
  fi
  mkdir -p "$(dirname "$UPLOAD_DIR")"
  echo "Memulihkan folder upload ke $(dirname "$UPLOAD_DIR")..."
  tar -xzf "$UPLOAD_ARCHIVE" -C "$(dirname "$UPLOAD_DIR")"
fi

echo "Restore selesai."
