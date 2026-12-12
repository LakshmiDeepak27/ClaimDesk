// Versioned rule catalog for the Claims Reviewer Copilot.
// Every clause mirrors a rule actually implemented in triage.ts / routes.ts —
// clause IDs are stable identifiers the agent may cite. Never invent clauses.

export interface RuleClause {
  id: string;
  title: string;
  summary: string;
  params: Record<string, unknown>;
}

export const RULE_CATALOG_VERSION = "2026.12-l2";

export const RULE_CATALOG: RuleClause[] = [
  {
    id: "COV-1",
    title: "Policy active on incident date",
    summary:
      "Claim is payable only if incident_date falls within the inclusive policy start_date..end_date window. R1 rejects otherwise.",
    params: { window: "inclusive" },
  },
  {
    id: "COV-2",
    title: "Policy exclusions",
    summary:
      "Excluded: invalid driving licence, alcohol/drug involvement, commercial use on private policy, mechanical/electrical breakdown, wear and tear. R2 recommends rejection with zero payout.",
    params: { causes: ["mechanical_breakdown", "electrical_breakdown", "wear_and_tear"] },
  },
  {
    id: "DOC-1",
    title: "Required documents by claim type",
    summary:
      "accident: RC, DRIVING_LICENCE, REPAIR_ESTIMATE, PHOTOS. theft: RC, DRIVING_LICENCE, FIR, BOTH_KEYS. flood: RC, PHOTOS, REPAIR_ESTIMATE. glass: RC, PHOTOS, REPAIR_ESTIMATE. Missing docs → R3 DOCS_PENDING (max 3 reminders, then auto-close).",
    params: {},
  },
  {
    id: "PAY-1",
    title: "Material depreciation rates",
    summary:
      "plastic/rubber 50%, fibreglass 30%, paint 25%, glass/labour/total 0%, metal depends on completed vehicle age in months (PAY-2). Zero-dep addon (when not exhausted) reduces every rate to 0.",
    params: { plastic: 0.5, rubber: 0.5, fibreglass: 0.3, paint: 0.25, glass: 0, labour: 0, total: 0 },
  },
  {
    id: "PAY-2",
    title: "Metal depreciation by completed vehicle age",
    summary:
      "≤6m: 0%, ≤12m: 5%, ≤24m: 10%, ≤36m: 15%, ≤48m: 25%, ≤60m: 35%, >60m: 40%. Age counts full completed months from first registration to incident date.",
    params: { brackets_months: [6, 12, 24, 36, 48, 60], rates: [0, 0.05, 0.1, 0.15, 0.25, 0.35, 0.4] },
  },
  {
    id: "PAY-3",
    title: "Zero-depreciation add-on",
    summary:
      "Policy with zero_dep_addon skips depreciation entirely, limited to 2 approved claims per policy period; after exhaustion standard depreciation applies (flag ZERO_DEP_EXHAUSTED).",
    params: { approved_claim_limit: 2 },
  },
  {
    id: "PAY-4",
    title: "Compulsory deductible and IDV cap",
    summary:
      "₹1,000 compulsory deductible is subtracted from the depreciation-adjusted estimate; payable can never exceed the policy IDV or fall below ₹0.",
    params: { deductible_inr: 1000, cap: "idv" },
  },
  {
    id: "PAY-5",
    title: "Theft payout",
    summary:
      "Total-loss theft claims settle at the Insured Declared Value (IDV) with no depreciation; standard deductible applies.",
    params: { basis: "idv" },
  },
  {
    id: "FLG-1",
    title: "EARLY_CLAIM",
    summary: "Incident occurs within 15 days of policy start (inclusive check: days < 15).",
    params: { threshold_days: 15 },
  },
  {
    id: "FLG-2",
    title: "LATE_INTIMATION",
    summary: "Claim reported more than 7 days after the incident date.",
    params: { threshold_days: 7 },
  },
  {
    id: "FLG-3",
    title: "DUPLICATE_SUSPECTED",
    summary: "Another non-rejected, non-closed claim on the same policy within ±3 days of this incident date.",
    params: { window_days: 3 },
  },
  {
    id: "FLG-4",
    title: "TOTAL_LOSS_CANDIDATE",
    summary: "Non-theft claim whose gross repair estimate strictly exceeds 75% of IDV.",
    params: { ratio: 0.75 },
  },
  {
    id: "FLG-5",
    title: "HIGH_VALUE",
    summary: "Estimated payable strictly exceeds ₹1,00,000.",
    params: { threshold_inr: 100000 },
  },
  {
    id: "TRI-1",
    title: "Triage rules R1–R8 (strict first match)",
    summary:
      "R1 policy inactive → REJECT_RECOMMENDED. R2 exclusion → REJECT_RECOMMENDED. R3 missing docs → DOCS_PENDING. R4 theft/total-loss/payout>₹1,00,000 → SENIOR_REVIEW. R5 risk flags (EARLY_CLAIM, LATE_INTIMATION, DUPLICATE_SUSPECTED) → MANUAL_REVIEW. R6 payout < NCB at stake → CUSTOMER_CONFIRMATION_PENDING (+NCB_ADVISORY). R7 payout ≤ ₹25,000 and network garage → FAST_TRACK_APPROVED. R8 default → MANUAL_REVIEW.",
    params: { fast_track_max_inr: 25000, senior_min_inr: 100000 },
  },
  {
    id: "NCB-1",
    title: "NCB advisory",
    summary:
      "NCB at stake = ncb_percent × base_od_premium_inr. When estimated payable is strictly below the NCB at stake, the customer must confirm before proceeding (CUSTOMER_CONFIRMATION_PENDING).",
    params: {},
  },
  {
    id: "SLA-1",
    title: "SLA automation S1–S3",
    summary:
      "S1: DOCS_PENDING reminder every 72h, max 3. S2: after 3 reminders and 15 days → AUTO_CLOSED. S3: MANUAL_REVIEW/SENIOR_REVIEW breaches after strictly more than 48h → SLA_BREACH alert to ops lead.",
    params: { reminder_interval_h: 72, max_reminders: 3, auto_close_days: 15, review_breach_h: 48 },
  },
  {
    id: "OPS-1",
    title: "Evidence re-review after late document arrival",
    summary:
      "When a DOCS_PENDING claim receives its final missing document, it moves to MANUAL_REVIEW for human verification — never auto-approved.",
    params: {},
  },
];

export function findClauses(ids: string[]): RuleClause[] {
  const set = new Set(ids.map((i) => i.trim().toUpperCase()));
  return RULE_CATALOG.filter((c) => set.has(c.id.toUpperCase()));
}

export function searchClauses(query: string, limit = 6): RuleClause[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  const scored = RULE_CATALOG.map((clause) => {
    const haystack = `${clause.id} ${clause.title} ${clause.summary}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (haystack.includes(t)) score += t.length;
      if (clause.title.toLowerCase().includes(t)) score += 3;
      if (clause.id.toLowerCase() === t) score += 10;
    }
    return { clause, score };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.clause);
}
