import { useEffect, useRef, useState } from "react";
import type { ClaimPhoto } from "../api";

interface PhotoInspectionModalProps {
  photos: ClaimPhoto[];
  initialIndex: number;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5];

export function PhotoInspectionModal({
  photos,
  initialIndex,
  onClose,
}: PhotoInspectionModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1)),
  );
  const [zoom, setZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const current = photos[index];

  useEffect(() => {
    setZoom(1);
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        onClose();
      } else if (e.key === "ArrowLeft" && index > 0) {
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight" && index < photos.length - 1) {
        setIndex((i) => Math.min(photos.length - 1, i + 1));
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))));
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
  }, [index, photos.length, onClose]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (cardRef.current?.requestFullscreen) {
        await cardRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen denied or unsupported; modal still expands cleanly
    }
  };

  if (!current) return null;

  return (
    <div className="ops-lightbox" role="presentation" onClick={onClose}>
      <div
        ref={cardRef}
        className={`ops-lightbox-card ${isFullscreen ? "is-fullscreen" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`Inspecting ${current.file_name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ops-lightbox-head">
          <div className="lightbox-file-meta">
            <strong>{current.file_name}</strong>
            <span>
              {index + 1} / {photos.length} · Uploaded {current.uploaded_at}
            </span>
          </div>

          <div className="lightbox-toolbar">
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
            </div>
            <button type="button" className="ops-mini-btn" onClick={() => void toggleFullscreen()}>
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={onClose}
              aria-label="Close photo inspector"
            >
              ×
            </button>
          </div>
        </div>

        <div className="ops-lightbox-stage">
          <div className="ops-lightbox-canvas">
            <img
              src={current.url}
              alt={current.file_name}
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: "center center",
              }}
            />
          </div>
        </div>

        {photos.length > 1 && (
          <div className="ops-lightbox-footer">
            <button
              type="button"
              className="ops-mini-btn"
              disabled={index === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              ← Previous photo
            </button>
            <span className="subtle">Tip: Use ←/→ keys to step photos, +/- to zoom</span>
            <button
              type="button"
              className="ops-mini-btn"
              disabled={index >= photos.length - 1}
              onClick={() => setIndex((i) => Math.min(photos.length - 1, i + 1))}
            >
              Next photo →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
