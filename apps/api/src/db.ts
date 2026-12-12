import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { migrations } from "./schema.js";
import { seedIfEmpty } from "./seed.js";

const here = dirname(fileURLToPath(import.meta.url));

// Persistent store lives in <repo>/data — gitignored, survives restarts.
const dataDir = join(here, "..", "..", "..", "data");
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(join(dataDir, "claimora.db"));

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

// Migrations ledger (Level 1 infrastructure table).
db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id          INTEGER PRIMARY KEY,
    label       TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export function migrate(target: DatabaseSync = db): void {
  const applied = new Set(
    (target.prepare("SELECT id FROM schema_migrations").all() as { id: number }[]).map(
      (row) => row.id,
    ),
  );
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    target.exec("BEGIN;");
    try {
      target.exec(migration.sql);
      target
        .prepare("INSERT INTO schema_migrations (id, label) VALUES (?, ?)")
        .run(migration.id, migration.label);
      target.exec("COMMIT;");
    } catch (error) {
      target.exec("ROLLBACK;");
      throw error;
    }
  }
}

migrate();
seedIfEmpty(db);
