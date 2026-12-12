// Idempotent seed loader: reads the student-kit JSON files (never modified)
// and inserts records with OR IGNORE semantics, so repeated seeding never
// duplicates parents or child records (UNIQUE keys on natural identity).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

const seedDir = join(import.meta.dirname, "..", "..", "..", "seed");

interface PolicySeed {
  policy_no: string;
  holder_first_name: string;
  city: string;
  vehicle: { make_model: string; reg_no: string; first_registration_date: string };
  idv_inr: number;
  start_date: string;
  end_date: string;
  zero_dep_addon: boolean;
  ncb_percent: number;
  base_od_premium_inr: number;
}
interface GarageSeed {
  garage_id: string;
  name: string;
  city: string;
  network: boolean;
}
interface ClaimSeed {
  claim_id: string;
  policy_no: string;
  claim_type: string;
  incident_date: string;
  reported_at: string;
  garage_id: string;
  description: string;
  declarations: {
    driver_had_valid_licence: boolean;
    alcohol_involved: boolean;
    commercial_use: boolean;
    cause: string;
  };
  documents_submitted: string[];
  estimate: { item: string; part_type: string; amount_inr: number }[];
  status: string;
  status_updated_at: string;
  reminders_sent: number;
  last_reminder_at: string | null;
  approved_amount_inr?: number;
}

export interface SeedCounts {
  policies: number;
  garages: number;
  claims: number;
  estimate_items: number;
  documents: number;
  status_history: number;
  photos: number;
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(join(seedDir, file), "utf8")) as T;
}

const bool = (v: boolean): number => (v ? 1 : 0);

export function seedAll(db: DatabaseSync): SeedCounts {
  const { policies } = readJson<{ today: string; policies: PolicySeed[] }>("policies.json");
  const { garages } = readJson<{ garages: GarageSeed[] }>("garages.json");
  const { claims } = readJson<{ claims: ClaimSeed[] }>("seed_claims.json");

  const insPolicy = db.prepare(`
    INSERT OR IGNORE INTO policies (
      policy_no, holder_first_name, city, vehicle_make_model, vehicle_reg_no,
      vehicle_first_reg_date, idv_inr, start_date, end_date, zero_dep_addon,
      ncb_percent, base_od_premium_inr
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const insGarage = db.prepare(`
    INSERT OR IGNORE INTO garages (garage_id, name, city, network)
    VALUES (?, ?, ?, ?)`);

  const insClaim = db.prepare(`
    INSERT OR IGNORE INTO claims (
      claim_id, policy_no, garage_id, claim_type, incident_date, reported_at,
      description, driver_had_valid_licence, alcohol_involved, commercial_use,
      cause, status, status_updated_at, reminders_sent, last_reminder_at,
      approved_amount_inr, created_at,
      source_language, original_description, english_translation, translation_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', ?, ?, 'NOT_NEEDED')`);

  const insEstimate = db.prepare(`
    INSERT OR IGNORE INTO claim_estimate_items (claim_id, item, part_type, amount_inr)
    VALUES (?, ?, ?, ?)`);

  const insDocument = db.prepare(`
    INSERT OR IGNORE INTO claim_documents (claim_id, doc_type)
    VALUES (?, ?)`);

  // One baseline history row per seeded claim, so audit history starts truthful.
  const insHistory = db.prepare(`
    INSERT OR IGNORE INTO claim_status_history
      (claim_id, from_status, to_status, actor, note, changed_at)
    VALUES (?, NULL, ?, 'seed', 'seed import', ?)`);

  for (const p of policies) {
    insPolicy.run(
      p.policy_no, p.holder_first_name, p.city,
      p.vehicle.make_model, p.vehicle.reg_no, p.vehicle.first_registration_date,
      p.idv_inr, p.start_date, p.end_date, bool(p.zero_dep_addon),
      p.ncb_percent, p.base_od_premium_inr,
    );
  }

  for (const g of garages) {
    insGarage.run(g.garage_id, g.name, g.city, bool(g.network));
  }

  for (const c of claims) {
    insClaim.run(
      c.claim_id, c.policy_no, c.garage_id, c.claim_type, c.incident_date,
      c.reported_at, c.description,
      bool(c.declarations.driver_had_valid_licence),
      bool(c.declarations.alcohol_involved),
      bool(c.declarations.commercial_use),
      c.declarations.cause, c.status, c.status_updated_at,
      c.reminders_sent, c.last_reminder_at, c.approved_amount_inr ?? null,
      // created_at mirrors reported_at for seed claims (deterministic re-seeds)
      c.reported_at,
      c.description,
      c.description,
    );
    for (const e of c.estimate) {
      insEstimate.run(c.claim_id, e.item, e.part_type, e.amount_inr);
    }
    for (const docType of c.documents_submitted) {
      insDocument.run(c.claim_id, docType);
    }
    insHistory.run(c.claim_id, c.status, c.status_updated_at);
  }

  const count = (table: string): number => {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
    return row.n;
  };

  return {
    policies: count("policies"),
    garages: count("garages"),
    claims: count("claims"),
    estimate_items: count("claim_estimate_items"),
    documents: count("claim_documents"),
    status_history: count("claim_status_history"),
    photos: count("claim_photos"), // uploads only — must stay 0 after seeding
  };
}

// First-run bootstrap: seed only when the database is empty (never overwrites
// existing data on restart).
export function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare("SELECT COUNT(*) AS n FROM policies").get() as { n: number };
  if (row.n > 0) return;
  db.exec("BEGIN;");
  try {
    seedAll(db);
    db.exec("COMMIT;");
  } catch (error) {
    db.exec("ROLLBACK;");
    throw error;
  }
}
