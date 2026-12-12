import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const here = dirname(fileURLToPath(import.meta.url));

// Persistent store lives in <repo>/data — gitignored, survives restarts.
const dataDir = join(here, "..", "..", "..", "data");
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(join(dataDir, "claimora.db"));

db.exec("PRAGMA journal_mode = WAL;");

// Infrastructure-only table: proves DDL + persistence work at Level 1.
// Real schema migrations arrive with the first business entities.
db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id          INTEGER PRIMARY KEY,
    label       TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
