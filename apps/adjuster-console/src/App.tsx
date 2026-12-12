import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  addOfficerEstimate,
  deleteOfficerEstimate,
  fetchClaimDetail,
  fetchClaimsQueue,
  postClaimNote,
  retryClaimTranslation,
  runSlaNow,
  updateClaimStatus,
  updateOfficerEstimate,
  validateClaimDocument,
  validateClaimPhoto,
  type ClaimDetailResponse,
  type DocType,
  type EstimateItem,
  type EvidenceValidationStatus,
  type NoteVisibility,
  type PartType,
  type QueueClaim,
} from "./api";
import { DocumentInspectionModal, getDocLabel } from "./components/DocumentInspectionModal";
import { EvidenceReviewSection } from "./components/EvidenceReviewSection";
import {
  AlertIcon,
  CameraIcon,
  CheckCircleIcon,
  ClaimTypeIcon,
  ClockIcon,
  FileTextIcon,
  FilterLinesIcon,
  InboxIcon,
  LayersIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  WrenchIcon,
} from "./components/Icons";
import { PhotoInspectionModal } from "./components/PhotoInspectionModal";
import { SelectDropdown } from "./components/SelectDropdown";

const STATUSES = [
  "SUBMITTED",
  "DOCS_PENDING",
  "MANUAL_REVIEW",
  "SENIOR_REVIEW",
  "FAST_TRACK_APPROVED",
  "APPROVED",
  "REJECT_RECOMMENDED",
  "CUSTOMER_CONFIRMATION_PENDING",
  "SETTLED",
  "REJECTED",
  "AUTO_CLOSED",
] as const;

const CONSEQUENTIAL_STATUSES = new Set([
  "APPROVED",
  "FAST_TRACK_APPROVED",
  "SETTLED",
  "REJECTED",
  "REJECT_RECOMMENDED",
  "SENIOR_REVIEW",
  "AUTO_CLOSED",
]);

const CLOSED_STATUSES = new Set([
  "APPROVED",
  "FAST_TRACK_APPROVED",
  "SETTLED",
  "REJECTED",
  "AUTO_CLOSED",
]);

const PENDING_STATUSES = new Set([
  "SUBMITTED",
  "DOCS_PENDING",
  "CUSTOMER_CONFIRMATION_PENDING",
]);

const REVIEW_STATUSES = new Set([
  "MANUAL_REVIEW",
  "SENIOR_REVIEW",
  "REJECT_RECOMMENDED",
]);

const PART_TYPES: PartType[] = ["metal", "plastic", "glass", "rubber", "labour"];

const LANG_LABELS: Record<string, string> = {
  en: "English",
  hi: "हिन्दी (Hindi)",
  te: "తెలుగు (Telugu)",
  kn: "ಕನ್ನಡ (Kannada)",
};

const MISSING_DOC_PHRASE: Record<DocType, string> = {
  PHOTOS: "photos",
  REPAIR_ESTIMATE: "repair estimate",
  RC: "registration certificate",
  DRIVING_LICENCE: "driving licence",
  FIR: "police FIR",
  BOTH_KEYS: "both keys",
};

const title = (s: string) =>
  s
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

function formatInboxStatus(status: string): string {
  if (status === "DOCS_PENDING") return "Documents pending";
  if (status === "FAST_TRACK_APPROVED") return "Fast-track approved";
  return title(status);
}

function formatHeaderStatus(status: string): string {
  if (status === "DOCS_PENDING") return "Docs pending";
  if (status === "FAST_TRACK_APPROVED") return "Fast-track approved";
  return title(status);
}

function formatClaimSubtitleType(claimType: string): string {
  if (claimType === "theft") return "Theft claim";
  return `${title(claimType)} damage`;
}

function formatAgeBadge(ageDays: number, status: string): { label: string; urgent: boolean } {
  if (ageDays <= 0) return { label: "Today", urgent: false };
  const open = !CLOSED_STATUSES.has(status);
  return { label: `${ageDays}d`, urgent: open && ageDays >= 3 };
}

function formatMissingSummary(missingDocs: DocType[]): string {
  const items = missingDocs.map((d) => MISSING_DOC_PHRASE[d] ?? title(d).toLowerCase());
  if (items.length === 0) return "";
  const formatted =
    items.length === 1
      ? items[0]
      : items.length === 2
        ? `${items[0]} and ${items[1]}`
        : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

const formatInr = (n: unknown) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

function parseDamagedAreas(c: { damaged_areas_json?: string | null; description?: string }): string[] {
  let areas: string[] = [];
  if (c.damaged_areas_json) {
    try {
      const parsed = JSON.parse(String(c.damaged_areas_json));
      if (Array.isArray(parsed)) areas = parsed.map(String);
    } catch {
      areas = [];
    }
  }
  if (areas.length === 0 && c.description) {
    const match = /Damaged areas:\s*(.+)$/im.exec(String(c.description));
    if (match) areas = match[1].split(",").map((s) => s.trim()).filter(Boolean);
  }
  return areas;
}

interface PendingConfirm {
  title: string;
  body: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

type InboxTab = "ALL" | "PENDING" | "REVIEW";
type ReviewTab = "Overview" | "Evidence" | "Estimate" | "Policy" | "Activity";

export default function App() {
  const [rows, setRows] = useState<QueueClaim[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [queueMode, setQueueMode] = useState<"cards" | "table">("cards");
  const [showFiltersDrawer, setShowFiltersDrawer] = useState(false);

  const [inboxTab, setInboxTab] = useState<InboxTab>("ALL");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("newest");
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<ClaimDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [notice, setNotice] = useState("");

  // Action & Update Claim modal state
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState("");
  const [statusReason, setStatusReason] = useState("");
  const [statusCustomerMsg, setStatusCustomerMsg] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  // Notes state (strictly separated)
  const [noteInput, setNoteInput] = useState("");
  const [customerMsgInput, setCustomerMsgInput] = useState("");

  // Estimate editor state
  const [estItem, setEstItem] = useState("");
  const [estPart, setEstPart] = useState<PartType>("metal");
  const [estAmount, setEstAmount] = useState("");
  const [estReason, setEstReason] = useState("");
  const [editingEstimateId, setEditingEstimateId] = useState<number | null>(null);

  // Evidence & history state
  const [timelineTab, setTimelineTab] = useState<"history" | "audit" | "notifications">("history");
  const [reviewTab, setReviewTab] = useState<ReviewTab>("Evidence");
  const [photoModalIndex, setPhotoModalIndex] = useState<number | null>(null);
  const [inspectDocId, setInspectDocId] = useState<number | null>(null);
  const [translating, setTranslating] = useState(false);
  const [slaBusy, setSlaBusy] = useState(false);
  const [evidenceRequestTrigger, setEvidenceRequestTrigger] = useState<{
    nonce: number;
    docs?: DocType[];
  } | null>(null);

  const loadQueue = useCallback(async (manual = false) => {
    setError("");
    if (manual) setRefreshing(true);
    try {
      const d = await fetchClaimsQueue({ search, status, type, sort });
      setRows(d.claims);
      setTotal(d.total ?? d.claims.length);
      setStatusCounts(d.status_counts ?? {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, status, type, sort]);

  useEffect(() => {
    const t = setTimeout(() => void loadQueue(), 160);
    return () => clearTimeout(t);
  }, [loadQueue]);

  const visibleRows = useMemo(() => {
    if (status) return rows;
    if (inboxTab === "PENDING") {
      return rows.filter((r) => PENDING_STATUSES.has(r.status));
    }
    if (inboxTab === "REVIEW") {
      return rows.filter((r) => REVIEW_STATUSES.has(r.status));
    }
    return rows;
  }, [rows, inboxTab, status]);

  useEffect(() => {
    setSelected((cur) => {
      if (visibleRows.length === 0) return "";
      if (!cur || !visibleRows.some((row) => row.claim_id === cur)) {
        return visibleRows[0].claim_id;
      }
      return cur;
    });
  }, [visibleRows]);

  useEffect(() => {
    setEvidenceRequestTrigger(null);
    setInspectDocId(null);
    setPhotoModalIndex(null);
    if (!selected) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetailLoading(true);
    fetchClaimDetail(selected)
      .then((d) => {
        if (!live) return;
        setDetail(d);
        setNextStatus(d.claim?.status ?? "SUBMITTED");
        setEditingEstimateId(null);
        setEstItem("");
        setEstAmount("");
        setEstReason("");
        setStatusCustomerMsg("");
      })
      .catch((e) => {
        if (live) setError((e as Error).message);
      })
      .finally(() => {
        if (live) setDetailLoading(false);
      });
    return () => {
      live = false;
    };
  }, [selected, notice]);

  const currentIndex = useMemo(
    () => visibleRows.findIndex((r) => r.claim_id === selected),
    [visibleRows, selected],
  );

  const stepClaim = useCallback(
    (delta: number) => {
      if (currentIndex === -1) return;
      const target = visibleRows[currentIndex + delta];
      if (target) {
        setSelected(target.claim_id);
        setFeedback("");
        setError("");
      }
    },
    [currentIndex, visibleRows],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        stepClaim(1);
      } else if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        stepClaim(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepClaim]);

  const performStatusMutation = async (payload: {
    status: string;
    note?: string;
    customer_message?: string;
    requested_documents?: DocType[];
  }) => {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      await updateClaimStatus(selected, payload);
      setStatusReason("");
      setStatusCustomerMsg("");
      setUpdateModalOpen(false);
      setFeedback(`Status updated to ${title(payload.status)}.`);
      setNotice(String(Date.now()));
      await loadQueue();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
      setPendingConfirm(null);
    }
  };

  const handleStatusSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !nextStatus || saving) return;
    if (nextStatus === "REJECTED" && !statusReason.trim()) {
      setError("Please provide an internal/audit reason before rejecting a claim.");
      return;
    }

    const payload = {
      status: nextStatus,
      note: statusReason.trim() || `Status updated to ${title(nextStatus)}`,
      customer_message: statusCustomerMsg.trim() || undefined,
    };

    if (CONSEQUENTIAL_STATUSES.has(nextStatus)) {
      setPendingConfirm({
        title: `Confirm status change: ${title(nextStatus)}`,
        body:
          nextStatus === "REJECTED"
            ? `This will reject ${selected} and notify the customer tracking view. Audit reason: "${payload.note}".`
            : `Update ${selected} to ${title(nextStatus)}? This decision will be written to the immutable audit trail${payload.customer_message ? " and shared with the customer" : ""}.`,
        danger: nextStatus === "REJECTED" || nextStatus === "REJECT_RECOMMENDED",
        onConfirm: () => performStatusMutation(payload),
      });
      return;
    }

    void performStatusMutation(payload);
  };

  const handleValidatePhoto = async (
    photoId: number,
    validationStatus: EvidenceValidationStatus,
    reviewRemark?: string,
  ) => {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      await validateClaimPhoto(selected, photoId, {
        validation_status: validationStatus,
        review_remark: reviewRemark,
      });
      setFeedback(`Photo validation updated: ${title(validationStatus)}.`);
      setNotice(String(Date.now()));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleValidateDocument = async (
    docId: number,
    validationStatus: EvidenceValidationStatus,
    reviewRemark?: string,
  ) => {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      await validateClaimDocument(selected, docId, {
        validation_status: validationStatus,
        review_remark: reviewRemark,
      });
      setFeedback(`Document validation updated: ${title(validationStatus)}.`);
      setNotice(String(Date.now()));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleEvidenceDocumentRequest = async (payload: {
    requested_documents: DocType[];
    customer_message: string;
    internal_remark: string;
  }) => {
    await performStatusMutation({
      status: "DOCS_PENDING",
      note: payload.internal_remark,
      customer_message: payload.customer_message,
      requested_documents: payload.requested_documents,
    });
  };

  const handleEscalateSenior = () => {
    if (!selected || saving) return;
    setPendingConfirm({
      title: `Escalate ${selected} to Senior Review`,
      body: "Moves this claim to SENIOR_REVIEW queue with audit record. Proceed?",
      onConfirm: () =>
        performStatusMutation({
          status: "SENIOR_REVIEW",
          note: statusReason.trim() || "Escalated by claims officer for senior specialist review",
          customer_message: "Your claim has been escalated to a senior specialist for detailed review.",
        }),
    });
  };

  const submitNoteWithMode = async (mode: NoteVisibility, rawText: string) => {
    const trimmed = rawText.trim();
    if (!selected || !trimmed || saving) return;

    const execute = async () => {
      setSaving(true);
      setError("");
      setFeedback("");
      try {
        await postClaimNote(selected, {
          note: trimmed,
          visibility: mode,
          author: "officer",
        });
        if (mode === "internal") {
          setNoteInput("");
        } else {
          setCustomerMsgInput("");
        }
        setFeedback(
          mode === "customer"
            ? "Customer message posted to tracking & audit log."
            : "Internal note saved.",
        );
        setNotice(String(Date.now()));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSaving(false);
        setPendingConfirm(null);
      }
    };

    if (mode === "customer") {
      setPendingConfirm({
        title: "Send customer-visible message",
        body: `This message will appear on ${selected}'s customer tracking screen: "${trimmed}"`,
        onConfirm: execute,
      });
      return;
    }

    await execute();
  };

  const handleSaveInternalNote = async (e?: FormEvent) => {
    e?.preventDefault();
    await submitNoteWithMode("internal", noteInput);
  };

  const handleSendCustomerMessage = async (e: FormEvent) => {
    e.preventDefault();
    await submitNoteWithMode("customer", customerMsgInput);
  };

  const handleEstimateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || saving) return;
    const cleanItem = estItem.trim();
    const parsedAmount = Number.parseInt(estAmount, 10);
    if (!cleanItem || !Number.isInteger(parsedAmount) || parsedAmount < 0) {
      setError("Enter a valid repair item name and non-negative integer amount in INR.");
      return;
    }
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      if (editingEstimateId !== null) {
        await updateOfficerEstimate(selected, editingEstimateId, {
          item: cleanItem,
          part_type: estPart,
          amount_inr: parsedAmount,
          reason: estReason.trim() || undefined,
        });
        setFeedback(`Updated repair estimate line "${cleanItem}".`);
      } else {
        await addOfficerEstimate(selected, {
          item: cleanItem,
          part_type: estPart,
          amount_inr: parsedAmount,
          reason: estReason.trim() || undefined,
        });
        setFeedback(`Added repair estimate line "${cleanItem}".`);
      }
      setEditingEstimateId(null);
      setEstItem("");
      setEstAmount("");
      setEstReason("");
      setNotice(String(Date.now()));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveEstimate = (item: EstimateItem) => {
    if (!selected || saving) return;
    setPendingConfirm({
      title: "Remove repair estimate line",
      body: `Remove "${item.item}" (${formatInr(item.amount_inr)}) from ${selected}? This removal is permanently audited.`,
      danger: true,
      onConfirm: async () => {
        setSaving(true);
        setError("");
        setFeedback("");
        try {
          await deleteOfficerEstimate(selected, item.id);
          setFeedback(`Removed estimate line "${item.item}".`);
          setNotice(String(Date.now()));
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setSaving(false);
          setPendingConfirm(null);
        }
      },
    });
  };

  const handleRetryTranslation = async () => {
    if (!selected || translating) return;
    setTranslating(true);
    setError("");
    setFeedback("");
    try {
      const result = await retryClaimTranslation(selected);
      setNotice(String(Date.now()));
      if (result.translation_status === "SUCCESS") {
        setFeedback("English translation updated.");
      } else {
        setError(String(result.translation_error || "Translation could not be completed."));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTranslating(false);
    }
  };

  const triggerRequestEvidence = () => {
    setReviewTab("Evidence");
    setEvidenceRequestTrigger({ nonce: Date.now() });
  };

  const handleRunSla = async () => {
    if (slaBusy) return;
    setSlaBusy(true);
    setError("");
    setFeedback("");
    try {
      const res = await runSlaNow();
      if (res.actions.length === 0) {
        setFeedback("SLA check completed: no overdue reminders or breaches.");
      } else {
        const summary = res.actions.map((a) => `${a.claim_id}: ${title(a.action)}`).join(" · ");
        setFeedback(`SLA check (${res.actions.length}): ${summary}`);
      }
      setNotice(String(Date.now()));
      await loadQueue(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSlaBusy(false);
    }
  };

  const c = detail?.claim;
  const hasExclusionSignal = Boolean(
    c && (!c.driver_had_valid_licence || c.alcohol_involved || c.commercial_use),
  );
  const estimateTotal = (detail?.estimate_items ?? []).reduce(
    (sum, item) => sum + Number(item.amount_inr || 0),
    0,
  );
  const internalNotes = (detail?.notes ?? []).filter((n) => n.visibility !== "customer");
  const customerMessages = (detail?.notes ?? []).filter((n) => n.visibility === "customer");
  const workspaceCount = statusCounts.ALL ?? total;
  const pendingCount = useMemo(
    () =>
      (statusCounts.SUBMITTED ?? 0) +
      (statusCounts.DOCS_PENDING ?? 0) +
      (statusCounts.CUSTOMER_CONFIRMATION_PENDING ?? 0),
    [statusCounts],
  );
  const reviewCount = useMemo(
    () =>
      (statusCounts.MANUAL_REVIEW ?? 0) +
      (statusCounts.SENIOR_REVIEW ?? 0) +
      (statusCounts.REJECT_RECOMMENDED ?? 0),
    [statusCounts],
  );
  const missingDocs = detail?.missing_documents ?? [];
  const latestInternalNote = internalNotes[0] ?? null;

  return (
    <div className="ops-app">
      {/* Clean white top bar matching ClaimDesk brand & Customer Portal */}
      <header className="ops-top">
        <div className="ops-brand-wrap">
          <img
            src="/claimdesk-logo.png"
            alt="ClaimDesk — Motor claims, made simple."
            className="claimdesk-logo-light"
          />
          <span className="ops-brand-divider" aria-hidden="true" />
          <span className="ops-brand-sub">Operations workspace</span>
        </div>
        <div className="ops-top-right">
          <button
            type="button"
            className="ops-top-btn"
            disabled={slaBusy}
            onClick={() => void handleRunSla()}
          >
            {slaBusy ? "Running SLA…" : "Run SLA check"}
          </button>
          <button
            type="button"
            className="ops-top-icon-btn"
            aria-label="Refresh claims queue"
            title="Refresh claims queue"
            disabled={refreshing}
            onClick={() => void loadQueue(true)}
          >
            <RefreshIcon className={`icon-xs ${refreshing ? "spin" : ""}`} />
          </button>
          <div className="agent">
            <i />
            Officer
          </div>
        </div>
      </header>

      <div className="ops-shell">
        {/* Far-left slim icon rail */}
        <nav className="icon-rail" aria-label="Workspace navigation">
          <button
            type="button"
            className={`rail-icon-btn ${queueMode === "cards" && !showFiltersDrawer ? "active" : ""}`}
            title="Review inbox"
            aria-label="Review inbox"
            onClick={() => {
              setQueueMode("cards");
              setShowFiltersDrawer(false);
            }}
          >
            <InboxIcon className="icon-md" />
          </button>

          <button
            type="button"
            className={`rail-icon-btn ${queueMode === "table" ? "active" : ""}`}
            title="Toggle queue table view"
            aria-label="Toggle queue table view"
            onClick={() => setQueueMode((m) => (m === "cards" ? "table" : "cards"))}
          >
            <FileTextIcon className="icon-md" />
          </button>

          <button
            type="button"
            className="rail-icon-btn"
            title="Reset all filters & refresh"
            aria-label="Reset all filters & refresh"
            onClick={() => {
              setInboxTab("ALL");
              setSearch("");
              setStatus("");
              setType("");
              void loadQueue(true);
            }}
          >
            <LayersIcon className="icon-md" />
          </button>

          <button
            type="button"
            className={`rail-icon-btn ${showFiltersDrawer ? "active" : ""}`}
            title="Filter & sort options"
            aria-label="Filter & sort options"
            onClick={() => setShowFiltersDrawer((v) => !v)}
          >
            <FilterLinesIcon className="icon-md" />
          </button>
        </nav>

        {/* Review inbox column */}
        <aside className="queue" aria-label="Claims queue">
          <div className="queue-header">
            <h1>Review inbox</h1>
            <p className="queue-subtitle">{workspaceCount} claims in workspace</p>
          </div>

          <div className="search-wrap">
            <label className="search">
              <SearchIcon className="search-icon" />
              <input
                aria-label="Search claims"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search claims..."
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                >
                  ×
                </button>
              )}
            </label>
          </div>

          <div className="inbox-tabs" role="tablist" aria-label="Inbox filter tabs">
            <button
              type="button"
              role="tab"
              aria-selected={inboxTab === "ALL" && !status}
              className={`inbox-tab-pill ${inboxTab === "ALL" && !status ? "active" : ""}`}
              onClick={() => {
                setInboxTab("ALL");
                setStatus("");
              }}
            >
              <span>All claims</span>
              <em className="tab-count">{workspaceCount}</em>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inboxTab === "PENDING" && !status}
              className={`inbox-tab-pill ${inboxTab === "PENDING" && !status ? "active" : ""}`}
              onClick={() => {
                setInboxTab("PENDING");
                setStatus("");
              }}
            >
              <span>Pending</span>
              <em className="tab-count">{pendingCount}</em>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inboxTab === "REVIEW" && !status}
              className={`inbox-tab-pill ${inboxTab === "REVIEW" && !status ? "active" : ""}`}
              onClick={() => {
                setInboxTab("REVIEW");
                setStatus("");
              }}
            >
              <span>Review</span>
              <em className="tab-count">{reviewCount}</em>
            </button>
          </div>

          {showFiltersDrawer && (
            <div className="inbox-adv-filters">
              <div className="filters">
                <div className="filter-field">
                  <span className="filter-field-label">Status</span>
                  <SelectDropdown
                    size="sm"
                    ariaLabel="Filter by claim status"
                    value={status}
                    options={[
                      { value: "", label: `All (${statusCounts.ALL ?? total})` },
                      ...STATUSES.map((s) => ({
                        value: s,
                        label: `${title(s)} (${statusCounts[s] ?? 0})`,
                      })),
                    ]}
                    onChange={setStatus}
                  />
                </div>
                <div className="filter-field">
                  <span className="filter-field-label">Type</span>
                  <SelectDropdown
                    size="sm"
                    ariaLabel="Filter by incident type"
                    value={type}
                    align="right"
                    options={[
                      { value: "", label: "All types" },
                      ...(["accident", "glass", "flood", "theft"] as const).map((s) => ({
                        value: s,
                        label: title(s),
                      })),
                    ]}
                    onChange={setType}
                  />
                </div>
              </div>
              <div className="sort-label">
                <span className="filter-field-label">Sort order</span>
                <SelectDropdown
                  size="sm"
                  ariaLabel="Sort claims queue"
                  value={sort}
                  options={[
                    { value: "newest", label: "Created: newest first" },
                    { value: "oldest", label: "Created: oldest first" },
                    { value: "status_updated_desc", label: "Status updated: recent" },
                    { value: "status_updated_asc", label: "Status updated: oldest" },
                    { value: "reported_desc", label: "Reported: newest" },
                    { value: "reported_asc", label: "Reported: oldest" },
                  ]}
                  onChange={setSort}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="ops-error" role="alert">
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="queue-skeleton">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton-card-item">
                  <div className="skeleton-line w-40" />
                  <div className="skeleton-line w-75" />
                  <div className="skeleton-line w-55" />
                </div>
              ))}
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="queue-empty">
              <b>No matching claims</b>
              <span>Adjust search text or filter tab.</span>
              {(search || status || type || inboxTab !== "ALL") && (
                <button
                  type="button"
                  className="q-reset-btn"
                  onClick={() => {
                    setSearch("");
                    setStatus("");
                    setType("");
                    setInboxTab("ALL");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : queueMode === "table" ? (
            <div className="claim-table-wrap">
              <table className="claim-table">
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Holder</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr
                      key={r.claim_id}
                      className={selected === r.claim_id ? "selected" : ""}
                      onClick={() => {
                        setSelected(r.claim_id);
                        setFeedback("");
                        setError("");
                      }}
                    >
                      <td>
                        <strong>{r.claim_id}</strong>
                        <small>{r.vehicle_make_model}</small>
                      </td>
                      <td>
                        <span>{r.holder_first_name}</span>
                        <small>{r.vehicle_reg_no}</small>
                      </td>
                      <td>
                        <span className={`status-dot s-${String(r.status).toLowerCase()}`}>
                          {formatInboxStatus(r.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="claim-list">
              {visibleRows.map((r) => {
                const rowRisk =
                  !r.driver_had_valid_licence || r.alcohol_involved || r.commercial_use;
                const age = formatAgeBadge(r.age_days ?? 0, r.status);
                return (
                  <button
                    type="button"
                    className={`claim-card-item ${selected === r.claim_id ? "selected" : ""}`}
                    key={r.claim_id}
                    onClick={() => {
                      setSelected(r.claim_id);
                      setFeedback("");
                      setError("");
                    }}
                  >
                    <div className="claim-card-id-row">
                      <strong>{r.claim_id}</strong>
                      <span className="claim-card-flags">
                        {rowRisk && <span className="mini-risk-badge">Flag</span>}
                        {r.source_language && r.source_language !== "en" && (
                          <span className="mini-lang-badge">
                            {String(r.source_language).toUpperCase()}
                          </span>
                        )}
                        <span className={`age-pill ${age.urgent ? "is-urgent" : ""}`}>
                          {age.label}
                        </span>
                      </span>
                    </div>
                    <div className="claim-card-sub">
                      {r.vehicle_make_model} · {r.holder_first_name}
                    </div>
                    <div className="claim-card-footer">
                      <span className={`status-dot s-${String(r.status).toLowerCase()}`}>
                        {formatInboxStatus(r.status)}
                      </span>
                      <small className="claim-card-ev-hint">
                        {r.document_count}d · {r.photo_count}p
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Workspace */}
        <section className="detail-pane" aria-label="Claim review workspace">
          {!selected || !detail || !c ? (
            <div className="detail-placeholder">
              <div className="placeholder-icon">
                <InboxIcon className="icon-md" />
              </div>
              <h2>{detailLoading ? "Loading claim…" : "Select a claim"}</h2>
              <p>
                Choose any claim in the review inbox to inspect evidence, repair estimates, policy
                details, and audit activity.
              </p>
            </div>
          ) : (
            <>
              <div className="detail-head">
                <div className="detail-head-identity">
                  <div className="detail-type-avatar" aria-hidden="true">
                    <ClaimTypeIcon claimType={c.claim_type} className="icon-md" />
                  </div>
                  <div className="detail-head-main">
                    <div className="detail-title-line">
                      <h1>{c.claim_id}</h1>
                      <span className={`status-dot s-${String(c.status).toLowerCase()}`}>
                        {formatHeaderStatus(c.status)}
                      </span>
                      <span
                        className={`age-pill ${
                          formatAgeBadge(c.age_days ?? 0, c.status).urgent ? "is-urgent" : ""
                        }`}
                      >
                        <ClockIcon className="age-clock-icon" />
                        {formatAgeBadge(c.age_days ?? 0, c.status).label}
                      </span>
                      {hasExclusionSignal && <span className="risk-pill">Exclusion flag</span>}
                    </div>
                    <p className="detail-meta-primary">
                      {c.holder_first_name} · {c.vehicle_make_model} · {c.policy_no}
                    </p>
                    <p className="detail-meta-secondary">
                      {formatClaimSubtitleType(c.claim_type)} · {c.vehicle_reg_no}
                    </p>
                  </div>
                </div>

                <div className="detail-nav-group" role="navigation" aria-label="Queue claim stepping">
                  <span className="nav-position tabular">
                    {currentIndex >= 0 ? `${currentIndex + 1} / ${visibleRows.length}` : "—"}
                  </span>
                  {currentIndex > 0 && (
                    <button
                      type="button"
                      className="ops-nav-btn is-subtle"
                      onClick={() => stepClaim(-1)}
                      title="Previous claim (Alt + Up)"
                    >
                      ← Prev
                    </button>
                  )}
                  <button
                    type="button"
                    className="ops-nav-btn is-next"
                    disabled={currentIndex === -1 || currentIndex >= visibleRows.length - 1}
                    onClick={() => stepClaim(1)}
                    title="Next claim (Alt + Down)"
                  >
                    Next claim →
                  </button>
                </div>
              </div>

              <nav className="review-tabs" aria-label="Claim review sections" role="tablist">
                {(
                  [
                    { id: "Overview", label: "Overview", badge: null },
                    {
                      id: "Evidence",
                      label: "Evidence",
                      badge: missingDocs.length > 0 ? `${missingDocs.length} missing` : null,
                      warn: missingDocs.length > 0,
                    },
                    {
                      id: "Estimate",
                      label: "Estimate",
                      badge: detail.estimate_items.length > 0 ? String(detail.estimate_items.length) : null,
                    },
                    { id: "Policy", label: "Policy", badge: hasExclusionSignal ? "Flag" : null, warn: hasExclusionSignal },
                    {
                      id: "Activity",
                      label: "Activity",
                      badge: String(detail.history.length + detail.audit_trail.length),
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={reviewTab === tab.id}
                    className={reviewTab === tab.id ? "active" : ""}
                    onClick={() => setReviewTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    {tab.badge && (
                      <em className={`review-tab-badge ${"warn" in tab && tab.warn ? "is-warn" : ""}`}>
                        {tab.badge}
                      </em>
                    )}
                  </button>
                ))}
              </nav>

              <div className="workspace-body">
                {/* Left/Center Tab Content */}
                <div className="workspace-main-col">
                  {/* OVERVIEW TAB */}
                  {reviewTab === "Overview" && (
                    <>
                      <div className="kpi-strip">
                        <div className="kpi-card">
                          <div className="kpi-icon is-purple">
                            <WrenchIcon className="icon-sm" />
                          </div>
                          <div>
                            <small>Estimated repair</small>
                            <strong className="tabular">{formatInr(estimateTotal)}</strong>
                          </div>
                        </div>
                        <div className="kpi-card">
                          <div className="kpi-icon is-emerald">
                            <ShieldIcon className="icon-sm" />
                          </div>
                          <div>
                            <small>Insured value (IDV)</small>
                            <strong className="tabular">{formatInr(c.idv_inr)}</strong>
                          </div>
                        </div>
                        <div className="kpi-card">
                          <div className="kpi-icon is-amber">
                            <CameraIcon className="icon-sm" />
                          </div>
                          <div>
                            <small>Evidence items</small>
                            <strong>
                              {detail.documents.length} docs · {detail.photos.length} photos
                            </strong>
                          </div>
                        </div>
                        <div className="kpi-card">
                          <div className="kpi-icon is-indigo">
                            <ClaimTypeIcon claimType={c.claim_type} className="icon-sm" />
                          </div>
                          <div>
                            <small>Repair network</small>
                            <strong>
                              {c.garage_id
                                ? c.garage_network
                                  ? "Cashless"
                                  : "Reimburse"
                                : "Not selected"}
                            </strong>
                          </div>
                        </div>
                      </div>

                      {detail.triage && (
                        <section className="detail-card triage-summary-card" aria-label="Automated triage summary">
                          <div className="card-title">
                            <div className="triage-title-group">
                              <h2>Automated triage &amp; payout</h2>
                              <span className="triage-rule-pill">{detail.triage.rule}</span>
                            </div>
                            <span>Persisted rule output · Officer decides</span>
                          </div>
                          <p className="triage-reason-line">{detail.triage.reason}</p>
                          <div className="triage-kpis">
                            <div>
                              <small>Estimated payable</small>
                              <b className="tabular">{formatInr((detail.live_payout ?? detail.triage).estimated_payable_inr)}</b>
                            </div>
                            <div>
                              <small>Deductible</small>
                              <b className="tabular">{formatInr((detail.live_payout ?? detail.triage).deductible_inr)}</b>
                            </div>
                            <div>
                              <small>Depreciation</small>
                              <b>
                                {(detail.live_payout ?? detail.triage).zero_dep_applied
                                  ? "Zero-Dep (0%)"
                                  : `Standard (${(detail.live_payout ?? detail.triage).car_age_months}m)`}
                              </b>
                            </div>
                            <div>
                              <small>NCB at stake</small>
                              <b className="tabular">{formatInr((detail.live_payout ?? detail.triage).ncb_at_stake_inr)}</b>
                            </div>
                          </div>
                          {detail.triage.flags.length > 0 && (
                            <div className="triage-flags-row">
                              {detail.triage.flags.map((flag) => (
                                <span
                                  key={flag}
                                  className={`triage-flag-pill ${flag.includes("EXCLUSION") || flag.includes("INACTIVE") || flag.includes("DUPLICATE") ? "is-warn" : ""}`}
                                >
                                  {flag}
                                </span>
                              ))}
                            </div>
                          )}
                        </section>
                      )}

                      <section className="detail-card summary-card">
                        <div className="card-title">
                          <h2>Incident overview &amp; statement</h2>
                          <span>Reported {c.reported_at}</span>
                        </div>
                        <div className="overview-grid">
                          <div>
                            <small>Claim type</small>
                            <b>{title(c.claim_type)}</b>
                          </div>
                          <div>
                            <small>Incident date</small>
                            <b>{c.incident_date}</b>
                          </div>
                          <div>
                            <small>Vehicle</small>
                            <b>{c.vehicle_make_model}</b>
                          </div>
                          <div>
                            <small>Registration</small>
                            <b>{c.vehicle_reg_no}</b>
                          </div>
                          <div>
                            <small>Garage</small>
                            <b>{c.garage_name || "Not selected"}</b>
                          </div>
                          <div>
                            <small>Repair network</small>
                            <b>
                              {c.garage_id
                                ? c.garage_network
                                  ? "Cashless network"
                                  : "Outside network (Reimburse)"
                                : "Not selected"}
                            </b>
                          </div>
                        </div>

                        <div className="description">
                          {(c.source_language && c.source_language !== "en") ||
                          (c.english_translation &&
                            c.original_description &&
                            c.english_translation !== c.original_description) ? (
                            <div className="translation-panel">
                              <div className="translation-head">
                                <span className="mt-badge">
                                  Machine Translation ·{" "}
                                  {LANG_LABELS[c.source_language] ??
                                    String(c.source_language).toUpperCase()}{" "}
                                  → English
                                </span>
                                <button
                                  type="button"
                                  className="ops-mini-btn"
                                  disabled={translating}
                                  onClick={() => void handleRetryTranslation()}
                                >
                                  {translating ? "Translating…" : "Retry translation"}
                                </button>
                              </div>

                              <div className="bilingual-grid">
                                <div className="bilingual-box is-english">
                                  <small>English translation (Officer review copy)</small>
                                  {c.translation_status === "SUCCESS" && c.english_translation ? (
                                    <>
                                      <p className="translated-text">{c.english_translation}</p>
                                      {c.translation_warning && (
                                        <div className="translation-warn-box" role="alert">
                                          <strong>Check numbers against original</strong>
                                          <span>{c.translation_warning}</span>
                                        </div>
                                      )}
                                    </>
                                  ) : c.translation_status === "PENDING" ? (
                                    <div className="translation-warn-box" role="status">
                                      <strong>Translation queued (PENDING)</strong>
                                      <span>
                                        Background translation job is running. Refresh shortly or
                                        review the original statement.
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="translation-warn-box" role="status">
                                      <strong>
                                        {c.translation_status === "UNAVAILABLE"
                                          ? "Translation unavailable"
                                          : "Translation failed"}
                                      </strong>
                                      <span>
                                        {c.translation_error ||
                                          "English translation unavailable. Review original native statement beside this card or retry."}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                <div className="bilingual-box is-native">
                                  <small>
                                    Original native statement (
                                    {LANG_LABELS[c.source_language] ?? c.source_language})
                                  </small>
                                  <p lang={c.source_language}>
                                    {c.original_description || c.description}
                                  </p>
                                </div>
                              </div>

                              <small className="mt-disclaimer">
                                Machine translation is shown strictly for officer readability and
                                never triggers automated claim decisions.
                              </small>
                            </div>
                          ) : (
                            <>
                              <small>Customer incident description (English)</small>
                              <p>{c.description}</p>
                            </>
                          )}

                          {(() => {
                            const areas = parseDamagedAreas(c);
                            if (areas.length === 0) return null;
                            return (
                              <div className="ops-damage-tags">
                                <small>Customer-selected damaged areas ({areas.length}):</small>
                                <div>
                                  {areas.map((a) => (
                                    <span key={a} className="ops-damage-pill">
                                      {a}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </section>

                      {missingDocs.length > 0 && (
                        <section className="detail-card overview-ev-banner">
                          <div>
                            <strong>
                              {missingDocs.length} required evidence item
                              {missingDocs.length === 1 ? "" : "s"} missing
                            </strong>
                            <p>{formatMissingSummary(missingDocs)}</p>
                          </div>
                          <button
                            type="button"
                            className="ev-soft-purple-btn"
                            onClick={() => setReviewTab("Evidence")}
                          >
                            Review evidence →
                          </button>
                        </section>
                      )}
                    </>
                  )}

                  {/* EVIDENCE TAB */}
                  {reviewTab === "Evidence" && (
                    <EvidenceReviewSection
                      claimId={c.claim_id}
                      photos={detail.photos}
                      documents={detail.documents}
                      requiredDocuments={detail.required_documents}
                      missingDocuments={detail.missing_documents}
                      saving={saving}
                      externalRequestTrigger={evidenceRequestTrigger}
                      onInspectPhoto={(idx) => setPhotoModalIndex(idx)}
                      onInspectDocument={(doc) => setInspectDocId(doc.id)}
                      onValidatePhoto={handleValidatePhoto}
                      onValidateDocument={handleValidateDocument}
                      onSubmitDocumentRequest={handleEvidenceDocumentRequest}
                    />
                  )}

                  {/* ESTIMATE TAB */}
                  {reviewTab === "Estimate" && (
                    <div className="estimate-stack">
                    <section className="detail-card">
                      <div className="card-title">
                        <div>
                          <h2>Repair estimate</h2>
                          <span className="est-subcopy">
                            {detail.estimate_items.length} line item
                            {detail.estimate_items.length === 1 ? "" : "s"} · Audited on change
                          </span>
                        </div>
                        <span className="est-total-pill tabular">
                          Total {formatInr(estimateTotal)}
                        </span>
                      </div>

                      {detail.estimate_items.length > 0 ? (
                        <div className="estimate-table">
                          <div className="estimate-line head">
                            <span>Item</span>
                            <span>Part type</span>
                            <span style={{ textAlign: "right" }}>Amount</span>
                            <span>Actions</span>
                          </div>
                          {detail.estimate_items.map((x) => (
                            <div className="estimate-line" key={x.id}>
                              <span className="est-item-name">{x.item}</span>
                              <span>
                                <em className={`part-pill part-${x.part_type}`}>
                                  {title(x.part_type)}
                                </em>
                              </span>
                              <b className="tabular">{formatInr(x.amount_inr)}</b>
                              <span className="est-row-actions">
                                <button
                                  type="button"
                                  className="ops-mini-btn"
                                  disabled={saving}
                                  onClick={() => {
                                    setEditingEstimateId(x.id);
                                    setEstItem(x.item);
                                    setEstPart(x.part_type);
                                    setEstAmount(String(x.amount_inr));
                                    setEstReason("");
                                  }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="ops-mini-btn is-danger"
                                  disabled={saving}
                                  onClick={() => handleRemoveEstimate(x)}
                                >
                                  Del
                                </button>
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="ev-empty-drop">
                          <strong>No estimate lines entered yet</strong>
                          <span>Add parts or labour below to record a repair estimate.</span>
                        </div>
                      )}

                      <form className="estimate-editor-form" onSubmit={handleEstimateSubmit}>
                        <div className="est-form-grid">
                          <input
                            type="text"
                            aria-label="Estimate item name"
                            value={estItem}
                            onChange={(e) => setEstItem(e.target.value)}
                            placeholder="Part or labour item"
                            maxLength={160}
                          />
                          <SelectDropdown
                            size="sm"
                            ariaLabel="Estimate part type"
                            value={estPart}
                            options={PART_TYPES.map((pt) => ({
                              value: pt,
                              label: title(pt),
                            }))}
                            onChange={(nextPart) => setEstPart(nextPart as PartType)}
                          />
                          <div className="inr-input-wrap">
                            <span>₹</span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              aria-label="Estimate amount INR"
                              value={estAmount}
                              onChange={(e) => setEstAmount(e.target.value)}
                              placeholder="Amount"
                            />
                          </div>
                        </div>
                        <div className="est-reason-row">
                          <input
                            type="text"
                            aria-label="Estimate audit reason"
                            value={estReason}
                            onChange={(e) => setEstReason(e.target.value)}
                            placeholder="Audit reason (optional, e.g. Workshop verification)"
                            maxLength={300}
                          />
                          <button
                            type="submit"
                            className="ops-primary"
                            disabled={saving || !estItem.trim()}
                          >
                            {saving
                              ? "Saving…"
                              : editingEstimateId !== null
                                ? "Save line"
                                : "Add line"}
                          </button>
                          {editingEstimateId !== null && (
                            <button
                              type="button"
                              className="ops-mini-btn"
                              onClick={() => {
                                setEditingEstimateId(null);
                                setEstItem("");
                                setEstAmount("");
                                setEstReason("");
                              }}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </form>
                    </section>

                    {(detail.live_payout ?? detail.triage) && (
                      <section className="detail-card">
                        <div className="card-title">
                          <h2>Depreciation &amp; payout calculation</h2>
                          <span>
                            {(detail.live_payout ?? detail.triage)!.zero_dep_applied
                              ? "Zero-Dep active"
                              : `${(detail.live_payout ?? detail.triage)!.car_age_months}m car age`}
                          </span>
                        </div>
                        {(detail.live_payout ?? detail.triage)!.breakdown.length > 0 ? (
                          <div className="dep-table">
                            <div className="dep-row head">
                              <span>Item</span>
                              <span>Part</span>
                              <span>Gross</span>
                              <span>Dep %</span>
                              <span>Net</span>
                            </div>
                            {(detail.live_payout ?? detail.triage)!.breakdown.map((b, idx) => (
                              <div className="dep-row" key={`${b.item}-${idx}`}>
                                <span>{b.item}</span>
                                <span>{title(b.part_type)}</span>
                                <span className="tabular">{formatInr(b.gross_inr)}</span>
                                <span className="tabular">{Math.round(b.depreciation_rate * 100)}%</span>
                                <b className="tabular">{formatInr(b.net_inr)}</b>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="subtle">
                            {c.claim_type === "theft"
                              ? `Theft settlement calculated from IDV (${formatInr(c.idv_inr)}).`
                              : "No line-by-line depreciation lines recorded."}
                          </p>
                        )}
                        <div className="dep-totals-bar">
                          <span>
                            Compulsory deductible:{" "}
                            <b>−{formatInr((detail.live_payout ?? detail.triage)!.deductible_inr)}</b>
                          </span>
                          <span>
                            NCB at stake:{" "}
                            <b>{formatInr((detail.live_payout ?? detail.triage)!.ncb_at_stake_inr)}</b>
                          </span>
                          <span className="dep-net-total">
                            Estimated payable:{" "}
                            <b>{formatInr((detail.live_payout ?? detail.triage)!.estimated_payable_inr)}</b>
                          </span>
                        </div>
                      </section>
                    )}
                    </div>
                  )}

                  {/* POLICY TAB */}
                  {reviewTab === "Policy" && (
                    <div className="policy-stack">
                      <section className="detail-card">
                        <div className="card-title">
                          <h2>Policy &amp; vehicle coverage</h2>
                          <span className={`addon-pill ${c.zero_dep_addon ? "is-yes" : ""}`}>
                            {c.zero_dep_addon ? "Zero Dep Active" : "Standard Depreciation"}
                          </span>
                        </div>
                        <div className="overview-grid">
                          <div>
                            <small>Policyholder</small>
                            <b>
                              {c.holder_first_name} ({c.policy_city})
                            </b>
                          </div>
                          <div>
                            <small>Policy period</small>
                            <b>
                              {c.start_date} — {c.end_date}
                            </b>
                          </div>
                          <div>
                            <small>Insured value (IDV)</small>
                            <b className="tabular">{formatInr(c.idv_inr)}</b>
                          </div>
                          <div>
                            <small>Zero depreciation</small>
                            <b>{c.zero_dep_addon ? "Included" : "Not included"}</b>
                          </div>
                          <div>
                            <small>NCB / Base OD</small>
                            <b className="tabular">
                              {c.ncb_percent}% · {formatInr(c.base_od_premium_inr)}
                            </b>
                          </div>
                          <div>
                            <small>First registration</small>
                            <b>{c.vehicle_first_reg_date}</b>
                          </div>
                        </div>
                      </section>

                      <section className={`detail-card ${hasExclusionSignal ? "warn-card" : ""}`}>
                        <div className="card-title">
                          <h2>Declarations &amp; exclusions</h2>
                          {hasExclusionSignal ? (
                            <span className="risk-pill">Exclusion flag</span>
                          ) : (
                            <span className="ok-pill">No exclusions triggered</span>
                          )}
                        </div>
                        <div className="overview-grid">
                          <div>
                            <small>Declared cause</small>
                            <b>{title(c.cause)}</b>
                          </div>
                          <div>
                            <small>Valid driving licence</small>
                            <b className={!c.driver_had_valid_licence ? "text-danger" : "text-ok"}>
                              {c.driver_had_valid_licence ? "Yes" : "No (Exclusion)"}
                            </b>
                          </div>
                          <div>
                            <small>Alcohol / drugs</small>
                            <b className={c.alcohol_involved ? "text-danger" : "text-ok"}>
                              {c.alcohol_involved ? "Yes (Exclusion)" : "No"}
                            </b>
                          </div>
                          <div>
                            <small>Commercial use</small>
                            <b className={c.commercial_use ? "text-danger" : "text-ok"}>
                              {c.commercial_use ? "Yes (Exclusion)" : "No"}
                            </b>
                          </div>
                          <div>
                            <small>Reminders sent</small>
                            <b>{c.reminders_sent ?? 0}</b>
                          </div>
                          <div>
                            <small>Approved amount</small>
                            <b className="tabular">
                              {c.approved_amount_inr !== null && c.approved_amount_inr !== undefined
                                ? formatInr(c.approved_amount_inr)
                                : "—"}
                            </b>
                          </div>
                        </div>
                      </section>
                    </div>
                  )}

                  {/* ACTIVITY TAB */}
                  {reviewTab === "Activity" && (
                    <div className="activity-stack">
                      <section className="detail-card history-card">
                        <div className="card-title">
                          <h2>Claim history &amp; audit trail</h2>
                          <div className="tab-pills" role="tablist">
                            <button
                              type="button"
                              role="tab"
                              aria-selected={timelineTab === "history"}
                              className={`q-chip ${timelineTab === "history" ? "active" : ""}`}
                              onClick={() => setTimelineTab("history")}
                            >
                              Timeline ({detail.history.length})
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={timelineTab === "audit"}
                              className={`q-chip ${timelineTab === "audit" ? "active" : ""}`}
                              onClick={() => setTimelineTab("audit")}
                            >
                              Audit log ({detail.audit_trail.length})
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={timelineTab === "notifications"}
                              className={`q-chip ${timelineTab === "notifications" ? "active" : ""}`}
                              onClick={() => setTimelineTab("notifications")}
                            >
                              Outbox ({detail.notifications?.length ?? 0})
                            </button>
                          </div>
                        </div>

                        {timelineTab === "history" ? (
                          <div className="timeline-list">
                            {detail.history.map((h, i) => {
                              const isCustomerUpload =
                                h.actor === "customer" &&
                                Boolean(h.note?.toLowerCase().includes("uploaded"));
                              return (
                                <div
                                  className={`history-item ${isCustomerUpload ? "is-new-upload" : ""}`}
                                  key={i}
                                >
                                  <span className="timeline-track">
                                    <i className={h.actor === "customer" ? "cust-dot" : ""} />
                                  </span>
                                  <div className="timeline-content">
                                    <b>
                                      {title(h.to_status)}
                                      {isCustomerUpload && (
                                        <span className="new-submission-tag">New upload</span>
                                      )}
                                    </b>
                                    <span>{h.note || "Status recorded"}</span>
                                    {h.customer_message && (
                                      <span className="hist-cust-pill">
                                        Customer saw: {h.customer_message}
                                      </span>
                                    )}
                                    <small>
                                      {h.changed_at} · {h.actor}
                                    </small>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : timelineTab === "audit" ? (
                          <div className="timeline-list">
                            {detail.audit_trail.length ? (
                              detail.audit_trail.map((a) => (
                                <div className="history-item" key={a.id}>
                                  <span className="timeline-track">
                                    <i className="audit-dot" />
                                  </span>
                                  <div className="timeline-content">
                                    <b>{title(a.action)}</b>
                                    <span>{a.payload ? JSON.stringify(a.payload) : "—"}</span>
                                    <small>
                                      {a.at} · {a.actor}
                                    </small>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <p className="subtle">No post-seed audit entries yet.</p>
                            )}
                          </div>
                        ) : (
                          <div className="timeline-list">
                            {detail.notifications && detail.notifications.length > 0 ? (
                              detail.notifications.map((n) => (
                                <div className="history-item" key={n.id}>
                                  <span className="timeline-track">
                                    <i className="audit-dot" />
                                  </span>
                                  <div className="timeline-content">
                                    <b>
                                      {n.template} · {n.recipient === "ops_lead" ? "Ops Lead" : "Customer"}
                                    </b>
                                    <span>{n.payload?.detail || n.status}</span>
                                    <small>
                                      {n.created_at} · {n.status}
                                    </small>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <p className="subtle">No outbox notifications recorded.</p>
                            )}
                          </div>
                        )}
                      </section>

                      <section className="detail-card">
                        <h2>Officer notes &amp; customer messages</h2>
                        <form className="customer-msg-form" onSubmit={handleSendCustomerMessage}>
                          <label>
                            Send message to customer tracking view
                            <div className="customer-msg-row">
                              <input
                                type="text"
                                value={customerMsgInput}
                                onChange={(e) => setCustomerMsgInput(e.target.value)}
                                placeholder="Write an update visible to the customer..."
                              />
                              <button
                                type="submit"
                                className="ops-primary"
                                disabled={saving || !customerMsgInput.trim()}
                              >
                                Send update
                              </button>
                            </div>
                          </label>
                        </form>

                        <div className="separated-notes-grid">
                          <div className="notes-col is-internal">
                            <h3>Internal notes ({internalNotes.length})</h3>
                            {internalNotes.length ? (
                              internalNotes.map((n) => (
                                <article key={n.id}>
                                  <p>{n.note}</p>
                                  <small>
                                    {n.created_at} · {n.author || "officer"} · Internal only
                                  </small>
                                </article>
                              ))
                            ) : (
                              <p className="subtle">No internal notes recorded.</p>
                            )}
                          </div>

                          <div className="notes-col is-customer">
                            <h3>Customer-visible messages ({customerMessages.length})</h3>
                            {customerMessages.length ? (
                              customerMessages.map((n) => (
                                <article key={n.id}>
                                  <p>{n.note}</p>
                                  <small>
                                    {n.created_at} · {n.author || "officer"} · Visible to customer
                                  </small>
                                </article>
                              ))
                            ) : (
                              <p className="subtle">No customer messages sent yet.</p>
                            )}
                          </div>
                        </div>
                      </section>
                    </div>
                  )}
                </div>

                {/* Right Review Actions Card */}
                <aside className="review-actions-card" aria-label="Review actions">
                  <div className="review-actions-head">
                    <div>
                      <h2>Review actions</h2>
                      <span>
                        {missingDocs.length > 0 ? "Required attention" : "Checklist complete"}
                      </span>
                    </div>
                  </div>

                  {missingDocs.length > 0 ? (
                    <div className="attention-callout is-warning">
                      <div className="attention-title-row">
                        <AlertIcon className="icon-xs" />
                        <strong>
                          {missingDocs.length} item{missingDocs.length === 1 ? "" : "s"} missing
                        </strong>
                      </div>
                      <span>{formatMissingSummary(missingDocs)}</span>
                    </div>
                  ) : (
                    <div className="attention-callout is-ok">
                      <div className="attention-title-row">
                        <CheckCircleIcon className="icon-xs" />
                        <strong>All items present</strong>
                      </div>
                      <span>Required evidence submitted</span>
                    </div>
                  )}

                  <div className="review-action-buttons">
                    <button
                      type="button"
                      className="action-btn-primary"
                      disabled={saving}
                      onClick={triggerRequestEvidence}
                    >
                      Request evidence
                    </button>
                    <button
                      type="button"
                      className="action-btn-outline"
                      disabled={saving || c.status === "MANUAL_REVIEW"}
                      onClick={() =>
                        void performStatusMutation({
                          status: "MANUAL_REVIEW",
                          note: "Moved to manual inspection by claims officer",
                        })
                      }
                    >
                      Manual review
                    </button>
                    <button
                      type="button"
                      className="action-btn-outline"
                      disabled={saving || c.status === "SENIOR_REVIEW"}
                      onClick={handleEscalateSenior}
                    >
                      Escalate to senior
                    </button>
                  </div>

                  <form className="internal-note-box" onSubmit={handleSaveInternalNote}>
                    <div className="internal-note-label-row">
                      <label htmlFor="officer-internal-note">Internal note</label>
                      <small>Private</small>
                    </div>
                    <textarea
                      id="officer-internal-note"
                      rows={3}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && noteInput.trim()) {
                          e.preventDefault();
                          void handleSaveInternalNote();
                        }
                      }}
                      placeholder="Add review remarks..."
                    />
                    <div className="internal-note-actions">
                      <span className="note-hint">Ctrl+Enter</span>
                      <button
                        type="submit"
                        className="save-note-link"
                        disabled={saving || !noteInput.trim()}
                      >
                        Save note
                      </button>
                    </div>
                  </form>

                  {latestInternalNote && (
                    <div className="rail-latest-note">
                      <div className="rail-latest-head">
                        <span>Latest remark</span>
                        <button
                          type="button"
                          className="rail-latest-link"
                          onClick={() => setReviewTab("Activity")}
                        >
                          All ({internalNotes.length})
                        </button>
                      </div>
                      <p>{latestInternalNote.note}</p>
                    </div>
                  )}
                </aside>
              </div>

              {/* Bottom persistent footer bar */}
              <footer className="workspace-footer">
                <div className="footer-status">
                  <span className="footer-status-line">
                    <i className={`footer-dot ${saving ? "is-saving" : ""}`} aria-hidden="true" />
                    <strong>{saving ? "Saving changes..." : feedback || "Changes saved"}</strong>
                  </span>
                  <small>
                    All review actions are recorded in the audit trail · Navigate with Alt + ↑ / ↓
                  </small>
                </div>

                <button
                  type="button"
                  className="ops-primary footer-update-btn"
                  disabled={saving}
                  onClick={() => {
                    setNextStatus(c.status);
                    setUpdateModalOpen(true);
                  }}
                >
                  Update claim
                </button>
              </footer>
            </>
          )}
        </section>
      </div>

      {/* Update Claim Status Modal */}
      {updateModalOpen && c && (
        <div
          className="ops-confirm-backdrop"
          role="presentation"
          onClick={() => !saving && setUpdateModalOpen(false)}
        >
          <div
            className="ops-confirm-dialog update-claim-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-claim-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="update-dialog-head">
              <h2 id="update-claim-title">Update claim {c.claim_id}</h2>
              <button
                type="button"
                className="lightbox-close-btn"
                aria-label="Close update claim dialog"
                onClick={() => setUpdateModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="action-form" onSubmit={handleStatusSubmit}>
              <div className="quick-status-row" role="group" aria-label="Quick status presets">
                {(
                  [
                    "DOCS_PENDING",
                    "MANUAL_REVIEW",
                    "SENIOR_REVIEW",
                    "APPROVED",
                    "REJECTED",
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`q-chip ${nextStatus === preset ? "active" : ""}`}
                    onClick={() => setNextStatus(preset)}
                  >
                    {title(preset)}
                  </button>
                ))}
              </div>

              <div className="modal-field">
                <span>Target claim status</span>
                <SelectDropdown
                  disabled={saving}
                  ariaLabel="Target claim status"
                  value={nextStatus}
                  options={STATUSES.map((s) => ({
                    value: s,
                    label: title(s),
                  }))}
                  onChange={setNextStatus}
                />
              </div>

              <label className="modal-field">
                {nextStatus === "REJECTED"
                  ? "Audit reason (required for rejection)"
                  : "Internal audit reason"}
                <input
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="e.g. Verified RC, licence, and garage estimate"
                />
              </label>

              <label className="modal-field">
                Optional customer-facing status note
                <input
                  type="text"
                  value={statusCustomerMsg}
                  onChange={(e) => setStatusCustomerMsg(e.target.value)}
                  placeholder="Shown on customer tracking (leave blank for standard update)"
                />
              </label>

              <div className="ops-confirm-actions">
                <button
                  type="button"
                  className="ops-mini-btn"
                  disabled={saving}
                  onClick={() => setUpdateModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`ops-primary ${nextStatus === "REJECTED" ? "ops-danger" : ""}`}
                  disabled={saving || !nextStatus}
                >
                  {saving ? "Saving…" : `Apply: ${title(nextStatus || c.status)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {photoModalIndex !== null && detail?.photos && (
        <PhotoInspectionModal
          photos={detail.photos}
          initialIndex={photoModalIndex}
          saving={saving}
          onValidatePhoto={(photoId, st) => void handleValidatePhoto(photoId, st)}
          onClose={() => setPhotoModalIndex(null)}
        />
      )}

      {inspectDocId !== null &&
        (() => {
          const activeDoc = detail?.documents.find((d) => d.id === inspectDocId);
          if (!activeDoc || !activeDoc.file_url) return null;
          return (
            <DocumentInspectionModal
              documentItem={activeDoc}
              docLabel={getDocLabel(activeDoc.doc_type)}
              saving={saving}
              onValidateDocument={(docId, st, remark) =>
                void handleValidateDocument(docId, st, remark)
              }
              onClose={() => setInspectDocId(null)}
            />
          );
        })()}

      {pendingConfirm && (
        <div
          className="ops-confirm-backdrop"
          role="presentation"
          onClick={() => !saving && setPendingConfirm(null)}
        >
          <div
            className="ops-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="confirm-title">{pendingConfirm.title}</h2>
            <p>{pendingConfirm.body}</p>
            <div className="ops-confirm-actions">
              <button
                type="button"
                className="ops-mini-btn"
                disabled={saving}
                onClick={() => setPendingConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`ops-primary ${pendingConfirm.danger ? "ops-danger" : ""}`}
                disabled={saving}
                onClick={() => void pendingConfirm.onConfirm()}
              >
                {saving ? "Processing…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
