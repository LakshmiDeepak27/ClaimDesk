// Level 1 customer-facing API routes: policy lookup, garage list, claim
// filing and claim tracking. No triage, payout or workflow logic (Level 2).
import type { DatabaseSync } from "node:sqlite";
import express from "express";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DOC_TYPES, EVIDENCE_VALIDATION_STATES, PART_TYPES } from "./schema.js";
import { istNow } from "./time.js";
import {
  REQUIRED_DOCS_BY_TYPE,
  computeClaimSlaState,
  evaluateClaimTriage,
  type EstimateLineInput,
  type PolicyRecord,
} from "./triage.js";
import {
  MAX_TRANSLATION_INPUT_CHARS,
  SUPPORTED_LANGUAGES,
  planClaimTranslation,
  processTranslationJob,
  translateAnyLanguageToEnglish,
  translateIncidentDescription,
  type SupportedLanguage,
  type TranslationProviderConfig,
} from "./translator.js";
import { registerCopilotRoutes, type CopilotRouteOptions } from "./copilot/routes.js";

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
const isValidPastOrTodayDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return false;
  }
  return v <= istNow().slice(0, 10);
};
const normPolicy = (v: string): string => v.trim().toUpperCase();
const normReg = (v: string): string => v.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
const escapeLike = (v: string): string => v.replace(/[\\%_]/g, "\\$&");

function findVerifiedPolicy(db: DatabaseSync, policyNo: string, regNo: string): Row | undefined {
  return db
    .prepare(
      "SELECT * FROM policies WHERE UPPER(TRIM(policy_no)) = ? AND REPLACE(REPLACE(UPPER(TRIM(vehicle_reg_no)), '-', ''), ' ', '') = ?",
    )
    .get(normPolicy(policyNo), normReg(regNo)) as Row | undefined;
}

function isClaimOwnedByPolicy(
  db: DatabaseSync,
  claimId: string,
  policyNo: string,
  regNo: string,
): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM claims c JOIN policies p ON p.policy_no = c.policy_no WHERE c.claim_id = ? AND UPPER(TRIM(c.policy_no)) = ? AND REPLACE(REPLACE(UPPER(TRIM(p.vehicle_reg_no)), '-', ''), ' ', '') = ?",
      )
      .get(claimId, normPolicy(policyNo), normReg(regNo)),
  );
}

const DEFAULT_PHOTO_DIR = resolve(fileURLToPath(new URL("../../../data/evidence/", import.meta.url)));
const statuses = ["SUBMITTED", "DOCS_PENDING", "MANUAL_REVIEW", "SENIOR_REVIEW", "FAST_TRACK_APPROVED", "APPROVED", "REJECT_RECOMMENDED", "CUSTOMER_CONFIRMATION_PENDING", "SETTLED", "REJECTED", "AUTO_CLOSED"];
const photoLimit = 8 * 1024 * 1024;

function computeClaimAgeDays(reportedAt: unknown): number {
  if (typeof reportedAt !== "string") return 0;
  const parsed = Date.parse(reportedAt);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.floor((Date.now() - parsed) / 86_400_000));
}

export function ensureOfficerAccess(req: express.Request, res: express.Response): boolean {
  const role = String(req.headers["x-claimdesk-role"] ?? "").trim().toLowerCase();
  if (role === "customer") {
    res.status(403).json({ error: "Officer workspace permissions are required for this action" });
    return false;
  }
  return true;
}

export function resolveOfficerActor(req: express.Request, fallback = "officer"): string {
  const headerActor = req.headers["x-officer-id"];
  if (typeof headerActor === "string" && headerActor.trim()) {
    return headerActor.trim().slice(0, 80);
  }
  return fallback;
}

function requireStrictOfficerRole(req: express.Request, res: express.Response): boolean {
  const role = String(req.headers["x-claimdesk-role"] ?? "").trim().toLowerCase();
  if (role !== "officer") {
    res.status(403).json({ error: "Authorized officer role header required for translation actions" });
    return false;
  }
  return true;
}

const translationRateHits = new Map<string, number[]>();
function checkRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const nowMs = Date.now();
  const prev = translationRateHits.get(bucketKey) ?? [];
  const active = prev.filter((ts) => nowMs - ts < windowMs);
  if (active.length >= limit) {
    translationRateHits.set(bucketKey, active);
    return false;
  }
  active.push(nowMs);
  translationRateHits.set(bucketKey, active);
  return true;
}

interface MultipartFile {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

function parseMultipartFile(body: Buffer, contentTypeHeader: string): MultipartFile | null {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentTypeHeader);
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) return null;
  const delim = Buffer.from(`--${boundary}`);
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (body.subarray(start, start + 2).equals(Buffer.from("--"))) break;
    const headerStart = body[start] === 13 && body[start + 1] === 10 ? start + 2 : start + 1;
    const headerEnd = body.indexOf(Buffer.from("\r\n\r\n"), headerStart);
    if (headerEnd === -1) break;
    const headersText = body.subarray(headerStart, headerEnd).toString("utf8");
    const nextBoundary = body.indexOf(delim, headerEnd + 4);
    if (nextBoundary === -1) break;
    let partEnd = nextBoundary;
    if (body[partEnd - 2] === 13 && body[partEnd - 1] === 10) partEnd -= 2;
    else if (body[partEnd - 1] === 10) partEnd -= 1;

    if (/filename="[^"]+"/i.test(headersText)) {
      const fnMatch = /filename="([^"]+)"/i.exec(headersText);
      const ctMatch = /content-type:\s*([^\r\n;]+)/i.exec(headersText);
      return {
        buffer: body.subarray(headerEnd + 4, partEnd),
        mimeType: (ctMatch?.[1] ?? "").trim().toLowerCase(),
        fileName: basename(fnMatch?.[1] ?? "damage-photo"),
      };
    }
    pos = nextBoundary;
  }
  return null;
}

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

const DOC_UPLOAD_TYPES = ["RC", "DRIVING_LICENCE", "REPAIR_ESTIMATE", "FIR", "BOTH_KEYS"] as const;

function detectVerifiedMime(buffer: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 &&
    buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 82 && buffer[1] === 73 && buffer[2] === 70 && buffer[3] === 70 &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

function sanitizeDocDto(
  row: Row,
  claimId: string,
  policyNo: string,
  regNo: string,
  includeOfficerFields: boolean,
): Row {
  const hasFile = Boolean(row.stored_path);
  const fileUrl = hasFile
    ? `/api/claims/${encodeURIComponent(claimId)}/documents/${row.id}/file?policy_no=${encodeURIComponent(policyNo)}&reg_no=${encodeURIComponent(regNo)}`
    : null;
  const base: Row = {
    id: row.id,
    doc_type: row.doc_type,
    file_name: row.file_name ?? null,
    mime_type: row.mime_type ?? null,
    size_bytes: row.size_bytes ?? null,
    uploaded_at: row.uploaded_at ?? null,
    validation_status: row.validation_status ?? "pending",
    has_file: hasFile,
    file_url: fileUrl,
  };
  if (includeOfficerFields) {
    base.review_remark = row.review_remark ?? null;
    base.reviewed_at = row.reviewed_at ?? null;
    base.reviewed_by = row.reviewed_by ?? null;
  }
  return base;
}

export function createRouter(
  db: DatabaseSync,
  options: {
    photoDir?: string;
    translationConfig?: TranslationProviderConfig | null;
    copilot?: CopilotRouteOptions;
  } = {},
): express.Router {
  const photoDir = resolve(options.photoDir ?? DEFAULT_PHOTO_DIR);
  const router = express.Router();
  router.use((req, res, next) => {
    const ct = req.headers["content-type"]?.toLowerCase() ?? "";
    if (
      ct.startsWith("multipart/form-data") ||
      ct.startsWith("image/") ||
      ct.startsWith("application/pdf") ||
      ct.startsWith("application/octet-stream")
    ) {
      next();
      return;
    }
    express.json()(req, res, next);
  });

  function maybeRequeueCompletedDocsClaim(claimId: string, now: string): void {
    const claimRow = db
      .prepare("SELECT status, claim_type FROM claims WHERE claim_id=?")
      .get(claimId) as { status: string; claim_type: string } | undefined;
    if (!claimRow || claimRow.status !== "DOCS_PENDING") return;
    const required = REQUIRED_DOCS_BY_TYPE[claimRow.claim_type] ?? [];
    if (required.length === 0) return;
    const docTypes = (
      db.prepare("SELECT doc_type FROM claim_documents WHERE claim_id=?").all(claimId) as Array<{ doc_type: string }>
    ).map((d) => d.doc_type);
    const photoRow = db.prepare("SELECT COUNT(*) AS n FROM claim_photos WHERE claim_id=?").get(claimId) as { n: number };
    const present = new Set(docTypes);
    if (photoRow.n > 0) present.add("PHOTOS");
    const stillMissing = required.filter((doc) => !present.has(doc));
    if (stillMissing.length > 0) return;

    // Documented Level 2 re-review rule: never auto-approve after late arrival; move to MANUAL_REVIEW for human inspection.
    db.prepare("UPDATE claims SET status='MANUAL_REVIEW', status_updated_at=? WHERE claim_id=? AND status='DOCS_PENDING'").run(
      now,
      claimId,
    );
    db.prepare(
      "INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,customer_message,changed_at) VALUES (?,'DOCS_PENDING','MANUAL_REVIEW','system',?,?,?)",
    ).run(
      claimId,
      "All required documents received — moved from DOCS_PENDING to MANUAL_REVIEW for officer verification.",
      "We received all requested documents. Your claim is now with an officer for review.",
      now,
    );
    db.prepare(
      "INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'evidence_completed_requeued','system',?,?)",
    ).run(claimId, JSON.stringify({ from_status: "DOCS_PENDING", to_status: "MANUAL_REVIEW" }), now);
  }

  router.get("/claims", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const rawSearch = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const search = rawSearch ? `%${escapeLike(rawSearch)}%` : "%";
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const type = typeof req.query.type === "string" ? req.query.type.trim() : "";
    const policyNo = typeof req.query.policy_no === "string" ? req.query.policy_no.trim() : "";
    const garageId = typeof req.query.garage_id === "string" ? req.query.garage_id.trim() : "";
    const flagFilter = typeof req.query.flag === "string" ? req.query.flag.trim() : "";
    const networkFilter = typeof req.query.network === "string" ? req.query.network.trim() : "";
    const slaRiskFilter = typeof req.query.sla_risk === "string" ? req.query.sla_risk.trim() : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort : "newest";

    const orderByMap: Record<string, string> = {
      newest: "c.created_at DESC, c.claim_id DESC",
      oldest: "c.created_at ASC, c.claim_id ASC",
      age_desc: "c.reported_at ASC, c.claim_id ASC",
      reported_desc: "c.reported_at DESC, c.claim_id DESC",
      reported_asc: "c.reported_at ASC, c.claim_id ASC",
      status_updated_desc: "c.status_updated_at DESC, c.claim_id DESC",
      status_updated_asc: "c.status_updated_at ASC, c.claim_id ASC",
      payout_desc: "COALESCE(c.estimated_payable_inr, -1) DESC, c.created_at DESC",
    };
    const orderBy = orderByMap[sort] ?? orderByMap.newest;

    const rawLimit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : 100;
    const rawOffset = typeof req.query.offset === "string" ? Number.parseInt(req.query.offset, 10) : 0;
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(200, rawLimit) : 100;
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

    const baseWhere = `
      (c.claim_id LIKE ? ESCAPE '\\' OR c.policy_no LIKE ? ESCAPE '\\' OR p.holder_first_name LIKE ? ESCAPE '\\' OR p.vehicle_reg_no LIKE ? ESCAPE '\\' OR COALESCE(c.english_translation, c.description) LIKE ? ESCAPE '\\' OR COALESCE(c.original_description, '') LIKE ? ESCAPE '\\')
      AND (? = '' OR c.claim_type = ?)
      AND (? = '' OR UPPER(TRIM(c.policy_no)) = UPPER(?))
      AND (? = '' OR c.garage_id = ?)
      AND (? = '' OR (? = 'network' AND g.network = 1) OR (? = 'non_network' AND (g.network = 0 OR g.network IS NULL)))
    `;
    const baseParams = [search, search, search, search, search, search, type, type, policyNo, policyNo, garageId, garageId, networkFilter, networkFilter, networkFilter];
    const where = `${baseWhere} AND (? = '' OR c.status = ?)`;
    const filterParams = [...baseParams, status, status];

    const allBaseRows = db
      .prepare(`SELECT c.status, c.status_updated_at, c.reminders_sent, c.last_reminder_at, c.flags_json FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id WHERE ${baseWhere}`)
      .all(...baseParams) as Array<{
      status: string;
      status_updated_at: string;
      reminders_sent: number;
      last_reminder_at: string | null;
      flags_json: string | null;
    }>;
    const statusCounts: Record<string, number> = { ALL: 0, SLA_BREACH: 0, FLAGGED: 0 };
    for (const s of statuses) statusCounts[s] = 0;
    for (const r of allBaseRows) {
      statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
      statusCounts.ALL += 1;
      const slaState = computeClaimSlaState(r);
      if (slaState.review_breached || slaState.auto_close_eligible) statusCounts.SLA_BREACH += 1;
      const flags = r.flags_json ? (JSON.parse(r.flags_json) as string[]) : [];
      if (flags.length > 0) statusCounts.FLAGGED += 1;
    }

    const mappedRows = (db.prepare(`SELECT c.*, p.holder_first_name, p.vehicle_make_model, p.vehicle_reg_no, g.name AS garage_name, g.network AS garage_network,
      (SELECT COUNT(*) FROM claim_photos ph WHERE ph.claim_id=c.claim_id) AS photo_count,
      (SELECT COUNT(*) FROM claim_documents d WHERE d.claim_id=c.claim_id) AS document_count
      FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id
      WHERE ${where}
      ORDER BY ${orderBy}`)
      .all(...filterParams) as Row[]).map((r) => {
      const slaState = computeClaimSlaState({
        status: String(r.status),
        status_updated_at: String(r.status_updated_at),
        reminders_sent: Number(r.reminders_sent ?? 0),
        last_reminder_at: (r.last_reminder_at as string | null) ?? null,
      });
      const parsedFlags: string[] = r.flags_json ? JSON.parse(String(r.flags_json)) : [];
      return {
        ...r,
        status: String(r.status),
        flags: parsedFlags,
        age_days: computeClaimAgeDays(r.reported_at),
        hours_in_status: slaState.hours_in_status,
        sla_breached: slaState.review_breached || slaState.auto_close_eligible,
        review_breached: slaState.review_breached,
        next_reminder_eligible: slaState.next_reminder_eligible,
        auto_close_eligible: slaState.auto_close_eligible,
      };
    });

    const filteredRows = mappedRows.filter((row) => {
      if (flagFilter && !row.flags.includes(flagFilter)) return false;
      if (slaRiskFilter === "breached" && !row.sla_breached) return false;
      if (slaRiskFilter === "at_risk" && !row.sla_breached && !row.next_reminder_eligible) return false;
      return true;
    });

    if (sort === "urgency") {
      filteredRows.sort((a, b) => {
        const score = (x: typeof a): number =>
          (x.sla_breached ? 1000 : 0) +
          (x.status === "SENIOR_REVIEW" ? 300 : x.status === "MANUAL_REVIEW" ? 200 : x.status === "DOCS_PENDING" ? 150 : 0) +
          x.flags.length * 25 +
          Math.min(200, x.hours_in_status);
        return score(b) - score(a);
      });
    }

    const pageRows = filteredRows.slice(offset, offset + limit);
    res.json({
      claims: pageRows,
      count: pageRows.length,
      total: filteredRows.length,
      status_counts: statusCounts,
      limit,
      offset,
    });
  });

  function sendClaimPhoto(claimId: string, photoIdParam: string, res: express.Response): void {
    const photo = db
      .prepare("SELECT stored_path, mime_type, file_name FROM claim_photos WHERE claim_id=? AND id=?")
      .get(claimId, Number(photoIdParam)) as Row | undefined;
    if (!photo) {
      res.status(404).json({ error: "Photo not found" });
      return;
    }
    const path = resolve(photoDir, basename(String(photo.stored_path)));
    if (!path.startsWith(photoDir + "/") && !path.startsWith(photoDir + "\\")) {
      res.status(400).json({ error: "Invalid evidence path" });
      return;
    }
    try {
      res
        .type(String(photo.mime_type))
        .set(
          "Content-Disposition",
          `inline; filename="${String(photo.file_name).replace(/[\"\\\r\n]/g, "")}"`,
        )
        .send(readFileSync(path));
    } catch {
      res.status(404).json({ error: "Evidence file unavailable" });
    }
  }

  router.get("/claims/:id/evidence/:photoId", (req, res) => {
    const policyNo = req.query.policy_no, regNo = req.query.reg_no;
    if (!isStr(policyNo) || !isStr(regNo) || !isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)) { res.status(403).json({ error: "Verify the policy number and vehicle registration to view evidence" }); return; }
    sendClaimPhoto(req.params.id, req.params.photoId, res);
  });

  router.get("/claims/:id/documents/:docId/file", (req, res) => {
    const policyNo = req.query.policy_no;
    const regNo = req.query.reg_no;
    if (!isStr(policyNo) || !isStr(regNo) || !isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)) {
      res.status(403).json({ error: "Verify the policy number and vehicle registration to view evidence" });
      return;
    }
    const docId = Number(req.params.docId);
    if (!Number.isInteger(docId) || docId <= 0) {
      res.status(400).json({ error: "Invalid document id" });
      return;
    }
    const doc = db
      .prepare("SELECT stored_path, mime_type, file_name FROM claim_documents WHERE claim_id=? AND id=?")
      .get(req.params.id, docId) as Row | undefined;
    if (!doc || !doc.stored_path || !doc.mime_type) {
      res.status(404).json({ error: "No uploaded file attached to this document record" });
      return;
    }
    const filePath = resolve(photoDir, basename(String(doc.stored_path)));
    if (!filePath.startsWith(photoDir + "/") && !filePath.startsWith(photoDir + "\\")) {
      res.status(400).json({ error: "Invalid evidence path" });
      return;
    }
    const safeName = String(doc.file_name || "evidence").replace(/[\"\\\r\n]/g, "");
    const disposition = req.query.download === "1" ? "attachment" : "inline";
    try {
      res
        .type(String(doc.mime_type))
        .set("X-Content-Type-Options", "nosniff")
        .set("Content-Disposition", `${disposition}; filename="${safeName}"`)
        .send(readFileSync(filePath));
    } catch {
      res.status(404).json({ error: "Evidence file unavailable" });
    }
  });

  router.get("/claims/:id/customer", (req, res) => {
    const policyNo=req.query.policy_no, regNo=req.query.reg_no;
    if(!isStr(policyNo)||!isStr(regNo)){res.status(400).json({error:"Policy number and vehicle registration are required"});return;}
    if(!isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const claim=db.prepare(`SELECT c.claim_id, c.policy_no, c.garage_id, c.claim_type, c.incident_date, c.reported_at,
      c.description, c.source_language, c.original_description, c.english_translation, c.translation_status, c.damaged_areas_json,
      c.driver_had_valid_licence, c.alcohol_involved, c.commercial_use, c.cause,
      c.status, c.status_updated_at, c.created_at,
      p.holder_first_name, p.vehicle_make_model, p.vehicle_reg_no, p.idv_inr, p.zero_dep_addon,
      g.name AS garage_name, g.city AS garage_city, g.network AS garage_network
      FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id
      WHERE c.claim_id=?`).get(req.params.id) as Row;
    const history=db.prepare(`SELECT
      CASE WHEN from_status='REJECT_RECOMMENDED' THEN 'MANUAL_REVIEW' ELSE from_status END AS from_status,
      CASE WHEN to_status='REJECT_RECOMMENDED' THEN 'MANUAL_REVIEW' ELSE to_status END AS to_status,
      actor,
      CASE WHEN actor='officer' AND customer_message IS NULL THEN 'Your claim status was updated' ELSE COALESCE(customer_message, note) END AS note,
      changed_at
      FROM claim_status_history WHERE claim_id=? AND to_status<>'REJECT_RECOMMENDED' ORDER BY changed_at,id`).all(req.params.id);
    const rawDocuments = db
      .prepare("SELECT id,doc_type,file_name,stored_path,mime_type,size_bytes,uploaded_at,validation_status FROM claim_documents WHERE claim_id=? ORDER BY id")
      .all(req.params.id) as Row[];
    const documents = rawDocuments.map((d) =>
      sanitizeDocDto(d, req.params.id, String(claim.policy_no), String(claim.vehicle_reg_no), false),
    );
    const photos=(db.prepare("SELECT id,file_name,mime_type,size_bytes,uploaded_at,validation_status FROM claim_photos WHERE claim_id=? ORDER BY id").all(req.params.id) as Row[]).map(p=>({...p,url:`/api/claims/${req.params.id}/evidence/${p.id}?policy_no=${encodeURIComponent(String(claim.policy_no))}&reg_no=${encodeURIComponent(String(claim.vehicle_reg_no))}`}));
    const estimate_items=db.prepare("SELECT id,item,part_type,amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id").all(req.params.id);
    const customer_messages=db.prepare("SELECT id,note,author,created_at FROM claim_notes WHERE claim_id=? AND visibility='customer' ORDER BY created_at DESC, id DESC").all(req.params.id);
    const notifications = (db
      .prepare("SELECT id,template,payload_json,status,created_at FROM notification_outbox WHERE claim_id=? AND recipient='customer' ORDER BY created_at DESC, id DESC")
      .all(req.params.id) as Row[]).map((n) => ({
      ...n,
      payload: n.payload_json ? JSON.parse(String(n.payload_json)) : null,
    }));
    const present=new Set((documents as Row[]).map(d=>d.doc_type));if(photos.length)present.add("PHOTOS");
    const missing_documents=(REQUIRED_DOCS_BY_TYPE[String(claim.claim_type)]||[]).filter(d=>!present.has(d));
    const policyForEval = db
      .prepare("SELECT policy_no, vehicle_first_reg_date, idv_inr, start_date, end_date, zero_dep_addon, ncb_percent, base_od_premium_inr FROM policies WHERE policy_no=?")
      .get(String(claim.policy_no)) as unknown as PolicyRecord;
    const computedEval = evaluateClaimTriage(db, {
      claim_id: String(claim.claim_id),
      policy: policyForEval,
      garage_network: claim.garage_id ? claim.garage_network === 1 : null,
      garage_name: (claim.garage_name as string | null) ?? null,
      claim_type: String(claim.claim_type),
      incident_date: String(claim.incident_date),
      reported_at: String(claim.reported_at),
      driver_had_valid_licence: claim.driver_had_valid_licence === 1,
      alcohol_involved: claim.alcohol_involved === 1,
      commercial_use: claim.commercial_use === 1,
      cause: String(claim.cause),
      documents_submitted: Array.from(present) as string[],
      estimate: estimate_items as unknown as EstimateLineInput[],
    });
    const estimatedPayableInr =
      typeof claim.estimated_payable_inr === "number"
        ? claim.estimated_payable_inr
        : computedEval.estimated_payable_inr;
    const grossEstimateInr =
      typeof claim.gross_estimate_inr === "number"
        ? claim.gross_estimate_inr
        : computedEval.gross_estimate_inr;
    const depreciationTotalInr =
      typeof claim.depreciation_total_inr === "number"
        ? claim.depreciation_total_inr
        : computedEval.depreciation_total_inr;
    const ncbAtStakeInr =
      typeof claim.ncb_at_stake_inr === "number"
        ? claim.ncb_at_stake_inr
        : computedEval.ncb_at_stake_inr;
    const zeroDepApplied =
      typeof claim.zero_dep_applied === "number"
        ? claim.zero_dep_applied === 1
        : computedEval.zero_dep_applied;
    const priorApprovedClaims =
      typeof claim.prior_approved_claims === "number"
        ? claim.prior_approved_claims
        : computedEval.prior_approved_claims;
    const depreciationBreakdown = claim.depreciation_breakdown_json
      ? JSON.parse(String(claim.depreciation_breakdown_json))
      : computedEval.breakdown;
    res.json({
      claim: {
        ...intBool(claim, [...CLAIM_BOOLS, "zero_dep_addon", "garage_network"]),
        status: claim.status === "REJECT_RECOMMENDED" ? "MANUAL_REVIEW" : claim.status,
      },
      history,
      documents,
      photos,
      estimate_items,
      missing_documents,
      customer_messages,
      notifications,
      payout_summary: {
        gross_estimate_inr: grossEstimateInr,
        depreciation_total_inr: depreciationTotalInr,
        estimated_payable_inr: estimatedPayableInr,
        deductible_inr: computedEval.deductible_inr,
        ncb_at_stake_inr: ncbAtStakeInr,
        zero_dep_applied: zeroDepApplied,
        prior_approved_claims: priorApprovedClaims,
        car_age_months: computedEval.car_age_months,
        breakdown: depreciationBreakdown,
      },
    });
  });

  router.post("/claims/:id/customer/ncb-decision", (req, res) => {
    const { policy_no: policyNo, reg_no: regNo, decision } = req.body ?? {};
    if (!isStr(policyNo) || !isStr(regNo) || (decision !== "proceed" && decision !== "withdraw")) {
      res.status(400).json({ error: "Provide verified policy details and decision ('proceed' or 'withdraw')" });
      return;
    }
    if (!isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)) {
      res.status(403).json({ error: "Claim reference and policy details do not match" });
      return;
    }
    const row = db.prepare("SELECT status FROM claims WHERE claim_id=?").get(req.params.id) as { status: string } | undefined;
    if (!row || row.status !== "CUSTOMER_CONFIRMATION_PENDING") {
      res.status(409).json({ error: "Claim is not awaiting NCB confirmation" });
      return;
    }
    const nextStatus = decision === "proceed" ? "MANUAL_REVIEW" : "AUTO_CLOSED";
    const msg =
      decision === "proceed"
        ? "Customer confirmed to proceed with claim after reviewing NCB advisory."
        : "Customer withdrew claim to preserve NCB bonus.";
    const now = istNow();
    db.exec("BEGIN;");
    try {
      db.prepare("UPDATE claims SET status=?, status_updated_at=? WHERE claim_id=?").run(nextStatus, now, req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,customer_message,changed_at) VALUES (?,'CUSTOMER_CONFIRMATION_PENDING',?,'customer',?,?,?)").run(req.params.id, nextStatus, msg, msg, now);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'ncb_decision','customer',?,?)").run(req.params.id, JSON.stringify({ decision, next_status: nextStatus }), now);
      db.exec("COMMIT;");
      res.json({ claim_id: req.params.id, status: nextStatus, status_updated_at: now });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  router.post("/claims/:id/customer/documents", (req,res)=>{
    const {policy_no:policyNo,reg_no:regNo,documents}=req.body??{};
    if(!isStr(policyNo)||!isStr(regNo)||!Array.isArray(documents)||documents.length===0||documents.some((d:unknown)=>!(DOC_TYPES as readonly unknown[]).includes(d))){res.status(400).json({error:"Provide verified policy details and a non-empty documents array"});return;}
    if(!isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const uniqueDocs = Array.from(new Set(documents as string[]));
    const now=istNow();db.exec("BEGIN;");try{let inserted=0;for(const d of uniqueDocs){const r=db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id,doc_type) VALUES (?,?)").run(req.params.id,d);inserted+=Number(r.changes);}
      if(inserted>0){db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer',?,? FROM claims WHERE claim_id=?").run(`Customer added documents: ${uniqueDocs.join(", ")}`,now,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'documents_added','customer',?,?)").run(req.params.id,JSON.stringify({documents:uniqueDocs}),now);
      maybeRequeueCompletedDocsClaim(req.params.id, now);}db.exec("COMMIT;");res.status(201).json({documents:uniqueDocs,recorded_at:now});
    }catch(error){db.exec("ROLLBACK;");throw error;}
  });

  router.post("/claims/:id/customer/estimate", (req,res)=>{
    const {policy_no:policyNo,reg_no:regNo,estimate}=req.body??{};
    const valid=Array.isArray(estimate)&&estimate.length>0&&estimate.every((e:Row)=>e&&isStr(e.item)&&(PART_TYPES as readonly unknown[]).includes(e.part_type)&&isInt(e.amount_inr));
    if(!isStr(policyNo)||!isStr(regNo)||!valid){res.status(400).json({error:"Provide verified policy details and valid estimate lines"});return;}
    if(!isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)){res.status(403).json({error:"Claim reference and policy details do not match"});return;}
    const now=istNow();db.exec("BEGIN;");try{let inserted=0;for(const e of estimate){const r=db.prepare("INSERT OR IGNORE INTO claim_estimate_items (claim_id,item,part_type,amount_inr) VALUES (?,?,?,?)").run(req.params.id,e.item.trim(),e.part_type,e.amount_inr);inserted+=Number(r.changes);}
      if(inserted===0){db.exec("ROLLBACK;");res.status(409).json({error:"That estimate line is already recorded on this claim"});return;}
      db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id,doc_type) VALUES (?,'REPAIR_ESTIMATE')").run(req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer',?,? FROM claims WHERE claim_id=?").run(`Customer added ${inserted} estimate line(s)`,now,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'estimate_added','customer',?,?)").run(req.params.id,JSON.stringify({count:inserted}),now);
      maybeRequeueCompletedDocsClaim(req.params.id, now);db.exec("COMMIT;");res.status(201).json({estimate_items:estimate,recorded_at:now});
    }catch(error){db.exec("ROLLBACK;");throw error;}
  });

  router.post(
    "/claims/:id/customer/documents/upload",
    express.raw({
      type: ["multipart/form-data", "image/jpeg", "image/png", "image/webp", "application/pdf", "application/octet-stream"],
      limit: photoLimit + 65536,
    }),
    (req, res) => {
      const policyNo = req.query.policy_no;
      const regNo = req.query.reg_no;
      const docType = typeof req.query.doc_type === "string" ? req.query.doc_type.trim().toUpperCase() : "";
      if (!isStr(policyNo) || !isStr(regNo) || !isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)) {
        res.status(403).json({ error: "Verify the policy number and vehicle registration to upload documents" });
        return;
      }
      if (!(DOC_UPLOAD_TYPES as readonly unknown[]).includes(docType)) {
        res.status(400).json({ error: "Invalid document type for file upload" });
        return;
      }
      const claim = db
        .prepare("SELECT claim_id, policy_no FROM claims WHERE claim_id=?")
        .get(req.params.id) as Row | undefined;
      if (!claim) {
        res.status(404).json({ error: "Claim not found" });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "Upload a PDF, JPEG, PNG or WebP file up to 8 MB" });
        return;
      }
      const rawCt = req.headers["content-type"] ?? "";
      let fileBuffer = req.body;
      let originalName = "";
      if (rawCt.toLowerCase().startsWith("multipart/form-data")) {
        const parsed = parseMultipartFile(req.body, rawCt);
        if (!parsed) {
          res.status(400).json({ error: "Multipart upload must include a file field" });
          return;
        }
        fileBuffer = parsed.buffer;
        originalName = parsed.fileName;
      } else if (typeof req.query.file_name === "string") {
        originalName = basename(req.query.file_name);
      }

      if (fileBuffer.length === 0 || fileBuffer.length > photoLimit) {
        res.status(400).json({ error: "Upload a PDF, JPEG, PNG or WebP file up to 8 MB" });
        return;
      }
      const verifiedMime = detectVerifiedMime(fileBuffer);
      if (!verifiedMime) {
        res.status(400).json({ error: "Only verified PDF, JPEG, PNG or WebP files are accepted" });
        return;
      }

      mkdirSync(photoDir, { recursive: true });
      const extMap: Record<NonNullable<ReturnType<typeof detectVerifiedMime>>, string> = {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const ext = extMap[verifiedMime];
      const safeOriginal = basename(originalName).replace(/[^\w.\-() ]+/g, "_").slice(0, 120);
      const displayName =
        safeOriginal && /\.(pdf|jpe?g|png|webp)$/i.test(safeOriginal)
          ? safeOriginal
          : `${docType.toLowerCase()}.${ext}`;
      const storedFile = `${randomUUID()}.${ext}`;
      const targetPath = resolve(photoDir, storedFile);
      if (!targetPath.startsWith(photoDir + "/") && !targetPath.startsWith(photoDir + "\\")) {
        res.status(400).json({ error: "Invalid storage path" });
        return;
      }

      const previousDoc = db
        .prepare("SELECT stored_path FROM claim_documents WHERE claim_id=? AND doc_type=?")
        .get(req.params.id, docType) as { stored_path?: string | null } | undefined;
      const oldStoredPath = previousDoc?.stored_path ?? null;

      writeFileSync(targetPath, fileBuffer, { flag: "wx" });
      const uploadedAt = istNow();
      try {
        db.exec("BEGIN;");
        db.prepare(
          `INSERT INTO claim_documents (claim_id, doc_type, file_name, stored_path, mime_type, size_bytes, uploaded_at, validation_status, review_remark, reviewed_at, reviewed_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL)
           ON CONFLICT(claim_id, doc_type) DO UPDATE SET
             file_name=excluded.file_name,
             stored_path=excluded.stored_path,
             mime_type=excluded.mime_type,
             size_bytes=excluded.size_bytes,
             uploaded_at=excluded.uploaded_at,
             validation_status='pending',
             review_remark=NULL,
             reviewed_at=NULL,
             reviewed_by=NULL`,
        ).run(req.params.id, docType, displayName, storedFile, verifiedMime, fileBuffer.length, uploadedAt);

        const row = db
          .prepare("SELECT id, doc_type, file_name, stored_path, mime_type, size_bytes, uploaded_at, validation_status FROM claim_documents WHERE claim_id=? AND doc_type=?")
          .get(req.params.id, docType) as Row;
        const noteText = `Customer uploaded ${docType.replaceAll("_", " ")} (${displayName}) — awaiting officer review`;
        db.prepare(
          "INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer',?,? FROM claims WHERE claim_id=?",
        ).run(noteText, uploadedAt, req.params.id);
        db.prepare(
          "INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'document_uploaded','customer',?,?)",
        ).run(
          req.params.id,
          JSON.stringify({
            doc_id: row.id,
            doc_type: docType,
            file_name: displayName,
            mime_type: verifiedMime,
            size_bytes: fileBuffer.length,
          }),
          uploadedAt,
        );
        maybeRequeueCompletedDocsClaim(req.params.id, uploadedAt);
        db.exec("COMMIT;");

        if (oldStoredPath) {
          const oldPath = resolve(photoDir, basename(oldStoredPath));
          if (oldPath.startsWith(photoDir + "/") || oldPath.startsWith(photoDir + "\\")) {
            try { unlinkSync(oldPath); } catch {}
          }
        }

        const regCanonical = String(regNo);
        res.status(201).json({
          document: sanitizeDocDto(row, req.params.id, String(claim.policy_no), regCanonical, false),
          recorded_at: uploadedAt,
        });
      } catch (error) {
        try { db.exec("ROLLBACK;"); } catch {}
        try { unlinkSync(targetPath); } catch {}
        throw error;
      }
    },
  );

  router.post("/claims/:id/photos", express.raw({ type: ["image/jpeg", "image/png", "image/webp", "multipart/form-data"], limit: photoLimit + 65536 }), (req, res) => {
    const policyNo=req.query.policy_no, regNo=req.query.reg_no;
    if(!isStr(policyNo)||!isStr(regNo)||!isClaimOwnedByPolicy(db, req.params.id, policyNo, regNo)){res.status(403).json({error:"Verify the policy number and vehicle registration to add evidence"});return;}
    const claim = db.prepare("SELECT claim_id FROM claims WHERE claim_id=?").get(req.params.id);
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return; }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) { res.status(400).json({ error: "Upload a JPEG, PNG or WebP image up to 8 MB" }); return; }

    const rawCt = req.headers["content-type"] ?? "";
    let fileBuffer = req.body;
    let mime = rawCt.split(";")[0]?.trim().toLowerCase() ?? "";
    let originalName = "";
    if (mime === "multipart/form-data") {
      const parsed = parseMultipartFile(req.body, rawCt);
      if (!parsed) { res.status(400).json({ error: "Multipart form upload must include an image file field" }); return; }
      fileBuffer = parsed.buffer;
      mime = parsed.mimeType;
      originalName = parsed.fileName;
    }

    if (fileBuffer.length === 0 || fileBuffer.length > photoLimit) { res.status(400).json({ error: "Upload a JPEG, PNG or WebP image up to 8 MB" }); return; }
    const signatures: Record<string, number[]> = { "image/jpeg": [255,216,255], "image/png": [137,80,78,71,13,10,26,10], "image/webp": [82,73,70,70] };
    if (!mime || !signatures[mime] || !signatures[mime].every((b, i) => fileBuffer[i] === b) || (mime === "image/webp" && fileBuffer.toString("ascii",8,12) !== "WEBP")) { res.status(400).json({ error: "File contents do not match a supported image type" }); return; }
    mkdirSync(photoDir, { recursive: true });
    const ext = mime === "image/jpeg" ? "jpg" : mime.slice(6);
    const displayName = originalName && /\.(jpe?g|png|webp)$/i.test(originalName) ? originalName : `damage-photo.${ext}`;
    const file = `${randomUUID()}.${ext}`;
    const path = resolve(photoDir, file);
    if (!path.startsWith(photoDir + "/") && !path.startsWith(photoDir + "\\")) { res.status(400).json({ error: "Invalid file path" }); return; }
    writeFileSync(path, fileBuffer, { flag: "wx" });
    try {
      db.exec("BEGIN;");
      const uploadedAt = istNow();
      const tx = db.prepare("INSERT INTO claim_photos (claim_id,file_name,stored_path,mime_type,size_bytes,uploaded_at) VALUES (?,?,?,?,?,?)").run(req.params.id, displayName, file, mime, fileBuffer.length, uploadedAt);
      db.prepare(
        `INSERT INTO claim_documents (claim_id,doc_type) VALUES (?, 'PHOTOS')
         ON CONFLICT(claim_id, doc_type) DO UPDATE SET
           validation_status = CASE WHEN validation_status IN ('unclear', 'needs_reupload', 'duplicate', 'irrelevant') THEN 'pending' ELSE validation_status END,
           reviewed_at = CASE WHEN validation_status IN ('unclear', 'needs_reupload', 'duplicate', 'irrelevant') THEN NULL ELSE reviewed_at END,
           reviewed_by = CASE WHEN validation_status IN ('unclear', 'needs_reupload', 'duplicate', 'irrelevant') THEN NULL ELSE reviewed_by END`,
      ).run(req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,changed_at) SELECT claim_id,status,status,'customer','Customer uploaded damage photos',? FROM claims WHERE claim_id=?").run(uploadedAt,req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'photo_uploaded','customer',?,?)").run(req.params.id,JSON.stringify({photo_id:Number(tx.lastInsertRowid),file_name:displayName}),uploadedAt);
      maybeRequeueCompletedDocsClaim(req.params.id, uploadedAt);
      db.exec("COMMIT;");
      const photo = { id: Number(tx.lastInsertRowid), file_name: displayName, mime_type: mime, size_bytes: fileBuffer.length, uploaded_at: uploadedAt, url: `/api/claims/${req.params.id}/evidence/${tx.lastInsertRowid}` };
      res.status(201).json({ photo });
    } catch (error) { try { db.exec("ROLLBACK;"); } catch {} try { unlinkSync(path); } catch {} throw error; }
  });

  router.patch("/claims/:id/status", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const next = req.body?.status;
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    const requestedDocsRaw = Array.isArray(req.body?.requested_documents) ? req.body.requested_documents : [];
    const requestedDocs: string[] = Array.from(
      new Set<string>(
        requestedDocsRaw.filter((d: unknown): d is string => typeof d === "string" && (DOC_TYPES as readonly unknown[]).includes(d)),
      ),
    );
    if (requestedDocsRaw.length > 0 && requestedDocs.length !== requestedDocsRaw.length) {
      res.status(400).json({ error: "requested_documents contains invalid document types" });
      return;
    }
    const rawCustomerMsg = typeof req.body?.customer_message === "string" ? req.body.customer_message.trim().slice(0, 1000) : "";
    const customerMessage =
      rawCustomerMsg ||
      (requestedDocs.length > 0 ? `Please upload: ${requestedDocs.map((d) => d.replaceAll("_", " ")).join(", ")}` : "");

    if (!statuses.includes(next)) { res.status(400).json({ error: "Invalid status" }); return; }
    const claim = db.prepare("SELECT status FROM claims WHERE claim_id=?").get(req.params.id) as { status: string } | undefined;
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return; }
    const actor = resolveOfficerActor(req, "officer");
    const now = istNow(); db.exec("BEGIN;");
    try {
      db.prepare("UPDATE claims SET status=?, status_updated_at=? WHERE claim_id=?").run(next, now, req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,customer_message,changed_at) VALUES (?,?,?,'officer',?,?,?)").run(
        req.params.id,
        claim.status,
        next,
        note || customerMessage || null,
        customerMessage || null,
        now,
      );
      if (customerMessage) {
        db.prepare("INSERT INTO claim_notes (claim_id,note,author,visibility,created_at) VALUES (?,?,?,'customer',?)").run(
          req.params.id,
          customerMessage,
          actor,
          now,
        );
      }
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,'status_changed',?,?,?)").run(
        req.params.id,
        actor,
        JSON.stringify({ from: claim.status, to: next, note, customer_message: customerMessage || undefined, requested_documents: requestedDocs.length ? requestedDocs : undefined }),
        now,
      );
      db.exec("COMMIT;");
      res.json({ claim_id: req.params.id, status: next, status_updated_at: now });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  router.post("/claims/:id/notes", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const note = req.body?.note;
    const visibility = req.body?.visibility === "customer" ? "customer" : req.body?.visibility === undefined || req.body?.visibility === "internal" ? "internal" : null;
    if (!visibility) { res.status(400).json({ error: "visibility must be 'internal' or 'customer'" }); return; }
    const author = resolveOfficerActor(req, isStr(req.body?.author) ? req.body.author.trim().slice(0, 80) : "officer");
    if (!isStr(note) || note.length > 2000) { res.status(400).json({ error: "note must be 1–2000 characters" }); return; }
    if (!db.prepare("SELECT 1 FROM claims WHERE claim_id=?").get(req.params.id)) { res.status(404).json({ error: "Claim not found" }); return; }
    const now = istNow();
    const cleanNote = note.trim();
    db.exec("BEGIN;");
    try {
      const inserted = db.prepare("INSERT INTO claim_notes (claim_id,note,author,visibility,created_at) VALUES (?,?,?,?,?)").run(req.params.id, cleanNote, author, visibility, now);
      if (visibility === "customer") {
        db.prepare("INSERT INTO claim_status_history (claim_id,from_status,to_status,actor,note,customer_message,changed_at) SELECT claim_id,status,status,'officer',?,?,? FROM claims WHERE claim_id=?").run(cleanNote, cleanNote, now, req.params.id);
      }
      db.prepare("INSERT INTO audit_log (entity_type,entity_id,action,actor,payload_json,at) VALUES ('claim',?,?,?,?,?)").run(
        req.params.id,
        visibility === "customer" ? "customer_message" : "internal_note",
        author,
        JSON.stringify({ note_id: Number(inserted.lastInsertRowid), visibility, note: cleanNote }),
        now,
      );
      db.exec("COMMIT;");
      res.status(201).json({ id: Number(inserted.lastInsertRowid), claim_id: req.params.id, note: cleanNote, author, visibility, created_at: now });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  // --- Officer repair estimate entry / update / removal (audited) ----------
  router.post("/claims/:id/estimate", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const item = typeof req.body?.item === "string" ? req.body.item.trim() : "";
    const partType = req.body?.part_type;
    const amountInr = req.body?.amount_inr;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
    if (!item || item.length > 160 || !(PART_TYPES as readonly unknown[]).includes(partType) || !isInt(amountInr)) {
      res.status(400).json({ error: "Valid item, part_type, and non-negative integer amount_inr are required" });
      return;
    }
    if (!db.prepare("SELECT 1 FROM claims WHERE claim_id=?").get(req.params.id)) {
      res.status(404).json({ error: "Claim not found" });
      return;
    }
    const actor = resolveOfficerActor(req, "officer");
    const now = istNow();
    db.exec("BEGIN;");
    try {
      const inserted = db.prepare("INSERT INTO claim_estimate_items (claim_id, item, part_type, amount_inr) VALUES (?, ?, ?, ?)").run(req.params.id, item, partType, amountInr);
      db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id, doc_type) VALUES (?, 'REPAIR_ESTIMATE')").run(req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, customer_message, changed_at) SELECT claim_id, status, status, 'officer', ?, 'Repair estimate updated by claims desk', ? FROM claims WHERE claim_id=?").run(
        `Officer added estimate item: ${item} (₹${amountInr})`,
        now,
        req.params.id,
      );
      db.prepare("INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'estimate_added', ?, ?, ?)").run(
        req.params.id,
        actor,
        JSON.stringify({ estimate_item_id: Number(inserted.lastInsertRowid), item, part_type: partType, amount_inr: amountInr, reason: reason || undefined }),
        now,
      );
      db.exec("COMMIT;");
      const items = db.prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id").all(req.params.id);
      res.status(201).json({ estimate_items: items, added_id: Number(inserted.lastInsertRowid) });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  router.patch("/claims/:id/estimate/:itemId", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      res.status(400).json({ error: "Invalid estimate item id" });
      return;
    }
    const existing = db.prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE id=? AND claim_id=?").get(itemId, req.params.id) as { id: number; item: string; part_type: string; amount_inr: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: "Estimate line item not found" });
      return;
    }
    const nextItem = req.body?.item !== undefined ? String(req.body.item).trim() : existing.item;
    const nextPart = req.body?.part_type !== undefined ? req.body.part_type : existing.part_type;
    const nextAmount = req.body?.amount_inr !== undefined ? req.body.amount_inr : existing.amount_inr;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
    if (!nextItem || nextItem.length > 160 || !(PART_TYPES as readonly unknown[]).includes(nextPart) || !isInt(nextAmount)) {
      res.status(400).json({ error: "Valid item, part_type, and non-negative integer amount_inr are required" });
      return;
    }
    const actor = resolveOfficerActor(req, "officer");
    const now = istNow();
    db.exec("BEGIN;");
    try {
      db.prepare("UPDATE claim_estimate_items SET item=?, part_type=?, amount_inr=? WHERE id=? AND claim_id=?").run(nextItem, nextPart, nextAmount, itemId, req.params.id);
      db.prepare("INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, customer_message, changed_at) SELECT claim_id, status, status, 'officer', ?, 'Repair estimate updated by claims desk', ? FROM claims WHERE claim_id=?").run(
        `Officer updated estimate item: ${nextItem} (₹${existing.amount_inr} -> ₹${nextAmount})`,
        now,
        req.params.id,
      );
      db.prepare("INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'estimate_updated', ?, ?, ?)").run(
        req.params.id,
        actor,
        JSON.stringify({
          estimate_item_id: itemId,
          previous: { item: existing.item, part_type: existing.part_type, amount_inr: existing.amount_inr },
          next: { item: nextItem, part_type: nextPart, amount_inr: nextAmount },
          reason: reason || undefined,
        }),
        now,
      );
      db.exec("COMMIT;");
      const items = db.prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id").all(req.params.id);
      res.json({ estimate_items: items });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
  });

  // --- Officer evidence validation (photos & documents, internal remarks audited) ---
  function handleEvidenceValidation(
    kind: "photo" | "document",
    req: express.Request,
    res: express.Response,
  ): void {
    if (!ensureOfficerAccess(req, res)) return;
    const claimId = String(req.params.id ?? "");
    const rawId = kind === "photo" ? req.params.photoId : req.params.docId;
    const targetId = Number(rawId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: `Invalid ${kind} id` });
      return;
    }
    const nextStatus = req.body?.validation_status;
    if (!(EVIDENCE_VALIDATION_STATES as readonly unknown[]).includes(nextStatus)) {
      res.status(400).json({ error: "Invalid validation_status" });
      return;
    }
    const hasRemarkField = req.body && Object.prototype.hasOwnProperty.call(req.body, "review_remark");
    const nextRemark =
      typeof req.body?.review_remark === "string" ? req.body.review_remark.trim().slice(0, 500) : "";

    const table = kind === "photo" ? "claim_photos" : "claim_documents";
    const selectCols =
      kind === "photo"
        ? "id, file_name, mime_type, size_bytes, uploaded_at, validation_status, review_remark, reviewed_at, reviewed_by"
        : "id, doc_type, file_name, stored_path, mime_type, size_bytes, uploaded_at, validation_status, review_remark, reviewed_at, reviewed_by";

    const existing = db
      .prepare(`SELECT ${selectCols} FROM ${table} WHERE id=? AND claim_id=?`)
      .get(targetId, claimId) as Row | undefined;
    if (!existing) {
      res.status(404).json({ error: `${kind === "photo" ? "Photo" : "Document"} not found` });
      return;
    }

    const actor = resolveOfficerActor(req, "officer");
    const now = istNow();
    const storedRemark: string | null = hasRemarkField
      ? nextRemark || null
      : typeof existing.review_remark === "string"
        ? existing.review_remark
        : null;

    db.exec("BEGIN;");
    try {
      db.prepare(
        `UPDATE ${table} SET validation_status=?, review_remark=?, reviewed_at=?, reviewed_by=? WHERE id=? AND claim_id=?`,
      ).run(nextStatus, storedRemark, now, actor, targetId, claimId);

      db.prepare(
        "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, ?, ?, ?, ?)",
      ).run(
        claimId,
        kind === "photo" ? "photo_validated" : "document_validated",
        actor,
        JSON.stringify({
          target_id: targetId,
          doc_type: existing.doc_type ?? undefined,
          file_name: existing.file_name ?? undefined,
          previous_status: existing.validation_status,
          validation_status: nextStatus,
          review_remark: storedRemark ?? undefined,
        }),
        now,
      );
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }

    const updated = db.prepare(`SELECT ${selectCols} FROM ${table} WHERE id=?`).get(targetId) as Row;
    if (kind === "photo") {
      res.json({ photo: updated });
      return;
    }
    const claimPolicy = db
      .prepare("SELECT c.policy_no, p.vehicle_reg_no FROM claims c JOIN policies p ON p.policy_no = c.policy_no WHERE c.claim_id=?")
      .get(claimId) as { policy_no: string; vehicle_reg_no: string } | undefined;
    res.json({
      document: sanitizeDocDto(
        updated,
        claimId,
        claimPolicy?.policy_no ?? "",
        claimPolicy?.vehicle_reg_no ?? "",
        true,
      ),
    });
  }

  router.patch("/claims/:id/photos/:photoId/validation", (req, res) => {
    handleEvidenceValidation("photo", req, res);
  });

  router.patch("/claims/:id/documents/:docId/validation", (req, res) => {
    handleEvidenceValidation("document", req, res);
  });

  router.delete("/claims/:id/estimate/:itemId", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      res.status(400).json({ error: "Invalid estimate item id" });
      return;
    }
    const existing = db.prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE id=? AND claim_id=?").get(itemId, req.params.id) as { id: number; item: string; part_type: string; amount_inr: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: "Estimate line item not found" });
      return;
    }
    const actor = resolveOfficerActor(req, "officer");
    const now = istNow();
    db.exec("BEGIN;");
    try {
      db.prepare("DELETE FROM claim_estimate_items WHERE id=? AND claim_id=?").run(itemId, req.params.id);
      db.prepare("INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'estimate_removed', ?, ?, ?)").run(
        req.params.id,
        actor,
        JSON.stringify({ estimate_item_id: itemId, removed: { item: existing.item, part_type: existing.part_type, amount_inr: existing.amount_inr } }),
        now,
      );
      db.exec("COMMIT;");
      const items = db.prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id").all(req.params.id);
      res.json({ estimate_items: items });
    } catch (error) { db.exec("ROLLBACK;"); throw error; }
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
    const policy = findVerifiedPolicy(db, policyNo, regNo);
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
  router.post("/claims", async (req, res, next) => {
    try {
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

      const rawLang = body.source_language;
      let sourceLanguage: SupportedLanguage = "en";
      if (rawLang !== undefined && rawLang !== null) {
        if (typeof rawLang !== "string" || !(SUPPORTED_LANGUAGES as readonly string[]).includes(rawLang)) {
          res.status(400).json({ error: `source_language must be one of: ${SUPPORTED_LANGUAGES.join(", ")}` });
          return;
        }
        sourceLanguage = rawLang as SupportedLanguage;
      }

      let damagedAreasJson: string | null = null;
      if (body.damaged_areas !== undefined && body.damaged_areas !== null) {
        if (!Array.isArray(body.damaged_areas) || !body.damaged_areas.every((z) => isStr(z))) {
          res.status(400).json({ error: "damaged_areas must be an array of non-empty strings" });
          return;
        }
        damagedAreasJson = JSON.stringify((body.damaged_areas as string[]).map((z) => z.trim()));
      }

      if (!isStr(policyNo) || !isStr(claimType) || !isValidPastOrTodayDate(incidentDate) || !isStr(description)) {
        res.status(400).json({
          error:
            "Required fields: policy_no (string), claim_type (accident|glass|flood|theft), incident_date (valid YYYY-MM-DD not in future), description (non-empty)",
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
      let garageName: string | null = null;
      let garageNetwork: boolean | null = null;
      if (body.garage_id !== undefined && body.garage_id !== null) {
        if (!isStr(body.garage_id)) {
          res.status(400).json({ error: "garage_id must be a string" });
          return;
        }
        const garage = db
          .prepare("SELECT garage_id, name, network FROM garages WHERE garage_id = ?")
          .get(body.garage_id) as { garage_id: string; name: string; network: number } | undefined;
        if (!garage) {
          res.status(400).json({ error: `Unknown garage_id: ${body.garage_id}` });
          return;
        }
        garageId = garage.garage_id;
        garageName = garage.name;
        garageNetwork = garage.network === 1;
      }

      // Optional supporting documents — stored only if supplied, deduplicated cleanly.
      const documents = body.documents_submitted;
      if (documents !== undefined) {
        if (!Array.isArray(documents) || !documents.every((d) => (DOC_TYPES as readonly string[]).includes(d as string))) {
          res.status(400).json({ error: `documents_submitted must be an array of: ${DOC_TYPES.join(", ")}` });
          return;
        }
      }
      const uniqueDocs = documents ? Array.from(new Set(documents as string[])) : [];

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

      const policy = db
        .prepare(
          `SELECT policy_no, vehicle_reg_no, vehicle_first_reg_date, idv_inr, start_date, end_date,
                  zero_dep_addon, ncb_percent, base_od_premium_inr
           FROM policies WHERE UPPER(TRIM(policy_no)) = ?`,
        )
        .get(normPolicy(policyNo)) as (PolicyRecord & { vehicle_reg_no: string }) | undefined;
      if (!policy) {
        res.status(422).json({ error: `Unknown policy_no: ${policyNo}` });
        return;
      }
      if (body.reg_no !== undefined && (!isStr(body.reg_no) || normReg(body.reg_no) !== normReg(policy.vehicle_reg_no))) {
        res.status(403).json({ error: "Vehicle registration does not match policy" });
        return;
      }

      // Prevent accidental rapid duplicate submissions of the exact same claim within 10 seconds.
      const now = istNow();
      const cleanDescription = description.trim();
      const recent = db
        .prepare(
          `SELECT claim_id, created_at FROM claims
           WHERE policy_no = ? AND claim_type = ? AND incident_date = ? AND TRIM(description) = ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(policy.policy_no, claimType, incidentDate, cleanDescription) as { claim_id: string; created_at: string } | undefined;
      if (recent) {
        const ageMs = Math.abs(Date.parse(now) - Date.parse(recent.created_at));
        if (!Number.isNaN(ageMs) && ageMs <= 10_000) {
          res.status(409).json({ error: "This claim was already submitted moments ago.", claim_id: recent.claim_id });
          return;
        }
      }

      let customClaimId: string | null = null;
      if (body.claim_id !== undefined && body.claim_id !== null) {
        if (!isStr(body.claim_id)) {
          res.status(400).json({ error: "claim_id must be a non-empty string when provided" });
          return;
        }
        customClaimId = body.claim_id.trim();
      }
      const reportedAt = isStr(body.reported_at) ? body.reported_at : now;

      let claimId = "";
      let translation!: ReturnType<typeof planClaimTranslation>;
      let triage!: ReturnType<typeof evaluateClaimTriage>;
      let pendingJobId: number | null = null;

      // Atomic IMMEDIATE transaction serializes ID allocation, Zero-Dep count, duplicate checks, triage, and persistence.
      db.exec("BEGIN IMMEDIATE;");
      try {
        if (customClaimId) {
          if (db.prepare("SELECT 1 FROM claims WHERE claim_id = ?").get(customClaimId)) {
            db.exec("ROLLBACK;");
            res.status(409).json({ error: `Claim ID already exists: ${customClaimId}` });
            return;
          }
          claimId = customClaimId;
        } else {
          claimId = nextClaimId(db);
        }

        // Plan translation synchronously (returns PENDING, SUCCESS from cache, UNAVAILABLE, or NOT_NEEDED).
        // Claim submission NEVER waits on external translation HTTP requests.
        translation = planClaimTranslation(
          db,
          sourceLanguage,
          cleanDescription,
          options.translationConfig,
        );

        triage = evaluateClaimTriage(db, {
          claim_id: claimId,
          policy,
          garage_network: garageNetwork,
          garage_name: garageName,
          claim_type: claimType,
          incident_date: incidentDate,
          reported_at: reportedAt,
          driver_had_valid_licence: declarations.driver_had_valid_licence,
          alcohol_involved: declarations.alcohol_involved,
          commercial_use: declarations.commercial_use,
          cause: declarations.cause.trim(),
          documents_submitted: uniqueDocs,
          estimate: ((estimate as EstimateLineInput[]) ?? []).map((e) => ({
            item: String(e.item).trim(),
            part_type: String(e.part_type),
            amount_inr: Number(e.amount_inr),
          })),
        });
        db.prepare(
          `INSERT INTO claims (
             claim_id, policy_no, garage_id, claim_type, incident_date, reported_at,
             description, driver_had_valid_licence, alcohol_involved, commercial_use,
             cause, status, status_updated_at, reminders_sent, last_reminder_at,
             approved_amount_inr, created_at,
             source_language, original_description, english_translation,
             translation_status, translation_error, translation_warning, translated_at, translation_provider, damaged_areas_json,
             triage_rule, triage_reason, flags_json, flag_details_json, decision_trace_json, triage_evaluated_at,
             estimated_payable_inr, gross_estimate_inr, depreciation_total_inr, prior_approved_claims, zero_dep_applied,
             ncb_at_stake_inr, depreciation_breakdown_json
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          claimId, policy.policy_no, garageId, claimType, incidentDate, reportedAt,
          cleanDescription,
          declarations.driver_had_valid_licence ? 1 : 0,
          declarations.alcohol_involved ? 1 : 0,
          declarations.commercial_use ? 1 : 0,
          declarations.cause.trim(),
          triage.status,
          now,
          triage.status === "FAST_TRACK_APPROVED" ? triage.estimated_payable_inr : null,
          now,
          translation.source_language,
          translation.original_description,
          translation.english_translation,
          translation.translation_status,
          translation.translation_error,
          translation.translation_warning,
          translation.translated_at,
          translation.translation_provider,
          damagedAreasJson,
          triage.triage_rule,
          triage.triage_reason,
          JSON.stringify(triage.flags),
          JSON.stringify(triage.flag_details),
          JSON.stringify(triage.decision_trace),
          triage.evaluated_at,
          triage.estimated_payable_inr,
          triage.gross_estimate_inr,
          triage.depreciation_total_inr,
          triage.prior_approved_claims,
          triage.zero_dep_applied ? 1 : 0,
          triage.ncb_at_stake_inr,
          JSON.stringify(triage.breakdown),
        );
        if (translation.needsAsyncJob) {
          const jobTx = db
            .prepare(
              `INSERT INTO translation_jobs (claim_id, source_language, source_text, status, attempts, created_at, updated_at)
               VALUES (?, ?, ?, 'PENDING', 0, ?, ?)`,
            )
            .run(claimId, translation.effectiveLanguage, translation.original_description, now, now);
          pendingJobId = Number(jobTx.lastInsertRowid);
        }
        for (const docType of uniqueDocs) {
          db.prepare("INSERT OR IGNORE INTO claim_documents (claim_id, doc_type) VALUES (?, ?)").run(claimId, docType);
        }
        for (const e of (estimate as Row[]) ?? []) {
          db.prepare(
            "INSERT OR IGNORE INTO claim_estimate_items (claim_id, item, part_type, amount_inr) VALUES (?, ?, ?, ?)",
          ).run(claimId, (e.item as string).trim(), e.part_type as string, e.amount_inr as number);
        }
        for (const notif of triage.notifications) {
          db.prepare(
            "INSERT INTO notification_outbox (claim_id, recipient, template, payload_json, status, created_at) VALUES (?, ?, ?, ?, 'SENT', ?)",
          ).run(claimId, notif.recipient, notif.template, JSON.stringify({ detail: notif.detail }), now);
        }
        db.prepare(
          "INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, customer_message, changed_at) VALUES (?, NULL, ?, 'system', ?, ?, ?)",
        ).run(
          claimId,
          triage.status,
          triage.triage_reason,
          triage.status === "REJECT_RECOMMENDED" ? null : "Claim submitted and assessed.",
          now,
        );
        db.prepare(
          "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'claim_created', 'customer', ?, ?)",
        ).run(
          claimId,
          JSON.stringify({
            policy_no: policy.policy_no,
            claim_type: claimType,
            garage_id: garageId,
            documents_submitted: uniqueDocs,
            triage_rule: triage.triage_rule,
            triaged_status: triage.status,
            flags: triage.flags,
            estimated_payable_inr: triage.estimated_payable_inr,
            source_language: translation.source_language,
            translation_status: translation.translation_status,
            translation_job_id: pendingJobId ?? undefined,
          }),
          now,
        );
        db.exec("COMMIT;");
      } catch (error) {
        db.exec("ROLLBACK;");
        throw error;
      }

      if (pendingJobId !== null) {
        const jobToRun = pendingJobId;
        setImmediate(() => {
          void processTranslationJob(db, claimId, jobToRun, options.translationConfig);
        });
      }

      res.status(201).json({
        claim_id: claimId,
        status: triage.status,
        flags: triage.flags,
        estimated_payable_inr: triage.estimated_payable_inr,
        missing_documents: triage.missing_documents,
        notifications: triage.notification_templates,
        triage_rule: triage.triage_rule,
        triage_reason: triage.triage_reason,
        ncb_at_stake_inr: triage.ncb_at_stake_inr,
        depreciation_breakdown: triage.breakdown,
        status_updated_at: now,
        policy_no: policy.policy_no,
        garage_id: garageId,
        documents_submitted: uniqueDocs,
        estimate: estimate ?? [],
        source_language: translation.source_language,
        translation_status: translation.translation_status,
        english_translation: translation.english_translation,
        translation_warning: translation.translation_warning,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- POST /api/translate (officer-only + rate-limited) ------------------
  router.post("/translate", async (req, res, next) => {
    try {
      if (!requireStrictOfficerRole(req, res)) return;
      const clientKey = req.ip || "local";
      if (!checkRateLimit(`preview:${clientKey}`, 20, 60_000)) {
        res.status(429).json({ error: "Rate limit exceeded for translation requests. Wait 60 seconds." });
        return;
      }
      const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
      if (!rawText) {
        res.status(400).json({ error: "Text to translate is required." });
        return;
      }
      if (rawText.length > MAX_TRANSLATION_INPUT_CHARS) {
        res.status(400).json({ error: `Text must be ${MAX_TRANSLATION_INPUT_CHARS} characters or less.` });
        return;
      }
      const sourceLang =
        typeof req.body?.source_language === "string" ? req.body.source_language.trim() : "auto";
      const outcome = await translateAnyLanguageToEnglish(
        db,
        rawText,
        sourceLang,
        options.translationConfig,
        req.body?.force === true,
      );
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  // --- POST /api/claims/:id/translate (officer retry with auth + rate limit) ---
  router.post("/claims/:id/translate", async (req, res, next) => {
    try {
      if (!requireStrictOfficerRole(req, res)) return;
      const claimId = String(req.params.id ?? "");
      const clientKey = req.ip || "local";
      if (
        !checkRateLimit(`claim-retry:${claimId}`, 5, 60_000) ||
        !checkRateLimit(`ip-retry:${clientKey}`, 20, 60_000)
      ) {
        res.status(429).json({ error: "Too many translation retry attempts. Please wait a minute." });
        return;
      }

      const claim = db
        .prepare("SELECT claim_id, source_language, original_description, description FROM claims WHERE claim_id = ?")
        .get(claimId) as
        | { claim_id: string; source_language: SupportedLanguage; original_description: string | null; description: string }
        | undefined;
      if (!claim) {
        res.status(404).json({ error: `Claim not found: ${claimId}` });
        return;
      }
      const sourceText = (claim.original_description || claim.description).trim().slice(0, MAX_TRANSLATION_INPUT_CHARS);
      const sourceLang: SupportedLanguage = (SUPPORTED_LANGUAGES as readonly string[]).includes(claim.source_language)
        ? claim.source_language
        : "en";

      const outcome = await translateIncidentDescription(
        db,
        sourceLang,
        sourceText,
        options.translationConfig,
        req.body?.force === true,
      );
      const now = istNow();
      const actor = resolveOfficerActor(req, "officer");

      db.exec("BEGIN;");
      try {
        db.prepare(
          `UPDATE claims
           SET english_translation = ?, translation_status = ?, translation_error = ?, translation_warning = ?, translated_at = ?, translation_provider = ?
           WHERE claim_id = ?`,
        ).run(
          outcome.english_translation,
          outcome.translation_status,
          outcome.translation_error,
          outcome.translation_warning,
          outcome.translated_at,
          outcome.translation_provider,
          claim.claim_id,
        );
        db.prepare(
          `INSERT INTO translation_jobs (claim_id, source_language, source_text, status, attempts, error, created_at, updated_at, completed_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        ).run(
          claim.claim_id,
          sourceLang,
          sourceText,
          outcome.translation_status,
          outcome.translation_error,
          now,
          now,
          outcome.translation_status === "SUCCESS" ? now : null,
        );
        db.prepare(
          "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'translation_attempted', ?, ?, ?)",
        ).run(
          claim.claim_id,
          actor,
          JSON.stringify({
            status: outcome.translation_status,
            cached: outcome.cached,
            warning: outcome.translation_warning ?? undefined,
            error: outcome.translation_error ?? undefined,
          }),
          now,
        );
        db.exec("COMMIT;");
      } catch (error) {
        db.exec("ROLLBACK;");
        throw error;
      }

      res.json({
        claim_id: claim.claim_id,
        ...outcome,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- GET /api/claims/:id -------------------------------------------------
  router.get("/claims/:id", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const claim = db.prepare(`SELECT c.*, p.holder_first_name, p.city AS policy_city, p.vehicle_make_model, p.vehicle_reg_no, p.vehicle_first_reg_date, p.idv_inr, p.start_date, p.end_date, p.zero_dep_addon, p.ncb_percent, p.base_od_premium_inr, g.name AS garage_name, g.network AS garage_network, g.city AS garage_city FROM claims c JOIN policies p ON p.policy_no=c.policy_no LEFT JOIN garages g ON g.garage_id=c.garage_id WHERE c.claim_id=?`).get(req.params.id) as Row | undefined;
    if (!claim) {
      res.status(404).json({ error: `Claim not found: ${req.params.id}` });
      return;
    }
    const claimId = claim.claim_id as string;
    const estimateItems = db
      .prepare("SELECT id, item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id = ? ORDER BY id")
      .all(claimId);
    const rawDocuments = db
      .prepare("SELECT id, doc_type, file_name, stored_path, mime_type, size_bytes, uploaded_at, validation_status, review_remark, reviewed_at, reviewed_by FROM claim_documents WHERE claim_id = ? ORDER BY id")
      .all(claimId) as Row[];
    const documents = rawDocuments.map((doc) =>
      sanitizeDocDto(doc, claimId, String(claim.policy_no), String(claim.vehicle_reg_no), true),
    );
    const photos = (db
      .prepare("SELECT id, file_name, mime_type, size_bytes, uploaded_at, validation_status, review_remark, reviewed_at, reviewed_by FROM claim_photos WHERE claim_id = ? ORDER BY id")
      .all(claimId) as Row[]).map((photo) => ({ ...photo, url: `/api/claims/${claimId}/evidence/${photo.id}?policy_no=${encodeURIComponent(String(claim.policy_no))}&reg_no=${encodeURIComponent(String(claim.vehicle_reg_no))}` }));
    const present = new Set((documents as Row[]).map((d) => String(d.doc_type)));
    if (photos.length > 0) present.add("PHOTOS");
    const requiredDocs = REQUIRED_DOCS_BY_TYPE[String(claim.claim_type)] ?? [];
    const missingDocuments = requiredDocs.filter((d) => !present.has(d));
    const history = db
      .prepare("SELECT from_status, to_status, actor, note, customer_message, changed_at FROM claim_status_history WHERE claim_id = ? ORDER BY changed_at, id")
      .all(claimId);
    const notes = db
      .prepare("SELECT id, note, author, visibility, created_at FROM claim_notes WHERE claim_id = ? ORDER BY created_at, id")
      .all(claimId);
    const auditTrail = (db
      .prepare("SELECT id, action, actor, payload_json, at FROM audit_log WHERE entity_type='claim' AND entity_id=? ORDER BY at, id")
      .all(claimId) as Row[]).map((entry) => ({
      id: entry.id,
      action: entry.action,
      actor: entry.actor,
      payload: entry.payload_json ? JSON.parse(String(entry.payload_json)) : null,
      at: entry.at,
    }));
    const outbox = db
      .prepare("SELECT id, recipient, template, payload_json, status, created_at FROM notification_outbox WHERE claim_id = ? ORDER BY created_at DESC, id DESC")
      .all(claimId) as Row[];
    const presentSet = new Set((documents as Row[]).map((d) => String(d.doc_type)));
    if (photos.length > 0) presentSet.add("PHOTOS");
    const policyForEval = db
      .prepare("SELECT policy_no, vehicle_first_reg_date, idv_inr, start_date, end_date, zero_dep_addon, ncb_percent, base_od_premium_inr FROM policies WHERE policy_no=?")
      .get(String(claim.policy_no)) as unknown as PolicyRecord;
    const liveEval = evaluateClaimTriage(db, {
      claim_id: claimId,
      policy: policyForEval,
      garage_network: claim.garage_id ? claim.garage_network === 1 : null,
      garage_name: (claim.garage_name as string | null) ?? null,
      claim_type: String(claim.claim_type),
      incident_date: String(claim.incident_date),
      reported_at: String(claim.reported_at),
      driver_had_valid_licence: claim.driver_had_valid_licence === 1,
      alcohol_involved: claim.alcohol_involved === 1,
      commercial_use: claim.commercial_use === 1,
      cause: String(claim.cause),
      documents_submitted: Array.from(presentSet),
      estimate: estimateItems as unknown as EstimateLineInput[],
    });
    const resolvedFlags = claim.flags_json ? JSON.parse(String(claim.flags_json)) : liveEval.flags;
    const resolvedFlagDetails = claim.flag_details_json ? JSON.parse(String(claim.flag_details_json)) : liveEval.flag_details;
    const resolvedDecisionTrace = claim.decision_trace_json ? JSON.parse(String(claim.decision_trace_json)) : null;
    const resolvedBreakdown = claim.depreciation_breakdown_json
      ? JSON.parse(String(claim.depreciation_breakdown_json))
      : liveEval.breakdown;
    const sla = computeClaimSlaState({
      status: String(claim.status),
      status_updated_at: String(claim.status_updated_at),
      reminders_sent: Number(claim.reminders_sent ?? 0),
      last_reminder_at: (claim.last_reminder_at as string | null) ?? null,
    });
    res.json({
      claim: {
        ...intBool(claim, [...CLAIM_BOOLS, "zero_dep_addon", "garage_network"]),
        age_days: computeClaimAgeDays(claim.reported_at),
      },
      estimate_items: estimateItems,
      documents,
      required_documents: requiredDocs,
      missing_documents: missingDocuments,
      photos,
      history,
      notes,
      audit_trail: auditTrail,
      triage: {
        has_intake_trace: Boolean(claim.triage_rule),
        is_seeded_historical: !claim.triage_rule,
        rule: (claim.triage_rule as string | null) ?? null,
        reason: (claim.triage_reason as string | null) ?? null,
        evaluated_at: (claim.triage_evaluated_at as string | null) ?? null,
        flags: resolvedFlags,
        flag_details: resolvedFlagDetails,
        decision_trace: resolvedDecisionTrace,
        gross_estimate_inr:
          typeof claim.gross_estimate_inr === "number"
            ? claim.gross_estimate_inr
            : liveEval.gross_estimate_inr,
        depreciation_total_inr:
          typeof claim.depreciation_total_inr === "number"
            ? claim.depreciation_total_inr
            : liveEval.depreciation_total_inr,
        estimated_payable_inr:
          typeof claim.estimated_payable_inr === "number"
            ? claim.estimated_payable_inr
            : liveEval.estimated_payable_inr,
        deductible_inr: liveEval.deductible_inr,
        ncb_at_stake_inr:
          typeof claim.ncb_at_stake_inr === "number"
            ? claim.ncb_at_stake_inr
            : liveEval.ncb_at_stake_inr,
        zero_dep_applied:
          typeof claim.zero_dep_applied === "number"
            ? claim.zero_dep_applied === 1
            : liveEval.zero_dep_applied,
        prior_approved_claims:
          typeof claim.prior_approved_claims === "number"
            ? claim.prior_approved_claims
            : liveEval.prior_approved_claims,
        car_age_months: liveEval.car_age_months,
        breakdown: resolvedBreakdown,
      },
      live_payout: {
        rule: liveEval.triage_rule,
        reason: liveEval.triage_reason,
        flags: liveEval.flags,
        flag_details: liveEval.flag_details,
        decision_trace: liveEval.decision_trace,
        gross_estimate_inr: liveEval.gross_estimate_inr,
        depreciation_total_inr: liveEval.depreciation_total_inr,
        estimated_payable_inr: liveEval.estimated_payable_inr,
        deductible_inr: liveEval.deductible_inr,
        ncb_at_stake_inr: liveEval.ncb_at_stake_inr,
        zero_dep_applied: liveEval.zero_dep_applied,
        prior_approved_claims: liveEval.prior_approved_claims,
        car_age_months: liveEval.car_age_months,
        breakdown: liveEval.breakdown,
      },
      sla,
      notifications: outbox.map((n) => ({
        ...n,
        payload: n.payload_json ? JSON.parse(String(n.payload_json)) : null,
      })),
    });
  });

  // --- Copilot (Level 3 Option 3B): AI-assisted officer review --------------
  registerCopilotRoutes(router, db, options.copilot ?? {});

  return router;
}
