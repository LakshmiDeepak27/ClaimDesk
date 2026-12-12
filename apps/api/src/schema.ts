// Versioned schema migrations. Applied by migrate() in db.ts, recorded in
// schema_migrations. Each migration must be idempotent (IF NOT EXISTS) so the
// transactional reset can replay the latest DDL after dropping tables.

export interface Migration {
  id: number;
  label: string;
  sql: string;
}

export const CLAIM_STATUSES = [
  "SUBMITTED", // Level 1: initial status for newly filed claims (not in seed)
  "DOCS_PENDING",
  "MANUAL_REVIEW",
  "SENIOR_REVIEW",
  "FAST_TRACK_APPROVED",
  "APPROVED",
  "REJECT_RECOMMENDED",
  "CUSTOMER_CONFIRMATION_PENDING",
  "SETTLED",
  "REJECTED",
  "AUTO_CLOSED",
] as const;

export const PART_TYPES = [
  "plastic",
  "metal",
  "paint",
  "labour",
  "glass",
  "rubber",
  "fibreglass",
  "total",
] as const;

export const DOC_TYPES = [
  "RC",
  "DRIVING_LICENCE",
  "REPAIR_ESTIMATE",
  "PHOTOS",
  "FIR",
  "BOTH_KEYS",
] as const;

export const migrations: Migration[] = [
  {
    id: 1,
    label: "core schema: policies, garages, claims and child tables",
    sql: `
      CREATE TABLE IF NOT EXISTS policies (
        policy_no            TEXT PRIMARY KEY,
        holder_first_name    TEXT NOT NULL,
        city                 TEXT NOT NULL,
        vehicle_make_model   TEXT NOT NULL,
        vehicle_reg_no       TEXT NOT NULL,
        vehicle_first_reg_date TEXT NOT NULL,
        idv_inr              INTEGER NOT NULL CHECK (idv_inr > 0),
        start_date           TEXT NOT NULL,
        end_date             TEXT NOT NULL,
        zero_dep_addon       INTEGER NOT NULL CHECK (zero_dep_addon IN (0,1)),
        ncb_percent          INTEGER NOT NULL CHECK (ncb_percent BETWEEN 0 AND 100),
        base_od_premium_inr  INTEGER NOT NULL CHECK (base_od_premium_inr >= 0)
      );

      CREATE TABLE IF NOT EXISTS garages (
        garage_id  TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        city       TEXT NOT NULL,
        network    INTEGER NOT NULL CHECK (network IN (0,1))
      );

      CREATE TABLE IF NOT EXISTS claims (
        claim_id     TEXT PRIMARY KEY,
        policy_no    TEXT NOT NULL REFERENCES policies(policy_no),
        garage_id    TEXT REFERENCES garages(garage_id),
        claim_type   TEXT NOT NULL CHECK (claim_type IN ('accident','glass','flood','theft')),
        incident_date TEXT NOT NULL,
        reported_at  TEXT NOT NULL,
        description  TEXT NOT NULL,
        driver_had_valid_licence INTEGER NOT NULL CHECK (driver_had_valid_licence IN (0,1)),
        alcohol_involved         INTEGER NOT NULL CHECK (alcohol_involved IN (0,1)),
        commercial_use           INTEGER NOT NULL CHECK (commercial_use IN (0,1)),
        cause        TEXT NOT NULL,
        status       TEXT NOT NULL CHECK (status IN (${CLAIM_STATUSES.map((s) => `'${s}'`).join(",")})),
        status_updated_at TEXT NOT NULL,
        reminders_sent INTEGER NOT NULL DEFAULT 0 CHECK (reminders_sent >= 0),
        last_reminder_at TEXT,
        approved_amount_inr INTEGER CHECK (approved_amount_inr IS NULL OR approved_amount_inr >= 0),
        created_at   TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_claims_policy ON claims(policy_no);
      CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status);

      CREATE TABLE IF NOT EXISTS claim_estimate_items (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id   TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        item       TEXT NOT NULL,
        part_type  TEXT NOT NULL CHECK (part_type IN (${PART_TYPES.map((t) => `'${t}'`).join(",")})),
        amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
        UNIQUE (claim_id, item, part_type, amount_inr)
      );

      -- Actual uploaded damage-photo metadata (binary files live on disk).
      -- Seeded 'PHOTOS' document tags are claim_documents rows, not photos.
      CREATE TABLE IF NOT EXISTS claim_photos (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id    TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        file_name   TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        mime_type   TEXT NOT NULL,
        size_bytes  INTEGER NOT NULL CHECK (size_bytes >= 0),
        uploaded_at TEXT NOT NULL,
        UNIQUE (claim_id, stored_path)
      );

      -- Document records; seed rows are type tags with null file metadata,
      -- real uploads fill file_name/stored_path/mime_type/size_bytes.
      CREATE TABLE IF NOT EXISTS claim_documents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id    TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        doc_type    TEXT NOT NULL CHECK (doc_type IN (${DOC_TYPES.map((t) => `'${t}'`).join(",")})),
        file_name   TEXT,
        stored_path TEXT,
        mime_type   TEXT,
        size_bytes  INTEGER,
        uploaded_at TEXT,
        UNIQUE (claim_id, doc_type)
      );

      CREATE TABLE IF NOT EXISTS claim_status_history (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id    TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        from_status TEXT,
        to_status   TEXT NOT NULL,
        actor       TEXT NOT NULL,
        note        TEXT,
        changed_at  TEXT NOT NULL,
        UNIQUE (claim_id, to_status, actor, changed_at)
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type  TEXT NOT NULL,
        entity_id    TEXT NOT NULL,
        action       TEXT NOT NULL,
        actor        TEXT NOT NULL,
        payload_json TEXT,
        at           TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
    `,
  },
];
