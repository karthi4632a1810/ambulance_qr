# Ambulance QR Audit System (v2.0)

Full-stack MERN application for ambulance fleet readiness audits, QR-code check-ins, corrective action tracking, and Continuous Quality Improvement (CQI) reporting.

---

## Architecture

```text
Ambulance_QR/
├── client/                  # Vite + React 18 SPA (route-split via React.lazy)
│   ├── logo/                # Optimized branding asset (74 KB)
│   ├── public/              # Static assets (ambulance.svg favicon)
│   ├── nginx.conf           # Serves SPA, proxies /api, blocks raw /uploads
│   └── src/
│       ├── api/axios.js     # Bearer auth interceptor + refresh queue
│       ├── components/      # Sidebar, MobileBottomNav, ProtectedRoute, Spinner
│       ├── context/         # AuthContext, ToastContext
│       └── pages/           # Login, Dashboard, AuditLog, AuditDetail, emt/, admin/, supervisor/, reports/
├── server/                  # Node.js 20 + Express 4 API
│   ├── src/
│   │   ├── config/db.js     # MongoDB connection
│   │   ├── controllers/     # Auth, Ambulance, Template, Audit, Action, Upload, Report, Dashboard
│   │   ├── middleware/      # protect/protectOptional, authorize, validate/validateQuery, upload, errorHandler
│   │   ├── models/          # User, Ambulance, ChecklistTemplate, TripAudit, CorrectiveAction, SecurityLog
│   │   ├── routes/          # /api/* routes
│   │   ├── schemas/         # Zod request/query validation schemas
│   │   └── utils/           # tokenUtils, qrGenerator, logger, dateUtils, privacy, securityLog
│   ├── scripts/             # migrate-to-atlas.js, remove-icu-neonatal.js
│   ├── test/                # Automated regression tests (node --test)
│   └── uploads/             # Local evidence image storage (served only via auth API)
└── docker-compose.yml       # mongo:7 (loopback port), server (non-root), client (nginx)
```

---

## Roles & Permissions

| Capability | `ADMIN` | `SUPERVISOR` | `EMT` | `ASSESSOR_VIEW` |
|---|:---:|:---:|:---:|:---:|
| View dashboard summary | ✅ | ✅ | ✅ (own) | ✅ |
| Manage ambulances & rotate/view QR | ✅ | View | View | View |
| Build, version & activate checklist templates | ✅ | View | View | View |
| Manage users & toggle active status | ✅ | ❌ | ❌ | ❌ |
| Scan QR & submit trip audits | ❌ | ❌ | ✅ | ❌ |
| Upload evidence photos | ✅ | ✅ | ✅ | ❌ |
| View audit log & detail | All | All | Own | All (`patientId` masked) |
| Review & close corrective actions | ✅ | ✅ | ❌ | ❌ |
| View CQI report & export Excel/PDF | ✅ | ✅ | ❌ | ✅ |

---

## Key API Endpoints

- **Health:** `GET /health` (checks MongoDB readiness; returns `503` when disconnected)
- **Dashboard:** `GET /api/dashboard/summary`
- **QR Resolve:** `GET /api/audit/resolve/:numberPlate` (`?t=<token>` required when unauthenticated)
- **Auth (`/api/auth`):** `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `GET /users`, `PATCH /users/:id/status`
- **Ambulances (`/api/ambulances`):** `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id` (blocked if audits exist), `GET /:id/qr` (read-only), `POST /:id/rotate-qr`
- **Templates (`/api/templates`):** `GET /`, `GET /active/:ambulanceType`, `GET /:id`, `POST /`, `PUT /:id` (drafts only), `POST /:id/activate`
- **Audits (`/api/audits`):** `POST /` (`EMT`), `GET /`, `GET /:id`
- **Actions (`/api/actions`):** `GET /open`, `GET /audit/:auditId`, `PUT /:auditId/close`
- **Uploads (`/api/uploads`):** `POST /evidence` (image magic-byte verified), `GET /:filename` (authenticated, role-scoped)
- **Reports (`/api/reports`):** `GET /cqi`, `GET /cqi/excel`, `GET /cqi/pdf` (Bearer authenticated blob downloads)

---

## Local Development

```bash
# 1. Server
cd server
cp .env.example .env   # fill MONGO_URI, strong distinct JWT_SECRET & JWT_REFRESH_SECRET
npm install
npm run seed           # optional local demo data (refuses NODE_ENV=production)
npm run dev            # http://localhost:5000

# 2. Client
cd ../client
cp .env.example .env   # leave VITE_API_URL empty to use Vite /api proxy
npm install
npm run dev            # https://localhost:5173 (self-signed cert for mobile camera)
```

---

## Docker Deployment

```bash
docker compose up --build -d
```

- Client (nginx): `http://localhost:1010`
- API server: `http://localhost:2010`
- MongoDB: bound to loopback `127.0.0.1:3010` only (enable MongoDB root/app authentication for production deployments).
- Server container runs as non-root `USER node`; if upgrading from an older root-owned `uploads_data` volume, update ownership to UID `1000:1000`.

---

## Environment Variables (`server/.env`)

| Variable | Description |
|---|---|
| `PORT` | Express port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Access token secret (min 32 chars in production) |
| `JWT_REFRESH_SECRET` | Refresh token secret (must differ from `JWT_SECRET`, min 32 chars in production) |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | Token TTLs (e.g., `15m` / `7d`) |
| `QR_ENCRYPTION_KEY` | Optional dedicated key for AES-256-GCM encrypted QR token storage (falls back to `JWT_SECRET`) |
| `CLIENT_URL` | Allowed production CORS origin & base URL encoded into QR stickers |
| `LOG_LEVEL` | Pino log level (`info`, `debug`, `warn`, `error`) |

---

## Tests & Build Verification

```bash
# Server regression tests (no live MongoDB required)
cd server && npm test

# Client production build
cd client && npm run build
```

---

## Security Highlights

- HS256-pinned JWTs with `issuer`, `jti`, strict `access`/`refresh` `type` checks, refresh rotation, reuse detection, and active-user revocation.
- Dedicated rate limiting on auth endpoints and Zod validation on both request bodies and query parameters.
- Evidence uploads verified by MIME, extension, and leading magic bytes; served exclusively through authenticated RBAC endpoints (`nginx` blocks direct `/uploads`).
- Puppeteer PDF renderer escapes all HTML, disables JS, blocks outbound/local requests, enforces concurrency cap, and always closes browser instances.
- Excel exports neutralize formula injection prefixes (`=`, `+`, `-`, `@`, tab, CR).
- `ASSESSOR_VIEW` receives masked `patientId` values; `pino` redacts auth/token/PHI fields; `SecurityLog` records sensitive actions and PHI-bearing audit reads without storing raw secrets or patient IDs.
