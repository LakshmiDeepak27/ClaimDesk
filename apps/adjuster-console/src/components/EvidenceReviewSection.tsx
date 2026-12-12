import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  ClaimDocument,
  ClaimPhoto,
  DocType,
  EvidenceValidationStatus,
} from "../api";

const ALL_DOC_TYPES: DocType[] = [
  "RC",
  "DRIVING_LICENCE",
  "REPAIR_ESTIMATE",
  "PHOTOS",
  "FIR",
  "BOTH_KEYS",
];

const DOC_LABELS: Record<DocType, string> = {
  RC: "RC (Registration Certificate)",
  DRIVING_LICENCE: "Driving Licence",
  REPAIR_ESTIMATE: "Repair Estimate",
  PHOTOS: "Vehicle Damage Photos",
  FIR: "Police FIR Copy",
  BOTH_KEYS: "Both Vehicle Keys",
};

const VALIDATION_BUTTONS: Array<{
  value: EvidenceValidationStatus;
  label: string;
  shortLabel: string;
}> = [
  { value: "valid", label: "Verified", shortLabel: "Valid" },
  { value: "unclear", label: "Unclear", shortLabel: "Unclear" },
  { value: "duplicate", label: "Duplicate", shortLabel: "Duplicate" },
  { value: "irrelevant", label: "Irrelevant", shortLabel: "Irrelevant" },
  { value: "needs_reupload", label: "Needs re-upload", shortLabel: "Re-upload" },
];

const FLAGGED_STATES = new Set<EvidenceValidationStatus>([
  "unclear",
  "duplicate",
  "irrelevant",
  "needs_reupload",
]);

function formatValidationBadge(status: EvidenceValidationStatus): { label: string; cls: string } {
  switch (status) {
    case "valid":
      return { label: "Verified", cls: "ev-valid" };
    case "unclear":
      return { label: "Unclear", cls: "ev-unclear" };
    case "duplicate":
      return { label: "Duplicate", cls: "ev-duplicate" };
    case "irrelevant":
      return { label: "Irrelevant", cls: "ev-irrelevant" };
    case "needs_reupload":
      return { label: "Needs re-upload", cls: "ev-needs_reupload" };
    default:
      return { label: "Uploaded · Unreviewed", cls: "ev-pending" };
  }
}

function formatBytes(sizeBytes?: number | null): string | null {
  if (typeof sizeBytes !== "number" || sizeBytes < 0) return null;
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

interface EvidenceReviewSectionProps {
  claimId: string;
  photos: ClaimPhoto[];
  documents: ClaimDocument[];
  requiredDocuments: DocType[];
  missingDocuments: DocType[];
  saving: boolean;
  onInspectPhoto: (index: number) => void;
  onValidatePhoto: (
    photoId: number,
    status: EvidenceValidationStatus,
    reviewRemark?: string,
  ) => Promise<void>;
  onValidateDocument: (
    docId: number,
    status: EvidenceValidationStatus,
    reviewRemark?: string,
  ) => Promise<void>;
  onSubmitDocumentRequest: (payload: {
    requested_documents: DocType[];
    customer_message: string;
    internal_remark: string;
  }) => Promise<void>;
}

export function EvidenceReviewSection({
  claimId,
  photos,
  documents,
  requiredDocuments,
  missingDocuments,
  saving,
  onInspectPhoto,
  onValidatePhoto,
  onValidateDocument,
  onSubmitDocumentRequest,
}: EvidenceReviewSectionProps) {
  const [photoRemarks, setPhotoRemarks] = useState<Record<number, string>>({});
  const [docRemarks, setDocRemarks] = useState<Record<number, string>>({});
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRequestDocs, setSelectedRequestDocs] = useState<DocType[]>([]);
  const [customerRequestMsg, setCustomerRequestMsg] = useState("");
  const [internalRequestRemark, setInternalRequestRemark] = useState("");

  useEffect(() => {
    const nextPhotoRemarks: Record<number, string> = {};
    for (const p of photos) {
      nextPhotoRemarks[p.id] = p.review_remark ?? "";
    }
    setPhotoRemarks(nextPhotoRemarks);

    const nextDocRemarks: Record<number, string> = {};
    for (const d of documents) {
      nextDocRemarks[d.id] = d.review_remark ?? "";
    }
    setDocRemarks(nextDocRemarks);
  }, [claimId, photos, documents]);

  useEffect(() => {
    setDrawerOpen(false);
    setSelectedRequestDocs(missingDocuments);
    setCustomerRequestMsg("");
    setInternalRequestRemark("");
  }, [claimId, missingDocuments]);

  const docByType = useMemo(() => {
    const map = new Map<DocType, ClaimDocument>();
    for (const d of documents) map.set(d.doc_type, d);
    return map;
  }, [documents]);

  const checklistOrder = useMemo(() => {
    const merged = new Set<DocType>([...requiredDocuments, ...documents.map((d) => d.doc_type)]);
    return Array.from(merged);
  }, [requiredDocuments, documents]);

  const verifiedPhotoCount = photos.filter((p) => p.validation_status === "valid").length;
  const flaggedPhotoCount = photos.filter((p) => FLAGGED_STATES.has(p.validation_status)).length;
  const flaggedDocTypes = documents
    .filter((d) => FLAGGED_STATES.has(d.validation_status))
    .map((d) => d.doc_type);

  const attentionDocTypes = useMemo(() => {
    const s = new Set<DocType>([...missingDocuments, ...flaggedDocTypes]);
    if (flaggedPhotoCount > 0 || photos.length === 0) {
      if (requiredDocuments.includes("PHOTOS") || flaggedPhotoCount > 0) {
        s.add("PHOTOS");
      }
    }
    return Array.from(s);
  }, [missingDocuments, flaggedDocTypes, flaggedPhotoCount, photos.length, requiredDocuments]);

  const buildSuggestedCustomerMessage = (docs: DocType[]) => {
    if (docs.length === 0) return "";
    const names = docs.map((d) => DOC_LABELS[d] ?? d).join(", ");
    return `Please upload clear copies of the following required items so we can continue your claim review: ${names}.`;
  };

  const addToRequestWorkflow = (docType: DocType, reasonHint?: string) => {
    setSelectedRequestDocs((prev) => {
      const next = prev.includes(docType) ? prev : [...prev, docType];
      if (!customerRequestMsg.trim()) {
        setCustomerRequestMsg(buildSuggestedCustomerMessage(next));
      }
      return next;
    });
    if (reasonHint) {
      setInternalRequestRemark((prev) => {
        if (!prev.trim()) return reasonHint;
        return prev.includes(reasonHint) ? prev : `${prev}; ${reasonHint}`;
      });
    }
    setDrawerOpen(true);
  };

  const toggleRequestDoc = (docType: DocType) => {
    setSelectedRequestDocs((prev) => {
      const next = prev.includes(docType)
        ? prev.filter((item) => item !== docType)
        : [...prev, docType];
      if (!customerRequestMsg.trim() || customerRequestMsg.startsWith("Please upload clear copies of")) {
        setCustomerRequestMsg(buildSuggestedCustomerMessage(next));
      }
      return next;
    });
  };

  const openAttentionRequest = () => {
    const initial = attentionDocTypes.length > 0 ? attentionDocTypes : missingDocuments;
    setSelectedRequestDocs(initial);
    setCustomerRequestMsg(buildSuggestedCustomerMessage(initial));
    const notes: string[] = [];
    if (missingDocuments.length > 0) {
      notes.push(`Missing at review: ${missingDocuments.join(", ")}`);
    }
    if (flaggedPhotoCount > 0) {
      notes.push(`${flaggedPhotoCount} photo(s) flagged for clarity/re-upload`);
    }
    if (flaggedDocTypes.length > 0) {
      notes.push(`Flagged documents: ${flaggedDocTypes.join(", ")}`);
    }
    if (notes.length > 0 && !internalRequestRemark.trim()) {
      setInternalRequestRemark(notes.join(" · "));
    }
    setDrawerOpen(true);
  };

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (selectedRequestDocs.length === 0 && !customerRequestMsg.trim()) return;
    const customerText =
      customerRequestMsg.trim() || buildSuggestedCustomerMessage(selectedRequestDocs);
    const internalText =
      internalRequestRemark.trim() ||
      `Officer requested evidence (${selectedRequestDocs.join(", ") || "custom notice"})`;
    await onSubmitDocumentRequest({
      requested_documents: selectedRequestDocs,
      customer_message: customerText,
      internal_remark: internalText,
    });
    setDrawerOpen(false);
    setCustomerRequestMsg("");
    setInternalRequestRemark("");
  };

  return (
    <section className="detail-card evidence-review-card" aria-label="Evidence review workspace">
      {/* Section Header */}
      <div className="evidence-review-header">
        <div>
          <span className="eyebrow">EVIDENCE VALIDATION</span>
          <h2>Evidence review</h2>
          <p className="evidence-summary-line">
            <span>
              <strong>{photos.length}</strong> photos ({verifiedPhotoCount} verified
              {flaggedPhotoCount > 0 ? `, ${flaggedPhotoCount} flagged` : ""})
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{checklistOrder.length - missingDocuments.length}</strong> /{" "}
              {checklistOrder.length} documents present
              {missingDocuments.length > 0 ? ` (${missingDocuments.length} missing)` : ""}
            </span>
          </p>
        </div>

        <div className="evidence-header-actions">
          {attentionDocTypes.length > 0 && (
            <button
              type="button"
              className="ops-action-pill is-active"
              disabled={saving}
              onClick={openAttentionRequest}
            >
              Request missing / unclear ({attentionDocTypes.length})
            </button>
          )}
          <button
            type="button"
            className="ops-action-pill"
            disabled={saving}
            onClick={() => {
              if (!drawerOpen && !customerRequestMsg.trim() && selectedRequestDocs.length > 0) {
                setCustomerRequestMsg(buildSuggestedCustomerMessage(selectedRequestDocs));
              }
              setDrawerOpen((v) => !v);
            }}
          >
            {drawerOpen ? "Close request composer" : "Open doc request"}
          </button>
        </div>
      </div>

      {/* Subsection 1: Uploaded Damage Photos */}
      <div className="evidence-subsection">
        <div className="subsection-head">
          <div>
            <h3>Uploaded damage photos ({photos.length})</h3>
            <small>Click thumbnail for zoom &amp; fullscreen inspection; validate each frame below.</small>
          </div>
          {photos.length === 0 && (
            <button
              type="button"
              className="ops-mini-btn"
              onClick={() => addToRequestWorkflow("PHOTOS", "No damage photos uploaded yet")}
            >
              + Request damage photos
            </button>
          )}
        </div>

        {photos.length === 0 ? (
          <div className="evidence-empty-box">
            <span>No damage photos have been uploaded on this claim.</span>
          </div>
        ) : (
          <div className="ev-photo-review-grid">
            {photos.map((photo, idx) => {
              const badge = formatValidationBadge(photo.validation_status);
              const isFlagged = FLAGGED_STATES.has(photo.validation_status);
              const sizeStr = formatBytes(photo.size_bytes);
              const remarkDraft = photoRemarks[photo.id] ?? "";
              const remarkDirty = remarkDraft.trim() !== (photo.review_remark ?? "").trim();

              return (
                <article
                  key={photo.id}
                  className={`ev-photo-card ${isFlagged ? "is-flagged" : photo.validation_status === "valid" ? "is-valid" : ""}`}
                >
                  <div className="ev-photo-top">
                    <button
                      type="button"
                      className="ev-photo-thumb"
                      onClick={() => onInspectPhoto(idx)}
                      aria-label={`Inspect ${photo.file_name} in modal`}
                    >
                      <img src={photo.url} alt={`Damage upload ${photo.file_name}`} />
                      <span className="ev-thumb-zoom">Inspect</span>
                    </button>

                    <div className="ev-photo-meta">
                      <div className="ev-photo-title-row">
                        <strong title={photo.file_name}>{photo.file_name}</strong>
                        <span className={`ev-state-badge ${badge.cls}`}>{badge.label}</span>
                      </div>
                      <small className="ev-meta-sub">
                        Uploaded {photo.uploaded_at}
                        {sizeStr ? ` · ${sizeStr}` : ""} · {photo.mime_type}
                      </small>
                      {photo.reviewed_at && (
                        <small className="ev-reviewed-stamp">
                          Reviewed {photo.reviewed_at} by {photo.reviewed_by || "officer"}
                        </small>
                      )}
                    </div>
                  </div>

                  <div className="ev-validation-bar" role="group" aria-label={`Validation for ${photo.file_name}`}>
                    {VALIDATION_BUTTONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={saving}
                        className={`ev-val-pill ev-${opt.value} ${photo.validation_status === opt.value ? "is-selected" : ""}`}
                        onClick={() => void onValidatePhoto(photo.id, opt.value, remarkDraft)}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>

                  <div className="ev-remark-row">
                    <input
                      type="text"
                      aria-label={`Internal review remark for ${photo.file_name}`}
                      value={remarkDraft}
                      onChange={(e) =>
                        setPhotoRemarks((prev) => ({ ...prev, [photo.id]: e.target.value }))
                      }
                      placeholder="Internal review remark (private, e.g. blur/glare/duplicate)"
                      maxLength={500}
                    />
                    {remarkDirty && (
                      <button
                        type="button"
                        className="ops-mini-btn is-active"
                        disabled={saving}
                        onClick={() =>
                          void onValidatePhoto(
                            photo.id,
                            photo.validation_status || "pending",
                            remarkDraft,
                          )
                        }
                      >
                        Save remark
                      </button>
                    )}
                    {isFlagged && (
                      <button
                        type="button"
                        className="ev-request-chip"
                        onClick={() =>
                          addToRequestWorkflow(
                            "PHOTOS",
                            `Photo "${photo.file_name}" marked ${badge.label.toLowerCase()}${remarkDraft.trim() ? `: ${remarkDraft.trim()}` : ""}`,
                          )
                        }
                      >
                        {selectedRequestDocs.includes("PHOTOS") ? "✓ Photos in request" : "+ Add to request"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Subsection 2: Uploaded & Required Documents */}
      <div className="evidence-subsection">
        <div className="subsection-head">
          <div>
            <h3>Supporting documents checklist ({checklistOrder.length})</h3>
            <small>Verify required policy documents, inspect metadata, or queue missing/unclear items.</small>
          </div>
        </div>

        <div className="ev-doc-table">
          <div className="ev-doc-row ev-doc-head">
            <span>Document type</span>
            <span>State</span>
            <span>File metadata</span>
            <span>Validate / Internal remark</span>
            <span>Request</span>
          </div>

          {checklistOrder.map((docType) => {
            const docRow = docByType.get(docType);
            const isRequired = requiredDocuments.includes(docType);
            const satisfiedByPhoto = docType === "PHOTOS" && photos.length > 0;
            const isMissing = !docRow && !satisfiedByPhoto;
            const isInRequest = selectedRequestDocs.includes(docType);

            let badge = { label: "Missing", cls: "ev-missing" };
            if (docRow) {
              badge = formatValidationBadge(docRow.validation_status);
            } else if (satisfiedByPhoto) {
              badge =
                flaggedPhotoCount > 0
                  ? { label: `${flaggedPhotoCount} photo flagged`, cls: "ev-unclear" }
                  : verifiedPhotoCount > 0
                    ? { label: "Verified via photos", cls: "ev-valid" }
                    : { label: "Uploaded via photos", cls: "ev-pending" };
            }

            const needsAttention =
              isMissing ||
              (docRow ? FLAGGED_STATES.has(docRow.validation_status) : false) ||
              (docType === "PHOTOS" && flaggedPhotoCount > 0);
            const remarkDraft = docRow ? (docRemarks[docRow.id] ?? "") : "";
            const remarkDirty = docRow
              ? remarkDraft.trim() !== (docRow.review_remark ?? "").trim()
              : false;
            const docSize = docRow ? formatBytes(docRow.size_bytes) : null;

            return (
              <div
                key={docType}
                className={`ev-doc-row ${isMissing ? "is-missing-row" : docRow && FLAGGED_STATES.has(docRow.validation_status) ? "is-flagged-row" : ""}`}
              >
                <div className="ev-doc-type-cell">
                  <strong>{DOC_LABELS[docType] ?? docType}</strong>
                  <span className={`ev-req-tag ${isRequired ? "is-req" : ""}`}>
                    {isRequired ? "Required" : "Submitted"}
                  </span>
                </div>

                <div>
                  <span className={`ev-state-badge ${badge.cls}`}>{badge.label}</span>
                </div>

                <div className="ev-doc-meta-cell">
                  {docRow ? (
                    docRow.file_name ? (
                      <>
                        <strong>{docRow.file_name}</strong>
                        <small>
                          {docSize ? `${docSize} · ` : ""}
                          {docRow.mime_type ? `${docRow.mime_type} · ` : ""}
                          {docRow.uploaded_at || "Recorded"}
                        </small>
                      </>
                    ) : (
                      <small>
                        Checklist declaration recorded
                        {docRow.uploaded_at ? ` (${docRow.uploaded_at})` : ""} — no file attached
                      </small>
                    )
                  ) : satisfiedByPhoto ? (
                    <small>{photos.length} photo upload(s) attached in section above</small>
                  ) : (
                    <small className="ev-missing-hint">Not uploaded or declared by policyholder</small>
                  )}
                </div>

                <div className="ev-doc-validate-cell">
                  {docRow ? (
                    <>
                      <div className="ev-mini-pills">
                        {VALIDATION_BUTTONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={saving}
                            className={`ev-val-pill ev-${opt.value} ${docRow.validation_status === opt.value ? "is-selected" : ""}`}
                            onClick={() =>
                              void onValidateDocument(docRow.id, opt.value, remarkDraft)
                            }
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>
                      <div className="ev-doc-remark-inline">
                        <input
                          type="text"
                          aria-label={`Internal remark for ${DOC_LABELS[docType]}`}
                          value={remarkDraft}
                          onChange={(e) =>
                            setDocRemarks((prev) => ({ ...prev, [docRow.id]: e.target.value }))
                          }
                          placeholder="Internal review remark…"
                          maxLength={500}
                        />
                        {remarkDirty && (
                          <button
                            type="button"
                            className="ops-mini-btn is-active"
                            disabled={saving}
                            onClick={() =>
                              void onValidateDocument(
                                docRow.id,
                                docRow.validation_status || "pending",
                                remarkDraft,
                              )
                            }
                          >
                            Save
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <span className="subtle">—</span>
                  )}
                </div>

                <div className="ev-doc-action-cell">
                  {needsAttention ? (
                    <button
                      type="button"
                      className={`ev-request-chip ${isInRequest ? "is-added" : ""}`}
                      onClick={() => {
                        if (isInRequest) {
                          toggleRequestDoc(docType);
                          setDrawerOpen(true);
                        } else {
                          const docStatusLabel = docRow
                            ? formatValidationBadge(docRow.validation_status).label.toLowerCase()
                            : "missing";
                          addToRequestWorkflow(
                            docType,
                            `${DOC_LABELS[docType]} marked ${docStatusLabel}${remarkDraft.trim() ? `: ${remarkDraft.trim()}` : ""}`,
                          );
                        }
                      }}
                    >
                      {isInRequest ? "✓ Added to request" : "+ Add to request"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`ev-request-chip is-subtle ${isInRequest ? "is-added" : ""}`}
                      onClick={() => toggleRequestDoc(docType)}
                    >
                      {isInRequest ? "✓ In request" : "+ Request"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Document Request Composer (Separated Customer Request vs Internal Remark) */}
      {drawerOpen && (
        <form className="ev-request-composer" onSubmit={handleRequestSubmit}>
          <div className="ev-composer-head">
            <div>
              <strong>Send customer document request (moves status to Docs Pending)</strong>
              <small>Select all missing or unclear items below to notify the policyholder.</small>
            </div>
            <button
              type="button"
              className="ops-mini-btn"
              onClick={() => setDrawerOpen(false)}
            >
              Close
            </button>
          </div>

          <div className="doc-check-grid">
            {ALL_DOC_TYPES.map((doc) => {
              const checked = selectedRequestDocs.includes(doc);
              const missing = missingDocuments.includes(doc);
              return (
                <label key={doc} className={`doc-check-pill ${checked ? "is-selected" : ""}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRequestDoc(doc)}
                  />
                  <span>{DOC_LABELS[doc]}</span>
                  {missing && <em className="missing-tag">Missing</em>}
                </label>
              );
            })}
          </div>

          <div className="ev-composer-split">
            <label className="ev-split-box is-customer">
              <span className="ev-split-badge is-customer">Customer-visible request</span>
              <textarea
                rows={3}
                value={customerRequestMsg}
                onChange={(e) => setCustomerRequestMsg(e.target.value)}
                placeholder="Shown directly to customer in Claim Tracking (keep clear and polite)"
              />
              <small>Published to the customer tracking timeline &amp; action card.</small>
            </label>

            <label className="ev-split-box is-internal">
              <span className="ev-split-badge is-internal">Internal review remark (Private)</span>
              <textarea
                rows={3}
                value={internalRequestRemark}
                onChange={(e) => setInternalRequestRemark(e.target.value)}
                placeholder="Private claims-desk context (NEVER shown to customer)"
              />
              <small>Saved only in officer audit trail &amp; internal claim history.</small>
            </label>
          </div>

          <div className="doc-request-actions">
            <button
              type="submit"
              className="ops-primary"
              disabled={saving || (selectedRequestDocs.length === 0 && !customerRequestMsg.trim())}
            >
              {saving ? "Sending request…" : "Send customer request & set Docs Pending"}
            </button>
            <button
              type="button"
              className="ops-mini-btn"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
