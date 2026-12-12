import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { migrations } from "./schema.js";
import { seedIfEmpty } from "./seed.js";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "..", "..", "..", "data");

export function migrate(target: DatabaseSync): void {
  target.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id          INTEGER PRIMARY KEY,
      label       TEXT NOT NULL,
      applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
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

let cachedDb: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (cachedDb) return cachedDb;
  const dbPath = process.env.CLAIMDESK_DB_PATH ? process.env.CLAIMDESK_DB_PATH : join(dataDir, "claimora.db");
  mkdirSync(dirname(dbPath), { recursive: true });
  const instance = new DatabaseSync(dbPath);
  instance.exec("PRAGMA busy_timeout = 5000;");
  instance.exec("PRAGMA journal_mode = WAL;");
  instance.exec("PRAGMA foreign_keys = ON;");
  migrate(instance);
  seedIfEmpty(instance);
  cachedDb = instance;
  return instance;
}
