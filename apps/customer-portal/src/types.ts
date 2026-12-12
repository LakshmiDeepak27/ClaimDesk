export type ClaimType = "accident" | "glass" | "flood" | "theft";
export type LanguageCode = "en" | "hi" | "te" | "kn";

export type PartType =
  | "metal"
  | "plastic"
  | "rubber"
  | "fibreglass"
  | "glass"
  | "paint"
  | "labour"
  | "total";

export type DocType =
  | "RC"
  | "DRIVING_LICENCE"
  | "REPAIR_ESTIMATE"
  | "PHOTOS"
  | "FIR"
  | "BOTH_KEYS";

export interface Policy {
  policy_no: string;
  holder_first_name: string;
  city: string;
  vehicle_make_model: string;
  vehicle_reg_no: string;
  vehicle_first_reg_date: string;
  idv_inr: number;
  start_date: string;
  end_date: string;
  zero_dep_addon: boolean;
  ncb_percent: number;
  base_od_premium_inr: number;
}

export interface Garage {
  garage_id: string;
  name: string;
  city: string;
  network: boolean;
}

export interface Declarations {
  driver_had_valid_licence: boolean;
  alcohol_involved: boolean;
  commercial_use: boolean;
}

export interface EstimateLineInput {
  id: string;
  item: string;
  part_type: PartType;
  amount_inr: string;
}

export interface EstimateItemRecord {
  id: number;
  item: string;
  part_type: PartType;
  amount_inr: number;
}

export interface PhotoRecord {
  id: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
  url: string;
  validation_status?: "pending" | "valid" | "unclear" | "duplicate" | "irrelevant" | "needs_reupload";
}

export interface DocumentRecord {
  id: number;
  doc_type: DocType;
  file_name: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  uploaded_at: string | null;
  validation_status?: "pending" | "valid" | "unclear" | "duplicate" | "irrelevant" | "needs_reupload";
  has_file?: boolean;
  file_url?: string | null;
}

export interface PayoutBreakdownLine {
  item: string;
  part_type: PartType;
  gross_inr: number;
  depreciation_rate: number;
  depreciation_inr: number;
  net_inr: number;
}

export interface HistoryRecord {
  from_status: string | null;
  to_status: string;
  actor: string;
  note: string | null;
  changed_at: string;
}

export interface CustomerClaimSummary {
  claim_id: string;
  policy_no: string;
  garage_id: string | null;
  garage_name: string | null;
  garage_city: string | null;
  garage_network: boolean | null;
  claim_type: ClaimType;
  incident_date: string;
  reported_at: string;
  description: string;
  source_language?: LanguageCode;
  original_description?: string | null;
  english_translation?: string | null;
  translation_status?: string;
  damaged_areas_json?: string | null;
  driver_had_valid_licence: boolean;
  alcohol_involved: boolean;
  commercial_use: boolean;
  cause: string;
  status: string;
  status_updated_at: string;
  created_at: string;
  holder_first_name: string;
  vehicle_make_model: string;
  vehicle_reg_no: string;
  idv_inr: number;
  zero_dep_addon: boolean;
}

export interface CustomerMessageRecord {
  id: number;
  note: string;
  author: string;
  created_at: string;
}

export interface CustomerNotificationRecord {
  id: number;
  template: string;
  payload: { detail?: string; [k: string]: unknown } | null;
  status: string;
  created_at: string;
}

export interface CustomerClaimDetail {
  claim: CustomerClaimSummary;
  history: HistoryRecord[];
  documents: DocumentRecord[];
  photos: PhotoRecord[];
  estimate_items: EstimateItemRecord[];
  missing_documents: DocType[];
  customer_messages?: CustomerMessageRecord[];
  notifications?: CustomerNotificationRecord[];
  payout_summary?: {
    gross_estimate_inr?: number;
    depreciation_total_inr?: number;
    estimated_payable_inr: number;
    deductible_inr: number;
    ncb_at_stake_inr: number;
    zero_dep_applied: boolean;
    prior_approved_claims?: number;
    car_age_months?: number;
    breakdown: PayoutBreakdownLine[];
  };
}

export interface PendingPhoto {
  id: string;
  file: File;
  previewUrl: string;
}

export interface WizardDraft {
  step: number;
  claimType: ClaimType;
  incidentDate: string;
  description: string;
  damagedAreas: string[];
  garageId: string;
  cause: string;
  declarations: Declarations;
  docs: DocType[];
  estimate: EstimateLineInput[];
  updatedAt: string;
}

export type PortalView = "home" | "verify-file" | "verify-track" | "wizard" | "tracking";
