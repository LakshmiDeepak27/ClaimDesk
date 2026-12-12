import { useCallback, useEffect, useRef, useState } from "react";
import { translateTextPreview } from "../api";
import { getSpeechLocale, type TranslationDict } from "../i18n";
import { AlertIcon, CheckCircleIcon, MicIcon, StopIcon } from "../icons";
import type { LanguageCode } from "../types";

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

function detectClientScript(text: string): { code: string; label: string; isNonAscii: boolean } {
  if (/[\u0C00-\u0C7F]/.test(text)) return { code: "te", label: "Telugu", isNonAscii: true };
  if (/[\u0900-\u097F]/.test(text)) return { code: "hi", label: "Hindi", isNonAscii: true };
  if (/[\u0C80-\u0CFF]/.test(text)) return { code: "kn", label: "Kannada", isNonAscii: true };
  if (/[\u0B80-\u0BFF]/.test(text)) return { code: "ta", label: "Tamil", isNonAscii: true };
  if (/[\u0D00-\u0D7F]/.test(text)) return { code: "ml", label: "Malayalam", isNonAscii: true };
  if (/[\u0980-\u09FF]/.test(text)) return { code: "bn", label: "Bengali", isNonAscii: true };
  if (/[\u0A80-\u0AFF]/.test(text)) return { code: "gu", label: "Gujarati", isNonAscii: true };
  if (/[\u0A00-\u0A7F]/.test(text)) return { code: "pa", label: "Punjabi", isNonAscii: true };
  if (/[\u0600-\u06FF]/.test(text)) return { code: "ar", label: "Arabic", isNonAscii: true };
  if (/[\u0400-\u04FF]/.test(text)) return { code: "ru", label: "Russian", isNonAscii: true };
  if (/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(text)) {
    return { code: "auto", label: "East Asian", isNonAscii: true };
  }
  if (/[^\x00-\x7F]/.test(text)) return { code: "auto", label: "Detected language", isNonAscii: true };
  return { code: "en", label: "English", isNonAscii: false };
}

type MicState = "idle" | "requesting" | "listening" | "processing" | "denied" | "error" | "unsupported";
type PreviewTranslationState = "idle" | "loading" | "ready" | "unconfigured" | "error";

interface VoiceTranscriptInputProps {
  id: string;
  language: LanguageCode;
  t: TranslationDict;
  value: string;
  placeholder: string;
  maxLength?: number;
  onChange: (nextValue: string) => void;
}

export function VoiceTranscriptInput({
  id,
  language,
  t,
  value,
  placeholder,
  maxLength = 500,
  onChange,
}: VoiceTranscriptInputProps) {
  const speechLocale = getSpeechLocale(language);
  const ctorAvailable = getSpeechCtor() !== null;

  const [micState, setMicState] = useState<MicState>(ctorAvailable ? "idle" : "unsupported");
  const [interimText, setInterimText] = useState("");
  const [micError, setMicError] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const [transState, setTransState] = useState<PreviewTranslationState>("idle");
  const [englishPreview, setEnglishPreview] = useState("");
  const [detectedLabel, setDetectedLabel] = useState("");
  const [transNote, setTransNote] = useState("");

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const lastTranslatedRef = useRef("");
  const reqSeqRef = useRef(0);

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
  }, [language]);

  const translateNow = useCallback(
    async (rawText: string, force = false) => {
      const clean = rawText.trim();
      if (clean.length < 2) {
        setTransState("idle");
        setEnglishPreview("");
        setTransNote("");
        return;
      }

      const script = detectClientScript(clean);
      const sourceHint = script.code !== "en" ? script.code : language !== "en" ? language : "auto";
      const cacheKey = `${sourceHint}:${clean}`;
      if (!force && lastTranslatedRef.current === cacheKey && transState === "ready") {
        return;
      }

      const seq = ++reqSeqRef.current;
      setTransState("loading");
      setDetectedLabel(script.label);
      setTransNote("");

      try {
        const res = await translateTextPreview(clean, sourceHint, force);
        if (reqSeqRef.current !== seq) return;

        if (res.translation_status === "COMPLETED" && res.english_translation) {
          lastTranslatedRef.current = cacheKey;
          setEnglishPreview(res.english_translation);
          setDetectedLabel(res.detected_label || script.label);
          setTransState("ready");
          return;
        }

        if (res.translation_status === "UNCONFIGURED") {
          setEnglishPreview("");
          setTransNote(t.voiceTranslateUnconfigured);
          setTransState("unconfigured");
          return;
        }

        setEnglishPreview("");
        setTransNote(res.translation_error || t.voiceTranslateFailed);
        setTransState("error");
      } catch {
        if (reqSeqRef.current !== seq) return;
        setEnglishPreview("");
        setTransNote(t.voiceTranslateFailed);
        setTransState("error");
      }
    },
    [language, t.voiceTranslateFailed, t.voiceTranslateUnconfigured, transState],
  );

  // Automatically translate into English after a short pause whenever non-English text is entered
  useEffect(() => {
    const clean = value.trim();
    if (!clean) {
      setTransState("idle");
      setEnglishPreview("");
      setTransNote("");
      lastTranslatedRef.current = "";
      return;
    }

    const script = detectClientScript(clean);
    const shouldAutoTranslate = script.isNonAscii || (language !== "en" && clean.length >= 4);
    if (!shouldAutoTranslate) return;

    const timer = window.setTimeout(() => {
      void translateNow(clean, false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [value, language, translateNow]);

  const startListening = async () => {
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
    setConfirmed(false);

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
          if (language !== "en" || detectClientScript(combined).isNonAscii) {
            void translateNow(combined, false);
          }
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

  const scriptInfo = detectClientScript(value);
  const showTranslateButton = value.trim().length >= 2;

  return (
    <div className="voice-input-shell">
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
            {showTranslateButton && (
              <button
                type="button"
                className="voice-translate-btn"
                onClick={() => void translateNow(value, true)}
                disabled={transState === "loading"}
              >
                {transState === "loading" ? t.voiceTranslating : t.voiceTranslateBtn}
              </button>
            )}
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
            setConfirmed(false);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
        />
        <span className="char-counter">
          {value.length} / {maxLength}
        </span>
      </div>

      {(transState !== "idle" || scriptInfo.isNonAscii) && value.trim().length > 0 && (
        <div className="voice-translation-card" aria-live="polite">
          <div className="voice-translation-head">
            <span className="voice-translation-title">{t.voiceEnglishLabel}</span>
            <span className="voice-translation-badge">
              {detectedLabel || scriptInfo.label} → EN
            </span>
          </div>

          {transState === "loading" && (
            <p className="voice-translation-status">{t.voiceTranslating}</p>
          )}

          {transState === "ready" && englishPreview && (
            <>
              <p className="voice-translation-text">{englishPreview}</p>
              <div className="voice-translation-actions">
                <button
                  type="button"
                  className="quick-pill"
                  onClick={() => {
                    onChange(englishPreview.slice(0, maxLength));
                    setTransState("idle");
                  }}
                >
                  {t.voiceUseEnglish}
                </button>
                <button
                  type="button"
                  className="btn-link-sm"
                  onClick={() => void translateNow(value, true)}
                >
                  Refresh
                </button>
              </div>
            </>
          )}

          {(transState === "unconfigured" || transState === "error") && transNote && (
            <div className="voice-translation-fallback">
              <p className="voice-translation-status">{transNote}</p>
              <button
                type="button"
                className="btn-link-sm"
                onClick={() => void translateNow(value, true)}
              >
                {t.voiceTranslateBtn}
              </button>
            </div>
          )}
        </div>
      )}

      {value.trim().length > 0 && (language !== "en" || scriptInfo.isNonAscii) && (
        <div className="voice-confirm-row">
          <span className="app-hint">{t.voiceReviewNote}</span>
          <button
            type="button"
            className={`quick-pill ${confirmed ? "is-active" : ""}`}
            aria-pressed={confirmed}
            onClick={() => {
              const next = !confirmed;
              setConfirmed(next);
              if (next) {
                void translateNow(value, false);
              }
            }}
          >
            <CheckCircleIcon className="icon-xs" />
            <span>{t.voiceConfirmed}</span>
          </button>
        </div>
      )}

      <p className="voice-disclosure">{t.voiceDisclosure(speechLocale)}</p>
    </div>
  );
}
