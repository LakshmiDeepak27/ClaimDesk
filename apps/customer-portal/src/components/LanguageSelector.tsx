import { LANGUAGES } from "../i18n";
import { GlobeIcon } from "../icons";
import type { LanguageCode } from "../types";

interface LanguageSelectorProps {
  language: LanguageCode;
  variant?: "light" | "dark" | "bar";
  onChange: (lang: LanguageCode) => void;
}

export function LanguageSelector({
  language,
  variant = "light",
  onChange,
}: LanguageSelectorProps) {
  if (variant === "bar") {
    return (
      <div className="lang-bar" role="group" aria-label="Choose language">
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            className={`lang-pill ${language === l.code ? "is-active" : ""}`}
            aria-pressed={language === l.code}
            onClick={() => onChange(l.code)}
          >
            {l.nativeName}
          </button>
        ))}
      </div>
    );
  }

  return (
    <label className={`lang-select-wrap ${variant === "dark" ? "is-dark" : ""}`}>
      <GlobeIcon className="icon-xs" />
      <select
        aria-label="Language"
        value={language}
        onChange={(e) => onChange(e.target.value as LanguageCode)}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.nativeName}
          </option>
        ))}
      </select>
    </label>
  );
}
