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
  position?: string;
  /** Outward surface normal for natural back-face hotspot fading */
  normal?: string;
}

type RegionVisualKind = "body" | "trim" | "glass" | "headlight" | "taillight" | "wheel";

interface SvgPartRegion {
  id: string;
  label: string;
  d: string;
  cx: number;
  cy: number;
  kind: RegionVisualKind;
  detailPaths?: string[];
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
  left_front_door: {
    id: "left_front_door",
    label: "Left front door",
    partType: "metal",
    group: "Left",
  },
  left_rear_door: {
    id: "left_rear_door",
    label: "Left rear door",
    partType: "metal",
    group: "Left",
  },
  right_front_door: {
    id: "right_front_door",
    label: "Right front door",
    partType: "metal",
    group: "Right",
  },
  right_rear_door: {
    id: "right_rear_door",
    label: "Right rear door",
    partType: "metal",
    group: "Right",
  },
  front_left_wheel: {
    id: "front_left_wheel",
    label: "Front left wheel",
    partType: "rubber",
    group: "Left",
  },
  front_right_wheel: {
    id: "front_right_wheel",
    label: "Front right wheel",
    partType: "rubber",
    group: "Right",
  },
  rear_left_wheel: {
    id: "rear_left_wheel",
    label: "Rear left wheel",
    partType: "rubber",
    group: "Left",
  },
  rear_right_wheel: {
    id: "rear_right_wheel",
    label: "Rear right wheel",
    partType: "rubber",
    group: "Right",
  },
};

const SVG_2D_REGIONS: SvgPartRegion[] = [
  {
    id: "front_left_wheel",
    label: "Front left wheel",
    kind: "wheel",
    cx: 82,
    cy: 150,
    d: "M 74 122 C 74 116 78 113 84 113 L 91 113 L 91 187 L 84 187 C 78 187 74 184 74 178 Z",
    detailPaths: ["M 78 124 L 87 124 M 78 138 L 87 138 M 78 152 L 87 152 M 78 166 L 87 166 M 78 178 L 87 178"],
  },
  {
    id: "front_right_wheel",
    label: "Front right wheel",
    kind: "wheel",
    cx: 298,
    cy: 150,
    d: "M 289 113 L 296 113 C 302 113 306 116 306 122 L 306 178 C 306 184 302 187 296 187 L 289 187 Z",
    detailPaths: ["M 293 124 L 302 124 M 293 138 L 302 138 M 293 152 L 302 152 M 293 166 L 302 166 M 293 178 L 302 178"],
  },
  {
    id: "rear_left_wheel",
    label: "Rear left wheel",
    kind: "wheel",
    cx: 82,
    cy: 468,
    d: "M 74 440 C 74 434 78 431 84 431 L 91 431 L 91 505 L 84 505 C 78 505 74 502 74 496 Z",
    detailPaths: ["M 78 442 L 87 442 M 78 456 L 87 456 M 78 470 L 87 470 M 78 484 L 87 484 M 78 496 L 87 496"],
  },
  {
    id: "rear_right_wheel",
    label: "Rear right wheel",
    kind: "wheel",
    cx: 298,
    cy: 468,
    d: "M 289 431 L 296 431 C 302 431 306 434 306 440 L 306 496 C 306 502 302 505 296 505 L 289 505 Z",
    detailPaths: ["M 293 442 L 302 442 M 293 456 L 302 456 M 293 470 L 302 470 M 293 484 L 302 484 M 293 496 L 302 496"],
  },
  {
    id: "left_mirror",
    label: "Left mirror",
    kind: "trim",
    cx: 71,
    cy: 230,
    d: "M 92 224 L 80 218 C 68 214 58 219 57 228 C 56 237 64 242 76 239 L 92 234 Z",
  },
  {
    id: "right_mirror",
    label: "Right mirror",
    kind: "trim",
    cx: 309,
    cy: 230,
    d: "M 288 224 L 300 218 C 312 214 322 219 323 228 C 324 237 316 242 304 239 L 288 234 Z",
  },
  {
    id: "front_bumper",
    label: "Front bumper",
    kind: "trim",
    cx: 190,
    cy: 64,
    d: "M 93 96 C 95 72 114 53 154 48 C 178 45 202 45 226 48 C 266 53 285 72 287 96 L 279 98 C 272 82 257 73 238 71 C 216 68 164 68 142 71 C 123 73 108 82 101 98 Z",
    detailPaths: ["M 146 57 Q 190 52 234 57", "M 156 62 Q 190 59 224 62"],
  },
  {
    id: "left_headlight",
    label: "Left headlight",
    kind: "headlight",
    cx: 112,
    cy: 86,
    d: "M 96 104 C 98 86 112 73 135 71 L 138 79 C 127 89 116 99 102 108 Z",
    detailPaths: ["M 106 98 Q 118 85 133 77"],
  },
  {
    id: "right_headlight",
    label: "Right headlight",
    kind: "headlight",
    cx: 268,
    cy: 86,
    d: "M 284 104 C 282 86 268 73 245 71 L 242 79 C 253 89 264 99 278 108 Z",
    detailPaths: ["M 274 98 Q 262 85 247 77"],
  },
  {
    id: "bonnet",
    label: "Bonnet / Hood",
    kind: "body",
    cx: 190,
    cy: 136,
    d: "M 136 72 C 168 68 212 68 244 72 L 242 80 C 254 96 261 138 263 190 C 218 182 162 182 117 190 C 119 138 126 96 138 80 Z",
    detailPaths: [
      "M 148 88 C 143 120 139 152 137 180",
      "M 232 88 C 237 120 241 152 243 180",
    ],
  },
  {
    id: "left_fender",
    label: "Front left fender",
    kind: "body",
    cx: 103,
    cy: 152,
    d: "M 92 100 L 103 108 C 114 101 124 91 135 81 C 124 104 118 144 116 190 L 114 206 L 91 208 C 89 170 89 132 92 100 Z",
    detailPaths: ["M 96 122 C 91 140 91 162 96 180"],
  },
  {
    id: "right_fender",
    label: "Front right fender",
    kind: "body",
    cx: 277,
    cy: 152,
    d: "M 288 100 L 277 108 C 266 101 256 91 245 81 C 256 104 262 144 264 190 L 266 206 L 289 208 C 291 170 291 132 288 100 Z",
    detailPaths: ["M 284 122 C 289 140 289 162 284 180"],
  },
  {
    id: "windshield",
    label: "Front windshield",
    kind: "glass",
    cx: 190,
    cy: 222,
    d: "M 117 191 C 162 183 218 183 263 191 L 253 255 C 212 249 168 249 127 255 Z",
    detailPaths: ["M 134 202 L 154 242", "M 244 202 L 231 236"],
  },
  {
    id: "left_front_door",
    label: "Left front door",
    kind: "body",
    cx: 103,
    cy: 274,
    d: "M 91 209 L 115 207 L 125 256 L 122 336 L 90 336 C 89 294 89 250 91 209 Z",
    detailPaths: [
      "M 103 224 L 117 255 L 115 329 L 103 329 Z",
      "M 96 312 L 96 326",
    ],
  },
  {
    id: "right_front_door",
    label: "Right front door",
    kind: "body",
    cx: 277,
    cy: 274,
    d: "M 289 209 L 265 207 L 255 256 L 258 336 L 290 336 C 291 294 291 250 289 209 Z",
    detailPaths: [
      "M 277 224 L 263 255 L 265 329 L 277 329 Z",
      "M 284 312 L 284 326",
    ],
  },
  {
    id: "left_rear_door",
    label: "Left rear door",
    kind: "body",
    cx: 103,
    cy: 392,
    d: "M 90 338 L 122 338 L 123 414 L 109 448 L 91 446 C 89 410 89 374 90 338 Z",
    detailPaths: [
      "M 103 345 L 115 345 L 116 408 L 104 426 Z",
      "M 96 404 L 96 418",
    ],
  },
  {
    id: "right_rear_door",
    label: "Right rear door",
    kind: "body",
    cx: 277,
    cy: 392,
    d: "M 290 338 L 258 338 L 257 414 L 271 448 L 289 446 C 291 410 291 374 290 338 Z",
    detailPaths: [
      "M 277 345 L 265 345 L 264 408 L 276 426 Z",
      "M 284 404 L 284 418",
    ],
  },
  {
    id: "roof",
    label: "Panoramic roof",
    kind: "body",
    cx: 190,
    cy: 334,
    d: "M 127 256 C 168 250 212 250 253 256 L 255 415 C 213 420 167 420 125 415 Z",
    detailPaths: [
      "M 140 272 C 172 267 208 267 240 272 L 241 376 C 208 380 172 380 139 376 Z",
      "M 134 260 L 132 411",
      "M 246 260 L 248 411",
    ],
  },
  {
    id: "left_quarter",
    label: "Rear left quarter",
    kind: "body",
    cx: 105,
    cy: 488,
    d: "M 91 448 L 109 450 L 124 417 L 122 478 L 126 528 L 95 526 C 90 500 89 474 91 448 Z",
    detailPaths: ["M 97 444 C 91 460 91 482 97 498", "M 104 446 L 116 428 L 115 462 Z"],
  },
  {
    id: "right_quarter",
    label: "Rear right quarter",
    kind: "body",
    cx: 275,
    cy: 488,
    d: "M 289 448 L 271 450 L 256 417 L 258 478 L 254 528 L 285 526 C 290 500 291 474 289 448 Z",
    detailPaths: ["M 283 444 C 289 460 289 482 283 498", "M 276 446 L 264 428 L 265 462 Z"],
  },
  {
    id: "rear_windshield",
    label: "Rear windshield",
    kind: "glass",
    cx: 190,
    cy: 446,
    d: "M 125 416 C 167 421 213 421 255 416 L 256 476 C 214 481 166 481 124 476 Z",
    detailPaths: ["M 140 434 L 240 434", "M 142 448 L 238 448", "M 144 462 L 236 462"],
  },
  {
    id: "boot_tailgate",
    label: "Boot / Tailgate",
    kind: "body",
    cx: 190,
    cy: 507,
    d: "M 124 478 C 166 483 214 483 256 478 L 252 532 C 212 537 168 537 128 532 Z",
    detailPaths: ["M 142 522 Q 190 526 238 522", "M 176 508 L 204 508"],
  },
  {
    id: "left_taillamp",
    label: "Left tail lamp",
    kind: "taillight",
    cx: 114,
    cy: 534,
    d: "M 95 527 L 128 533 L 136 534 L 134 544 C 115 544 102 540 97 535 Z",
    detailPaths: ["M 103 534 L 129 538"],
  },
  {
    id: "right_taillamp",
    label: "Right tail lamp",
    kind: "taillight",
    cx: 266,
    cy: 534,
    d: "M 285 527 L 252 533 L 244 534 L 246 544 C 265 544 278 540 283 535 Z",
    detailPaths: ["M 277 534 L 251 538"],
  },
  {
    id: "rear_bumper",
    label: "Rear bumper",
    kind: "trim",
    cx: 190,
    cy: 553,
    d: "M 98 537 C 112 544 148 546 190 546 C 232 546 268 544 282 537 L 284 545 C 278 562 248 569 190 569 C 132 569 102 562 96 545 Z",
    detailPaths: ["M 156 560 L 224 560", "M 118 553 L 134 556", "M 262 553 L 246 556"],
  },
];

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
    return (
      <div className="car-fallback-2d">
        <svg
          viewBox="0 0 380 620"
          className="car-topdown-svg"
          role="img"
          aria-label="Top-down orthographic vehicle inspection diagram"
        >
          <defs>
            <linearGradient id="carSilverBody" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#cbd5e1" />
              <stop offset="18%" stopColor="#f1f5f9" />
              <stop offset="50%" stopColor="#ffffff" />
              <stop offset="82%" stopColor="#f1f5f9" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id="carTrimSilver" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#e2e8f0" />
              <stop offset="50%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id="carGlass" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1e293b" />
              <stop offset="48%" stopColor="#334155" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
            <linearGradient id="carHeadlight" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="55%" stopColor="#dbeafe" />
              <stop offset="100%" stopColor="#94a3b8" />
            </linearGradient>
            <linearGradient id="carTaillight" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="100%" stopColor="#991b1b" />
            </linearGradient>
            <linearGradient id="carWheelTire" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="50%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
            <radialGradient id="carFloorShadow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#160b38" stopOpacity="0.16" />
              <stop offset="72%" stopColor="#160b38" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#160b38" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g className="car-axis-labels" aria-hidden="true">
            <text x="190" y="24" textAnchor="middle">
              ▲ FRONT
            </text>
            <text x="190" y="606" textAnchor="middle">
              ▼ REAR
            </text>
            <text x="20" y="310" textAnchor="middle" transform="rotate(-90 20 310)">
              LEFT
            </text>
            <text x="360" y="310" textAnchor="middle" transform="rotate(90 360 310)">
              RIGHT
            </text>
          </g>

          <ellipse cx="190" cy="312" rx="126" ry="272" fill="url(#carFloorShadow)" aria-hidden="true" />
          <path
            d="M 96 90 C 98 62 126 48 190 48 C 254 48 282 62 284 90 L 288 214 L 288 450 L 282 536 C 276 558 248 566 190 566 C 132 566 104 558 98 536 L 92 450 L 92 214 Z"
            fill="#e2e8f0"
            stroke="#94a3b8"
            strokeWidth="1.2"
            aria-hidden="true"
          />

          {SVG_2D_REGIONS.map((region) => {
            const selected = selectedSet.has(region.id);
            const hovered = hoveredZone === region.id;
            return (
              <g
                key={region.id}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                aria-label={`${region.label}${selected ? " (marked damaged)" : ""}`}
                className={`car-part-group kind-${region.kind} ${selected ? "is-selected" : ""} ${hovered ? "is-hovered" : ""}`}
                onClick={() => onToggleZone(region.id)}
                onMouseEnter={() => setHoveredZone(region.id)}
                onMouseLeave={() => setHoveredZone((p) => (p === region.id ? null : p))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onToggleZone(region.id);
                  }
                }}
              >
                <path d={region.d} fill="none" stroke="transparent" strokeWidth="10" pointerEvents="stroke" />
                <path d={region.d} className="car-part-base" />
                {region.detailPaths?.map((dp, i) => (
                  <path key={i} d={dp} className="car-part-detail" pointerEvents="none" />
                ))}
                <path d={region.d} className="car-part-overlay" pointerEvents="none" />
                {selected && (
                  <g className="car-check-badge" transform={`translate(${region.cx}, ${region.cy})`} pointerEvents="none">
                    <circle r="10.5" className="car-check-circle" />
                    <path
                      d="M -4.2 0.2 L -1.2 3.2 L 4.5 -2.8"
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
              </g>
            );
          })}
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
              {Object.values(DAMAGE_ZONES)
                .filter((zone) => Boolean(zone.position && zone.normal))
                .map((zone) => {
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
