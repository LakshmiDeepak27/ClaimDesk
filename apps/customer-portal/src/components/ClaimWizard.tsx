import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  CAUSE_OPTIONS,
  CHECKLIST_DOC_TYPES,
  CLAIM_TYPE_OPTIONS,
  COMMON_ESTIMATE_PRESETS,
  PART_TYPE_OPTIONS,
  REQUIRED_DOCS_BY_TYPE,
  formatInr,
  formatReadableDate,
  shiftIsoDate,
  todayIsoLocal,
} from "../constants";
import { DICTIONARIES } from "../i18n";
import {
  AccidentIncidentLogo,
  AlertIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  CameraIcon,
  CheckCircleIcon,
  CloseIcon,
  DocIcon,
  FloodIncidentLogo,
  GalleryIcon,
  GlassIncidentLogo,
  HelpCircleIcon,
  IdCardIcon,
  KeyIcon,
  SearchIcon,
  ShieldIcon,
  TheftIncidentLogo,
  WrenchIcon,
} from "../icons";
import { MiniHeaderCarIllustration, UploadPhotosSpotIllustration } from "../illustrations";
import type {
  ClaimType,
  Declarations,
  DocType,
  EstimateLineInput,
  Garage,
  LanguageCode,
  PartType,
  PendingPhoto,
  Policy,
} from "../types";
import { CarDamageSelector, DAMAGE_ZONES } from "./CarDamageSelector";
import { LanguageSelector } from "./LanguageSelector";
import { PhotoLightbox } from "./PhotoLightbox";
import { VoiceTranscriptInput } from "./VoiceTranscriptInput";

interface ClaimWizardProps {
  step: number;
  language: LanguageCode;
  speechLanguage: LanguageCode;
  transcriptConfirmed: boolean;
  usedVoiceInput: boolean;
  policy: Policy;
  garages: Garage[];
  garagesLoading: boolean;
  garagesError: string;
  claimType: ClaimType;
  incidentDate: string;
  description: string;
  damagedAreas: string[];
  garageId: string;
  cause: string;
  declarations: Declarations;
  docs: DocType[];
  pendingDocFiles: Partial<Record<DocType, File>>;
  photos: PendingPhoto[];
  estimate: EstimateLineInput[];
  error: string;
  busy: boolean;
  uploadProgress: number;
  onChangeLanguage: (lang: LanguageCode) => void;
  onChangeSpeechLanguage: (lang: LanguageCode) => void;
  onChangeTranscriptConfirmed: (confirmed: boolean) => void;
  onVoiceUsed: () => void;
  onStepChange: (nextStep: number) => void;
  onSelectClaimType: (type: ClaimType) => void;
  onChangeIncidentDate: (v: string) => void;
  onChangeDescription: (v: string) => void;
  onToggleDamagedArea: (zoneId: string) => void;
  onClearDamagedAreas: () => void;
  onChangeGarageId: (id: string) => void;
  onRetryGarages: () => void;
  onChangeCause: (cause: string) => void;
  onChangeDeclaration: (key: keyof Declarations, value: boolean) => void;
  onToggleDoc: (doc: DocType) => void;
  onAttachDocFile: (doc: DocType, file: File) => void;
  onClearDocFile: (doc: DocType) => void;
  onAddPhotos: (files: FileList | null) => void;
  onRemovePhoto: (id: string) => void;
  onAddEstimateLine: () => void;
  onUpdateEstimateLine: (id: string, patch: Partial<EstimateLineInput>) => void;
  onRemoveEstimateLine: (id: string) => void;
  onSubmit: () => void;
  onExitToVerify: () => void;
  onOpenHelp: (topic: "general" | "incident-types") => void;
}

function IncidentLogo({ type }: { type: ClaimType }) {
  if (type === "glass") return <GlassIncidentLogo />;
  if (type === "flood") return <FloodIncidentLogo />;
  if (type === "theft") return <TheftIncidentLogo />;
  return <AccidentIncidentLogo />;
}

function DocChecklistIcon({ docType }: { docType: DocType }) {
  if (docType === "DRIVING_LICENCE") return <IdCardIcon className="icon-sm" />;
  if (docType === "REPAIR_ESTIMATE") return <WrenchIcon className="icon-sm" />;
  if (docType === "PHOTOS") return <GalleryIcon className="icon-sm" />;
  if (docType === "BOTH_KEYS") return <KeyIcon className="icon-sm" />;
  return <DocIcon className="icon-sm" />;
}

export function ClaimWizard(props: ClaimWizardProps) {
  const {
    step,
    language,
    speechLanguage,
    transcriptConfirmed,
    usedVoiceInput,
    policy,
    garages,
    garagesLoading,
    garagesError,
    claimType,
    incidentDate,
    description,
    damagedAreas,
    garageId,
    cause,
    declarations,
    docs,
    pendingDocFiles,
    photos,
    estimate,
    error,
    busy,
    uploadProgress,
    onChangeLanguage,
    onChangeSpeechLanguage,
    onChangeTranscriptConfirmed,
    onVoiceUsed,
    onStepChange,
    onSelectClaimType,
    onChangeIncidentDate,
    onChangeDescription,
    onToggleDamagedArea,
    onClearDamagedAreas,
    onChangeGarageId,
    onRetryGarages,
    onChangeCause,
    onChangeDeclaration,
    onToggleDoc,
    onAttachDocFile,
    onClearDocFile,
    onAddPhotos,
    onRemovePhoto,
    onAddEstimateLine,
    onUpdateEstimateLine,
    onRemoveEstimateLine,
    onSubmit,
    onExitToVerify,
    onOpenHelp,
  } = props;

  const t = DICTIONARIES[language];

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [garageQuery, setGarageQuery] = useState("");
  const [cashlessOnly, setCashlessOnly] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ src: string; caption: string } | null>(null);

  const today = todayIsoLocal();
  const yesterday = shiftIsoDate(today, -1);

  const sortedGarages = useMemo(() => {
    const cityLower = policy.city.trim().toLowerCase();
    const q = garageQuery.trim().toLowerCase();
    return [...garages]
      .filter((g) => {
        if (cashlessOnly && !g.network) return false;
        if (!q) return true;
        return g.name.toLowerCase().includes(q) || g.city.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const aCity = a.city.toLowerCase() === cityLower ? 0 : 1;
        const bCity = b.city.toLowerCase() === cityLower ? 0 : 1;
        if (aCity !== bCity) return aCity - bCity;
        if (a.network !== b.network) return a.network ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [garages, policy.city, garageQuery, cashlessOnly]);

  const selectedGarage = garages.find((g) => g.garage_id === garageId) ?? null;
  const requiredForType = REQUIRED_DOCS_BY_TYPE[claimType] ?? [];

  const checklistOrder = useMemo(() => {
    const reqSet = new Set(requiredForType);
    return [...CHECKLIST_DOC_TYPES].sort((a, b) => {
      const aReq = reqSet.has(a) ? 0 : 1;
      const bReq = reqSet.has(b) ? 0 : 1;
      return aReq - bReq;
    });
  }, [requiredForType]);

  const validEstimateLines = estimate.filter(
    (line) => line.item.trim().length > 0 && line.amount_inr.trim().length > 0,
  );
  const estimateTotal = validEstimateLines.reduce(
    (sum, line) => sum + (Number(line.amount_inr) || 0),
    0,
  );

  const missingAtReview = useMemo(() => {
    const present = new Set<DocType>(docs);
    if (photos.length > 0) present.add("PHOTOS");
    return requiredForType.filter((d) => !present.has(d));
  }, [docs, photos.length, requiredForType]);

  const selectedClaimTypeMeta =
    CLAIM_TYPE_OPTIONS.find((opt) => opt.value === claimType) ?? CLAIM_TYPE_OPTIONS[0];

  const handlePrimarySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step < 6) {
      onStepChange(step + 1);
    } else {
      onSubmit();
    }
  };

  const handleHeaderBack = () => {
    if (busy) return;
    if (step > 1) {
      onStepChange(step - 1);
    } else {
      onExitToVerify();
    }
  };

  return (
    <div className="navy-flow-shell">
      <header className="navy-app-header">
        <div className="navy-header-top">
          <button
            type="button"
            className="navy-icon-btn"
            onClick={handleHeaderBack}
            aria-label={step > 1 ? "Previous step" : "Change policy"}
          >
            <ArrowLeftIcon className="icon-sm" />
          </button>
          <div className="navy-brand-block">
            <span className="claimdesk-logo-pill">
              <img src="/claimdesk-logo.png" alt="ClaimDesk" className="claimdesk-logo-badge-img" />
            </span>
          </div>
          <div className="navy-right-actions">
            <LanguageSelector language={language} variant="dark" onChange={onChangeLanguage} />
            <button
              type="button"
              className="navy-icon-btn navy-icon-outline"
              onClick={() => onOpenHelp("general")}
              aria-label={t.guideTitle}
            >
              <HelpCircleIcon className="icon-sm" />
            </button>
          </div>
        </div>

        <div className="navy-header-accent">
          <div className="navy-policy-chip">
            <span>{policy.vehicle_make_model}</span>
            <small>{policy.vehicle_reg_no}</small>
          </div>
          <MiniHeaderCarIllustration />
        </div>
      </header>

      <main className="sheet-container wizard-container">
        <div className="wizard-app-grid">
          <form className="sheet-surface wizard-sheet" onSubmit={handlePrimarySubmit} noValidate>
            <div className="stepper-band" aria-label="Claim filing progress">
              <div className="stepper-top-label">
                <span>{t.fileClaimTitle}</span>
                <span className="stepper-step-name">
                  {t.stepOf(step, t.steps.length, t.steps[step - 1])}
                </span>
              </div>
              <div className="dot-stepper" role="tablist" aria-label="Claim steps">
                {t.steps.map((label, idx) => {
                  const num = idx + 1;
                  const isDone = num < step;
                  const isCurrent = num === step;
                  return (
                    <div className="dot-step-item" key={label}>
                      <button
                        type="button"
                        className={`dot-node ${isDone ? "is-done" : ""} ${isCurrent ? "is-current" : ""}`}
                        disabled={!isDone || busy}
                        onClick={() => isDone && !busy && onStepChange(num)}
                        aria-label={`Step ${num}: ${label}`}
                        aria-current={isCurrent ? "step" : undefined}
                      >
                        {isDone ? "✓" : num}
                      </button>
                      {idx < t.steps.length - 1 && (
                        <span className={`dot-line ${isDone ? "is-done" : ""}`} aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {step === 1 && (
              <div className="step-panel">
                <div className="panel-heading">
                  <h1>{t.incidentHeading}</h1>
                  <p>{t.incidentSub}</p>
                </div>

                <div className="field-section">
                  <div className="section-label-row">
                    <span className="field-title">{t.typeOfIncident}</span>
                    <button
                      type="button"
                      className="pill-help-btn"
                      onClick={() => onOpenHelp("incident-types")}
                    >
                      <HelpCircleIcon className="icon-xs" />
                      <span>{t.whatToChoose}</span>
                    </button>
                  </div>

                  <div className="incident-tile-grid" role="radiogroup" aria-label={t.typeOfIncident}>
                    {CLAIM_TYPE_OPTIONS.map((opt) => {
                      const active = claimType === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`incident-tile ${active ? "is-selected" : ""}`}
                          onClick={() => onSelectClaimType(opt.value)}
                        >
                          {active && (
                            <span className="tile-check-badge" aria-hidden="true">
                              ✓
                            </span>
                          )}
                          <span className="tile-icon-wrap">
                            <IncidentLogo type={opt.value} />
                          </span>
                          <span className="tile-title">{t.incidentTypes[opt.value].label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="app-field">
                  <div className="section-label-row">
                    <label htmlFor="incident-date">{t.incidentDateLabel}</label>
                    <div className="date-quick-pills">
                      <button
                        type="button"
                        className={`quick-pill ${incidentDate === today ? "is-active" : ""}`}
                        onClick={() => onChangeIncidentDate(today)}
                      >
                        {t.today}
                      </button>
                      <button
                        type="button"
                        className={`quick-pill ${incidentDate === yesterday ? "is-active" : ""}`}
                        onClick={() => onChangeIncidentDate(yesterday)}
                      >
                        {t.yesterday}
                      </button>
                    </div>
                  </div>
                  <div className="input-icon-wrap">
                    <CalendarIcon className="input-lead-icon" />
                    <input
                      id="incident-date"
                      type="date"
                      max={today}
                      value={incidentDate}
                      onChange={(e) => onChangeIncidentDate(e.target.value)}
                    />
                  </div>
                  {incidentDate && (
                    <span className="app-hint">{formatReadableDate(incidentDate)}</span>
                  )}
                </div>

                {claimType !== "theft" && (
                  <CarDamageSelector
                    vehicleMakeModel={policy.vehicle_make_model}
                    selectedZones={damagedAreas}
                    onToggleZone={onToggleDamagedArea}
                    onClearAll={onClearDamagedAreas}
                  />
                )}

                <div className="app-field">
                  <label htmlFor="incident-description">{t.describeLabel}</label>
                  <VoiceTranscriptInput
                    id="incident-description"
                    uiLanguage={language}
                    speechLanguage={speechLanguage}
                    t={t}
                    value={description}
                    confirmed={transcriptConfirmed}
                    usedVoiceInput={usedVoiceInput}
                    placeholder={selectedClaimTypeMeta.placeholder}
                    onChangeSpeechLanguage={onChangeSpeechLanguage}
                    onChangeConfirmed={onChangeTranscriptConfirmed}
                    onVoiceUsed={onVoiceUsed}
                    onChange={onChangeDescription}
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="step-panel">
                <div className="panel-heading">
                  <h1>{t.garageHeading}</h1>
                  <p>{t.garageSub}</p>
                </div>

                {garagesLoading ? (
                  <div className="loading-box" aria-busy="true">
                    Loading…
                  </div>
                ) : garagesError ? (
                  <div className="app-alert app-alert-error" role="alert">
                    <AlertIcon className="icon-sm" />
                    <div className="app-alert-body">
                      <span>{garagesError}</span>
                      <button type="button" className="app-alert-retry" onClick={onRetryGarages}>
                        Retry
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="garage-filter-row">
                      <div className="input-icon-wrap garage-search-box">
                        <SearchIcon className="input-lead-icon" />
                        <input
                          type="text"
                          aria-label={t.garageSearchPlaceholder}
                          value={garageQuery}
                          onChange={(e) => setGarageQuery(e.target.value)}
                          placeholder={t.garageSearchPlaceholder}
                        />
                      </div>
                      <button
                        type="button"
                        className={`quick-pill cashless-toggle ${cashlessOnly ? "is-active" : ""}`}
                        aria-pressed={cashlessOnly}
                        onClick={() => setCashlessOnly((v) => !v)}
                      >
                        {t.cashlessOnly}
                      </button>
                    </div>

                    <div className="garage-card-list" role="radiogroup" aria-label={t.garageHeading}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={garageId === "UNDECIDED"}
                        className={`app-select-card ${garageId === "UNDECIDED" ? "is-selected" : ""}`}
                        onClick={() => onChangeGarageId("UNDECIDED")}
                      >
                        <div className="select-card-copy">
                          <strong>{t.garageUndecided}</strong>
                          <span>{t.garageUndecidedSub}</span>
                        </div>
                        <span className="status-tag tag-muted">{t.decideLater}</span>
                      </button>

                      {sortedGarages.map((g) => {
                        const active = garageId === g.garage_id;
                        const nearUser = g.city.toLowerCase() === policy.city.trim().toLowerCase();
                        return (
                          <button
                            key={g.garage_id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`app-select-card ${active ? "is-selected" : ""}`}
                            onClick={() => onChangeGarageId(g.garage_id)}
                          >
                            <div className="select-card-copy">
                              <strong>{g.name}</strong>
                              <span>
                                {g.city}
                                {nearUser ? ` · ${policy.city}` : ""}
                              </span>
                            </div>
                            <span className={`status-tag ${g.network ? "tag-teal" : "tag-muted"}`}>
                              {g.network ? t.cashless : t.reimburse}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="step-panel">
                <div className="panel-heading">
                  <h1>{t.declHeading}</h1>
                  <p>{t.declSub}</p>
                </div>

                <div className="app-field">
                  <label htmlFor="claim-cause">{t.causeLabel}</label>
                  <select
                    id="claim-cause"
                    value={cause}
                    onChange={(e) => onChangeCause(e.target.value)}
                  >
                    {CAUSE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="decl-stack">
                  <div className="decl-box">
                    <div className="decl-label">
                      <strong id="q-licence">{t.qLicence}</strong>
                      <span>{t.qLicenceSub}</span>
                    </div>
                    <div className="seg-pair" role="radiogroup" aria-labelledby="q-licence">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={declarations.driver_had_valid_licence}
                        className={`seg-option ${declarations.driver_had_valid_licence ? "is-active-teal" : ""}`}
                        onClick={() => onChangeDeclaration("driver_had_valid_licence", true)}
                      >
                        {t.yes}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!declarations.driver_had_valid_licence}
                        className={`seg-option ${!declarations.driver_had_valid_licence ? "is-active-navy" : ""}`}
                        onClick={() => onChangeDeclaration("driver_had_valid_licence", false)}
                      >
                        {t.no}
                      </button>
                    </div>
                  </div>

                  <div className="decl-box">
                    <div className="decl-label">
                      <strong id="q-alcohol">{t.qAlcohol}</strong>
                      <span>{t.qAlcoholSub}</span>
                    </div>
                    <div className="seg-pair" role="radiogroup" aria-labelledby="q-alcohol">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!declarations.alcohol_involved}
                        className={`seg-option ${!declarations.alcohol_involved ? "is-active-teal" : ""}`}
                        onClick={() => onChangeDeclaration("alcohol_involved", false)}
                      >
                        {t.no}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={declarations.alcohol_involved}
                        className={`seg-option ${declarations.alcohol_involved ? "is-active-navy" : ""}`}
                        onClick={() => onChangeDeclaration("alcohol_involved", true)}
                      >
                        {t.yes}
                      </button>
                    </div>
                  </div>

                  <div className="decl-box">
                    <div className="decl-label">
                      <strong id="q-commercial">{t.qCommercial}</strong>
                      <span>{t.qCommercialSub}</span>
                    </div>
                    <div className="seg-pair" role="radiogroup" aria-labelledby="q-commercial">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!declarations.commercial_use}
                        className={`seg-option ${!declarations.commercial_use ? "is-active-teal" : ""}`}
                        onClick={() => onChangeDeclaration("commercial_use", false)}
                      >
                        {t.no}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={declarations.commercial_use}
                        className={`seg-option ${declarations.commercial_use ? "is-active-navy" : ""}`}
                        onClick={() => onChangeDeclaration("commercial_use", true)}
                      >
                        {t.yes}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="step-panel">
                <div className="evidence-hero-row">
                  <div className="panel-heading">
                    <h1>{t.evidenceHeading}</h1>
                    <p>{t.evidenceSub}</p>
                  </div>
                  <UploadPhotosSpotIllustration />
                </div>

                {damagedAreas.length > 0 && (
                  <div className="evidence-marked-guide" role="region" aria-label="Marked vehicle damage areas to photograph">
                    <span className="evidence-marked-title">
                      Capture clear photos of your {damagedAreas.length} marked {damagedAreas.length === 1 ? "area" : "areas"}:
                    </span>
                    <div className="evidence-marked-pills">
                      {damagedAreas.map((zoneId) => (
                        <span key={zoneId} className="evidence-marked-pill">
                          {DAMAGE_ZONES[zoneId]?.label ?? zoneId}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="evidence-card">
                  <div className="evidence-card-head">
                    <strong>
                      {t.uploadedPhotos} ({photos.length})
                    </strong>
                    <span className="count-limit">{photos.length} / 10</span>
                  </div>

                  <div className="photo-strip-grid">
                    {photos.map((p) => (
                      <div className="thumb-tile" key={p.id}>
                        <button
                          type="button"
                          className="thumb-zoom-btn"
                          aria-label={`Preview ${p.file.name}`}
                          onClick={() =>
                            setLightboxPhoto({ src: p.previewUrl, caption: p.file.name })
                          }
                        >
                          <img src={p.previewUrl} alt={`Damage preview ${p.file.name}`} />
                        </button>
                        <button
                          type="button"
                          className="thumb-remove-btn"
                          aria-label={`Remove ${p.file.name}`}
                          onClick={() => onRemovePhoto(p.id)}
                        >
                          <CloseIcon className="icon-xs" />
                        </button>
                      </div>
                    ))}
                    {photos.length < 10 && (
                      <button
                        type="button"
                        className="thumb-add-tile"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <span className="add-plus">+</span>
                        <span>{t.addMore}</span>
                      </button>
                    )}
                  </div>

                  <div className="dual-capture-row">
                    <button
                      type="button"
                      className="btn-capture-navy"
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      <CameraIcon className="icon-sm" />
                      <span>{t.takePhoto}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-gallery-soft"
                      onClick={() => galleryInputRef.current?.click()}
                    >
                      <GalleryIcon className="icon-sm" />
                      <span>{t.chooseGallery}</span>
                    </button>
                  </div>

                  <input
                    ref={cameraInputRef}
                    className="sr-only-input"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label={t.takePhoto}
                    onChange={(e) => {
                      onAddPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <input
                    ref={galleryInputRef}
                    className="sr-only-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    aria-label={t.chooseGallery}
                    onChange={(e) => {
                      onAddPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>

                <div className="checklist-card">
                  <div className="checklist-card-head">
                    <h2>{t.checklistHeading}</h2>
                    <p>{t.checklistSub}</p>
                  </div>

                  <div className="checklist-rows">
                    {checklistOrder.map((docType) => {
                      const added = docs.includes(docType);
                      const attachedFile = pendingDocFiles[docType];
                      return (
                        <div key={docType} className="checklist-row-upload">
                          <button
                            type="button"
                            className="checklist-row-btn"
                            aria-pressed={added}
                            onClick={() => onToggleDoc(docType)}
                          >
                            <span className="checklist-icon-box">
                              <DocChecklistIcon docType={docType} />
                            </span>
                            <span className="checklist-row-label">
                              <strong>{t.docsLabels[docType]}</strong>
                              {attachedFile && (
                                <small className="doc-file-attached-meta">
                                  File ready: {attachedFile.name}
                                </small>
                              )}
                            </span>
                            <span className={`checklist-status ${added ? "is-added" : ""}`}>
                              <span className="status-circle" aria-hidden="true">
                                {added ? "✓" : ""}
                              </span>
                              <span>
                                {attachedFile ? "File attached" : added ? t.added : t.notAdded}
                              </span>
                            </span>
                          </button>
                          <div className="doc-upload-bar">
                            <label className="doc-file-trigger">
                              <input
                                type="file"
                                className="sr-only-input"
                                accept=".pdf,image/jpeg,image/png,image/webp"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) onAttachDocFile(docType, f);
                                  e.target.value = "";
                                }}
                              />
                              <span>{attachedFile ? "Replace file" : "Upload PDF / Photo"}</span>
                            </label>
                            {attachedFile && (
                              <button
                                type="button"
                                className="doc-file-clear"
                                onClick={() => onClearDocFile(docType)}
                              >
                                Remove file
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <div className="checklist-row-btn checklist-row-static">
                      <span className="checklist-icon-box">
                        <GalleryIcon className="icon-sm" />
                      </span>
                      <span className="checklist-row-label">
                        <strong>{t.docsLabels.PHOTOS}</strong>
                      </span>
                      <span className={`checklist-status ${photos.length > 0 ? "is-added" : ""}`}>
                        <span className="status-circle" aria-hidden="true">
                          {photos.length > 0 ? "✓" : ""}
                        </span>
                        <span>{photos.length > 0 ? t.added : t.notAdded}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="soft-info-strip">{t.missingLaterStrip}</div>
              </div>
            )}

            {step === 5 && (
              <div className="step-panel">
                <div className="panel-heading">
                  <h1>{t.estimateHeading}</h1>
                  <p>{t.estimateSub}</p>
                </div>

                <div className="preset-chips-row" aria-label="Quick-fill common parts">
                  {damagedAreas.map((zoneId) => {
                    const zone = DAMAGE_ZONES[zoneId];
                    if (!zone) return null;
                    return (
                      <button
                        key={`zone-${zoneId}`}
                        type="button"
                        className="quick-pill is-active"
                        onClick={() => {
                          const empty = estimate.find((l) => !l.item.trim());
                          if (empty) {
                            onUpdateEstimateLine(empty.id, {
                              item: zone.label,
                              part_type: zone.partType,
                            });
                          } else {
                            onAddEstimateLine();
                          }
                        }}
                      >
                        + {zone.label}
                      </button>
                    );
                  })}
                  {COMMON_ESTIMATE_PRESETS.map((preset) => (
                    <button
                      key={preset.item}
                      type="button"
                      className="quick-pill"
                      onClick={() => {
                        const empty = estimate.find((l) => !l.item.trim());
                        if (empty) {
                          onUpdateEstimateLine(empty.id, {
                            item: preset.item,
                            part_type: preset.part_type,
                          });
                        } else {
                          onAddEstimateLine();
                        }
                      }}
                    >
                      + {preset.item}
                    </button>
                  ))}
                </div>

                <div className="estimate-stack">
                  {estimate.map((line, index) => (
                    <div className="estimate-box" key={line.id}>
                      <div className="estimate-box-head">
                        <span>Item {index + 1}</span>
                        {estimate.length > 1 && (
                          <button
                            type="button"
                            className="btn-link-danger"
                            onClick={() => onRemoveEstimateLine(line.id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <div className="estimate-grid">
                        <div className="app-field field-tight">
                          <label htmlFor={`est-item-${line.id}`}>Part or service</label>
                          <input
                            id={`est-item-${line.id}`}
                            type="text"
                            value={line.item}
                            placeholder="e.g. Rear bumper"
                            onChange={(e) =>
                              onUpdateEstimateLine(line.id, { item: e.target.value })
                            }
                          />
                        </div>
                        <div className="app-field field-tight">
                          <label htmlFor={`est-type-${line.id}`}>Material</label>
                          <select
                            id={`est-type-${line.id}`}
                            value={line.part_type}
                            onChange={(e) =>
                              onUpdateEstimateLine(line.id, {
                                part_type: e.target.value as PartType,
                              })
                            }
                          >
                            {PART_TYPE_OPTIONS.map((pt) => (
                              <option key={pt.value} value={pt.value}>
                                {pt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="app-field field-tight">
                          <label htmlFor={`est-amt-${line.id}`}>Amount (₹)</label>
                          <input
                            id={`est-amt-${line.id}`}
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            value={line.amount_inr}
                            placeholder="0"
                            onChange={(e) =>
                              onUpdateEstimateLine(line.id, { amount_inr: e.target.value })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="estimate-summary-bar">
                  <button type="button" className="btn-outline-sm" onClick={onAddEstimateLine}>
                    {t.addAnotherLine}
                  </button>
                  <div className="total-badge">
                    <span>{t.totalQuoted}</span>
                    <strong className="tabular">{formatInr(estimateTotal)}</strong>
                  </div>
                </div>
                {validEstimateLines.length === 0 && (
                  <button
                    type="button"
                    className="btn-link-muted"
                    onClick={() => onStepChange(6)}
                  >
                    {t.skipEstimate}
                  </button>
                )}
              </div>
            )}

            {step === 6 && (
              <div className="step-panel">
                <div className="panel-heading">
                  <h1>{t.reviewHeading}</h1>
                  <p>{t.reviewSub}</p>
                </div>

                {missingAtReview.length > 0 && (
                  <div className="soft-warn-strip" role="status">
                    <strong>{missingAtReview.length}:</strong>{" "}
                    {missingAtReview.map((d) => t.docsLabels[d]).join(", ")} — {t.missingLaterStrip}
                  </div>
                )}

                <div className="review-cards">
                  <div className="review-card">
                    <div className="review-card-head">
                      <h2>{t.steps[0]}</h2>
                      <button type="button" className="btn-edit-pill" onClick={() => onStepChange(1)}>
                        {t.editBtn}
                      </button>
                    </div>
                    <dl className="review-rows">
                      <div>
                        <dt>{t.typeOfIncident}</dt>
                        <dd>{t.incidentTypes[claimType].label}</dd>
                      </div>
                      <div>
                        <dt>{t.incidentDateLabel}</dt>
                        <dd>{incidentDate}</dd>
                      </div>
                      {damagedAreas.length > 0 && (
                        <div>
                          <dt>Areas</dt>
                          <dd>{damagedAreas.map((z) => DAMAGE_ZONES[z]?.label ?? z).join(", ")}</dd>
                        </div>
                      )}
                      <div>
                        <dt>{t.describeLabel}</dt>
                        <dd>
                          {description.trim() ||
                            (damagedAreas.length > 0
                              ? damagedAreas.map((z) => DAMAGE_ZONES[z]?.label ?? z).join(", ")
                              : "—")}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="review-card">
                    <div className="review-card-head">
                      <h2>{t.steps[1]} &amp; {t.steps[2]}</h2>
                      <button type="button" className="btn-edit-pill" onClick={() => onStepChange(2)}>
                        {t.editBtn}
                      </button>
                    </div>
                    <dl className="review-rows">
                      <div>
                        <dt>{t.steps[1]}</dt>
                        <dd>
                          {selectedGarage
                            ? `${selectedGarage.name} (${selectedGarage.network ? t.cashless : t.reimburse})`
                            : t.decideLater}
                        </dd>
                      </div>
                      <div>
                        <dt>{t.causeLabel}</dt>
                        <dd>{CAUSE_OPTIONS.find((c) => c.value === cause)?.label ?? cause}</dd>
                      </div>
                      <div>
                        <dt>Licence</dt>
                        <dd>{declarations.driver_had_valid_licence ? t.yes : t.no}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="review-card">
                    <div className="review-card-head">
                      <h2>{t.steps[3]} &amp; {t.steps[4]}</h2>
                      <button type="button" className="btn-edit-pill" onClick={() => onStepChange(4)}>
                        {t.editBtn}
                      </button>
                    </div>
                    <dl className="review-rows">
                      <div>
                        <dt>Docs</dt>
                        <dd>
                          {docs.length > 0 ? docs.map((d) => t.docsLabels[d]).join(", ") : t.notAdded}
                        </dd>
                      </div>
                      <div>
                        <dt>Photos</dt>
                        <dd>{photos.length}</dd>
                      </div>
                      <div>
                        <dt>{t.steps[4]}</dt>
                        <dd>
                          {validEstimateLines.length > 0
                            ? `${validEstimateLines.length} · ${formatInr(estimateTotal)}`
                            : "—"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="app-alert app-alert-error" role="alert">
                <AlertIcon className="icon-sm" />
                <div className="app-alert-body">
                  <span>{error}</span>
                </div>
              </div>
            )}

            {busy && photos.length > 0 && step === 6 && (
              <div className="upload-progress-wrap" aria-live="polite">
                <div className="upload-progress-meta">
                  <span>Uploading damage photos…</span>
                  <span>{uploadProgress}%</span>
                </div>
                <progress value={uploadProgress} max={100} aria-label="Photo upload progress" />
              </div>
            )}

            <div className="sticky-bottom-bar wizard-cta-bar">
              {step > 1 && (
                <button
                  type="button"
                  className="btn-back-pill"
                  disabled={busy}
                  onClick={() => onStepChange(step - 1)}
                  aria-label="Back to previous step"
                >
                  <ArrowLeftIcon className="icon-sm" />
                </button>
              )}
              <button type="submit" className="app-cta-btn app-cta-teal" disabled={busy}>
                <span>
                  {step < 6
                    ? t.continueBtn
                    : busy
                      ? t.submittingClaim
                      : t.submitClaim}
                </span>
                {!busy && step < 6 && <ArrowRightIcon className="icon-sm" />}
                {!busy && step === 6 && <CheckCircleIcon className="icon-sm" />}
              </button>
            </div>
          </form>

          <aside className="wizard-summary-rail" aria-label="Policy and claim summary">
            <div className="rail-card">
              <div className="rail-head">
                <ShieldIcon className="icon-sm rail-shield" />
                <div>
                  <strong>{policy.vehicle_make_model}</strong>
                  <span>{policy.policy_no} · {policy.vehicle_reg_no}</span>
                </div>
              </div>
              <dl className="rail-dl">
                <div>
                  <dt>Holder</dt>
                  <dd>{policy.holder_first_name}</dd>
                </div>
                <div>
                  <dt>IDV cover</dt>
                  <dd className="tabular">{formatInr(policy.idv_inr)}</dd>
                </div>
                <div>
                  <dt>Zero-Dep</dt>
                  <dd>{policy.zero_dep_addon ? "Included" : "Standard"}</dd>
                </div>
                <div>
                  <dt>{t.steps[0]}</dt>
                  <dd>{t.incidentTypes[claimType].label}</dd>
                </div>
                {damagedAreas.length > 0 && (
                  <div>
                    <dt>Damaged areas</dt>
                    <dd>{damagedAreas.length} marked</dd>
                  </div>
                )}
                <div>
                  <dt>{t.steps[1]}</dt>
                  <dd>{selectedGarage ? selectedGarage.name : t.decideLater}</dd>
                </div>
                <div>
                  <dt>Attachments</dt>
                  <dd>{docs.length} docs · {photos.length} photos</dd>
                </div>
                <div>
                  <dt>{t.totalQuoted}</dt>
                  <dd className="tabular">
                    {validEstimateLines.length > 0 ? formatInr(estimateTotal) : "—"}
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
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
