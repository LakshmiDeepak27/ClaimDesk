import type { DatabaseSync } from "node:sqlite";
import { istNow } from "./time.js";

export const REQUIRED_DOCS_BY_TYPE: Record<string, string[]> = {
  accident: ["RC", "DRIVING_LICENCE", "REPAIR_ESTIMATE", "PHOTOS"],
  theft: ["RC", "DRIVING_LICENCE", "FIR", "BOTH_KEYS"],
  flood: ["RC", "PHOTOS", "REPAIR_ESTIMATE"],
  glass: ["RC", "PHOTOS", "REPAIR_ESTIMATE"],
};

export const COMPULSORY_DEDUCTIBLE_INR = 1000;
const APPROVED_STATUSES = new Set(["FAST_TRACK_APPROVED", "APPROVED", "SETTLED"]);
const EXCLUSION_CAUSES = new Set([
  "mechanical_breakdown",
  "electrical_breakdown",
  "wear_and_tear",
]);

export interface EstimateLineInput {
  item: string;
  part_type: string;
  amount_inr: number;
}

export interface DepreciationLine {
  item: string;
  part_type: string;
  gross_inr: number;
  depreciation_rate: number;
  depreciation_inr: number;
  net_inr: number;
}

export interface PolicyRecord {
  policy_no: string;
  vehicle_first_reg_date: string;
  idv_inr: number;
  start_date: string;
  end_date: string;
  zero_dep_addon: number;
  ncb_percent: number;
  base_od_premium_inr: number;
}

export interface FlagDetail {
  flag: string;
  label: string;
  explanation: string;
  evidence: Record<string, unknown>;
}

export interface DecisionTraceEntry {
  rule: string;
  name: string;
  condition: string;
  reached: boolean;
  matched: boolean;
  outcome: string;
  supporting_values: Record<string, unknown>;
}

export interface TriageEvaluation {
  status: string;
  flags: string[];
  flag_details: FlagDetail[];
  estimated_payable_inr: number;
  gross_estimate_inr: number;
  depreciation_total_inr: number;
  deductible_inr: number;
  ncb_at_stake_inr: number;
  missing_documents: string[];
  notifications: Array<{ recipient: "customer" | "ops_lead"; template: string; detail: string }>;
  notification_templates: string[];
  triage_rule: string;
  triage_reason: string;
  decision_trace: DecisionTraceEntry[];
  evaluated_at: string;
  breakdown: DepreciationLine[];
  car_age_months: number;
  zero_dep_applied: boolean;
  prior_approved_claims: number;
}

function parseYmd(ymd: string): [number, number, number] {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

export function diffDaysUtc(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toYmd.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Rule M-4: Full months from first_registration_date to incident_date.
 * A month counts as complete only when the day of the month has been reached.
 */
export function computeFullMonths(firstRegDate: string, incidentDate: string): number {
  const [ry, rm, rd] = parseYmd(firstRegDate);
  const [iy, im, id] = parseYmd(incidentDate);
  const months = (iy - ry) * 12 + (im - rm) - (id < rd ? 1 : 0);
  return Math.max(0, months);
}

export function getMetalDepreciationRate(carAgeMonths: number): number {
  if (carAgeMonths <= 6) return 0;
  if (carAgeMonths <= 12) return 0.05;
  if (carAgeMonths <= 24) return 0.1;
  if (carAgeMonths <= 36) return 0.15;
  if (carAgeMonths <= 48) return 0.25;
  if (carAgeMonths <= 60) return 0.35;
  return 0.4;
}

export function getPartDepreciationRate(partType: string, metalRate: number): number {
  switch (partType) {
    case "plastic":
    case "rubber":
      return 0.5;
    case "fibreglass":
      return 0.3;
    case "paint":
      return 0.25;
    case "glass":
    case "labour":
    case "total":
      return 0;
    case "metal":
      return metalRate;
    default:
      return 0;
  }
}

export function evaluateClaimTriage(
  db: DatabaseSync,
  params: {
    claim_id: string;
    policy: PolicyRecord;
    garage_network: boolean | null;
    garage_name: string | null;
    claim_type: string;
    incident_date: string;
    reported_at: string;
    driver_had_valid_licence: boolean;
    alcohol_involved: boolean;
    commercial_use: boolean;
    cause: string;
    documents_submitted: string[];
    estimate: EstimateLineInput[];
  },
): TriageEvaluation {
  const { policy } = params;
  const requiredDocs = REQUIRED_DOCS_BY_TYPE[params.claim_type] ?? [];
  const submittedSet = new Set(params.documents_submitted);
  const missingDocuments = requiredDocs.filter((d) => !submittedSet.has(d));

  // M-7: Policy active on incident date (inclusive)
  const policyActive =
    params.incident_date >= policy.start_date && params.incident_date <= policy.end_date;

  // M-6: Exclusions check
  const normalizedCause = params.cause.trim().toLowerCase();
  const hasExclusion =
    !params.driver_had_valid_licence ||
    params.alcohol_involved ||
    params.commercial_use ||
    EXCLUSION_CAUSES.has(normalizedCause);

  // M-5: Zero-depreciation add-on (up to 2 approved claims in the policy year)
  const existingPolicyClaims = db
    .prepare(
      "SELECT claim_id, incident_date, status FROM claims WHERE policy_no = ? AND claim_id <> ?",
    )
    .all(policy.policy_no, params.claim_id) as Array<{
    claim_id: string;
    incident_date: string;
    status: string;
  }>;

  const approvedInPolicyYear = existingPolicyClaims.filter(
    (c) =>
      APPROVED_STATUSES.has(c.status) &&
      c.incident_date >= policy.start_date &&
      c.incident_date <= policy.end_date,
  ).length;

  const hasZeroDepAddon = policy.zero_dep_addon === 1;
  const zeroDepExhausted = hasZeroDepAddon && approvedInPolicyYear >= 2;
  const zeroDepApplied = hasZeroDepAddon && !zeroDepExhausted;

  // M-4 & M-2: Payout estimation
  const carAgeMonths = computeFullMonths(policy.vehicle_first_reg_date, params.incident_date);
  const metalRate = getMetalDepreciationRate(carAgeMonths);
  const grossEstimateInr = params.estimate.reduce((sum, l) => sum + Number(l.amount_inr || 0), 0);

  let breakdown: DepreciationLine[] = [];
  let sumAfterDepreciation = 0;

  if (params.claim_type === "theft") {
    sumAfterDepreciation = policy.idv_inr;
    breakdown = [
      {
        item: "Total theft (Insured Declared Value)",
        part_type: "total",
        gross_inr: policy.idv_inr,
        depreciation_rate: 0,
        depreciation_inr: 0,
        net_inr: policy.idv_inr,
      },
    ];
  } else {
    breakdown = params.estimate.map((line) => {
      const rate = zeroDepApplied ? 0 : getPartDepreciationRate(line.part_type, metalRate);
      const dep = Math.round(line.amount_inr * rate);
      const net = line.amount_inr - dep;
      sumAfterDepreciation += net;
      return {
        item: line.item,
        part_type: line.part_type,
        gross_inr: line.amount_inr,
        depreciation_rate: rate,
        depreciation_inr: dep,
        net_inr: net,
      };
    });
  }

  const depreciationTotalInr = breakdown.reduce((sum, b) => sum + b.depreciation_inr, 0);
  const rawPayable = Math.round(
    Math.min(policy.idv_inr, Math.max(0, sumAfterDepreciation - COMPULSORY_DEDUCTIBLE_INR)),
  );
  const estimatedPayableInr = !policyActive || hasExclusion ? 0 : rawPayable;

  // M-9: NCB at stake
  const ncbAtStakeInr = Math.round((policy.ncb_percent / 100) * policy.base_od_premium_inr);

  // B2: Playbook flags & supporting evidence
  const flags = new Set<string>();
  const flagDetailMap = new Map<string, FlagDetail>();
  const daysSinceStart = diffDaysUtc(policy.start_date, params.incident_date);
  if (policyActive && daysSinceStart < 15) {
    flags.add("EARLY_CLAIM");
    flagDetailMap.set("EARLY_CLAIM", {
      flag: "EARLY_CLAIM",
      label: "Early claim",
      explanation: `Incident occurred ${daysSinceStart} day${daysSinceStart === 1 ? "" : "s"} after policy start (${policy.start_date}), under the 15-day early-claim threshold.`,
      evidence: { days_since_policy_start: daysSinceStart, threshold_days: 15, policy_start: policy.start_date },
    });
  }
  const reportedYmd = params.reported_at.slice(0, 10);
  const reportingDelayDays = diffDaysUtc(params.incident_date, reportedYmd);
  if (reportingDelayDays > 7) {
    flags.add("LATE_INTIMATION");
    flagDetailMap.set("LATE_INTIMATION", {
      flag: "LATE_INTIMATION",
      label: "Late intimation",
      explanation: `Claim reported ${reportingDelayDays} days after the incident (${params.incident_date}), exceeding the 7-day threshold.`,
      evidence: { reporting_delay_days: reportingDelayDays, threshold_days: 7, incident_date: params.incident_date, reported_date: reportedYmd },
    });
  }
  const nearbyDuplicate = existingPolicyClaims.find(
    (c) =>
      c.status !== "REJECTED" &&
      c.status !== "AUTO_CLOSED" &&
      Math.abs(diffDaysUtc(c.incident_date, params.incident_date)) <= 3,
  );
  if (nearbyDuplicate) {
    const gapDays = Math.abs(diffDaysUtc(nearbyDuplicate.incident_date, params.incident_date));
    flags.add("DUPLICATE_SUSPECTED");
    flagDetailMap.set("DUPLICATE_SUSPECTED", {
      flag: "DUPLICATE_SUSPECTED",
      label: "Duplicate check",
      explanation: `Another non-closed claim (${nearbyDuplicate.claim_id}) exists on policy ${policy.policy_no} within ${gapDays} day${gapDays === 1 ? "" : "s"} (threshold <= 3 days).`,
      evidence: { matching_claim_id: nearbyDuplicate.claim_id, matching_incident_date: nearbyDuplicate.incident_date, day_gap: gapDays },
    });
  }
  if (params.claim_type !== "theft" && grossEstimateInr > 0.75 * policy.idv_inr) {
    const ratioPct = policy.idv_inr > 0 ? Math.round((grossEstimateInr / policy.idv_inr) * 100) : 0;
    flags.add("TOTAL_LOSS_CANDIDATE");
    flagDetailMap.set("TOTAL_LOSS_CANDIDATE", {
      flag: "TOTAL_LOSS_CANDIDATE",
      label: "Total loss candidate",
      explanation: `Gross repair estimate ₹${grossEstimateInr.toLocaleString("en-IN")} is ${ratioPct}% of IDV ₹${policy.idv_inr.toLocaleString("en-IN")}, strictly above 75%.`,
      evidence: { gross_estimate_inr: grossEstimateInr, idv_inr: policy.idv_inr, threshold_inr: Math.round(0.75 * policy.idv_inr) },
    });
  }
  if (estimatedPayableInr > 100_000) {
    flags.add("HIGH_VALUE");
    flagDetailMap.set("HIGH_VALUE", {
      flag: "HIGH_VALUE",
      label: "High value",
      explanation: `Estimated payout ₹${estimatedPayableInr.toLocaleString("en-IN")} strictly exceeds ₹1,00,000.`,
      evidence: { estimated_payable_inr: estimatedPayableInr, threshold_inr: 100_000 },
    });
  }
  if (zeroDepExhausted) {
    flags.add("ZERO_DEP_EXHAUSTED");
    flagDetailMap.set("ZERO_DEP_EXHAUSTED", {
      flag: "ZERO_DEP_EXHAUSTED",
      label: "Zero-dep limit reached",
      explanation: `Policy includes Zero-Dep add-on, but ${approvedInPolicyYear} prior approved claims in this policy period already used the 2-claim allowance; standard depreciation applied.`,
      evidence: { prior_approved_claims: approvedInPolicyYear, zero_dep_limit: 2 },
    });
  }

  // B3: Triage rules R1–R8 (strict first match wins)
  const isR1 = !policyActive;
  const isR2 = policyActive && hasExclusion;
  const isR3 = !isR1 && !isR2 && missingDocuments.length > 0;
  const isR4 = !isR1 && !isR2 && !isR3 && (
    params.claim_type === "theft" ||
    flags.has("TOTAL_LOSS_CANDIDATE") ||
    flags.has("HIGH_VALUE")
  );
  const reviewRiskFlags = ["EARLY_CLAIM", "LATE_INTIMATION", "DUPLICATE_SUSPECTED"].filter((f) =>
    flags.has(f),
  );
  const isR5 = !isR1 && !isR2 && !isR3 && !isR4 && reviewRiskFlags.length > 0;
  const isR6 = !isR1 && !isR2 && !isR3 && !isR4 && !isR5 && ncbAtStakeInr > 0 && estimatedPayableInr < ncbAtStakeInr;
  const isR7 = !isR1 && !isR2 && !isR3 && !isR4 && !isR5 && !isR6 && estimatedPayableInr <= 25_000 && params.garage_network === true;

  let status = "MANUAL_REVIEW";
  let rule = "R8";
  let reason = "Requires standard manual officer review.";

  if (isR1) {
    status = "REJECT_RECOMMENDED";
    rule = "R1";
    flags.add("POLICY_INACTIVE");
    flagDetailMap.set("POLICY_INACTIVE", {
      flag: "POLICY_INACTIVE",
      label: "Policy inactive on incident date",
      explanation: `Incident date ${params.incident_date} falls outside policy validity (${policy.start_date} to ${policy.end_date}).`,
      evidence: { incident_date: params.incident_date, start_date: policy.start_date, end_date: policy.end_date },
    });
    reason = `R1: Incident date ${params.incident_date} falls outside active policy period (${policy.start_date}–${policy.end_date}) → REJECT_RECOMMENDED (payout ₹0)`;
  } else if (isR2) {
    status = "REJECT_RECOMMENDED";
    rule = "R2";
    flags.add("EXCLUSION");
    const excludedReasons: string[] = [];
    if (!params.driver_had_valid_licence) excludedReasons.push("invalid driving licence");
    if (params.alcohol_involved) excludedReasons.push("alcohol/drug involvement");
    if (params.commercial_use) excludedReasons.push("commercial use on private policy");
    if (EXCLUSION_CAUSES.has(normalizedCause)) excludedReasons.push(`excluded cause (${params.cause})`);
    flagDetailMap.set("EXCLUSION", {
      flag: "EXCLUSION",
      label: "Policy exclusion applies",
      explanation: `Exclusion criteria matched: ${excludedReasons.join(", ")}.`,
      evidence: {
        driver_had_valid_licence: params.driver_had_valid_licence,
        alcohol_involved: params.alcohol_involved,
        commercial_use: params.commercial_use,
        cause: params.cause,
      },
    });
    reason = `R2: Policy exclusion triggered (${excludedReasons.join(", ")}) → REJECT_RECOMMENDED (payout ₹0)`;
  } else if (isR3) {
    status = "DOCS_PENDING";
    rule = "R3";
    reason = `R3: Missing required document(s): ${missingDocuments.join(", ")} → DOCS_PENDING`;
  } else if (isR4) {
    status = "SENIOR_REVIEW";
    rule = "R4";
    reason = `R4: High-severity / theft / >₹1,00,000 claim (payout ₹${estimatedPayableInr.toLocaleString("en-IN")}) → SENIOR_REVIEW`;
  } else if (isR5) {
    status = "MANUAL_REVIEW";
    rule = "R5";
    reason = `R5: Risk flag(s) [${reviewRiskFlags.join(", ")}] detected → MANUAL_REVIEW`;
  } else if (isR6) {
    status = "CUSTOMER_CONFIRMATION_PENDING";
    rule = "R6";
    flags.add("NCB_ADVISORY");
    flagDetailMap.set("NCB_ADVISORY", {
      flag: "NCB_ADVISORY",
      label: "NCB advisory",
      explanation: `Estimated payout ₹${estimatedPayableInr.toLocaleString("en-IN")} is lower than the ₹${ncbAtStakeInr.toLocaleString("en-IN")} No Claim Bonus at stake; customer confirmation required.`,
      evidence: { estimated_payable_inr: estimatedPayableInr, ncb_at_stake_inr: ncbAtStakeInr, difference_inr: ncbAtStakeInr - estimatedPayableInr },
    });
    reason = `R6: Estimated payout ₹${estimatedPayableInr.toLocaleString("en-IN")} < NCB at stake ₹${ncbAtStakeInr.toLocaleString("en-IN")} → CUSTOMER_CONFIRMATION_PENDING`;
  } else if (isR7) {
    status = "FAST_TRACK_APPROVED";
    rule = "R7";
    reason = `R7: Fast-track approved because estimated payout is ₹${estimatedPayableInr.toLocaleString("en-IN")} (within ₹25,000) and ${params.garage_name ?? "selected garage"} is in the network.`;
  } else {
    status = "MANUAL_REVIEW";
    rule = "R8";
    reason = `R8: Payout ₹${estimatedPayableInr.toLocaleString("en-IN")} / outside fast-track network criteria → MANUAL_REVIEW`;
  }

  const evaluatedAt = istNow();
  const matchedIndex = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"].indexOf(rule);
  const decisionTrace: DecisionTraceEntry[] = [
    {
      rule: "R1",
      name: "Policy active coverage check",
      condition: "Incident date within inclusive policy start and end dates",
      reached: matchedIndex >= 0,
      matched: rule === "R1",
      outcome: "REJECT_RECOMMENDED",
      supporting_values: { policy_active: policyActive, incident_date: params.incident_date, start_date: policy.start_date, end_date: policy.end_date },
    },
    {
      rule: "R2",
      name: "Policy exclusions check",
      condition: "Invalid licence, alcohol/drugs, commercial use, or mechanical/electrical/wear-and-tear cause",
      reached: matchedIndex >= 1,
      matched: rule === "R2",
      outcome: "REJECT_RECOMMENDED",
      supporting_values: { has_exclusion: hasExclusion, cause: params.cause },
    },
    {
      rule: "R3",
      name: "Required documents completeness",
      condition: "Any required document identifier missing for claim type",
      reached: matchedIndex >= 2,
      matched: rule === "R3",
      outcome: "DOCS_PENDING",
      supporting_values: { missing_documents: missingDocuments },
    },
    {
      rule: "R4",
      name: "High-severity escalation",
      condition: "Theft claim, gross > 75% IDV (total-loss candidate), or payout > ₹1,00,000",
      reached: matchedIndex >= 3,
      matched: rule === "R4",
      outcome: "SENIOR_REVIEW",
      supporting_values: { claim_type: params.claim_type, gross_estimate_inr: grossEstimateInr, idv_inr: policy.idv_inr, estimated_payable_inr: estimatedPayableInr },
    },
    {
      rule: "R5",
      name: "Operational risk flag check",
      condition: "Early claim (<15d), late intimation (>7d), or nearby duplicate suspicion (<=3d)",
      reached: matchedIndex >= 4,
      matched: rule === "R5",
      outcome: "MANUAL_REVIEW",
      supporting_values: { risk_flags: reviewRiskFlags },
    },
    {
      rule: "R6",
      name: "NCB trade-off check",
      condition: "NCB at stake > ₹0 and estimated payout strictly below NCB at stake",
      reached: matchedIndex >= 5,
      matched: rule === "R6",
      outcome: "CUSTOMER_CONFIRMATION_PENDING",
      supporting_values: { estimated_payable_inr: estimatedPayableInr, ncb_at_stake_inr: ncbAtStakeInr },
    },
    {
      rule: "R7",
      name: "Fast-track approval eligibility",
      condition: "Estimated payout <= ₹25,000 and selected garage is in network",
      reached: matchedIndex >= 6,
      matched: rule === "R7",
      outcome: "FAST_TRACK_APPROVED",
      supporting_values: { estimated_payable_inr: estimatedPayableInr, garage_network: params.garage_network === true, garage_name: params.garage_name },
    },
    {
      rule: "R8",
      name: "Default officer review",
      condition: "Fallback when no higher-priority rule matches",
      reached: matchedIndex >= 7,
      matched: rule === "R8",
      outcome: "MANUAL_REVIEW",
      supporting_values: { estimated_payable_inr: estimatedPayableInr, garage_network: params.garage_network === true },
    },
  ];

  // B4: Notifications outbox (rejections never notified automatically)
  const notifications: Array<{ recipient: "customer" | "ops_lead"; template: string; detail: string }> = [
    {
      recipient: "customer",
      template: "ACK",
      detail: `Claim ${params.claim_id} acknowledged.`,
    },
  ];
  if (status === "DOCS_PENDING") {
    notifications.push({
      recipient: "customer",
      template: "DOCS_MISSING",
      detail: `Missing documents requested: ${missingDocuments.join(", ")}`,
    });
  } else if (status === "FAST_TRACK_APPROVED") {
    notifications.push({
      recipient: "customer",
      template: "APPROVED",
      detail: `Fast-track approved for estimated payout ₹${estimatedPayableInr.toLocaleString("en-IN")}.`,
    });
  } else if (status === "CUSTOMER_CONFIRMATION_PENDING") {
    notifications.push({
      recipient: "customer",
      template: "NCB_ADVISORY",
      detail: `Estimated payout ₹${estimatedPayableInr.toLocaleString("en-IN")} vs NCB at stake ₹${ncbAtStakeInr.toLocaleString("en-IN")}. Customer confirmation requested.`,
    });
  }

  const flagList = Array.from(flags);
  return {
    status,
    flags: flagList,
    flag_details: flagList.map((f) => flagDetailMap.get(f)!).filter(Boolean),
    estimated_payable_inr: estimatedPayableInr,
    gross_estimate_inr: grossEstimateInr,
    depreciation_total_inr: depreciationTotalInr,
    deductible_inr: COMPULSORY_DEDUCTIBLE_INR,
    ncb_at_stake_inr: ncbAtStakeInr,
    missing_documents: missingDocuments,
    notifications,
    notification_templates: notifications.map((n) => n.template),
    triage_rule: rule,
    triage_reason: reason,
    decision_trace: decisionTrace,
    evaluated_at: evaluatedAt,
    breakdown,
    car_age_months: carAgeMonths,
    zero_dep_applied: zeroDepApplied,
    prior_approved_claims: approvedInPolicyYear,
  };
}

function parseIstTimestampMs(ts: string): number {
  const clean = ts.trim().replace(" ", "T");
  const withTime = clean.length === 10 ? `${clean}T00:00:00` : clean;
  // Treat naive IST timestamps consistently with +05:30 offset
  return Date.parse(withTime.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(withTime) ? withTime : `${withTime}+05:30`);
}

export interface ClaimSlaState {
  hours_in_status: number;
  reminders_sent: number;
  last_reminder_at: string | null;
  next_reminder_eligible: boolean;
  next_reminder_at: string | null;
  auto_close_eligible: boolean;
  review_breached: boolean;
}

/**
 * Deterministic SLA state metrics for a claim at a given timestamp.
 * Assumption: one SLA_BREACH alert per review cycle (>= status_updated_at) prevents duplicate breach spam.
 */
export function computeClaimSlaState(
  claim: { status: string; status_updated_at: string; reminders_sent: number; last_reminder_at: string | null },
  givenNow?: string,
): ClaimSlaState {
  const nowIso = (givenNow?.trim() || istNow()).slice(0, 19);
  const nowMs = parseIstTimestampMs(nowIso);
  const statusUpdatedMs = parseIstTimestampMs(claim.status_updated_at);
  const hoursInStatus = Number.isNaN(statusUpdatedMs) ? 0 : Math.max(0, Math.round((nowMs - statusUpdatedMs) / 3_600_000));
  const refMs = claim.last_reminder_at ? parseIstTimestampMs(claim.last_reminder_at) : statusUpdatedMs;
  const hoursSinceRef = Number.isNaN(refMs) ? 0 : (nowMs - refMs) / 3_600_000;
  const nextReminderMs = Number.isNaN(refMs) ? null : refMs + 72 * 3_600_000;
  const nextReminderAt =
    claim.status === "DOCS_PENDING" && claim.reminders_sent < 3 && nextReminderMs !== null
      ? new Date(nextReminderMs + 19_800_000).toISOString().slice(0, 19)
      : null;

  return {
    hours_in_status: hoursInStatus,
    reminders_sent: claim.reminders_sent,
    last_reminder_at: claim.last_reminder_at,
    next_reminder_eligible: claim.status === "DOCS_PENDING" && claim.reminders_sent < 3 && hoursSinceRef >= 72,
    next_reminder_at: nextReminderAt,
    auto_close_eligible:
      claim.status === "DOCS_PENDING" && claim.reminders_sent >= 3 && (nowMs - statusUpdatedMs) / 86_400_000 >= 15,
    review_breached:
      (claim.status === "MANUAL_REVIEW" || claim.status === "SENIOR_REVIEW") &&
      (nowMs - statusUpdatedMs) / 3_600_000 > 48,
  };
}

export interface SlaActionResult {
  claim_id: string;
  action: "REMINDER_SENT" | "AUTO_CLOSED" | "SLA_BREACH";
}

let slaJobRunning = false;

/**
 * Rule B5: Scheduled / on-demand SLA processor (S1, S2, S3).
 * Uses an in-process overlap guard so scheduler ticks and manual runs never interleave.
 */
export function runSlaJob(db: DatabaseSync, givenNow?: string): { now: string; actions: SlaActionResult[] } {
  if (slaJobRunning) {
    return { now: (givenNow?.trim() || istNow()).slice(0, 19), actions: [] };
  }
  slaJobRunning = true;
  try {
    return runSlaJobInternal(db, givenNow);
  } finally {
    slaJobRunning = false;
  }
}

function runSlaJobInternal(db: DatabaseSync, givenNow?: string): { now: string; actions: SlaActionResult[] } {
  const nowIso = (givenNow?.trim() || istNow()).slice(0, 19);
  const nowMs = parseIstTimestampMs(nowIso);
  const actions: SlaActionResult[] = [];

  const claims = db
    .prepare(
      `SELECT claim_id, status, status_updated_at, reminders_sent, last_reminder_at
       FROM claims
       WHERE status IN ('DOCS_PENDING', 'MANUAL_REVIEW', 'SENIOR_REVIEW')
       ORDER BY claim_id`,
    )
    .all() as Array<{
    claim_id: string;
    status: string;
    status_updated_at: string;
    reminders_sent: number;
    last_reminder_at: string | null;
  }>;

  db.exec("BEGIN;");
  try {
    for (const c of claims) {
      const statusUpdatedMs = parseIstTimestampMs(c.status_updated_at);
      if (Number.isNaN(statusUpdatedMs) || Number.isNaN(nowMs)) continue;

      if (c.status === "DOCS_PENDING") {
        const hoursSinceStatusUpdate = (nowMs - statusUpdatedMs) / 3_600_000;
        const daysSinceStatusUpdate = hoursSinceStatusUpdate / 24;
        const refMs = c.last_reminder_at
          ? parseIstTimestampMs(c.last_reminder_at)
          : statusUpdatedMs;
        const hoursSinceRef = (nowMs - refMs) / 3_600_000;

        // S2: 3 reminders already sent and >= 15 days since status_updated_at -> AUTO_CLOSED
        if (c.reminders_sent >= 3 && daysSinceStatusUpdate >= 15) {
          db.prepare("UPDATE claims SET status='AUTO_CLOSED', status_updated_at=? WHERE claim_id=?").run(
            nowIso,
            c.claim_id,
          );
          db.prepare(
            "INSERT INTO notification_outbox (claim_id, recipient, template, payload_json, status, created_at) VALUES (?, 'customer', 'AUTO_CLOSED', ?, 'SENT', ?)",
          ).run(
            c.claim_id,
            JSON.stringify({ reason: "15 days elapsed after 3 reminders without required documents" }),
            nowIso,
          );
          db.prepare(
            "INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, customer_message, changed_at) VALUES (?, 'DOCS_PENDING', 'AUTO_CLOSED', 'sla', 'SLA S2 auto-closed after 15 days', 'Claim auto-closed due to pending documents after 3 reminders.', ?)",
          ).run(c.claim_id, nowIso);
          db.prepare(
            "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'sla_auto_closed', 'sla', ?, ?)",
          ).run(c.claim_id, JSON.stringify({ rule: "S2", now: nowIso }), nowIso);
          actions.push({ claim_id: c.claim_id, action: "AUTO_CLOSED" });
          continue;
        }

        // S1: fewer than 3 reminders and >= 72 hours since last reminder / status_updated_at
        if (c.reminders_sent < 3 && hoursSinceRef >= 72) {
          const nextCount = c.reminders_sent + 1;
          db.prepare("UPDATE claims SET reminders_sent=?, last_reminder_at=? WHERE claim_id=?").run(
            nextCount,
            nowIso,
            c.claim_id,
          );
          db.prepare(
            "INSERT INTO notification_outbox (claim_id, recipient, template, payload_json, status, created_at) VALUES (?, 'customer', 'REMINDER', ?, 'SENT', ?)",
          ).run(c.claim_id, JSON.stringify({ reminder_number: nextCount }), nowIso);
          db.prepare(
            "INSERT INTO claim_status_history (claim_id, from_status, to_status, actor, note, customer_message, changed_at) VALUES (?, 'DOCS_PENDING', 'DOCS_PENDING', 'sla', ?, ?, ?)",
          ).run(
            c.claim_id,
            `SLA S1 reminder #${nextCount} queued`,
            `Reminder #${nextCount}: Please upload the missing documents for your claim.`,
            nowIso,
          );
          db.prepare(
            "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'sla_reminder_sent', 'sla', ?, ?)",
          ).run(c.claim_id, JSON.stringify({ rule: "S1", reminder_number: nextCount, now: nowIso }), nowIso);
          actions.push({ claim_id: c.claim_id, action: "REMINDER_SENT" });
        }
      } else if (c.status === "MANUAL_REVIEW" || c.status === "SENIOR_REVIEW") {
        // S3: > 48 hours since status_updated_at -> SLA_BREACH to ops lead
        const hoursSinceUpdate = (nowMs - statusUpdatedMs) / 3_600_000;
        if (hoursSinceUpdate > 48) {
          const alreadyBreached = db
            .prepare(
              "SELECT 1 FROM notification_outbox WHERE claim_id=? AND template='SLA_BREACH' AND created_at >= ?",
            )
            .get(c.claim_id, c.status_updated_at);
          if (!alreadyBreached) {
            db.prepare(
              "INSERT INTO notification_outbox (claim_id, recipient, template, payload_json, status, created_at) VALUES (?, 'ops_lead', 'SLA_BREACH', ?, 'SENT', ?)",
            ).run(
              c.claim_id,
              JSON.stringify({ status: c.status, hours_elapsed: Math.round(hoursSinceUpdate) }),
              nowIso,
            );
            db.prepare(
              "INSERT INTO audit_log (entity_type, entity_id, action, actor, payload_json, at) VALUES ('claim', ?, 'sla_breach', 'sla', ?, ?)",
            ).run(
              c.claim_id,
              JSON.stringify({ rule: "S3", status: c.status, hours_elapsed: Math.round(hoursSinceUpdate), now: nowIso }),
              nowIso,
            );
            actions.push({ claim_id: c.claim_id, action: "SLA_BREACH" });
          }
        }
      }
    }
    db.exec("COMMIT;");
  } catch (error) {
    db.exec("ROLLBACK;");
    throw error;
  }

  return { now: nowIso, actions };
}
