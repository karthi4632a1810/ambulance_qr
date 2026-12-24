# Production Readiness & Security Checklist (v2.1)

Statuses: **PASS** (implemented & verified), **PARTIAL** (implemented, needs live/manual verification), **FAIL** (not met), **BLOCKED** (requires external access/approval).

| Domain | Requirement | Status | Notes |
|---|---|---|---|
| Evidence Uploads | Relative `/uploads/...` validation, magic bytes, size limit, UUID names, `Evidence` metadata, ownership check, orphan cleanup | **PASS** | Verified via unit/regression tests; `GET /api/uploads/:filename` enforces RBAC & ownership. |
| PHOTO Questions | Linked `evidenceId`/`evidenceUrl`/`evidenceUrls`, thumbnail preview, progress bar, retry/remove | **PASS** | Server & client enforce required photo + `requiresEvidenceIfNo`. |
| Server Validation | `YES`/`NO`/`NA`, typed fields, duplicate/unknown key rejection, active template & ambulance check | **PASS** | Centralized in `complianceService.js`. |
| QR Lifecycle | Read-only `GET /:id/qr`, explicit `POST /:id/rotate-qr` with reason & history, constant-time compare, in-app scan unwrap | **PASS** | Legacy stickers preserved without unexpected rotation. |
| Audit Integrity | `idempotencyKey` dedupe, immutable response/template snapshots, immutability Mongoose hooks, compensating rollback, `withOptionalTransaction()` | **PASS** | Runs safely on standalone MongoDB & replica sets/Atlas. |
| Auth & RBAC | bcryptjs (12 rounds), HS256-pinned JWTs with `issuer`/`jti`/`type`, `HttpOnly` refresh cookie + JSON compat, `authLimiter`, `AUTHZ_DENIED` logging, session re-check | **PASS** | `ADMIN`/`SUPERVISOR`/`EMT`/`ASSESSOR_VIEW` enforced server-side. |
| Patient Privacy | `patientId` omitted from list/CQI/exports, masked for `ASSESSOR_VIEW` on detail, redacted in logs, non-PHI local drafts | **PARTIAL** | Legal/DPDP compliance sign-off & disk encryption at rest still require hospital approval. |
| Corrective Actions | `OPEN` → `IN_PROGRESS` → `PENDING_VERIFICATION` → `CLOSED`, priority, assignee, due date, overdue detection, verification metadata, `history[]` | **PASS** | API + Supervisor UI implemented cleanly. |
| CQI & Exports | Centralized compliance math, category & repeated-issue breakdown, timezone formatting (`Asia/Kolkata`), formula-safe Excel, escaped/sandboxed Puppeteer PDF, Bearer blob download | **PASS** | Verified via unit tests + live Puppeteer smoke check on VPS. |
| UX & Performance | Route-level `React.lazy`, compressed 74 KB logo, favicon, debounced `AuditLog`, draft persistence, no forced logout after audit, mobile cards | **PASS** | Initial JS bundle reduced from 851 kB → 250 kB. |
| Docker & Backups | Non-root `USER node`, loopback-bound ports, log rotation, resource limits, healthchecks, `/ready`, `backup.sh`/`restore.sh` | **PARTIAL** | Host `backup.sh` cron & off-host copy must be enabled on VPS. |
| HTTPS / Domain | TLS certificate & host `nginx` proxy for mobile camera scanning | **BLOCKED** | Awaiting domain/subdomain DNS confirmation from owner. |
| Breaking Dep Upgrades | `mongoose@9`, `react-router-dom@7`, `zod@4`, `puppeteer@24+`, `exceljs` advisories | **PARTIAL** | Non-breaking fixes applied (`server: 22→16`, `client: 7→3`); major upgrades need a dedicated migration branch. |
| E2E Live Integration | Full browser E2E test against live authenticated MongoDB stack + VPS redeploy of v2.1 | **PARTIAL** | Unit/regression tests & Vite build pass; full browser E2E & VPS redeploy of v2.1 pending. |
