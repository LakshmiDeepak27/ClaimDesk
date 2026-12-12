import { DICTIONARIES } from "../i18n";
import { ArrowRightIcon, FilePlusIcon, HelpCircleIcon, RouteIcon } from "../icons";
import { HeroCarShieldIllustration } from "../illustrations";
import type { LanguageCode, WizardDraft } from "../types";
import { LanguageSelector } from "./LanguageSelector";

interface HomeViewProps {
  language: LanguageCode;
  draft: WizardDraft | null;
  onChangeLanguage: (lang: LanguageCode) => void;
  onStartFile: () => void;
  onStartTrack: () => void;
  onResumeDraft: () => void;
  onDiscardDraft: () => void;
  onOpenHelp: () => void;
}

export function HomeView({
  language,
  draft,
  onChangeLanguage,
  onStartFile,
  onStartTrack,
  onResumeDraft,
  onDiscardDraft,
  onOpenHelp,
}: HomeViewProps) {
  const t = DICTIONARIES[language];

  return (
    <main className="home-app-shell">
      <section className="home-hero-band">
        <div className="home-hero-inner">
          <div className="home-hero-copy">
            <h1>{t.heroTitle}</h1>
            <p>{t.heroSubtitle}</p>
            <span className="hero-accent-bar" aria-hidden="true" />
          </div>
          <div className="home-hero-art">
            <HeroCarShieldIllustration />
          </div>
        </div>
        <div className="home-lang-row">
          <LanguageSelector language={language} variant="bar" onChange={onChangeLanguage} />
        </div>
      </section>

      <div className="home-cards-wrap">
        {draft && (
          <section className="draft-app-card" aria-label={t.draftBannerTitle}>
            <div className="draft-copy">
              <strong>{t.draftBannerTitle}</strong>
              <span>{t.stepOf(draft.step, t.steps.length, t.steps[draft.step - 1])}</span>
            </div>
            <div className="draft-actions">
              <button type="button" className="btn-outline-sm" onClick={onDiscardDraft}>
                {t.discard}
              </button>
              <button type="button" className="btn-teal-sm" onClick={onResumeDraft}>
                {t.resumeDraft}
              </button>
            </div>
          </section>
        )}

        <section className="action-card-stack" aria-label="Choose an action">
          <button type="button" className="app-action-card" onClick={onStartFile}>
            <div className="app-action-icon icon-bg-teal">
              <FilePlusIcon className="icon-md" />
            </div>
            <div className="app-action-body">
              <h2>{t.fileClaimTitle}</h2>
              <p>{t.fileClaimDesc}</p>
            </div>
            <span className="chevron-circle chevron-teal" aria-hidden="true">
              <ArrowRightIcon className="icon-xs" />
            </span>
          </button>

          <button type="button" className="app-action-card" onClick={onStartTrack}>
            <div className="app-action-icon icon-bg-indigo">
              <RouteIcon className="icon-md" />
            </div>
            <div className="app-action-body">
              <h2>{t.trackClaimTitle}</h2>
              <p>{t.trackClaimDesc}</p>
            </div>
            <span className="chevron-circle chevron-slate" aria-hidden="true">
              <ArrowRightIcon className="icon-xs" />
            </span>
          </button>
        </section>

        <button type="button" className="support-strip-card" onClick={onOpenHelp}>
          <span className="support-icon-circle">
            <HelpCircleIcon className="icon-sm" />
          </span>
          <span className="support-copy">
            <strong>{t.guideTitle}</strong>
            <small>{t.guideDesc}</small>
          </span>
          <ArrowRightIcon className="icon-xs support-arrow" />
        </button>
      </div>
    </main>
  );
}
