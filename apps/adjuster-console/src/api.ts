export type PartType = "metal" | "plastic" | "rubber" | "fibreglass" | "glass" | "paint" | "labour" | "total";
export type DocType =
  | "RC"
  | "DRIVING_LICENCE"
  | "REPAIR_ESTIMATE"
  | "PHOTOS"
  | "FIR"
  | "BOTH_KEYS";
export type NoteVisibility = "internal" | "customer";
export type EvidenceValidationStatus =
  | "pending"
  | "valid"
  | "unclear"
  | "duplicate"
  | "irrelevant"
  | "needs_reupload";

export interface QueueClaim {
  claim_id: string;
  policy_no: string;
  garage_id: string | null;
  garage_name: string | null;
  garage_network: number | null;
  claim_type: string;
  incident_date: string;
  reported_at: string;
  description: string;
  source_language: string;
  original_description: string | null;
  english_translation: string | null;
  translation_status: string;
  damaged_areas_json: string | null;
  driver_had_valid_licence: number;
  alcohol_involved: number;
  commercial_use: number;
  cause: string;
  status: string;
  status_updated_at: string;
  created_at: string;
  holder_first_name: string;
  vehicle_make_model: string;
  vehicle_reg_no: string;
  photo_count: number;
  document_count: number;
  age_days: number;
  estimated_payable_inr?: number | null;
  flags?: string[];
  hours_in_status?: number;
  sla_breached?: boolean;
  review_breached?: boolean;
  next_reminder_eligible?: boolean;
  auto_close_eligible?: boolean;
}

export interface ClaimsQueueResponse {
  claims: QueueClaim[];
  count: number;
  total: number;
  status_counts: Record<string, number>;
}

export interface EstimateItem {
  id: number;
  item: string;
  part_type: PartType;
  amount_inr: number;
}

export interface ClaimPhoto {
  id: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
  url: string;
  validation_status: EvidenceValidationStatus;
  review_remark: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

export interface ClaimDocument {
  id: number;
  doc_type: DocType;
  file_name: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  uploaded_at: string | null;
  validation_status: EvidenceValidationStatus;
  review_remark: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  has_file?: boolean;
  file_url?: string | null;
}

export interface DepreciationLine {
  item: string;
  part_type: PartType;
  gross_inr: number;
  depreciation_rate: number;
  depreciation_inr: number;
  net_inr: number;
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

export interface ClaimSlaState {
  hours_in_status: number;
  reminders_sent: number;
  last_reminder_at: string | null;
  next_reminder_eligible: boolean;
  next_reminder_at: string | null;
  auto_close_eligible: boolean;
  review_breached: boolean;
}

export interface TriageSummary {
  has_intake_trace?: boolean;
  is_seeded_historical?: boolean;
  rule: string | null;
  reason: string | null;
  evaluated_at?: string | null;
  flags: string[];
  flag_details?: FlagDetail[];
  decision_trace?: DecisionTraceEntry[] | null;
  gross_estimate_inr?: number;
  depreciation_total_inr?: number;
  estimated_payable_inr: number;
  deductible_inr: number;
  ncb_at_stake_inr: number;
  zero_dep_applied: boolean;
  prior_approved_claims?: number;
  car_age_months: number;
  breakdown: DepreciationLine[];
}

export interface OutboxNotification {
  id: number;
  recipient: "customer" | "ops_lead";
  template: string;
  payload: { detail?: string } | null;
  status: string;
  created_at: string;
}

export interface SlaActionResult {
  now: string;
  actions: Array<{ claim_id: string; action: "REMINDER_SENT" | "AUTO_CLOSED" | "SLA_BREACH" }>;
}

export interface ClaimNote {
  id: number;
  note: string;
  author: string;
  visibility: NoteVisibility;
  created_at: string;
}

export interface ClaimDetailResponse {
  claim: Omit<
    QueueClaim,
    "garage_network" | "driver_had_valid_licence" | "alcohol_involved" | "commercial_use"
  > & {
    policy_city: string;
    vehicle_first_reg_date: string;
    idv_inr: number;
    start_date: string;
    end_date: string;
    zero_dep_addon: boolean;
    ncb_percent: number;
    base_od_premium_inr: number;
    garage_city: string | null;
    garage_network: boolean | null;
    approved_amount_inr: number | null;
    reminders_sent: number | null;
    translation_error: string | null;
    translation_warning?: string | null;
    translated_at: string | null;
    translation_provider: string | null;
    driver_had_valid_licence: boolean;
    alcohol_involved: boolean;
    commercial_use: boolean;
  };
  estimate_items: EstimateItem[];
  documents: ClaimDocument[];
  required_documents: DocType[];
  missing_documents: DocType[];
  photos: ClaimPhoto[];
  history: Array<{
    from_status: string | null;
    to_status: string;
    actor: string;
    note: string | null;
    customer_message: string | null;
    changed_at: string;
  }>;
  notes: ClaimNote[];
  audit_trail: Array<{
    id: number;
    action: string;
    actor: string;
    payload: Record<string, unknown> | null;
    at: string;
  }>;
  triage?: TriageSummary;
  live_payout?: {
    rule?: string;
    reason?: string;
    flags?: string[];
    flag_details?: FlagDetail[];
    decision_trace?: DecisionTraceEntry[];
    gross_estimate_inr?: number;
    depreciation_total_inr?: number;
    estimated_payable_inr: number;
    deductible_inr: number;
    ncb_at_stake_inr: number;
    zero_dep_applied: boolean;
    prior_approved_claims?: number;
    car_age_months: number;
    breakdown: DepreciationLine[];
  };
  sla?: ClaimSlaState;
  notifications?: OutboxNotification[];
}

async function opsFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("X-ClaimDesk-Role", "officer");
  const response = await fetch(`/api${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof body.error === "string" ? body.error : `Request failed (${response.status})`,
    );
  }
  return body as T;
}

export function fetchClaimsQueue(params: {
  search: string;
  status: string;
  type: string;
  sort: string;
  flag?: string;
  network?: string;
  sla_risk?: string;
}): Promise<ClaimsQueueResponse> {
  const clean: Record<string, string> = {
    search: params.search,
    status: params.status,
    type: params.type,
    sort: params.sort,
  };
  if (params.flag) clean.flag = params.flag;
  if (params.network) clean.network = params.network;
  if (params.sla_risk) clean.sla_risk = params.sla_risk;
  const qs = new URLSearchParams(clean);
  return opsFetch<ClaimsQueueResponse>(`/claims?${qs}`);
}

export function fetchClaimDetail(claimId: string): Promise<ClaimDetailResponse> {
  return opsFetch<ClaimDetailResponse>(`/claims/${encodeURIComponent(claimId)}`);
}

export function updateClaimStatus(
  claimId: string,
  payload: {
    status: string;
    note?: string;
    customer_message?: string;
    requested_documents?: DocType[];
  },
): Promise<{ claim_id: string; status: string; status_updated_at: string }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function postClaimNote(
  claimId: string,
  payload: { note: string; visibility: NoteVisibility; author?: string },
): Promise<ClaimNote> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function addOfficerEstimate(
  claimId: string,
  payload: { item: string; part_type: PartType; amount_inr: number; reason?: string },
): Promise<{ estimate_items: EstimateItem[] }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateOfficerEstimate(
  claimId: string,
  itemId: number,
  payload: { item: string; part_type: PartType; amount_inr: number; reason?: string },
): Promise<{ estimate_items: EstimateItem[] }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/estimate/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteOfficerEstimate(
  claimId: string,
  itemId: number,
): Promise<{ estimate_items: EstimateItem[] }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/estimate/${itemId}`, {
    method: "DELETE",
  });
}

export function retryClaimTranslation(
  claimId: string,
): Promise<{ translation_status: string; translation_error: string | null }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ force: true }),
  });
}

export function validateClaimPhoto(
  claimId: string,
  photoId: number,
  payload: { validation_status: EvidenceValidationStatus; review_remark?: string },
): Promise<{ photo: ClaimPhoto }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/photos/${photoId}/validation`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function validateClaimDocument(
  claimId: string,
  docId: number,
  payload: { validation_status: EvidenceValidationStatus; review_remark?: string },
): Promise<{ document: ClaimDocument }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/documents/${docId}/validation`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function runSlaNow(now?: string): Promise<SlaActionResult> {
  return opsFetch<SlaActionResult>("/admin/run-sla", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(now ? { now } : {}),
  });
}

// --- Level 3: Claims Reviewer Copilot --------------------------------------

export interface CopilotRecommendation {
  claim_reference: string;
  executive_summary: string;
  current_status: string;
  review_reason: string;
  policy_findings: string;
  payout_assessment: {
    engine_estimated_payable_inr: number;
    engine_rule: string;
    explanation: string;
  };
  risk_assessment: { flags: string[]; explanation: string };
  evidence_assessment: { missing_documents: string[]; concerns: string };
  recommended_action: {
    action: string;
    rationale: string;
    clause_refs: string[];
  };
  customer_message_draft: string;
  confidence: "low" | "medium" | "high";
  limitations: string[];
}

export interface CopilotTraceEntry {
  step: number;
  type: "model" | "tool" | "error";
  tool?: string;
  arguments?: unknown;
  result_summary?: string;
  detail?: string;
}

export interface CopilotInvestigation {
  id: number;
  claim_id: string;
  officer_id: string;
  request: string;
  status: "completed" | "failed" | "accepted" | "edited" | "dismissed";
  model: string;
  recommendation: CopilotRecommendation | null;
  edited_recommendation: CopilotRecommendation | null;
  trace: CopilotTraceEntry[];
  iterations: number;
  tool_calls: number;
  error: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
}

export function fetchCopilotConfig(): Promise<{ configured: boolean; model: string | null }> {
  return opsFetch<{ configured: boolean; model: string | null }>("/copilot/config");
}

export function runCopilotInvestigation(claimId: string, request: string): Promise<{ investigation: CopilotInvestigation }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/copilot/investigate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request }),
  });
}

export function fetchCopilotInvestigations(claimId: string): Promise<{ investigations: CopilotInvestigation[] }> {
  return opsFetch(`/claims/${encodeURIComponent(claimId)}/copilot/investigations`);
}

export function decideCopilotInvestigation(
  investigationId: number,
  decision: "accepted" | "edited" | "dismissed",
  payload: { decision_note?: string; edited_recommendation?: CopilotRecommendation } = {},
): Promise<{ investigation: CopilotInvestigation }> {
  return opsFetch(`/copilot/investigations/${investigationId}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, ...payload }),
  });
}
