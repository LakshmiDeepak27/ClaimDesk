import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  ClaimDocument,
  ClaimPhoto,
  DocType,
  EvidenceValidationStatus,
} from "../api";
import { AlertIcon, CameraIcon, CheckCircleIcon, GalleryIcon } from "./Icons";

const ALL_DOC_TYPES: DocType[] = [
  "RC",
  "DRIVING_LICENCE",
  "REPAIR_ESTIMATE",
  "PHOTOS",
  "FIR",
  "BOTH_KEYS",
];

const DOC_LABELS: Record<DocType, string> = {
  RC: "Registration certificate",
  DRIVING_LICENCE: "Driving licence",
  REPAIR_ESTIMATE: "Repair estimate",
  PHOTOS: "Damage photographs",
  FIR: "Police FIR copy",
  BOTH_KEYS: "Both vehicle keys",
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

function formatValidationBadge(
  status: EvidenceValidationStatus,
  hasFile: boolean,
): { label: string; cls: string } {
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
      return { label: hasFile ? "Uploaded" : "Declared", cls: "ev-pending" };
  }
}

function formatBytes(sizeBytes?: number | null): string | null {
  if (typeof sizeBytes !== "number" || sizeBytes < 0) return null;
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export interface EvidenceReviewSectionProps {
  claimId: string;
  photos: ClaimPhoto[];
  documents: ClaimDocument[];
  requiredDocuments: DocType[];
  missingDocuments: DocType[];
  damagedAreas?: string[];
  saving: boolean;
  externalRequestTrigger?: { nonce: number; docs?: DocType[] } | null;
  onInspectPhoto: (index: number) => void;
  onInspectDocument: (doc: ClaimDocument) => void;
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
  damagedAreas = [],
  saving,
  externalRequestTrigger,
  onInspectPhoto,
  onInspectDocument,
  onValidatePhoto,
  onValidateDocument,
  onSubmitDocumentRequest,
}: EvidenceReviewSectionProps) {
  const [photoRemarks, setPhotoRemarks] = useState<Record<number, string>>({});
  const [docRemarks, setDocRemarks] = useState<Record<number, string>>({});
  const [expandedDocType, setExpandedDocType] = useState<DocType | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRequestDocs, setSelectedRequestDocs] = useState<DocType[]>([]);
  const [customerRequestMsg, setCustomerRequestMsg] = useState("");
  const [internalRequestRemark, setInternalRequestRemark] = useState("");
  const lastTriggerNonceRef = useRef<number | null>(null);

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
    setExpandedDocType(null);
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

  const requiredPresentCount = useMemo(() => {
    const missingSet = new Set(missingDocuments);
    return requiredDocuments.filter((d) => !missingSet.has(d)).length;
  }, [requiredDocuments, missingDocuments]);

  const requiredTotalCount = requiredDocuments.length || checklistOrder.length || 1;
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round((requiredPresentCount / requiredTotalCount) * 100)),
  );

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

  useEffect(() => {
    if (!externalRequestTrigger || externalRequestTrigger.nonce === lastTriggerNonceRef.current) {
      return;
    }
    lastTriggerNonceRef.current = externalRequestTrigger.nonce;
    const initial =
      externalRequestTrigger.docs && externalRequestTrigger.docs.length > 0
        ? externalRequestTrigger.docs
        : attentionDocTypes.length > 0
          ? attentionDocTypes
          : missingDocuments;
    setSelectedRequestDocs(initial);
    setCustomerRequestMsg(buildSuggestedCustomerMessage(initial));
    setDrawerOpen(true);
  }, [externalRequestTrigger, attentionDocTypes, missingDocuments]);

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
    <div className="ev-stack" aria-label="Evidence review workspace">
      {/* Card 1: Evidence review & required documents progress */}
      <section className="detail-card ev-summary-card">
        <div className="ev-card-head">
          <div>
            <h2>Evidence review</h2>
            <p className="ev-card-sub">
              Required documents · {requiredPresentCount} of {requiredDocuments.length} present
            </p>
          </div>
          <div className="ev-head-right">
            <span className={`ev-pct-pill ${progressPct === 100 ? "is-complete" : ""}`}>
              {progressPct}% complete
            </span>
            {attentionDocTypes.length > 0 && !drawerOpen && (
              <button
                type="button"
                className="ev-text-btn"
                onClick={() => {
                  setSelectedRequestDocs(attentionDocTypes);
                  setCustomerRequestMsg(buildSuggestedCustomerMessage(attentionDocTypes));
                  setDrawerOpen(true);
                }}
              >
                + Request ({attentionDocTypes.length})
              </button>
            )}
          </div>
        </div>

        <div
          className="ev-progress-track"
          role="progressbar"
          aria-valuenow={requiredPresentCount}
          aria-valuemin={0}
          aria-valuemax={requiredDocuments.length || 1}
          aria-label="Required documents progress"
        >
          <div
            className={`ev-progress-fill ${progressPct === 100 ? "is-complete" : ""}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="ev-checklist">
          {checklistOrder.map((docType) => {
            const docRow = docByType.get(docType);
            const isRequired = requiredDocuments.includes(docType);
            const satisfiedByPhoto = docType === "PHOTOS" && photos.length > 0;
            const isMissing = !docRow && !satisfiedByPhoto;
            const isExpanded = expandedDocType === docType;
            const isInRequest = selectedRequestDocs.includes(docType);

            let badge = { label: "Missing", cls: "ev-missing" };
            if (docRow) {
              if (docType === "PHOTOS" && !docRow.file_url && photos.length > 0) {
                badge =
                  flaggedPhotoCount > 0
                    ? { label: `${flaggedPhotoCount} flagged`, cls: "ev-unclear" }
                    : { label: `${photos.length} photo${photos.length === 1 ? "" : "s"}`, cls: "ev-valid" };
              } else {
                badge = formatValidationBadge(
                  docRow.validation_status,
                  Boolean(docRow.has_file && docRow.file_url) || Boolean(docRow.file_name),
                );
              }
            } else if (satisfiedByPhoto) {
              badge =
                flaggedPhotoCount > 0
                  ? { label: `${flaggedPhotoCount} flagged`, cls: "ev-unclear" }
                  : { label: `${photos.length} uploaded`, cls: "ev-valid" };
            }

            const hasViewableFile = Boolean(docRow?.has_file && docRow?.file_url);
            const isPdfFile =
              docRow?.mime_type === "application/pdf" ||
              Boolean(docRow?.file_name?.toLowerCase().endsWith(".pdf"));
            const isImageFile =
              hasViewableFile &&
              !isPdfFile &&
              (Boolean(docRow?.mime_type?.startsWith("image/")) ||
                /\.(jpe?g|png|webp)$/i.test(docRow?.file_name ?? ""));
            const downloadUrl = docRow?.file_url
              ? `${docRow.file_url}${docRow.file_url.includes("?") ? "&" : "?"}download=1`
              : "";

            const remarkDraft = docRow ? (docRemarks[docRow.id] ?? "") : "";
            const remarkDirty = docRow
              ? remarkDraft.trim() !== (docRow.review_remark ?? "").trim()
              : false;
            const docSize = docRow ? formatBytes(docRow.size_bytes) : null;

            return (
              <div
                key={docType}
                className={`ev-check-item ${isExpanded ? "is-open" : ""} ${isMissing ? "is-missing" : ""}`}
              >
                <div className="ev-check-row">
                  <div className="ev-check-left">
                    {hasViewableFile && docRow ? (
                      <button
                        type="button"
                        className={`ev-doc-mini-preview ${isPdfFile ? "is-pdf" : ""}`}
                        onClick={() => onInspectDocument(docRow)}
                        title={`View ${DOC_LABELS[docType] ?? docType}`}
                        aria-label={`View ${DOC_LABELS[docType] ?? docType}`}
                      >
                        {isImageFile && docRow.file_url ? (
                          <img src={docRow.file_url} alt={docRow.file_name || DOC_LABELS[docType]} />
                        ) : (
                          <span>PDF</span>
                        )}
                      </button>
                    ) : (
                      <span className={`ev-status-glyph ${badge.cls}`} aria-hidden="true">
                        {badge.cls === "ev-valid" ? (
                          <CheckCircleIcon className="icon-xs" />
                        ) : badge.cls === "ev-missing" ||
                          badge.cls === "ev-unclear" ||
                          badge.cls === "ev-duplicate" ||
                          badge.cls === "ev-irrelevant" ||
                          badge.cls === "ev-needs_reupload" ? (
                          <AlertIcon className="icon-xs" />
                        ) : (
                          <i className="ev-glyph-dot" />
                        )}
                      </span>
                    )}
                    <div className="ev-check-label-group">
                      <div className="ev-check-title-line">
                        <span className="ev-check-label">{DOC_LABELS[docType] ?? docType}</span>
                        {isRequired && <span className="ev-req-chip">Required</span>}
                      </div>
                      {docRow?.file_name && (
                        <small className="ev-check-file">
                          {docRow.file_name}
                          {docSize ? ` · ${docSize}` : ""}
                        </small>
                      )}
                    </div>
                  </div>
                  <div className="ev-check-right">
                    <span className={`ev-inline-status ${badge.cls}`}>{badge.label}</span>
                    {hasViewableFile && docRow && (
                      <>
                        <button
                          type="button"
                          className="ev-view-btn"
                          onClick={() => onInspectDocument(docRow)}
                        >
                          View
                        </button>
                        <a
                          className="ev-download-btn"
                          href={downloadUrl}
                          download={docRow.file_name || undefined}
                          title={`Download ${docRow.file_name || DOC_LABELS[docType]}`}
                        >
                          Download
                        </a>
                      </>
                    )}
                    {!hasViewableFile && docType === "PHOTOS" && photos.length > 0 && (
                      <button
                        type="button"
                        className="ev-view-btn"
                        onClick={() => onInspectPhoto(0)}
                      >
                        View
                      </button>
                    )}
                    {docRow ? (
                      <button
                        type="button"
                        className="ev-row-toggle"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedDocType(isExpanded ? null : docType)}
                      >
                        {isExpanded ? "Done" : "Review"}
                      </button>
                    ) : isMissing ? (
                      <button
                        type="button"
                        className={`ev-row-toggle ${isInRequest ? "is-selected" : ""}`}
                        onClick={() => addToRequestWorkflow(docType)}
                      >
                        {isInRequest ? "Queued" : "Request"}
                      </button>
                    ) : null}
                  </div>
                </div>

                {docRow && isExpanded && (
                  <div className="ev-check-drawer">
                    <div className="ev-validation-bar" role="group" aria-label={`Validate ${DOC_LABELS[docType]}`}>
                      {VALIDATION_BUTTONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={saving}
                          className={`ev-val-pill ev-${opt.value} ${docRow.validation_status === opt.value ? "is-selected" : ""}`}
                          onClick={() => void onValidateDocument(docRow.id, opt.value, remarkDraft)}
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
                        placeholder="Internal review remark (private)…"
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
                      <button
                        type="button"
                        className={`ev-request-chip ${isInRequest ? "is-added" : ""}`}
                        onClick={() => addToRequestWorkflow(docType)}
                      >
                        {isInRequest ? "✓ In request" : "+ Request"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Card 2: Damage photographs */}
      <section className="detail-card ev-photos-card">
        <div className="ev-card-head">
          <div>
            <h2>Damage photographs</h2>
            {photos.length > 0 && (
              <p className="ev-card-sub">
                {photos.length} uploaded · Click any photo to zoom and validate
              </p>
            )}
          </div>
          {photos.length > 0 && (
            <button
              type="button"
              className="ev-text-btn"
              onClick={() => addToRequestWorkflow("PHOTOS", "Additional damage photos requested")}
            >
              + Request more photos
            </button>
          )}
        </div>

        {damagedAreas.length > 0 && (
          <div className="ev-reported-areas" role="region" aria-label="Customer-reported damaged panels">
            <div className="ev-reported-head">
              <strong>Customer-reported damaged panels ({damagedAreas.length})</strong>
              <small>Self-reported via inspection diagram — verify against uploaded photographs</small>
            </div>
            <div className="ev-reported-pills">
              {damagedAreas.map((area) => (
                <span key={area} className="ev-reported-pill">
                  {area}
                </span>
              ))}
            </div>
          </div>
        )}

        {photos.length === 0 ? (
          <div className="ev-empty-drop">
            <div className="ev-empty-icon-ring" aria-hidden="true">
              <GalleryIcon className="icon-md" />
            </div>
            <strong>No photographs uploaded</strong>
            <span>Customer has not uploaded damage photos for this claim yet.</span>
            <button
              type="button"
              className="ev-soft-purple-btn"
              disabled={saving}
              onClick={() => addToRequestWorkflow("PHOTOS", "No damage photographs uploaded yet")}
            >
              <CameraIcon className="icon-xs" />
              <span>Request photographs</span>
            </button>
          </div>
        ) : (
          <div className="ev-photo-review-grid">
            {photos.map((photo, idx) => {
              const badge = formatValidationBadge(photo.validation_status, true);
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
                        {sizeStr ? ` · ${sizeStr}` : ""}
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
                      placeholder="Internal review remark (private)"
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
                        Save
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
                        {selectedRequestDocs.includes("PHOTOS") ? "✓ In request" : "+ Request"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Document Request Composer (opens when Request photographs / Request evidence is clicked) */}
      {drawerOpen && (
        <form className="detail-card ev-request-composer" onSubmit={handleRequestSubmit}>
          <div className="ev-composer-head">
            <div>
              <strong>Request customer evidence (sets status to Docs pending)</strong>
              <small>Select missing or unclear items and send instructions to the customer.</small>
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
              <span className="ev-split-label">
                <i className="ev-label-dot is-customer" aria-hidden="true" />
                Customer-visible message
              </span>
              <textarea
                rows={3}
                value={customerRequestMsg}
                onChange={(e) => setCustomerRequestMsg(e.target.value)}
                placeholder="Shown directly to customer in Claim Tracking"
              />
              <small>Published to the customer tracking timeline.</small>
            </label>

            <label className="ev-split-box is-internal">
              <span className="ev-split-label">
                <i className="ev-label-dot is-internal" aria-hidden="true" />
                Internal review remark (Private)
              </span>
              <textarea
                rows={3}
                value={internalRequestRemark}
                onChange={(e) => setInternalRequestRemark(e.target.value)}
                placeholder="Private claims-desk context (never shown to customer)"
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
              {saving ? "Sending request…" : "Send request & set Docs pending"}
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
    </div>
  );
}
