# Ambulance QR Audit — Screen-by-Screen and Element-by-Element Guide

This guide explains every screen in the app, every field on each screen, and what each field is used for.
It matches the current code and the live database restored from the Hostinger server.
For the high-level architecture and API list, see `PROJECT_DETAIL_AND_FLOW.md`.

---

## 0. Quick context before the screens

### 0.1 Words used in this guide

| Word | Meaning |
|---|---|
| EMT | Emergency Medical Technician. The user who scans the QR and fills the audit. |
| Supervisor | User who reviews bad audits and closes corrective actions. |
| Admin | User who manages users, ambulances and checklist templates. |
| Assessor (ASSESSOR_VIEW) | Read-only user. Can view reports and audit records. |
| Template | A checklist for one ambulance type (BLS, ALS, TRANSPORT). |
| Audit | One completed checklist submitted by an EMT for one ambulance. |
| NC | Non-Compliant. A YES/NO question answered NO. |
| Corrective action | The follow-up record created for each NO answer. It stays open until a supervisor closes it. |
| Station | A free-text place label (for example HQ, South). It is only information. It does not control access. |
| QR token | A secret random string inside the QR code. It validates the QR sticker. It is stored hashed in the database. |

### 0.2 Role access matrix

| Screen | Route | EMT | Supervisor | Admin | Assessor |
|---|---|---|---|---|---|
| Login | `/login` | yes | yes | yes | yes |
| Dashboard | `/dashboard` | yes | yes | yes | yes |
| Scan QR | `/scan` | yes | no | no | no |
| Audit landing (QR target) | `/audit/:numberPlate` | yes | yes (view) | yes (view) | yes (view) |
| Audit fill | `/audit/:numberPlate/fill` | yes | no | no | no |
| Audit success | `/audit-success` | yes | no | no | no |
| Audit log | `/audits` | own only | all | all | all |
| Audit detail | `/audits/:id` | own only | all | all | all |
| Ambulance master | `/admin/ambulances` | no | no | yes | no |
| Templates | `/admin/templates` | no | no | yes | no |
| User management | `/admin/users` | no | no | yes | no |
| Open issues | `/supervisor/actions` | no | yes | yes | no |
| Close action | `/supervisor/actions/:auditId` | no | yes | yes | no |
| CQI report | `/reports` | no | yes | yes | yes |

If a user opens a page outside their role, the page shows "Access Denied" with the user's role.
For `/audit/...` pages, a wrong role is sent back to login instead.

### 0.3 Colour and status rules used across screens

| Value | Rule |
|---|---|
| Compliance score | `round((YES/NO questions - NO answers) / YES/NO questions * 100)`. Other question types (TEXT, NUMBER, DROPDOWN, DATE, PHOTO) do not change the score. If a template has no YES/NO question, the score is 100. |
| Score colour | Green at 80% and above. Amber at 50% to 79%. Red below 50%. |
| Audit status | `SUBMITTED` = no NO answer. `NEED_ACTION` = at least one NO answer (a corrective action is created). `CLOSED` = all corrective action issues are closed by a supervisor. |
| Active / Inactive | Ambulance active means it can be audited. Inactive ambulances are rejected at submit (`Ambulance not found or inactive`). A deactivated user cannot log in. |
| Template active | Only one active template per ambulance type. The active template is the checklist the EMT gets for that ambulance type. |

### 0.4 Common shell (every logged-in screen)

| Element | Location | Used for |
|---|---|---|
| Brand box (`🚑 Ambulance QR / Audit System`) | Sidebar top | App identity. |
| Sidebar menu | Left side, desktop always open, mobile drawer | Links shown by role: Overview → Dashboard; EMT → Scan QR, My Audits; Administration → Ambulances, Templates, User Management; Supervisor → Open Issues, Audit Log; Reports → CQI Report; Records → Audit Log (Assessor only). Duplicate links are removed automatically. |
| Sign Out | Sidebar bottom | Calls logout API, clears browser storage, shows "Signed out" toast, goes to `/login`. |
| Sidebar footer (`Ambulance QR v1.0`, role label, avatar letter) | Sidebar bottom | Shows app version and current role. |
| Top bar logo + `Ambulance QR Audit / Medical Operations` | Top bar left | App identity. |
| Hamburger `≡` | Top bar left on mobile only | Opens the sidebar drawer. |
| Station pill `📍 <station>` | Top bar right on desktop, only if user has a station | Shows the user's station from User Management. Hidden on mobile and hidden if empty. |
| Role badge | Top bar right on desktop | Shows `user.role` with underscore replaced by a space (for example `ASSESSOR VIEW`). |
| Avatar letter + user name | Top bar right | Shows the logged-in user. |
| Mobile bottom navigation (Home, first allowed action, Audits, Menu) | Bottom on screens narrower than 768px | Thumb navigation. "Menu" opens the sidebar. |
| Toast messages | Top-right | Success/info/error feedback after actions. |

### 0.5 Live data examples (current local database)

- Users: `admin@ambuqr.com` (ADMIN, station HQ), `emt.layla@ambuqr.com` (EMT, station South), `assessor@ambuqr.com` (ASSESSOR_VIEW, station HQ), `mapims@hospital.com` (EMT, station empty), `test@ambuqr.com` (EMT, station empty).
- Ambulances: `TN-19-BZ-1980` ALS HQ, `TN-19-BX-2772` ALS HQ, `TN-19-BS-9990` BLS HQ, `TN-19-BS-9909` BLS HQ. All active.
- Templates: `BLS Ambulance Checklist` v3 active (10 questions), `ALS Ambulance Checklist` v1 active (16 questions), `Patient Transport Checklist` v1 active (7 questions, no ambulance of type TRANSPORT exists yet).

---

## 1. Login screen — `/login`

**Who:** everyone. **Purpose:** sign in and get access + refresh tokens.

### Elements

| # | Element | Type | Used for / behaviour |
|---|---|---|---|
| 1 | Left brand panel (`🚑 AmbulanceQR`, `Audit Management System`, 4 feature rows) | Static text | Decoration only. Feature rows: Role-based access control, Dynamic audit checklists, Real-time CQI reporting, Corrective action tracking. |
| 2 | `Sign In` heading and sub-text `Enter your credentials to continue` | Static text | Form title. |
| 3 | Error banner (only after a failed login) | Blue info box with ⚠️ | Shows the server message. If the server cannot be reached, it shows the old message `Cannot reach server. Is the API running on port 5000?` (the API is now on port 2010, so the port in this message is stale). |
| 4 | **Email address** | Text input, type email, required | Login email. Checked by the browser form (`Invalid email`). Example `admin@ambuqr.com`. The field is pre-filled with `admin@ambuqr.com` from code defaults. |
| 5 | **Password** | Password input, required | Login password. Checked (`Password is required`). Pre-filled with `Admin@123` from code defaults. Live database passwords are not verified; the pre-fill may not match the live admin password. |
| 6 | `Sign In →` button | Submit | Calls `POST /api/auth/login`. While working, shows spinner and `Signing in…`. On success: stores `accessToken`, `refreshToken`, `user` in browser localStorage, shows `Welcome back, <name>!` and goes to the page in `returnTo` (used by QR scans) or the role home. On failure: shows the error banner and stays on the page. |
| 7 | Text `Contact your administrator to get an account` | Static | Tells users that only an admin creates accounts. |
| 8 | **Demo logins box** | Static text | Lists old mock usernames and passwords. This is stale. Some listed accounts (for example `sup.ali@ambuqr.com`) do not exist in the live database. Do not trust this box. |

### Flow

- Entry: direct visit, logout, expired session, or QR scan (QR URL is `/login?returnTo=<fill page with token>`).
- After login, role home is: EMT → `/scan`, ADMIN → `/admin/ambulances`, SUPERVISOR → `/supervisor/actions`, ASSESSOR_VIEW → `/reports`.
- If already logged in and no `returnTo` is present, the page immediately forwards to the role home.

---

## 2. Dashboard — `/dashboard` (also `/`)

**Who:** all logged-in users. **Purpose:** starting point after login and quick links.

### Elements

| # | Element | Who sees it | Used for / behaviour |
|---|---|---|---|
| 1 | Greeting `Good morning/afternoon/evening, <name> 👋` | All | Time-based greeting with the user's name. |
| 2 | Sub-line `<role> · <station or "No Station">` | All | Shows the role and the station saved on the user profile. If station is empty, it shows `No Station`. |
| 3 | Role chip on the right | All | Shows the role again. |
| 4 | **Ambulances** stat card | ADMIN, SUPERVISOR, ASSESSOR_VIEW | Count from `GET /api/ambulances`. |
| 5 | **Total Audits** stat card | ADMIN, SUPERVISOR, ASSESSOR_VIEW | Total audit count from `GET /api/audits?limit=1` (uses the `total` value). For an EMT this card is hidden and the audits count is not loaded here. |
| 6 | **Need Action** stat card | ADMIN, SUPERVISOR, ASSESSOR_VIEW | Count of audits with status `NEED_ACTION`. |
| 7 | **Avg Compliance** stat card | ADMIN, SUPERVISOR, ASSESSOR_VIEW | Average of the per-ambulance average compliance values from `GET /api/reports/cqi` (`summary[].avgScore`), rounded to a whole number, shown with `%`. If no audits, 0%. |
| 8 | **Quick Access** cards | All | Role-based shortcut cards. ADMIN: Manage Ambulances, Checklist Templates, User Management, CQI Reports. SUPERVISOR: Open Issues, Audit Log, CQI Reports. EMT: Start Audit (`/scan`), My Audits (`/audits`). ASSESSOR_VIEW: CQI Reports, Audit Log. Each card shows an icon, title and one-line description. |
| 9 | EMT call-to-action banner `Ready to start an audit? / Scan the QR sticker on any ambulance to begin` | EMT only | Opens `/scan`. |

---

## 3. Scan QR screen — `/scan`

**Who:** EMT only. **Purpose:** open the camera to scan an ambulance QR sticker, or type a number plate by hand.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Header `📷 Start Audit` and hint `Scan the QR sticker on the ambulance, or enter the number plate below.` | Page purpose. |
| 2 | **Scan QR code** card with text `Point your camera at the ambulance QR sticker…` | Explains camera use. |
| 3 | `📷 Open camera to scan` button | Starts the camera scanner. Requests the rear camera first; if that fails, tries the front camera. Scanner box is 260×260 px, 10 frames per second. |
| 4 | Camera preview area (shown after the button) | Live camera view. When it reads a QR, it accepts the value only if the text contains `/audit/`. It stops the camera and opens that path (the QR contains a login URL with `returnTo`). |
| 5 | `Cancel` button (shown during scan) | Stops the camera and returns to the scan card. |
| 6 | Scan error alert (shown if the camera fails) | Shows the browser error plus a hint. If the page is not on HTTPS or localhost, it says to use HTTPS or localhost and allow the camera. Otherwise it says to allow camera permission or use manual entry. |
| 7 | **Manual Entry** card — **Number Plate** | Text input, required, minimum 2 characters. The input is forced to uppercase on screen and in code. Example `AMB-001`. Error: `Enter a valid number plate`. |
| 8 | `🚑 Proceed to Ambulance` button | Trims and uppercases the plate, saves it to browser recent list (`recentPlates`, newest first, maximum 5), and opens `/audit/<PLATE>`. Because the user is logged in, the landing page can load the ambulance without a QR token. |
| 9 | **Recently audited** buttons | Shows up to 5 plate buttons saved in the browser. Clicking one opens `/audit/<PLATE>` directly. This list is local to the browser only. |

### Flow

`/scan` → QR scan (login → fill page) **or** manual entry → `/audit/:numberPlate` (landing page).

---

## 4. Audit landing page — `/audit/:numberPlate`

**Who:** any logged-in user (opened by QR scan or manual entry). **Purpose:** validate the QR token / plate, show the ambulance and the checklist summary, and start the audit.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Loading spinner `Validating QR code…` | Shown while `GET /api/audit/resolve/:numberPlate` (with `?t=<token>` when the QR supplied one) runs. |
| 2 | **Invalid QR** screen (on error) | ❌ icon, title `Invalid QR Code`, server message, hint `The QR token may have been rotated by an administrator.`, and button `Manually Enter Details` → `/scan`. Common messages: `Ambulance not found`, `No active checklist template for type <TYPE>`, `Ambulance is not active` (only when a token is checked). |
| 3 | **Ambulance card** — number plate | Large title. Example `TN-19-BS-9990`. |
| 4 | Ambulance card — type badge | `BLS`, `ALS` or `TRANSPORT`. |
| 5 | Ambulance card — station badge `📍 <station>` | Shown only if the ambulance has a station. |
| 6 | Ambulance card — active badge | `Active` (green) or `Inactive` (red). |
| 7 | `QR last rotated: <date>` | Date of the last QR token issue or rotation. `N/A` if never set. |
| 8 | **Checklist card** — `📋 <template name>` | Active template name for the ambulance type. |
| 9 | Checklist card — **Questions** count | Total questions in the active template. |
| 10 | Checklist card — **Required** count | Questions marked Required. |
| 11 | Checklist card — **Yes/No** count | Questions of type YESNO (the only type that affects compliance score). |
| 12 | `Template version <n>` | Version of the active template. |
| 13 | Role notice (non-EMT users) | Blue alert: `<ROLE> — view only. Only EMT users can submit audits.` No start button. |
| 14 | `Start Audit →` button (EMT only) | Opens `/audit/<PLATE>/fill` and keeps `?t=<token>` when the QR had a token. |
| 15 | `View Audit Log` link | Opens `/audits`. |

### Token rule

- With a valid `t` token: works for any ambulance that is active. A rotated/old token gives `Invalid QR code`.
- Without a token (manual entry): allowed only because the user is logged in; the server skips the token and active checks for logged-in users.

---

## 5. Audit fill screen — `/audit/:numberPlate/fill`

**Who:** EMT only. **Purpose:** fill the trip information and the checklist, attach evidence, and submit the audit.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Sticky banner (stays at top while scrolling) | Shows plate, type badge, `📍 station` if present, template name + `v<version>`. |
| 2 | **Progress bar** | Counts only **required** questions that have an answer. Text `x / total answered`, percent, colour: green at 100%, amber at 50–99%, red below 50%. |
| 3 | Page error alert (if submit fails) | Shows the server validation message, for example `Response required for question: "<label>"` or `Ambulance not found or inactive`. |
| 4 | **Trip Information** card — **Patient ID** | Optional text input. Saved as `tripMeta.patientId`. Placeholder `e.g. PT-20240101`. Used only as information on the audit detail and exports. |
| 5 | Trip Information — **Trip Type** | Dropdown. Options: `EMERGENCY` (🚨 Emergency, default), `TRANSFER` (🔄 Transfer), `ROUTINE` (📋 Routine). Saved as `tripMeta.tripType`. Shown in audit detail and in the Excel export. |
| 6 | Trip Information — **From (origin)** | Optional text input. Saved as `tripMeta.from`. Placeholder `Origin location`. |
| 7 | Trip Information — **To (destination)** | Optional text input. Saved as `tripMeta.to`. Placeholder `Destination`. |
| 8 | **Checklist** card header | Shows `Checklist (<n> questions)` and red badge `<n> mandatory`. Questions are sorted by their `order` value. |

### Question card (one per checklist question)

| Element | Used for / behaviour |
|---|---|
| `#<n>` | Question position (sorted order + 1). |
| Red `*` | Shown when the question is Required. |
| Question label | The template's **Question Label** text. |
| Green `✓` badge | Appears when this question has an answer. |
| **YES / NO buttons** (YESNO type) | `✓ YES` green when selected, `✗ NO` red when selected. Answer is saved as `"YES"` or `"NO"`. NO counts as non-compliant. The card turns red-tinted when NO is selected. |
| Text input (TEXT type) | Placeholder `Enter text…`. |
| Number input (NUMBER type) | Browser number field, max width 160 px. |
| Date input (DATE type) | Browser date picker, max width 200 px. |
| Dropdown (DROPDOWN type) | Select with `— select —` plus the options defined in the template. |
| **Evidence photo** field (PHOTO type) | Image upload (`accept="image/*"`) inside a red-tinted box. Uploads to `POST /api/uploads/evidence` as field `evidence`. On success shows `✅ Evidence uploaded`; on failure shows browser alert `Upload failed. Please retry.`. The returned file URL is saved as `evidenceUrl` for that question. |
| **Evidence photo for NO answer (optional)** field (YESNO type with `requiresEvidenceIfNo` on, only when NO is selected) | Same upload behaviour. Label in this screen says "optional". The template preview says "mandatory". The current server does **not** enforce it at submit. |

### Bottom actions

| Element | Used for / behaviour |
|---|---|
| `✅ Submit Audit` button | Builds `responses` for every question: `key`, `value` (answer or null), `evidenceUrl` (or null). Sends `POST /api/audits` with plate, template id, trip meta and responses. On success: toast `Audit submitted successfully!`, then the app **logs the EMT out**, and opens `/audit-success`. On failure: shows the error text at top and in a toast, scrolls to top, stays on the page. |
| `Cancel` button | If at least one required question is answered, asks `You have answered questions. Cancel and lose all progress?`. Goes back one page. |

### What the server does on submit

1. Checks that the ambulance exists and is active (`Ambulance not found or inactive`).
2. Checks that the template exists and is active, and that the template type matches the ambulance type (`Template type does not match ambulance type`).
3. Checks every Required question has a non-empty value.
4. Calculates `complianceScore` and `nonComplianceCount` from YES/NO questions only.
5. Sets status: any NO → `NEED_ACTION`; otherwise `SUBMITTED`.
6. Saves the audit with the EMT user and submit time.
7. If status is `NEED_ACTION`: creates one `CorrectiveAction` record. Each NO question becomes an issue with `status: OPEN` and text `Non-compliant: <question label>`.

---

## 6. Audit success screen — `/audit-success`

**Who:** EMT, shown right after submit. Not reachable from the menu. If opened directly without data, it forwards to `/audits`.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Result icon and title | `✅ Submitted — No issues found` for `SUBMITTED`, or `⚠️ Needs Corrective Action` for `NEED_ACTION`. |
| 2 | **Compliance donut** | Shows `complianceScore%`; ring colour green ≥80, amber ≥50, red below 50. |
| 3 | **Answers** count | Number of responses saved (`audit.responses.length`). |
| 4 | **Non-Compliant** count | Number of NO answers (`nonComplianceCount`). |
| 5 | **Status** badge | `SUBMITTED` or `NEED_ACTION`. |
| 6 | Warning box (NEED_ACTION only) | `Corrective action required. A supervisor has been notified and will review the non-compliant items.` (the app does not send an actual notification, it is only text). |
| 7 | `🚑 Start Another Audit` button | Opens `/scan`. |
| 8 | `View Audit Log` button | Opens `/audits`. |

Because the app logged the EMT out during submit, pressing a button that opens a protected page asks for login again.

---

## 7. Audit log — `/audits`

**Who:** all roles. EMT sees only their own audits; other roles see all. **Purpose:** browse and filter all submitted audits.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Banner `Audit Log` + `<total> total records` | Total number of records that match the current filters. |
| 2 | `🚑 New Audit` button (EMT only) | Opens `/scan`. |
| 3 | **Number plate** filter | Text input, placeholder `e.g. BLS-001`. Server does a partial, case-insensitive match on the plate. |
| 4 | **Status** filter | All, Submitted (`SUBMITTED`), Need action (`NEED_ACTION`), Closed (`CLOSED`). |
| 5 | **From date** filter | Date input. Start of that day onward. |
| 6 | **To date** filter | Date input. Server includes the whole day until 23:59:59.999. |
| 7 | `Clear` button | Shown only when a filter is set. Clears all filters. |
| 8 | Table columns | **Date** (submit date), **Ambulance** (number plate), **Type**, **EMT** (name; hidden for EMT role), **Compliance** (`%` with green/amber/red colour), **NC** (NO count badge, or `—`), **Status** badge (`Submitted`, `Need action`, `Closed`), and **View** link to `/audits/:id`. |
| 9 | Mobile cards | Same data as stacked cards with `View details →`. |
| 10 | Pagination | 20 records per page. Shows `Page x of y · n records` with first/prev/numbered (max 5)/next/last buttons. Filters reset the page to 1. |

Empty result: `No audits found.` plus `Start your first audit →` link for EMT.

Any filter change reloads from the server immediately.

---

## 8. Audit detail screen — `/audits/:id`

**Who:** any logged-in user who is allowed to see that audit (EMT only own audit). **Purpose:** full read-only view of one audit, its answers, evidence and corrective action.

### Header

| Element | Used for / behaviour |
|---|---|
| `← Back` | Returns to the previous page. |
| `Audit Detail` | Page title. |
| Status badge | `SUBMITTED`, `NEED_ACTION` or `CLOSED`. |

### Left column

| Card | Element | Used for / behaviour |
|---|---|---|
| **Ambulance** | Number plate | Plate saved on the audit. |
| | Type badge | `BLS`, `ALS` or `TRANSPORT`. |
| | **EMT** | Name of the EMT who submitted. |
| | **Submitted** | Date and time of submit. |
| | **Template** | Template name and version used (`name v<version>`). |
| **Trip Info** | **Patient ID**, **Trip Type**, **From**, **To** | Values typed in the Trip Information card. `—` when empty. |
| **Compliance** | Donut + `%` + `<n> non-compliant items` | Compliance score and NO count. |
| **Action button** | `⚠️ Resolve Corrective Action` | Shown only to SUPERVISOR and ADMIN when status is `NEED_ACTION`. Opens `/supervisor/actions/:auditId`. |

### Right column

| Card | Element | Used for / behaviour |
|---|---|---|
| **Checklist Responses (`<n>`)** | Red badge `<n> NO answers` | Shown when there is at least one NO. |
| | Table columns `#`, `Question`, `Answer`, `Evidence` | Question number from template order, question label (falls back to key), answer value (YES green / NO red / other plain text), and `📎 Evidence` link when an evidence file exists. Rows with NO are highlighted red. |
| | Mobile cards | Same data in card form. |
| **Corrective Action** card | Header `Pending` (amber) or `Resolved` (green) | Shown only when a corrective action exists for this audit (any NO answer). |
| | Issue row | Status badge (`OPEN` red or `CLOSED` green), issue text (for example `Non-compliant: Fuel level adequate`), `Action: <actionText>` if a supervisor wrote one, `📎 Evidence` link if uploaded. |
| | Footer | `Closed by <name> on <date/time>` when resolved. |

Evidence links point to `/uploads/<file>` on the same host. Note: the live uploads folder was empty when the live database was copied, so old live evidence files may show a 404 locally.

---

## 9. Ambulance master — `/admin/ambulances`

**Who:** ADMIN only. **Purpose:** register ambulances, keep their master data, generate and print QR stickers.

### Banner and form

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Banner `Ambulance Master` | Title. |
| 2 | Banner subtitle `<active> active · <inactive> inactive · <total> total` | Counts from the loaded list. |
| 3 | `+ Register Ambulance` / `✕ Cancel` button | Opens or closes the register form. |
| 4 | **Number Plate** (required) | Text input, shown in uppercase. Saved uppercase and trimmed. Must be unique (`Number plate already exists`). **This is the plate that is encoded in the QR, checked by EMT manual entry and stored on each audit.** Example `AMB-001`. |
| 5 | **Station** (optional) | Free text, placeholder `e.g. HQ`. Saved as `ambulance.station`. Shown on the QR printout, in the ambulance table, on the audit landing page, in the audit fill banner, and printed on the QR card. It is information only; it does not limit who can audit the vehicle. |
| 6 | **Type** (required) | Dropdown `BLS`, `ALS`, `TRANSPORT` with icons. Saved as `ambulance.type`. Decides **which active checklist template is used** and is copied to every audit as `ambulanceType`. |
| 7 | `🚑 Register & Generate QR` button | Calls `POST /api/ambulances` with numberPlate, type, station. On success: creates the ambulance, creates the first QR token, shows the QR modal, adds the row to the table, shows toast `<PLATE> registered`, and closes the form. |

### Filter bar

| Element | Used for / behaviour |
|---|---|
| `Filter:` pills `🔷 All`, `🚑 BLS`, `🚨 ALS`, `🚐 TRANSPORT` | Filters the table on the client. Clicking the active pill resets to All if you click All; type pills toggle. |
| `<n> ambulances` count | Count of the filtered list. |

### Table (desktop) / cards (mobile)

| Column | Used for / behaviour |
|---|---|
| **Plate** | Number plate badge. |
| **Type** | Type badge with icon and colour (BLS blue, ALS purple, TRANSPORT green). |
| **Station** | Station text or `—`. |
| **Status** | Green dot `Active` or grey dot `Inactive`. |
| **QR last rotated** | Date of the last QR token creation/rotation (`dd/mm/yyyy` via en-GB) or `—`. |
| **Actions** — `📱 QR` | Opens the QR modal. **Caution:** the browser keeps QR images only in page memory. After a page reload or first visit, clicking `📱 QR` calls the rotate endpoint to get a new QR image, which creates a new token and **invalidates the old printed sticker**. The toast says `QR generated for <PLATE>`. Print the QR again after this happens. |
| **Actions** — `🔄 Rotate` | Asks `Rotate QR for <PLATE>? The old QR sticker will stop working.` Then creates a new QR token, shows the QR modal and toast `QR rotated for <PLATE>`. |
| **Actions** — `⏸ Deactivate` / `▶ Activate` | Updates only `isActive`. Deactivated ambulances still appear in the list and in the audit landing page, but an audit submit for an inactive ambulance is rejected. Old QR scan is rejected too when not logged in. |
| **Actions** — `🗑 Delete` | Asks `Delete ambulance <PLATE>? This cannot be undone.` Deletes the ambulance record. Past audits keep the plate text. |

Empty state: `No ambulances found. Register one above.` or `No ambulances in <TYPE>.` with a `Show all` button.

### QR modal

| Element | Used for / behaviour |
|---|---|
| Title `QR Code` and plate badge | Identifies the ambulance. |
| QR image | The QR contains `<CLIENT_URL>/login?returnTo=<encoded /audit/<PLATE>/fill?t=<token>>`. So scanning always opens login first. |
| `⬇️ Download QR card` | Draws a 900×1400 PNG card with MAPIMS logo, plate, QR, text `Scan to begin audit.` and footer `Authorized Medical Operations`. Downloads as `mapims-qr-<PLATE>.png`. |
| `🖨️ Print` | Opens a print window with title `MAPIMS Ambulance Checklist`, plate, type badge, station badge (if any), QR image, hint `Please scan this QR code to start the ambulance audit.` and plate number footer. |
| `×` or click outside | Closes the modal. |

---

## 10. Checklist templates — `/admin/templates`

**Who:** ADMIN only. **Purpose:** create, preview, activate and edit checklists for each ambulance type.

### Header and type cards

| Element | Used for / behaviour |
|---|---|
| Banner `Administration / Checklist Templates / Build and manage audit checklists per ambulance type` | Page title. |
| `+ New Template` button | Opens the Template Builder wizard at the top of the page, with a default type (current filter, else first existing template type, else BLS) and version = highest existing version for that type + 1. |
| Type cards `BLS`, `ALS`, `TRANSPORT` | Click to filter the list by ambulance type; click again to clear. The second line shows `v<version> ✓` for the active template of that type, or `—` if none is active. |
| List header `All Templates` or `<TYPE> Templates` + count | Shows what is listed. |
| `✕ Clear filter` | Appears when a type filter is active. |

### Template card (one per template)

| Element | Used for / behaviour |
|---|---|
| Type initials square (`BL`, `AL`, `TR`) | Ambulance type visual. |
| Template name + `Active` badge | Name; Active badge shown only for the active template. |
| Tags `TYPE`, `v<version>`, `<n> questions` | Quick facts. |
| `▼ Preview` / `▲ Hide` | Expands the question list under the card. Each item shows `#<n>`, question label, field key, red `*` if required, and `📷` if evidence-if-NO is on. |
| `Edit` | Opens the Template Builder in edit mode. The form is pre-filled; **Version is pre-filled as old version + 1**. Saving updates the same template record (it does not create a separate copy) with the higher version. |
| `Activate` | Shown only for inactive templates. Calls `POST /api/templates/:id/activate`. The server turns off the current active template of the same type and makes this one active. Toast `Template activated`. |
| Empty state | `No templates yet. Create one above.` or `No <TYPE> templates yet.` |

---

## 11. Template Builder wizard

The builder is a 3-step form inside the Templates page.

Step bar: `1 Template Info` → `2 Build Questions` → `3 Review & Publish`. Done steps show ✓.
Footer: `✕ Cancel` (step 1) or `← Back`, step dots, and `Continue →` on steps 1–2. On step 3 the save button says `🚀 Publish Template` (new) or `💾 Save Changes` (edit).

### Step 1 — Template Info

| Field | Required | Used for / behaviour |
|---|---|---|
| **Ambulance Type** | Yes | Choose `BLS` (Basic Life Support), `ALS` (Advanced Life Support) or `TRANSPORT` (Patient Transport). This binds the template to ambulances of the same type. The EMT gets this template only when the scanned ambulance has the same type. Only one template of each type can be active. |
| **Template Name** | Yes, min 2 characters | Human name shown on the landing page, fill header, audit detail and template list. Example `BLS Monthly Safety Checklist`. |
| **Version** | Yes, whole number ≥ 1 | Template version number. Must be unique per ambulance type (`A template with this ambulance type and version already exists…`). New templates default to the highest existing version for the type + 1. In edit mode the hint shows `Previous: v<old>`. |

`Continue →` validates these fields, then goes to Step 2.

### Step 2 — Build Questions

| Element | Used for / behaviour |
|---|---|
| `+ Add question` / `Add first question` | Adds a blank YESNO question. |
| **Or add by type** buttons: `✅ Yes / No`, `✍️ Text`, `🔢 Number`, `📋 Dropdown`, `📅 Date`, `📷 Photo` | Add a blank question of that type. Each added question gets its own card; the left list shows all questions with number, label, type and `• Required`. Click a list item to edit it. |
| **Field Key** (required) | **The internal machine name of the question.** Rules: lowercase letters, digits and underscores only (`^[a-z0-9_]+$`). Error: `Lowercase + underscores only` / `Key required`. Example `oxygen_level`. **Used for:** (a) linking the question to the EMT's answer on the fill page (form field names `resp_<key>` and `ev_<key>`), (b) saved as `key` in each audit response, (c) saved as `key` in each corrective-action issue, (d) showing the key in template preview and audit detail fallback. It is not the text the EMT reads — that is **Question Label**. Keep keys unique inside one template; two questions with the same key would overwrite each other's answers. Do not rename a key after audits exist if you want old answers to match new labels. |
| **Question type** (required) | Dropdown with one option per type: `Yes / No` (pass/fail compliance check), `Text` (free-form text answer), `Number` (numeric value input), `Dropdown` (select from a list), `Date` (date picker input), `Photo` (upload evidence photo). **Only YES/NO answers change the compliance score and create corrective actions.** |
| **Question Label** (required) | The text the EMT reads on the fill page, for example `Oxygen cylinder full and spare available?`. Also used in the corrective action issue text (`Non-compliant: <label>`) and in audit detail. |
| **Dropdown Options** (only for Dropdown type) | Comma-separated list, for example `Good, Fair, Poor`. Saved as an array of trimmed strings. Must have at least one option (`DROPDOWN questions must have at least one option`). |
| **Required** checkbox | On by default. If on, the EMT cannot submit without an answer. It is also counted in the fill-page progress bar and mandatory badge. If off, an empty answer is allowed and saved as `null`. |
| **Evidence photo on NO (optional)** checkbox (only for Yes/No type) | On: on the fill page, choosing NO shows an evidence photo upload box. Off: no evidence box is shown. The upload is not enforced as mandatory by the server at submit. |
| Question card header (number dot, type icon, label, type name, `✕`, `▴/▾`) | Summary of the question. `✕` removes the question. Click the header to fold/unfold. |
| `▲` / `▼` buttons | Move the question up or down. Order is saved as `order` (0-based) and controls the order the EMT sees. |

`Continue →` validates the question list, then goes to Step 3.

### Step 3 — Review & Publish

| Element | Used for / behaviour |
|---|---|
| Stat cards: Total Questions, Required, Yes/No, Evidence flagged | Counts for a final check. |
| Template meta card | Type initials, name, `Type: <TYPE> · Version: v<n>`. |
| **EMT Preview** panel | Mock preview of how each question looks to the EMT: number, type label, `* Required`, question label, and a mock input per type (YES/NO buttons, text box, number box, dropdown preview, date box, photo upload box). Shows `No questions added yet` if empty. |
| `Publish Template` / `Save Changes` | Sends `POST /api/templates` (new) or `PUT /api/templates/:id` (edit). Questions are saved in order with `key`, `label`, `type`, `required`, `requiresEvidenceIfNo`, `options` (for dropdown only) and `order`. Toast `Template created!` or `Template updated successfully`, then the list reloads. A newly created template starts inactive; press `Activate` on its card to make it the live checklist. |

---

## 12. User management — `/admin/users`

**Who:** ADMIN only. **Purpose:** create users, see all users, filter them, activate/deactivate them.

### Header and create form

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Banner `User Management` + `<n> total users · <n> active` | Counts from the loaded user list. |
| 2 | **Name** (required) | Full name. Minimum 2 characters. Shown in the top bar, dashboard greeting, audit EMT column, audit detail and corrective action "Closed by". Error: `Name required`. |
| 3 | **Email** (required) | Login email. Must look like an email. Saved lowercase/trimmed. Must be unique (`Email is already registered`). Error: `Invalid email`. |
| 4 | **Password** (required) | Login password, minimum 6 characters. Stored hashed (bcrypt) and never returned to the browser. Error: `Minimum 6 characters`. |
| 5 | **Role** (required) | Dropdown: `EMT`, `Supervisor`, `Admin`, `Assessor` (saved as `ASSESSOR_VIEW`). Decides which menus and pages the user can use. See the role matrix in section 0.2. |
| 6 | **Station** (optional) | Free-text place label, placeholder `e.g. HQ`. **Used for:** shown as `📍 <station>` in the top bar on desktop, on the dashboard sub-line, and in the user list/filter. It is **not** used for permissions and it does **not** filter audits or ambulances. Empty is allowed. Examples in live data: `HQ`, `South`, empty. |
| 7 | `✓ Create User` button | Calls `POST /api/auth/register` with a Bearer token (admin only). On success: toast `<name> registered successfully`, form resets, list reloads. On error: toast with server message (for example `Only ADMIN can register new users`, `Email is already registered`). |

### Role count pills

| Element | Used for / behaviour |
|---|---|
| `🚑 EMT <n>`, `🔍 Supervisor <n>`, `👑 Admin <n>`, `📊 Assessor <n>` | Click a pill to filter the table by role; click again (or `✕ Clear`) to show all. Colours match the role badges in the table. |

### User table filters and columns

| Element | Used for / behaviour |
|---|---|
| `All Users <n>` header | Number of users after filters. |
| Search input `Search name or email…` | Client-side filter on name or email, partial and case-insensitive. |
| Status pills `All`, `Active`, `Inactive` | Filter by `isActive`. |
| Station dropdown `All stations` | Appears when at least one user has a station. Filters by exact station value. |
| `✕ Clear filters` | Clears role, status, station and search. |
| Table columns | **#**, **User** (avatar letter + name), **Email**, **Role** badge, **Station** (`📍 <station>` or `—`), **Status** (`Active` green dot / `Inactive`), **Joined** (`dd/mm/yyyy` from `createdAt`), **Action** button. |
| Action `Deactivate` / `Activate` | Calls `PATCH /api/auth/users/:id/status` with the opposite `isActive`. Toast `<name> deactivated/activated`. Deactivated users cannot log in and get 403 on protected APIs. The list updates in place. There is no guard against deactivating your own admin account. |
| Mobile cards | Same fields in card form. |

---

## 13. Open issues / Corrective actions — `/supervisor/actions`

**Who:** SUPERVISOR and ADMIN. **Purpose:** list audits with open corrective actions and open one to resolve it.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Banner `Supervisor / Corrective Actions` | Title. |
| 2 | Sub-text `<n> pending resolution` or `All issues resolved` | Count of open corrective action records. |
| 3 | **Sort** dropdown | `Oldest first` (default, most urgent first), `Lowest compliance`, `Most issues` (most OPEN issues first). Sorting is client-side on the loaded list. |
| 4 | `🔄 Refresh` button | Reloads `GET /api/actions/open`. |
| 5 | Table columns | **Ambulance** (plate), **Type**, **Open issues** (first 2 OPEN issue texts with `OPEN` badge, then `+N more`), **Age** (days since the corrective action was created: `Today`, `1 day ago`, `N days ago`; badge colour blue below 3 days, amber at 3–6 days, red at 7+ days), **EMT** (name of submitting EMT), **Submitted** (audit submit date), **Compliance** (`%` coloured green/amber/red), **Actions**. |
| 6 | `⚠️ Resolve` button | Opens `/supervisor/actions/<auditId>`. |
| 7 | `View Audit` button | Opens `/audits/<auditId>`. |
| 8 | Empty state | `✅ All Clear! / No open corrective actions. Keep up the good work!` |

Only records where at least one issue has status `OPEN` appear here. Once every issue is closed, the record drops off this list and the audit status becomes `CLOSED`.

---

## 14. Close corrective action — `/supervisor/actions/:auditId`

**Who:** SUPERVISOR and ADMIN. **Purpose:** write what was done for each open issue, add evidence, and close the corrective action.

### Elements

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | `← Back` button | Returns to the previous page. |
| 2 | Title `Close Corrective Action` | Page title. |
| 3 | **Audit summary card** | Plate, type badge, `Submitted: <date/time>`, compliance `%` on the right. |
| 4 | Error alert | Shows load/close errors. |
| 5 | **Open Issues (`<n>`)** card header + red badge `<n> remaining` | Lists issues that are still OPEN. |
| 6 | Issue row — `OPEN` badge + issue text | The non-compliant question (`Non-compliant: <label>`). |
| 7 | **Corrective Action Taken** (required textarea) | What the supervisor did to fix this issue. Placeholder `Describe action taken…`. Browser requires text for each open issue. Saved as `actionText` on that issue. |
| 8 | **Evidence Photo (optional)** file input | Image upload (`accept="image/*"`). Uses the same `POST /api/uploads/evidence` endpoint. Shows `Uploading…` then `✓ Evidence uploaded`. Saved as `evidenceUrl` on that issue. |
| 9 | **Resolved Issues (`<n>`)** card (shown when some issues are already closed) | Green `CLOSED` badge, issue text and the action text written before. |
| 10 | `Submit Resolutions` button | Sends `PUT /api/actions/:auditId/close` with `{ key, actionText, evidenceUrl }` for every OPEN issue on the page. Server marks those issues `CLOSED`. If all issues are now CLOSED: sets `closedBy`, `closedAt`, and audit status `CLOSED`; toast `All issues resolved. Audit marked CLOSED.` and goes back to `/supervisor/actions`. If some issues stay open: toast `Issues updated. Some issues still open.` and the list refreshes on the page. |

---

## 15. CQI report — `/reports`

**Who:** SUPERVISOR, ADMIN, ASSESSOR_VIEW. **Purpose:** compliance analytics and export for audits in a chosen filter range.

### Banner and filters

| # | Element | Used for / behaviour |
|---|---|---|
| 1 | Banner `Analytics / CQI Report / Continuous Quality Improvement Dashboard` | Title. |
| 2 | `📊 Excel` button | Opens `/api/reports/cqi/excel?...&_t=<token>` in a new tab. **Known gap:** the token is sent as a query parameter `_t`, but the server reads only the `Authorization: Bearer` header, so this download likely returns 401. |
| 3 | `📄 PDF` button | Same as Excel, opens `/api/reports/cqi/pdf?...&_t=<token>`. Same known gap. |
| 4 | **From Date** | Date input. Sends `from`; server filters `submittedAt >= date`. |
| 5 | **To Date** | Date input. Sends `to`; the server uses exactly that date/time (midnight), so audits later on the "to" day may be missing. (The Audit Log screen handles the end of day correctly; this report does not.) |
| 6 | **Number Plate** | Text input, shown uppercase. Empty means all plates. Server uppercases and matches exactly (not partial). |
| 7 | **Status** | Dropdown `All`, `SUBMITTED`, `NEED_ACTION`, `CLOSED`. |
| 8 | `Go` button | Runs `GET /api/reports/cqi` with the filters. The report also loads once when the page opens (with empty filters). |

### Report content

| Element | Used for / behaviour |
|---|---|
| Error alert | Shown if the report call fails. |
| Stat cards | **Total Audits** (count of audits in the result), **Avg Compliance** (`%`, mean of audit `complianceScore`), **Need Action** (count with status `NEED_ACTION`), **Resolved** (count with status `CLOSED`). |
| **Fleet Summary** table | One row per number plate present in the filtered audits: **Number Plate**, **Type**, **Total Audits**, **Avg Compliance** (bar + `%`, green/amber/red), **Need Action** (count badge or `0`), **Closed** (count badge or `0`). `No data for selected filters` when empty. |
| **Audit Records** section | Header with `<n> records` badge. Table shows first 100 audits: **Date**, **Plate**, **Type**, **EMT**, **Compliance** (bar + `%`), **NC** (red count badge or `—`), **Status** badge, `View` link to `/audits/:id`. If more than 100, a note says `Showing first 100 of <n> records. Download Excel for full data.` |

---

## 16. End-to-end flows (who does what, in order)

### 16.1 Admin setup flow

1. Log in as ADMIN → goes to `/admin/ambulances`.
2. `/admin/templates` → `+ New Template` → Step 1 choose type, name, version → Step 2 add questions with Field Key, Question Label, type, Required, options / evidence flag → Step 3 review → `Publish Template`.
3. On the new template card press `Activate`. Now that template is the live checklist for that ambulance type.
4. `/admin/ambulances` → `+ Register Ambulance` → Number Plate, Station, Type → `Register & Generate QR` → QR modal opens → `Download QR card` or `Print`, and stick it on the ambulance.
5. `/admin/users` → fill Name, Email, Password, Role, Station → `Create User` for each EMT / supervisor / assessor.

### 16.2 EMT audit flow

1. Log in as EMT → goes to `/scan` (or open `/scan`).
2. Tap `📷 Open camera to scan` and scan the sticker, **or** type the number plate and press `🚑 Proceed to Ambulance`.
   - QR path: browser opens `/login?returnTo=…` → EMT logs in → `/audit/<PLATE>/fill?t=<token>` loads directly.
   - Manual path: `/audit/<PLATE>` landing page validates the plate → `Start Audit →` → `/audit/<PLATE>/fill`.
3. Fill Trip Information (optional) and answer every Required checklist question. NO on a flagged question shows the evidence upload box.
4. `✅ Submit Audit`. Server computes score, creates corrective action if needed, app logs the EMT out and shows `/audit-success`.
5. `View Audit Log` or `Start Another Audit`.

### 16.3 Supervisor flow

1. Log in as SUPERVISOR → goes to `/supervisor/actions`.
2. Pick an audit (sort by oldest or lowest compliance) → `⚠️ Resolve`.
3. For each OPEN issue: write `Corrective Action Taken`, optionally upload evidence → `Submit Resolutions`.
4. When all issues close, the audit becomes `CLOSED`, disappears from Open Issues, and is visible in `/audits` with `Closed` status and in `/reports` under `Resolved`.

### 16.4 Report flow

1. `/reports` → set From/To, plate, status → `Go`.
2. Read stat cards, Fleet Summary and Audit Records; click `View` to open any audit detail.
3. Exports (`Excel`, `PDF`) currently need the token fix before they work from the browser.

---

## 17. Extra notes and current limits

1. **Field Key vs Question Label:** the key is the internal ID used for answers and issues; the label is the text people read. Use lowercase + underscores for keys, and make each key unique inside a template.
2. **Station:** free text, shown in the header, dashboard, tables and QR printout. It is not tied to any access rule and empty values are allowed.
3. **Evidence files:** uploaded to the server `uploads/evidence` folder and served at `/uploads/...`. The live database copy had an empty uploads folder, so old live evidence links may not open locally until files are copied or re-uploaded.
4. **Template edit history:** editing an existing template changes that same record and bumps its version; previous question text is overwritten. Old audits keep their saved answers but their "Question" label in Audit Detail comes from the current template questions.
5. **QR cache caution:** clicking `📱 QR` after a page reload calls the rotate endpoint and invalidates the old sticker. Use the modal's `Print` / `Download QR card` right after and replace the sticker.
6. **Login demo box and "port 5000" error text** are old and do not match live accounts or the Docker port 2010.
7. **Unused legacy pages not reachable from the app:** `Register.jsx` (self sign-up form; its role values `dispatcher`, `paramedic`, `admin` do not match backend roles), `Ambulances.jsx`, and `AddAmbulance.jsx` (use old field names `registrationNumber`, `vehicleType`, `status`, `location`, `imageUrl`, `qrCode`). They are not wired into the routes in `App.jsx`; use `/admin/ambulances` and `/admin/users` instead.
