# Backup & Restore Guide

## Automated Backup

Run from the repository root on the host (e.g. `/docker/ambulance_qr`):

```bash
chmod +x scripts/backup.sh scripts/restore.sh
./scripts/backup.sh /var/backups/ambulance_qr
```

Each backup directory contains:
- `mongo.archive.gz` — gzipped `mongodump` archive (reads `MONGO_URI` from `server/.env` without printing it).
- `uploads.tar.gz` — full archive of the `ambulance_qr_uploads_data` Docker volume.
- `SHA256SUMS` — integrity checksums for verification before restore.

### Recommended Daily Cron (VPS)
```cron
0 2 * * * cd /docker/ambulance_qr && ./scripts/backup.sh /var/backups/ambulance_qr >> /var/log/ambulance_qr_backup.log 2>&1
```
Copy backups off-host to encrypted object storage (with lifecycle retention matching your hospital policy) and perform a quarterly restore drill into a staging database.

## Restore

```bash
# Always verify checksums first
(cd /var/backups/ambulance_qr/ambulance_qr-<STAMP> && sha256sum -c SHA256SUMS)

# Restore requires explicit CONFIRM=YES
CONFIRM=YES ./scripts/restore.sh /var/backups/ambulance_qr/ambulance_qr-<STAMP>
```

> **Warning:** `restore.sh` runs `mongorestore --drop`, replacing collections in the target database. Always confirm the target `MONGO_URI` and test on staging first. `uploads/` ownership is reset to UID `1000:1000` to match the non-root `node` container user.
