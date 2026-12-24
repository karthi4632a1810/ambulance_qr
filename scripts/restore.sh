#!/usr/bin/env bash
# Restore MongoDB + uploads_data volume from a backup directory created by scripts/backup.sh.
# Requires explicit CONFIRM=YES to avoid accidental overwrites.
# Usage: CONFIRM=YES ./scripts/restore.sh ./backups/ambulance_qr-20261223T120000Z
set -euo pipefail

BACKUP_DIR="${1:-}"
if [ -z "${BACKUP_DIR}" ] || [ ! -d "${BACKUP_DIR}" ]; then
  echo "Usage: CONFIRM=YES $0 <backup-dir>" >&2
  exit 1
fi

if [ "${CONFIRM:-}" != "YES" ]; then
  echo "Refusing to restore without CONFIRM=YES. Verify backup checksums first:" >&2
  echo "  (cd ${BACKUP_DIR} && sha256sum -c SHA256SUMS)" >&2
  exit 1
fi

COMPOSE_DIR="${COMPOSE_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
MONGO_CONTAINER="${MONGO_CONTAINER:-ambulance_mongo}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-ambulance_qr_uploads_data}"

echo "[restore] Verifying checksums..."
(cd "${BACKUP_DIR}" && sha256sum -c SHA256SUMS)

echo "[restore] Restoring MongoDB..."
if [ -n "${MONGO_URI:-}" ]; then
  docker exec -i "${MONGO_CONTAINER}" mongorestore --uri="${MONGO_URI}" --archive --gzip --drop < "${BACKUP_DIR}/mongo.archive.gz"
elif [ -f "${COMPOSE_DIR}/server/.env" ]; then
  URI="$(grep '^MONGO_URI=' "${COMPOSE_DIR}/server/.env" | cut -d= -f2- || true)"
  docker exec -i "${MONGO_CONTAINER}" mongorestore --uri="${URI}" --archive --gzip --drop < "${BACKUP_DIR}/mongo.archive.gz"
else
  docker exec -i "${MONGO_CONTAINER}" mongorestore --archive --gzip --drop < "${BACKUP_DIR}/mongo.archive.gz"
fi

echo "[restore] Restoring uploads volume ${UPLOADS_VOLUME}..."
docker run --rm \
  -v "${UPLOADS_VOLUME}:/data" \
  -v "$(cd "${BACKUP_DIR}" && pwd):/backup:ro" \
  alpine:3.20 sh -c "tar -xzf /backup/uploads.tar.gz -C /data && chown -R 1000:1000 /data"

echo "[restore] Complete."
