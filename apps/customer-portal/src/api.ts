import type {
  ClaimType,
  CustomerClaimDetail,
  Declarations,
  DocType,
  DocumentRecord,
  Garage,
  LanguageCode,
  PartType,
  PhotoRecord,
  Policy,
} from "./types";

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new Error("Unable to reach Claimora servers. Check your connection and try again.");
  }
  const text = await response.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data.error === "string"
        ? data.error
        : `Something went wrong (${response.status}). Please try again.`;
    throw new Error(message);
  }
  return (data ?? {}) as T;
}

export async function fetchGarages(): Promise<Garage[]> {
  const data = await apiJson<{ garages: Garage[] }>("/garages");
  return data.garages ?? [];
}

export async function lookupPolicy(policyNo: string, regNo: string): Promise<Policy> {
  const qs = new URLSearchParams({
    policy_no: policyNo.trim(),
    reg_no: regNo.trim(),
  });
  const data = await apiJson<{ policy: Policy }>(`/policies/lookup?${qs}`);
  return data.policy;
}

export interface CreateClaimBody {
  policy_no: string;
  reg_no: string;
  claim_type: ClaimType;
  incident_date: string;
  description: string;
  source_language?: LanguageCode;
  damaged_areas?: string[];
  garage_id?: string;
  declarations: Declarations & { cause: string };
  documents_submitted: DocType[];
  estimate: Array<{ item: string; part_type: PartType; amount_inr: number }>;
}

export async function createClaim(body: CreateClaimBody): Promise<{
  claim_id: string;
  status: string;
  status_updated_at: string;
}> {
  return apiJson("/claims", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchCustomerClaim(
  claimId: string,
  policyNo: string,
  regNo: string,
): Promise<CustomerClaimDetail> {
  const qs = new URLSearchParams({
    policy_no: policyNo.trim(),
    reg_no: regNo.trim(),
  });
  return apiJson<CustomerClaimDetail>(
    `/claims/${encodeURIComponent(claimId.trim().toUpperCase())}/customer?${qs}`,
  );
}

export async function addCustomerDocuments(
  claimId: string,
  policyNo: string,
  regNo: string,
  documents: DocType[],
): Promise<void> {
  await apiJson(`/claims/${encodeURIComponent(claimId)}/customer/documents`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policy_no: policyNo.trim(),
      reg_no: regNo.trim(),
      documents,
    }),
  });
}

export async function addCustomerEstimate(
  claimId: string,
  policyNo: string,
  regNo: string,
  estimate: Array<{ item: string; part_type: PartType; amount_inr: number }>,
): Promise<void> {
  await apiJson(`/claims/${encodeURIComponent(claimId)}/customer/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policy_no: policyNo.trim(),
      reg_no: regNo.trim(),
      estimate,
    }),
  });
}

function inferImageMime(file: File): string {
  const raw = file.type.trim().toLowerCase();
  if (raw === "image/jpg") return "image/jpeg";
  if (raw === "image/jpeg" || raw === "image/png" || raw === "image/webp") return raw;
  const name = file.name.toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  return raw;
}

export function validateImageFile(file: File): string | null {
  const mime = inferImageMime(file);
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
    return `"${file.name}" is not a supported format. Please choose a JPEG, PNG, or WebP photo.`;
  }
  if (file.size === 0) {
    return `"${file.name}" appears to be empty.`;
  }
  if (file.size > 8 * 1024 * 1024) {
    return `"${file.name}" exceeds the 8 MB limit. Please choose a smaller photo.`;
  }
  return null;
}

export function uploadSinglePhoto(
  claimId: string,
  file: File,
  policyNo: string,
  regNo: string,
  onProgress?: (pct: number) => void,
): Promise<PhotoRecord> {
  return new Promise((resolve, reject) => {
    const mime = inferImageMime(file);
    const qs = new URLSearchParams({
      policy_no: policyNo.trim(),
      reg_no: regNo.trim(),
    });
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/claims/${encodeURIComponent(claimId)}/photos?${qs}`);
    xhr.setRequestHeader("Content-Type", mime || "application/octet-stream");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.photo) {
        resolve(parsed.photo as PhotoRecord);
        return;
      }
      const errMsg =
        parsed && typeof parsed.error === "string"
          ? parsed.error
          : `Could not upload "${file.name}" (${xhr.status}). Please retry.`;
      reject(new Error(errMsg));
    };
    xhr.onerror = () => {
      reject(new Error(`Network error while uploading "${file.name}". Tap retry to upload again.`));
    };
    xhr.send(file);
  });
}

export function validateDocumentFile(file: File): string | null {
  const name = file.name.toLowerCase();
  const mime = file.type.trim().toLowerCase();
  const validMime = ["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mime);
  const validExt = /\.(pdf|jpe?g|png|webp)$/i.test(name);
  if (!validMime && !validExt) {
    return `"${file.name}" is not supported. Upload a PDF, JPEG, PNG, or WebP document.`;
  }
  if (file.size === 0) {
    return `"${file.name}" appears to be empty.`;
  }
  if (file.size > 8 * 1024 * 1024) {
    return `"${file.name}" exceeds the 8 MB upload limit.`;
  }
  return null;
}

export async function uploadClaimDocumentFile(
  claimId: string,
  policyNo: string,
  regNo: string,
  docType: DocType,
  file: File,
): Promise<DocumentRecord> {
  const qs = new URLSearchParams({
    policy_no: policyNo.trim(),
    reg_no: regNo.trim(),
    doc_type: docType,
    file_name: file.name,
  });
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch(`/api/claims/${encodeURIComponent(claimId)}/customer/documents/upload?${qs}`, {
    method: "POST",
    body: form,
  });
  const text = await res.text();
  let json: { document?: DocumentRecord; error?: string } | null = null;
  try {
    json = JSON.parse(text) as { document?: DocumentRecord; error?: string };
  } catch {
    json = null;
  }
  if (!res.ok || !json?.document) {
    throw new Error(json?.error ?? `Could not upload "${file.name}" (${res.status}).`);
  }
  return json.document;
}

export async function submitCustomerNcbDecision(
  claimId: string,
  policyNo: string,
  regNo: string,
  decision: "proceed" | "withdraw",
): Promise<{ claim_id: string; status: string; status_updated_at: string }> {
  return apiJson(`/claims/${encodeURIComponent(claimId)}/customer/ncb-decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policy_no: policyNo.trim(),
      reg_no: regNo.trim(),
      decision,
    }),
  });
}

export interface TranslatePreviewResult {
  source_language: string;
  detected_language: string;
  detected_label: string;
  original_description: string;
  english_translation: string | null;
  translation_status: "NOT_NEEDED" | "PENDING" | "COMPLETED" | "FAILED" | "UNCONFIGURED";
  translation_error: string | null;
  translation_provider: string | null;
  cached: boolean;
}

export async function translateTextPreview(
  text: string,
  sourceLanguage?: string,
  force = false,
): Promise<TranslatePreviewResult> {
  return apiJson<TranslatePreviewResult>("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      source_language: sourceLanguage,
      force,
    }),
  });
}
