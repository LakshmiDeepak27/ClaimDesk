import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  CHECKLIST_DOC_TYPES,
  DOC_META,
  PART_TYPE_OPTIONS,
  REQUIRED_DOCS_BY_TYPE,
  STATUS_GUIDANCE,
  formatInr,
  formatIstDateTime,
  titleStatus,
} from "../constants";
import { DICTIONARIES } from "../i18n";
import {
  AlertIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CameraIcon,
  CheckCircleIcon,
  DocIcon,
  FolderUpIcon,
  GalleryIcon,
  HelpCircleIcon,
  IdCardIcon,
  KeyIcon,
  RefreshIcon,
  WrenchIcon,
} from "../icons";
import { TrackingCarClipboardIllustration } from "../illustrations";
import { LanguageSelector } from "./LanguageSelector";
import { PhotoLightbox } from "./PhotoLightbox";
import type { CustomerClaimDetail, DocType, LanguageCode, PartType, PendingPhoto } from "../types";

interface TrackingViewProps {
  claimId: string;
  language: LanguageCode;
  justSubmitted: boolean;
  detail: CustomerClaimDetail | null;
  loading: boolean;
  error: string;
  actionError: string;
  actionSuccess: string;
  uploading: boolean;
  uploadProgress: number;
  failedPhotos: PendingPhoto[];
  onChangeLanguage: (lang: LanguageCode) => void;
  onRetryLoad: () => void;
  onUploadPhotos: (files: FileList | null) => void;
  onRetryFailedPhotos: () => void;
  onAddDocument: (doc: DocType) => Promise<void>;
  onAddEstimate: (item: string, partType: PartType, amountInr: number) => Promise<boolean>;
  onBackHome: () => void;
  onOpenHelp: () => void;
}

function DocRowIcon({ docType }: { docType: DocType }) {
  if (docType === "DRIVING_LICENCE") return <IdCardIcon className="icon-sm" />;
  if (docType === "REPAIR_ESTIMATE") return <WrenchIcon className="icon-sm" />;
  if (docType === "PHOTOS") return <GalleryIcon className="icon-sm" />;
  if (docType === "BOTH_KEYS") return <KeyIcon className="icon-sm" />;
  return <DocIcon className="icon-sm" />;
}

interface MilestoneStep {
  title: string;
  subtitle: string;
  state: "done" | "current" | "upcoming";
}

export function TrackingView({
  claimId,
  language,
  justSubmitted,
  detail,
  loading,
  error,
  actionError,
  actionSuccess,
  uploading,
  uploadProgress,
  failedPhotos,
  onChangeLanguage,
  onRetryLoad,
  onUploadPhotos,
  onRetryFailedPhotos,
  onAddDocument,
  onAddEstimate,
  onBackHome,
  onOpenHelp,
}: TrackingViewProps) {
  const t = DICTIONARIES[language];
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const uploadSectionRef = useRef<HTMLElement>(null);

  const [copied, setCopied] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [showFullDetails, setShowFullDetails] = useState(false);
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [estItem, setEstItem] = useState("");
  const [estPart, setEstPart] = useState<PartType>("metal");
  const [estAmount, setEstAmount] = useState("");
  const [estBusy, setEstBusy] = useState(false);
  const [estTouched, setEstTouched] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ src: string; caption: string } | null>(null);

  const claim = detail?.claim;
  const status = claim?.status ?? "SUBMITTED";
  const guidance = STATUS_GUIDANCE[status] ?? STATUS_GUIDANCE.SUBMITTED;
  const missingDocs = detail?.missing_documents ?? [];
  const photos = detail?.photos ?? [];
  const documents = detail?.documents ?? [];
  const estimateItems = detail?.estimate_items ?? [];
  const estimateTotal = estimateItems.reduce((sum, item) => sum + item.amount_inr, 0);

  const milestones: MilestoneStep[] = useMemo(() => {
    const isFinal = ["FAST_TRACK_APPROVED", "APPROVED", "SETTLED", "REJECTED", "AUTO_CLOSED"].includes(status);
    const docsComplete = missingDocs.length === 0 && status !== "DOCS_PENDING";
    const filedAt = claim?.created_at ? formatIstDateTime(claim.created_at) : "Recorded";

    return [
      {
        title: "Claim submitted",
        subtitle: filedAt,
        state: "done",
      },
      {
        title: docsComplete ? "Documents received" : "Documents & photos",
        subtitle: docsComplete
          ? `${documents.length} item(s) on file`
          : `Needed: ${missingDocs.map((d) => DOC_META[d].label).join(", ")}`,
        state: docsComplete ? "done" : status === "DOCS_PENDING" || status === "SUBMITTED" ? "current" : "done",
      },
      {
        title: status === "SENIOR_REVIEW" ? "Senior specialist review" : "Under review",
        subtitle: isFinal
          ? "Assessment completed"
          : status === "CUSTOMER_CONFIRMATION_PENDING"
            ? "Awaiting your NCB confirmation"
            : "We're reviewing your claim and documents.",
        state: isFinal
          ? "done"
          : docsComplete || ["MANUAL_REVIEW", "SENIOR_REVIEW", "CUSTOMER_CONFIRMATION_PENDING"].includes(status)
            ? "current"
            : "upcoming",
      },
      {
        title: isFinal ? titleStatus(status) : "Decision update",
        subtitle: isFinal
          ? `Updated ${claim?.status_updated_at ? formatIstDateTime(claim.status_updated_at) : ""}`
          : "Approval and settlement details will be shared here.",
        state: isFinal ? "done" : "upcoming",
      },
    ];
  }, [status, missingDocs, documents.length, claim]);

  const docRowsOrder = useMemo(() => {
    const req = REQUIRED_DOCS_BY_TYPE[claim?.claim_type ?? "accident"] ?? [];
    const reqSet = new Set(req);
    return [...CHECKLIST_DOC_TYPES].sort((a, b) => (reqSet.has(a) ? 0 : 1) - (reqSet.has(b) ? 0 : 1));
  }, [claim?.claim_type]);

  const presentDocs = useMemo(() => new Set(documents.map((d) => d.doc_type)), [documents]);

  const copyRef = async () => {
    try {
      await navigator.clipboard.writeText(claimId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  const handleEstSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setEstTouched(true);
    const num = Number(estAmount);
    if (!estItem.trim() || estAmount.trim() === "" || !Number.isInteger(num) || num < 0) {
      return;
    }
    setEstBusy(true);
    const ok = await onAddEstimate(estItem.trim(), estPart, num);
    setEstBusy(false);
    if (ok) {
      setEstItem("");
      setEstAmount("");
      setEstTouched(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="navy-flow-shell">
        <header className="navy-app-header navy-header-compact">
          <div className="navy-header-top">
            <button type="button" className="navy-icon-btn" onClick={onBackHome} aria-label="Back to home">
              <ArrowLeftIcon className="icon-sm" />
            </button>
            <span className="claimdesk-logo-pill">
              <img src="/claimdesk-logo.png" alt="ClaimDesk" className="claimdesk-logo-badge-img" />
            </span>
            <span className="navy-spacer" />
          </div>
        </header>
        <main className="sheet-container tracking-container">
          <section className="sheet-surface skeleton-card" aria-busy="true" aria-label="Loading claim">
            <div className="skeleton-line skeleton-sm" />
            <div className="skeleton-line skeleton-lg" />
            <div className="skeleton-block" />
          </section>
        </main>
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="navy-flow-shell">
        <header className="navy-app-header navy-header-compact">
          <div className="navy-header-top">
            <button type="button" className="navy-icon-btn" onClick={onBackHome} aria-label="Back to home">
              <ArrowLeftIcon className="icon-sm" />
            </button>
            <span className="claimdesk-logo-pill">
              <img src="/claimdesk-logo.png" alt="ClaimDesk" className="claimdesk-logo-badge-img" />
            </span>
            <span className="navy-spacer" />
          </div>
        </header>
        <main className="sheet-container tracking-container">
          <section className="sheet-surface error-state-card" role="alert">
            <AlertIcon className="icon-lg error-state-icon" />
            <h1>Could not load claim {claimId}</h1>
            <p className="sheet-subcopy">{error}</p>
            <div className="error-state-actions">
              <button type="button" className="app-cta-btn app-cta-teal btn-inline-auto" onClick={onRetryLoad}>
                <RefreshIcon className="icon-xs" />
                <span>Try again</span>
              </button>
              <button type="button" className="btn-outline-sm" onClick={onBackHome}>
                Return home
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="navy-flow-shell">
      <header className="navy-app-header navy-header-compact">
        <div className="navy-header-top">
          <button
            type="button"
            className="navy-icon-btn"
            onClick={onBackHome}
            aria-label="Back to home"
          >
            <ArrowLeftIcon className="icon-sm" />
          </button>
          <span className="claimdesk-logo-pill">
            <img src="/claimdesk-logo.png" alt="ClaimDesk" className="claimdesk-logo-badge-img" />
          </span>
          <div className="navy-right-actions">
            <LanguageSelector language={language} variant="dark" onChange={onChangeLanguage} />
            <button
              type="button"
              className="navy-icon-btn navy-icon-outline"
              onClick={onRetryLoad}
              disabled={loading}
              aria-label="Refresh claim status"
            >
              <RefreshIcon className={`icon-xs ${loading ? "spin" : ""}`} />
            </button>
            <button
              type="button"
              className="navy-icon-btn navy-icon-outline"
              onClick={onOpenHelp}
              aria-label={t.guideTitle}
            >
              <HelpCircleIcon className="icon-xs" />
            </button>
          </div>
        </div>
      </header>

      <main className="sheet-container tracking-container">
        <div className="sheet-surface tracking-sheet">
          <div className="track-title-row">
            <div>
              <h1>{t.trackPageTitle}</h1>
              <p>
                Motor Insurance Claim{claim ? ` · ${claim.vehicle_make_model}` : ""}
              </p>
            </div>
            <button
              type="button"
              className="pill-help-btn"
              onClick={() => setShowFullDetails((v) => !v)}
            >
              {showFullDetails ? t.hideDetails : t.viewDetails}
            </button>
          </div>

          {justSubmitted && (
            <div className="confirm-strip" role="status">
              <CheckCircleIcon className="icon-sm" />
              <span>
                Claim submitted! Save your reference <strong>{claimId}</strong> for updates.
              </span>
            </div>
          )}

          {failedPhotos.length > 0 && (
            <div className="app-alert app-alert-error" role="alert">
              <AlertIcon className="icon-sm" />
              <div className="app-alert-body">
                <span>
                  {failedPhotos.length} photo(s) didn&apos;t finish uploading. Your claim is saved.
                </span>
                <button
                  type="button"
                  className="app-alert-retry"
                  disabled={uploading}
                  onClick={onRetryFailedPhotos}
                >
                  {uploading ? "Retrying…" : "Retry upload"}
                </button>
              </div>
            </div>
          )}

          {/* Navy Hero Status Card matching Screenshot 1 */}
          <section className="status-hero-card">
            <div className="status-hero-copy">
              <div className="ref-pill-row">
                <span>Claim Ref.</span>
                <button type="button" className="ref-pill-btn" onClick={copyRef}>
                  <span>{claimId}</span>
                  <small>{copied ? "Copied" : "Copy"}</small>
                </button>
              </div>
              <h2 className="status-hero-title">{guidance.headline}</h2>
              <p className="status-hero-sub">
                {claim
                  ? `${claim.vehicle_reg_no} · Policy ${claim.policy_no}`
                  : "Live claim status"}
              </p>
            </div>
            <TrackingCarClipboardIllustration />
          </section>

          {/* What happens next card */}
          <section className={`what-next-box tone-${guidance.tone}`}>
            <span className="what-next-icon" aria-hidden="true">
              i
            </span>
            <div>
              <strong>{t.whatHappensNext}</strong>
              <p>
                {guidance.nextStep({
                  missingDocs,
                  garageName: claim?.garage_name ?? null,
                  garageNetwork: claim?.garage_network ?? null,
                })}
              </p>
            </div>
          </section>

          {detail?.customer_messages && detail.customer_messages.length > 0 && (
            <section className="customer-officer-messages" aria-label="Updates from claims desk">
              <div className="officer-msg-head">
                <span className="officer-msg-badge">Claims Desk Update</span>
                <small>{formatIstDateTime(detail.customer_messages[0].created_at)}</small>
              </div>
              <ul className="officer-msg-list">
                {detail.customer_messages.slice(0, 3).map((msg) => (
                  <li key={msg.id}>
                    <p>{msg.note}</p>
                    <small>{formatIstDateTime(msg.created_at)}</small>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {missingDocs.length > 0 && (
            <button
              type="button"
              className="next-action-cta-card"
              onClick={() =>
                uploadSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              <span className="next-action-folder-icon">
                <FolderUpIcon className="icon-md" />
              </span>
              <span className="next-action-copy">
                <span className="next-action-pill">{t.nextAction}</span>
                <strong>{t.addRemainingDocs}</strong>
                <small>
                  {missingDocs.map((d) => t.docsLabels[d] ?? DOC_META[d].label).join(", ")}
                </small>
              </span>
              <ArrowRightIcon className="icon-sm next-action-arrow" />
            </button>
          )}

          {/* Expandable full claim overview */}
          {showFullDetails && claim && (
            <section className="details-drawer-card" aria-label="Claim summary details">
              <h3>Policy &amp; incident summary</h3>
              <dl className="review-rows">
                <div>
                  <dt>Policyholder</dt>
                  <dd>{claim.holder_first_name}</dd>
                </div>
                <div>
                  <dt>Vehicle</dt>
                  <dd>{claim.vehicle_make_model} ({claim.vehicle_reg_no})</dd>
                </div>
                <div>
                  <dt>Claim type</dt>
                  <dd className="capitalize">{claim.claim_type}</dd>
                </div>
                <div>
                  <dt>Incident date</dt>
                  <dd>{claim.incident_date}</dd>
                </div>
                <div>
                  <dt>Garage</dt>
                  <dd>
                    {claim.garage_name
                      ? `${claim.garage_name} (${claim.garage_network ? "Cashless network" : "Reimbursement"})`
                      : "Not chosen yet"}
                  </dd>
                </div>
                <div>
                  <dt>Policy IDV</dt>
                  <dd className="tabular">{formatInr(claim.idv_inr)}</dd>
                </div>
                <div>
                  <dt>Description</dt>
                  <dd>{claim.description}</dd>
                </div>
              </dl>
            </section>
          )}

          {actionError && (
            <div className="app-alert app-alert-error" role="alert">
              <AlertIcon className="icon-sm" />
              <div className="app-alert-body">
                <span>{actionError}</span>
              </div>
            </div>
          )}

          {actionSuccess && (
            <div className="app-alert app-alert-success" role="status">
              <CheckCircleIcon className="icon-sm" />
              <div className="app-alert-body">
                <span>{actionSuccess}</span>
              </div>
            </div>
          )}

          <div className="tracking-two-col">
            <div className="tracking-left-col">
              {/* Visual Milestone Stepper matching Screenshot 1 */}
              <section className="milestone-section">
                <div className="section-head-row">
                  <h3>Claim progress</h3>
                  <button
                    type="button"
                    className="btn-link-sm"
                    onClick={() => setShowActivityLog((v) => !v)}
                  >
                    {showActivityLog
                      ? "Hide activity log"
                      : `Activity log (${detail?.history?.length ?? 0})`}
                  </button>
                </div>

                <ol className="milestone-list">
                  {milestones.map((m, idx) => (
                    <li key={m.title} className={`milestone-item state-${m.state}`}>
                      <span className="milestone-marker" aria-hidden="true">
                        {m.state === "done" ? "✓" : ""}
                      </span>
                      {idx < milestones.length - 1 && (
                        <span className="milestone-connector" aria-hidden="true" />
                      )}
                      <div className={`milestone-body ${m.state === "current" ? "is-highlighted" : ""}`}>
                        <div className="milestone-title-row">
                          <strong>{m.title}</strong>
                          {m.state === "current" && <span className="current-pill">Current</span>}
                        </div>
                        <span>{m.subtitle}</span>
                      </div>
                    </li>
                  ))}
                </ol>

                {showActivityLog && detail?.history && (
                  <div className="activity-log-box">
                    {detail.history.map((h, i) => (
                      <div className="activity-row" key={`${h.changed_at}-${i}`}>
                        <div>
                          <strong>{titleStatus(h.to_status)}</strong>
                          <span>{h.note || "Status updated"}</span>
                        </div>
                        <time>{formatIstDateTime(h.changed_at)}</time>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="tracking-right-col">
              {/* Damage photos card */}
              <section ref={uploadSectionRef} id="section-photos" className="evidence-card">
                <div className="evidence-card-head">
                  <strong>Damage photos ({photos.length})</strong>
                  {missingDocs.includes("PHOTOS") && (
                    <span className="status-tag tag-warn">Needed</span>
                  )}
                </div>

                {photos.length > 0 && (
                  <div className="photo-strip-grid">
                    {photos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="thumb-tile thumb-zoom-btn"
                        aria-label={`View ${p.file_name}`}
                        onClick={() =>
                          setLightboxPhoto({
                            src: p.url,
                            caption: `${p.file_name} · ${formatIstDateTime(p.uploaded_at)}`,
                          })
                        }
                      >
                        <img src={p.url} alt={`Vehicle damage ${p.file_name}`} />
                      </button>
                    ))}
                  </div>
                )}

                <div className="dual-capture-row">
                  <button
                    type="button"
                    className="btn-capture-navy"
                    disabled={uploading}
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    <CameraIcon className="icon-sm" />
                    <span>Take photo</span>
                  </button>
                  <button
                    type="button"
                    className="btn-gallery-soft"
                    disabled={uploading}
                    onClick={() => galleryInputRef.current?.click()}
                  >
                    <GalleryIcon className="icon-sm" />
                    <span>Gallery</span>
                  </button>
                </div>

                <input
                  ref={cameraInputRef}
                  className="sr-only-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    onUploadPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={galleryInputRef}
                  className="sr-only-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => {
                    onUploadPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />

                {uploading && (
                  <div className="upload-progress-wrap" aria-live="polite">
                    <div className="upload-progress-meta">
                      <span>Uploading photos…</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <progress value={uploadProgress} max={100} aria-label="Photo upload progress" />
                  </div>
                )}
              </section>

              {/* Checklist card matching Screenshot 2 */}
              <section id="section-docs" className="checklist-card">
                <div className="checklist-card-head">
                  <h2>Claim documents checklist</h2>
                  <p>Tap any missing item to mark it as provided.</p>
                </div>
                <div className="checklist-rows">
                  {docRowsOrder.map((docType) => {
                    const added = presentDocs.has(docType);
                    const isSaving = docBusy === docType;
                    return (
                      <button
                        key={docType}
                        type="button"
                        className="checklist-row-btn"
                        disabled={added || docBusy !== null}
                        onClick={async () => {
                          setDocBusy(docType);
                          await onAddDocument(docType);
                          setDocBusy(null);
                        }}
                      >
                        <span className="checklist-icon-box">
                          <DocRowIcon docType={docType} />
                        </span>
                        <span className="checklist-row-label">
                          <strong>{DOC_META[docType].label}</strong>
                          {!added && missingDocs.includes(docType) && (
                            <small className="text-warn">Required — tap to mark provided</small>
                          )}
                        </span>
                        <span className={`checklist-status ${added ? "is-added" : ""}`}>
                          <span className="status-circle" aria-hidden="true">
                            {added ? "✓" : ""}
                          </span>
                          <span>{isSaving ? "Saving…" : added ? "Added" : "Not added"}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Repair estimate card */}
              <section id="section-estimate" className="checklist-card">
                <div className="evidence-card-head">
                  <strong>Repair estimate</strong>
                  {estimateItems.length > 0 && (
                    <strong className="tabular">{formatInr(estimateTotal)}</strong>
                  )}
                </div>

                {estimateItems.length > 0 ? (
                  <ul className="est-list">
                    {estimateItems.map((item) => (
                      <li key={item.id}>
                        <div>
                          <strong>{item.item}</strong>
                          <small>{item.part_type}</small>
                        </div>
                        <span className="tabular">{formatInr(item.amount_inr)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sheet-subcopy">No repair estimate lines added yet.</p>
                )}

                <form className="est-add-form" onSubmit={handleEstSubmit} noValidate>
                  <div className="app-field field-tight">
                    <label htmlFor="follow-est-item">Add estimate item</label>
                    <input
                      id="follow-est-item"
                      type="text"
                      value={estItem}
                      placeholder="e.g. Front bumper"
                      onChange={(e) => setEstItem(e.target.value)}
                      aria-invalid={estTouched && !estItem.trim()}
                    />
                  </div>
                  <div className="est-add-pair">
                    <div className="app-field field-tight">
                      <label htmlFor="follow-est-part">Material</label>
                      <select
                        id="follow-est-part"
                        value={estPart}
                        onChange={(e) => setEstPart(e.target.value as PartType)}
                      >
                        {PART_TYPE_OPTIONS.map((pt) => (
                          <option key={pt.value} value={pt.value}>
                            {pt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="app-field field-tight">
                      <label htmlFor="follow-est-amt">Amount (₹)</label>
                      <input
                        id="follow-est-amt"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={estAmount}
                        placeholder="0"
                        onChange={(e) => setEstAmount(e.target.value)}
                        aria-invalid={estTouched && (estAmount.trim() === "" || Number(estAmount) < 0)}
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-outline-full" disabled={estBusy}>
                    {estBusy ? "Adding line…" : "+ Add estimate line"}
                  </button>
                </form>
              </section>
            </div>
          </div>

          <div className="sticky-bottom-bar tracking-bottom-bar">
            <button
              type="button"
              className="app-cta-btn app-cta-navy"
              onClick={() => setShowFullDetails((v) => !v)}
            >
              {showFullDetails ? "Hide claim details" : "View details"}
            </button>
          </div>
        </div>
      </main>
      <PhotoLightbox
        src={lightboxPhoto?.src ?? null}
        caption={lightboxPhoto?.caption}
        onClose={() => setLightboxPhoto(null)}
      />
    </div>
  );
}
