# Claimora

Motor insurance claims management platform — Level 1 foundation.

npm-workspaces monorepo: two independent web frontends talking to one shared backend with persistent SQLite storage.

## Run it (2 commands)

```bash
npm install
npm run dev
```

| Part | Purpose | Port |
| --- | --- | --- |
| Customer portal | Policyholder claim filing & tracking (`apps/customer-portal`) | `http://localhost:5173` |
| Adjuster console | Ops queue, claim review, status & notes (`apps/adjuster-console`) | `http://localhost:5174` |
| Backend API + SQLite | Shared REST API + `data/claimora.db` (`apps/api`) | `http://localhost:4000` |

### Additional scripts

| Command | Purpose |
| --- | --- |
| `npm test` | Build and run the `@claimora/api` integration test suite (`node --test`) |
| `npm run typecheck` | Run `tsc --noEmit` across all workspaces |
| `npm run build` | Typecheck and build every workspace |

## Architecture

```mermaid
flowchart LR
  C["Customer portal (:5173)"] -->|/api proxy| API["Express API (:4000)"]
  O["Adjuster console (:5174)"] -->|/api proxy| API
  API --> DB[("SQLite: data/claimora.db")]
  API --> E["Damage photos: data/evidence/"]
```

## API documentation

Base URL: `http://localhost:4000`

All JSON endpoints accept and return `application/json`. Error responses return `{ "error": "..." }`.

### `GET /api/health`
- **What it does:** Checks API liveness and SQLite connectivity.
- **Response (`200`):** `{"status":"ok","service":"claimora-api","database":"connected","timestamp":"..."}`

### `GET /api/policies/lookup?policy_no=MP-1006&reg_no=KA-03-LM-4321`
- **What it does:** Verifies policy number and vehicle registration (case-insensitive; ignores hyphens/spaces in registration).
- **Response (`200`):** `{"policy":{"policy_no":"MP-1006","holder_first_name":"Neha","vehicle_make_model":"Maruti Baleno","vehicle_reg_no":"KA-03-LM-4321","idv_inr":380000,"zero_dep_addon":false,"ncb_percent":50}}`

### `GET /api/garages`
- **What it does:** Lists repair garages and whether each is in the cashless network.
- **Response (`200`):** `{"garages":[{"garage_id":"G-01","name":"Silk Board Motors","city":"Bengaluru","network":true}]}`

### `POST /api/claims`
- **What it does:** Files a new motor claim atomically with declarations, optional garage, optional documents, optional estimate lines, initial history, and an `audit_log` entry.
- **Request body:**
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
  "documents_submitted": ["RC"],
  "estimate": [{ "item": "Rear bumper", "part_type": "plastic", "amount_inr": 4500 }]
}
```
- **Response (`201`):** `{"claim_id":"CL-0117","status":"SUBMITTED","status_updated_at":"2026-12-12T13:45:00","policy_no":"MP-1006","garage_id":"G-01","documents_submitted":["RC"],"estimate":[...]}`

### `GET /api/claims?search=&status=&type=&policy_no=&garage_id=&sort=newest&limit=100&offset=0`
- **What it does:** Lists claims for the ops queue with search, filters, sorting (`newest`, `oldest`, `reported_desc`, `reported_asc`, `status_updated_desc`, `status_updated_asc`), and pagination.
- **Response (`200`):** `{"claims":[...],"count":13,"total":13,"limit":100,"offset":0}`

### `GET /api/claims/:id`
- **What it does:** Returns full ops claim detail (policy, vehicle, garage, estimate items, documents, photos, status history, `claim_notes`, and `audit_trail`).
- **Response (`200`):** `{"claim":{...},"estimate_items":[...],"documents":[...],"photos":[...],"history":[...],"notes":[...],"audit_trail":[...]}`

### `GET /api/claims/:id/customer?policy_no=MP-1006&reg_no=KA-03-LM-4321`
- **What it does:** Verified customer tracking view (excludes internal notes and internal `REJECT_RECOMMENDED` state).
- **Response (`200`):** `{"claim":{...},"history":[...],"documents":[...],"photos":[...],"estimate_items":[...],"missing_documents":["DRIVING_LICENCE"]}`

### `POST /api/claims/:id/photos?policy_no=MP-1006&reg_no=KA-03-LM-4321`
- **What it does:** Uploads a JPEG, PNG, or WebP damage photo (raw image body or `multipart/form-data`, up to 8 MB, magic-byte verified) to `data/evidence/` and marks `PHOTOS` present.
- **Response (`201`):** `{"photo":{"id":1,"file_name":"damage-photo.png","mime_type":"image/png","size_bytes":69,"uploaded_at":"...","url":"/api/claims/CL-0117/evidence/1"}}`

### `GET /api/claims/:id/evidence/:photoId?policy_no=...&reg_no=...`
- **What it does:** Streams uploaded damage-photo bytes after matching policy and vehicle verification. The ops detail uses this same verified evidence URL.

### `POST /api/claims/:id/customer/documents` & `POST /api/claims/:id/customer/estimate`
- **What it does:** Lets verified customers record missing supporting documents (`{ policy_no, reg_no, documents }`) or add estimate lines (`{ policy_no, reg_no, estimate }`).

### `PATCH /api/claims/:id/status`
- **What it does:** Updates claim status atomically and writes both `claim_status_history` and `audit_log`.
- **Request body:** `{"status":"APPROVED","note":"Verified garage estimate"}`
- **Response (`200`):** `{"claim_id":"CL-0117","status":"APPROVED","status_updated_at":"2026-12-12T13:50:00"}`

### `POST /api/claims/:id/notes`
- **What it does:** Adds an internal officer note (`visibility: "internal"`) or customer-visible message (`visibility: "customer"`) in `claim_notes` and `audit_log`.
- **Request body:** `{"note":"Confirmed repair slot with Silk Board Motors","visibility":"internal","author":"officer"}`
- **Response (`201`):** `{"id":1,"claim_id":"CL-0117","note":"Confirmed repair slot with Silk Board Motors","author":"officer","visibility":"internal","created_at":"..."}`

### `POST /api/claims/:id/estimate`, `PATCH /api/claims/:id/estimate/:itemId`, `DELETE /api/claims/:id/estimate/:itemId`
- **What it does:** Lets officers add, update, or remove repair estimate line items with full `audit_log` tracking.

### `POST /api/translate` & `POST /api/claims/:id/translate`
- **What it does:** Translates non-English statements to English via the server-side PO-authorized provider (requires `CLAIMDESK_TRANSLATION_APPROVED=true` and a provider key; disabled unless explicitly approved).
- **Request body:** `{"force":true}` (optional)
- **Response (`200`):** `{"claim_id":"CL-0117","source_language":"hi","english_translation":"...","translation_status":"COMPLETED","cached":false}`

### `POST /api/admin/reset`
- **What it does:** Resets the SQLite database to the exact seed state (`seed/*.json`) inside a transaction and deletes uploaded evidence files.
- **Request body:** `{}`
- **Response (`200`):** `{"status":"ok","reset":true,"counts":{"policies":12,"garages":11,"claims":13,"estimate_items":36,"documents":39,"status_history":13,"photos":0},"timestamp":"..."}`
