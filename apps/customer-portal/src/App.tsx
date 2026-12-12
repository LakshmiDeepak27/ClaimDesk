import { useCallback, useEffect, useRef, useState } from "react";
import {
  addCustomerDocuments,
  addCustomerEstimate,
  createClaim,
  fetchCustomerClaim,
  fetchGarages,
  lookupPolicy,
  submitCustomerNcbDecision,
  uploadClaimDocumentFile,
  uploadSinglePhoto,
  validateDocumentFile,
  validateImageFile,
} from "./api";
import { ClaimWizard } from "./components/ClaimWizard";
import { DAMAGE_ZONES } from "./components/CarDamageSelector";
import { HelpSheet } from "./components/HelpSheet";
import { HomeView } from "./components/HomeView";
import { TrackingView } from "./components/TrackingView";
import { VerifyView } from "./components/VerifyView";
import {
  CLAIM_TYPE_OPTIONS,
  clearNonSensitiveDraft,
  loadNonSensitiveDraft,
  saveNonSensitiveDraft,
  todayIsoLocal,
} from "./constants";
import { DICTIONARIES, loadSavedLanguage, saveLanguage } from "./i18n";
import { HelpCircleIcon } from "./icons";
import type {
  ClaimType,
  CustomerClaimDetail,
  Declarations,
  DocType,
  EstimateLineInput,
  Garage,
  LanguageCode,
  PartType,
  PendingPhoto,
  Policy,
  PortalView,
  WizardDraft,
} from "./types";

const makeLineId = () => `est-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const makePhotoId = () => `ph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const initialEstimate = (): EstimateLineInput[] => [
  { id: makeLineId(), item: "", part_type: "metal", amount_inr: "" },
];

export default function App() {
  const [language, setLanguage] = useState<LanguageCode>(() => loadSavedLanguage());
  const [view, setView] = useState<PortalView>("home");
  const [draft, setDraft] = useState<WizardDraft | null>(() => loadNonSensitiveDraft());
  const [resumingDraft, setResumingDraft] = useState(false);
  const [helpTopic, setHelpTopic] = useState<"general" | "incident-types" | null>(null);

  const handleLanguageChange = (next: LanguageCode) => {
    setLanguage(next);
    saveLanguage(next);
  };
  const t = DICTIONARIES[language];

  // Verification credentials (in-memory only, never persisted to localStorage)
  const [policyNo, setPolicyNo] = useState("");
  const [regNo, setRegNo] = useState("");
  const [trackClaimRef, setTrackClaimRef] = useState("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState("");

  // Garages
  const [garages, setGarages] = useState<Garage[]>([]);
  const [garagesLoading, setGaragesLoading] = useState(true);
  const [garagesError, setGaragesError] = useState("");

  // Wizard state
  const [step, setStep] = useState(1);
  const [speechLanguage, setSpeechLanguage] = useState<LanguageCode>(() => loadSavedLanguage());
  const [transcriptConfirmed, setTranscriptConfirmed] = useState(false);
  const [usedVoiceInput, setUsedVoiceInput] = useState(false);
  const [claimType, setClaimType] = useState<ClaimType>("accident");
  const [incidentDate, setIncidentDate] = useState("");
  const [description, setDescription] = useState("");
  const [damagedAreas, setDamagedAreas] = useState<string[]>([]);
  const [garageId, setGarageId] = useState("");
  const [cause, setCause] = useState("collision");
  const [declarations, setDeclarations] = useState<Declarations>({
    driver_had_valid_licence: true,
    alcohol_involved: false,
    commercial_use: false,
  });
  const [docs, setDocs] = useState<DocType[]>([]);
  const [pendingDocFiles, setPendingDocFiles] = useState<Partial<Record<DocType, File>>>({});
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [estimate, setEstimate] = useState<EstimateLineInput[]>(initialEstimate);
  const [wizardError, setWizardError] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Tracking state
  const [activeClaimId, setActiveClaimId] = useState("");
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [claimDetail, setClaimDetail] = useState<CustomerClaimDetail | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [trackUploading, setTrackUploading] = useState(false);
  const [trackUploadPct, setTrackUploadPct] = useState(0);
  const [failedPhotos, setFailedPhotos] = useState<PendingPhoto[]>([]);

  const photosRef = useRef<PendingPhoto[]>(photos);
  photosRef.current = photos;
  const failedPhotosRef = useRef<PendingPhoto[]>(failedPhotos);
  failedPhotosRef.current = failedPhotos;

  useEffect(() => {
    return () => {
      for (const p of photosRef.current) URL.revokeObjectURL(p.previewUrl);
      for (const p of failedPhotosRef.current) URL.revokeObjectURL(p.previewUrl);
    };
  }, []);

  const loadGarages = useCallback(async () => {
    setGaragesLoading(true);
    setGaragesError("");
    try {
      const list = await fetchGarages();
      setGarages(list);
    } catch (err) {
      setGaragesError((err as Error).message);
    } finally {
      setGaragesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGarages();
  }, [loadGarages]);

  // Autosave non-sensitive wizard draft
  useEffect(() => {
    if (view !== "wizard") return;
    const hasContent =
      step > 1 ||
      incidentDate.length > 0 ||
      description.trim().length > 0 ||
      damagedAreas.length > 0 ||
      garageId.length > 0 ||
      docs.length > 0 ||
      estimate.some((l) => l.item.trim() || l.amount_inr.trim());
    if (!hasContent) return;
    const nextDraft: WizardDraft = {
      step,
      claimType,
      incidentDate,
      description,
      damagedAreas,
      garageId,
      cause,
      declarations,
      docs,
      estimate,
      updatedAt: new Date().toISOString(),
    };
    saveNonSensitiveDraft(nextDraft);
    setDraft(nextDraft);
  }, [view, step, claimType, incidentDate, description, damagedAreas, garageId, cause, declarations, docs, estimate]);

  const refreshTracking = useCallback(
    async (id = activeClaimId, pno = policyNo, rno = regNo, silent = false) => {
      if (!id || !pno || !rno) return;
      if (!silent) setTrackLoading(true);
      setTrackError("");
      try {
        const data = await fetchCustomerClaim(id, pno, rno);
        setClaimDetail(data);
      } catch (err) {
        if (!silent || !claimDetail) {
          setTrackError((err as Error).message);
        }
      } finally {
        if (!silent) setTrackLoading(false);
      }
    },
    [activeClaimId, policyNo, regNo, claimDetail],
  );

  useEffect(() => {
    if (view !== "tracking" || !activeClaimId) return;
    void refreshTracking(activeClaimId, policyNo, regNo, false);
    const timer = window.setInterval(() => {
      void refreshTracking(activeClaimId, policyNo, regNo, true);
    }, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, activeClaimId]);

  const resetWizardState = (clearStoredDraft: boolean) => {
    for (const p of photos) URL.revokeObjectURL(p.previewUrl);
    setStep(1);
    setClaimType("accident");
    setIncidentDate("");
    setDescription("");
    setDamagedAreas([]);
    setGarageId("");
    setCause("collision");
    setDeclarations({
      driver_had_valid_licence: true,
      alcohol_involved: false,
      commercial_use: false,
    });
    setDocs([]);
    setPendingDocFiles({});
    setPhotos([]);
    setEstimate(initialEstimate());
    setWizardError("");
    if (clearStoredDraft) {
      clearNonSensitiveDraft();
      setDraft(null);
    }
  };

  const applyDraft = (saved: WizardDraft) => {
    setStep(saved.step);
    setClaimType(saved.claimType);
    setIncidentDate(saved.incidentDate);
    setDescription(saved.description);
    setDamagedAreas(saved.damagedAreas ?? []);
    setGarageId(saved.garageId);
    setCause(saved.cause);
    setDeclarations(saved.declarations);
    setDocs(saved.docs);
    setEstimate(saved.estimate);
  };

  const goHome = () => {
    setVerifyError("");
    setWizardError("");
    setActionError("");
    setActionSuccess("");
    setView("home");
    setDraft(loadNonSensitiveDraft());
  };

  const handleStartFile = () => {
    setVerifyError("");
    setResumingDraft(false);
    resetWizardState(false);
    if (policy) {
      setView("wizard");
    } else {
      setView("verify-file");
    }
  };

  const handleResumeDraft = () => {
    if (!draft) return;
    setVerifyError("");
    applyDraft(draft);
    setResumingDraft(true);
    if (policy) {
      setView("wizard");
    } else {
      setView("verify-file");
    }
  };

  const handleDiscardDraft = () => {
    clearNonSensitiveDraft();
    setDraft(null);
    setResumingDraft(false);
  };

  const handleStartTrack = () => {
    setVerifyError("");
    setView("verify-track");
  };

  const handleVerifySubmit = async () => {
    setVerifyBusy(true);
    setVerifyError("");
    try {
      if (view === "verify-file") {
        const verified = await lookupPolicy(policyNo, regNo);
        setPolicy(verified);
        setPolicyNo(verified.policy_no);
        setRegNo(verified.vehicle_reg_no);
        if (!resumingDraft) {
          resetWizardState(false);
        }
        setResumingDraft(false);
        setView("wizard");
      } else {
        const cleanRef = trackClaimRef.trim().toUpperCase();
        const detail = await fetchCustomerClaim(cleanRef, policyNo, regNo);
        setActiveClaimId(detail.claim.claim_id);
        setPolicyNo(detail.claim.policy_no);
        setRegNo(detail.claim.vehicle_reg_no);
        setClaimDetail(detail);
        setJustSubmitted(false);
        setFailedPhotos([]);
        setActionError("");
        setActionSuccess("");
        setView("tracking");
      }
    } catch (err) {
      setVerifyError((err as Error).message);
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleSelectClaimType = (nextType: ClaimType) => {
    const prevDefault = CLAIM_TYPE_OPTIONS.find((t) => t.value === claimType)?.defaultCause;
    const nextDefault = CLAIM_TYPE_OPTIONS.find((t) => t.value === nextType)?.defaultCause ?? "collision";
    setClaimType(nextType);
    if (!cause || cause === prevDefault) {
      setCause(nextDefault);
    }
  };

  const validateStep = (currentStep: number): string | null => {
    if (currentStep === 1) {
      const today = todayIsoLocal();
      if (!incidentDate) return "Select the date when the incident happened.";
      if (incidentDate > today) return "Incident date cannot be in the future.";
      if (!description.trim() && damagedAreas.length === 0) {
        return "Tap damaged areas on the car or add a short description to continue.";
      }
      const hasNonAscii = /[^\x00-\x7F]/.test(description);
      const needsTranscriptConfirmation =
        description.trim().length > 0 && (speechLanguage !== "en" || hasNonAscii || usedVoiceInput);
      if (needsTranscriptConfirmation && !transcriptConfirmed) {
        return "Please review and confirm your incident statement before continuing.";
      }
    }
    if (currentStep === 2) {
      if (!garageId) return "Choose a repair garage, or select \"I haven't chosen a garage yet\".";
    }
    if (currentStep === 5) {
      for (const line of estimate) {
        const hasItem = line.item.trim().length > 0;
        const hasAmt = line.amount_inr.trim().length > 0;
        if (hasItem && !hasAmt) {
          return `Enter an estimated amount for "${line.item.trim()}".`;
        }
        if (!hasItem && hasAmt) {
          return "Enter a part or service name for each estimate amount.";
        }
        if (hasAmt && (Number.isNaN(Number(line.amount_inr)) || Number(line.amount_inr) < 0 || !Number.isInteger(Number(line.amount_inr)))) {
          return "Estimate amounts must be whole rupees (0 or more).";
        }
      }
    }
    return null;
  };

  const handleWizardStepChange = (nextStep: number) => {
    setWizardError("");
    if (nextStep > step) {
      const problem = validateStep(step);
      if (problem) {
        setWizardError(problem);
        return;
      }
    }
    setStep(Math.min(6, Math.max(1, nextStep)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleAddWizardPhotos = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setWizardError("");
    if (photos.length >= 10) {
      setWizardError("You can attach up to 10 damage photos per claim.");
      return;
    }
    const accepted: PendingPhoto[] = [];
    for (const file of Array.from(fileList)) {
      if (photos.length + accepted.length >= 10) break;
      const err = validateImageFile(file);
      if (err) {
        setWizardError(err);
        continue;
      }
      accepted.push({
        id: makePhotoId(),
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    if (accepted.length > 0) {
      setPhotos((prev) => [...prev, ...accepted]);
    }
  };

  const handleRemoveWizardPhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const uploadBatchToClaim = async (
    claimId: string,
    batch: PendingPhoto[],
    pno: string,
    rno: string,
    onPct: (pct: number) => void,
  ): Promise<PendingPhoto[]> => {
    const remaining = [...batch];
    const failed: PendingPhoto[] = [];
    for (let i = 0; i < remaining.length; i += 1) {
      const item = remaining[i];
      try {
        await uploadSinglePhoto(claimId, item.file, pno, rno, (filePct) => {
          onPct(Math.round(((i + filePct / 100) / remaining.length) * 100));
        });
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        failed.push(item);
      }
    }
    onPct(100);
    return failed;
  };

  const handleSubmitClaim = async () => {
    if (!policy || submitBusy) return;
    setWizardError("");
    setSubmitBusy(true);
    setUploadProgress(0);
    try {
      const cleanEstimate = estimate
        .filter((l) => l.item.trim().length > 0 && l.amount_inr.trim().length > 0)
        .map((l) => ({
          item: l.item.trim(),
          part_type: l.part_type as PartType,
          amount_inr: Number(l.amount_inr),
        }));

      const areaLabels = damagedAreas.map((z) => DAMAGE_ZONES[z]?.label ?? z);
      const rawDesc = description.trim();
      const baseStatement =
        rawDesc || (areaLabels.length > 0 ? `Damaged areas: ${areaLabels.join(", ")}` : "");

      const created = await createClaim({
        policy_no: policy.policy_no,
        reg_no: policy.vehicle_reg_no,
        claim_type: claimType,
        incident_date: incidentDate,
        description: baseStatement,
        source_language: speechLanguage,
        damaged_areas: areaLabels,
        garage_id: garageId && garageId !== "UNDECIDED" ? garageId : undefined,
        declarations: {
          ...declarations,
          cause,
        },
        documents_submitted: docs,
        estimate: cleanEstimate,
      });

      const pendingBatch = [...photos];
      const queuedDocEntries = Object.entries(pendingDocFiles) as Array<[DocType, File]>;
      setPhotos([]);
      setPendingDocFiles({});
      clearNonSensitiveDraft();
      setDraft(null);

      let failed: PendingPhoto[] = [];
      if (pendingBatch.length > 0) {
        failed = await uploadBatchToClaim(
          created.claim_id,
          pendingBatch,
          policy.policy_no,
          policy.vehicle_reg_no,
          setUploadProgress,
        );
      }

      const failedDocs: string[] = [];
      for (const [docType, file] of queuedDocEntries) {
        try {
          await uploadClaimDocumentFile(
            created.claim_id,
            policy.policy_no,
            policy.vehicle_reg_no,
            docType,
            file,
          );
        } catch {
          failedDocs.push(docType);
        }
      }

      setActiveClaimId(created.claim_id);
      setPolicyNo(policy.policy_no);
      setRegNo(policy.vehicle_reg_no);
      setJustSubmitted(true);
      setFailedPhotos(failed);
      setActionError(
        failedDocs.length > 0
          ? `Claim created, but these document uploads need retry below: ${failedDocs.join(", ")}.`
          : "",
      );
      setActionSuccess("");
      setClaimDetail(null);
      setView("tracking");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setWizardError((err as Error).message);
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleTrackingUploadPhotos = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeClaimId) return;
    setActionError("");
    setActionSuccess("");
    const valid: PendingPhoto[] = [];
    for (const file of Array.from(fileList)) {
      const err = validateImageFile(file);
      if (err) {
        setActionError(err);
        continue;
      }
      valid.push({ id: makePhotoId(), file, previewUrl: URL.createObjectURL(file) });
    }
    if (valid.length === 0) return;

    setTrackUploading(true);
    setTrackUploadPct(0);
    const failed = await uploadBatchToClaim(
      activeClaimId,
      valid,
      policyNo,
      regNo,
      setTrackUploadPct,
    );
    setTrackUploading(false);
    if (failed.length > 0) {
      setFailedPhotos((prev) => [...prev, ...failed]);
      setActionError("Some photos could not be uploaded. Tap Retry upload above.");
    } else {
      setActionSuccess(
        `${valid.length} damage photo${valid.length === 1 ? "" : "s"} uploaded.`,
      );
    }
    await refreshTracking(activeClaimId, policyNo, regNo, true);
  };

  const handleRetryFailedPhotos = async () => {
    if (failedPhotos.length === 0 || !activeClaimId) return;
    setActionError("");
    setActionSuccess("");
    setTrackUploading(true);
    setTrackUploadPct(0);
    const batch = [...failedPhotos];
    const stillFailed = await uploadBatchToClaim(
      activeClaimId,
      batch,
      policyNo,
      regNo,
      setTrackUploadPct,
    );
    setTrackUploading(false);
    setFailedPhotos(stillFailed);
    if (stillFailed.length === 0) {
      setActionSuccess("All pending damage photos uploaded successfully.");
    } else {
      setActionError(`${stillFailed.length} photo(s) still failed. Check your connection and retry.`);
    }
    await refreshTracking(activeClaimId, policyNo, regNo, true);
  };

  const handleAddDocument = async (doc: DocType) => {
    if (!activeClaimId) return;
    setActionError("");
    setActionSuccess("");
    try {
      await addCustomerDocuments(activeClaimId, policyNo, regNo, [doc]);
      setActionSuccess("Document recorded on your claim.");
      await refreshTracking(activeClaimId, policyNo, regNo, true);
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleUploadDocFile = async (docType: DocType, file: File) => {
    if (!activeClaimId) return;
    const fileErr = validateDocumentFile(file);
    if (fileErr) {
      setActionError(fileErr);
      return;
    }
    setActionError("");
    setActionSuccess("");
    try {
      await uploadClaimDocumentFile(activeClaimId, policyNo, regNo, docType, file);
      setActionSuccess(`Uploaded "${file.name}" (${docType.replaceAll("_", " ")}) — awaiting officer review.`);
      await refreshTracking(activeClaimId, policyNo, regNo, true);
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleNcbDecision = async (decision: "proceed" | "withdraw") => {
    if (!activeClaimId) return;
    setActionError("");
    setActionSuccess("");
    try {
      const updated = await submitCustomerNcbDecision(activeClaimId, policyNo, regNo, decision);
      setActionSuccess(
        updated.status === "MANUAL_REVIEW"
          ? "Confirmed: your claim has been forwarded for manual review."
          : "Claim withdrawn to preserve your No-Claim Bonus.",
      );
      await refreshTracking(activeClaimId, policyNo, regNo, true);
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleAddEstimate = async (
    item: string,
    partType: PartType,
    amountInr: number,
  ): Promise<boolean> => {
    if (!activeClaimId) return false;
    setActionError("");
    setActionSuccess("");
    try {
      await addCustomerEstimate(activeClaimId, policyNo, regNo, [
        { item, part_type: partType, amount_inr: amountInr },
      ]);
      setActionSuccess("Repair estimate line added.");
      await refreshTracking(activeClaimId, policyNo, regNo, true);
      return true;
    } catch (err) {
      setActionError((err as Error).message);
      return false;
    }
  };

  return (
    <div className="app-root">
      {view === "home" && (
        <header className="home-topbar">
          <div className="home-topbar-inner">
            <button
              type="button"
              className="home-icon-btn"
              onClick={() => setHelpTopic("general")}
              aria-label="Open claim guide"
            >
              <HelpCircleIcon className="icon-sm" />
            </button>
            <button type="button" className="home-logo-btn" onClick={goHome}>
              <img src="/claimdesk-logo.png" alt="ClaimDesk — Motor claims, made simple." className="claimdesk-logo-light" />
            </button>
            <button
              type="button"
              className="home-track-pill"
              onClick={handleStartTrack}
            >
              {t.trackShort}
            </button>
          </div>
        </header>
      )}

      {view === "home" && (
        <HomeView
          language={language}
          draft={draft}
          onChangeLanguage={handleLanguageChange}
          onStartFile={handleStartFile}
          onStartTrack={handleStartTrack}
          onResumeDraft={handleResumeDraft}
          onDiscardDraft={handleDiscardDraft}
          onOpenHelp={() => setHelpTopic("general")}
        />
      )}

      {(view === "verify-file" || view === "verify-track") && (
        <VerifyView
          mode={view === "verify-file" ? "file" : "track"}
          language={language}
          policyNo={policyNo}
          regNo={regNo}
          claimRef={trackClaimRef}
          resumingStep={resumingDraft ? step : null}
          busy={verifyBusy}
          error={verifyError}
          onChangeLanguage={handleLanguageChange}
          onChangePolicyNo={setPolicyNo}
          onChangeRegNo={setRegNo}
          onChangeClaimRef={setTrackClaimRef}
          onSubmit={() => void handleVerifySubmit()}
          onSwitchMode={(nextMode) => {
            setVerifyError("");
            setView(nextMode === "file" ? "verify-file" : "verify-track");
          }}
          onBackHome={goHome}
          onOpenHelp={() => setHelpTopic("general")}
        />
      )}

      {view === "wizard" && policy && (
        <ClaimWizard
          step={step}
          language={language}
          speechLanguage={speechLanguage}
          transcriptConfirmed={transcriptConfirmed}
          usedVoiceInput={usedVoiceInput}
          policy={policy}
          garages={garages}
          garagesLoading={garagesLoading}
          garagesError={garagesError}
          claimType={claimType}
          incidentDate={incidentDate}
          description={description}
          damagedAreas={damagedAreas}
          garageId={garageId}
          cause={cause}
          declarations={declarations}
          docs={docs}
          pendingDocFiles={pendingDocFiles}
          photos={photos}
          estimate={estimate}
          error={wizardError}
          busy={submitBusy}
          uploadProgress={uploadProgress}
          onChangeLanguage={handleLanguageChange}
          onChangeSpeechLanguage={(lang) => {
            setSpeechLanguage(lang);
            setTranscriptConfirmed(false);
          }}
          onChangeTranscriptConfirmed={setTranscriptConfirmed}
          onVoiceUsed={() => setUsedVoiceInput(true)}
          onStepChange={handleWizardStepChange}
          onSelectClaimType={handleSelectClaimType}
          onChangeIncidentDate={setIncidentDate}
          onChangeDescription={(next) => {
            setDescription(next);
            setTranscriptConfirmed(false);
          }}
          onToggleDamagedArea={(zoneId) =>
            setDamagedAreas((prev) =>
              prev.includes(zoneId) ? prev.filter((z) => z !== zoneId) : [...prev, zoneId],
            )
          }
          onClearDamagedAreas={() => setDamagedAreas([])}
          onChangeGarageId={setGarageId}
          onRetryGarages={() => void loadGarages()}
          onChangeCause={setCause}
          onChangeDeclaration={(k, v) => setDeclarations((prev) => ({ ...prev, [k]: v }))}
          onToggleDoc={(doc) =>
            setDocs((prev) =>
              prev.includes(doc) ? prev.filter((d) => d !== doc) : [...prev, doc],
            )
          }
          onAttachDocFile={(docType, file) => {
            const err = validateDocumentFile(file);
            if (err) {
              setWizardError(err);
              return;
            }
            setWizardError("");
            setPendingDocFiles((prev) => ({ ...prev, [docType]: file }));
            setDocs((prev) => (prev.includes(docType) ? prev : [...prev, docType]));
          }}
          onClearDocFile={(docType) =>
            setPendingDocFiles((prev) => {
              const next = { ...prev };
              delete next[docType];
              return next;
            })
          }
          onAddPhotos={handleAddWizardPhotos}
          onRemovePhoto={handleRemoveWizardPhoto}
          onAddEstimateLine={() =>
            setEstimate((prev) => [
              ...prev,
              { id: makeLineId(), item: "", part_type: "metal", amount_inr: "" },
            ])
          }
          onUpdateEstimateLine={(id, patch) =>
            setEstimate((prev) =>
              prev.map((line) => (line.id === id ? { ...line, ...patch } : line)),
            )
          }
          onRemoveEstimateLine={(id) =>
            setEstimate((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev))
          }
          onSubmit={() => void handleSubmitClaim()}
          onExitToVerify={() => {
            setPolicy(null);
            setVerifyError("");
            setView("verify-file");
          }}
          onOpenHelp={(topic) => setHelpTopic(topic)}
        />
      )}

      {view === "tracking" && (
        <TrackingView
          claimId={activeClaimId}
          language={language}
          justSubmitted={justSubmitted}
          detail={claimDetail}
          loading={trackLoading}
          error={trackError}
          actionError={actionError}
          actionSuccess={actionSuccess}
          uploading={trackUploading}
          uploadProgress={trackUploadPct}
          failedPhotos={failedPhotos}
          onChangeLanguage={handleLanguageChange}
          onRetryLoad={() => void refreshTracking(activeClaimId, policyNo, regNo, false)}
          onUploadPhotos={(files) => void handleTrackingUploadPhotos(files)}
          onRetryFailedPhotos={() => void handleRetryFailedPhotos()}
          onAddDocument={handleAddDocument}
          onUploadDocFile={handleUploadDocFile}
          onNcbDecision={handleNcbDecision}
          onAddEstimate={handleAddEstimate}
          onBackHome={goHome}
          onOpenHelp={() => setHelpTopic("general")}
        />
      )}

      <HelpSheet
        open={helpTopic !== null}
        topic={helpTopic ?? "general"}
        onClose={() => setHelpTopic(null)}
      />
    </div>
  );
}
