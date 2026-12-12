// Controlled copilot tool registry (Level 3, Option 3B).
// Every tool is a narrow, read-only wrapper over existing services/repositories.
// The claim under investigation is bound SERVER-SIDE — model-supplied claim
// identifiers are ignored, so cross-customer access is impossible by design.
// No SQL, shell, filesystem or network tools exist in this registry.

import type { DatabaseSync } from "node:sqlite";
import { evaluateClaimTriage, computeClaimSlaState, type EstimateLineInput, type PolicyRecord } from "../triage.js";
import { REQUIRED_DOCS_BY_TYPE } from "../triage.js";
import { findClauses, searchClauses } from "../rules-catalog.js";
import { istNow } from "../time.js";

type Row = Record<string, unknown>;
type Json = Record<string, unknown>;

export interface ToolContext {
  db: DatabaseSync;
  claimId: string; // bound server-side from the URL, never from the model
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Json; // JSON-schema-ish descriptor validated before execution
  execute: (ctx: ToolContext, args: Row) => Json;
}

const ok = (data: Json): Json => ({ ok: true, ...data });

function loadClaimRow(db: DatabaseSync, claimId: string): Row {
  const claim = db
    .prepare(
      `SELECT c.*, p.holder_first_name, p.city AS policy_city, p.vehicle_make_model, p.vehicle_reg_no,
              p.vehicle_first_reg_date, p.idv_inr, p.start_date AS policy_start, p.end_date AS policy_end,
              p.zero_dep_addon, p.ncb_percent, p.base_od_premium_inr,
              g.name AS garage_name, g.city AS garage_city, g.network AS garage_network
       FROM claims c JOIN policies p ON p.policy_no = c.policy_no
       LEFT JOIN garages g ON g.garage_id = c.garage_id
       WHERE c.claim_id = ?`,
    )
    .get(claimId) as Row | undefined;
  if (!claim) throw new Error(`Claim not found: ${claimId}`);
  return claim;
}

function presentDocTypes(db: DatabaseSync, claimId: string): string[] {
  const docs = db.prepare("SELECT doc_type FROM claim_documents WHERE claim_id=?").all(claimId) as Array<{ doc_type: string }>;
  const photoCount = db.prepare("SELECT COUNT(*) AS n FROM claim_photos WHERE claim_id=?").get(claimId) as { n: number };
  const present = new Set(docs.map((d) => d.doc_type));
  if (photoCount.n > 0) present.add("PHOTOS");
  return Array.from(present);
}

function liveEvaluation(ctx: ToolContext, claim: Row) {  const policy = ctx.db
    .prepare(
      "SELECT policy_no, vehicle_first_reg_date, idv_inr, start_date, end_date, zero_dep_addon, ncb_percent, base_od_premium_inr FROM policies WHERE policy_no=?",
    )
    .get(String(claim.policy_no)) as unknown as PolicyRecord;
  const estimate = ctx.db
    .prepare("SELECT item, part_type, amount_inr FROM claim_estimate_items WHERE claim_id=? ORDER BY id")
    .all(ctx.claimId) as unknown as EstimateLineInput[];
  return evaluateClaimTriage(ctx.db, {
    claim_id: ctx.claimId,
    policy,
    garage_network: claim.garage_id ? claim.garage_network === 1 : null,
    garage_name: (claim.garage_name as string | null) ?? null,
    claim_type: String(claim.claim_type),
    incident_date: String(claim.incident_date),
    reported_at: String(claim.reported_at),
    driver_had_valid_licence: claim.driver_had_valid_licence === 1,
    alcohol_involved: claim.alcohol_involved === 1,
    commercial_use: claim.commercial_use === 1,
    cause: String(claim.cause),
    documents_submitted: presentDocTypes(ctx.db, ctx.claimId),
    estimate,
  });
}

export const COPILOT_TOOLS: ToolDef[] = [
  {
    name: "get_claim_details",
    description:
      "Retrieve the claim under review: reference, type, incident/report dates, description (with English translation if any), current status, customer declarations, garage info, and the stored automated assessment summary.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const c = loadClaimRow(ctx.db, ctx.claimId);
      return ok({
        claim: {
          claim_id: c.claim_id,
          policy_no: c.policy_no,
          claim_type: c.claim_type,
          incident_date: c.incident_date,
          reported_at: c.reported_at,
          status: c.status,
          status_updated_at: c.status_updated_at,
          description: c.description,
          english_translation: c.english_translation ?? null,
          translation_status: c.translation_status ?? null,
          damaged_areas: c.damaged_areas_json ? JSON.parse(String(c.damaged_areas_json)) : [],
          declarations: {
            driver_had_valid_licence: c.driver_had_valid_licence === 1,
            alcohol_involved: c.alcohol_involved === 1,
            commercial_use: c.commercial_use === 1,
            cause: c.cause,
          },
          garage: c.garage_id
            ? { id: c.garage_id, name: c.garage_name, city: c.garage_city, network: c.garage_network === 1 }
            : null,
          customer: { policy_no: c.policy_no, holder_first_name: c.holder_first_name, city: c.policy_city },
          vehicle: { make_model: c.vehicle_make_model, reg_no: c.vehicle_reg_no },
        },
      });
    },
  },
  {
    name: "get_policy_details",
    description:
      "Retrieve policy validity dates, vehicle details, IDV, zero-dep coverage, NCB percentage, base own-damage premium and the governing coverage clause references.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const c = loadClaimRow(ctx.db, ctx.claimId);
      const policy = ctx.db.prepare("SELECT * FROM policies WHERE policy_no=?").get(String(c.policy_no)) as Row;
      return ok({
        policy: {
          policy_no: policy.policy_no,
          holder_first_name: policy.holder_first_name,
          vehicle: { make_model: policy.vehicle_make_model, reg_no: policy.vehicle_reg_no, first_registration_date: policy.vehicle_first_reg_date },
          idv_inr: policy.idv_inr,
          start_date: policy.start_date,
          end_date: policy.end_date,
          zero_dep_addon: policy.zero_dep_addon === 1,
          ncb_percent: policy.ncb_percent,
          base_od_premium_inr: policy.base_od_premium_inr,
          coverage_clause_refs: ["COV-1", "COV-2", "PAY-3", "PAY-4"],
        },
      });
    },
  },
  {
    name: "get_claim_history",
    description:
      "Retrieve prior claims on THIS claim's policy only: incident dates, types, statuses and approval amounts, with duplicate-proximity indicators relative to the current incident date.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const c = loadClaimRow(ctx.db, ctx.claimId);
      const prior = ctx.db
        .prepare(
          "SELECT claim_id, claim_type, incident_date, status, approved_amount_inr, reported_at FROM claims WHERE policy_no=? AND claim_id<>? ORDER BY incident_date",
        )
        .all(String(c.policy_no), ctx.claimId) as Row[];
      const incidentMs = Date.parse(`${String(c.incident_date).slice(0, 10)}T00:00:00Z`);
      return ok({
        policy_no: c.policy_no,
        prior_claims: prior.map((p) => {
          const otherMs = Date.parse(`${String(p.incident_date).slice(0, 10)}T00:00:00Z`);
          const dayGap = Number.isNaN(incidentMs) || Number.isNaN(otherMs) ? null : Math.round(Math.abs(incidentMs - otherMs) / 86_400_000);
          return {
            ...p,
            days_from_current_incident: dayGap,
            duplicate_proximity: dayGap !== null && dayGap <= 3 && p.status !== "REJECTED" && p.status !== "AUTO_CLOSED",
          };
        }),
      });
    },
  },
  {
    name: "calculate_claim_payout",
    description:
      "Run the existing deterministic payout engine for this claim and return gross estimate, itemized depreciation, vehicle age, zero-dep eligibility, deductible, IDV cap, estimated payable amount and the triage decision trace. This is the ONLY authoritative payout source — never compute payouts yourself.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const claim = loadClaimRow(ctx.db, ctx.claimId);
      const ev = liveEvaluation(ctx, claim);
      return ok({
        payout: {
          gross_estimate_inr: ev.gross_estimate_inr,
          depreciation_total_inr: ev.depreciation_total_inr,
          deductible_inr: ev.deductible_inr,
          idv_inr: claim.idv_inr,
          estimated_payable_inr: ev.estimated_payable_inr,
          ncb_at_stake_inr: ev.ncb_at_stake_inr,
          car_age_months: ev.car_age_months,
          zero_dep_applied: ev.zero_dep_applied,
          prior_approved_claims: ev.prior_approved_claims,
          breakdown: ev.breakdown,
          assumptions: [
            "Computed by the deterministic rules engine (triage.ts) — not by the AI model.",
            "Estimated value for officer review; final settlement remains a human decision.",
          ],
        },
        triage: {
          rule: ev.triage_rule,
          reason: ev.triage_reason,
          status: ev.status,
          clause_refs: ["TRI-1", "PAY-1", "PAY-2", "PAY-4"],
        },
      });
    },
  },
  {
    name: "get_risk_flags",
    description:
      "Return the actual engine-generated risk flags with supporting values and rule explanations. Never speculate additional fraud allegations beyond these flags.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const claim = loadClaimRow(ctx.db, ctx.claimId);
      const ev = liveEvaluation(ctx, claim);
      return ok({
        flags: ev.flags,
        flag_details: ev.flag_details,
        clause_refs: ["FLG-1", "FLG-2", "FLG-3", "FLG-4", "FLG-5"],
        note: "Flags are engine-generated from deterministic thresholds. Do not invent additional allegations.",
      });
    },
  },
  {
    name: "check_claim_evidence",
    description:
      "Return required documents by claim type, present document tags, actual uploaded evidence metadata (type, size, validation state — never assumed authentic or readable), missing documents, and selected damage areas if captured.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const claim = loadClaimRow(ctx.db, ctx.claimId);
      const present = presentDocTypes(ctx.db, ctx.claimId);
      const required = REQUIRED_DOCS_BY_TYPE[String(claim.claim_type)] ?? [];
      const docs = (
        ctx.db
          .prepare("SELECT id, doc_type, file_name, mime_type, size_bytes, uploaded_at, validation_status, review_remark FROM claim_documents WHERE claim_id=? ORDER BY id")
          .all(ctx.claimId) as Row[]
      ).map((d) => ({
        id: d.id,
        doc_type: d.doc_type,
        file_name: d.file_name ?? null,
        mime_type: d.mime_type ?? null,
        size_bytes: d.size_bytes ?? null,
        uploaded_at: d.uploaded_at ?? null,
        validation_status: d.validation_status ?? "pending",
        review_remark: d.review_remark ?? null,
        has_file: Boolean(d.file_name),
      }));
      const photos = (
        ctx.db
          .prepare("SELECT id, file_name, mime_type, size_bytes, uploaded_at, validation_status FROM claim_photos WHERE claim_id=? ORDER BY id")
          .all(ctx.claimId) as Row[]
      ).map((p) => ({ ...p, note: "Image contents not machine-inspected; authenticity requires human review." }));
      return ok({
        claim_type: claim.claim_type,
        required_documents: required,
        present_documents: present,
        missing_documents: required.filter((d) => !present.includes(d)),
        documents: docs,
        photos,
        damaged_areas: claim.damaged_areas_json ? JSON.parse(String(claim.damaged_areas_json)) : [],
        clause_refs: ["DOC-1", "OPS-1"],
      });
    },
  },
  {
    name: "get_rule_references",
    description:
      "Search the versioned official rule catalog. Either provide clause_ids (e.g. ['TRI-1','PAY-2']) or a free-text query. Returns verified clause text — the only binding rule source.",
    parameters: {
      type: "object",
      properties: {
        clause_ids: { type: "array", items: { type: "string" }, description: "Exact clause identifiers" },
        query: { type: "string", description: "Free-text search, e.g. 'plastic depreciation' or 'auto close'" },
      },
      additionalProperties: false,
    },
    execute: (_ctx, args) => {
      const ids = Array.isArray(args.clause_ids) ? (args.clause_ids as unknown[]).filter((i): i is string => typeof i === "string") : [];
      const query = typeof args.query === "string" ? args.query : "";
      const clauses = ids.length > 0 ? findClauses(ids) : searchClauses(query);
      return ok({
        catalog_version: "see rule_clauses",
        clauses: ids.length === 0 ? clauses.slice(0, 4) : clauses,
        matched_clause_ids: clauses.map((c) => c.id),
      });
    },
  },
  {
    name: "get_claim_activity",
    description:
      "Retrieve this claim's investigation-relevant activity: status history, officer/customer notes, notification outbox records, current SLA state and recent audit events.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: (ctx) => {
      const claim = loadClaimRow(ctx.db, ctx.claimId);
      const history = ctx.db
        .prepare("SELECT from_status, to_status, actor, note, changed_at FROM claim_status_history WHERE claim_id=? ORDER BY changed_at, id")
        .all(ctx.claimId);
      const notes = ctx.db
        .prepare("SELECT note, author, visibility, created_at FROM claim_notes WHERE claim_id=? ORDER BY created_at, id")
        .all(ctx.claimId);
      const notifications = ctx.db
        .prepare("SELECT recipient, template, status, created_at FROM notification_outbox WHERE claim_id=? ORDER BY created_at DESC, id DESC LIMIT 20")
        .all(ctx.claimId);
      const audit = ctx.db
        .prepare("SELECT action, actor, at FROM audit_log WHERE entity_type='claim' AND entity_id=? ORDER BY at DESC, id DESC LIMIT 30")
        .all(ctx.claimId);
      const sla = computeClaimSlaState({
        status: String(claim.status),
        status_updated_at: String(claim.status_updated_at),
        reminders_sent: Number(claim.reminders_sent ?? 0),
        last_reminder_at: (claim.last_reminder_at as string | null) ?? null,
      });
      return ok({ history, notes, notifications, recent_audit: audit, sla_state: sla, evaluated_at: istNow() });
    },
  },
];

export const TOOL_BY_NAME = new Map(COPILOT_TOOLS.map((t) => [t.name, t]));

/**
 * Deterministic engine anchor for the investigation: runs the SAME live
 * evaluation as the calculate_claim_payout tool, so the recommendation's
 * payout figures always match what the officer sees from the tool — even for
 * claims whose stored assessment columns are stale or NULL.
 */
export function computeEngineAnchor(ctx: ToolContext): { payable: number; rule: string; status: string; flags: string[] } {
  const claim = loadClaimRow(ctx.db, ctx.claimId);
  const ev = liveEvaluation(ctx, claim);
  return { payable: ev.estimated_payable_inr, rule: ev.triage_rule ?? "R8", status: String(claim.status), flags: ev.flags ?? [] };
}

/** Validate model-supplied arguments against the tool's parameter schema. */
export function validateToolArgs(tool: ToolDef, args: unknown): Row | null {
  if (args === undefined || args === null) return {};
  if (typeof args !== "object" || Array.isArray(args)) return null;
  const row = args as Row;
  const schema = tool.parameters;
  const props = (schema.properties ?? {}) as Row;
  for (const [key, value] of Object.entries(row)) {
    if (!(key in props)) return null; // no arbitrary extra args
    const propType = String((props[key] as Row)?.type ?? "string");
    if (propType === "string" && typeof value !== "string") return null;
    if (propType === "array" && !Array.isArray(value)) return null;
    if (propType === "array" && (value as unknown[]).some((v) => typeof v !== "string")) return null;
  }
  for (const key of Object.keys(props)) {
    if (row[key] === undefined) row[key] = (props[key] as Row)?.default;
  }
  return row;
}
