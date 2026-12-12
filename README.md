# Claimora

Motor insurance claims management platform — Level 1 foundation.

npm-workspaces monorepo: two independent web frontends talking to one shared
backend with persistent storage.

## Structure

```
apps/
  api/                 shared backend — Express 5 + TypeScript, SQLite via node:sqlite
  customer-portal/     customer-facing frontend — React + Vite + TypeScript (port 5173)
  adjuster-console/    staff/adjuster frontend — React + Vite + TypeScript (port 5174)
data/                  SQLite database files (gitignored, auto-created on first run)
```

## Getting started

```
npm install      # installs all workspace dependencies from the repo root
npm run dev      # API on :4000 + both frontends on :5173 / :5174
```

## Scripts

| Command                 | Purpose                                            |
| ----------------------- | -------------------------------------------------- |
| `npm run dev`           | start API + both frontends concurrently            |
| `npm run dev:api`       | backend only (http://localhost:4000)               |
| `npm run dev:customer`  | customer portal only (http://localhost:5173)       |
| `npm run dev:adjuster`  | adjuster console only (http://localhost:5174)      |
| `npm run typecheck`     | `tsc --noEmit` across all workspaces               |
| `npm run build`         | typecheck + production build of every workspace    |

## Architecture

```mermaid
flowchart LR
  C[Customer portal :5173] -->|/api| API[Express API :4000]
  O[Adjuster console :5174] -->|/api| API
  API --> DB[(SQLite: data/claimora.db)]
  API --> E[Local evidence files: data/evidence]
```

Both frontends use the same API and database. The Vite development servers
proxy `/api` requests to `http://localhost:4000`.

## API surface (Level 1)

All bodies and responses are JSON except raw photo uploads. Error responses
use `{ "error": "..." }`.

| Method and path | Request | Response |
| --- | --- | --- |
| `GET /api/health` | — | API and SQLite status |
| `GET /api/policies/lookup?policy_no=…&reg_no=…` | — | `{ policy }`; verifies the policy number and vehicle registration |
| `GET /api/garages` | — | `{ garages: [...] }` |
| `POST /api/claims` | Policy number, claim type, incident date, description, declarations; documents and estimate are optional | `201 { claim_id, status, ... }` |
| `GET /api/claims/:id` | — | Ops detail: claim, policy and vehicle, garage, documents, photos, estimate, history and internal notes |
| `GET /api/claims?search=…&status=…&type=…&sort=newest\|oldest` | — | `{ claims, count }` |
| `GET /api/claims/:id/customer?policy_no=…&reg_no=…` | — | Verified customer view with status history, missing documents, evidence and estimate; excludes internal notes and rejection recommendations |
| `POST /api/claims/:id/photos?policy_no=…&reg_no=…` | Raw `image/jpeg`, `image/png` or `image/webp` body, up to 8 MB | `201 { photo }` |
| `GET /api/claims/:id/evidence/:photoId?policy_no=…&reg_no=…` | — | Image bytes after policy verification |
| `POST /api/claims/:id/customer/documents` | `{ policy_no, reg_no, documents: ["RC"] }` | `201 { documents, recorded_at }` |
| `POST /api/claims/:id/customer/estimate` | `{ policy_no, reg_no, estimate: [{ item, part_type, amount_inr }] }` | `201 { estimate_items, recorded_at }` |
| `PATCH /api/claims/:id/status` | `{ status, note? }` | Updated claim status; writes history and audit log atomically |
| `POST /api/claims/:id/notes` | `{ note }` | `201 { id, note, visibility: "internal", created_at }` |
| `POST /api/admin/reset` | `{}` | Recreates the supplied seed state and removes uploaded evidence files |

Customer evidence endpoints require the claim reference plus the matching
policy number and vehicle registration. Officer endpoints are intended for
the local buildathon workspace; this prototype has no sign-in or role system.

## Persistence

SQLite database at `data/claimora.db` (WAL mode) using Node's built-in
`node:sqlite` driver — no native module compilation required. Node 22 prints a
one-line `ExperimentalWarning` for `node:sqlite` at startup; this is harmless
and can be revisited when the data layer is hardened in a later level.
