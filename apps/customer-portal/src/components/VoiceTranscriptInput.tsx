import { useEffect, useRef, useState } from "react";
import { getSpeechLocale, LANGUAGES, type TranslationDict } from "../i18n";
import { AlertIcon, CheckCircleIcon, MicIcon, StopIcon } from "../icons";
import type { LanguageCode } from "../types";
import { SelectDropdown } from "./SelectDropdown";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type MicState = "idle" | "requesting" | "listening" | "processing" | "denied" | "error" | "unsupported";

interface VoiceTranscriptInputProps {
  id: string;
  uiLanguage: LanguageCode;
  speechLanguage: LanguageCode;
  t: TranslationDict;
  value: string;
  confirmed: boolean;
  usedVoiceInput: boolean;
  placeholder: string;
  maxLength?: number;
  onChangeSpeechLanguage: (lang: LanguageCode) => void;
  onChangeConfirmed: (confirmed: boolean) => void;
  onVoiceUsed: () => void;
  onChange: (nextValue: string) => void;
}

export function VoiceTranscriptInput({
  id,
  speechLanguage,
  t,
  value,
  confirmed,
  usedVoiceInput,
  placeholder,
  maxLength = 500,
  onChangeSpeechLanguage,
  onChangeConfirmed,
  onVoiceUsed,
  onChange,
}: VoiceTranscriptInputProps) {
  const speechLocale = getSpeechLocale(speechLanguage);
  const ctorAvailable = getSpeechCtor() !== null;

  const [audioConsent, setAudioConsent] = useState(false);
  const [micState, setMicState] = useState<MicState>(ctorAvailable ? "idle" : "unsupported");
  const [interimText, setInterimText] = useState("");
  const [micError, setMicError] = useState("");

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    return () => {
      try {
        recRef.current?.abort();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return;
    let cancelled = false;
    let permStatus: PermissionStatus | null = null;
    const syncState = () => {
      if (cancelled || !permStatus) return;
      if (permStatus.state === "granted") {
        setMicState((prev) => (prev === "denied" ? "idle" : prev));
        setMicError("");
      }
    };
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (cancelled) return;
        permStatus = status;
        status.addEventListener("change", syncState);
      })
      .catch(() => {
        // Permissions API for microphone isn't supported on every mobile browser
      });
    return () => {
      cancelled = true;
      permStatus?.removeEventListener("change", syncState);
    };
  }, []);

  useEffect(() => {
    if (recRef.current && micState === "listening") {
      try {
        recRef.current.stop();
      } catch {
        // ignore
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechLanguage]);

  const startListening = async () => {
    if (!audioConsent) {
      setMicState("error");
      setMicError("Confirm browser speech-to-text consent above before using microphone input.");
      return;
    }

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setMicState("error");
      setMicError(t.voiceInsecureContext);
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setMicState("unsupported");
      return;
    }

    setMicError("");
    setInterimText("");
    onChangeConfirmed(false);

    if (navigator.mediaDevices?.getUserMedia) {
      setMicState("requesting");
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        const errName = err instanceof DOMException ? err.name : "";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError" || errName === "SecurityError") {
          setMicState("denied");
          setMicError(t.voicePermissionDenied);
        } else {
          setMicState("error");
          setMicError(t.voiceErrorGeneric);
        }
        return;
      } finally {
        stream?.getTracks().forEach((track) => track.stop());
      }
    }

    try {
      const rec = new Ctor();
      rec.lang = speechLocale;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onstart = () => {
        onVoiceUsed();
        setMicState("listening");
      };

      rec.onresult = (event) => {
        let interim = "";
        let finalized = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? "";
          if (result.isFinal) {
            finalized += (finalized ? " " : "") + text.trim();
          } else {
            interim += (interim ? " " : "") + text;
          }
        }
        setInterimText(interim.trim());
        if (finalized) {
          const existing = valueRef.current.trim();
          const combined = (existing ? `${existing} ${finalized}` : finalized).slice(0, maxLength);
          onChange(combined);
          onChangeConfirmed(false);
        }
      };

      rec.onerror = (event) => {
        setInterimText("");
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setMicState("denied");
          setMicError(t.voicePermissionDenied);
        } else if (event.error === "aborted") {
          setMicState("idle");
        } else {
          setMicState("error");
          setMicError(t.voiceErrorGeneric);
        }
      };

      rec.onend = () => {
        setInterimText("");
        setMicState((prev) => (prev === "listening" || prev === "processing" ? "idle" : prev));
        recRef.current = null;
      };

      recRef.current = rec;
      rec.start();
    } catch {
      setMicState("error");
      setMicError(t.voiceErrorGeneric);
    }
  };

  const stopListening = () => {
    if (!recRef.current) {
      setMicState("idle");
      return;
    }
    setMicState("processing");
    try {
      recRef.current.stop();
    } catch {
      setMicState("idle");
    }
  };

  const hasNonAscii = /[^\x00-\x7F]/.test(value);
  const requiresConfirmation =
    value.trim().length > 0 && (speechLanguage !== "en" || hasNonAscii || usedVoiceInput);

  return (
    <div className="voice-input-shell">
      {/* Separate Transcript / Speech Language Selector */}
      <div className="voice-lang-split-row">
        <label htmlFor={`${id}-speech-lang`} className="voice-split-label">
          Statement / speech language
        </label>
        <SelectDropdown
          id={`${id}-speech-lang`}
          ariaLabel="Statement or speech language"
          value={speechLanguage}
          variant="field"
          options={LANGUAGES.map((l) => ({
            value: l.code,
            label: `${l.nativeName} (${getSpeechLocale(l.code)})`,
          }))}
          onChange={(nextLang) => {
            onChangeSpeechLanguage(nextLang);
            onChangeConfirmed(false);
          }}
        />
      </div>

      {/* Explicit Consent before External Browser Audio Processing */}
      {micState !== "unsupported" && (
        <label className="voice-consent-box">
          <input
            type="checkbox"
            checked={audioConsent}
            onChange={(e) => {
              setAudioConsent(e.target.checked);
              if (e.target.checked) setMicError("");
            }}
          />
          <span>
            {t.voiceDisclosure(speechLocale)} <strong>Consent to browser voice-to-text</strong>
          </span>
        </label>
      )}

      <div className="voice-toolbar">
        {micState === "unsupported" ? (
          <div className="voice-status-banner voice-status-muted" role="status">
            <AlertIcon className="icon-xs" />
            <span>{t.voiceUnsupported}</span>
          </div>
        ) : (
          <div className="voice-controls-row">
            <button
              type="button"
              className={`voice-mic-btn ${micState === "listening" ? "is-listening" : ""}`}
              onClick={micState === "listening" ? stopListening : startListening}
              aria-pressed={micState === "listening"}
              disabled={micState === "requesting"}
            >
              {micState === "listening" ? (
                <>
                  <StopIcon className="icon-sm" />
                  <span>{t.voiceStop}</span>
                </>
              ) : (
                <>
                  <MicIcon className="icon-sm" />
                  <span>{t.voiceStart}</span>
                </>
              )}
            </button>
            <span className="voice-locale-pill">{speechLocale}</span>
            {micState === "requesting" && (
              <span className="voice-live-pill" role="status" aria-live="polite">
                {t.voiceRequesting}
              </span>
            )}
            {micState === "listening" && (
              <span className="voice-live-pill" role="status" aria-live="polite">
                <i className="rec-dot" aria-hidden="true" />
                {t.voiceListening}
              </span>
            )}
            {micState === "processing" && (
              <span className="voice-live-pill" role="status" aria-live="polite">
                {t.voiceProcessing}
              </span>
            )}
          </div>
        )}
      </div>

      {interimText && (
        <div className="voice-interim-box" aria-live="polite">
          <span>{interimText}</span>
        </div>
      )}

      {(micState === "denied" || micState === "error") && micError && (
        <div className="app-alert app-alert-error" role="alert">
          <AlertIcon className="icon-sm" />
          <div className="app-alert-body">
            <span>{micError}</span>
            <button type="button" className="app-alert-retry" onClick={startListening}>
              {t.voiceRetry}
            </button>
          </div>
        </div>
      )}

      <div className="textarea-counter-wrap">
        <textarea
          id={id}
          rows={4}
          maxLength={maxLength}
          value={value}
          onChange={(e) => {
            onChangeConfirmed(false);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
        />
        <span className="char-counter">
          {value.length} / {maxLength}
        </span>
      </div>

      {requiresConfirmation && (
        <div className={`voice-confirm-row ${confirmed ? "is-confirmed" : "is-pending"}`}>
          <span className="app-hint">{t.voiceReviewNote}</span>
          <button
            type="button"
            className={`quick-pill ${confirmed ? "is-active" : ""}`}
            aria-pressed={confirmed}
            onClick={() => onChangeConfirmed(!confirmed)}
          >
            <CheckCircleIcon className="icon-xs" />
            <span>{confirmed ? t.voiceConfirmed : "Confirm original statement"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
