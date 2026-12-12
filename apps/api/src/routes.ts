// Level 1 customer-facing API routes: policy lookup, garage list, claim
// filing and claim tracking. No triage, payout or workflow logic (Level 2).
import type { DatabaseSync } from "node:sqlite";
import express from "express";
import { DOC_TYPES, PART_TYPES } from "./schema.js";
import { istNow } from "./time.js";

type Row = Record<string, unknown>;

const intBool = (row: Row, keys: string[]): Row => {
  const out: Row = { ...row };
  for (const key of keys) {
    if (out[key] !== undefined && out[key] !== null) out[key] = out[key] === 1;
  }
  return out;
};

const CLAIM_BOOLS = [
  "driver_had_valid_licence",
  "alcohol_involved",
  "commercial_use",
];
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;
const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Next claim id from the numeric suffix of existing ids (seed max: CL-0116).
function nextClaimId(db: DatabaseSync): string {
  const rows = db.prepare("SELECT claim_id FROM claims").all() as { claim_id: string }[];
  // Floor of 100 matches the kit sequence (CL-0101…), so an empty DB starts at CL-0101.
  const max = rows.reduce(
    (m, r) => Math.max(m, Number.parseInt(r.claim_id.slice(3), 10) || 0),
    100,
  );
  return `CL-${String(max + 1).padStart(4, "0")}`;
}

export function createRouter(db: DatabaseSync): express.Router {
  const router = express.Router();
  router.use(express.json());

  // --- GET /api/policies/lookup?policy_no=&reg_no= -------------------------
  router.get("/policies/lookup", (req, res) => {
    const { policy_no: policyNo, reg_no: regNo } = req.query;
    if (!isStr(policyNo) || !isStr(regNo)) {
      res.status(400).json({
        error: "Both query parameters are required: policy_no, reg_no",
      });
      return;
    }
    const policy = db
      .prepare("SELECT * FROM policies WHERE policy_no = ? AND vehicle_reg_no = ?")
      .get(policyNo, regNo) as Row | undefined;
    if (!policy) {
      res.status(404).json({
        error: "No policy matches the given policy number and vehicle registration",
      });
      return;
    }
    res.json({ policy: intBool(policy, ["zero_dep_addon"]) });
  });

  // --- GET /api/garages ----------------------------------------------------
  router.get("/garages", (_req, res) => {
    const garages = (
      db.prepare("SELECT * FROM garages ORDER BY garage_id").all() as Row[]
    ).map((g) => intBool(g, ["network"]));
    res.json({ garages });
  });

  // --- POST /api/claims ----------------------------------------------------
  router.post("/claims", (req, res) => {
    const body = req.body as Row | null;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "JSON body required" });
      return;
    }

    // Required contract fields (names match the seed claim JSON contract).
    const policyNo = body.policy_no;
    const claimType = body.claim_type;
    const incidentDate = body.incident_date;
    const description = body.description;
    const declarations = body.declarations as Row | undefined;

    if (!isStr(policyNo) || !isStr(claimType) || !isDate(incidentDate) || !isStr(description)) {
      res.status(400).json({
        error:
          "Required fields: policy_no (string), claim_type (accident|glass|flood|theft), incident_date (YYYY-MM-DD), description (non-empty)",
      });
      return;
    }
    if (
      !declarations ||
      !isBool(declarations.driver_had_valid_licence) ||
      !isBool(declarations.alcohol_involved) ||
      !isBool(declarations.commercial_use) ||
      !isStr(declarations.cause)
    ) {
      res.status(400).json({
        error:
          "declarations requires booleans driver_had_valid_licence, alcohol_involved, commercial_use and string cause",
      });
      return;
    }
    if (!["accident", "glass", "flood", "theft"].includes(claimType)) {
      res.status(400).json({ error: "Invalid claim_type" });
      return;
    }

    // Optional garage — must exist when supplied.
    let garageId: string | null = null;
    if (body.garage_id !== undefined && body.garage_id !== null) {
      if (!isStr(body.garage_id)) {
        res.status(400).json({ error: "garage_id must be a string" });
        return;
      }
      const garage = db.prepare("SELECT garage_id FROM garages WHERE garage_id = ?").get(body.garage_id);
      if (!garage) {
        res.status(400).json({ error: `Unknown garage_id: ${body.garage_id}` });
        return;
      }
      garageId = body.garage_id;
    }

    // Optional supporting documents — stored only if supplied, never invented.
    const documents = body.documents_submitted;
    if (documents !== undefined) {
      if (!Array.isArray(documents) || !documents.every((d) => (DOC_TYPES as readonly string[]).includes(d as string))) {
        res.status(400).json({ error: `documents_submitted must be an array of: ${DOC_TYPES.join(", ")}` });
        return;
      }
    }

    // Optional estimate lines — stored only if supplied, never invented.
    const estimate = body.estimate;
    if (estimate !== undefined) {
      const ok =
        Array.isArray(estimate) &&
        estimate.every(
          (e) =>
            e && typeof e === "object" &&
            isStr((e as Row).item as string) &&
            (PART_TYPES as readonly string[]).includes((e as Row).part_type as string) &&
            isInt((e as Row).amount_inr),
        );
      if (!ok) {
        res.status(400).json({ error: `estimate must be an array of {item, part_type (${PART_TYPES.join("|")}), amount_inr (integer ≥ 0)}` });
        return;
      }
    }

    const policy = db.prepare("SELECT policy_no FROM policies WHERE policy_no = ?").get(policyNo);
    if (!policy) {
      res.status(422).json({ error: `Unknown policy_no: ${policyNo}` });
      return;
    }

    const claimId = nextClaimId(db);
    const now = istNow();
    const reportedAt = isStr(body.reported_at) ? body.reported_at : now;

    // Atomic: claim + optional children + initial history commit together.
    db.exec("BEGIN;");
    try {
      db.prepare(
        `INSERT INTO claims (
           claim_id, policy_no, garage_id, claim_type, incident_date, reported_at,
           description, driver_had_valid_licence, alcohol_involved, commercial_use,
           cause, status, status_updated_at, reminders_sent, last_reminder_at,
           approved_amount_inr, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', ?, 0, NULL, NULL, ?)`,
      ).run(
        claimId, policyNo, garageId, claimType, incidentDate, reportedAt,
        description,
        declarations.driver_had_valid_licence ? 1 : 0,
        declarations.alcohol_involved ? 1 : 0,
        declarations.commercial_use ? 1 : 0,
        declarations.cause, now, now,
      );
      for (const docType of (documents as string[]) ?? []) {
        db.prepare("INSERT INTO claim_documents (claim_id, doc_type) VALUES (?, ?)").run(claimId, docType);
      }
      for (const e of (estimate as Row[]) ?? []) {
        db.prepare(
          "INSERT INTO claim_estimate_items (claim_id, item, part_type, amount_inr) VALUES (?, ?, ?, ?)",
        ).run(claimId, e.item as string, e.part_type as string, e.amount_inr as number);
      }
      db.prepare(
        "INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, changed_at) VALUES (?, NULL, 'SUBMITTED', 'customer', 'claim filed', ?)",
      ).run(claimId, now);
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }

    res.status(201).json({
      claim_id: claimId,
      status: "SUBMITTED",
      status_updated_at: now,
      policy_no: policyNo,
      garage_id: garageId,
      documents_submitted: documents ?? [],
      estimate: estimate ?? [],
    });
  });

  // --- GET /api/claims/:id -------------------------------------------------
  router.get("/claims/:id", (req, res) => {
    const claim = db.prepare("SELECT * FROM claims WHERE claim_id = ?").get(req.params.id) as Row | undefined;
    if (!claim) {
      res.status(404).json({ error: `Claim not found: ${req.params.id}` });
      return;
    }
    const claimId = claim.claim_id as string;
    const estimateItems = db
      .prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id = ? ORDER BY id")
      .all(claimId);
    const documents = db
      .prepare("SELECT id, doc_type, file_name, stored_path, uploaded_at FROM claim_documents WHERE claim_id = ? ORDER BY id")
      .all(claimId);
    const photos = db
      .prepare("SELECT id, file_name, stored_path, mime_type, size_bytes, uploaded_at FROM claim_photos WHERE claim_id = ? ORDER BY id")
      .all(claimId);
    const history = db
      .prepare("SELECT from_status, to_status, actor, note, changed_at FROM claim_status_history WHERE claim_id = ? ORDER BY changed_at, id")
      .all(claimId);
    res.json({
      claim: intBool(claim, CLAIM_BOOLS),
      estimate_items: estimateItems,
      documents,
      photos,
      history,
    });
  });

  return router;
}
