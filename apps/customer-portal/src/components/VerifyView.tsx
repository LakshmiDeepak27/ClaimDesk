import { useState, type FormEvent } from "react";
import { DICTIONARIES } from "../i18n";
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, CloseIcon, HelpCircleIcon } from "../icons";
import { MiniHeaderCarIllustration } from "../illustrations";
import type { LanguageCode } from "../types";
import { LanguageSelector } from "./LanguageSelector";

interface VerifyViewProps {
  mode: "file" | "track";
  language: LanguageCode;
  policyNo: string;
  regNo: string;
  claimRef: string;
  resumingStep?: number | null;
  busy: boolean;
  error: string;
  onChangeLanguage: (lang: LanguageCode) => void;
  onChangePolicyNo: (v: string) => void;
  onChangeRegNo: (v: string) => void;
  onChangeClaimRef: (v: string) => void;
  onSubmit: () => void;
  onSwitchMode: (mode: "file" | "track") => void;
  onBackHome: () => void;
  onOpenHelp: () => void;
}

export function VerifyView({
  mode,
  language,
  policyNo,
  regNo,
  claimRef,
  resumingStep,
  busy,
  error,
  onChangeLanguage,
  onChangePolicyNo,
  onChangeRegNo,
  onChangeClaimRef,
  onSubmit,
  onSwitchMode,
  onBackHome,
  onOpenHelp,
}: VerifyViewProps) {
  const [touched, setTouched] = useState(false);
  const t = DICTIONARIES[language];

  const policyMissing = touched && !policyNo.trim();
  const regMissing = touched && !regNo.trim();
  const refMissing = touched && mode === "track" && !claimRef.trim();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!policyNo.trim() || !regNo.trim()) return;
    if (mode === "track" && !claimRef.trim()) return;
    onSubmit();
  };

  return (
    <div className="navy-flow-shell">
      <header className="navy-app-header">
        <div className="navy-header-top">
          <button
            type="button"
            className="navy-icon-btn"
            onClick={onBackHome}
            aria-label={t.backHome}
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
              onClick={onOpenHelp}
              aria-label={t.guideTitle}
            >
              <HelpCircleIcon className="icon-sm" />
            </button>
          </div>
        </div>
        <div className="navy-header-accent">
          <MiniHeaderCarIllustration />
        </div>
      </header>

      <main className="sheet-container verify-container">
        <div className="sheet-surface">
          <div className="sheet-header">
            <span className="eyebrow-tag">
              {mode === "file" ? t.verifyEyebrow : t.trackLookupEyebrow}
            </span>
            <h1>{mode === "file" ? t.verifyTitle : t.trackLookupTitle}</h1>
            <p className="sheet-subcopy">
              {mode === "file" ? t.verifySub : t.trackLookupSub}
            </p>
          </div>

          {mode === "file" && resumingStep && (
            <div className="soft-info-strip" role="status">
              {t.stepOf(resumingStep, t.steps.length, t.steps[resumingStep - 1])}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            {mode === "track" && (
              <div className="app-field">
                <label htmlFor="track-claim-id">{t.claimRefLabel}</label>
                <div className="input-clear-wrap">
                  <input
                    id="track-claim-id"
                    type="text"
                    value={claimRef}
                    onChange={(e) => onChangeClaimRef(e.target.value.toUpperCase())}
                    placeholder="e.g. CL-0112"
                    autoCapitalize="characters"
                    autoComplete="off"
                    aria-invalid={refMissing}
                    aria-describedby={refMissing ? "err-claim-id" : undefined}
                  />
                  {claimRef && (
                    <button
                      type="button"
                      className="input-clear-btn"
                      onClick={() => onChangeClaimRef("")}
                      aria-label="Clear claim reference"
                    >
                      <CloseIcon className="icon-xs" />
                    </button>
                  )}
                </div>
                {refMissing && (
                  <span id="err-claim-id" className="app-error">
                    {t.claimRefLabel}
                  </span>
                )}
              </div>
            )}

            <div className="app-field">
              <label htmlFor="verify-policy-no">{t.policyNoLabel}</label>
              <div className="input-clear-wrap">
                <input
                  id="verify-policy-no"
                  type="text"
                  value={policyNo}
                  onChange={(e) => onChangePolicyNo(e.target.value.toUpperCase())}
                  placeholder="e.g. MP-1006"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-invalid={policyMissing}
                  aria-describedby={policyMissing ? "err-policy-no" : undefined}
                />
                {policyNo && (
                  <button
                    type="button"
                    className="input-clear-btn"
                    onClick={() => onChangePolicyNo("")}
                    aria-label="Clear policy number"
                  >
                    <CloseIcon className="icon-xs" />
                  </button>
                )}
              </div>
              {policyMissing && (
                <span id="err-policy-no" className="app-error">
                  {t.policyNoLabel}
                </span>
              )}
            </div>

            <div className="app-field">
              <label htmlFor="verify-reg-no">{t.regNoLabel}</label>
              <div className="input-clear-wrap">
                <input
                  id="verify-reg-no"
                  type="text"
                  value={regNo}
                  onChange={(e) => onChangeRegNo(e.target.value.toUpperCase())}
                  placeholder="e.g. KA-03-LM-4321"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-invalid={regMissing}
                  aria-describedby={regMissing ? "err-reg-no" : "hint-reg-no"}
                />
                {regNo && (
                  <button
                    type="button"
                    className="input-clear-btn"
                    onClick={() => onChangeRegNo("")}
                    aria-label="Clear vehicle registration"
                  >
                    <CloseIcon className="icon-xs" />
                  </button>
                )}
              </div>
              <span id="hint-reg-no" className="app-hint">
                {t.regHint}
              </span>
              {regMissing && (
                <span id="err-reg-no" className="app-error">
                  {t.regNoLabel}
                </span>
              )}
            </div>

            {error && (
              <div className="app-alert app-alert-error" role="alert">
                <AlertIcon className="icon-sm" />
                <div className="app-alert-body">
                  <span>{error}</span>
                  {error.includes("Unable to reach") && (
                    <button type="submit" className="app-alert-retry">
                      Retry
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="sticky-bottom-bar">
              <button type="submit" className="app-cta-btn app-cta-teal" disabled={busy}>
                <span>
                  {busy
                    ? mode === "file"
                      ? t.verifying
                      : t.findingClaim
                    : mode === "file"
                      ? t.verifyContinue
                      : t.viewStatus}
                </span>
                {!busy && <ArrowRightIcon className="icon-sm" />}
              </button>
            </div>
          </form>

          <div className="switch-flow-row">
            {mode === "file" ? (
              <button
                type="button"
                className="btn-link-muted"
                onClick={() => onSwitchMode("track")}
              >
                {t.switchToTrack}
              </button>
            ) : (
              <button
                type="button"
                className="btn-link-muted"
                onClick={() => onSwitchMode("file")}
              >
                {t.switchToFile}
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
