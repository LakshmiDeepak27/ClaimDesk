import "@google/model-viewer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon } from "../icons";
import type { PartType } from "../types";

export interface DamageZoneMeta {
  id: string;
  label: string;
  partType: PartType;
  group: "Front" | "Left" | "Rear" | "Right" | "Top & Glass";
  /** Verified surface coordinates on /models/compact-suv.glb (meters) */
  position: string;
  /** Outward surface normal for natural back-face hotspot fading */
  normal: string;
}

export const DAMAGE_ZONES: Record<string, DamageZoneMeta> = {
  front_bumper: {
    id: "front_bumper",
    label: "Front bumper",
    partType: "plastic",
    group: "Front",
    position: "-2.230m 0.450m 0.000m",
    normal: "-1 0 0",
  },
  front_grille: {
    id: "front_grille",
    label: "Front grille",
    partType: "plastic",
    group: "Front",
    position: "-2.200m 0.730m 0.000m",
    normal: "-1 0 0",
  },
  bonnet: {
    id: "bonnet",
    label: "Bonnet / Hood",
    partType: "metal",
    group: "Front",
    position: "-1.680m 1.095m 0.000m",
    normal: "-0.15 0.99 0",
  },
  left_headlight: {
    id: "left_headlight",
    label: "Left headlight",
    partType: "plastic",
    group: "Front",
    position: "-2.205m 0.870m 0.590m",
    normal: "-0.92 0.10 0.38",
  },
  right_headlight: {
    id: "right_headlight",
    label: "Right headlight",
    partType: "plastic",
    group: "Front",
    position: "-2.205m 0.870m -0.590m",
    normal: "-0.92 0.10 -0.38",
  },
  windshield: {
    id: "windshield",
    label: "Front windshield",
    partType: "glass",
    group: "Top & Glass",
    position: "-0.930m 1.365m 0.000m",
    normal: "-0.61 0.79 0",
  },
  roof: {
    id: "roof",
    label: "Panoramic roof",
    partType: "glass",
    group: "Top & Glass",
    position: "0.340m 1.665m 0.000m",
    normal: "0 1 0",
  },
  rear_windshield: {
    id: "rear_windshield",
    label: "Rear windshield",
    partType: "glass",
    group: "Top & Glass",
    position: "1.660m 1.380m 0.000m",
    normal: "0.54 0.84 0",
  },
  left_fender: {
    id: "left_fender",
    label: "Front left fender",
    partType: "metal",
    group: "Left",
    position: "-1.380m 0.870m 0.925m",
    normal: "-0.12 0.08 0.99",
  },
  left_doors: {
    id: "left_doors",
    label: "Left doors",
    partType: "metal",
    group: "Left",
    position: "0.120m 0.800m 0.925m",
    normal: "0 0.05 1",
  },
  left_mirror: {
    id: "left_mirror",
    label: "Left mirror",
    partType: "plastic",
    group: "Left",
    position: "-1.150m 1.245m 1.075m",
    normal: "-0.15 0.35 0.92",
  },
  left_quarter: {
    id: "left_quarter",
    label: "Rear left quarter",
    partType: "metal",
    group: "Left",
    position: "1.520m 0.880m 0.915m",
    normal: "0.15 0.08 0.98",
  },
  right_fender: {
    id: "right_fender",
    label: "Front right fender",
    partType: "metal",
    group: "Right",
    position: "-1.380m 0.870m -0.925m",
    normal: "-0.12 0.08 -0.99",
  },
  right_doors: {
    id: "right_doors",
    label: "Right doors",
    partType: "metal",
    group: "Right",
    position: "0.120m 0.800m -0.925m",
    normal: "0 0.05 -1",
  },
  right_mirror: {
    id: "right_mirror",
    label: "Right mirror",
    partType: "plastic",
    group: "Right",
    position: "-1.150m 1.245m -1.075m",
    normal: "-0.15 0.35 -0.92",
  },
  right_quarter: {
    id: "right_quarter",
    label: "Rear right quarter",
    partType: "metal",
    group: "Right",
    position: "1.520m 0.880m -0.915m",
    normal: "0.15 0.08 -0.98",
  },
  boot_tailgate: {
    id: "boot_tailgate",
    label: "Boot / Tailgate",
    partType: "metal",
    group: "Rear",
    position: "2.216m 0.950m 0.000m",
    normal: "1 0.08 0",
  },
  rear_bumper: {
    id: "rear_bumper",
    label: "Rear bumper",
    partType: "plastic",
    group: "Rear",
    position: "2.253m 0.545m 0.000m",
    normal: "1 0 0",
  },
  left_taillamp: {
    id: "left_taillamp",
    label: "Left tail lamp",
    partType: "plastic",
    group: "Rear",
    position: "2.210m 0.855m 0.630m",
    normal: "0.90 0.12 0.42",
  },
  right_taillamp: {
    id: "right_taillamp",
    label: "Right tail lamp",
    partType: "plastic",
    group: "Rear",
    position: "2.210m 0.855m -0.630m",
    normal: "0.90 0.12 -0.42",
  },
};

type CameraPresetId = "hero" | "front" | "left" | "rear" | "right";

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  orbit: string;
  azimuthDeg: number;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: "hero", label: "3/4 View", orbit: "-52deg 74deg 108%", azimuthDeg: -52 },
  { id: "front", label: "Front", orbit: "-90deg 78deg 106%", azimuthDeg: -90 },
  { id: "left", label: "Left", orbit: "0deg 78deg 108%", azimuthDeg: 0 },
  { id: "rear", label: "Rear", orbit: "90deg 78deg 106%", azimuthDeg: 90 },
  { id: "right", label: "Right", orbit: "180deg 78deg 108%", azimuthDeg: 180 },
];

type ModelViewerHandle = HTMLElement & {
  cameraOrbit?: string;
  getCameraOrbit?: () => { theta: number; phi: number; radius: number };
};

function hasWebGLSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

interface CarDamageSelectorProps {
  vehicleMakeModel: string;
  selectedZones: string[];
  onToggleZone: (zoneId: string) => void;
  onClearAll: () => void;
}

export function CarDamageSelector({
  vehicleMakeModel,
  selectedZones,
  onToggleZone,
  onClearAll,
}: CarDamageSelectorProps) {
  const viewerRef = useRef<ModelViewerHandle | null>(null);
  const webglSupported = useMemo(() => hasWebGLSupport(), []);

  const [fallback2D, setFallback2D] = useState(!webglSupported);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [modelFailed, setModelFailed] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>("hero");
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const [showPanelList, setShowPanelList] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedZones), [selectedZones]);

  useEffect(() => {
    const el = viewerRef.current;
    if (!el || fallback2D) return;

    const handleLoad = () => {
      setModelLoaded(true);
      setModelFailed(false);
    };
    const handleError = () => {
      setModelFailed(true);
      setFallback2D(true);
    };
    const handleCameraChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === "user-interaction") {
        setActivePreset(null);
      }
    };

    el.addEventListener("load", handleLoad);
    el.addEventListener("error", handleError);
    el.addEventListener("camera-change", handleCameraChange);

    return () => {
      el.removeEventListener("load", handleLoad);
      el.removeEventListener("error", handleError);
      el.removeEventListener("camera-change", handleCameraChange);
    };
  }, [fallback2D]);

  const applyPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset.id);
    const el = viewerRef.current;
    if (el) {
      el.setAttribute("camera-orbit", preset.orbit);
    }
  }, []);

  const rotateBy = useCallback((deltaDeg: number) => {
    setActivePreset(null);
    const el = viewerRef.current;
    if (!el) return;
    if (typeof el.getCameraOrbit === "function") {
      const cur = el.getCameraOrbit();
      const thetaDeg = Math.round((cur.theta * 180) / Math.PI) + deltaDeg;
      const phiDeg = Math.round((cur.phi * 180) / Math.PI);
      el.setAttribute("camera-orbit", `${thetaDeg}deg ${phiDeg}deg ${cur.radius.toFixed(2)}m`);
    } else {
      const current = activePreset
        ? CAMERA_PRESETS.find((p) => p.id === activePreset)?.azimuthDeg ?? -52
        : -52;
      el.setAttribute("camera-orbit", `${current + deltaDeg}deg 74deg 108%`);
    }
  }, [activePreset]);

  const renderFallback2D = () => {
    const zClass = (id: string) =>
      `fallback-zone ${selectedSet.has(id) ? "is-damaged" : ""} ${hoveredZone === id ? "is-hovered" : ""}`;
    const zProps = (id: string) => ({
      role: "button" as const,
      tabIndex: 0,
      "aria-pressed": selectedSet.has(id),
      "aria-label": `${DAMAGE_ZONES[id]?.label ?? id}${selectedSet.has(id) ? " (marked damaged)" : ""}`,
      className: zClass(id),
      onClick: () => onToggleZone(id),
      onMouseEnter: () => setHoveredZone(id),
      onMouseLeave: () => setHoveredZone((p) => (p === id ? null : p)),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggleZone(id);
        }
      },
    });

    return (
      <div className="car-fallback-2d">
        <svg viewBox="0 0 360 210" className="car-fallback-svg" role="img" aria-label="Top-down compact SUV damage schematic">
          <ellipse cx="180" cy="105" rx="158" ry="82" fill="#efe9fe" opacity="0.55" />
          {/* Left Side Wing Mirrors */}
          <g {...zProps("left_mirror")}>
            <rect x="116" y="34" width="16" height="10" rx="4" />
          </g>
          {/* Right Side Wing Mirrors */}
          <g {...zProps("right_mirror")}>
            <rect x="116" y="166" width="16" height="10" rx="4" />
          </g>

          {/* Left Doors / Fender / Quarter */}
          <g {...zProps("left_fender")}>
            <path d="M56 54c18-8 38-12 58-12v14H66c-6 0-10-1-10-2Z" />
          </g>
          <g {...zProps("left_doors")}>
            <rect x="116" y="42" width="112" height="15" rx="4" />
          </g>
          <g {...zProps("left_quarter")}>
            <path d="M230 42c24 0 46 4 64 12-1 2-5 3-10 3h-54V42Z" />
          </g>

          {/* Right Doors / Fender / Quarter */}
          <g {...zProps("right_fender")}>
            <path d="M56 156c18 8 38 12 58 12v-14H66c-6 0-10 1-10 2Z" />
          </g>
          <g {...zProps("right_doors")}>
            <rect x="116" y="153" width="112" height="15" rx="4" />
          </g>
          <g {...zProps("right_quarter")}>
            <path d="M230 168c24 0 46-4 64-12-1-2-5-3-10-3h-54v15Z" />
          </g>

          {/* Front Assembly */}
          <g {...zProps("front_bumper")}>
            <path d="M38 66c-10 20-10 58 0 78l14-6c-6-20-6-46 0-66l-14-6Z" />
          </g>
          <g {...zProps("front_grille")}>
            <rect x="44" y="88" width="10" height="34" rx="4" />
          </g>
          <g {...zProps("left_headlight")}>
            <rect x="46" y="64" width="14" height="16" rx="4" />
          </g>
          <g {...zProps("right_headlight")}>
            <rect x="46" y="130" width="14" height="16" rx="4" />
          </g>
          <g {...zProps("bonnet")}>
            <path d="M58 60h52l10 14v62l-10 14H58c-6-26-6-64 0-90Z" />
          </g>

          {/* Glass & Roof */}
          <g {...zProps("windshield")}>
            <path d="M114 66l30 8v62l-30 8-6-39 6-39Z" className="fallback-glass" />
          </g>
          <g {...zProps("roof")}>
            <rect x="148" y="70" width="90" height="70" rx="8" className="fallback-roof" />
          </g>
          <g {...zProps("rear_windshield")}>
            <path d="M242 74l32-8 6 39-6 39-32-8V74Z" className="fallback-glass" />
          </g>

          {/* Rear Assembly */}
          <g {...zProps("boot_tailgate")}>
            <path d="M278 62l22 6c6 20 6 54 0 74l-22 6c6-24 6-62 0-86Z" />
          </g>
          <g {...zProps("left_taillamp")}>
            <rect x="292" y="62" width="14" height="16" rx="4" />
          </g>
          <g {...zProps("right_taillamp")}>
            <rect x="292" y="132" width="14" height="16" rx="4" />
          </g>
          <g {...zProps("rear_bumper")}>
            <path d="M306 66l12 6c8 20 8 46 0 66l-12 6c6-20 6-58 0-78Z" />
          </g>

          <text x="16" y="109" fontSize="9" fontWeight="800" fill="#5C5385">FRONT</text>
          <text x="320" y="109" fontSize="9" fontWeight="800" fill="#5C5385">REAR</text>
        </svg>
      </div>
    );
  };

  return (
    <section className="car-damage-card" aria-label="Interactive 360 vehicle damage configurator">
      <div className="car-damage-head">
        <div>
          <span className="car-model-badge">{vehicleMakeModel}</span>
          <strong>Rotate 360° &amp; tap damaged areas</strong>
        </div>
        {selectedZones.length > 0 && (
          <button type="button" className="btn-link-sm" onClick={onClearAll}>
            Clear ({selectedZones.length})
          </button>
        )}
      </div>

      <div className="car-stage">
        <div className="car-stage-top">
          <span className="car-hint-pill">
            {hoveredZone
              ? DAMAGE_ZONES[hoveredZone]?.label
              : fallback2D
                ? "Tap any vehicle panel"
                : "Drag 360° to inspect · Tap dots"}
          </span>
          <div className="car-stage-actions">
            {!fallback2D && (
              <div className="rotate-nudge-group">
                <button
                  type="button"
                  className="rotate-nudge-btn"
                  aria-label="Rotate vehicle left 45 degrees"
                  onClick={() => rotateBy(-45)}
                >
                  ⟲
                </button>
                <button
                  type="button"
                  className="rotate-nudge-btn"
                  aria-label="Rotate vehicle right 45 degrees"
                  onClick={() => rotateBy(45)}
                >
                  ⟳
                </button>
              </div>
            )}
            {webglSupported && !modelFailed && (
              <button
                type="button"
                className="car-mode-toggle"
                onClick={() => setFallback2D((v) => !v)}
              >
                {fallback2D ? "3D view" : "2D plan"}
              </button>
            )}
          </div>
        </div>

        {fallback2D ? (
          renderFallback2D()
        ) : (
          <div className="car-3d-viewport">
            {!modelLoaded && (
              <div className="car-3d-loader" aria-live="polite">
                <span className="car-loader-spinner" aria-hidden="true" />
                <span>Loading 3D studio vehicle…</span>
              </div>
            )}
            <model-viewer
              ref={viewerRef as React.RefObject<HTMLElement>}
              className="car-model-viewer"
              src="/models/compact-suv.glb"
              alt={`Illustrative 3D compact SUV representing ${vehicleMakeModel}`}
              camera-controls
              touch-action="pan-y"
              interaction-prompt="none"
              bounds="tight"
              camera-target="0m 0.72m 0m"
              camera-orbit="-52deg 74deg 108%"
              min-camera-orbit="auto 22deg 90%"
              max-camera-orbit="auto 86deg 145%"
              field-of-view="28deg"
              min-field-of-view="22deg"
              max-field-of-view="38deg"
              environment-image="neutral"
              tone-mapping="aces"
              shadow-intensity="1.05"
              shadow-softness="0.82"
              exposure="1.06"
              interpolation-decay="120"
            >
              {Object.values(DAMAGE_ZONES).map((zone) => {
                const damaged = selectedSet.has(zone.id);
                const hovered = hoveredZone === zone.id;
                return (
                  <button
                    key={zone.id}
                    type="button"
                    slot={`hotspot-${zone.id}`}
                    data-position={zone.position}
                    data-normal={zone.normal}
                    className={`car-hotspot ${damaged ? "is-damaged" : ""} ${hovered ? "is-hovered" : ""}`}
                    aria-pressed={damaged}
                    aria-label={`${zone.label}${damaged ? " (damaged)" : ""}`}
                    onClick={() => onToggleZone(zone.id)}
                    onMouseEnter={() => setHoveredZone(zone.id)}
                    onMouseLeave={() => setHoveredZone((p) => (p === zone.id ? null : p))}
                    onFocus={() => setHoveredZone(zone.id)}
                    onBlur={() => setHoveredZone((p) => (p === zone.id ? null : p))}
                  >
                    <span className="hotspot-dot" aria-hidden="true" />
                    {(damaged || hovered) && (
                      <span className="hotspot-label">{zone.label}</span>
                    )}
                  </button>
                );
              })}
            </model-viewer>
          </div>
        )}

        {!fallback2D && (
          <div className="car-angle-tabs-5" role="tablist" aria-label="Vehicle camera presets">
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={activePreset === preset.id}
                className={`car-angle-pill ${activePreset === preset.id ? "is-active" : ""}`}
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        <p className="car-illustrative-note">
          Illustrative compact SUV · Marked areas carry into damage photos &amp; adjuster review.
        </p>
      </div>

      {selectedZones.length > 0 ? (
        <div className="damaged-chips-wrap">
          {selectedZones.map((zoneId) => (
            <button
              key={zoneId}
              type="button"
              className="damaged-chip"
              onClick={() => onToggleZone(zoneId)}
              aria-label={`Remove ${DAMAGE_ZONES[zoneId]?.label ?? zoneId}`}
            >
              <span>{DAMAGE_ZONES[zoneId]?.label ?? zoneId}</span>
              <CloseIcon className="icon-xs" />
            </button>
          ))}
        </div>
      ) : (
        <p className="car-empty-hint">
          Rotate the vehicle and tap the glowing purple markers on any impacted panels.
        </p>
      )}

      <div className="panel-picker-toggle-row">
        <button
          type="button"
          className="btn-link-sm"
          onClick={() => setShowPanelList((v) => !v)}
        >
          {showPanelList ? "Hide full panel list" : "Or pick from full panel list"}
        </button>
      </div>

      {showPanelList && (
        <div className="quick-panel-list">
          {Object.values(DAMAGE_ZONES).map((zone) => {
            const active = selectedSet.has(zone.id);
            return (
              <button
                key={zone.id}
                type="button"
                aria-pressed={active}
                className={`quick-panel-pill ${active ? "is-damaged" : ""}`}
                onClick={() => onToggleZone(zone.id)}
              >
                {zone.label}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
