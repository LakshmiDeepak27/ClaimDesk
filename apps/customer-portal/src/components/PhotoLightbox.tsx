import { useEffect } from "react";
import { CloseIcon } from "../icons";

interface PhotoLightboxProps {
  src: string | null;
  caption?: string;
  onClose: () => void;
}

export function PhotoLightbox({ src, caption, onClose }: PhotoLightboxProps) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div className="lightbox-backdrop" role="presentation" onClick={onClose}>
      <div
        className="lightbox-card"
        role="dialog"
        aria-modal="true"
        aria-label={caption || "Damage photo preview"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lightbox-head">
          <span>{caption || "Damage photo"}</span>
          <button
            type="button"
            className="lightbox-close"
            onClick={onClose}
            aria-label="Close photo preview"
          >
            <CloseIcon className="icon-sm" />
          </button>
        </div>
        <div className="lightbox-img-wrap">
          <img src={src} alt={caption || "Vehicle damage"} />
        </div>
      </div>
    </div>
  );
}
