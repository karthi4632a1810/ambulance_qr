#!/usr/bin/env bash
# Non-destructive backup of MongoDB + uploads_data volume for Ambulance_QR Docker deployment.
# Usage: ./scripts/backup.sh [backup-dir]
set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="${BACKUP_ROOT}/ambulance_qr-${STAMP}"
mkdir -p "${DEST}"
chmod 700 "${DEST}"

COMPOSE_DIR="${COMPOSE_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
MONGO_CONTAINER="${MONGO_CONTAINER:-ambulance_mongo}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-ambulance_qr_uploads_data}"

echo "[backup] Dumping MongoDB from ${MONGO_CONTAINER}..."
if [ -n "${MONGO_URI:-}" ]; then
  docker exec "${MONGO_CONTAINER}" mongodump --uri="${MONGO_URI}" --archive --gzip > "${DEST}/mongo.archive.gz"
elif [ -f "${COMPOSE_DIR}/server/.env" ]; then
  # Read MONGO_URI from server/.env without printing it
  URI="$(grep '^MONGO_URI=' "${COMPOSE_DIR}/server/.env" | cut -d= -f2- || true)"
  if [ -n "${URI}" ]; then
    docker exec "${MONGO_CONTAINER}" mongodump --uri="${URI}" --archive --gzip > "${DEST}/mongo.archive.gz"
  else
    docker exec "${MONGO_CONTAINER}" mongodump --db=ambulance_qr --archive --gzip > "${DEST}/mongo.archive.gz"
  fi
else
  docker exec "${MONGO_CONTAINER}" mongodump --db=ambulance_qr --archive --gzip > "${DEST}/mongo.archive.gz"
fi

echo "[backup] Archiving uploads volume ${UPLOADS_VOLUME}..."
docker run --rm \
  -v "${UPLOADS_VOLUME}:/data:ro" \
  -v "$(cd "${DEST}" && pwd):/backup" \
  alpine:3.20 tar -czf /backup/uploads.tar.gz -C /data .

sha256sum "${DEST}/mongo.archive.gz" "${DEST}/uploads.tar.gz" > "${DEST}/SHA256SUMS"
echo "[backup] Complete: ${DEST}"
ls -lh "${DEST}"
