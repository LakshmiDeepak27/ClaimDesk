// Level 3 (Option 3B) Claims Reviewer Copilot tests.
// All LLM interactions use an injected fake client — the suite is fully
// offline and deterministic. The real gateway path is exercised separately.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../dist/server.js";
import { migrate } from "../dist/db.js";
import { seedIfEmpty } from "../dist/seed.js";

let tmpRoot;
let db;
let server;
let baseUrl;

// Server-bound app WITHOUT copilot config (graceful degradation path) and one
// WITH an injected fake LLM client (bounded-loop path).
let appNoConfig;
let appFake;

const OFFICER = { "X-ClaimDesk-Role": "officer", "Content-Type": "application/json" };

async function req(app, path, opts = {}) {
  const srv = app.__testServer;
  const port = srv.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api${path}`, opts);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

/** Fake LLM script runner: yields queued messages in order. */
function fakeClient(steps) {
  let i = 0;
  const calls = [];
  const fn = async (payload) => {
    calls.push(payload);
    const step = steps[Math.min(i, steps.length - 1)];
    i += 1;
    return typeof step === "function" ? step(payload, calls.length) : step;
  };
  fn.calls = calls;
  return fn;
}

const toolCall = (id, name, args = {}) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

const finalJson = (overrides = {}) =>
  JSON.stringify({
    executive_summary: "Engine assessment reviewed with controlled tools.",
    current_status: "MANUAL_REVIEW",
    review_reason: "Requires officer verification of estimate and documents.",
    policy_findings: "Policy active on incident date (COV-1); zero-dep available (PAY-3).",
    payout_assessment: {
      // Deliberately WRONG — the server must replace it with the engine value.
      engine_estimated_payable_inr: 999999,
      engine_rule: "R-FAKE",
      explanation: "Model echo that must be overridden by the deterministic engine.",
    },
    risk_assessment: { flags: ["INVENTED_FRAUD_FLAG"], explanation: "Model-invented flag that must be dropped." },
    evidence_assessment: { missing_documents: [], concerns: "Photos not machine-inspected." },
    recommended_action: {
      action: "continue_manual_review",
      rationale: "Await officer confirmation of estimate items.",
      clause_refs: ["TRI-1", "PAY-2"],
    },
    customer_message_draft: "Thank you for your claim. We are reviewing it and will update you shortly.",
    confidence: "medium",
    limitations: ["Photo contents were not visually inspected."],
    ...overrides,
  });

before(async () => {
  tmpRoot = mkdtempSync(join(tmpdir(), "claimdesk-copilot-"));
  db = new DatabaseSync(join(tmpRoot, "test.db"));
  migrate(db);
  seedIfEmpty(db);

  appNoConfig = createApp(db);
  appFake = createApp(db, {
    copilot: {
      llmConfig: { baseUrl: "http://fake-gateway.invalid", apiKey: "test-key", model: "fake-model-1" },
      llmClient: fakeClient([
        { role: "assistant", content: null, tool_calls: [toolCall("c1", "get_claim_details")] },
        { role: "assistant", content: null, tool_calls: [toolCall("c2", "calculate_claim_payout")] },
        { role: "assistant", content: finalJson() },
      ]),
    },
  });

  for (const app of [appNoConfig, appFake]) {
    app.__testServer = createServer(app);
    await new Promise((resolve) => app.__testServer.listen(0, "127.0.0.1", resolve));
  }
  const port = appFake.__testServer.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  for (const app of [appNoConfig, appFake]) {
    if (app.__testServer) await new Promise((resolve) => app.__testServer.close(resolve));
  }
  db.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

const seedClaim = () =>
  db.prepare("SELECT claim_id, estimated_payable_inr, triage_rule FROM claims WHERE status='MANUAL_REVIEW' ORDER BY claim_id LIMIT 1").get();

describe("copilot config probe", () => {
  it("reports unconfigured without env/approval flags", async () => {
    const { status, body } = await req(appNoConfig, "/copilot/config");
    assert.equal(status, 200);
    assert.equal(body.configured, false);
    assert.equal(body.model, null);
  });

  it("reports configured + model when copilot options injected", async () => {
    const { status, body } = await req(appFake, "/copilot/config");
    assert.equal(status, 200);
    assert.equal(body.configured, true);
    assert.equal(body.model, "fake-model-1");
  });
});

describe("copilot investigation", () => {
  it("rejects non-officer callers", async () => {
    const claim = seedClaim();
    const { status } = await req(appNoConfig, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: { "X-ClaimDesk-Role": "customer", "Content-Type": "application/json" },
      body: JSON.stringify({ request: "review" }),
    });
    assert.equal(status, 403);
  });

  it("degrades gracefully (503 + persisted failure) when gateway is not configured", async () => {
    const claim = seedClaim();
    const { status, body } = await req(appNoConfig, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "review please" }),
    });
    assert.equal(status, 503);
    assert.match(body.error, /not configured/i);
    const row = db.prepare("SELECT status, model, error FROM copilot_investigations WHERE id=?").get(body.investigation_id);
    assert.equal(row.status, "failed");
    assert.equal(row.model, "unconfigured");
    const audit = db
      .prepare("SELECT action FROM audit_log WHERE entity_type='claim' AND entity_id=? AND action='copilot_investigation_failed'")
      .get(claim.claim_id);
    assert.ok(audit, "audit row for failed investigation");
  });

  it("rejects empty requests and ineligible claim statuses", async () => {
    const claim = seedClaim();
    const empty = await req(appFake, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "   " }),
    });
    assert.equal(empty.status, 400);

    const ineligible = db
      .prepare("SELECT claim_id FROM claims WHERE status NOT IN ('MANUAL_REVIEW','SENIOR_REVIEW') LIMIT 1")
      .get();
    const bad = await req(appFake, `/claims/${ineligible.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "review" }),
    });
    assert.equal(bad.status, 409);
    assert.match(bad.body.error, /MANUAL_REVIEW or SENIOR_REVIEW/);
  });

  it("runs a bounded tool-calling investigation and enforces server-bound claim + engine payout", async () => {
    const claim = seedClaim();
    const { status, body } = await req(appFake, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "Review this claim and tell me what to do." }),
    });
    assert.equal(status, 201);
    const inv = body.investigation;
    assert.equal(inv.status, "completed");
    assert.equal(inv.model, "fake-model-1");

    // Claim binding: the model's echoed reference is overridden server-side.
    assert.equal(inv.recommendation.claim_reference, claim.claim_id);

    // Deterministic engine payout is authoritative — the fake echoed 999999.
    const payable = inv.recommendation.payout_assessment.engine_estimated_payable_inr;
    assert.notEqual(payable, 999999, "model-echoed payout must be replaced by the engine value");
    assert.ok(Number.isInteger(payable) && payable >= 0, `engine payout is a sane figure (got ${payable})`);
    assert.match(inv.recommendation.payout_assessment.engine_rule, /^R\d$/, `engine rule from the live evaluation (got ${inv.recommendation.payout_assessment.engine_rule})`);

    // Invented risk flags are dropped; only engine-reported flags can appear.
    // (This claim's engine flags may be non-empty, but the invented one never survives.)
    assert.ok(!inv.recommendation.risk_assessment.flags.includes("INVENTED_FRAUD_FLAG"));

    // Trace shows actual tool execution.
    const toolSteps = inv.trace.filter((t) => t.type === "tool");
    assert.deepEqual(
      toolSteps.map((t) => t.tool),
      ["get_claim_details", "calculate_claim_payout"],
    );
    assert.equal(inv.tool_calls, 2);

    // Persisted + audited.
    const row = db.prepare("SELECT status, recommendation_json, trace_json FROM copilot_investigations WHERE id=?").get(inv.id);
    assert.equal(row.status, "completed");
    assert.equal(JSON.parse(row.recommendation_json).payout_assessment.engine_estimated_payable_inr, payable);
    const audit = db
      .prepare("SELECT action FROM audit_log WHERE entity_type='claim' AND entity_id=? AND action='copilot_investigation'")
      .get(claim.claim_id);
    assert.ok(audit, "audit row for investigation");
  });

  it("blocks tools outside the allowlist and continues the investigation", async () => {
    const client = fakeClient([
      { role: "assistant", content: null, tool_calls: [toolCall("x1", "run_sql", { query: "DROP TABLE claims" })] },
      { role: "assistant", content: finalJson() },
    ]);
    const app = createApp(db, {
      copilot: { llmConfig: { baseUrl: "http://x", apiKey: "k", model: "m" }, llmClient: client },
    });
    app.__testServer = createServer(app);
    await new Promise((r) => app.__testServer.listen(0, "127.0.0.1", r));
    try {
      const claim = seedClaim();
      const { status, body } = await req(app, `/claims/${claim.claim_id}/copilot/investigate`, {
        method: "POST",
        headers: OFFICER,
        body: JSON.stringify({ request: "review" }),
      });
      assert.equal(status, 201);
      const blocked = body.investigation.trace.find((t) => t.type === "error");
      assert.ok(blocked, "blocked entry exists");
      assert.match(blocked.detail, /not in allowlist/);
      assert.equal(body.investigation.status, "completed");
    } finally {
      await new Promise((r) => app.__testServer.close(r));
    }
  });

  it("repairs one invalid JSON response and still completes", async () => {
    const client = fakeClient([
      { role: "assistant", content: "I could not decide, sorry." },
      { role: "assistant", content: finalJson() },
    ]);
    const app = createApp(db, {
      copilot: { llmConfig: { baseUrl: "http://x", apiKey: "k", model: "m" }, llmClient: client },
    });
    app.__testServer = createServer(app);
    await new Promise((r) => app.__testServer.listen(0, "127.0.0.1", r));
    try {
      const claim = seedClaim();
      const { status, body } = await req(app, `/claims/${claim.claim_id}/copilot/investigate`, {
        method: "POST",
        headers: OFFICER,
        body: JSON.stringify({ request: "review" }),
      });
      assert.equal(status, 201);
      assert.equal(body.investigation.status, "completed");
      const repair = body.investigation.trace.find((t) => t.detail && t.detail.includes("not valid final JSON"));
      assert.ok(repair, "repair nudge recorded in trace");
    } finally {
      await new Promise((r) => app.__testServer.close(r));
    }
  });

  it("aborts safely when the model repeats identical tool calls", async () => {
    const client = fakeClient([
      { role: "assistant", content: null, tool_calls: [toolCall("r1", "get_claim_details")] },
      { role: "assistant", content: null, tool_calls: [toolCall("r2", "get_claim_details")] },
      { role: "assistant", content: null, tool_calls: [toolCall("r3", "get_claim_details")] },
    ]);
    const app = createApp(db, {
      copilot: { llmConfig: { baseUrl: "http://x", apiKey: "k", model: "m" }, llmClient: client },
    });
    app.__testServer = createServer(app);
    await new Promise((r) => app.__testServer.listen(0, "127.0.0.1", r));
    try {
      const claim = seedClaim();
      const { status, body } = await req(app, `/claims/${claim.claim_id}/copilot/investigate`, {
        method: "POST",
        headers: OFFICER,
        body: JSON.stringify({ request: "review" }),
      });
      assert.equal(status, 200); // failed runs return 200 with failed status
      assert.equal(body.investigation.status, "failed");
      assert.match(body.investigation.error, /repeated identical tool calls/i);
      assert.equal(body.investigation.tool_calls, 2);
    } finally {
      await new Promise((r) => app.__testServer.close(r));
    }
  });

  it("enforces the hard iteration budget when the model never produces JSON", async () => {
    const client = fakeClient([
      () => ({
        role: "assistant",
        content: null,
        tool_calls: [toolCall(`n${Math.random()}`, "get_claim_details", { nonce: Math.random() })],
      }),
    ]);
    const app = createApp(db, {
      copilot: { llmConfig: { baseUrl: "http://x", apiKey: "k", model: "m" }, llmClient: client },
    });
    app.__testServer = createServer(app);
    await new Promise((r) => app.__testServer.listen(0, "127.0.0.1", r));
    try {
      const claim = seedClaim();
      const { status, body } = await req(app, `/claims/${claim.claim_id}/copilot/investigate`, {
        method: "POST",
        headers: OFFICER,
        body: JSON.stringify({ request: "review" }),
      });
      assert.equal(status, 200);
      assert.equal(body.investigation.status, "failed");
      assert.match(body.investigation.error, /did not produce a valid recommendation/);
      assert.ok(body.investigation.iterations <= 8, `iterations ${body.investigation.iterations} <= 8`);
      assert.ok(body.investigation.tool_calls <= 12, `tool_calls ${body.investigation.tool_calls} <= 12`);
    } finally {
      await new Promise((r) => app.__testServer.close(r));
    }
  });
});

describe("copilot officer decisions", () => {
  it("accepts a completed investigation and records the audit trail", async () => {
    const claim = seedClaim();
    const run = await req(appFake, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "second review" }),
    });
    assert.equal(run.status, 201);
    const invId = run.body.investigation.id;

    const decided = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "accepted", decision_note: "Agreed with the engine payout." }),
    });
    assert.equal(decided.status, 200);
    assert.equal(decided.body.investigation.status, "accepted");
    assert.equal(decided.body.investigation.decision_note, "Agreed with the engine payout.");

    const audit = db
      .prepare("SELECT payload_json FROM audit_log WHERE entity_type='claim' AND entity_id=? AND action='copilot_decision'")
      .get(claim.claim_id);
    assert.ok(audit);
    assert.equal(JSON.parse(audit.payload_json).decision, "accepted");

    // Deciding again must fail — only completed investigations are decidable.
    const again = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "dismissed" }),
    });
    assert.equal(again.status, 409);
  });

  it("persists officer edits and validates the edited payload requirement", async () => {
    const claim = seedClaim();
    const run = await req(appFake, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "third review" }),
    });
    const invId = run.body.investigation.id;

    const missing = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "edited" }),
    });
    assert.equal(missing.status, 400);

    const edited = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({
        decision: "edited",
        decision_note: "Tightened the rationale",
        edited_recommendation: {
          ...run.body.investigation.recommendation,
          recommended_action: { ...run.body.investigation.recommendation.recommended_action, rationale: "Officer-tightened rationale." },
        },
      }),
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.investigation.status, "edited");
    assert.equal(edited.body.investigation.edited_recommendation.recommended_action.rationale, "Officer-tightened rationale.");

    const row = db.prepare("SELECT edited_recommendation_json FROM copilot_investigations WHERE id=?").get(invId);
    assert.ok(row.edited_recommendation_json, "edited recommendation persisted");
  });

  it("dismisses and validates invalid decisions", async () => {
    const claim = seedClaim();
    const run = await req(appFake, `/claims/${claim.claim_id}/copilot/investigate`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ request: "fourth review" }),
    });
    const invId = run.body.investigation.id;
    const bad = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "auto_approve_everything" }),
    });
    assert.equal(bad.status, 400);

    const dismissed = await req(appFake, `/copilot/investigations/${invId}/decision`, {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "dismissed", decision_note: "Not useful" }),
    });
    assert.equal(dismissed.status, 200);
    assert.equal(dismissed.body.investigation.status, "dismissed");
  });

  it("lists investigation history newest-first", async () => {
    const claim = seedClaim();
    const { body } = await req(appFake, `/claims/${claim.claim_id}/copilot/investigations`, { headers: OFFICER });
    assert.ok(body.investigations.length >= 4);
    const ids = body.investigations.map((i) => i.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  });

  it("returns 404 for unknown investigations", async () => {
    const { status } = await req(appFake, "/copilot/investigations/999999/decision", {
      method: "POST",
      headers: OFFICER,
      body: JSON.stringify({ decision: "accepted" }),
    });
    assert.equal(status, 404);
  });
});
