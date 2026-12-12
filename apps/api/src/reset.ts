// Transactional reset: drops business tables, replays DDL and re-seeds — all
// inside a single transaction against the live database file. No file deletion;
// WAL/connections stay valid. Seed sources are read-only, so reset is lossless.

import type { DatabaseSync } from "node:sqlite";
import { migrations } from "./schema.js";
import { seedAll, type SeedCounts } from "./seed.js";

const BUSINESS_TABLES = [
  "audit_log",
  "claim_status_history",
  "claim_documents",
  "claim_photos",
  "claim_estimate_items",
  "claims",
  "garages",
  "policies",
] as const;

export function resetDatabase(db: DatabaseSync): SeedCounts {
  // PRAGMA foreign_keys cannot change inside a transaction.
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN;");
  try {
    for (const table of BUSINESS_TABLES) {
      db.exec(`DROP TABLE IF EXISTS ${table};`);
    }
    for (const migration of migrations) {
      db.exec(migration.sql);
    }
    const counts = seedAll(db);
    db.exec("COMMIT;");
    return counts;
  } catch (error) {
    db.exec("ROLLBACK;");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}
