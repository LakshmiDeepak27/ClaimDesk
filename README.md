# Claimora — ClaimDesk Level 1 & Level 2

Deterministic motor insurance claims filing, evidence inspection, and automated triage platform.

Built as an npm-workspaces monorepo with two independent React + TypeScript frontends backed by a single Express + SQLite REST API.

## Run it (2 commands)

```bash
npm install
npm run dev
```

| App / Service | Purpose | Local URL |
| --- | --- | --- |
| Customer portal (`apps/customer-portal`) | Mobile-first filing wizard, multilingual voice/text input, 3D+2D damage selector, payout & NCB decisions, evidence uploads, and tracking | `http://localhost:5173` |
| Claims officer console (`apps/adjuster-console`) | Desktop three-panel operations inbox, automation rule trace & payout audit, photo/PDF evidence validation, notes, and SLA evaluation | `http://localhost:5174` |
| Backend API + SQLite (`apps/api`) | Shared REST API, deterministic Level 2 engine, background SLA scheduler, `data/claimora.db`, and local evidence store `data/evidence/` | `http://localhost:4000` |

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Starts backend (`:4000`), customer portal (`:5173`), and officer console (`:5174`) concurrently |
| `npm test --workspace=@claimora/api` | Compiles API TypeScript and executes all 11 backend & Level 2 boundary test suites (`node --test`) |
| `npm run typecheck` | Runs `tsc --noEmit` across all 3 workspaces |
| `npm run build` | Typechecks and builds production bundles for all 3 workspaces |
| `python data/student-kit-review/2-student-kit/check_practice.py http://localhost:4000` | Runs the official Level 2 evaluator against live `:4000` (`7/7` practice claims + `run-sla`) |

## Technology Stack

- **Backend**: Node.js, Express 5, TypeScript, built-in `node:sqlite` (WAL mode, versioned migrations `v1–v9`).
- **Frontends**: React 19, TypeScript, Vite 8, `@google/model-viewer` + Three.js GLB viewer paired with an orthographic 2D SVG damage panel selector.
- **Storage**: `data/claimora.db` (auto-created and seeded idempotently from `seed/*.json`) and `data/evidence/` for uploaded photos and PDF/image documents.

## Architecture

```mermaid
flowchart LR
  C["Customer Portal (:5173)"] -->|/api proxy| API["Express API (:4000)"]
  O["Claims Officer Console (:5174)"] -->|/api proxy| API
  API --> TE["Deterministic Rules Engine (triage.ts)"]
  API --> SLA["SLA Processor (S1/S2/S3 + Mutex)"]
  SLA --> API
  API --> DB[("SQLite: data/claimora.db")]
  API --> EV["Uploaded Evidence: data/evidence/"]
```
| App | Hosted URL |
|---|---|
| Customer Portal | [Open Customer Portal](https://obscure-space-fortnight-r4r6495p5ppxhp4g-5173.app.github.dev) |
| Claims Officer Console | [Open Claims Officer Console](https://obscure-space-fortnight-r4r6495p5ppxhp4g-5174.app.github.dev) |
## Rules Engine Organization (`apps/api/src/triage.ts`)

1. **Document Checker (`B1`)**: Computes required and missing document tags per claim type (`accident`: `RC`, `DRIVING_LICENCE`, `REPAIR_ESTIMATE`, `PHOTOS`; `theft`: `RC`, `DRIVING_LICENCE`, `FIR`, `BOTH_KEYS`; `flood` / `glass`: `RC`, `PHOTOS`, `REPAIR_ESTIMATE`). Customer damage photo uploads count toward `PHOTOS`.
2. **Age & Depreciation Calculator (`Part A`)**:
   - Calculates full completed months between `vehicle_first_reg_date` and `incident_date` (month counts only once the day-of-month has been reached).
   - Metal scale: `0–6m: 0%`, `7–12m: 5%`, `13–24m: 10%`, `25–36m: 15%`, `37–48m: 25%`, `49–60m: 35%`, `>60m: 40%`.
   - Part rates: `plastic` / `rubber` `50%`, `fibreglass` `30%`, `paint` `25%`, `glass` / `labour` `0%`.
   - Zero-Depreciation add-on applies for up to 2 prior approved claims (`FAST_TRACK_APPROVED`, `APPROVED`, `SETTLED`) within the active policy year, excluding the current claim itself.
   - Deducts ₹1,000 compulsory deductible and clamps payout to `[0, IDV]`, rounded to nearest rupee. Theft calculates `IDV - 1000`. Inactive policies and exclusions produce `₹0`.
3. **Risk Flag Engine (`B2`)**: Evaluates `EARLY_CLAIM` (`<15` days from `start_date`), `LATE_INTIMATION` (`>7` days from `incident_date`), `DUPLICATE_SUSPECTED` (non-`REJECTED`, non-`AUTO_CLOSED` claim on same policy within `±3` days), `TOTAL_LOSS_CANDIDATE` (non-theft gross estimate strictly `> 75%` of IDV), `HIGH_VALUE` (estimated payout strictly `> ₹1,00,000`), `ZERO_DEP_EXHAUSTED`, plus `POLICY_INACTIVE`, `EXCLUSION`, and `NCB_ADVISORY`. Every flag persists plain-English `flag_details` with supporting evidence.
4. **Automatic Triage (`B3`, `R1–R8`)**: Evaluates rules `R1–R8` in strict first-match-wins order, persisting `triage_rule`, `triage_reason`, full `R1–R8` `decision_trace`, and `evaluated_at` immutably on claim creation without overwriting historical seed claims or masking human decisions.

## Notification & SLA Architecture (`B4–B5`)

- **Notification Outbox (`notification_outbox`)**: Persists structured `SENT` events (`ACK`, `DOCS_MISSING`, `APPROVED`, `NCB_ADVISORY`, `REMINDER`, `AUTO_CLOSED`, `SLA_BREACH`). Automated `REJECT_RECOMMENDED` claims never generate automatic customer rejection messages and are masked as `MANUAL_REVIEW` on customer tracking until officer confirmation.
- **SLA Processor (`runSlaJob`)**:
  - `S1` (`DOCS_PENDING`, `reminders_sent < 3`, `>= 72h` since `last_reminder_at` or `status_updated_at`): sends `REMINDER`, increments `reminders_sent`, updates `last_reminder_at`.
  - `S2` (`DOCS_PENDING`, `reminders_sent >= 3`, `>= 15 days` since `status_updated_at`): transitions to `AUTO_CLOSED` + `AUTO_CLOSED` notification + audit log.
  - `S3` (`MANUAL_REVIEW` or `SENIOR_REVIEW`, `> 48h` since `status_updated_at`): emits `SLA_BREACH` to `ops_lead` once per review cycle (`created_at >= status_updated_at`).
  - Guarded by an in-process re-entrancy mutex (`slaJobRunning`), executed both by the background server interval (`CLAIMDESK_SLA_INTERVAL_MS`, default 15 minutes) and on-demand via `POST /api/admin/run-sla`.

## API Documentation

Base URL: `http://localhost:4000`

### `GET /api/health`
Returns service status and SQLite connectivity (`200`).

### `GET /api/policies/lookup?policy_no=MP-1006&reg_no=KA-03-LM-4321`
Verifies policy ownership against normalized vehicle registration (case-insensitive, ignoring hyphens/spaces).

### `GET /api/garages`
Lists seeded repair garages with `network` cashless indicator.

### `POST /api/claims`
Atomically creates a claim, executes the Level 2 rules engine (`B1–B4`, `Part A`), persists intake `decision_trace` and `flag_details`, writes outbox notifications, status history, and audit log.

**Request:**
```json
{
  "policy_no": "MP-1006",
  "claim_type": "accident",
  "incident_date": "2026-12-10",
  "description": "Rear bumper scratched at parking gate.",
  "garage_id": "G-01",
  "declarations": {
    "driver_had_valid_licence": true,
    "alcohol_involved": false,
    "commercial_use": false,
    "cause": "collision"
  },
  "documents_submitted": ["RC", "DRIVING_LICENCE", "REPAIR_ESTIMATE", "PHOTOS"],
  "estimate": [{ "item": "Rear bumper", "part_type": "plastic", "amount_inr": 4500 }]
}
```
**Response (`201`):** Returns `claim_id`, `status`, `flags`, `estimated_payable_inr`, `missing_documents`, `notifications`, `triage_rule`, `triage_reason`, `status_updated_at`, plus child arrays.

### `GET /api/claims?search=&status=&type=&policy_no=&garage_id=&flag=&network=&sla_risk=&sort=urgency&limit=100&offset=0`
*Officer header (`X-ClaimDesk-Role: officer`) required.* Returns paginated queue rows with `flags`, `age_days`, `hours_in_status`, `sla_breached`, and `status_counts` (including `ALL`, per-status counts, `SLA_BREACH`, and `FLAGGED`). Supports sorting by `urgency`, `age_desc`, `payout_desc`, `newest`, `oldest`, `reported_desc`, `reported_asc`, `status_updated_desc`, `status_updated_asc`.

### `GET /api/claims/:id`
*Officer header required.* Returns full claim record, `estimate_items`, sanitized `documents`, verified `photos`, `history`, `notes`, `audit_trail`, `triage` (immutable intake trace when filed under Level 2, or explicitly marked `is_seeded_historical: true` with `decision_trace: null` for seed claims), `live_payout`, `sla`, and `notifications`.

### `GET /api/claims/:id/customer?policy_no=...&reg_no=...`
Returns verified customer tracking payload excluding internal officer notes, ops SLA alerts, and unconfirmed `REJECT_RECOMMENDED` state. Includes `payout_summary` (`gross_estimate_inr`, `depreciation_total_inr`, `deductible_inr`, `estimated_payable_inr`, `ncb_at_stake_inr`, `zero_dep_applied`, `prior_approved_claims`, `breakdown`) and customer `notifications`.

### `POST /api/claims/:id/customer/ncb-decision`
Customer action (`{ policy_no, reg_no, decision: "proceed" | "withdraw" }`) on `CUSTOMER_CONFIRMATION_PENDING` claims; transitions to `MANUAL_REVIEW` or `AUTO_CLOSED` with audit log.

### `POST /api/claims/:id/photos` & `POST /api/claims/:id/customer/documents/upload`
Accepts verified image uploads (JPEG/PNG/WebP up to 8 MB) and document uploads (PDF/JPEG/PNG/WebP up to 8 MB, magic-byte checked) stored outside web roots in `data/evidence/`. Completing all missing documents on a `DOCS_PENDING` claim re-queues it to `MANUAL_REVIEW` for officer inspection without automatic duplicate approval.

### `PATCH /api/claims/:id/status`, `POST /api/claims/:id/notes`, `POST /api/claims/:id/evidence/request`, `PATCH /api/claims/:id/photos/:photoId/validation`, `PATCH /api/claims/:id/documents/:docId/validation`, `POST/PATCH/DELETE /api/claims/:id/estimate`
*Officer header required.* Every mutation writes both human-readable history (`claim_status_history`) and structured `audit_log` entries.

### `POST /api/admin/run-sla`
Executes `runSlaJob(db, req.body?.now)` deterministically and returns `{ now, actions: [{ claim_id, action }] }`.

### `POST /api/admin/reset`
Transactionally drops, recreates, and re-seeds SQLite tables from `seed/*.json`, clearing generated claims, outbox rows, notifications, and uploaded evidence files.

## Verified Test Results

- `npm run typecheck`: `0` errors across `@claimora/api`, `@claimora/customer-portal`, and `@claimora/adjuster-console`.
- `npm run build`: All 3 workspace builds succeeded cleanly.
- `npm test --workspace=@claimora/api`: **`11/11` subtests passed (`0` failed)** covering Level 1 CRUD/persistence/uploads/permissions + Level 2 deprecation buckets, completed-month boundaries, zero-dep 0/1/2/3 prior approvals, inclusive dates, all exclusions, IDV/deductible caps, theft payout, exact `14/15d` early, `7/8d` late, `3/4d` duplicate, `75%` IDV, `₹100k`/`₹25k`/NCB equality boundaries, `R1–R8` precedence, SLA `72h`/`15d`/`48h` idempotency, doc-upload requeue, and seed reset.
- Official evaluator (`check_practice.py http://localhost:4000`): **`7/7` practice claims `PASS`**, plus `run-sla` action execution verified.

## Known Assumptions & Limitations

1. **SLA Breach Deduplication (`S3`)**: A single `SLA_BREACH` notification is generated per review cycle (`notification_outbox.created_at >= claims.status_updated_at`), preventing duplicate alerts across repeated scheduler ticks while still firing again if a claim later re-enters review and stalls past 48h.
2. **Historical Seed Claims**: `seed/seed_claims.json` records do not carry synthetic Level 2 `decision_trace` timestamps; the officer `Automation` tab labels them as seeded historical records while still displaying live rule evaluation preview separately.
3. **Document Completion Re-Review**: Uploading all missing documents on a `DOCS_PENDING` claim moves it to `MANUAL_REVIEW` rather than auto-approving (`FAST_TRACK_APPROVED`), ensuring officers inspect uploaded evidence before approval.
4. **Evaluation Route Compatibility vs Officer Header**: Official Part C endpoints (`POST /api/claims`, `POST /api/admin/reset`, `POST /api/admin/run-sla`) preserve the local judge JSON contract without interactive login blockers; officer endpoints enforce `X-ClaimDesk-Role: officer` and customer endpoints validate `policy_no` + `reg_no` ownership.
5. **Multilingual Translation**: Voice transcription requires an authorized browser microphone & speech service; server-side translation stays disabled unless `CLAIMDESK_TRANSLATION_APPROVED=true` and credentials are configured, while raw non-English customer text always saves losslessly.
