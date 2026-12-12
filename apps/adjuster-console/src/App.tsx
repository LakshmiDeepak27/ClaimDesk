import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  addOfficerEstimate,
  deleteOfficerEstimate,
  fetchClaimDetail,
  fetchClaimsQueue,
  postClaimNote,
  retryClaimTranslation,
  updateClaimStatus,
  updateOfficerEstimate,
  type ClaimDetailResponse,
  type DocType,
  type EstimateItem,
  type NoteVisibility,
  type PartType,
  type QueueClaim,
} from "./api";
import { PhotoInspectionModal } from "./components/PhotoInspectionModal";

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

const STATUS_TABS = [
  { label: "All", status: "", key: "ALL" },
  { label: "Submitted", status: "SUBMITTED", key: "SUBMITTED" },
  { label: "Docs Pending", status: "DOCS_PENDING", key: "DOCS_PENDING" },
  { label: "Manual Review", status: "MANUAL_REVIEW", key: "MANUAL_REVIEW" },
  { label: "Senior Review", status: "SENIOR_REVIEW", key: "SENIOR_REVIEW" },
  { label: "Approved", status: "APPROVED", key: "APPROVED" },
  { label: "Rejected", status: "REJECTED", key: "REJECTED" },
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

const CLOSED_STATUSES = new Set(["APPROVED", "FAST_TRACK_APPROVED", "SETTLED", "REJECTED", "AUTO_CLOSED"]);

const ALL_DOC_TYPES: DocType[] = [
  "RC",
  "DRIVING_LICENCE",
  "REPAIR_ESTIMATE",
  "PHOTOS",
  "FIR",
  "BOTH_KEYS",
];

const PART_TYPES: PartType[] = ["metal", "plastic", "glass", "rubber", "labour"];

const LANG_LABELS: Record<string, string> = {
  en: "English",
  hi: "हिन्दी (Hindi)",
  te: "తెలుగు (Telugu)",
  kn: "ಕನ್ನಡ (Kannada)",
};

const title = (s: string) =>
  s
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const formatInr = (n: unknown) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

function formatAgeBadge(ageDays: number, status: string): { label: string; urgent: boolean } {
  if (ageDays <= 0) return { label: "Today", urgent: false };
  const open = !CLOSED_STATUSES.has(status);
  return { label: `${ageDays}d`, urgent: open && ageDays >= 3 };
}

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

export default function App() {
  const [rows, setRows] = useState<QueueClaim[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [queueMode, setQueueMode] = useState<"cards" | "table">("cards");

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("newest");
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<ClaimDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [notice, setNotice] = useState("");

  // Action state
  const [nextStatus, setNextStatus] = useState("");
  const [statusReason, setStatusReason] = useState("");
  const [statusCustomerMsg, setStatusCustomerMsg] = useState("");
  const [showDocRequester, setShowDocRequester] = useState(false);
  const [requestedDocs, setRequestedDocs] = useState<DocType[]>([]);
  const [docRequestNote, setDocRequestNote] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  // Notes state (strictly separated)
  const [noteMode, setNoteMode] = useState<NoteVisibility>("internal");
  const [noteInput, setNoteInput] = useState("");

  // Estimate editor state
  const [estItem, setEstItem] = useState("");
  const [estPart, setEstPart] = useState<PartType>("metal");
  const [estAmount, setEstAmount] = useState("");
  const [estReason, setEstReason] = useState("");
  const [editingEstimateId, setEditingEstimateId] = useState<number | null>(null);

  // Evidence & history state
  const [timelineTab, setTimelineTab] = useState<"history" | "audit">("history");
  const [photoModalIndex, setPhotoModalIndex] = useState<number | null>(null);
  const [translating, setTranslating] = useState(false);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const d = await fetchClaimsQueue({ search, status, type, sort });
      setRows(d.claims);
      setTotal(d.total ?? d.claims.length);
      setStatusCounts(d.status_counts ?? {});
      setSelected((cur) => {
        if (d.claims.length === 0) return "";
        if (!cur || !d.claims.some((row) => row.claim_id === cur)) {
          return d.claims[0].claim_id;
        }
        return cur;
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [search, status, type, sort]);

  useEffect(() => {
    const t = setTimeout(() => void loadQueue(), 160);
    return () => clearTimeout(t);
  }, [loadQueue]);

  useEffect(() => {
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
        setRequestedDocs(d.missing_documents ?? []);
        setShowDocRequester(false);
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
    () => rows.findIndex((r) => r.claim_id === selected),
    [rows, selected],
  );

  const stepClaim = useCallback(
    (delta: number) => {
      if (currentIndex === -1) return;
      const target = rows[currentIndex + delta];
      if (target) {
        setSelected(target.claim_id);
        setFeedback("");
        setError("");
      }
    },
    [currentIndex, rows],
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
      setDocRequestNote("");
      setShowDocRequester(false);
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

  const handleRequestDocsSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selected || saving) return;
    if (requestedDocs.length === 0 && !docRequestNote.trim()) {
      setError("Select at least one document to request or write a clear request message.");
      return;
    }
    const summaryDocs = requestedDocs.map((d) => title(d)).join(", ");
    const customerMsg =
      docRequestNote.trim() || `Please upload the remaining documents: ${summaryDocs}`;
    void performStatusMutation({
      status: "DOCS_PENDING",
      note: `Requested documents from customer: ${summaryDocs || customerMsg}`,
      customer_message: customerMsg,
      requested_documents: requestedDocs,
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

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !noteInput.trim() || saving) return;
    const trimmed = noteInput.trim();

    const submitNote = async () => {
      setSaving(true);
      setError("");
      setFeedback("");
      try {
        await postClaimNote(selected, {
          note: trimmed,
          visibility: noteMode,
          author: "officer",
        });
        setNoteInput("");
        setFeedback(
          noteMode === "customer"
            ? "Customer-visible message posted to tracking & audit log."
            : "Internal note saved privately (hidden from customer).",
        );
        setNotice(String(Date.now()));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSaving(false);
        setPendingConfirm(null);
      }
    };

    if (noteMode === "customer") {
      setPendingConfirm({
        title: "Send customer-visible message",
        body: `This message will appear on ${selected}'s customer tracking screen: "${trimmed}"`,
        onConfirm: submitNote,
      });
      return;
    }

    await submitNote();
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
      if (result.translation_status === "COMPLETED") {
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
  const presentDocSet = new Set((detail?.documents ?? []).map((d) => d.doc_type));
  if ((detail?.photos?.length ?? 0) > 0) presentDocSet.add("PHOTOS");
  const checklistDocs = Array.from(
    new Set([...(detail?.required_documents ?? []), ...(detail?.documents ?? []).map((d) => d.doc_type)]),
  );

  return (
    <div className="ops-app">
      <header className="ops-top">
        <div className="ops-brand-wrap">
          <span className="ops-logo-pill">
            <img src="/claimdesk-logo.png" alt="ClaimDesk" />
          </span>
          <span className="ops-brand-sub">Claims Operations Workspace</span>
        </div>
        <div className="ops-top-right">
          <button type="button" className="ops-refresh-btn" onClick={() => void loadQueue()}>
            Refresh queue
          </button>
          <div className="agent">
            <i />
            Claims Officer
          </div>
        </div>
      </header>

      <main className="ops-layout">
        <aside className="queue" aria-label="Claims queue">
          <div className="queue-title">
            <div>
              <div className="eyebrow">CLAIMS QUEUE</div>
              <h1>Review Inbox</h1>
            </div>
            <div className="queue-head-right">
              <div className="view-switch" role="group" aria-label="Queue layout">
                <button
                  type="button"
                  className={queueMode === "cards" ? "active" : ""}
                  onClick={() => setQueueMode("cards")}
                >
                  Cards
                </button>
                <button
                  type="button"
                  className={queueMode === "table" ? "active" : ""}
                  onClick={() => setQueueMode("table")}
                >
                  Table
                </button>
              </div>
              <span className="count" title={`${rows.length} shown of ${total}`}>
                {total}
              </span>
            </div>
          </div>

          <div className="quick-chips-bar" role="tablist" aria-label="Status tabs with claim counts">
            {STATUS_TABS.map((tab) => {
              const count = statusCounts[tab.key];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={status === tab.status}
                  className={`q-chip ${status === tab.status ? "active" : ""}`}
                  onClick={() => setStatus(tab.status)}
                >
                  {tab.label}
                  {typeof count === "number" ? ` (${count})` : ""}
                </button>
              );
            })}
          </div>

          <div className="search-wrap">
            <label className="search">
              <span aria-hidden="true">⌕</span>
              <input
                aria-label="Search claims"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Claim ID, policy, reg no, holder…"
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

          <div className="filters">
            <label>
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses ({statusCounts.ALL ?? total})</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {title(s)} ({statusCounts[s] ?? 0})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Incident Type
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                {["accident", "glass", "flood", "theft"].map((s) => (
                  <option key={s} value={s}>
                    {title(s)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="sort-label">
            Sort order
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Created: newest first</option>
              <option value="oldest">Created: oldest first</option>
              <option value="status_updated_desc">Status updated: recent first</option>
              <option value="status_updated_asc">Status updated: oldest first</option>
              <option value="reported_desc">Reported: newest first</option>
              <option value="reported_asc">Reported: oldest first</option>
            </select>
          </label>

          {error && (
            <div className="ops-error" role="alert">
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <p className="queue-state">Loading claims queue…</p>
          ) : rows.length === 0 ? (
            <div className="queue-empty">
              <b>No matching claims</b>
              <span>Adjust search text, status tab, or incident filter.</span>
              {(search || status || type) && (
                <button
                  type="button"
                  className="q-reset-btn"
                  onClick={() => {
                    setSearch("");
                    setStatus("");
                    setType("");
                  }}
                >
                  Clear all filters
                </button>
              )}
            </div>
          ) : queueMode === "table" ? (
            <div className="claim-table-wrap">
              <table className="claim-table">
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Vehicle / Policy</th>
                    <th>Age</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const age = formatAgeBadge(r.age_days ?? 0, r.status);
                    return (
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
                          <small>{title(r.claim_type)}</small>
                        </td>
                        <td>
                          <span>{r.vehicle_reg_no}</span>
                          <small>{r.policy_no}</small>
                        </td>
                        <td>
                          <span className={`age-pill ${age.urgent ? "is-urgent" : ""}`}>
                            {age.label}
                          </span>
                        </td>
                        <td>
                          <span className={`status-dot s-${String(r.status).toLowerCase()}`}>
                            {title(r.status)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="claim-list">
              {rows.map((r) => {
                const rowRisk =
                  !r.driver_had_valid_licence || r.alcohol_involved || r.commercial_use;
                const age = formatAgeBadge(r.age_days ?? 0, r.status);
                return (
                  <button
                    type="button"
                    className={`claim-row ${selected === r.claim_id ? "selected" : ""}`}
                    key={r.claim_id}
                    onClick={() => {
                      setSelected(r.claim_id);
                      setFeedback("");
                      setError("");
                    }}
                  >
                    <div className="row-top">
                      <span className="row-id-wrap">
                        <b>{r.claim_id}</b>
                        <span className={`age-pill ${age.urgent ? "is-urgent" : ""}`}>
                          {age.label}
                        </span>
                        {rowRisk && <span className="mini-risk-badge">Flag</span>}
                        {r.source_language && r.source_language !== "en" && (
                          <span className="mini-lang-badge">
                            {String(r.source_language).toUpperCase()}
                          </span>
                        )}
                      </span>
                      <span className={`status-dot s-${String(r.status).toLowerCase()}`}>
                        {title(r.status)}
                      </span>
                    </div>
                    <div className="row-car">
                      {r.vehicle_make_model} · {r.vehicle_reg_no}
                    </div>
                    <div className="row-meta">
                      <span>
                        {r.holder_first_name} · {r.policy_no} · {title(r.claim_type)}
                      </span>
                      <time>{r.incident_date}</time>
                    </div>
                    <div className="row-bottom">
                      <span>{r.garage_name || "Garage not chosen"}</span>
                      <span>
                        {r.document_count} docs · {r.photo_count} photos
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <section className="detail-pane" aria-label="Claim review workspace">
          {!selected || !detail || !c ? (
            <div className="detail-placeholder">
              <div className="placeholder-icon">▤</div>
              <h2>{detailLoading ? "Loading claim…" : "Select a claim"}</h2>
              <p>
                Choose any claim in the queue to inspect policy coverage, damage evidence, translated
                statement, estimate lines, and audit history.
              </p>
            </div>
          ) : (
            <>
              <div className="detail-head">
                <div className="detail-head-main">
                  <div className="detail-title-line">
                    <h1>{c.claim_id}</h1>
                    <span className={`status-dot s-${String(c.status).toLowerCase()}`}>
                      {title(c.status)}
                    </span>
                    <span className={`age-pill ${formatAgeBadge(c.age_days ?? 0, c.status).urgent ? "is-urgent" : ""}`}>
                      Age: {formatAgeBadge(c.age_days ?? 0, c.status).label}
                    </span>
                    {hasExclusionSignal && <span className="risk-pill">Exclusion flag</span>}
                  </div>
                  <p>
                    {c.holder_first_name} · Policy {c.policy_no} · {c.vehicle_make_model} ({c.vehicle_reg_no})
                  </p>
                </div>

                <div className="detail-nav-group" role="navigation" aria-label="Queue claim stepping">
                  <button
                    type="button"
                    className="ops-nav-btn"
                    disabled={currentIndex <= 0}
                    onClick={() => stepClaim(-1)}
                    title="Previous claim (Alt + Up)"
                  >
                    ← Prev
                  </button>
                  <span className="nav-position tabular">
                    {currentIndex >= 0 ? `${currentIndex + 1} / ${rows.length}` : "—"}
                  </span>
                  <button
                    type="button"
                    className="ops-nav-btn"
                    disabled={currentIndex === -1 || currentIndex >= rows.length - 1}
                    onClick={() => stepClaim(1)}
                    title="Next claim (Alt + Down)"
                  >
                    Next →
                  </button>
                </div>
              </div>

              <div className="detail-scroll">
                {feedback && (
                  <div className="ops-feedback" role="status">
                    {feedback}
                  </div>
                )}

                {/* Quick Officer Workflow Action Strip */}
                <section className="detail-card workflow-strip-card">
                  <div className="workflow-strip-row">
                    <div>
                      <small className="eyebrow">OFFICER WORKFLOW</small>
                      <p className="subtle-inline">
                        {detail.missing_documents.length > 0
                          ? `${detail.missing_documents.length} required evidence item(s) still missing`
                          : "All required evidence items present"}
                      </p>
                    </div>
                    <div className="workflow-cta-group">
                      <button
                        type="button"
                        className={`ops-action-pill ${showDocRequester ? "is-active" : ""}`}
                        onClick={() => setShowDocRequester((v) => !v)}
                        disabled={saving}
                      >
                        Request documents
                      </button>
                      <button
                        type="button"
                        className="ops-action-pill"
                        disabled={saving || c.status === "SENIOR_REVIEW"}
                        onClick={handleEscalateSenior}
                      >
                        Escalate to senior review
                      </button>
                      <button
                        type="button"
                        className="ops-action-pill"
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
                    </div>
                  </div>

                  {showDocRequester && (
                    <form className="doc-request-drawer" onSubmit={handleRequestDocsSubmit}>
                      <small>Select missing or unclear documents to request from customer:</small>
                      <div className="doc-check-grid">
                        {ALL_DOC_TYPES.map((doc) => {
                          const checked = requestedDocs.includes(doc);
                          const isAlreadyOnFile = presentDocSet.has(doc);
                          return (
                            <label key={doc} className={`doc-check-pill ${checked ? "is-selected" : ""}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(ev) =>
                                  setRequestedDocs((prev) =>
                                    ev.target.checked
                                      ? [...prev, doc]
                                      : prev.filter((item) => item !== doc),
                                  )
                                }
                              />
                              <span>{title(doc)}</span>
                              {!isAlreadyOnFile && <em className="missing-tag">Missing</em>}
                            </label>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={docRequestNote}
                        onChange={(e) => setDocRequestNote(e.target.value)}
                        placeholder="Customer-visible instructions (optional; defaults to selected documents)"
                      />
                      <div className="doc-request-actions">
                        <button type="submit" className="ops-primary" disabled={saving}>
                          {saving ? "Sending…" : "Send document request (Docs Pending)"}
                        </button>
                        <button
                          type="button"
                          className="ops-mini-btn"
                          onClick={() => setShowDocRequester(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </section>

                {/* Overview & Side-by-Side Translation */}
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
                    {c.source_language && c.source_language !== "en" ||
                    (c.english_translation &&
                      c.original_description &&
                      c.english_translation !== c.original_description) ? (
                      <div className="translation-panel">
                        <div className="translation-head">
                          <span className="mt-badge">
                            Machine Translation ·{" "}
                            {LANG_LABELS[c.source_language] ?? String(c.source_language).toUpperCase()} → English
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
                            {c.translation_status === "COMPLETED" && c.english_translation ? (
                              <p className="translated-text">{c.english_translation}</p>
                            ) : (
                              <div className="translation-warn-box" role="status">
                                <strong>
                                  {c.translation_status === "UNCONFIGURED"
                                    ? "Translation provider not configured"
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
                              Original native statement ({LANG_LABELS[c.source_language] ?? c.source_language})
                            </small>
                            <p lang={c.source_language}>
                              {c.original_description || c.description}
                            </p>
                          </div>
                        </div>

                        <small className="mt-disclaimer">
                          Machine translation is shown strictly for officer readability and never triggers automated claim decisions.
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

                {/* Policy & Vehicle */}
                <section className="detail-card">
                  <h2>Policy &amp; vehicle coverage</h2>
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
                      <b>{formatInr(c.idv_inr)}</b>
                    </div>
                    <div>
                      <small>Zero depreciation</small>
                      <b>{c.zero_dep_addon ? "Included" : "Not included"}</b>
                    </div>
                    <div>
                      <small>NCB / Base OD</small>
                      <b>
                        {c.ncb_percent}% · {formatInr(c.base_od_premium_inr)}
                      </b>
                    </div>
                    <div>
                      <small>First registration</small>
                      <b>{c.vehicle_first_reg_date}</b>
                    </div>
                  </div>
                </section>

                {/* Declarations & Risk Signals */}
                <section className={`detail-card ${hasExclusionSignal ? "warn-card" : ""}`}>
                  <div className="card-title">
                    <h2>Declarations &amp; exclusions</h2>
                    {hasExclusionSignal && <span className="risk-pill">Exclusion flag</span>}
                  </div>
                  <div className="overview-grid">
                    <div>
                      <small>Declared cause</small>
                      <b>{title(c.cause)}</b>
                    </div>
                    <div>
                      <small>Valid driving licence</small>
                      <b className={!c.driver_had_valid_licence ? "text-danger" : ""}>
                        {c.driver_had_valid_licence ? "Yes" : "No (Exclusion)"}
                      </b>
                    </div>
                    <div>
                      <small>Alcohol / drugs</small>
                      <b className={c.alcohol_involved ? "text-danger" : ""}>
                        {c.alcohol_involved ? "Yes (Exclusion)" : "No"}
                      </b>
                    </div>
                    <div>
                      <small>Commercial use</small>
                      <b className={c.commercial_use ? "text-danger" : ""}>
                        {c.commercial_use ? "Yes (Exclusion)" : "No"}
                      </b>
                    </div>
                    <div>
                      <small>Reminders sent</small>
                      <b>{c.reminders_sent ?? 0}</b>
                    </div>
                    <div>
                      <small>Approved amount</small>
                      <b>
                        {c.approved_amount_inr !== null && c.approved_amount_inr !== undefined
                          ? formatInr(c.approved_amount_inr)
                          : "—"}
                      </b>
                    </div>
                  </div>
                </section>

                {/* Evidence Checklist & Zoom/Fullscreen Photo Gallery */}
                <section className="detail-card">
                  <div className="card-title">
                    <h2>Evidence checklist &amp; damage photos</h2>
                    <span>
                      {detail.documents.length} docs · {detail.photos.length} photos
                    </span>
                  </div>

                  <div className="evidence-checklist-grid">
                    {checklistDocs.map((doc) => {
                      const ok = presentDocSet.has(doc);
                      return (
                        <span key={doc} className={`doc-check-status ${ok ? "is-present" : "is-missing"}`}>
                          {ok ? "✓" : "○"} {title(doc)}
                        </span>
                      );
                    })}
                  </div>

                  {detail.photos.length > 0 ? (
                    <div className="ops-photo-grid">
                      {detail.photos.map((p, idx) => (
                        <button
                          type="button"
                          className="ops-photo-btn"
                          key={p.id}
                          onClick={() => setPhotoModalIndex(idx)}
                        >
                          <img src={p.url} alt={`Vehicle damage (${p.file_name})`} />
                          <span>{p.file_name}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="subtle">No damage photos uploaded yet.</p>
                  )}
                </section>

                {/* Officer Repair Estimate Entry / Update & Audit */}
                <section className="detail-card">
                  <div className="card-title">
                    <h2>Repair estimate (Officer editable)</h2>
                    <span>
                      {detail.estimate_items.length} lines · Total {formatInr(estimateTotal)}
                    </span>
                  </div>

                  {detail.estimate_items.length > 0 ? (
                    <div className="estimate-table">
                      <div className="estimate-line head">
                        <span>Item</span>
                        <span>Part</span>
                        <span>Amount</span>
                        <span>Actions</span>
                      </div>
                      {detail.estimate_items.map((x) => (
                        <div className="estimate-line" key={x.id}>
                          <span>{x.item}</span>
                          <span>{title(x.part_type)}</span>
                          <b>{formatInr(x.amount_inr)}</b>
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
                    <p className="subtle">No estimate lines entered yet.</p>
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
                      <select
                        aria-label="Estimate part type"
                        value={estPart}
                        onChange={(e) => setEstPart(e.target.value as PartType)}
                      >
                        {PART_TYPES.map((pt) => (
                          <option key={pt} value={pt}>
                            {title(pt)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        aria-label="Estimate amount INR"
                        value={estAmount}
                        onChange={(e) => setEstAmount(e.target.value)}
                        placeholder="Amount ₹"
                      />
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
                      <button type="submit" className="ops-primary" disabled={saving || !estItem.trim()}>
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

                {/* Officer Status Decision & Separated Internal vs Customer Messages */}
                <section className="detail-card action-card">
                  <h2>Officer status &amp; communications</h2>
                  <form className="action-form" onSubmit={handleStatusSubmit}>
                    <div className="quick-status-row" role="group" aria-label="Quick status presets">
                      {(["DOCS_PENDING", "MANUAL_REVIEW", "SENIOR_REVIEW", "APPROVED", "REJECTED"] as const).map(
                        (preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`q-chip ${nextStatus === preset ? "active" : ""}`}
                            onClick={() => setNextStatus(preset)}
                          >
                            {title(preset)}
                          </button>
                        ),
                      )}
                    </div>
                    <label>
                      Target claim status
                      <select
                        disabled={saving}
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value)}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {title(s)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {nextStatus === "REJECTED"
                        ? "Audit reason (required for rejection)"
                        : "Internal audit reason (recorded in history & audit log)"}
                      <input
                        type="text"
                        value={statusReason}
                        onChange={(e) => setStatusReason(e.target.value)}
                        placeholder="e.g. Verified RC, licence, and garage estimate"
                      />
                    </label>
                    <label>
                      Optional customer-facing status note
                      <input
                        type="text"
                        value={statusCustomerMsg}
                        onChange={(e) => setStatusCustomerMsg(e.target.value)}
                        placeholder="Shown on customer tracking (leave blank for standard update)"
                      />
                    </label>
                    <button
                      type="submit"
                      className={`ops-primary ${nextStatus === "REJECTED" ? "ops-danger" : ""}`}
                      disabled={saving || !nextStatus}
                    >
                      {saving ? "Saving…" : `Apply: ${title(nextStatus || c.status)}`}
                    </button>
                  </form>

                  <div className="comms-column">
                    <div className="note-mode-tabs" role="tablist" aria-label="Message visibility">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={noteMode === "internal"}
                        className={`note-mode-btn ${noteMode === "internal" ? "is-internal active" : ""}`}
                        onClick={() => setNoteMode("internal")}
                      >
                        Internal note (Private)
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={noteMode === "customer"}
                        className={`note-mode-btn ${noteMode === "customer" ? "is-customer active" : ""}`}
                        onClick={() => setNoteMode("customer")}
                      >
                        Customer message (Public)
                      </button>
                    </div>

                    <form className="action-form" onSubmit={handleAddNote}>
                      <label>
                        {noteMode === "internal"
                          ? "Private internal note — NEVER visible to customer"
                          : "Customer update — displayed on customer tracking screen"}
                        <textarea
                          rows={3}
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder={
                            noteMode === "internal"
                              ? "Add investigation findings, fraud checks, or handoff notes"
                              : "Write a clear update or document instruction for the policyholder"
                          }
                        />
                      </label>
                      <button
                        type="submit"
                        className={`ops-primary ${noteMode === "internal" ? "ops-secondary" : ""}`}
                        disabled={saving || !noteInput.trim()}
                      >
                        {saving
                          ? "Sending…"
                          : noteMode === "customer"
                            ? "Post customer message"
                            : "Save internal note"}
                      </button>
                    </form>
                  </div>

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

                {/* Timeline & Audit Trail */}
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
                    </div>
                  </div>

                  {timelineTab === "history" ? (
                    <div>
                      {detail.history.map((h, i) => (
                        <div className="history-item" key={i}>
                          <i />
                          <div>
                            <b>{title(h.to_status)}</b>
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
                      ))}
                    </div>
                  ) : (
                    <div>
                      {detail.audit_trail.length ? (
                        detail.audit_trail.map((a) => (
                          <div className="history-item" key={a.id}>
                            <i className="audit-dot" />
                            <div>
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
                  )}
                </section>
              </div>
            </>
          )}
        </section>
      </main>

      {photoModalIndex !== null && detail?.photos && (
        <PhotoInspectionModal
          photos={detail.photos}
          initialIndex={photoModalIndex}
          onClose={() => setPhotoModalIndex(null)}
        />
      )}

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
