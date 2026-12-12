// Claims Reviewer Copilot panel (Level 3, Option 3B).
// Officer-controlled AI investigation: run, inspect the tool trace, review the
// grounded recommendation, edit the customer draft, accept / edit / dismiss.
// The copilot never changes claim state — only this panel records decisions.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  decideCopilotInvestigation,
  fetchCopilotConfig,
  fetchCopilotInvestigations,
  runCopilotInvestigation,
  type CopilotInvestigation,
  type CopilotRecommendation,
} from "../api";

const DEFAULT_REQUEST = "Review this claim and explain what I should do next.";

const ACTION_LABELS: Record<string, string> = {
  request_missing_documents: "Request missing documents",
  escalate_to_senior_review: "Escalate to senior review",
  request_customer_confirmation: "Request customer confirmation",
  recommend_rejection_review: "Recommend rejection review",
  continue_manual_review: "Continue manual review",
  proceed_to_approval_check: "Proceed to approval check",
};

function Rupees({ value }: { value: number }) {
  return <>₹{value.toLocaleString("en-IN")}</>;
}

function ClauseChips({ refs }: { refs: string[] }) {
  if (refs.length === 0) return null;
  return (
    <span className="copilot-clause-row">
      {refs.map((ref) => (
        <code key={ref} className="copilot-clause-chip">
          {ref}
        </code>
      ))}
    </span>
  );
}

function RecommendationCard({
  rec,
  onEdited,
  busy,
}: {
  rec: CopilotRecommendation;
  onEdited: (edited: CopilotRecommendation, note: string) => void;
  busy: boolean;
}) {
  const [draft, setDraft] = useState(rec.customer_message_draft);
  const [rationale, setRationale] = useState(rec.recommended_action.rationale);
  const [note, setNote] = useState("");
  const dirty = draft !== rec.customer_message_draft || rationale !== rec.recommended_action.rationale;

  return (
    <div className="copilot-rec">
      <header className="copilot-rec-head">
        <h4>Recommendation</h4>
        <span className={`copilot-confidence copilot-confidence-${rec.confidence}`}>
          {rec.confidence} confidence
        </span>
      </header>

      <p className="copilot-summary">{rec.executive_summary}</p>

      <dl className="copilot-grid">
        <div>
          <dt>Why it needs review</dt>
          <dd>{rec.review_reason || "—"}</dd>
        </div>
        <div>
          <dt>Policy findings</dt>
          <dd>{rec.policy_findings || "—"}</dd>
        </div>
        <div>
          <dt>Engine payout (authoritative)</dt>
          <dd>
            <strong className="copilot-payout">
              <Rupees value={rec.payout_assessment.engine_estimated_payable_inr} />
            </strong>{" "}
            · rule {rec.payout_assessment.engine_rule}
            {rec.payout_assessment.explanation ? ` — ${rec.payout_assessment.explanation}` : ""}
          </dd>
        </div>
        <div>
          <dt>Risk flags</dt>
          <dd>
            {rec.risk_assessment.flags.length > 0 ? (
              <>
                <span className="copilot-flag-row">
                  {rec.risk_assessment.flags.map((f) => (
                    <code key={f} className="copilot-flag-chip">
                      {f}
                    </code>
                  ))}
                </span>
                {rec.risk_assessment.explanation}
              </>
            ) : (
              "None raised by the engine"
            )}
          </dd>
        </div>
        <div>
          <dt>Evidence</dt>
          <dd>
            {rec.evidence_assessment.missing_documents.length > 0
              ? `Missing: ${rec.evidence_assessment.missing_documents.join(", ")}. `
              : "All required documents present. "}
            {rec.evidence_assessment.concerns}
          </dd>
        </div>
      </dl>

      <div className="copilot-action-box">
        <span className="copilot-action-label">
          {ACTION_LABELS[rec.recommended_action.action] ?? rec.recommended_action.action}
        </span>
        <ClauseChips refs={rec.recommended_action.clause_refs} />
        <label className="copilot-field">
          <span>Action rationale (editable)</span>
          <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} rows={2} />
        </label>
      </div>

      <label className="copilot-field">
        <span>
          Customer message draft{" "}
          <em>machine-assisted — review before sending via the message flow</em>
        </span>
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} />
      </label>

      {rec.limitations.length > 0 && (
        <div className="copilot-limitations">
          <span>Could not verify:</span>
          <ul>
            {rec.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      )}

      <footer className="copilot-decisions">
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() => onEdited({ ...rec, customer_message_draft: draft, recommended_action: { ...rec.recommended_action, rationale } }, note)}
        >
          {dirty ? "Save edits" : "Accept recommendation"}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() => onEdited({ ...rec, customer_message_draft: draft, recommended_action: { ...rec.recommended_action, rationale } }, note)}
          hidden={!dirty}
        >
          Save as edited
        </button>
        <button
          type="button"
          className="btn ghost danger"
          disabled={busy}
          onClick={() => onEdited(rec, note)}
          hidden={dirty}
        >
          Dismiss
        </button>
        <input
          type="text"
          className="copilot-note-input"
          placeholder="Decision note (optional, audited)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
        />
      </footer>
    </div>
  );
}

export function CopilotPanel({
  claimId,
  onDecided,
}: {
  claimId: string;
  onDecided?: () => void;
}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [request, setRequest] = useState(DEFAULT_REQUEST);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [active, setActive] = useState<CopilotInvestigation | null>(null);
  const [history, setHistory] = useState<CopilotInvestigation[]>([]);
  const [openTrace, setOpenTrace] = useState(false);
  const [decidingBusy, setDecidingBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetchCopilotInvestigations(claimId);
      setHistory(res.investigations);
      const latestCompleted = res.investigations.find((i) => i.status === "completed");
      if (latestCompleted && (!active || active.id < latestCompleted.id)) {
        // keep current selection stable; only auto-select when nothing selected
        setActive((cur) => cur ?? latestCompleted);
      }
    } catch {
      /* history is non-critical */
    }
  }, [claimId, active]);

  useEffect(() => {
    let live = true;
    setConfigured(null);
    setActive(null);
    setHistory([]);
    setError("");
    setFeedback("");
    setOpenTrace(false);
    fetchCopilotConfig()
      .then((c) => {
        if (live) {
          setConfigured(c.configured);
          setModel(c.model);
        }
      })
      .catch(() => live && setConfigured(false));
    loadHistory();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimId]);

  useEffect(() => {
    if (running) {
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [running]);

  const run = async () => {
    setRunning(true);
    setError("");
    setFeedback("");
    try {
      const res = await runCopilotInvestigation(claimId, request.trim() || DEFAULT_REQUEST);
      setActive(res.investigation);
      setOpenTrace(res.investigation.status === "failed");
      await loadHistory();
      onDecided?.();
    } catch (e) {
      setError((e as Error).message);
      await loadHistory();
    } finally {
      setRunning(false);
    }
  };

  const decide = async (decision: "accepted" | "edited" | "dismissed", edited?: CopilotRecommendation, note = "") => {
    if (!active) return;
    setDecidingBusy(true);
    setFeedback("");
    try {
      const payload =
        decision === "edited"
          ? { edited_recommendation: edited, decision_note: note }
          : { decision_note: note };
      const res = await decideCopilotInvestigation(active.id, decision, payload);
      setActive(res.investigation);
      setFeedback(
        decision === "dismissed"
          ? "Recommendation dismissed — recorded in the audit trail."
          : decision === "edited"
            ? "Edited recommendation saved — recorded in the audit trail."
            : "Recommendation accepted — recorded in the audit trail.",
      );
      onDecided?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDecidingBusy(false);
    }
  };

  const rec = active?.recommendation ?? null;
  const decided = active && ["accepted", "edited", "dismissed"].includes(active.status);

  return (
    <section className="copilot-panel" aria-label="Claims reviewer copilot">
      <header className="copilot-head">
        <div>
          <h3>Reviewer Copilot</h3>
          <p className="copilot-sub">
            AI-assisted investigation with controlled tools. It recommends — <strong>you decide</strong>. It can never
            approve payments, settle or reject claims.
          </p>
        </div>
        {model && <span className="copilot-model-chip">{model}</span>}
      </header>

      <div className="copilot-ask">
        <label className="copilot-field">
          <span>What should the copilot investigate?</span>
          <input
            type="text"
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            maxLength={500}
            placeholder={DEFAULT_REQUEST}
          />
        </label>
        <button type="button" className="btn primary copilot-run" onClick={run} disabled={running || configured === false}>
          {running ? `Investigating… ${elapsed}s` : "Run investigation"}
        </button>
      </div>

      {configured === false && (
        <div className="copilot-state warn">
          AI gateway is not configured in this environment. The copilot needs server-side
          <code> CLAIMDESK_COPILOT_APPROVED=true</code> and <code>CLAIMDESK_LLM_API_KEY</code>. All other claim tools
          keep working without it.
        </div>
      )}
      {running && (
        <div className="copilot-state progress" role="status">
          <span className="copilot-spinner" aria-hidden />
          Gathering claim facts with controlled tools (max {12} tool calls, {8} steps)…
        </div>
      )}
      {error && <div className="copilot-state error">{error}</div>}
      {feedback && <div className="copilot-state ok">{feedback}</div>}

      {active && (
        <article className="copilot-result">
          <header className="copilot-result-head">
            <span className={`copilot-status-chip status-${active.status}`}>
              {active.status.replaceAll("_", " ")}
            </span>
            <span className="copilot-meta">
              {active.tool_calls} tool calls · {active.iterations} steps · {active.created_at}
            </span>
            <button type="button" className="link-btn" onClick={() => setOpenTrace((v) => !v)}>
              {openTrace ? "Hide" : "Show"} investigation trace
            </button>
          </header>

          {openTrace && (
            <ol className="copilot-trace">
              {active.trace.map((entry) => (
                <li key={entry.step} className={`trace-${entry.type}`}>
                  {entry.type === "tool" && (
                    <>
                      <code>{entry.tool}</code>
                      <span>{entry.result_summary ?? "executed"}</span>
                    </>
                  )}
                  {entry.type === "error" && <span>⚠ {entry.detail ?? "blocked"}</span>}
                  {entry.type === "model" && <span>{entry.detail ?? "model step"}</span>}
                </li>
              ))}
            </ol>
          )}

          {active.error && <div className="copilot-state error">{active.error}</div>}

          {rec && !decided && (
            <RecommendationCard rec={rec} busy={decidingBusy} onEdited={(edited, note) => {
              const editedOnly =
                edited.customer_message_draft !== rec.customer_message_draft ||
                edited.recommended_action.rationale !== rec.recommended_action.rationale;
              void decide(editedOnly ? "edited" : "accepted", edited, note);
            }} />
          )}

          {rec && decided && (
            <div className="copilot-rec readonly">
              <p className="copilot-summary">{rec.executive_summary}</p>
              {active.edited_recommendation && (
                <div className="copilot-action-box">
                  <span className="copilot-action-label">Officer-edited version</span>
                  <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
                    {active.edited_recommendation.recommended_action.rationale}
                  </p>
                  {active.edited_recommendation.customer_message_draft !== rec.customer_message_draft && (
                    <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
                      <strong>Draft: </strong>
                      {active.edited_recommendation.customer_message_draft}
                    </p>
                  )}
                </div>
              )}
              <p className="copilot-decision-note">
                Decision recorded: <strong>{active.status}</strong>
                {active.decision_note ? ` — “${active.decision_note}”` : ""} at {active.decided_at}.
              </p>
            </div>
          )}
        </article>
      )}

      {history.length > 0 && (
        <div className="copilot-history">
          <h4>Past investigations</h4>
          <ul>
            {history.map((inv) => (
              <li key={inv.id}>
                <button
                  type="button"
                  className={active?.id === inv.id ? "active" : ""}
                  onClick={() => {
                    setActive(inv);
                    setOpenTrace(false);
                    setFeedback("");
                    setError("");
                  }}
                >
                  <span className={`copilot-status-chip status-${inv.status}`}>{inv.status}</span>
                  <span className="hist-request">{inv.request}</span>
                  <span className="hist-meta">
                    {inv.tool_calls} tools · {inv.created_at}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
