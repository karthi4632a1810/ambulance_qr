# Ambulance QR Audit System — Project Detail and Flow

Last updated: 23 December 2026

> For the screen-by-screen, field-by-field explanation of every page, see `SCREEN_BY_SCREEN_FLOW.md`.

## 1. What this project does

Ambulance QR Audit is a full-stack web app for hospital ambulance teams.
It lets an EMT scan a QR sticker on an ambulance, fill a checklist, and submit a trip audit.
The app scores compliance, opens corrective actions for failed checks, and lets supervisors close those actions.
Supervisors, admins, and assessors can view records and export CQI reports.

Main goals:

- Give each ambulance a unique, rotatable QR code.
- Use one active checklist template per ambulance type (BLS, ALS, TRANSPORT).
- Record trip audits with photo evidence.
- Track non-compliance until it is resolved and closed.
- Provide reports in JSON, Excel, and PDF.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, React Router v6, Bootstrap 5 |
| Forms | React Hook Form, Zod, `@hookform/resolvers` |
| HTTP | Axios with JWT request and refresh interceptors |
| QR scan | `html5-qrcode` (camera) plus manual number plate entry |
| Backend | Node.js 20, Express 4 |
| Database | MongoDB 7, Mongoose 8 |
| Auth | JWT access + refresh tokens, bcryptjs |
| Files | Multer (disk storage, image upload, max 5 MB) |
| QR image | `qrcode` package (base64 PNG) |
| Validation | Zod on client and server |
| Reports | ExcelJS (Excel), Puppeteer + Chromium (PDF) |
| Security | Helmet, CORS, express-rate-limit, `trust proxy` |
| Deployment | Docker Compose, nginx (serves React, proxies `/api` and `/uploads`) |

---

## 3. How to run

### Docker (current local setup)

```bash
docker compose up -d --build
```

| Service | Container | Host port | Container port | Purpose |
|---|---|---|---|---|
| client | `ambulance_client` | `1010` | `80` | React app via nginx |
| server | `ambulance_server` | `2010` | `5000` | Express API + `/health` |
| mongo | `ambulance_mongo` | `3010` | `27017` | MongoDB (Compass connects here) |

URLs:

- App: `http://localhost:1010`
- API health: `http://localhost:2010/health`
- API through nginx: `http://localhost:1010/api`
- Mongo: `mongodb://localhost:3010/ambulance_qr`

Notes:

- The client build uses `VITE_API_URL=/api`, so the browser calls nginx on port 1010.
- nginx sends `/api` and `/uploads` to `server:5000`.
- `CLIENT_URL` sets the base URL inside generated QR codes. For LAN access use:
  `CLIENT_URL=http://<server-ip>:1010 docker compose up -d`
- Data is kept in Docker volumes `ambulance_qr_mongo_data` and `ambulance_qr_uploads_data`.
- Stop with `docker compose down` (keeps volumes). Add `-v` only to delete data.

### Local development

- Server: `cd server && npm run dev` (nodemon, port 5000)
- Client: `cd client && npm run dev` (Vite HTTPS on 5173)

### Environment variables

Server (`server/.env`):

| Variable | Purpose |
|---|---|
| `PORT` | API port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Access token signing key |
| `JWT_EXPIRES_IN` | Access token life (default `15m`) |
| `JWT_REFRESH_SECRET` | Refresh token signing key |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token life (default `7d`) |
| `CLIENT_URL` | App URL used in QR links and CORS |
| `LOG_LEVEL` | Logger level (default `info`) |

Client (`client/.env`):

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | API base URL; empty means `/api` (same origin) |

---

## 4. Live data (not mock)

The local Docker database was replaced with a dump of the live `ambulance_qr` database from the production server on 23 December 2026.

Live source details:

- Project path on server: `/docker/ambulance_qr`
- Containers on server: `ambulance_mongo`, `ambulance_server` (5010), `ambulance_client` (8085)
- Live `CLIENT_URL`: `https://acl.mapims.edu.in`
- Live uploads folder: empty (no evidence files were on the server)

Current local database contents:

| Collection | Count |
|---|---|
| `users` | 5 |
| `ambulances` | 4 |
| `checklisttemplates` | 3 (one active per type) |
| `tripaudits` | 50 (38 SUBMITTED, 11 NEED_ACTION, 1 CLOSED) |
| `correctiveactions` | 12 |

Active templates and ambulances:

- BLS template v3 (10 questions) -> `TN-19-BS-9990`, `TN-19-BS-9909` (BLS, HQ)
- ALS template v1 (16 questions) -> `TN-19-BZ-1980`, `TN-19-BX-2772` (ALS, HQ)
- TRANSPORT template v1 (7 questions) -> no live ambulance uses it yet

Live user accounts (`users`):

| Role | Email |
|---|---|
| ADMIN | `admin@ambuqr.com` |
| EMT | `emt.layla@ambuqr.com` |
| EMT | `mapims@hospital.com` |
| EMT | `test@ambuqr.com` |
| ASSESSOR_VIEW | `assessor@ambuqr.com` |

Important:

- Passwords are live bcrypt hashes, so the live passwords work locally.
- Do **not** run `node src/seed.js` in the Docker server now. It inserts demo/mock users, ambulances, templates, and audits. Seed only if you want a fresh demo database.
- The login page still shows old demo credentials as a hint. Those were for the mock seed and do not all match the live database. The admin email is the same, but the password is the live one.

---

## 5. Project structure

```
Ambulance_QR/
├── docker-compose.yml          # mongo + server + client (ports 3010/2010/1010)
├── README.md                   # older setup notes (some role names are out of date)
├── PROJECT_DETAIL_AND_FLOW.md  # this file
├── client/                     # Vite + React app
│   ├── Dockerfile              # build Vite, serve with nginx
│   ├── nginx.conf              # SPA fallback + /api and /uploads proxy
│   └── src/
│       ├── api/axios.js        # base URL, JWT header, silent token refresh
│       ├── context/            # AuthContext, ToastContext
│       ├── components/         # Sidebar, MobileBottomNav, ProtectedRoute, Navbar, Spinner
│       └── pages/
│           ├── Login.jsx
│           ├── Dashboard.jsx
│           ├── AuditLog.jsx / AuditDetail.jsx
│           ├── emt/            # AuditScan, AuditLanding, AuditFill, AuditSuccess
│           ├── admin/          # AmbulanceMaster, TemplateBuilder, UserManagement
│           ├── supervisor/     # OpenIssues, CloseAction
│           └── reports/        # CQIReport
└── server/                     # Node.js + Express API
    ├── Dockerfile              # Node 20 + Chromium for PDF
    └── src/
        ├── app.js              # middleware, CORS, rate limit, routes, error handler
        ├── server.js           # DB connect + graceful shutdown
        ├── config/db.js
        ├── models/             # User, Ambulance, ChecklistTemplate, TripAudit, CorrectiveAction
        ├── routes/             # auth, ambulances, templates, audits, actions, uploads, reports
        ├── controllers/        # business logic for each route group
        ├── middleware/         # auth, roles, validate, upload, errorHandler
        ├── schemas/            # Zod request schemas
        ├── utils/              # tokenUtils, qrGenerator, logger, asyncHandler
        └── seed.js             # demo data script (do not run on live-restored DB)
```

---

## 6. Roles and permissions

Roles are `EMT`, `SUPERVISOR`, `ADMIN`, and `ASSESSOR_VIEW`.

| Capability | EMT | SUPERVISOR | ADMIN | ASSESSOR_VIEW |
|---|---|---|---|---|
| Dashboard | Yes | Yes | Yes | Yes |
| View ambulances (API) | Yes | Yes | Yes | Yes |
| Manage ambulances (create, edit, delete, rotate QR) | No | No | Yes | No |
| Manage checklist templates (create, edit, activate) | No | No | Yes | No |
| Manage users (list, activate/deactivate) | No | No | Yes | No |
| Scan QR / open audit landing | Yes | Yes (view only) | Yes (view only) | Yes (view only) |
| Fill and submit audit | Yes | No | No | No |
| View audit log | Own audits only | All | All | All |
| View audit detail | Own audits only | All | All | All |
| Upload evidence photo | Yes | Yes | Yes | Yes (API allows any logged-in user) |
| View and close corrective actions | No | Yes | Yes | No |
| CQI report (JSON, Excel, PDF) | No | Yes | Yes | Yes |

First login goes to a role home page:

- EMT -> `/scan`
- ADMIN -> `/admin/ambulances`
- SUPERVISOR -> `/supervisor/actions`
- ASSESSOR_VIEW -> `/reports`

---

## 7. Data model

### User

- `name`, `email` (unique, lowercase), `password` (bcrypt hash, 12 rounds)
- `role`: `EMT` | `SUPERVISOR` | `ADMIN` | `ASSESSOR_VIEW`
- `station`, `isActive`
- `refreshTokenHash` (SHA-256 of current refresh token, hidden by default)

### Ambulance

- `numberPlate` (unique, uppercase), `type`: `BLS` | `ALS` | `TRANSPORT`
- `station`, `isActive`
- `qrTokenHash` (SHA-256 of raw QR token, never stored in plain text)
- `lastQrRotatedAt`

### ChecklistTemplate

- `ambulanceType`: `BLS` | `ALS` | `TRANSPORT`
- `name`, `version`, `isActive`
- Unique index on `ambulanceType + version`
- `questions[]`:
  - `key`, `label`, `type`: `YESNO` | `TEXT` | `NUMBER` | `DROPDOWN` | `DATE` | `PHOTO`
  - `required`, `options[]` (for DROPDOWN), `requiresEvidenceIfNo` (for YESNO), `order`

### TripAudit

- `ambulanceNumberPlate`, `ambulanceType`
- `templateId`, `templateVersion` (copy of version at submit time)
- `emtUserId`
- `tripMeta`: `patientId`, `tripType` (`EMERGENCY` | `TRANSFER` | `ROUTINE`), `from`, `to`
- `responses[]`: `key`, `value`, `evidenceUrl`
- `complianceScore` (0-100), `nonComplianceCount`
- `status`: `SUBMITTED` | `NEED_ACTION` | `CLOSED`
- `submittedAt`, `geo` (optional latitude/longitude)

### CorrectiveAction

- `tripAuditId` (unique, one action record per audit)
- `issues[]`: `key`, `issueText`, `actionText`, `evidenceUrl`, `status` (`OPEN` | `CLOSED`)
- `closedBy`, `closedAt`

Relationship summary:

```
User (EMT) 1 ──── * TripAudit * ──── 1 ChecklistTemplate
                      │ 1
                      │
                      ▼ 0..1
               CorrectiveAction
Ambulance 1 ──── * TripAudit (by numberPlate)
```

---

## 8. Main flows

### 8.1 Login and session

1. User opens `/login` and submits email + password.
2. `POST /api/auth/login` checks the bcrypt password and active flag.
3. Server returns:
   - `accessToken` (default 15 minutes)
   - `refreshToken` (default 7 days, hash saved on the user record)
   - user object without password.
4. Client stores tokens and user in `localStorage`.
5. Axios adds `Authorization: Bearer <accessToken>` to every request.
6. On a `401`, Axios calls `POST /api/auth/refresh` once.
   - The server checks the refresh token hash, rotates both tokens, and saves the new hash.
   - If an old refresh token is reused, the session is revoked.
   - All queued requests retry with the new access token.
   - If refresh fails, local storage is cleared and the user goes to `/login`.
7. Logout calls `POST /api/auth/logout` (clears `refreshTokenHash`) and clears local storage.

QR flow special rule: every QR link points to `/login?returnTo=...`.
After login, the app returns to the audit URL. A logged-in user who opens `/login` without `returnTo` goes to their role home.

### 8.2 Admin: users, ambulances, templates

**Users (ADMIN)**

- `GET /api/auth/users` lists users.
- `PATCH /api/auth/users/:id/status` activates or deactivates a user.
- Deactivated users cannot log in and get `403` on protected APIs.
- Registration endpoint: `POST /api/auth/register`. The route uses `protectOptional`: it reads the Bearer token when sent. The controller allows the first user without login, then requires an ADMIN.

**Ambulances (ADMIN)**

- `POST /api/ambulances` creates the ambulance and immediately generates the first QR code.
  The response includes `ambulance` and `qrBase64`.
- QR content is a URL:
  `${CLIENT_URL}/login?returnTo=/audit/<PLATE>/fill?t=<TOKEN>`
- Only the SHA-256 hash of `<TOKEN>` is saved in `Ambulance.qrTokenHash`.
- `POST /api/ambulances/:id/rotate-qr` creates a new token and returns a new QR image.
  The old sticker stops working immediately.
- `PUT /api/ambulances/:id` updates plate, type, station, or active status.
- Inactive ambulances cannot be audited through a QR scan.
- The admin UI (`AmbulanceMaster.jsx`) can show the QR, rotate it, activate/deactivate, delete, download a QR card PNG, or print a QR sticker.

**Templates (ADMIN)**

- `TemplateBuilder` is a step flow: template info (ambulance type, name, version) -> add and order questions -> preview -> save.
- `POST /api/templates` creates a template (inactive by default).
- `PUT /api/templates/:id` edits it.
- `POST /api/templates/:id/activate` deactivates every other active template for the same ambulance type, then activates this one.
- Only one active template per ambulance type should exist.
- Each audit stores `templateId` and `templateVersion`, so later template edits do not change old audit scoring.

### 8.3 EMT: scan, fill, submit audit

```
QR sticker on ambulance
        │ scan or open link
        ▼
/login?returnTo=/audit/<PLATE>/fill?t=<TOKEN>
        │ login as EMT
        ▼
/audit/<PLATE>/fill?t=<TOKEN>
        │ GET /api/audit/resolve/<PLATE>?t=<TOKEN>
        ▼
Ambulance + active template loaded
        │ EMT answers trip info + checklist
        ▼
POST /api/audits
        │ validate, score, save
        ├── no NO answers  -> status SUBMITTED
        └── any NO answer  -> status NEED_ACTION + create CorrectiveAction
        │
        ▼
logout + /audit-success
```

Step details:

1. EMT opens `/scan`.
   - **Camera scan:** `html5-qrcode` reads the QR URL. The app navigates to that path inside the app.
   - **Manual entry:** EMT types the number plate, goes to `/audit/<PLATE>` (no QR token), and the app resolves it because the EMT is logged in.
   - Recent plates are saved in `localStorage` as `recentPlates`.
2. `/audit/:numberPlate` (`AuditLanding`) calls `GET /api/audit/resolve/:numberPlate`.
   - With a QR token: token must match the stored hash, ambulance must be active, and an active template must exist for the ambulance type.
   - Without a token: only a logged-in user is allowed (manual entry bypass). Ambulance active check is skipped in this bypass path.
   - If not logged in, the user goes to `/login?returnTo=<current URL>`.
   - Non-EMT users can view this page but cannot start the audit.
3. `/audit/:numberPlate/fill` (`AuditFill`, EMT only) loads the same resolve API.
   - Shows a sticky ambulance banner and progress bar for required questions.
   - Trip information: patient ID, trip type (EMERGENCY / TRANSFER / ROUTINE), from, to.
   - Question types render as YES/NO buttons, text, number, date, dropdown, or photo upload.
   - When a YESNO question has `requiresEvidenceIfNo` and the EMT selects `NO`, an optional evidence photo field appears.
   - Photos upload to `POST /api/uploads/evidence` as multipart `evidence`. The server stores the file and returns `/uploads/<filename>`.
4. Submit calls `POST /api/audits` with:
   - `ambulanceNumberPlate`, `templateId`
   - `tripMeta`
   - `responses[]` with `key`, `value`, `evidenceUrl`.
5. Server checks:
   - Ambulance exists and is active.
   - Template exists and is active, and its `ambulanceType` matches the ambulance type.
   - Every required question has a non-empty value.
   - Score calculation uses YESNO questions only:
     - `complianceScore = round(((totalYesNo - noCount) / totalYesNo) * 100)`
     - If there are no YESNO questions, score is `100`.
   - Status:
     - Any YESNO answer `NO` -> `NEED_ACTION`.
     - No `NO` answers -> `SUBMITTED`.
   - If `NEED_ACTION`, a `CorrectiveAction` record is created with one `OPEN` issue for each `NO` question.
6. Client logs the EMT out and shows `/audit-success` with score, status, and next links.

### 8.4 Supervisor: resolve and close corrective actions

1. `/supervisor/actions` (`OpenIssues`, SUPERVISOR and ADMIN) calls `GET /api/actions/open`.
   - Shows all action records that still have at least one `OPEN` issue.
   - Shows ambulance, open issues, age, EMT, submitted date, compliance %, and links.
   - Can sort by oldest first, lowest compliance, or most issues.
2. `/supervisor/actions/:auditId` (`CloseAction`) loads:
   - `GET /api/actions/audit/:auditId`
   - `GET /api/audits/:auditId`
3. Supervisor enters mandatory `actionText` for each open issue and can upload an optional evidence photo.
4. Submit calls `PUT /api/actions/:auditId/close` with:
   - `issues[]`: `key`, `actionText`, `evidenceUrl`.
5. Server updates matching issues to `CLOSED`.
   - Issues not in the request stay `OPEN`.
   - When every issue is `CLOSED`, it sets `closedBy` and `closedAt`, and changes the linked `TripAudit.status` to `CLOSED`.
   - Otherwise the audit stays `NEED_ACTION`.
6. `AuditDetail` shows the corrective action status, resolution text, evidence link, and who closed it.

### 8.5 Audit log and audit detail

- `/audits` (`AuditLog`) is available to all logged-in roles.
  - EMT sees only their own audits (enforced on the server).
  - SUPERVISOR, ADMIN, ASSESSOR_VIEW see all audits.
  - Filters: number plate (partial, case-insensitive), status, from date, to date.
  - Pagination: page size 20, max limit 100.
- `/audits/:id` (`AuditDetail`) shows audit info, compliance score, responses, evidence links, and any corrective action.
  - EMT can only open their own audit; the server returns `403` for another EMT's audit.

### 8.6 CQI reports and exports

`/reports` (`CQIReport`) is available to SUPERVISOR, ADMIN, ASSESSOR_VIEW.

Filters: date from, date to, number plate (exact uppercase), status.

- `GET /api/reports/cqi` returns:
  - `summary[]`: per ambulance — type, total audits, average score, need action count, closed count
  - `audits[]`: audit rows with EMT name
- `GET /api/reports/cqi/excel` builds an `.xlsx` workbook with two sheets:
  - **Summary**
  - **All Audits**
- `GET /api/reports/cqi/pdf` builds HTML and renders an A4 PDF with Puppeteer/Chromium:
  - Fleet Summary table
  - Audit Detail table (first 200 audits)

See "Known gaps" about the Excel/PDF download authentication.

### 8.7 Dashboard

`/dashboard` loads:

- Ambulance count: `GET /api/ambulances`
- Total audits: `GET /api/audits?limit=1`
- Need action count: `GET /api/audits?status=NEED_ACTION&limit=1`
- Average compliance from `GET /api/reports/cqi` (only for ADMIN, SUPERVISOR, ASSESSOR_VIEW)

KPI cards are shown to ADMIN, SUPERVISOR, and ASSESSOR_VIEW.
EMT users see quick links and a "Start Audit" call-to-action.

---

## 9. API reference

Base path: `/api` (direct server port 2010 locally, or through nginx port 1010).

### Auth — `/api/auth`

| Method | Path | Auth | Role | Purpose |
|---|---|---|---|---|
| POST | `/register` | optional Bearer (`protectOptional`) | none for first user, ADMIN after | Create user |
| POST | `/login` | none | any | Login, return access + refresh tokens |
| POST | `/refresh` | refresh token in body | any | Rotate token pair |
| POST | `/logout` | Bearer | any | Clear refresh token hash |
| GET | `/me` | Bearer | any | Current user |
| GET | `/users` | Bearer | ADMIN | List users |
| PATCH | `/users/:id/status` | Bearer | ADMIN | Set `isActive` |

### Semi-public QR resolve

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/audit/resolve/:numberPlate?t=<token>` | Optional Bearer | Validate QR token (or logged-in manual entry) and return ambulance + active template |

### Ambulances — `/api/ambulances`

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/` | any logged-in | List (optional `isActive`, `type` filters) |
| GET | `/:id` | any logged-in | Get one |
| POST | `/` | ADMIN | Create + generate initial QR |
| PUT | `/:id` | ADMIN | Update |
| DELETE | `/:id` | ADMIN | Delete |
| POST | `/:id/rotate-qr` | ADMIN | New QR token + image |

### Templates — `/api/templates`

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/` | any logged-in | List (optional `ambulanceType`, `isActive`) |
| GET | `/active/:ambulanceType` | any logged-in | Active template for a type |
| GET | `/:id` | any logged-in | Get one |
| POST | `/` | ADMIN | Create |
| PUT | `/:id` | ADMIN | Update |
| POST | `/:id/activate` | ADMIN | Set active for its type |

### Audits — `/api/audits`

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/` | EMT | Submit audit |
| GET | `/` | EMT, SUPERVISOR, ADMIN, ASSESSOR_VIEW | List with filters and pagination (EMT: own only) |
| GET | `/:id` | EMT, SUPERVISOR, ADMIN, ASSESSOR_VIEW | Detail + corrective action |

### Corrective actions — `/api/actions` (SUPERVISOR, ADMIN)

| Method | Path | Purpose |
|---|---|---|
| GET | `/open` | Action records with at least one OPEN issue |
| GET | `/audit/:auditId` | Action record for one audit |
| PUT | `/:auditId/close` | Save resolutions; close audit when all issues are closed |

### Uploads — `/api/uploads`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/evidence` | any logged-in | Upload one image field `evidence` (JPEG/JPG/PNG/WEBP, 5 MB max), returns `/uploads/<filename>` |

### Reports — `/api/reports` (SUPERVISOR, ADMIN, ASSESSOR_VIEW)

| Method | Path | Purpose |
|---|---|---|
| GET | `/cqi` | JSON summary + audits |
| GET | `/cqi/excel` | Excel workbook download |
| GET | `/cqi/pdf` | PDF download |

### Health

- `GET /health` on the server root (no `/api` prefix), returns `{ success: true, status: "ok", uptime, timestamp }`.

---

## 10. Frontend routes

| Route | Page | Allowed roles |
|---|---|---|
| `/login` | Login | public |
| `/audit-success` | AuditSuccess | public, but needs router state |
| `/` and `/dashboard` | Dashboard | any logged-in |
| `/scan` | EMT Scan QR | EMT |
| `/audit/:numberPlate` | Audit Landing | any logged-in |
| `/audit/:numberPlate/fill` | Audit Fill | EMT |
| `/admin/ambulances` | Ambulance Master | ADMIN |
| `/admin/templates` | Template Builder | ADMIN |
| `/admin/users` | User Management | ADMIN |
| `/supervisor/actions` | Open Issues | SUPERVISOR, ADMIN |
| `/supervisor/actions/:auditId` | Close Action | SUPERVISOR, ADMIN |
| `/reports` | CQI Report | SUPERVISOR, ADMIN, ASSESSOR_VIEW |
| `/audits` | Audit Log | any logged-in |
| `/audits/:id` | Audit Detail | any logged-in |

If a non-EMT user opens an `/audit/...` page and tries to continue, the app sends them back to login with `returnTo` so they can sign in with an EMT account.
Other role mismatches show "Access Denied".

---

## 11. Scoring and status rules

| Rule | Value |
|---|---|
| Score basis | Only `YESNO` questions count |
| Compliant answer | `YES` |
| Non-compliant answer | `NO` |
| Formula | `round((yesYesNoCount / totalYesNo) * 100)` |
| No YESNO questions | Score = 100 |
| Audit with 0 NO answers | `SUBMITTED` |
| Audit with 1+ NO answers | `NEED_ACTION`, plus one OPEN issue per NO |
| All issues closed by supervisor/admin | Audit becomes `CLOSED` |

Score colors in the UI:

- 80% and above: green
- 50% to 79%: yellow
- Below 50%: red

---

## 12. QR and upload security details

- Raw QR token: random secure token generated at create/rotate time.
- Stored value: SHA-256 hash only (`Ambulance.qrTokenHash`), hidden from normal queries.
- QR URL always goes through login, so the scanner must have EMT credentials.
- Rotating a QR invalidates the old sticker.
- Manual entry works only for an authenticated user, so an EMT can still start an audit if the sticker is damaged.
- Uploaded images:
  - Filename is random: `<timestamp>-<random>.<ext>`.
  - Type check: extension and MIME must be JPEG, JPG, PNG, or WEBP.
  - Max size: 5 MB (Multer). nginx allows up to 10 MB on the client proxy.
  - Served from `/uploads` via Express static and proxied by nginx.
- Rate limit: 200 requests per 15 minutes per IP in production (2000 in development).
- `trust proxy` is set to 1 because nginx forwards `X-Forwarded-For`.

---

## 13. Database operations

- Local DB dump/restore commands are run inside the Mongo container.
- To back up the current live-restored data:

```bash
docker compose exec -T mongo mongodump --db ambulance_qr --archive --gzip > ambulance_qr_backup.archive.gz
```

- To restore:

```bash
docker compose exec -T mongo mongorestore --archive --gzip --drop < ambulance_qr_backup.archive.gz
```

- Do not run `docker compose exec -T server node src/seed.js` unless you want mock data again. The seed script prints demo credentials and replaces/adds demo records.
- Live server snapshot procedure (read-only on production): run `mongodump` inside the production `ambulance_mongo` container for `ambulance_qr`, transfer the archive, drop the local `ambulance_qr` database, then `mongorestore --drop` it locally.

---

## 14. Known gaps (from code inspection)

These were found while writing this document. They were not changed here.

1. **Fixed: admin user creation route now reads the token.**
   `POST /api/auth/register` now uses `protectOptional`, which sets `req.user` when a valid Bearer token is sent. First-user bootstrap still works without login. With an admin token, creation returns `201`. Without a token or with a non-admin token, it returns `403`.
2. **Excel and PDF report downloads likely return 401.**
   `CQIReport.jsx` opens `/reports/cqi/excel` and `/reports/cqi/pdf` with the access token in the `_t` query string. The auth middleware only reads the `Authorization: Bearer ...` header. The JSON report works because Axios sends the header.
3. **Login page demo credentials are from the old mock seed.**
   The hint box shows old accounts such as `sup.ali@ambuqr.com` and `emt.karim@ambuqr.com` with demo passwords. Those accounts are not in the live-restored database.
4. **Old README is out of date.**
   `README.md` still describes roles `admin`, `dispatcher`, and `paramedic`. The real roles are `ADMIN`, `SUPERVISOR`, `EMT`, and `ASSESSOR_VIEW`, and several modules (audits, templates, actions, reports) are not in that README.
5. **Report "to" date filter uses exact timestamp.**
   In `reportController.js`, `to` is parsed with `new Date(query.to)` (midnight). The audit log uses end-of-day for `to`, so the report may leave out audits from the selected end date after 00:00.
6. **Evidence files are not in the live dump.**
   The live uploads folder was empty. Audit records may contain `/uploads/...` URLs whose files do not exist locally.
