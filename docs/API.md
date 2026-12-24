# Ambulance QR API Documentation (v2.1)

All endpoints return JSON `{ success: boolean, ... }` and include an `X-Request-Id` response header for correlation. Protected endpoints require `Authorization: Bearer <accessToken>`.

## Health & Readiness
- `GET /health` — Liveness + MongoDB connection state (`200` / `503`).
- `GET /ready` — Readiness probe: MongoDB `ping` + writable `uploads/` directory (`200` / `503`).

## Authentication (`/api/auth`)
- `POST /register` — Anonymous **only** when zero users exist (forced to role `ADMIN`); otherwise `ADMIN` only. Password min 8 chars. Rate-limited.
- `POST /login` — Returns `{ accessToken, refreshToken, user }` and sets `HttpOnly; SameSite=Lax` cookie `ambuqr_refresh` (`Secure` over HTTPS). Rate-limited.
- `POST /refresh` — Accepts refresh token via JSON body **or** `HttpOnly` cookie; rotates token pair, blocks inactive users, and revokes sessions on token reuse.
- `POST /logout` — Clears DB refresh hash and cookie (`protect`).
- `GET /me` — Current authenticated user (`protect`).
- `GET /users` — List users (`ADMIN`).
- `PATCH /users/:id/status` — `{ isActive: boolean }` (`ADMIN`). Blocks self-deactivation; deactivation revokes refresh session.
- `PATCH /users/:id` — Update `{ name, email, role, station, isActive }` (`ADMIN`, strict schema — rejects `password`). Blocks self-demotion and self-deactivation; revokes refresh session on role change or deactivation.
- `PATCH /users/:id/password` — Write-only password reset `{ newPassword }` (`ADMIN`, min 8 / max 128 chars). Existing password is never returned; revokes refresh session immediately and logs `USER_PASSWORD_RESET`.

## Dashboard & QR Resolution
- `GET /api/dashboard/summary` — Aggregated weighted KPIs + corrective action status/overdue counts (`EMT` scoped to own audits).
- `GET /api/audit/resolve/:numberPlate` — Optional JWT. Unauthenticated callers must supply `?t=<qrToken>`. Active ambulances enforced for EMTs.

## Ambulances (`/api/ambulances`)
- `GET /` — List ambulances (validated query: `isActive`, `type`).
- `GET /:id` — Single ambulance (`protect`).
- `POST /` — Create ambulance + initial encrypted/hashed QR (`ADMIN`).
- `PUT /:id` — Update ambulance (`ADMIN`). Plate/type locked if historical audits exist (`409`).
- `DELETE /:id` — Delete ambulance (`ADMIN`). Blocked if historical audits exist (`409`).
- `GET /:id/qr` — **Read-only** QR retrieval (`ADMIN`). Never rotates token. Returns `404 { code: 'QR_NOT_CACHED' }` for legacy stickers without encrypted copy.
- `POST /:id/rotate-qr` — Explicit QR rotation with optional `{ reason }` (`ADMIN`). Invalidates previous sticker and appends rotation history.

## Checklist Templates (`/api/templates`)
- `GET /` — List templates (validated query: `ambulanceType`, `isActive`).
- `GET /active/:ambulanceType` — Fetch active template.
- `GET /:id` — Single template.
- `POST /` — Create template (`ADMIN`). Rejects duplicate `question.key` values. Questions support optional `category`.
- `PUT /:id` — Update **unused draft** template only (`ADMIN`). Returns `409` for active or referenced templates.
- `POST /:id/activate` — Atomically switch active template for its `ambulanceType` with rollback safety (`ADMIN`). Partial unique DB index enforces at most 1 active per type.

## Evidence Uploads (`/api/uploads`)
- `POST /evidence` — `multipart/form-data` field `evidence` (`EMT`, `SUPERVISOR`, `ADMIN`). Validates MIME, extension, size (`MAX_UPLOAD_SIZE_MB`), and magic bytes. Stores `Evidence` metadata (`status: 'PENDING'`) and returns `{ evidenceId, url, filename, mimeType, sizeBytes }`.
- `GET /:filename` — Authenticated, role- & ownership-checked retrieval (`EMT`: own `PENDING` or own audit/action evidence; `ASSESSOR_VIEW`: `ATTACHED` evidence only).

## Trip Audits (`/api/audits`)
- `POST /` (`EMT`) — Accepts optional `Idempotency-Key` header or body `idempotencyKey`. Validates required/typed/`YES|NO|NA`/`requiresEvidenceIfNo`/evidence ownership rules server-side. Stores immutable question & template snapshots and auto-creates `CorrectiveAction` with compensating rollback on failure. Replays return `200 { deduplicated: true }`.
- `GET /` — Paginated audit log (`patientId` & `responses` omitted for data minimization). Validated query: `numberPlate`, `status`, `emtUserId`, `from`, `to`, `page`, `limit`.
- `GET /:id` — Full audit detail + linked `correctiveAction`. `ASSESSOR_VIEW` receives masked `tripMeta.patientId`. Submitted audits are immutable.

## Corrective Actions (`/api/actions`)
- `GET /open` — List actions with any issue in `OPEN`, `IN_PROGRESS`, or `PENDING_VERIFICATION` (`SUPERVISOR`, `ADMIN`). Includes `isOverdue`.
- `GET /audit/:auditId` — Get action by audit ID (`SUPERVISOR`, `ADMIN`).
- `PATCH /:auditId/issues/:key/assign` — Set `assignedTo`, `priority` (`LOW|MEDIUM|HIGH|CRITICAL`), `dueDate`, `note` (`SUPERVISOR`, `ADMIN`). Appends `history[]`.
- `PATCH /:auditId/issues/:key/progress` — Move to `IN_PROGRESS` or `PENDING_VERIFICATION`, attach `actionText`/evidence (`EMT` if assignee, `SUPERVISOR`, `ADMIN`). Appends `history[]`.
- `PUT /:auditId/close` — Verify & close one or more issues (`SUPERVISOR`, `ADMIN`). Records `verifiedBy`, `verifiedAt`, `closedBy`, `closedAt`, and `history[]`. Marks `TripAudit` `CLOSED` once all issues are closed.

## CQI Reports (`/api/reports`) — `SUPERVISOR`, `ADMIN`, `ASSESSOR_VIEW`
- `GET /cqi` — Filters: `from`, `to`, `numberPlate`, `ambulanceType`, `category`, `status`, `page`, `limit`. Returns `stats`, `summary`, `categoryBreakdown`, `repeatedIssues`, `actionSummary` (incl. `overdue`), and paginated `audits` (no `patientId`).
- `GET /cqi/excel` — Same filters; formula-safe `.xlsx` (3 sheets: Fleet Summary, Categories & Issues, All Audits).
- `GET /cqi/pdf` — Same filters; escaped HTML, JS-disabled, request-intercepted Chromium PDF (max 2 concurrent renders; explicit truncation notice above 200 rows).
