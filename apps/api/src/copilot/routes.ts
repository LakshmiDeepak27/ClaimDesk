// Copilot API: officer-only endpoints for AI-assisted claim review.
// The agent can never mutate claim state — decisions only record officer intent.

import type { DatabaseSync } from "node:sqlite";
import type { IRouter, Request, Response, NextFunction } from "express-serve-static-core";
import { ensureOfficerAccess, resolveOfficerActor } from "../routes.js";
import { istNow } from "../time.js";
import {
  resolveLlmConfig,
  runCopilotInvestigation,
  makeGatewayClient,
  type LlmClient,
  type LlmConfig,
} from "./agent.js";

type Row = Record<string, unknown>;

const ELIGIBLE_STATUSES = new Set(["MANUAL_REVIEW", "SENIOR_REVIEW"]);

export interface CopilotRouteOptions {
  /** Test injection point: overrides the gateway client. */
  llmClient?: LlmClient;
  /** Test injection point: overrides config resolution (null = unconfigured). */
  llmConfig?: LlmConfig | null;
}

interface InvestigationRow extends Row {
  id: number;
  claim_id: string;
  officer_id: string;
  request_text: string;
  status: string;
  model: string;
  recommendation_json: string | null;
  edited_recommendation_json: string | null;
  trace_json: string;
  iterations: number;
  tool_calls: number;
  error: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
}

function serializeInvestigation(row: InvestigationRow) {
  return {
    id: row.id,
    claim_id: row.claim_id,
    officer_id: row.officer_id,
    request: row.request_text,
    status: row.status,
    model: row.model,
    recommendation: row.recommendation_json ? JSON.parse(row.recommendation_json) : null,
    edited_recommendation: row.edited_recommendation_json ? JSON.parse(row.edited_recommendation_json) : null,
    trace: JSON.parse(row.trace_json) as unknown[],
    iterations: row.iterations,
    tool_calls: row.tool_calls,
    error: row.error,
    created_at: row.created_at,
    decided_at: row.decided_at,
    decision_note: row.decision_note,
  };
}

export function registerCopilotRoutes(
  router: IRouter,
  db: DatabaseSync,
  options: CopilotRouteOptions = {},
): void {
  // Officer asks the copilot to investigate the selected claim.
  router.post("/claims/:id/copilot/investigate", async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!ensureOfficerAccess(req, res)) return;
      const claimId = String(req.params.id ?? "");
      const requestText = typeof req.body?.request === "string" ? req.body.request.trim().slice(0, 500) : "";
      if (!requestText) {
        res.status(400).json({ error: "Provide a request for the copilot (max 500 characters)" });
        return;
      }
      const claim = db.prepare("SELECT status FROM claims WHERE claim_id=?").get(claimId) as { status: string } | undefined;
      if (!claim) {
        res.status(404).json({ error: `Claim not found: ${claimId}` });
        return;
      }
      if (!ELIGIBLE_STATUSES.has(claim.status)) {
        res.status(409).json({
          error: `Copilot review is available only for MANUAL_REVIEW or SENIOR_REVIEW claims (current: ${claim.status})`,
        });
        return;
      }

      const officer = resolveOfficerActor(req, "officer");
      const now = istNow();
      const config = options.llmConfig !== undefined ? options.llmConfig : resolveLlmConfig();

      if (!config) {
        // Graceful degradation: persist the failed attempt for audit history.
        const inserted = db
          .prepare(
            `INSERT INTO copilot_investigations
             (claim_id, officer_id, request_text, status, model, recommendation_json, trace_json, iterations, tool_calls, error, created_at)
             VALUES (?, ?, ?, 'failed', 'unconfigured', NULL, ?, 0, 0, ?, ?)`,
          )
          .run(
            claimId,
            officer,
            requestText,
            JSON.stringify([{ step: 1, type: "error", detail: "LLM gateway not configured" }]),
            "AI gateway is not configured. Set CLAIMDESK_COPILOT_APPROVED=true and CLAIMDESK_LLM_API_KEY.",
            now,
          );
        db.prepare(
          "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'copilot_investigation_failed', ?, ?, ?)",
        ).run(claimId, officer, JSON.stringify({ investigation_id: Number(inserted.lastInsertRowid), reason: "not_configured" }), now);
        res.status(503).json({
          error: "AI gateway is not configured for this environment.",
          investigation_id: Number(inserted.lastInsertRowid),
          hint: "Set CLAIMDESK_COPILOT_APPROVED=true and CLAIMDESK_LLM_API_KEY (server-side only).",
        });
        return;
      }

      const client = options.llmClient ?? makeGatewayClient(config);
      const result = await runCopilotInvestigation(
        { db, claimId },
        requestText,
        client,
        config.model,
      );

      const status = result.status; // 'completed' | 'failed'
      const inserted = db
        .prepare(
          `INSERT INTO copilot_investigations
           (claim_id, officer_id, request_text, status, model, recommendation_json, trace_json, iterations, tool_calls, error, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          claimId,
          officer,
          requestText,
          status,
          result.model,
          result.recommendation ? JSON.stringify(result.recommendation) : null,
          JSON.stringify(result.trace),
          result.iterations,
          result.tool_calls,
          result.error,
          now,
        );
      const investigationId = Number(inserted.lastInsertRowid);
      db.prepare(
        "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'copilot_investigation', ?, ?, ?)",
      ).run(
        claimId,
        officer,
        JSON.stringify({
          investigation_id: investigationId,
          status,
          iterations: result.iterations,
          tool_calls: result.tool_calls,
          model: result.model,
          recommendation_action: result.recommendation?.recommended_action.action ?? undefined,
        }),
        now,
      );

      const row = db
        .prepare("SELECT * FROM copilot_investigations WHERE id=?")
        .get(investigationId) as InvestigationRow;
      res.status(status === "completed" ? 201 : 200).json({
        investigation: serializeInvestigation(row),
      });
    } catch (err) {
      next(err);
    }
  });

  // Investigation history for the selected claim.
  router.get("/claims/:id/copilot/investigations", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const rows = db
      .prepare("SELECT * FROM copilot_investigations WHERE claim_id=? ORDER BY id DESC LIMIT 30")
      .all(String(req.params.id ?? "")) as InvestigationRow[];
    res.json({ investigations: rows.map(serializeInvestigation) });
  });

  // Officer decision: accept, edit (accept with modifications), or dismiss.
  // Records human intent — never changes claim status or money automatically.
  router.post("/copilot/investigations/:invId/decision", (req, res) => {
    if (!ensureOfficerAccess(req, res)) return;
    const invId = Number(req.params.invId);
    if (!Number.isInteger(invId) || invId <= 0) {
      res.status(400).json({ error: "Invalid investigation id" });
      return;
    }
    const row = db.prepare("SELECT * FROM copilot_investigations WHERE id=?").get(invId) as InvestigationRow | undefined;
    if (!row) {
      res.status(404).json({ error: "Investigation not found" });
      return;
    }
    if (row.status !== "completed") {
      res.status(409).json({ error: `Only completed investigations can be decided (current: ${row.status})` });
      return;
    }
    const decision = req.body?.decision;
    if (decision !== "accepted" && decision !== "edited" && decision !== "dismissed") {
      res.status(400).json({ error: "decision must be 'accepted', 'edited' or 'dismissed'" });
      return;
    }
    const note = typeof req.body?.decision_note === "string" ? req.body.decision_note.trim().slice(0, 1000) : "";
    const editedRecommendation =
      decision === "edited" && req.body?.edited_recommendation && typeof req.body.edited_recommendation === "object"
        ? JSON.stringify(req.body.edited_recommendation)
        : null;
    if (decision === "edited" && !editedRecommendation) {
      res.status(400).json({ error: "edited_recommendation object is required when decision is 'edited'" });
      return;
    }
    const now = istNow();
    const officer = resolveOfficerActor(req, "officer");
    db.exec("BEGIN;");
    try {
      db.prepare(
        "UPDATE copilot_investigations SET status=?, decided_at=?, decision_note=?, edited_recommendation_json=? WHERE id=?",
      ).run(decision, now, note || null, editedRecommendation, invId);
      db.prepare(
        "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'copilot_decision', ?, ?, ?)",
      ).run(
        row.claim_id,
        officer,
        JSON.stringify({
          investigation_id: invId,
          decision,
          decision_note: note || undefined,
          edited: decision === "edited",
        }),
        now,
      );
      db.exec("COMMIT;");
    } catch (error) {
      db.exec("ROLLBACK;");
      throw error;
    }
    const updated = db.prepare("SELECT * FROM copilot_investigations WHERE id=?").get(invId) as InvestigationRow;
    res.json({ investigation: serializeInvestigation(updated) });
  });

  // Non-secret capability probe for the UI.
  router.get("/copilot/config", (_req, res) => {
    const config = options.llmConfig !== undefined ? options.llmConfig : resolveLlmConfig();
    res.json({ configured: Boolean(config), model: config?.model ?? null });
  });
}
