import { useEffect } from "react";
import { CLAIM_TYPE_OPTIONS, DOC_META, REQUIRED_DOCS_BY_TYPE } from "../constants";
import { CloseIcon, ShieldIcon } from "../icons";

interface HelpSheetProps {
  open: boolean;
  topic: "general" | "incident-types";
  onClose: () => void;
}

export function HelpSheet({ open, topic, onClose }: HelpSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="help-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <div className="sheet-title-wrap">
            <ShieldIcon className="icon-sm sheet-shield" />
            <h2 id="help-sheet-title">
              {topic === "incident-types" ? "Choosing the right incident type" : "Claim filing guide"}
            </h2>
          </div>
          <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Close guide">
            <CloseIcon className="icon-sm" />
          </button>
        </div>

        <div className="sheet-body">
          {topic === "incident-types" ? (
            <div className="guide-list">
              {CLAIM_TYPE_OPTIONS.map((opt) => (
                <div className="guide-item" key={opt.value}>
                  <strong>{opt.label}</strong>
                  <p>{opt.hint}</p>
                  <small>
                    Usually needed:{" "}
                    {REQUIRED_DOCS_BY_TYPE[opt.value].map((d) => DOC_META[d].label).join(", ")}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            <div className="guide-list">
              <div className="guide-item">
                <strong>Policy verification</strong>
                <p>
                  Use your policy number (e.g. <code>MP-1006</code>) and vehicle registration (with or
                  without hyphens, e.g. <code>KA-03-LM-4321</code>).
                </p>
              </div>
              <div className="guide-item">
                <strong>Missing documents or photos?</strong>
                <p>
                  You can still file your claim right away. Any missing documents, photos, or
                  garage estimates can be added anytime from the tracking screen.
                </p>
              </div>
              <div className="guide-item">
                <strong>Cashless vs reimbursement garages</strong>
                <p>
                  Network garages support cashless repairs where approved repair costs go directly
                  to the workshop. At non-network garages, you pay and submit the invoice.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="sheet-foot">
          <button type="button" className="app-cta-btn app-cta-teal" onClick={onClose}>
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}
