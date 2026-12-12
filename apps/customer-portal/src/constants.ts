import type { ClaimType, DocType, PartType, WizardDraft } from "./types";

export const WIZARD_STEPS = [
  "Incident",
  "Garage",
  "Declarations",
  "Documents & Photos",
  "Estimate",
  "Review",
] as const;

export const CLAIM_TYPE_OPTIONS: Array<{
  value: ClaimType;
  label: string;
  hint: string;
  defaultCause: string;
  placeholder: string;
}> = [
  {
    value: "accident",
    label: "Accident",
    hint: "Collision, dent, or impact damage",
    defaultCause: "collision",
    placeholder: "e.g. Rear-ended at a traffic signal; rear bumper and tail lamp damaged.",
  },
  {
    value: "glass",
    label: "Broken glass",
    hint: "Windshield, window, or sunroof crack",
    defaultCause: "glass_breakage",
    placeholder: "e.g. Stone hit the front windshield on the highway leaving a wide crack.",
  },
  {
    value: "flood",
    label: "Flood or water",
    hint: "Waterlogging, heavy rain, or storm",
    defaultCause: "flood",
    placeholder: "e.g. Basement parking flooded during heavy rain; water entered cabin.",
  },
  {
    value: "theft",
    label: "Theft",
    hint: "Vehicle stolen or missing",
    defaultCause: "theft",
    placeholder: "e.g. Parked outside home overnight and found missing in the morning.",
  },
];

export const CAUSE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "collision", label: "Collision / road impact" },
  { value: "glass_breakage", label: "Broken glass / stone hit" },
  { value: "flood", label: "Flood / natural calamity" },
  { value: "fire", label: "Fire / external heat" },
  { value: "theft", label: "Theft" },
  { value: "mechanical_breakdown", label: "Mechanical or electrical breakdown" },
  { value: "wear_and_tear", label: "Normal wear and tear" },
  { value: "other", label: "Other incident" },
];

export const REQUIRED_DOCS_BY_TYPE: Record<ClaimType, DocType[]> = {
  accident: ["RC", "DRIVING_LICENCE", "REPAIR_ESTIMATE", "PHOTOS"],
  theft: ["RC", "DRIVING_LICENCE", "FIR", "BOTH_KEYS"],
  flood: ["RC", "PHOTOS", "REPAIR_ESTIMATE"],
  glass: ["RC", "PHOTOS", "REPAIR_ESTIMATE"],
};

export const CHECKLIST_DOC_TYPES: DocType[] = [
  "RC",
  "DRIVING_LICENCE",
  "REPAIR_ESTIMATE",
  "FIR",
  "BOTH_KEYS",
];

export const DOC_META: Record<DocType, { label: string; help: string }> = {
  RC: {
    label: "Registration Certificate (RC)",
    help: "Smart card or DigiLocker copy of your vehicle RC",
  },
  DRIVING_LICENCE: {
    label: "Driving Licence",
    help: "Valid licence of the person driving at the time",
  },
  REPAIR_ESTIMATE: {
    label: "Garage Repair Estimate",
    help: "Itemised part and labour quote from the workshop",
  },
  PHOTOS: {
    label: "Damage Photos",
    help: "Clear photos of the damaged area and number plate",
  },
  FIR: {
    label: "Police FIR Copy",
    help: "First Information Report filed for vehicle theft",
  },
  BOTH_KEYS: {
    label: "Both Original Keys",
    help: "Both sets of vehicle keys required for theft verification",
  },
};

export const PART_TYPE_OPTIONS: Array<{ value: PartType; label: string }> = [
  { value: "metal", label: "Metal" },
  { value: "plastic", label: "Plastic" },
  { value: "rubber", label: "Rubber" },
  { value: "fibreglass", label: "Fibreglass" },
  { value: "glass", label: "Glass" },
  { value: "paint", label: "Paint" },
  { value: "labour", label: "Labour" },
  { value: "total", label: "Total / Lump sum" },
];

export const COMMON_ESTIMATE_PRESETS: Array<{ item: string; part_type: PartType }> = [
  { item: "Rear bumper", part_type: "plastic" },
  { item: "Front bumper", part_type: "plastic" },
  { item: "Windshield", part_type: "glass" },
  { item: "Door / Fender", part_type: "metal" },
  { item: "Paint", part_type: "paint" },
  { item: "Labour", part_type: "labour" },
];

export function formatReadableDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const ACCEPTED_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function formatIstDateTime(iso: string): string {
  if (!iso) return "";
  const [datePart, timePart] = iso.split("T");
  if (!datePart) return iso;
  const [y, m, d] = datePart.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dateLabel = y && m && d ? `${d} ${months[m - 1] ?? m} ${y}` : datePart;
  if (!timePart) return dateLabel;
  const [hhRaw, mm = "00"] = timePart.split(":");
  const hh = Number(hhRaw);
  if (Number.isNaN(hh)) return `${dateLabel}, ${timePart}`;
  const suffix = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${dateLabel}, ${h12}:${mm} ${suffix}`;
}

export function todayIsoLocal(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "01";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function titleStatus(status: string): string {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface StatusGuidance {
  tone: "neutral" | "warn" | "teal" | "danger";
  headline: string;
  nextStep: (opts: {
    missingDocs: DocType[];
    garageName: string | null;
    garageNetwork: boolean | null;
  }) => string;
}

export const STATUS_GUIDANCE: Record<string, StatusGuidance> = {
  SUBMITTED: {
    tone: "neutral",
    headline: "Claim received",
    nextStep: ({ missingDocs }) =>
      missingDocs.length > 0
        ? `Your claim is in our queue. Add the missing items below (${missingDocs.map((d) => DOC_META[d].label).join(", ")}) so our team can assess it without delay.`
        : "Your claim is in our intake queue. Our claims team is reviewing your details — no action is needed from you right now.",
  },
  DOCS_PENDING: {
    tone: "warn",
    headline: "Action needed: missing documents",
    nextStep: ({ missingDocs }) =>
      missingDocs.length > 0
        ? `Please provide: ${missingDocs.map((d) => DOC_META[d].label).join(", ")}. Your claim will move to review as soon as these are received.`
        : "Your documents have been received and are awaiting verification by our claims desk.",
  },
  MANUAL_REVIEW: {
    tone: "neutral",
    headline: "With a claims officer",
    nextStep: () =>
      "A claims specialist is reviewing your policy coverage, estimate, and incident details. We will update this timeline as soon as a decision is made.",
  },
  SENIOR_REVIEW: {
    tone: "neutral",
    headline: "Senior specialist review",
    nextStep: () =>
      "Your claim has been escalated to a senior claims officer for detailed verification. No action is needed from you unless we request additional information.",
  },
  CUSTOMER_CONFIRMATION_PENDING: {
    tone: "warn",
    headline: "Awaiting your confirmation",
    nextStep: () =>
      "Please review the estimated payout vs your No-Claim Bonus impact and confirm with our claims desk before we proceed.",
  },
  FAST_TRACK_APPROVED: {
    tone: "teal",
    headline: "Fast-track approved",
    nextStep: ({ garageName, garageNetwork }) =>
      garageName && garageNetwork
        ? `You're approved for cashless repair at ${garageName}. Coordinate drop-off with the garage — we settle the approved share directly with them.`
        : "Your claim is fast-track approved. Proceed with repairs and retain your final GST invoice for settlement.",
  },
  APPROVED: {
    tone: "teal",
    headline: "Claim approved",
    nextStep: ({ garageName, garageNetwork }) =>
      garageName && garageNetwork
        ? `Approved for cashless repair at ${garageName}. Contact the garage to schedule your repair and share your claim reference.`
        : garageName
          ? `Approved on a reimbursement basis for repairs at ${garageName}. Pay the workshop and submit your final invoice for payout.`
          : "Your claim is approved. Select or visit a repair garage and keep your final repair invoice for settlement.",
  },
  SETTLED: {
    tone: "teal",
    headline: "Claim settled",
    nextStep: () =>
      "Settlement for this claim is complete. Keep this reference for your records.",
  },
  REJECTED: {
    tone: "danger",
    headline: "Claim not approved",
    nextStep: () =>
      "This claim could not be approved under policy terms. Contact Claimora support with your claim reference if you have additional evidence or questions.",
  },
  AUTO_CLOSED: {
    tone: "danger",
    headline: "Claim closed due to inactivity",
    nextStep: () =>
      "This claim was automatically closed after pending documents were not received within the reminder window. Contact support if you need to reopen it.",
  },
};

// Non-sensitive draft persistence: explicitly omits policy numbers, vehicle reg,
// holder names, and File binaries.
const DRAFT_KEY = "claimora.customer.draft.v1";
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function loadNonSensitiveDraft(): WizardDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WizardDraft>;
    if (!parsed || typeof parsed.step !== "number" || !parsed.updatedAt) return null;
    const age = Date.now() - Date.parse(parsed.updatedAt);
    if (Number.isNaN(age) || age > DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    if (!["accident", "glass", "flood", "theft"].includes(String(parsed.claimType))) {
      return null;
    }
    return {
      step: Math.min(6, Math.max(1, parsed.step)),
      claimType: parsed.claimType as ClaimType,
      incidentDate: typeof parsed.incidentDate === "string" ? parsed.incidentDate : "",
      description: typeof parsed.description === "string" ? parsed.description : "",
      damagedAreas: Array.isArray(parsed.damagedAreas)
        ? (parsed.damagedAreas as string[])
        : [],
      garageId: typeof parsed.garageId === "string" ? parsed.garageId : "",
      cause: typeof parsed.cause === "string" ? parsed.cause : "collision",
      declarations: {
        driver_had_valid_licence: parsed.declarations?.driver_had_valid_licence ?? true,
        alcohol_involved: parsed.declarations?.alcohol_involved ?? false,
        commercial_use: parsed.declarations?.commercial_use ?? false,
      },
      docs: Array.isArray(parsed.docs) ? (parsed.docs as DocType[]) : [],
      estimate:
        Array.isArray(parsed.estimate) && parsed.estimate.length > 0
          ? parsed.estimate
          : [{ id: "est-1", item: "", part_type: "metal", amount_inr: "" }],
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveNonSensitiveDraft(draft: WizardDraft): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota / private-browsing failures silently.
  }
}

export function clearNonSensitiveDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore storage errors silently.
  }
}
