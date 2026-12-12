// Level 1 customer-facing API routes: policy lookup, garage list, claim
// filing and claim tracking. No triage, payout or workflow logic (Level 2).
import type { DatabaseSync } from "node:sqlite";
import express from "express";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
const photoDir = resolve(fileURLToPath(new URL("../../../data/evidence/", import.meta.url)));
const statuses = ["SUBMITTED", "DOCS_PENDING", "MANUAL_REVIEW", "SENIOR_REVIEW", "FAST_TRACK_APPROVED", "APPROVED", "REJECT_RECOMMENDED", "CUSTOMER_CONFIRMATION_PENDING", "SETTLED", "REJECTED", "AUTO_CLOSED"];
const photoLimit = 8 * 1024 * 1024;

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

  router.get("/claims", (req, res) => {
    const search = typeof req.query.search === "string" ? `%${req.query.search.trim()}%` : "%";
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const type = typeof req.query.type === "string" ? req.query.type : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort : "newest";
    const order = sort === "oldest" ? "ASC" : "DESC";
    const rows = db.prepare(`SELECT c.*, p.holder_first_name, p.vehicle_make_model, p.vehicle_reg_no, g.name AS garage_name,
      (SELECT COUNT(*) FROM claim_photos ph WHERE ph.claim_id=c.claim_id) AS photo_count,
      (SELECT COUNT(*) FROM claim_documents d WHERE d.claim_id=c.claim_id) AS document_count
      FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id
      WHERE (c.claim_id LIKE ? OR c.policy_no LIKE ? OR p.holder_first_name LIKE ? OR p.vehicle_reg_no LIKE ?)
      AND (?='' OR c.status=?) AND (?='' OR c.claim_type=?) ORDER BY c.created_at ${order}, c.claim_id ${order}`)
      .all(search, search, search, search, status, status, type, type);
    res.json({ claims: rows, count: rows.length });
  });

  router.get("/claims/:id/evidence/:photoId", (req, res) => {
    const policyNo = req.query.policy_no, regNo = req.query.reg_no;
    if (!isStr(policyNo) || !isStr(regNo) || !db.prepare("SELECT 1 FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=? AND c.policy_no=? AND p.vehicle_reg_no=?").get(req.params.id, policyNo, regNo)) { res.status(403).json({ error: "Verify the policy number and vehicle registration to view evidence" }); return; }
    const photo = db.prepare("SELECT stored_path, mime_type, file_name FROM claim_photos WHERE claim_id=? AND id=?").get(req.params.id, Number(req.params.photoId)) as Row | undefined;
    if (!photo) { res.status(404).json({ error: "Photo not found" }); return; }
    const path = resolve(photoDir, basename(String(photo.stored_path)));
    if (!path.startsWith(photoDir + "/") && !path.startsWith(photoDir + "\\")) { res.status(400).json({ error: "Invalid evidence path" }); return; }
    try { res.type(String(photo.mime_type)).set("Content-Disposition", `inline; filename="${String(photo.file_name).replace(/[\"\\\r\n]/g, "")}"`).send(readFileSync(path)); }
    catch { res.status(404).json({ error: "Evidence file unavailable" }); }
  });

  router.get("/claims/:id/customer", (req, res) => {
    const policyNo=req.query.policy_no, regNo=req.query.reg_no;
    if(!isStr(policyNo)||!isStr(regNo)){res.status(400).json({error:"Policy number and vehicle registration are required"});return;}
    if(!db.prepare("SELECT 1 FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=? AND c.policy_no=? AND p.vehicle_reg_no=?").get(req.params.id,policyNo,regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const claim=db.prepare("SELECT c.*,p.holder_first_name,p.vehicle_make_model,p.vehicle_reg_no FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=?").get(req.params.id) as Row;
    const history=db.prepare("SELECT from_status,to_status,actor,CASE WHEN actor='officer' THEN 'Your claim status was updated' ELSE note END AS note,changed_at FROM claim_status_history WHERE claim_id=? AND to_status<>'REJECT_RECOMMENDED' ORDER BY changed_at,id").all(req.params.id);
    const documents=db.prepare("SELECT id,doc_type,file_name,uploaded_at FROM claim_documents WHERE claim_id=? ORDER BY id").all(req.params.id);
    const photos=(db.prepare("SELECT id,file_name,mime_type,size_bytes,uploaded_at FROM claim_photos WHERE claim_id=? ORDER BY id").all(req.params.id) as Row[]).map(p=>({...p,url:`/api/claims/${req.params.id}/evidence/${p.id}?policy_no=${encodeURIComponent(String(policyNo))}&reg_no=${encodeURIComponent(String(regNo))}`}));
    const estimate_items=db.prepare("SELECT id,item,part_type,amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id").all(req.params.id);
    const required:Record<string,string[]>={accident:["RC","DRIVING_LICENCE","REPAIR_ESTIMATE","PHOTOS"],theft:["RC","DRIVING_LICENCE","FIR","BOTH_KEYS"],flood:["RC","PHOTOS","REPAIR_ESTIMATE"],glass:["RC","PHOTOS","REPAIR_ESTIMATE"]};
    const present=new Set((documents as Row[]).map(d=>d.doc_type));if(photos.length)present.add("PHOTOS");
    const missing_documents=(required[String(claim.claim_type)]||[]).filter(d=>!present.has(d));
    res.json({claim:{...intBool(claim,CLAIM_BOOLS),status:claim.status==="REJECT_RECOMMENDED"?"MANUAL_REVIEW":claim.status},history,documents,photos,estimate_items,missing_documents});
  });

  router.post("/claims/:id/customer/documents", (req,res)=>{
    const {policy_no:policyNo,reg_no:regNo,documents}=req.body??{};
    if(!isStr(policyNo)||!isStr(regNo)||!Array.isArray(documents)||documents.some((d:unknown)=>!(DOC_TYPES as readonly unknown[]).includes(d))){res.status(400).json({error:"Provide verified policy details and a documents array"});return;}
    if(!db.prepare("SELECT 1 FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=? AND c.policy_no=? AND p.vehicle_reg_no=?").get(req.params.id,policyNo,regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const now=istNow();db.exec("BEGIN;");try{for(const d of documents)db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id,doc_type) VALUES (?,?)").run(req.params.id,d);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer',?,? FROM claims WHERE claim_id=?").run(`Customer added documents: ${documents.join(", ")}`,now,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'documents_added','customer',?,?)").run(req.params.id,JSON.stringify({documents}),now);db.exec("COMMIT;");res.status(201).json({documents,recorded_at:now});
    }catch(error){db.exec("ROLLBACK;");throw error;}
  });

  router.post("/claims/:id/customer/estimate", (req,res)=>{
    const {policy_no:policyNo,reg_no:regNo,estimate}=req.body??{};
    const valid=Array.isArray(estimate)&&estimate.length>0&&estimate.every((e:Row)=>e&&isStr(e.item)&&(PART_TYPES as readonly unknown[]).includes(e.part_type)&&isInt(e.amount_inr));
    if(!isStr(policyNo)||!isStr(regNo)||!valid){res.status(400).json({error:"Provide verified policy details and valid estimate lines"});return;}
    if(!db.prepare("SELECT 1 FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=? AND c.policy_no=? AND p.vehicle_reg_no=?").get(req.params.id,policyNo,regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const now=istNow();db.exec("BEGIN;");try{for(const e of estimate)db.prepare("INSERT INTO claim_estimate_items (claim_id,item,part_type,amount_inr) VALUES (?,?,?,?)").run(req.params.id,e.item.trim(),e.part_type,e.amount_inr);db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id,doc_type) VALUES (?,'REPAIR_ESTIMATE')").run(req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer',?,? FROM claims WHERE claim_id=?").run(`Customer added ${estimate.length} estimate line(s)`,now,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'estimate_added','customer',?,?)").run(req.params.id,JSON.stringify({count:estimate.length}),now);db.exec("COMMIT;");res.status(201).json({estimate_items:estimate,recorded_at:now});
    }catch(error){db.exec("ROLLBACK;");throw error;}
  });

  router.post("/claims/:id/photos", express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: photoLimit }), (req, res) => {
    const policyNo=req.query.policy_no, regNo=req.query.reg_no;
    if(!isStr(policyNo)||!isStr(regNo)||!db.prepare("SELECT 1 FROM claims c JOIN policies p ON p.policy_no=c.policy_no WHERE c.claim_id=? AND c.policy_no=? AND p.vehicle_reg_no=?").get(req.params.id,policyNo,regNo)){res.status(403).json({error:"Verify the policy number and vehicle registration to add evidence"});return;}
    const claim = db.prepare("SELECT claim_id FROM claims WHERE claim_id=?").get(req.params.id);
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return; }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > photoLimit) { res.status(400).json({ error: "Upload a JPEG, PNG or WebP image up to 8 MB" }); return; }
    const mime = req.headers["content-type"]?.split(";")[0];
    const signatures: Record<string, number[]> = { "image/jpeg": [255,216,255], "image/png": [137,80,78,71,13,10,26,10], "image/webp": [82,73,70,70] };
    if (!mime || !signatures[mime] || !signatures[mime].every((b, i) => req.body[i] === b) || (mime === "image/webp" && req.body.toString("ascii",8,12) !== "WEBP")) { res.status(400).json({ error: "File contents do not match a supported image type" }); return; }
    mkdirSync(photoDir, { recursive: true });
    const ext = mime === "image/jpeg" ? "jpg" : mime.slice(6);
    const file = `${randomUUID()}.${ext}`;
    const path = resolve(photoDir, file);
    if (!path.startsWith(photoDir + "/") && !path.startsWith(photoDir + "\\")) { res.status(400).json({ error: "Invalid file path" }); return; }
    writeFileSync(path, req.body, { flag: "wx" });
    try {
      db.exec("BEGIN;");
      const tx = db.prepare("INSERT INTO claim_photos (claim_id,file_name,stored_path,mime_type,size_bytes,uploaded_at) VALUES (?,?,?,?,?,?)").run(req.params.id, `damage-photo.${ext}`, file, mime, req.body.length, istNow());
      // Photo evidence satisfies PHOTOS while retaining any seeded/document row.
      db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id,doc_type) VALUES (?, 'PHOTOS')").run(req.params.id);
      const uploadedAt=istNow();
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer','Customer uploaded damage photos',? FROM claims WHERE claim_id=?").run(uploadedAt,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'photo_uploaded','customer',?,?)").run(req.params.id,JSON.stringify({photo_id:Number(tx.lastInsertRowid)}),uploadedAt);
      db.exec("COMMIT;");
      const photo = { id: Number(tx.lastInsertRowid), file_name: `damage-photo.${ext}`, mime_type: mime, size_bytes: req.body.length, uploaded_at: istNow(), url: `/api/claims/${req.params.id}/evidence/${tx.lastInsertRowid}` };
      res.status(201).json({ photo });
    } catch (error) { try { db.exec("ROLLBACK;"); } catch {} unlinkSync(path); throw error; }
  });

  router.patch("/claims/:id/status", (req, res) => {
    const next = req.body?.status;
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (!statuses.includes(next)) { res.status(400).json({ error: "Invalid status" }); return; }
    const claim = db.prepare("SELECT status FROM claims WHERE claim_id=?").get(req.params.id) as { status: string } | undefined;
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return; }
    const now = istNow(); db.exec("BEGIN;");
    try {
      db.prepare("UPDATE claims SET status=?, status_updated_at=? WHERE claim_id=?").run(next, now, req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) VALUES (?,?,?,'officer',?,?)").run(req.params.id, claim.status, next, note || null, now);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'status_changed','officer',?,?)").run(req.params.id, JSON.stringify({ from: claim.status, to: next, note }), now);
      db.exec("COMMIT;"); res.json({ claim_id: req.params.id, status: next, status_updated_at: now });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  router.post("/claims/:id/notes", (req, res) => {
    const note = req.body?.note;
    if (!isStr(note) || note.length > 2000) { res.status(400).json({ error: "note must be 1–2000 characters" }); return; }
    if (!db.prepare("SELECT 1 FROM claims WHERE claim_id=?").get(req.params.id)) { res.status(404).json({ error: "Claim not found" }); return; }
    const now = istNow();
    const result = db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'internal_note','officer',?,?)").run(req.params.id, JSON.stringify({ note: note.trim() }), now);
    res.status(201).json({ id: Number(result.lastInsertRowid), note: note.trim(), visibility: "internal", created_at: now });
  });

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
    const claim = db.prepare(`SELECT c.*, p.holder_first_name, p.city AS policy_city, p.vehicle_make_model, p.vehicle_reg_no, p.vehicle_first_reg_date, p.idv_inr, p.start_date, p.end_date, p.zero_dep_addon, p.ncb_percent, p.base_od_premium_inr, g.name AS garage_name, g.network AS garage_network, g.city AS garage_city FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id WHERE c.claim_id=?`).get(req.params.id) as Row | undefined;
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
    const photos = (db
      .prepare("SELECT id, file_name, mime_type, size_bytes, uploaded_at FROM claim_photos WHERE claim_id = ? ORDER BY id")
      .all(claimId) as Row[]).map((photo) => ({ ...photo, url: `/api/claims/${claimId}/evidence/${photo.id}?policy_no=${encodeURIComponent(String(claim.policy_no))}&reg_no=${encodeURIComponent(String(claim.vehicle_reg_no))}` }));
    const history = db
      .prepare("SELECT from_status, to_status, actor, note, changed_at FROM claim_status_history WHERE claim_id = ? ORDER BY changed_at, id")
      .all(claimId);
    const notes = (db.prepare("SELECT id,payload_json,at FROM audit_log WHERE entity_type='claim' AND entity_id=? AND action='internal_note' ORDER BY at,id").all(claimId) as Row[]).map((n) => ({ id: n.id, note: (JSON.parse(String(n.payload_json)) as Row).note, created_at: n.at, visibility: "internal" }));
    res.json({
      claim: intBool(claim, CLAIM_BOOLS),
      estimate_items: estimateItems,
      documents,
      photos,
      history,
      notes,
    });
  });

  return router;
}
