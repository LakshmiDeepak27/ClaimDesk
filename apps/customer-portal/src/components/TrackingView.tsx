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
import { SelectDropdown } from "./SelectDropdown";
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
  onUploadDocFile: (doc: DocType, file: File) => Promise<void>;
  onNcbDecision: (decision: "proceed" | "withdraw") => Promise<void>;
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
  onUploadDocFile,
  onNcbDecision,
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
  const [showItemizedPayout, setShowItemizedPayout] = useState(false);
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [estItem, setEstItem] = useState("");
  const [estPart, setEstPart] = useState<PartType>("metal");
  const [estAmount, setEstAmount] = useState("");
  const [estBusy, setEstBusy] = useState(false);
  const [estTouched, setEstTouched] = useState(false);
  const [ncbBusy, setNcbBusy] = useState<"proceed" | "withdraw" | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ src: string; caption: string } | null>(null);

  const claim = detail?.claim;
  const status = claim?.status ?? "SUBMITTED";
  const guidance = STATUS_GUIDANCE[status] ?? STATUS_GUIDANCE.SUBMITTED;
  const missingDocs = detail?.missing_documents ?? [];
  const photos = detail?.photos ?? [];
  const documents = detail?.documents ?? [];
  const flaggedDocs = documents.filter((d) =>
    ["needs_reupload", "unclear", "duplicate", "irrelevant"].includes(d.validation_status ?? ""),
  );
  const flaggedPhotosCount = photos.filter((p) =>
    ["needs_reupload", "unclear", "duplicate", "irrelevant"].includes(p.validation_status ?? ""),
  ).length;
  const estimateItems = detail?.estimate_items ?? [];
  const estimateTotal = estimateItems.reduce((sum, item) => sum + item.amount_inr, 0);
  const payout = detail?.payout_summary;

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

          {status === "CUSTOMER_CONFIRMATION_PENDING" && payout && (
            <section className="ncb-decision-card" aria-label="No-Claim Bonus confirmation">
              <div className="ncb-decision-head">
                <span className="next-action-pill">Your choice needed</span>
                <strong>Should you continue or keep your No-Claim Bonus?</strong>
              </div>
              <div className="ncb-compare-grid">
                <div>
                  <small>Estimated claim payout</small>
                  <strong className="tabular">{formatInr(payout.estimated_payable_inr)}</strong>
                </div>
                <div>
                  <small>Renewal NCB discount lost</small>
                  <strong className="tabular">{formatInr(payout.ncb_at_stake_inr)}</strong>
                </div>
                <div>
                  <small>Net financial difference</small>
                  <strong className="tabular is-diff">
                    {formatInr(Math.max(0, payout.ncb_at_stake_inr - payout.estimated_payable_inr))} higher bonus
                  </strong>
                </div>
              </div>
              <p className="ncb-decision-copy">
                Your estimated insurance payout ({formatInr(payout.estimated_payable_inr)}) is lower than the No-Claim Bonus discount
                at stake on your next policy renewal ({formatInr(payout.ncb_at_stake_inr)}). Choose whether to continue processing
                this claim or withdraw and keep your renewal bonus intact.
              </p>
              <div className="ncb-decision-actions">
                <button
                  type="button"
                  className="btn-ncb-choice"
                  disabled={ncbBusy !== null}
                  onClick={async () => {
                    setNcbBusy("proceed");
                    await onNcbDecision("proceed");
                    setNcbBusy(null);
                  }}
                >
                  {ncbBusy === "proceed" ? "Submitting…" : "Continue with claim"}
                </button>
                <button
                  type="button"
                  className="btn-ncb-choice"
                  disabled={ncbBusy !== null}
                  onClick={async () => {
                    setNcbBusy("withdraw");
                    await onNcbDecision("withdraw");
                    setNcbBusy(null);
                  }}
                >
                  {ncbBusy === "withdraw" ? "Closing…" : "Withdraw claim"}
                </button>
              </div>
            </section>
          )}

          {(missingDocs.length > 0 || flaggedDocs.length > 0 || flaggedPhotosCount > 0) && (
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
                <strong>
                  {flaggedDocs.length > 0 || flaggedPhotosCount > 0
                    ? "Re-upload requested evidence"
                    : t.addRemainingDocs}
                </strong>
                <small>
                  {[
                    ...missingDocs.map((d) => t.docsLabels[d] ?? DOC_META[d].label),
                    ...flaggedDocs.map((d) => `${DOC_META[d.doc_type].label} (re-upload)`),
                    ...(flaggedPhotosCount > 0 ? ["Damage photos (re-upload)"] : []),
                  ].join(", ")}
                </small>
              </span>
              <ArrowRightIcon className="icon-sm next-action-arrow" />
            </button>
          )}

          {payout && claim && (claim.claim_type === "theft" || estimateItems.length > 0 || payout.estimated_payable_inr > 0) && (() => {
            const grossTotal = payout.gross_estimate_inr ?? estimateTotal;
            const depTotal = payout.depreciation_total_inr ?? payout.breakdown.reduce((s, b) => s + b.depreciation_inr, 0);
            const customerShare = Math.max(0, grossTotal - payout.estimated_payable_inr);
            const isTheft = claim.claim_type === "theft";
            const insurerPct = isTheft
              ? claim.idv_inr > 0 ? Math.min(100, Math.round((payout.estimated_payable_inr / claim.idv_inr) * 100)) : 100
              : grossTotal > 0 ? Math.min(100, Math.round((payout.estimated_payable_inr / grossTotal) * 100)) : 0;

            return (
              <section className="payout-summary-card" aria-label="Your estimated payout">
                <div className="payout-head">
                  <div>
                    <span className="payout-kicker">Your estimated payout</span>
                    <strong className="payout-big tabular">{formatInr(payout.estimated_payable_inr)}</strong>
                  </div>
                  <span className={`payout-dep-badge ${payout.zero_dep_applied ? "is-zero" : ""}`}>
                    {payout.zero_dep_applied ? "Zero-Dep Applied" : "Standard Depreciation"}
                  </span>
                </div>

                {!isTheft && grossTotal > 0 && (
                  <div className="payout-bar-wrap" aria-hidden="true">
                    <div className="payout-bar-track">
                      <div className="payout-bar-fill" style={{ width: `${insurerPct}%` }} />
                    </div>
                    <div className="payout-bar-labels">
                      <span>Insurance share ({insurerPct}%)</span>
                      <span>Your share ({100 - insurerPct}%)</span>
                    </div>
                  </div>
                )}

                {isTheft ? (
                  <dl className="payout-rows-dl">
                    <div>
                      <dt>Insured Declared Value (IDV)</dt>
                      <dd className="tabular">{formatInr(claim.idv_inr)}</dd>
                    </div>
                    <div>
                      <dt>Compulsory deductible</dt>
                      <dd className="tabular">−{formatInr(payout.deductible_inr)}</dd>
                    </div>
                    <div className="is-emphasis">
                      <dt>Estimated insurance settlement</dt>
                      <dd className="tabular">{formatInr(payout.estimated_payable_inr)}</dd>
                    </div>
                  </dl>
                ) : (
                  <dl className="payout-rows-dl">
                    <div>
                      <dt>Total repair estimate</dt>
                      <dd className="tabular">{formatInr(grossTotal)}</dd>
                    </div>
                    <div>
                      <dt>Depreciation deduction</dt>
                      <dd className="tabular">−{formatInr(depTotal)}</dd>
                    </div>
                    <div>
                      <dt>Compulsory deductible</dt>
                      <dd className="tabular">−{formatInr(payout.deductible_inr)}</dd>
                    </div>
                    <div className="is-emphasis">
                      <dt>Estimated insurance contribution</dt>
                      <dd className="tabular">{formatInr(payout.estimated_payable_inr)}</dd>
                    </div>
                    <div>
                      <dt>Remaining customer repair cost</dt>
                      <dd className="tabular">{formatInr(customerShare)}</dd>
                    </div>
                  </dl>
                )}

                <p className="payout-zero-dep-note">
                  {claim.zero_dep_addon
                    ? payout.zero_dep_applied
                      ? "Your Zero-Depreciation add-on covered standard part depreciation on this claim (up to 2 approved claims per policy year)."
                      : `Your policy includes Zero-Dep, but ${payout.prior_approved_claims ?? 2} approved claims already used this policy year's limit, so standard part depreciation applies.`
                    : "Standard age and part-type depreciation applies because this policy does not include a Zero-Depreciation add-on."}
                </p>

                {payout.breakdown.length > 0 && !isTheft && (
                  <div className="payout-expand-wrap">
                    <button
                      type="button"
                      className="btn-link-sm"
                      onClick={() => setShowItemizedPayout((v) => !v)}
                    >
                      {showItemizedPayout ? "Hide itemized calculation" : `Show itemized calculation (${payout.breakdown.length})`}
                    </button>
                    {showItemizedPayout && (
                      <ul className="payout-lines">
                        {payout.breakdown.map((b, i) => (
                          <li key={`${b.item}-${i}`}>
                            <span>
                              {b.item} <small>({b.part_type}, {Math.round(b.depreciation_rate * 100)}% dep.)</small>
                            </span>
                            <span className="tabular">
                              {formatInr(b.net_inr)}
                              {b.depreciation_inr > 0 && (
                                <small className="payout-dep-sub"> −{formatInr(b.depreciation_inr)}</small>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <p className="payout-disclaimer">
                  Estimated figure based on your policy terms and currently submitted estimate—final payable amount is subject to inspection and verification.
                </p>
              </section>
            );
          })()}

          {detail?.notifications && detail.notifications.length > 0 && (
            <section className="customer-notifications-card" aria-label="Notifications sent">
              <div className="section-head-row">
                <strong>Claim notifications ({detail.notifications.length})</strong>
              </div>
              <ul className="customer-notif-list">
                {detail.notifications.slice(0, 5).map((n) => (
                  <li key={n.id}>
                    <div className="notif-top-line">
                      <span className="notif-code-tag">{n.template.replaceAll("_", " ")}</span>
                      <time>{formatIstDateTime(n.created_at)}</time>
                    </div>
                    <p>{n.payload?.detail ?? "Status update sent to your registered contact."}</p>
                  </li>
                ))}
              </ul>
            </section>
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

              {/* Checklist & actual document upload */}
              <section id="section-docs" className="checklist-card">
                <div className="checklist-card-head">
                  <h2>Claim documents</h2>
                  <p>Upload PDF or photo files for required documents. Newly uploaded files wait for officer review.</p>
                </div>
                <div className="checklist-rows">
                  {docRowsOrder.map((docType) => {
                    const docRec = documents.find((d) => d.doc_type === docType);
                    const added = Boolean(docRec);
                    const hasFile = Boolean(docRec?.has_file);
                    const valStatus = docRec?.validation_status ?? "pending";
                    const needsAttention = ["needs_reupload", "unclear", "duplicate", "irrelevant"].includes(valStatus);
                    const isVerified = valStatus === "valid";
                    const isSaving = docBusy === docType;

                    let statusLabel = "Not uploaded";
                    let statusClass = "";
                    if (needsAttention) {
                      statusLabel = "Re-upload requested";
                      statusClass = "is-warn";
                    } else if (hasFile && isVerified) {
                      statusLabel = "Verified";
                      statusClass = "is-added";
                    } else if (hasFile) {
                      statusLabel = "Awaiting officer review";
                      statusClass = "is-review";
                    } else if (added) {
                      statusLabel = "Declared — attach file";
                      statusClass = "is-added";
                    }

                    return (
                      <div key={docType} className="checklist-row-upload">
                        <div className="checklist-row-btn checklist-row-static">
                          <span className="checklist-icon-box">
                            <DocRowIcon docType={docType} />
                          </span>
                          <span className="checklist-row-label">
                            <strong>{DOC_META[docType].label}</strong>
                            {hasFile && docRec?.file_name && (
                              <small className="doc-file-attached-meta">
                                {docRec.file_name}
                                {docRec.uploaded_at ? ` · ${formatIstDateTime(docRec.uploaded_at)}` : ""}
                              </small>
                            )}
                            {!added && missingDocs.includes(docType) && (
                              <small className="text-warn">Required — upload PDF or photo</small>
                            )}
                            {needsAttention && (
                              <small className="text-warn">Officer requested a clearer file</small>
                            )}
                          </span>
                          <span className={`checklist-status ${statusClass}`}>
                            <span className="status-circle" aria-hidden="true">
                              {isVerified ? "✓" : hasFile || added ? "•" : ""}
                            </span>
                            <span>{isSaving ? "Uploading…" : statusLabel}</span>
                          </span>
                        </div>
                        <div className="doc-upload-bar">
                          <label className="doc-file-trigger">
                            <input
                              type="file"
                              className="sr-only-input"
                              accept=".pdf,image/jpeg,image/png,image/webp"
                              disabled={docBusy !== null}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                setDocBusy(docType);
                                await onUploadDocFile(docType, file);
                                setDocBusy(null);
                              }}
                            />
                            <span>
                              {isSaving
                                ? "Uploading…"
                                : needsAttention
                                  ? "Upload new file"
                                  : hasFile
                                    ? "Replace file"
                                    : "Upload PDF / Photo"}
                            </span>
                          </label>
                          {!added && (
                            <button
                              type="button"
                              className="doc-file-clear"
                              disabled={docBusy !== null}
                              onClick={async () => {
                                setDocBusy(docType);
                                await onAddDocument(docType);
                                setDocBusy(null);
                              }}
                            >
                              Mark provided
                            </button>
                          )}
                        </div>
                      </div>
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
                      <SelectDropdown
                        id="follow-est-part"
                        ariaLabel="Material"
                        value={estPart}
                        variant="field"
                        options={PART_TYPE_OPTIONS}
                        onChange={(nextPart) => setEstPart(nextPart as PartType)}
                      />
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
