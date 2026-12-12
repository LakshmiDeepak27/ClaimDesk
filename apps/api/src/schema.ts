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

export const EVIDENCE_VALIDATION_STATES = [
  "pending",
  "valid",
  "unclear",
  "duplicate",
  "irrelevant",
  "needs_reupload",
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
        changed_at  TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_history_seed
        ON claim_status_history(claim_id, actor) WHERE actor = 'seed';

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
  {
    id: 2,
    label: "allow multiple same-second status history entries per claim",
    sql: `
      CREATE TABLE IF NOT EXISTS claim_status_history_v2 (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id    TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        from_status TEXT,
        to_status   TEXT NOT NULL,
        actor       TEXT NOT NULL,
        note        TEXT,
        changed_at  TEXT NOT NULL
      );
      INSERT INTO claim_status_history_v2 (id, claim_id, from_status, to_status, actor, note, changed_at)
      SELECT id, claim_id, from_status, to_status, actor, note, changed_at FROM claim_status_history;
      DROP TABLE claim_status_history;
      ALTER TABLE claim_status_history_v2 RENAME TO claim_status_history;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_history_seed
        ON claim_status_history(claim_id, actor) WHERE actor = 'seed';
    `,
  },
  {
    id: 3,
    label: "add claim_notes table and backfill internal notes",
    sql: `
      CREATE TABLE IF NOT EXISTS claim_notes (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id   TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        note       TEXT NOT NULL,
        author     TEXT NOT NULL DEFAULT 'officer',
        visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','customer')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_claim_notes_claim ON claim_notes(claim_id);

      INSERT INTO claim_notes (claim_id, note, author, visibility, created_at)
      SELECT entity_id, json_extract(payload_json, '$.note'), actor, 'internal', at
      FROM audit_log
      WHERE entity_type = 'claim'
        AND action = 'internal_note'
        AND json_extract(payload_json, '$.note') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM claim_notes cn
          WHERE cn.claim_id = audit_log.entity_id
            AND cn.created_at = audit_log.at
            AND cn.note = json_extract(audit_log.payload_json, '$.note')
        );
    `,
  },
  {
    id: 4,
    label: "add multilingual source/translation fields and translation_cache",
    sql: `
      ALTER TABLE claims ADD COLUMN source_language TEXT NOT NULL DEFAULT 'en';
      ALTER TABLE claims ADD COLUMN original_description TEXT;
      ALTER TABLE claims ADD COLUMN english_translation TEXT;
      ALTER TABLE claims ADD COLUMN translation_status TEXT NOT NULL DEFAULT 'NOT_NEEDED';
      ALTER TABLE claims ADD COLUMN translation_error TEXT;
      ALTER TABLE claims ADD COLUMN translated_at TEXT;
      ALTER TABLE claims ADD COLUMN translation_provider TEXT;
      ALTER TABLE claims ADD COLUMN damaged_areas_json TEXT;

      UPDATE claims
      SET original_description = description,
          english_translation = description,
          translation_status = 'NOT_NEEDED'
      WHERE original_description IS NULL;

      CREATE TABLE IF NOT EXISTS translation_cache (
        source_hash     TEXT PRIMARY KEY,
        source_language TEXT NOT NULL CHECK (source_language IN ('en','hi','te','kn')),
        source_text     TEXT NOT NULL,
        english_text    TEXT NOT NULL,
        provider        TEXT NOT NULL,
        created_at      TEXT NOT NULL
      );
    `,
  },
  {
    id: 5,
    label: "add customer_message history column and support any-language cache keys",
    sql: `
      ALTER TABLE claim_status_history ADD COLUMN customer_message TEXT;

      CREATE TABLE IF NOT EXISTS translation_cache_new (
        source_hash     TEXT PRIMARY KEY,
        source_language TEXT NOT NULL,
        source_text     TEXT NOT NULL,
        english_text    TEXT NOT NULL,
        provider        TEXT NOT NULL,
        created_at      TEXT NOT NULL
      );
      INSERT OR IGNORE INTO translation_cache_new (source_hash, source_language, source_text, english_text, provider, created_at)
      SELECT source_hash, source_language, source_text, english_text, provider, created_at FROM translation_cache;
      DROP TABLE translation_cache;
      ALTER TABLE translation_cache_new RENAME TO translation_cache;
    `,
  },
  {
    id: 6,
    label: "add officer evidence validation metadata to claim_photos and claim_documents",
    sql: `
      ALTER TABLE claim_photos ADD COLUMN validation_status TEXT NOT NULL DEFAULT 'pending';
      ALTER TABLE claim_photos ADD COLUMN review_remark TEXT;
      ALTER TABLE claim_photos ADD COLUMN reviewed_at TEXT;
      ALTER TABLE claim_photos ADD COLUMN reviewed_by TEXT;

      ALTER TABLE claim_documents ADD COLUMN validation_status TEXT NOT NULL DEFAULT 'pending';
      ALTER TABLE claim_documents ADD COLUMN review_remark TEXT;
      ALTER TABLE claim_documents ADD COLUMN reviewed_at TEXT;
      ALTER TABLE claim_documents ADD COLUMN reviewed_by TEXT;
    `,
  },
  {
    id: 7,
    label: "add translation_jobs table, translation_warning column, and standardize translation states",
    sql: `
      ALTER TABLE claims ADD COLUMN translation_warning TEXT;

      UPDATE claims SET translation_status = 'SUCCESS' WHERE translation_status = 'COMPLETED';
      UPDATE claims SET translation_status = 'UNAVAILABLE' WHERE translation_status = 'UNCONFIGURED';

      CREATE TABLE IF NOT EXISTS translation_jobs (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id        TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        source_language TEXT NOT NULL,
        source_text     TEXT NOT NULL,
        status          TEXT NOT NULL CHECK (status IN ('NOT_NEEDED','PENDING','SUCCESS','FAILED','UNAVAILABLE')),
        attempts        INTEGER NOT NULL DEFAULT 0,
        error           TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        completed_at    TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_translation_jobs_claim ON translation_jobs(claim_id);
      CREATE INDEX IF NOT EXISTS idx_translation_jobs_status ON translation_jobs(status);
    `,
  },
  {
    id: 8,
    label: "add Level 2 triage, payout breakdown, and notification_outbox tables",
    sql: `
      ALTER TABLE claims ADD COLUMN triage_rule TEXT;
      ALTER TABLE claims ADD COLUMN triage_reason TEXT;
      ALTER TABLE claims ADD COLUMN flags_json TEXT;
      ALTER TABLE claims ADD COLUMN estimated_payable_inr INTEGER;
      ALTER TABLE claims ADD COLUMN ncb_at_stake_inr INTEGER;
      ALTER TABLE claims ADD COLUMN depreciation_breakdown_json TEXT;

      CREATE TABLE IF NOT EXISTS notification_outbox (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id     TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        recipient    TEXT NOT NULL CHECK (recipient IN ('customer','ops_lead')),
        template     TEXT NOT NULL,
        payload_json TEXT,
        status       TEXT NOT NULL DEFAULT 'SENT',
        created_at   TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_outbox_claim ON notification_outbox(claim_id);
    `,
  },
  {
    id: 9,
    label: "add structured decision trace, flag details, and payout metadata",
    sql: `
      ALTER TABLE claims ADD COLUMN flag_details_json TEXT;
      ALTER TABLE claims ADD COLUMN decision_trace_json TEXT;
      ALTER TABLE claims ADD COLUMN triage_evaluated_at TEXT;
      ALTER TABLE claims ADD COLUMN gross_estimate_inr INTEGER;
      ALTER TABLE claims ADD COLUMN depreciation_total_inr INTEGER;
      ALTER TABLE claims ADD COLUMN prior_approved_claims INTEGER;
      ALTER TABLE claims ADD COLUMN zero_dep_applied INTEGER;
    `,
  },
  {
    id: 10,
    label: "copilot investigations with persisted tool traces and officer decisions",
    sql: `
      CREATE TABLE IF NOT EXISTS copilot_investigations (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_id        TEXT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
        officer_id      TEXT NOT NULL,
        request_text    TEXT NOT NULL,
        status          TEXT NOT NULL CHECK (status IN ('completed','failed','accepted','edited','dismissed')),
        model           TEXT NOT NULL,
        recommendation_json TEXT,
        trace_json      TEXT NOT NULL,
        iterations      INTEGER NOT NULL DEFAULT 0,
        tool_calls      INTEGER NOT NULL DEFAULT 0,
        error           TEXT,
        created_at      TEXT NOT NULL,
        decided_at      TEXT,
        decision_note   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_copilot_claim ON copilot_investigations(claim_id);
    `,
  },
  {
    id: 11,
    label: "persist officer-edited copilot recommendations",
    sql: `ALTER TABLE copilot_investigations ADD COLUMN edited_recommendation_json TEXT;`,
  },
];
