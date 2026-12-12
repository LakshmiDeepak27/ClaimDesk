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

## API surface (Level 1)

- `GET /api/health` — liveness probe + SQLite connectivity check

Frontends reach the API through the Vite dev proxy (`/api` →
`http://localhost:4000`), so no CORS configuration is needed during
development. CORS is enabled on the API for non-proxied consumers.

## Persistence

SQLite database at `data/claimora.db` (WAL mode) using Node's built-in
`node:sqlite` driver — no native module compilation required. Node 22 prints a
one-line `ExperimentalWarning` for `node:sqlite` at startup; this is harmless
and can be revisited when the data layer is hardened in a later level.
