# Production Deployment & Compliance Guide

## 1. Prerequisites
- Docker Engine & Docker Compose plugin
- Host reverse proxy (`nginx` / `caddy`) with TLS certificate (Certbot / Let's Encrypt) — **HTTPS is mandatory for mobile camera QR scanning**
- Dedicated DNS record pointing to the VPS (e.g., `ambulance.mapims.edu.in`)

## 2. Environment Setup
1. Copy `server/.env.example` → `server/.env` (`chmod 600 server/.env`).
2. Generate distinct cryptographically random secrets:
   ```bash
   openssl rand -hex 32   # JWT_SECRET
   openssl rand -hex 32   # JWT_REFRESH_SECRET
   openssl rand -hex 32   # QR_ENCRYPTION_KEY
   ```
3. Set `CLIENT_URL=https://<your-domain>` and `COOKIE_SECURE=true`.
4. For MongoDB authentication (strongly recommended on fresh volumes), configure a local `docker-compose.override.yml` (kept out of git via `.git/info/exclude`) setting `MONGO_INITDB_ROOT_USERNAME`, `MONGO_INITDB_ROOT_PASSWORD`, and matching `MONGO_URI` with `?authSource=admin`.
5. Keep `1010`, `2010`, and `3010` bound to `127.0.0.1` behind host `nginx` + `ufw` (only `22`, `80`, `443` public).

## 3. MongoDB Transactions Note
- **Replica Set / MongoDB Atlas:** Multi-document transactions are automatically supported by the driver (`runWithOptionalTransaction()`).
- **Standalone Docker `mongo:7`:** Single-node standalone MongoDB does not support transactions; the backend automatically executes explicit compensating rollbacks (`allowRollbackDelete` on `TripAudit`, releasing `Evidence` back to `PENDING`, and restoring previous `CorrectiveAction` / `ChecklistTemplate` state on failures). For strict ACID multi-document guarantees at higher scale, convert MongoDB to a single-node or 3-node replica set.

## 4. Safe Migration (Existing Deployments)
After deploying v2.1, run the non-destructive backfill script in dry-run mode first:
```bash
docker exec ambulance_server node scripts/migrate-v2.1-snapshots.js
# Review counts, then apply:
docker exec ambulance_server node scripts/migrate-v2.1-snapshots.js --apply
```
*(Note: the container image copies `src` only; mount or copy `scripts/` if executing inside the container.)*

## 5. Host Nginx Reverse Proxy (Template)
```nginx
server {
    listen 80;
    server_name ambulance.mapims.edu.in;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl http2;
    server_name ambulance.mapims.edu.in;
    client_max_body_size 10m;
    location / {
        proxy_pass http://127.0.0.1:1010;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Enable with `certbot --nginx -d ambulance.mapims.edu.in`.

## 6. India DPDP Act 2023 & Healthcare Compliance Notes
Technical controls implemented in this app support data minimization and confidentiality, **but do not by themselves certify legal compliance**. Your hospital legal/compliance team should review and sign off on:
- **Purpose & Notice / Consent (DPDP Act 2023):** Whether storing `tripMeta.patientId` in ambulance readiness checklists is strictly necessary, or should be replaced by an anonymized trip/dispatch reference number.
- **Retention & Erasure Policy:** `AUDIT_RETENTION_DAYS` is configurable for documentation (default 7 years / `2555` days). Automated deletion of clinical/audit records is intentionally disabled until legal approves archival and erasure workflows.
- **Cross-Border / Sub-Processor Review:** Google Fonts (`fonts.googleapis.com`) is loaded by `client/index.html`; self-hosting fonts removes third-party browser requests.
- **Evidence Storage Encryption at Rest:** Uploaded photos are protected behind RBAC and stored outside public static serving; enable host disk/volume encryption (LUKS or encrypted cloud block storage) for encryption at rest.
- **Incident Response & Access Review:** Review `SecurityLog` entries periodically for `LOGIN_FAILED`, `AUTHZ_DENIED`, `REFRESH_TOKEN_REUSE_DETECTED`, `QR_ROTATED`, and `AUDIT_VIEWED_WITH_PATIENT_REF`.
