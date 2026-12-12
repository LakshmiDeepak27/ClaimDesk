import { LANGUAGES } from "../i18n";
import { GlobeIcon } from "../icons";
import type { LanguageCode } from "../types";
import { SelectDropdown } from "./SelectDropdown";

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
    <SelectDropdown
      ariaLabel="Language"
      value={language}
      variant={variant === "dark" ? "dark" : "compact"}
      align="right"
      leadingIcon={<GlobeIcon className="icon-xs" />}
      options={LANGUAGES.map((l) => ({
        value: l.code,
        label: l.nativeName,
      }))}
      onChange={onChange}
    />
  );
}
