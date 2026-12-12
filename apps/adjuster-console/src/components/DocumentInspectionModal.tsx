import { useEffect, useRef, useState } from "react";
import type { ClaimDocument, DocType, EvidenceValidationStatus } from "../api";

interface DocumentInspectionModalProps {
  documentItem: ClaimDocument;
  docLabel: string;
  saving?: boolean;
  onValidateDocument?: (
    docId: number,
    status: EvidenceValidationStatus,
    reviewRemark?: string,
  ) => void;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5];

const VALIDATION_OPTIONS: Array<{ value: EvidenceValidationStatus; label: string }> = [
  { value: "valid", label: "Valid" },
  { value: "unclear", label: "Unclear" },
  { value: "duplicate", label: "Duplicate" },
  { value: "irrelevant", label: "Irrelevant" },
  { value: "needs_reupload", label: "Needs re-upload" },
];

function formatBytes(sizeBytes?: number | null): string | null {
  if (typeof sizeBytes !== "number" || sizeBytes < 0) return null;
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export function getDocLabel(docType: DocType): string {
  switch (docType) {
    case "RC":
      return "Registration certificate";
    case "DRIVING_LICENCE":
      return "Driving licence";
    case "REPAIR_ESTIMATE":
      return "Repair estimate";
    case "PHOTOS":
      return "Damage photographs";
    case "FIR":
      return "Police FIR copy";
    case "BOTH_KEYS":
      return "Both vehicle keys";
    default:
      return docType;
  }
}

export function DocumentInspectionModal({
  documentItem,
  docLabel,
  saving = false,
  onValidateDocument,
  onClose,
}: DocumentInspectionModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const fileUrl = documentItem.file_url ?? "";
  const isPdf =
    documentItem.mime_type === "application/pdf" ||
    Boolean(documentItem.file_name?.toLowerCase().endsWith(".pdf"));
  const isImage =
    !isPdf &&
    (Boolean(documentItem.mime_type?.startsWith("image/")) ||
      /\.(jpe?g|png|webp)$/i.test(documentItem.file_name ?? ""));
  const sizeLabel = formatBytes(documentItem.size_bytes);
  const downloadUrl = fileUrl
    ? `${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`
    : "";

  useEffect(() => {
    setZoom(1);
    setRotation(0);
  }, [documentItem.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        onClose();
      } else if (isImage && (e.key === "+" || e.key === "=")) {
        setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))));
      } else if (isImage && e.key === "-") {
        setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))));
      } else if (isImage && (e.key === "r" || e.key === "R")) {
        setRotation((r) => (r + 90) % 360);
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [isImage, onClose]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (cardRef.current?.requestFullscreen) {
        await cardRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen denied or unsupported; modal still works normally
    }
  };

  if (!fileUrl) return null;

  return (
    <div className="ops-lightbox" role="presentation" onClick={onClose}>
      <div
        ref={cardRef}
        className={`ops-lightbox-card ${isFullscreen ? "is-fullscreen" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Inspecting ${docLabel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ops-lightbox-head">
          <div className="lightbox-file-meta">
            <strong>
              {docLabel} — {documentItem.file_name || "Uploaded file"}
            </strong>
            <span>
              {sizeLabel ? `${sizeLabel} · ` : ""}
              {documentItem.mime_type || "document"}
              {documentItem.uploaded_at ? ` · Uploaded ${documentItem.uploaded_at}` : ""}
            </span>
          </div>

          <div className="lightbox-toolbar">
            {isImage && (
              <div className="zoom-controls" role="group" aria-label="Zoom controls">
                <button
                  type="button"
                  className="ops-mini-btn"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                  disabled={zoom <= 1}
                  aria-label="Zoom out"
                >
                  −
                </button>
                {ZOOM_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    className={`ops-mini-btn ${zoom === step ? "is-active" : ""}`}
                    onClick={() => setZoom(step)}
                  >
                    {Math.round(step * 100)}%
                  </button>
                ))}
                <button
                  type="button"
                  className="ops-mini-btn"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
                  disabled={zoom >= 2.5}
                  aria-label="Zoom in"
                >
                  +
                </button>
                <button
                  type="button"
                  className="ops-mini-btn"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  title="Rotate 90° clockwise (R)"
                >
                  Rotate 90°
                </button>
              </div>
            )}
            <a
              className="ops-mini-btn doc-action-link"
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open tab
            </a>
            <a
              className="ops-mini-btn doc-action-link"
              href={downloadUrl}
              download={documentItem.file_name || undefined}
            >
              Download
            </a>
            <button type="button" className="ops-mini-btn" onClick={() => void toggleFullscreen()}>
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={onClose}
              aria-label="Close document viewer"
            >
              ×
            </button>
          </div>
        </div>

        <div className={`ops-lightbox-stage ${isPdf ? "is-pdf-stage" : ""}`}>
          {isPdf ? (
            <iframe
              className="doc-pdf-frame"
              src={fileUrl}
              title={documentItem.file_name || docLabel}
            />
          ) : isImage ? (
            <div className="ops-lightbox-canvas">
              <img
                src={fileUrl}
                alt={`${docLabel} — ${documentItem.file_name || "Document"}`}
                style={{
                  transform: `rotate(${rotation}deg) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
              />
            </div>
          ) : (
            <div className="doc-unsupported-preview">
              <p>Preview unavailable for this file type.</p>
              <a
                className="ops-primary doc-action-link"
                href={downloadUrl}
                download={documentItem.file_name || undefined}
              >
                Download file
              </a>
            </div>
          )}
        </div>

        <div className="ops-lightbox-footer">
          <div className="lightbox-step-group">
            <span className="subtle">
              {documentItem.reviewed_at
                ? `Last reviewed ${documentItem.reviewed_at} by ${documentItem.reviewed_by || "officer"}`
                : "Not yet reviewed"}
            </span>
          </div>

          {onValidateDocument && (
            <div className="lightbox-validate-bar" role="group" aria-label="Mark document validation state">
              <span className="subtle">Validation:</span>
              {VALIDATION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={saving}
                  className={`ev-val-pill ev-${opt.value} ${documentItem.validation_status === opt.value ? "is-selected" : ""}`}
                  onClick={() => onValidateDocument(documentItem.id, opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
