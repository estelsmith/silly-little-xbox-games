import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  BODY_ZONE_ORDER,
  GAME_TITLE,
  PATTERN_ORDER,
  POSE_META,
  POSE_ORDER,
  SEEKER_MAX_HEARTS,
  STAGE_ORDER,
  SWATCH_PALETTE,
} from "./constants.ts";
import { getStageDefinition } from "./stages.ts";
import type {
  ActiveOverlay,
  BodyZoneId,
  BrushSizeId,
  ChameleonPoseId,
  GameMode,
  GameRole,
  HudActions,
  InputMode,
  MecchaSnapshot,
  PaintFocusSection,
  PaintTargetZone,
  PatternStampId,
  RankGrade,
  StageId,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";

const BODY_ZONE_LABELS: Readonly<Record<BodyZoneId, string>> = {
  head: "Head",
  torso: "Torso",
  leftArm: "L-Arm",
  rightArm: "R-Arm",
  leftLeg: "L-Leg",
  rightLeg: "R-Leg",
};

const TARGET_ZONES: readonly { readonly id: PaintTargetZone; readonly label: string }[] = [
  { id: "all", label: "All" },
  ...BODY_ZONE_ORDER.map((id) => ({ id, label: BODY_ZONE_LABELS[id] })),
];

const BRUSH_SIZES: readonly {
  readonly id: BrushSizeId;
  readonly label: string;
  readonly reticlePx: number;
}[] = [
  { id: "small", label: "S", reticlePx: 22 },
  { id: "medium", label: "M", reticlePx: 34 },
  { id: "large", label: "L", reticlePx: 50 },
];

const PATTERN_LABELS: Readonly<Record<PatternStampId, string>> = {
  solid: "Solid",
  stripes: "Stripes",
  checker: "Checker",
  brick: "Brick",
  spots: "Spots",
  wood: "Wood",
  gradient: "Gradient",
  smiley: "Smiley",
};

const STAGE_ACCENTS: Readonly<Record<StageId, readonly [string, string, string]>> = {
  "party-mansion": ["#3EFFD3", "#4F6E1E", "#C99A2E"],
  "barn-studio": ["#1FC2A8", "#C2A656", "#7A2422"],
  "backrooms-lounge": ["#9F9C4C", "#DBD3A7", "#967346"],
};

const POSE_SVG_PATHS: Readonly<Record<ChameleonPoseId, string>> = {
  stand:
    "M24 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-5 11h10l2 12-3 1-1-8v16h-3V31h-2v9h-3V24l-1 8-3-1 2-12Z",
  "balloon-ball": "M24 12a12 12 0 1 0 0 24 12 12 0 0 0 0-24Zm-4 5a4 4 0 0 1 6-1",
  "flat-plank": "M8 27h24a4 4 0 1 0 4-4 4 4 0 0 0-4 4Zm0 0v5h24v-5H8Z",
  "prone-sphinx": "M12 29h17l4-6a4 4 0 1 0-3-6 4 4 0 0 0-3 5l-3 3H12v4Z",
  "wall-hug": "M24 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-12 11h24v4h-8v17h-3V30h-2v10h-3V23h-8v-4Z",
  "box-crouch": "M24 14a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-8 10h16v12H16V24Z",
  starfish:
    "M24 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-13 9 10 4h6l10-4 1 3-9 5v4l8 10-3 2-7-8-7 8-3-2 8-10v-4l-9-5 1-3Z",
  statue:
    "M24 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm5 10 6-7 3 2-7 10v17h-3V30h-2v10h-3V24l-4 7-3-2 6-11h7Z",
};

interface PauseControlRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface PauseTipSpec {
  readonly title: string;
  readonly colorHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly (string | { readonly key: string })[];
}

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Move / Paint Reticle", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  {
    action: "Orbit Camera / Aim",
    xboxTokens: [{ glyph: "RS" }],
    keyboardKeys: ["Mouse", "RMB Drag"],
  },
  { action: "Jump / Wall Climb", xboxTokens: [{ glyph: "A" }], keyboardKeys: ["Space"] },
  { action: "Crouch / Slide / Flee", xboxTokens: [{ glyph: "B" }], keyboardKeys: ["B"] },
  { action: "Wall-Stick / Taunt / Undo", xboxTokens: [{ glyph: "X" }], keyboardKeys: ["R", "X"] },
  { action: "Toggle Paint Studio", xboxTokens: [{ glyph: "Y" }], keyboardKeys: ["Q"] },
  { action: "3D Eyedropper Sample", xboxTokens: [{ glyph: "LB" }], keyboardKeys: ["Shift"] },
  { action: "Pose Wheel / Fill / Sonar", xboxTokens: [{ glyph: "RB" }], keyboardKeys: ["F"] },
  { action: "Lock Hide / Inspect Zoom", xboxTokens: [{ glyph: "LT" }], keyboardKeys: ["E", "RMB"] },
  { action: "Freehand Paint / Shotgun", xboxTokens: [{ glyph: "RT" }], keyboardKeys: ["LMB"] },
  {
    action: "Swatch & Gloss (Paint)",
    xboxTokens: [{ glyph: "DPAD" }],
    keyboardKeys: ["1-4"],
  },
  { action: "Pause / Close Overlay", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const BASE_PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "3D EYEDROPPER & ROUGHNESS GLOSS",
    colorHex: "#3EFFD3",
    xboxTokens: [
      "Press ",
      { glyph: "LB" },
      " to sample nearby walls or props—color AND gloss! Slide Roughness to 0.00 to match shiny latex balloons.",
    ],
    keyboardParts: [
      "Press ",
      { key: "Shift" },
      " to sample nearby walls or props—color AND gloss! Slide Roughness to 0.00 to match shiny latex balloons.",
    ],
  },
  {
    title: "BREAK YOUR SILHOUETTE",
    colorHex: "#FACC15",
    xboxTokens: [
      "Open the Pose Wheel with ",
      { glyph: "RB" },
      " to curl into a Balloon Ball, flatten into a Brick Plank, or press ",
      { glyph: "X" },
      " to Wall-Stick inside picture frames!",
    ],
    keyboardParts: [
      "Open the Pose Wheel with ",
      { key: "F" },
      " to curl into a Balloon Ball, flatten into a Brick Plank, or press ",
      { key: "R" },
      " to Wall-Stick inside picture frames!",
    ],
  },
  {
    title: "WHISTLE TAUNT & SONAR PING",
    colorHex: "#F472B6",
    xboxTokens: [
      "Hiders: tap ",
      { glyph: "X" },
      " during Hunt for +150 Daredevil Bonus if you survive 8s. Seekers: hold ",
      { glyph: "LT" },
      " to zoom and ",
      { glyph: "RB" },
      " for Sonar!",
    ],
    keyboardParts: [
      "Hiders: tap ",
      { key: "R" },
      " during Hunt for +150 Daredevil Bonus if you survive 8s. Seekers: hold ",
      { key: "RMB" },
      " to zoom and ",
      { key: "F" },
      " for Sonar!",
    ],
  },
];

const STAGE_PAUSE_TIPS: Readonly<Record<StageId, PauseTipSpec>> = {
  "party-mansion": {
    title: "STAGE TIP • GRAND PARTY MANSION",
    colorHex: "#FDE047",
    xboxTokens: [
      "Glossy Balloon Ball beside neon clusters, Wall-Hug inside the Green Damask gold frames, or Brick Plank in the West alcove!",
    ],
    keyboardParts: [
      "Glossy Balloon Ball beside neon clusters, Wall-Hug inside the Green Damask gold frames, or Brick Plank in the West alcove!",
    ],
  },
  "barn-studio": {
    title: "STAGE TIP • INDOOR BARN STUDIO",
    colorHex: "#2DD4BF",
    xboxTokens: [
      "Stripe your torso gold next to Hay Bales, dot yourself black-and-white beside Studio Cows, or match the Red Barn wall!",
    ],
    keyboardParts: [
      "Stripe your torso gold next to Hay Bales, dot yourself black-and-white beside Studio Cows, or match the Red Barn wall!",
    ],
  },
  "backrooms-lounge": {
    title: "STAGE TIP • LIMINAL BACKROOMS LOUNGE",
    colorHex: "#EAB308",
    xboxTokens: [
      "Use Mustard Matte wallpaper camo along alcoves, Statue pose beside white fluted columns, or Prone Sphinx on cream carpet!",
    ],
    keyboardParts: [
      "Use Mustard Matte wallpaper camo along alcoves, Statue pose beside white fluted columns, or Prone Sphinx on cream carpet!",
    ],
  },
};

const HUD_STYLES = `
.mc-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Segoe UI", "Trebuchet MS", system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.mc-hud-root * {
  box-sizing: border-box;
}
.mc-card {
  background: rgba(13, 18, 29, 0.9);
  border: 1.5px solid rgba(226, 232, 240, 0.22);
  border-radius: 14px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
}
.mc-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 6px;
  background: #1e293b;
  border: 1.5px solid #94a3b8;
  color: #f8fafc;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1.2;
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.5);
  white-space: nowrap;
}
.mc-keycap.inline {
  padding: 1px 5px;
  font-size: 10.5px;
  margin: 0 2px;
}
.mc-focus-ring {
  outline: 3px solid #3effd3;
  outline-offset: 2px;
  box-shadow: 0 0 0 2px rgba(13, 18, 29, 0.92), 0 0 18px rgba(62, 255, 211, 0.55);
}

/* ---- Heartbeat & Zoom Vignettes ---- */
.mc-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
}
.mc-vignette.heartbeat {
  background: radial-gradient(circle at center, rgba(239, 68, 68, 0) 52%, rgba(220, 38, 38, 0.62) 100%);
}
.mc-vignette.zoom {
  background: radial-gradient(circle at center, rgba(15, 23, 42, 0) 48%, rgba(2, 6, 23, 0.72) 100%);
}

/* ---- Top-Center Game-Show Timer Bar ---- */
.mc-top-bar {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 16px;
  padding: 8px 22px;
  border-radius: 999px;
  background: rgba(12, 16, 26, 0.88);
  border: 2px solid rgba(62, 255, 211, 0.42);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
}
.mc-top-silhouettes {
  display: flex;
  align-items: center;
  gap: 5px;
}
.mc-sil-icon {
  width: 18px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: opacity 120ms ease;
}
.mc-sil-icon.spotted {
  opacity: 0.24;
}
.mc-top-center-clock {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
  border-left: 1px solid rgba(148, 163, 184, 0.28);
  border-right: 1px solid rgba(148, 163, 184, 0.28);
}
.mc-hourglass {
  width: 22px;
  height: 28px;
  flex-shrink: 0;
}
.mc-clock-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1;
}
.mc-timer-num {
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.mc-timer-num.urgent {
  color: #fbbf24;
}
.mc-phase-label {
  margin-top: 2px;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #3effd3;
  white-space: nowrap;
}
.mc-phase-label.hunt {
  color: #fb7185;
}
.mc-phase-label.reveal {
  color: #fde047;
}

/* ---- Buried Warning & Toast ---- */
.mc-buried-warning {
  position: absolute;
  top: 86px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 8px;
  padding: 7px 20px;
  border-radius: 10px;
  background: #facc15;
  border: 2.5px solid #fef08a;
  color: #111827;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  box-shadow: 0 8px 24px rgba(250, 204, 21, 0.4);
}
.mc-toast {
  position: absolute;
  top: 132px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  padding: 8px 20px;
  border-radius: 999px;
  background: rgba(13, 18, 29, 0.92);
  border: 2px solid #3effd3;
  color: #ecfeff;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.6px;
  white-space: nowrap;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.45);
}

/* ---- Hider HUD ---- */
.mc-hider-hud {
  position: absolute;
  inset: 0;
  display: none;
}
.mc-camo-card {
  position: absolute;
  left: 22px;
  bottom: 20px;
  width: 328px;
  padding: 12px 16px;
}
.mc-camo-card.shifted {
  left: 50%;
  transform: translateX(-50%);
  bottom: 16px;
}
.mc-camo-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.mc-camo-title {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #94a3b8;
}
.mc-camo-pct {
  font-size: 28px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: #3effd3;
}
.mc-camo-pct.mid {
  color: #facc15;
}
.mc-camo-pct.low {
  color: #fb7185;
}
.mc-camo-track {
  margin-top: 8px;
  height: 11px;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.35);
  overflow: hidden;
}
.mc-camo-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #10b981, #3effd3);
  border-radius: 999px;
}
.mc-camo-fill.mid {
  background: linear-gradient(90deg, #f59e0b, #facc15);
}
.mc-camo-fill.low {
  background: linear-gradient(90deg, #e11d48, #fb7185);
}
.mc-camo-meta {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: #cbd5e1;
}
.mc-surface-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.mc-surface-dot {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  border: 1.5px solid #ffffff;
  flex-shrink: 0;
}
.mc-surface-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 185px;
}
.mc-badge-row {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.mc-pill-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.38);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #e2e8f0;
}
.mc-pill-badge.glossy {
  border-color: #38bdf8;
  color: #7dd3fc;
}
.mc-pill-badge.wall {
  border-color: #3effd3;
  background: rgba(16, 185, 129, 0.22);
  color: #a7f3d0;
}
.mc-pill-badge.taunt {
  border-color: #facc15;
  background: rgba(234, 179, 8, 0.22);
  color: #fef08a;
}

/* ---- Right-Edge Action Strip ---- */
.mc-action-strip {
  position: absolute;
  right: 18px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-end;
  pointer-events: auto;
}
.mc-action-pill {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(13, 18, 29, 0.88);
  border: 1.5px solid rgba(226, 232, 240, 0.28);
  color: #f8fafc;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.4px;
  cursor: pointer;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
}
.mc-action-pill:hover {
  border-color: #3effd3;
  background: rgba(20, 32, 48, 0.95);
}
.mc-action-pill.active {
  border-color: #3effd3;
  background: rgba(16, 185, 129, 0.24);
  color: #a7f3d0;
}
.mc-action-pill.accent {
  border-color: #facc15;
  color: #fef08a;
}

/* ---- Seeker HUD ---- */
.mc-seeker-hud {
  position: absolute;
  inset: 0;
  display: none;
}
.mc-seeker-prep-banner {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 18px 32px;
  border-radius: 16px;
  background: rgba(13, 18, 29, 0.92);
  border: 2px solid #fb7185;
  text-align: center;
}
.mc-seeker-prep-title {
  font-size: 24px;
  font-weight: 900;
  letter-spacing: 1.6px;
  color: #ffe4e6;
}
.mc-seeker-prep-sub {
  font-size: 14px;
  font-weight: 700;
  color: #fda4af;
}
.mc-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.mc-crosshair.zoomed {
  transform: scale(0.72);
}
.mc-seeker-hearts-card {
  position: absolute;
  left: 24px;
  bottom: 22px;
  padding: 10px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mc-hearts-label {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #fda4af;
}
.mc-hearts-row {
  display: flex;
  gap: 7px;
}
.mc-heart {
  width: 24px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.mc-heart.empty {
  opacity: 0.25;
}
.mc-seeker-right-card {
  position: absolute;
  right: 24px;
  bottom: 22px;
  padding: 10px 18px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.mc-remaining-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.mc-remaining-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #94a3b8;
}
.mc-remaining-num {
  font-size: 32px;
  font-weight: 900;
  line-height: 1;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.mc-sonar-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.9);
  border: 1.5px solid rgba(56, 189, 248, 0.55);
  color: #bae6fd;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.6px;
}
.mc-sonar-pill.cooldown {
  border-color: rgba(148, 163, 184, 0.35);
  color: #94a3b8;
}
.mc-sonar-pill.active {
  border-color: #3effd3;
  background: rgba(16, 185, 129, 0.28);
  color: #ecfeff;
}
.mc-sonar-indicator {
  position: absolute;
  top: 96px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 10px;
  padding: 7px 18px;
  border-radius: 999px;
  background: rgba(8, 47, 73, 0.92);
  border: 2px solid #38bdf8;
  color: #e0f2fe;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1px;
}
.mc-sonar-arrow {
  display: inline-block;
  font-size: 18px;
  line-height: 1;
  color: #3effd3;
}

/* ---- Paint Studio Overlay (Left-Docked, Right 72% Open) ---- */
.mc-paint-overlay {
  position: absolute;
  inset: 0;
  display: none;
  pointer-events: none;
}
.mc-paint-overlay.visible {
  display: block;
}
.mc-paint-panel {
  position: absolute;
  left: 16px;
  top: 14px;
  width: 352px;
  max-height: 692px;
  padding: 12px 14px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  background: rgba(15, 20, 30, 0.93);
  border: 2px solid rgba(62, 255, 211, 0.45);
  border-radius: 14px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.56);
}
.mc-paint-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mc-paint-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.4px;
  color: #3effd3;
  text-transform: uppercase;
}
.mc-paint-close-btn {
  padding: 4px 12px;
  border-radius: 8px;
  background: rgba(62, 255, 211, 0.16);
  border: 1.5px solid #3effd3;
  color: #ecfeff;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
}
.mc-paint-preview-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mc-paint-swatch-big {
  width: 58px;
  height: 44px;
  border-radius: 10px;
  border: 2px solid #ffffff;
  flex-shrink: 0;
  box-shadow: inset 0 -6px 10px rgba(0, 0, 0, 0.22);
}
.mc-paint-preview-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}
.mc-paint-hex {
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.mc-paint-dropper-label {
  font-size: 11px;
  font-weight: 700;
  color: #94a3b8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mc-slider-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.mc-slider-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  font-weight: 900;
  color: #cbd5e1;
}
.mc-slider-label {
  width: 22px;
  color: #94a3b8;
}
.mc-slider-input {
  flex: 1;
  height: 8px;
  accent-color: #3effd3;
  cursor: pointer;
}
.mc-slider-val {
  width: 44px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #f8fafc;
}
.mc-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #94a3b8;
}
.mc-roughness-readout {
  color: #3effd3;
  font-variant-numeric: tabular-nums;
}
.mc-swatch-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 5px;
}
.mc-swatch-btn {
  height: 22px;
  border-radius: 5px;
  border: 1.5px solid rgba(255, 255, 255, 0.35);
  cursor: pointer;
  padding: 0;
}
.mc-swatch-btn.selected {
  border: 2.5px solid #ffffff;
  outline: 2px solid #3effd3;
  transform: scale(1.08);
}
.mc-pattern-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}
.mc-chip-btn {
  padding: 5px 6px;
  border-radius: 7px;
  background: rgba(30, 41, 59, 0.9);
  border: 1.5px solid rgba(148, 163, 184, 0.32);
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 800;
  cursor: pointer;
  text-align: center;
}
.mc-chip-btn:hover {
  border-color: #3effd3;
}
.mc-chip-btn.selected {
  background: rgba(62, 255, 211, 0.22);
  border-color: #3effd3;
  color: #ffffff;
}
.mc-zone-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, auto));
  gap: 3px;
}
.mc-zone-grid .mc-chip-btn {
  padding: 4px 5px;
  font-size: 10px;
  white-space: nowrap;
}
.mc-brush-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mc-brush-btns {
  display: flex;
  gap: 5px;
}
.mc-brush-btns .mc-chip-btn {
  min-width: 34px;
}
.mc-paint-actions-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}
.mc-studio-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 8px;
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.95);
  border: 1.5px solid rgba(148, 163, 184, 0.42);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
}
.mc-studio-btn.primary {
  background: rgba(16, 185, 129, 0.28);
  border-color: #3effd3;
  color: #ecfeff;
}
.mc-studio-btn.dropper {
  background: rgba(56, 189, 248, 0.2);
  border-color: #38bdf8;
  color: #e0f2fe;
}
.mc-paint-focus {
  outline: 2px solid #3effd3;
  outline-offset: 2px;
  border-radius: 6px;
}
.mc-paint-reticle {
  position: absolute;
  border-radius: 999px;
  border: 3px solid #ffffff;
  box-shadow: 0 0 0 2px rgba(15, 23, 42, 0.9), 0 0 12px rgba(0, 0, 0, 0.55);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

/* ---- Pose Wheel Overlay ---- */
.mc-pose-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(8, 12, 22, 0.52);
  pointer-events: auto;
}
.mc-pose-overlay.visible {
  display: flex;
}
.mc-pose-card {
  width: 688px;
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.mc-pose-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.mc-pose-title {
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 1.5px;
  color: #3effd3;
}
.mc-pose-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.mc-pose-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 10px;
  border-radius: 12px;
  background: rgba(30, 41, 59, 0.88);
  border: 2px solid rgba(148, 163, 184, 0.32);
  color: #f8fafc;
  cursor: pointer;
}
.mc-pose-btn.active {
  border-color: #facc15;
  background: rgba(234, 179, 8, 0.16);
}
.mc-pose-btn.focused {
  border-color: #3effd3;
  outline: 3px solid #3effd3;
  outline-offset: 2px;
  background: rgba(16, 185, 129, 0.24);
}
.mc-pose-name {
  font-size: 13px;
  font-weight: 900;
}
.mc-pose-compact {
  font-size: 10.5px;
  font-weight: 800;
  color: #94a3b8;
}

/* ---- Title Overlay (Left Showcase Column over Live 3D Stage) ---- */
.mc-title-overlay {
  position: absolute;
  inset: 0;
  display: none;
  padding: 28px 34px;
  background: linear-gradient(90deg, rgba(10, 14, 24, 0.92) 0%, rgba(10, 14, 24, 0.72) 45%, rgba(10, 14, 24, 0.12) 100%);
  pointer-events: auto;
}
.mc-title-overlay.visible {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.mc-title-col {
  width: 530px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.mc-logo-jp {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 3px;
  color: #3effd3;
}
.mc-logo-main {
  margin: 2px 0 0;
  font-size: 46px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: 1px;
  color: #ffffff;
  text-shadow: 0 4px 18px rgba(0, 0, 0, 0.65);
}
.mc-logo-sub {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 700;
  color: #cbd5e1;
}
.mc-title-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.76);
  border: 1.5px solid rgba(148, 163, 184, 0.25);
}
.mc-title-section.focused {
  border-color: #3effd3;
  box-shadow: 0 0 0 2px rgba(62, 255, 211, 0.45);
}
.mc-role-row {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
.mc-role-btn {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.85);
  border: 2px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
}
.mc-role-btn.selected {
  background: rgba(16, 185, 129, 0.25);
  border-color: #3effd3;
  color: #ffffff;
}
.mc-role-btn.seeker.selected {
  background: rgba(225, 29, 72, 0.26);
  border-color: #fb7185;
}
.mc-role-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.8px;
}
.mc-role-desc {
  margin-top: 2px;
  font-size: 11.5px;
  font-weight: 700;
  color: #cbd5e1;
}
.mc-stage-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.mc-stage-btn {
  padding: 10px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.85);
  border: 2px solid rgba(148, 163, 184, 0.3);
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.mc-stage-btn.selected {
  border-color: #facc15;
  background: rgba(234, 179, 8, 0.16);
  color: #ffffff;
}
.mc-stage-swatches {
  display: flex;
  gap: 4px;
}
.mc-stage-dot {
  width: 14px;
  height: 7px;
  border-radius: 999px;
}
.mc-stage-name {
  font-size: 12.5px;
  font-weight: 900;
  line-height: 1.2;
}
.mc-stage-best {
  font-size: 11px;
  font-weight: 800;
  color: #fde047;
  font-variant-numeric: tabular-nums;
}
.mc-title-cta-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.mc-cta-btn {
  padding: 13px 22px;
  border-radius: 12px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  cursor: pointer;
  border: 2px solid transparent;
}
.mc-cta-btn.primary {
  flex: 1;
  background: linear-gradient(135deg, #10b981, #3effd3);
  color: #06281e;
  border-color: #a7f3d0;
}
.mc-cta-btn.secondary {
  background: rgba(30, 41, 59, 0.92);
  color: #f8fafc;
  border-color: rgba(148, 163, 184, 0.45);
}
.mc-best-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(234, 179, 8, 0.18);
  border: 1.5px solid #facc15;
  color: #fef08a;
  font-size: 13px;
  font-weight: 900;
  align-self: flex-start;
}
.mc-title-hints {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 12.5px;
  font-weight: 800;
  color: #cbd5e1;
}

/* ---- Reveal & Score Breakdown Overlay (Bottom-Right Compact Card) ---- */
.mc-reveal-overlay {
  position: absolute;
  inset: 0;
  display: none;
  pointer-events: none;
}
.mc-reveal-overlay.visible {
  display: block;
}
.mc-reveal-card {
  position: absolute;
  right: 26px;
  bottom: 22px;
  width: 454px;
  padding: 18px 20px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border: 2px solid rgba(250, 204, 21, 0.65);
}
.mc-reveal-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.mc-reveal-eyebrow {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #fde047;
}
.mc-reveal-headline {
  margin: 2px 0 0;
  font-size: 24px;
  font-weight: 900;
  line-height: 1.1;
  color: #ffffff;
}
.mc-reveal-detail {
  margin-top: 3px;
  font-size: 12.5px;
  font-weight: 700;
  color: #cbd5e1;
}
.mc-rank-badge {
  width: 68px;
  height: 68px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 40px;
  font-weight: 900;
  flex-shrink: 0;
  border: 3px solid #fde047;
  background: linear-gradient(135deg, #f59e0b, #facc15);
  color: #1c1917;
}
.mc-rank-badge.rank-A {
  border-color: #3effd3;
  background: linear-gradient(135deg, #059669, #3effd3);
  color: #052e16;
}
.mc-rank-badge.rank-B {
  border-color: #38bdf8;
  background: linear-gradient(135deg, #0284c7, #38bdf8);
  color: #082f49;
}
.mc-rank-badge.rank-C {
  border-color: #94a3b8;
  background: linear-gradient(135deg, #475569, #94a3b8);
  color: #0f172a;
}
.mc-score-table {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.25);
}
.mc-score-row {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 800;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.mc-score-row.total {
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.35);
  font-size: 18px;
  font-weight: 900;
  color: #fef08a;
}
.mc-new-best-pill {
  display: none;
  align-self: flex-start;
  padding: 2px 10px;
  border-radius: 999px;
  background: #facc15;
  color: #111827;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
}
.mc-reveal-actions {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.mc-menu-btn {
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.92);
  border: 2px solid rgba(148, 163, 184, 0.36);
  color: #f8fafc;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 0.4px;
  cursor: pointer;
}
.mc-menu-btn:hover {
  border-color: #3effd3;
}
.mc-menu-btn.selected {
  background: rgba(16, 185, 129, 0.28);
  border-color: #3effd3;
  outline: 3px solid #3effd3;
  outline-offset: 2px;
  color: #ffffff;
}

/* ---- Pause Overlay (10-Foot KBM & Xbox Controls/Tips Cards) ---- */
.mc-pause-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 24px 36px;
  background: rgba(7, 11, 20, 0.84);
  pointer-events: auto;
}
.mc-pause-overlay.visible {
  display: flex;
}
.mc-pause-header {
  text-align: center;
}
.mc-pause-title {
  margin: 0;
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #ffffff;
}
.mc-pause-sub {
  margin-top: 2px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #3effd3;
}
.mc-pause-cards {
  width: 100%;
  max-width: 1120px;
  display: grid;
  grid-template-columns: 1.12fr 0.88fr;
  gap: 18px;
}
.mc-guide-card {
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mc-guide-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #fde047;
  border-bottom: 1px solid rgba(148, 163, 184, 0.28);
  padding-bottom: 6px;
}
.mc-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.mc-ctrl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  font-weight: 800;
}
.mc-ctrl-action {
  color: #e2e8f0;
  white-space: nowrap;
}
.mc-ctrl-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(148, 163, 184, 0.36);
}
.mc-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #cbd5e1;
}
.mc-tip-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.mc-tip-title {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
}
.mc-tip-body {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.42;
  color: #cbd5e1;
}
.mc-pause-actions {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  width: 100%;
  max-width: 960px;
}
`;

export function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return String(safe);
}

export function getRoughnessLabel(roughness: number): "GLOSSY" | "SATIN" | "MATTE" {
  if (roughness <= 0.25) return "GLOSSY";
  if (roughness <= 0.65) return "SATIN";
  return "MATTE";
}

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "mc-keycap inline" : "mc-keycap";
  el.textContent = label;
  return el;
}

function createSvgElement(doc: Document, tag: "svg" | "circle" | "path"): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement("span");
}

function buildSilhouetteSvg(doc: Document, fillHex: string): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 20 28");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "26");

  const head = createSvgElement(doc, "circle");
  head.setAttribute("cx", "10");
  head.setAttribute("cy", "5");
  head.setAttribute("r", "3.8");
  head.setAttribute("fill", fillHex);

  const body = createSvgElement(doc, "path");
  body.setAttribute("d", "M6 10h8l1.5 9h-2.5v7h-2.2v-7h-1.6v7H7v-7H4.5L6 10Z");
  body.setAttribute("fill", fillHex);

  svg.appendChild(head);
  svg.appendChild(body);
  return svg;
}

function buildHourglassSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 24 30");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "28");
  svg.setAttribute("class", "mc-hourglass");

  const frame = createSvgElement(doc, "path");
  frame.setAttribute("d", "M4 2h16v3l-6 9 6 9v5H4v-5l6-9-6-9V2Z");
  frame.setAttribute("fill", "rgba(16, 185, 129, 0.2)");
  frame.setAttribute("stroke", "#3effd3");
  frame.setAttribute("stroke-width", "2");
  frame.setAttribute("stroke-linejoin", "round");

  const sand = createSvgElement(doc, "path");
  sand.setAttribute("d", "M8 25h8l-4-6-4 6Z");
  sand.setAttribute("fill", "#3effd3");

  svg.appendChild(frame);
  svg.appendChild(sand);
  return svg;
}

function buildHeartSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 24 22");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "20");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M12 20.2 3.4 12C1.2 9.8 1.2 6.2 3.5 4.1 5.6 2.1 9 2.4 11 4.6L12 5.7l1-1.1c2-2.2 5.4-2.5 7.5-.5 2.3 2.1 2.3 5.7.1 7.9L12 20.2Z",
  );
  path.setAttribute("fill", "#fb7185");
  path.setAttribute("stroke", "#ffe4e6");
  path.setAttribute("stroke-width", "1.4");
  svg.appendChild(path);
  return svg;
}

function buildCrosshairSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 34 34");
  svg.setAttribute("width", "34");
  svg.setAttribute("height", "34");

  const lines = createSvgElement(doc, "path");
  lines.setAttribute("d", "M17 3v10M17 21v10M3 17h10M21 17h10");
  lines.setAttribute("stroke", "#ffffff");
  lines.setAttribute("stroke-width", "2.2");
  lines.setAttribute("stroke-linecap", "round");

  const dot = createSvgElement(doc, "circle");
  dot.setAttribute("cx", "17");
  dot.setAttribute("cy", "17");
  dot.setAttribute("r", "1.8");
  dot.setAttribute("fill", "#3effd3");

  svg.appendChild(lines);
  svg.appendChild(dot);
  return svg;
}

function buildPoseSvg(doc: Document, pose: ChameleonPoseId): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "44");

  const path = createSvgElement(doc, "path");
  path.setAttribute("d", POSE_SVG_PATHS[pose]);
  path.setAttribute("fill", "#edeff2");
  svg.appendChild(path);
  return svg;
}

interface StageCardRefs {
  readonly id: StageId;
  readonly btn: HTMLButtonElement;
  readonly bestEl: HTMLDivElement;
}

interface PoseCardRefs {
  readonly pose: ChameleonPoseId;
  readonly btn: HTMLButtonElement;
}

export class MecchaHud {
  private readonly actions: HudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Vignettes
  private readonly heartbeatVignetteEl: HTMLDivElement | null = null;
  private readonly zoomVignetteEl: HTMLDivElement | null = null;

  // Top-center game-show timer bar
  private readonly topBarEl: HTMLDivElement | null = null;
  private readonly hiderIconsEl: HTMLDivElement | null = null;
  private readonly timerEl: HTMLDivElement | null = null;
  private readonly phaseLabelEl: HTMLDivElement | null = null;

  // Buried warning & toast
  private readonly buriedWarningEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  // Hider HUD
  private readonly hiderHudEl: HTMLDivElement | null = null;
  private readonly camoCardEl: HTMLDivElement | null = null;
  private readonly camoPctEl: HTMLDivElement | null = null;
  private readonly camoFillEl: HTMLDivElement | null = null;
  private readonly surfaceDotEl: HTMLSpanElement | null = null;
  private readonly surfaceLabelEl: HTMLSpanElement | null = null;
  private readonly roughnessBadgeEl: HTMLSpanElement | null = null;
  private readonly poseBadgeEl: HTMLSpanElement | null = null;
  private readonly wallStickBadgeEl: HTMLSpanElement | null = null;
  private readonly tauntBadgeEl: HTMLSpanElement | null = null;
  private readonly actionStripEl: HTMLDivElement | null = null;

  // Seeker HUD
  private readonly seekerHudEl: HTMLDivElement | null = null;
  private readonly seekerPrepBannerEl: HTMLDivElement | null = null;
  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly heartEls: HTMLDivElement[] = [];
  private readonly remainingNumEl: HTMLSpanElement | null = null;
  private readonly sonarPillEl: HTMLDivElement | null = null;
  private sonarPillLabelEl: HTMLSpanElement | null = null;
  private readonly sonarIndicatorEl: HTMLDivElement | null = null;
  private readonly sonarArrowEl: HTMLSpanElement | null = null;

  // Paint Studio overlay
  private readonly paintOverlayEl: HTMLDivElement | null = null;
  private readonly paintPreviewEl: HTMLDivElement | null = null;
  private readonly paintHexEl: HTMLDivElement | null = null;
  private readonly paintDropperLabelEl: HTMLDivElement | null = null;
  private readonly hueSliderEl: HTMLInputElement | null = null;
  private readonly satSliderEl: HTMLInputElement | null = null;
  private readonly valSliderEl: HTMLInputElement | null = null;
  private readonly hueValEl: HTMLSpanElement | null = null;
  private readonly satValEl: HTMLSpanElement | null = null;
  private readonly valValEl: HTMLSpanElement | null = null;
  private readonly roughnessSliderEl: HTMLInputElement | null = null;
  private readonly roughnessReadoutEl: HTMLSpanElement | null = null;
  private readonly swatchBtns: HTMLButtonElement[] = [];
  private readonly patternBtns = new Map<PatternStampId, HTMLButtonElement>();
  private readonly zoneBtns = new Map<PaintTargetZone, HTMLButtonElement>();
  private readonly brushBtns = new Map<BrushSizeId, HTMLButtonElement>();
  private readonly paintFocusEls = new Map<PaintFocusSection, HTMLElement>();
  private readonly paintReticleEl: HTMLDivElement | null = null;

  // Pose Wheel overlay
  private readonly poseOverlayEl: HTMLDivElement | null = null;
  private readonly poseCards: PoseCardRefs[] = [];

  // Title overlay
  private readonly titleOverlayEl: HTMLDivElement | null = null;
  private readonly titleRoleSectionEl: HTMLDivElement | null = null;
  private readonly titleStageSectionEl: HTMLDivElement | null = null;
  private readonly roleBtns = new Map<GameRole, HTMLButtonElement>();
  private readonly stageCards: StageCardRefs[] = [];
  private readonly titleStartBtn: HTMLButtonElement | null = null;
  private readonly titleLauncherBtn: HTMLButtonElement | null = null;
  private readonly titleBestBadgeEl: HTMLDivElement | null = null;
  private readonly titleHintsEl: HTMLDivElement | null = null;

  // Reveal overlay
  private readonly revealOverlayEl: HTMLDivElement | null = null;
  private readonly revealHeadlineEl: HTMLHeadingElement | null = null;
  private readonly revealDetailEl: HTMLDivElement | null = null;
  private readonly revealRankEl: HTMLDivElement | null = null;
  private readonly revealNewBestEl: HTMLDivElement | null = null;
  private readonly revealBaseLabelEl: HTMLSpanElement | null = null;
  private readonly revealCamoLabelEl: HTMLSpanElement | null = null;
  private readonly revealNerveLabelEl: HTMLSpanElement | null = null;
  private readonly revealBonusLabelEl: HTMLSpanElement | null = null;
  private readonly revealBaseScoreEl: HTMLSpanElement | null = null;
  private readonly revealCamoScoreEl: HTMLSpanElement | null = null;
  private readonly revealNerveScoreEl: HTMLSpanElement | null = null;
  private readonly revealBonusScoreEl: HTMLSpanElement | null = null;
  private readonly revealTotalScoreEl: HTMLSpanElement | null = null;
  private readonly revealButtons: HTMLButtonElement[] = [];

  // Pause overlay
  private readonly pauseOverlayEl: HTMLDivElement | null = null;
  private readonly pauseSubEl: HTMLDivElement | null = null;
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];

  // Dirty-check caches for zero per-frame DOM churn
  private lastInputMode: InputMode | null = null;
  private lastVisibilitySig = "";
  private lastTopBarSig = "";
  private lastTopBarIconsSig = "";
  private lastBuriedWarning: boolean | null = null;
  private lastToastText: string | null = null;
  private lastHeartbeatBucket = -1;
  private lastZoomState: boolean | null = null;
  private lastHiderCamoSig = "";
  private lastActionStripSig = "";
  private lastSeekerHudSig = "";
  private sonarPillIconMode: "xbox" | "kbm" | null = null;
  private lastSonarPillClass = "";
  private lastSonarPillLabel = "";
  private lastSonarArrowDeg = Number.NaN;
  private lastPaintSig = "";
  private lastReticleSig = "";
  private lastPoseSig = "";
  private lastTitleSig = "";
  private lastRevealSig = "";
  private lastPauseGuideSig = "";
  private lastPauseFocus = -1;
  private currentHsv: { h: number; s: number; v: number } = { h: 0, s: 0, v: 0.94 };
  private disposed = false;

  constructor(container: HTMLElement, actions: HudActions) {
    this.actions = actions;
    const doc = container.ownerDocument as Document | null | undefined;
    if (
      !doc ||
      typeof container.appendChild !== "function" ||
      typeof Reflect.get(doc, "createElement") !== "function"
    ) {
      this.styleEl = null;
      this.root = null;
      return;
    }

    const probe = doc.createElement("div");
    if (!("classList" in probe) || typeof probe.appendChild !== "function") {
      this.styleEl = null;
      this.root = null;
      return;
    }

    const style = doc.createElement("style");
    style.textContent = HUD_STYLES;
    const styleTarget = doc.head as HTMLElement | null;
    (styleTarget ?? container).appendChild(style);
    this.styleEl = style;

    const root = doc.createElement("div");
    root.className = "mc-hud-root";
    root.dataset["mecchaHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Vignettes
    const heartbeatVig = doc.createElement("div");
    heartbeatVig.className = "mc-vignette heartbeat";
    heartbeatVig.dataset["hudField"] = "heartbeat-vignette";
    root.appendChild(heartbeatVig);
    this.heartbeatVignetteEl = heartbeatVig;

    const zoomVig = doc.createElement("div");
    zoomVig.className = "mc-vignette zoom";
    zoomVig.dataset["hudField"] = "zoom-vignette";
    root.appendChild(zoomVig);
    this.zoomVignetteEl = zoomVig;

    // Top-center game-show timer bar
    const topBar = doc.createElement("div");
    topBar.className = "mc-top-bar";
    topBar.dataset["hudField"] = "top-bar";

    const hiderIcons = doc.createElement("div");
    hiderIcons.className = "mc-top-silhouettes";
    hiderIcons.dataset["hudField"] = "hider-icons";

    const centerClock = doc.createElement("div");
    centerClock.className = "mc-top-center-clock";
    centerClock.appendChild(buildHourglassSvg(doc));
    const clockStack = doc.createElement("div");
    clockStack.className = "mc-clock-stack";
    const timerEl = doc.createElement("div");
    timerEl.className = "mc-timer-num";
    timerEl.dataset["hudField"] = "timer";
    timerEl.textContent = "40";
    const phaseLabelEl = doc.createElement("div");
    phaseLabelEl.className = "mc-phase-label";
    phaseLabelEl.dataset["hudField"] = "phase-label";
    phaseLabelEl.textContent = "PREP";
    clockStack.appendChild(timerEl);
    clockStack.appendChild(phaseLabelEl);
    centerClock.appendChild(clockStack);

    const seekerIconWrap = doc.createElement("div");
    seekerIconWrap.className = "mc-top-silhouettes";
    const seekerSil = doc.createElement("span");
    seekerSil.className = "mc-sil-icon";
    seekerSil.appendChild(buildSilhouetteSvg(doc, "#fb7185"));
    seekerIconWrap.appendChild(seekerSil);

    topBar.appendChild(hiderIcons);
    topBar.appendChild(centerClock);
    topBar.appendChild(seekerIconWrap);
    root.appendChild(topBar);
    this.topBarEl = topBar;
    this.hiderIconsEl = hiderIcons;
    this.timerEl = timerEl;
    this.phaseLabelEl = phaseLabelEl;

    // Buried Warning & Toast
    const buried = doc.createElement("div");
    buried.className = "mc-buried-warning";
    buried.dataset["hudField"] = "buried-warning";
    buried.textContent = "⚠ BURIED TOO MUCH!";
    root.appendChild(buried);
    this.buriedWarningEl = buried;

    const toast = doc.createElement("div");
    toast.className = "mc-toast";
    toast.dataset["hudField"] = "toast";
    root.appendChild(toast);
    this.toastEl = toast;

    // Build modular layers
    const hiderLayer = this.buildHiderHud(doc);
    root.appendChild(hiderLayer.layer);
    this.hiderHudEl = hiderLayer.layer;
    this.camoCardEl = hiderLayer.camoCard;
    this.camoPctEl = hiderLayer.camoPct;
    this.camoFillEl = hiderLayer.camoFill;
    this.surfaceDotEl = hiderLayer.surfaceDot;
    this.surfaceLabelEl = hiderLayer.surfaceLabel;
    this.roughnessBadgeEl = hiderLayer.roughnessBadge;
    this.poseBadgeEl = hiderLayer.poseBadge;
    this.wallStickBadgeEl = hiderLayer.wallStickBadge;
    this.tauntBadgeEl = hiderLayer.tauntBadge;
    this.actionStripEl = hiderLayer.actionStrip;

    const seekerLayer = this.buildSeekerHud(doc);
    root.appendChild(seekerLayer.layer);
    this.seekerHudEl = seekerLayer.layer;
    this.seekerPrepBannerEl = seekerLayer.prepBanner;
    this.crosshairEl = seekerLayer.crosshair;
    this.remainingNumEl = seekerLayer.remainingNum;
    this.sonarPillEl = seekerLayer.sonarPill;
    this.sonarIndicatorEl = seekerLayer.sonarIndicator;
    this.sonarArrowEl = seekerLayer.sonarArrow;

    const paintLayer = this.buildPaintStudioOverlay(doc);
    root.appendChild(paintLayer.overlay);
    this.paintOverlayEl = paintLayer.overlay;
    this.paintPreviewEl = paintLayer.preview;
    this.paintHexEl = paintLayer.hex;
    this.paintDropperLabelEl = paintLayer.dropperLabel;
    this.hueSliderEl = paintLayer.hueSlider;
    this.satSliderEl = paintLayer.satSlider;
    this.valSliderEl = paintLayer.valSlider;
    this.hueValEl = paintLayer.hueVal;
    this.satValEl = paintLayer.satVal;
    this.valValEl = paintLayer.valVal;
    this.roughnessSliderEl = paintLayer.roughnessSlider;
    this.roughnessReadoutEl = paintLayer.roughnessReadout;
    this.paintReticleEl = paintLayer.reticle;

    const poseOverlay = this.buildPoseOverlay(doc);
    root.appendChild(poseOverlay);
    this.poseOverlayEl = poseOverlay;

    const titleLayer = this.buildTitleOverlay(doc);
    root.appendChild(titleLayer.overlay);
    this.titleOverlayEl = titleLayer.overlay;
    this.titleRoleSectionEl = titleLayer.roleSection;
    this.titleStageSectionEl = titleLayer.stageSection;
    this.titleStartBtn = titleLayer.startBtn;
    this.titleLauncherBtn = titleLayer.launcherBtn;
    this.titleBestBadgeEl = titleLayer.bestBadge;
    this.titleHintsEl = titleLayer.hintsEl;

    const revealLayer = this.buildRevealOverlay(doc);
    root.appendChild(revealLayer.overlay);
    this.revealOverlayEl = revealLayer.overlay;
    this.revealHeadlineEl = revealLayer.headline;
    this.revealDetailEl = revealLayer.detail;
    this.revealRankEl = revealLayer.rank;
    this.revealNewBestEl = revealLayer.newBest;
    this.revealBaseLabelEl = revealLayer.baseLabel;
    this.revealCamoLabelEl = revealLayer.camoLabel;
    this.revealNerveLabelEl = revealLayer.nerveLabel;
    this.revealBonusLabelEl = revealLayer.bonusLabel;
    this.revealBaseScoreEl = revealLayer.baseScore;
    this.revealCamoScoreEl = revealLayer.camoScore;
    this.revealNerveScoreEl = revealLayer.nerveScore;
    this.revealBonusScoreEl = revealLayer.bonusScore;
    this.revealTotalScoreEl = revealLayer.totalScore;

    const pauseLayer = this.buildPauseOverlay(doc);
    root.appendChild(pauseLayer.overlay);
    this.pauseOverlayEl = pauseLayer.overlay;
    this.pauseSubEl = pauseLayer.sub;
    this.pauseCtrlListEl = pauseLayer.ctrlList;
    this.pauseTipListEl = pauseLayer.tipList;
  }

  private buildHiderHud(doc: Document): {
    readonly layer: HTMLDivElement;
    readonly camoCard: HTMLDivElement;
    readonly camoPct: HTMLDivElement;
    readonly camoFill: HTMLDivElement;
    readonly surfaceDot: HTMLSpanElement;
    readonly surfaceLabel: HTMLSpanElement;
    readonly roughnessBadge: HTMLSpanElement;
    readonly poseBadge: HTMLSpanElement;
    readonly wallStickBadge: HTMLSpanElement;
    readonly tauntBadge: HTMLSpanElement;
    readonly actionStrip: HTMLDivElement;
  } {
    const layer = doc.createElement("div");
    layer.className = "mc-hider-hud";
    layer.dataset["hudField"] = "hider-hud";

    const camoCard = doc.createElement("div");
    camoCard.className = "mc-card mc-camo-card";
    camoCard.dataset["hudField"] = "camo-meter";

    const camoHead = doc.createElement("div");
    camoHead.className = "mc-camo-head";
    const camoTitle = doc.createElement("span");
    camoTitle.className = "mc-camo-title";
    camoTitle.textContent = "CAMO BLEND";
    const camoPct = doc.createElement("div");
    camoPct.className = "mc-camo-pct";
    camoPct.dataset["hudField"] = "camo-percent";
    camoPct.textContent = "0%";
    camoHead.appendChild(camoTitle);
    camoHead.appendChild(camoPct);

    const track = doc.createElement("div");
    track.className = "mc-camo-track";
    const camoFill = doc.createElement("div");
    camoFill.className = "mc-camo-fill";
    track.appendChild(camoFill);

    const meta = doc.createElement("div");
    meta.className = "mc-camo-meta";
    const surfaceChip = doc.createElement("span");
    surfaceChip.className = "mc-surface-chip";
    const surfaceDot = doc.createElement("span");
    surfaceDot.className = "mc-surface-dot";
    const surfaceLabel = doc.createElement("span");
    surfaceLabel.className = "mc-surface-text";
    surfaceChip.appendChild(surfaceDot);
    surfaceChip.appendChild(surfaceLabel);

    const roughnessBadge = doc.createElement("span");
    roughnessBadge.className = "mc-pill-badge";
    roughnessBadge.textContent = "MATTE";

    meta.appendChild(surfaceChip);
    meta.appendChild(roughnessBadge);

    const badgeRow = doc.createElement("div");
    badgeRow.className = "mc-badge-row";
    const poseBadge = doc.createElement("span");
    poseBadge.className = "mc-pill-badge";
    poseBadge.dataset["hudField"] = "pose-badge";
    poseBadge.textContent = "POSE: STAND";

    const wallStickBadge = doc.createElement("span");
    wallStickBadge.className = "mc-pill-badge wall";
    wallStickBadge.dataset["hudField"] = "wall-stick-badge";
    wallStickBadge.textContent = "WALL-STUCK";
    wallStickBadge.style.display = "none";

    const tauntBadge = doc.createElement("span");
    tauntBadge.className = "mc-pill-badge taunt";
    tauntBadge.dataset["hudField"] = "taunt-badge";
    tauntBadge.style.display = "none";

    badgeRow.appendChild(poseBadge);
    badgeRow.appendChild(wallStickBadge);
    badgeRow.appendChild(tauntBadge);

    camoCard.appendChild(camoHead);
    camoCard.appendChild(track);
    camoCard.appendChild(meta);
    camoCard.appendChild(badgeRow);
    layer.appendChild(camoCard);

    const actionStrip = doc.createElement("div");
    actionStrip.className = "mc-action-strip";
    actionStrip.dataset["hudField"] = "action-strip";
    layer.appendChild(actionStrip);

    return {
      layer,
      camoCard,
      camoPct,
      camoFill,
      surfaceDot,
      surfaceLabel,
      roughnessBadge,
      poseBadge,
      wallStickBadge,
      tauntBadge,
      actionStrip,
    };
  }

  private buildSeekerHud(doc: Document): {
    readonly layer: HTMLDivElement;
    readonly prepBanner: HTMLDivElement;
    readonly crosshair: HTMLDivElement;
    readonly remainingNum: HTMLSpanElement;
    readonly sonarPill: HTMLDivElement;
    readonly sonarIndicator: HTMLDivElement;
    readonly sonarArrow: HTMLSpanElement;
  } {
    const layer = doc.createElement("div");
    layer.className = "mc-seeker-hud";
    layer.dataset["hudField"] = "seeker-hud";

    const prepBanner = doc.createElement("div");
    prepBanner.className = "mc-seeker-prep-banner";
    const prepTitle = doc.createElement("div");
    prepTitle.className = "mc-seeker-prep-title";
    prepTitle.textContent = "CHAMELEONS ARE HIDING...";
    const prepSub = doc.createElement("div");
    prepSub.className = "mc-seeker-prep-sub";
    prepSub.textContent = "Ready your Painted Shotgun!";
    prepBanner.appendChild(prepTitle);
    prepBanner.appendChild(prepSub);
    layer.appendChild(prepBanner);

    const crosshair = doc.createElement("div");
    crosshair.className = "mc-crosshair";
    crosshair.dataset["hudField"] = "crosshair";
    crosshair.appendChild(buildCrosshairSvg(doc));
    layer.appendChild(crosshair);

    const sonarIndicator = doc.createElement("div");
    sonarIndicator.className = "mc-sonar-indicator";
    sonarIndicator.dataset["hudField"] = "sonar-indicator";
    const sonarArrow = doc.createElement("span");
    sonarArrow.className = "mc-sonar-arrow";
    sonarArrow.textContent = "▲";
    const sonarText = doc.createElement("span");
    sonarText.textContent = "WHISTLE SIGNAL DETECTED!";
    sonarIndicator.appendChild(sonarArrow);
    sonarIndicator.appendChild(sonarText);
    layer.appendChild(sonarIndicator);

    const heartsCard = doc.createElement("div");
    heartsCard.className = "mc-card mc-seeker-hearts-card";
    heartsCard.dataset["hudField"] = "hearts";
    const heartsLabel = doc.createElement("div");
    heartsLabel.className = "mc-hearts-label";
    heartsLabel.textContent = "MISS HEARTS";
    const heartsRow = doc.createElement("div");
    heartsRow.className = "mc-hearts-row";
    for (let i = 0; i < SEEKER_MAX_HEARTS; i += 1) {
      const heart = doc.createElement("div");
      heart.className = "mc-heart";
      heart.dataset["heartIndex"] = String(i);
      heart.appendChild(buildHeartSvg(doc));
      heartsRow.appendChild(heart);
      this.heartEls.push(heart);
    }
    heartsCard.appendChild(heartsLabel);
    heartsCard.appendChild(heartsRow);
    layer.appendChild(heartsCard);

    const rightCard = doc.createElement("div");
    rightCard.className = "mc-card mc-seeker-right-card";
    const remRow = doc.createElement("div");
    remRow.className = "mc-remaining-row";
    const remLabel = doc.createElement("span");
    remLabel.className = "mc-remaining-label";
    remLabel.textContent = "CHAMELEONS LEFT";
    const remainingNum = doc.createElement("span");
    remainingNum.className = "mc-remaining-num";
    remainingNum.dataset["hudField"] = "remaining-hiders";
    remainingNum.textContent = "5";
    remRow.appendChild(remLabel);
    remRow.appendChild(remainingNum);

    const sonarPill = doc.createElement("div");
    sonarPill.className = "mc-sonar-pill";
    sonarPill.dataset["hudField"] = "sonar-pill";
    rightCard.appendChild(remRow);
    rightCard.appendChild(sonarPill);
    layer.appendChild(rightCard);

    return {
      layer,
      prepBanner,
      crosshair,
      remainingNum,
      sonarPill,
      sonarIndicator,
      sonarArrow,
    };
  }

  private buildPaintStudioOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly preview: HTMLDivElement;
    readonly hex: HTMLDivElement;
    readonly dropperLabel: HTMLDivElement;
    readonly hueSlider: HTMLInputElement;
    readonly satSlider: HTMLInputElement;
    readonly valSlider: HTMLInputElement;
    readonly hueVal: HTMLSpanElement;
    readonly satVal: HTMLSpanElement;
    readonly valVal: HTMLSpanElement;
    readonly roughnessSlider: HTMLInputElement;
    readonly roughnessReadout: HTMLSpanElement;
    readonly reticle: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "mc-paint-overlay";
    overlay.dataset["overlay"] = "paint";

    const panel = doc.createElement("div");
    panel.className = "mc-paint-panel";

    // Header
    const header = doc.createElement("div");
    header.className = "mc-paint-header";
    const title = doc.createElement("div");
    title.className = "mc-paint-title";
    title.textContent = "PAINT STUDIO";
    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "mc-paint-close-btn";
    closeBtn.dataset["paintAction"] = "close";
    closeBtn.textContent = "DONE";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onTogglePaintOverlay();
    });
    header.appendChild(title);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // Live color preview + Hex readout
    const previewRow = doc.createElement("div");
    previewRow.className = "mc-paint-preview-row";
    const preview = doc.createElement("div");
    preview.className = "mc-paint-swatch-big";
    preview.dataset["paintField"] = "preview";
    const previewInfo = doc.createElement("div");
    previewInfo.className = "mc-paint-preview-info";
    const hex = doc.createElement("div");
    hex.className = "mc-paint-hex";
    hex.dataset["paintField"] = "hex";
    hex.textContent = "#EDEFF2";
    const dropperLabel = doc.createElement("div");
    dropperLabel.className = "mc-paint-dropper-label";
    dropperLabel.textContent = "Sampled: Default";
    previewInfo.appendChild(hex);
    previewInfo.appendChild(dropperLabel);
    previewRow.appendChild(preview);
    previewRow.appendChild(previewInfo);
    panel.appendChild(previewRow);

    // HSV Sliders
    const hsvGroup = doc.createElement("div");
    hsvGroup.className = "mc-slider-group";

    const makeSlider = (
      label: string,
      sliderKey: string,
      min: string,
      max: string,
      step: string,
      onChange: (num: number) => void,
    ): {
      readonly row: HTMLDivElement;
      readonly input: HTMLInputElement;
      readonly valEl: HTMLSpanElement;
    } => {
      const row = doc.createElement("div");
      row.className = "mc-slider-row";
      const lbl = doc.createElement("span");
      lbl.className = "mc-slider-label";
      lbl.textContent = label;
      const input = doc.createElement("input");
      input.type = "range";
      input.className = "mc-slider-input";
      input.dataset["paintSlider"] = sliderKey;
      input.min = min;
      input.max = max;
      input.step = step;
      input.addEventListener("input", () => {
        const parsed = Number.parseFloat(input.value);
        if (Number.isFinite(parsed)) {
          onChange(parsed);
        }
      });
      const valEl = doc.createElement("span");
      valEl.className = "mc-slider-val";
      row.appendChild(lbl);
      row.appendChild(input);
      row.appendChild(valEl);
      hsvGroup.appendChild(row);
      return { row, input, valEl };
    };

    const hueCtrl = makeSlider("H", "hue", "0", "360", "1", (h) => {
      this.currentHsv = { ...this.currentHsv, h };
      this.actions.onSetHsv(h, this.currentHsv.s, this.currentHsv.v);
    });
    const satCtrl = makeSlider("S", "sat", "0", "100", "1", (sPct) => {
      const s = sPct / 100;
      this.currentHsv = { ...this.currentHsv, s };
      this.actions.onSetHsv(this.currentHsv.h, s, this.currentHsv.v);
    });
    const valCtrl = makeSlider("V", "val", "0", "100", "1", (vPct) => {
      const v = vPct / 100;
      this.currentHsv = { ...this.currentHsv, v };
      this.actions.onSetHsv(this.currentHsv.h, this.currentHsv.s, v);
    });
    this.paintFocusEls.set("hue", hueCtrl.row);
    this.paintFocusEls.set("sat", satCtrl.row);
    this.paintFocusEls.set("val", valCtrl.row);
    panel.appendChild(hsvGroup);

    // Roughness / Gloss slider
    const roughHead = doc.createElement("div");
    roughHead.className = "mc-section-head";
    const roughLbl = doc.createElement("span");
    roughLbl.textContent = "ROUGHNESS (GLOSS ↔ MATTE)";
    const roughnessReadout = doc.createElement("span");
    roughnessReadout.className = "mc-roughness-readout";
    roughnessReadout.dataset["paintField"] = "roughness";
    roughnessReadout.textContent = "0.75 MATTE";
    roughHead.appendChild(roughLbl);
    roughHead.appendChild(roughnessReadout);
    panel.appendChild(roughHead);

    const roughnessSlider = doc.createElement("input");
    roughnessSlider.type = "range";
    roughnessSlider.className = "mc-slider-input";
    roughnessSlider.dataset["paintSlider"] = "roughness";
    roughnessSlider.min = "0";
    roughnessSlider.max = "0.95";
    roughnessSlider.step = "0.01";
    roughnessSlider.addEventListener("input", () => {
      const parsed = Number.parseFloat(roughnessSlider.value);
      if (Number.isFinite(parsed)) {
        this.actions.onSetRoughness(parsed);
      }
    });
    this.paintFocusEls.set("roughness", roughnessSlider);
    panel.appendChild(roughnessSlider);

    // 3×8 Curated Swatch Grid (24 room-matched colors)
    const swatchHead = doc.createElement("div");
    swatchHead.className = "mc-section-head";
    swatchHead.textContent = "ROOM PALETTE (24)";
    panel.appendChild(swatchHead);

    const swatchGrid = doc.createElement("div");
    swatchGrid.className = "mc-swatch-grid";
    for (let i = 0; i < SWATCH_PALETTE.length; i += 1) {
      const colorHex = SWATCH_PALETTE[i] ?? "#EDEFF2";
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-swatch-btn";
      btn.dataset["paintSwatch"] = String(i);
      btn.style.backgroundColor = colorHex;
      btn.title = colorHex;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectSwatch(i);
      });
      swatchGrid.appendChild(btn);
      this.swatchBtns.push(btn);
    }
    this.paintFocusEls.set("swatch", swatchGrid);
    panel.appendChild(swatchGrid);

    // 8 Pattern Stamps
    const patHead = doc.createElement("div");
    patHead.className = "mc-section-head";
    patHead.textContent = "PATTERN STAMPS";
    panel.appendChild(patHead);

    const patGrid = doc.createElement("div");
    patGrid.className = "mc-pattern-grid";
    for (const pat of PATTERN_ORDER) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-chip-btn";
      btn.dataset["paintPattern"] = pat;
      btn.textContent = PATTERN_LABELS[pat];
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectPattern(pat);
      });
      patGrid.appendChild(btn);
      this.patternBtns.set(pat, btn);
    }
    this.paintFocusEls.set("pattern", patGrid);
    panel.appendChild(patGrid);

    // Body Zone Selector
    const zoneHead = doc.createElement("div");
    zoneHead.className = "mc-section-head";
    zoneHead.textContent = "TARGET BODY ZONE";
    panel.appendChild(zoneHead);

    const zoneGrid = doc.createElement("div");
    zoneGrid.className = "mc-zone-grid";
    for (const z of TARGET_ZONES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-chip-btn";
      btn.dataset["paintZone"] = z.id;
      btn.textContent = z.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectTargetZone(z.id);
      });
      zoneGrid.appendChild(btn);
      this.zoneBtns.set(z.id, btn);
    }
    this.paintFocusEls.set("zone", zoneGrid);
    panel.appendChild(zoneGrid);

    // Brush Size row
    const brushRow = doc.createElement("div");
    brushRow.className = "mc-brush-row";
    const brushLbl = doc.createElement("span");
    brushLbl.className = "mc-section-head";
    brushLbl.textContent = "BRUSH SIZE";
    const brushBtnsWrap = doc.createElement("div");
    brushBtnsWrap.className = "mc-brush-btns";
    for (const b of BRUSH_SIZES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-chip-btn";
      btn.dataset["paintBrush"] = b.id;
      btn.textContent = b.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectBrushSize(b.id);
      });
      brushBtnsWrap.appendChild(btn);
      this.brushBtns.set(b.id, btn);
    }
    brushRow.appendChild(brushLbl);
    brushRow.appendChild(brushBtnsWrap);
    this.paintFocusEls.set("brush", brushRow);
    panel.appendChild(brushRow);

    // Studio Action Buttons
    const actionsGrid = doc.createElement("div");
    actionsGrid.className = "mc-paint-actions-grid";

    const addStudioBtn = (
      actionKey: string,
      label: string,
      extraClass: string,
      onClick: () => void,
    ): HTMLButtonElement => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = extraClass ? `mc-studio-btn ${extraClass}` : "mc-studio-btn";
      btn.dataset["paintAction"] = actionKey;
      btn.textContent = label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      actionsGrid.appendChild(btn);
      return btn;
    };

    addStudioBtn("eyedropper", "3D Eyedropper", "dropper", () => {
      this.actions.onTriggerEyedropper();
    });
    addStudioBtn("fill", "Fill Body / Zone", "primary", () => {
      this.actions.onFillBodyOrZone();
    });
    addStudioBtn("undo", "Undo Stroke", "", () => {
      this.actions.onUndoPaint();
    });
    const resetBtn = addStudioBtn("reset", "Reset White", "", () => {
      this.actions.onResetPaintWhite();
    });
    this.paintFocusEls.set("reset", resetBtn);
    panel.appendChild(actionsGrid);

    overlay.appendChild(panel);

    // Floating 3D Paintbrush Reticle
    const reticle = doc.createElement("div");
    reticle.className = "mc-paint-reticle";
    reticle.dataset["paintField"] = "reticle";
    overlay.appendChild(reticle);

    return {
      overlay,
      preview,
      hex,
      dropperLabel,
      hueSlider: hueCtrl.input,
      satSlider: satCtrl.input,
      valSlider: valCtrl.input,
      hueVal: hueCtrl.valEl,
      satVal: satCtrl.valEl,
      valVal: valCtrl.valEl,
      roughnessSlider,
      roughnessReadout,
      reticle,
    };
  }

  private buildPoseOverlay(doc: Document): HTMLDivElement {
    const overlay = doc.createElement("div");
    overlay.className = "mc-pose-overlay";
    overlay.dataset["overlay"] = "pose";

    const card = doc.createElement("div");
    card.className = "mc-card mc-pose-card";

    const head = doc.createElement("div");
    head.className = "mc-pose-head";
    const title = doc.createElement("div");
    title.className = "mc-pose-title";
    title.textContent = "POSE WHEEL • 8 SILHOUETTES";
    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "mc-paint-close-btn";
    closeBtn.dataset["poseAction"] = "close";
    closeBtn.textContent = "CLOSE";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onTogglePoseOverlay();
    });
    head.appendChild(title);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const grid = doc.createElement("div");
    grid.className = "mc-pose-grid";
    for (const pose of POSE_ORDER) {
      const meta = POSE_META[pose];
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-pose-btn";
      btn.dataset["poseOption"] = pose;
      btn.appendChild(buildPoseSvg(doc, pose));

      const nameEl = doc.createElement("div");
      nameEl.className = "mc-pose-name";
      nameEl.textContent = meta.shortLabel;
      const compEl = doc.createElement("div");
      compEl.className = "mc-pose-compact";
      compEl.textContent = `Stealth ${String(Math.round(meta.compactness * 100))}%`;

      btn.appendChild(nameEl);
      btn.appendChild(compEl);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectPose(pose);
        this.actions.onTogglePoseOverlay();
      });
      grid.appendChild(btn);
      this.poseCards.push({ pose, btn });
    }
    card.appendChild(grid);
    overlay.appendChild(card);
    return overlay;
  }

  private buildTitleOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly roleSection: HTMLDivElement;
    readonly stageSection: HTMLDivElement;
    readonly startBtn: HTMLButtonElement;
    readonly launcherBtn: HTMLButtonElement;
    readonly bestBadge: HTMLDivElement;
    readonly hintsEl: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "mc-title-overlay";
    overlay.dataset["overlay"] = "title";

    const col = doc.createElement("div");
    col.className = "mc-title-col";

    const brand = doc.createElement("div");
    const jp = doc.createElement("div");
    jp.className = "mc-logo-jp";
    jp.textContent = "めっちゃカメレオン • 3D CAMOUFLAGE HIDE & SEEK";
    const main = doc.createElement("h1");
    main.className = "mc-logo-main";
    main.textContent = GAME_TITLE.toUpperCase();
    const sub = doc.createElement("div");
    sub.className = "mc-logo-sub";
    sub.textContent =
      "Paint your body, match the gloss, strike a goofy pose—or hunt chameleons with a painted shotgun!";
    brand.appendChild(jp);
    brand.appendChild(main);
    brand.appendChild(sub);
    col.appendChild(brand);

    const bestBadge = doc.createElement("div");
    bestBadge.className = "mc-best-badge";
    bestBadge.dataset["titleField"] = "best-score";
    bestBadge.textContent = "BEST SCORE: 0 • BEST CAMO: 0%";
    col.appendChild(bestBadge);

    // Role Toggle Section
    const roleSection = doc.createElement("div");
    roleSection.className = "mc-title-section";
    const roleLabel = doc.createElement("div");
    roleLabel.className = "mc-section-head";
    roleLabel.textContent = "CHOOSE ROLE";
    roleSection.appendChild(roleLabel);

    const roleRow = doc.createElement("div");
    roleRow.className = "mc-role-row";
    const roleDefs: readonly {
      readonly role: GameRole;
      readonly title: string;
      readonly desc: string;
    }[] = [
      { role: "hider", title: "HIDER", desc: "Paint, Pose & Blend In" },
      { role: "seeker", title: "SEEKER", desc: "Hunt Chameleons (1st-Person)" },
    ];
    for (const def of roleDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = def.role === "seeker" ? "mc-role-btn seeker" : "mc-role-btn";
      btn.dataset["roleOption"] = def.role;
      const t = doc.createElement("div");
      t.className = "mc-role-title";
      t.textContent = def.title;
      const d = doc.createElement("div");
      d.className = "mc-role-desc";
      d.textContent = def.desc;
      btn.appendChild(t);
      btn.appendChild(d);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectRole(def.role);
      });
      roleRow.appendChild(btn);
      this.roleBtns.set(def.role, btn);
    }
    roleSection.appendChild(roleRow);
    col.appendChild(roleSection);

    // Stage Selector Section
    const stageSection = doc.createElement("div");
    stageSection.className = "mc-title-section";
    const stageLabel = doc.createElement("div");
    stageLabel.className = "mc-section-head";
    stageLabel.textContent = "SELECT 3D ARENA";
    stageSection.appendChild(stageLabel);

    const stageGrid = doc.createElement("div");
    stageGrid.className = "mc-stage-grid";
    for (const stageId of STAGE_ORDER) {
      const def = getStageDefinition(stageId);
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-stage-btn";
      btn.dataset["stageOption"] = stageId;

      const swatches = doc.createElement("div");
      swatches.className = "mc-stage-swatches";
      for (const hex of STAGE_ACCENTS[stageId]) {
        const dot = doc.createElement("span");
        dot.className = "mc-stage-dot";
        dot.style.backgroundColor = hex;
        swatches.appendChild(dot);
      }

      const nameEl = doc.createElement("div");
      nameEl.className = "mc-stage-name";
      nameEl.textContent = def.name;
      const bestEl = doc.createElement("div");
      bestEl.className = "mc-stage-best";
      bestEl.textContent = "BEST 0";

      btn.appendChild(swatches);
      btn.appendChild(nameEl);
      btn.appendChild(bestEl);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectStage(stageId);
      });
      stageGrid.appendChild(btn);
      this.stageCards.push({ id: stageId, btn, bestEl });
    }
    stageSection.appendChild(stageGrid);
    col.appendChild(stageSection);

    // Primary CTAs
    const ctaRow = doc.createElement("div");
    ctaRow.className = "mc-title-cta-row";

    const startBtn = doc.createElement("button");
    startBtn.type = "button";
    startBtn.tabIndex = -1;
    startBtn.className = "mc-cta-btn primary";
    startBtn.dataset["titleAction"] = "start";
    startBtn.textContent = "PLAY ROUND";
    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartRound();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.tabIndex = -1;
    launcherBtn.className = "mc-cta-btn secondary";
    launcherBtn.dataset["titleAction"] = "launcher";
    launcherBtn.textContent = "LAUNCHER";
    launcherBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onReturnToLauncher();
    });

    ctaRow.appendChild(startBtn);
    ctaRow.appendChild(launcherBtn);
    col.appendChild(ctaRow);

    overlay.appendChild(col);

    const hintsEl = doc.createElement("div");
    hintsEl.className = "mc-title-hints";
    hintsEl.dataset["titleField"] = "hints";
    overlay.appendChild(hintsEl);

    return {
      overlay,
      roleSection,
      stageSection,
      startBtn,
      launcherBtn,
      bestBadge,
      hintsEl,
    };
  }

  private buildRevealOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly headline: HTMLHeadingElement;
    readonly detail: HTMLDivElement;
    readonly rank: HTMLDivElement;
    readonly newBest: HTMLDivElement;
    readonly baseLabel: HTMLSpanElement;
    readonly camoLabel: HTMLSpanElement;
    readonly nerveLabel: HTMLSpanElement;
    readonly bonusLabel: HTMLSpanElement;
    readonly baseScore: HTMLSpanElement;
    readonly camoScore: HTMLSpanElement;
    readonly nerveScore: HTMLSpanElement;
    readonly bonusScore: HTMLSpanElement;
    readonly totalScore: HTMLSpanElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "mc-reveal-overlay";
    overlay.dataset["overlay"] = "reveal";

    const card = doc.createElement("div");
    card.className = "mc-card mc-reveal-card";

    const top = doc.createElement("div");
    top.className = "mc-reveal-top";
    const textCol = doc.createElement("div");
    const eyebrow = doc.createElement("div");
    eyebrow.className = "mc-reveal-eyebrow";
    eyebrow.textContent = "答え合わせ • REVEAL";
    const headline = doc.createElement("h2");
    headline.className = "mc-reveal-headline";
    headline.textContent = "MASTER OF CAMOUFLAGE!";
    const detail = doc.createElement("div");
    detail.className = "mc-reveal-detail";
    textCol.appendChild(eyebrow);
    textCol.appendChild(headline);
    textCol.appendChild(detail);

    const rank = doc.createElement("div");
    rank.className = "mc-rank-badge";
    rank.dataset["revealField"] = "rank";
    rank.textContent = "S";

    top.appendChild(textCol);
    top.appendChild(rank);
    card.appendChild(top);

    const newBest = doc.createElement("div");
    newBest.className = "mc-new-best-pill";
    newBest.textContent = "★ NEW STAGE BEST!";
    card.appendChild(newBest);

    const scoreTable = doc.createElement("div");
    scoreTable.className = "mc-score-table";

    const addRow = (
      label: string,
      isTotal = false,
      dataField?: string,
    ): { readonly labelEl: HTMLSpanElement; readonly valEl: HTMLSpanElement } => {
      const row = doc.createElement("div");
      row.className = isTotal ? "mc-score-row total" : "mc-score-row";
      const l = doc.createElement("span");
      l.textContent = label;
      const v = doc.createElement("span");
      v.textContent = "0";
      if (dataField) {
        v.dataset["revealField"] = dataField;
      }
      row.appendChild(l);
      row.appendChild(v);
      scoreTable.appendChild(row);
      return { labelEl: l, valEl: v };
    };

    const baseRow = addRow("Round Result");
    const camoRow = addRow("Camo Blend");
    const nerveRow = addRow("Nerve / Accuracy");
    const bonusRow = addRow("Taunt / Speed Bonus");
    const totalRow = addRow("TOTAL SCORE", true, "total-score");
    card.appendChild(scoreTable);

    const actionsRow = doc.createElement("div");
    actionsRow.className = "mc-reveal-actions";

    const revealDefs: readonly {
      readonly key: string;
      readonly label: string;
      readonly fn: () => void;
    }[] = [
      {
        key: "replay",
        label: "Play Again",
        fn: () => {
          this.actions.onRestartRound();
        },
      },
      {
        key: "swap-role",
        label: "Swap Role",
        fn: () => {
          this.actions.onSwapRoleAndStart();
        },
      },
      {
        key: "next-stage",
        label: "Next Stage",
        fn: () => {
          this.actions.onNextStageAndStart();
        },
      },
      {
        key: "title",
        label: "Main Menu",
        fn: () => {
          this.actions.onReturnToTitle();
        },
      },
    ];

    for (const def of revealDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-menu-btn";
      btn.dataset["revealAction"] = def.key;
      btn.textContent = def.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        def.fn();
      });
      actionsRow.appendChild(btn);
      this.revealButtons.push(btn);
    }
    card.appendChild(actionsRow);
    overlay.appendChild(card);

    return {
      overlay,
      headline,
      detail,
      rank,
      newBest,
      baseLabel: baseRow.labelEl,
      camoLabel: camoRow.labelEl,
      nerveLabel: nerveRow.labelEl,
      bonusLabel: bonusRow.labelEl,
      baseScore: baseRow.valEl,
      camoScore: camoRow.valEl,
      nerveScore: nerveRow.valEl,
      bonusScore: bonusRow.valEl,
      totalScore: totalRow.valEl,
    };
  }

  private buildPauseOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly sub: HTMLDivElement;
    readonly ctrlList: HTMLDivElement;
    readonly tipList: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "mc-pause-overlay";
    overlay.dataset["overlay"] = "paused";

    const header = doc.createElement("div");
    header.className = "mc-pause-header";
    const title = doc.createElement("h2");
    title.className = "mc-pause-title";
    title.textContent = "PAUSED";
    const sub = doc.createElement("div");
    sub.className = "mc-pause-sub";
    sub.textContent = "GRAND PARTY MANSION • HIDER";
    header.appendChild(title);
    header.appendChild(sub);
    overlay.appendChild(header);

    const cards = doc.createElement("div");
    cards.className = "mc-pause-cards";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "mc-card mc-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "mc-guide-title";
    ctrlTitle.textContent = "CONTROLS";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "mc-ctrl-list";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(ctrlList);

    const tipCard = doc.createElement("div");
    tipCard.className = "mc-card mc-guide-card";
    tipCard.dataset["pauseTipsCard"] = "true";
    const tipTitle = doc.createElement("div");
    tipTitle.className = "mc-guide-title";
    tipTitle.textContent = "CAMOUFLAGE & HUNTING TIPS";
    const tipList = doc.createElement("div");
    tipList.className = "mc-tip-list";
    tipCard.appendChild(tipTitle);
    tipCard.appendChild(tipList);

    cards.appendChild(ctrlCard);
    cards.appendChild(tipCard);
    overlay.appendChild(cards);

    const btnRow = doc.createElement("div");
    btnRow.className = "mc-pause-actions";
    const pauseDefs: readonly { readonly label: string; readonly fn: () => void }[] = [
      {
        label: "Resume",
        fn: () => {
          this.actions.onResume();
        },
      },
      {
        label: "Restart Round",
        fn: () => {
          this.actions.onRestartRound();
        },
      },
      {
        label: "Title / Stage Select",
        fn: () => {
          this.actions.onReturnToTitle();
        },
      },
      {
        label: "Return to Launcher",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];
    for (let i = 0; i < pauseDefs.length; i += 1) {
      const def = pauseDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "mc-menu-btn";
      btn.dataset["pauseOption"] = String(i);
      btn.textContent = def.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        def.fn();
      });
      btnRow.appendChild(btn);
      this.pauseButtons.push(btn);
    }
    overlay.appendChild(btnRow);

    return { overlay, sub, ctrlList, tipList };
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    const scaleX = fittedWidth / LOGICAL_W;
    const scaleY = fittedHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  update(snapshot: MecchaSnapshot, inputMode: InputMode): void {
    if (this.disposed || !this.root) {
      return;
    }

    const useXbox = inputMode === "xbox";
    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.renderTitleHints(useXbox);
    }

    // 1. Layer visibility diff
    const visSig = `${snapshot.mode}:${snapshot.role}:${snapshot.activeOverlay}`;
    if (visSig !== this.lastVisibilitySig) {
      this.lastVisibilitySig = visSig;
      const inGameplay = snapshot.mode === "prep" || snapshot.mode === "hunt";
      const showTopBar = inGameplay || snapshot.mode === "reveal";

      if (this.topBarEl) {
        this.topBarEl.style.display = showTopBar ? "flex" : "none";
      }
      if (this.hiderHudEl) {
        this.hiderHudEl.style.display = inGameplay && snapshot.role === "hider" ? "block" : "none";
      }
      if (this.seekerHudEl) {
        this.seekerHudEl.style.display =
          inGameplay && snapshot.role === "seeker" ? "block" : "none";
      }
      if (this.camoCardEl) {
        this.camoCardEl.classList.toggle("shifted", snapshot.activeOverlay === "paint");
      }

      this.titleOverlayEl?.classList.toggle("visible", snapshot.mode === "title");
      this.paintOverlayEl?.classList.toggle(
        "visible",
        inGameplay && snapshot.activeOverlay === "paint",
      );
      this.poseOverlayEl?.classList.toggle(
        "visible",
        inGameplay && snapshot.activeOverlay === "pose",
      );
      this.revealOverlayEl?.classList.toggle("visible", snapshot.mode === "reveal");
      this.pauseOverlayEl?.classList.toggle("visible", snapshot.mode === "paused");
    }

    // 2. Global vignettes & toasts
    this.updateVignettes(snapshot);
    this.updateToast(snapshot.toastText);

    // 3. Mode-specific updates
    if (snapshot.mode === "title") {
      this.updateTitleOverlay(snapshot);
      this.updateBuriedWarning(false);
      return;
    }

    if (snapshot.mode === "paused") {
      this.updatePauseOverlay(snapshot, useXbox);
      this.updateBuriedWarning(false);
      return;
    }

    this.updateTopBar(snapshot);

    if (snapshot.mode === "reveal") {
      this.updateRevealOverlay(snapshot);
      this.updateBuriedWarning(false);
      return;
    }

    // Gameplay (`prep` or `hunt`)
    if (snapshot.role === "hider") {
      this.updateHiderHud(snapshot, useXbox);
      this.updateBuriedWarning(snapshot.playerHider?.camo.isBuriedWarning ?? false);
      if (snapshot.activeOverlay === "paint") {
        this.updatePaintStudio(snapshot);
      } else if (snapshot.activeOverlay === "pose") {
        this.updatePoseOverlay(snapshot);
      }
    } else {
      this.updateSeekerHud(snapshot, useXbox);
      this.updateBuriedWarning(false);
    }
  }

  private updateVignettes(snapshot: MecchaSnapshot): void {
    const inHuntHider = snapshot.mode === "hunt" && snapshot.role === "hider";
    const hbBucket = inHuntHider
      ? Math.round(Math.max(0, Math.min(1, snapshot.heartbeatIntensity)) * 20)
      : 0;
    if (hbBucket !== this.lastHeartbeatBucket) {
      this.lastHeartbeatBucket = hbBucket;
      if (this.heartbeatVignetteEl) {
        this.heartbeatVignetteEl.style.opacity = (hbBucket / 20).toFixed(2);
      }
    }

    const zooming =
      snapshot.mode === "hunt" && snapshot.role === "seeker" && snapshot.seeker.zooming;
    if (zooming !== this.lastZoomState) {
      this.lastZoomState = zooming;
      if (this.zoomVignetteEl) {
        this.zoomVignetteEl.style.opacity = zooming ? "1" : "0";
      }
      this.crosshairEl?.classList.toggle("zoomed", zooming);
    }
  }

  private updateToast(toastText: string | null): void {
    if (toastText === this.lastToastText || !this.toastEl) {
      return;
    }
    this.lastToastText = toastText;
    if (!toastText) {
      this.toastEl.style.display = "none";
      return;
    }
    this.toastEl.textContent = toastText;
    this.toastEl.style.display = "block";
  }

  private updateBuriedWarning(active: boolean): void {
    if (active === this.lastBuriedWarning || !this.buriedWarningEl) {
      return;
    }
    this.lastBuriedWarning = active;
    this.buriedWarningEl.style.display = active ? "inline-flex" : "none";
  }

  private updateTopBar(snapshot: MecchaSnapshot): void {
    const secs = formatTimer(snapshot.phaseTimeRemaining);
    const urgent = snapshot.mode !== "reveal" && snapshot.phaseTimeRemaining <= 10;
    const phaseText =
      snapshot.mode === "prep"
        ? snapshot.role === "hider"
          ? "PREP • PAINT & HIDE"
          : "HIDE COUNTDOWN"
        : snapshot.mode === "hunt"
          ? snapshot.role === "hider"
            ? "HUNT • STAY HIDDEN"
            : "HUNT • FIND THEM"
          : "答え合わせ • REVEAL";

    const barSig = `${secs}:${urgent ? "1" : "0"}:${snapshot.mode}:${phaseText}`;
    if (barSig !== this.lastTopBarSig) {
      this.lastTopBarSig = barSig;
      if (this.timerEl) {
        this.timerEl.textContent = snapshot.mode === "reveal" ? "0" : secs;
        this.timerEl.classList.toggle("urgent", urgent);
      }
      if (this.phaseLabelEl) {
        this.phaseLabelEl.textContent = phaseText;
        this.phaseLabelEl.className =
          snapshot.mode === "hunt"
            ? "mc-phase-label hunt"
            : snapshot.mode === "reveal"
              ? "mc-phase-label reveal"
              : "mc-phase-label";
      }
    }

    const iconsSig = `${String(snapshot.totalHiders)}:${String(snapshot.remainingHiders)}`;
    if (iconsSig !== this.lastTopBarIconsSig && this.hiderIconsEl) {
      this.lastTopBarIconsSig = iconsSig;
      const doc = this.hiderIconsEl.ownerDocument;
      this.hiderIconsEl.textContent = "";
      const total = Math.max(1, snapshot.totalHiders);
      for (let i = 0; i < total; i += 1) {
        const span = doc.createElement("span");
        span.className = i < snapshot.remainingHiders ? "mc-sil-icon" : "mc-sil-icon spotted";
        span.appendChild(buildSilhouetteSvg(doc, "#ffffff"));
        this.hiderIconsEl.appendChild(span);
      }
    }
  }

  private updateHiderHud(snapshot: MecchaSnapshot, useXbox: boolean): void {
    const hider = snapshot.playerHider;
    if (hider) {
      const pct = Math.max(0, Math.min(100, Math.round(hider.camo.totalPercent)));
      const roughLbl = getRoughnessLabel(hider.paint.roughness);
      const poseLbl = POSE_META[hider.pose].shortLabel.toUpperCase();
      const tauntSec = Math.ceil(hider.tauntSurviveTimer);
      const camoSig = `${String(pct)}:${hider.camo.nearestSurfaceHex}:${hider.camo.nearestSurfaceLabel}:${roughLbl}:${poseLbl}:${hider.wallStuck ? "1" : "0"}:${String(tauntSec)}`;

      if (camoSig !== this.lastHiderCamoSig) {
        this.lastHiderCamoSig = camoSig;
        const tierClass = pct >= 75 ? "" : pct >= 45 ? " mid" : " low";
        if (this.camoPctEl) {
          this.camoPctEl.textContent = `${String(pct)}%`;
          this.camoPctEl.className = `mc-camo-pct${tierClass}`;
        }
        if (this.camoFillEl) {
          this.camoFillEl.style.width = `${String(pct)}%`;
          this.camoFillEl.className = `mc-camo-fill${tierClass}`;
        }
        if (this.surfaceDotEl) {
          this.surfaceDotEl.style.backgroundColor = hider.camo.nearestSurfaceHex;
        }
        if (this.surfaceLabelEl) {
          this.surfaceLabelEl.textContent = hider.camo.nearestSurfaceLabel;
        }
        if (this.roughnessBadgeEl) {
          this.roughnessBadgeEl.textContent = roughLbl;
          this.roughnessBadgeEl.className =
            roughLbl === "GLOSSY" ? "mc-pill-badge glossy" : "mc-pill-badge";
        }
        if (this.poseBadgeEl) {
          this.poseBadgeEl.textContent = `POSE: ${poseLbl}`;
        }
        if (this.wallStickBadgeEl) {
          this.wallStickBadgeEl.style.display = hider.wallStuck ? "inline-flex" : "none";
        }
        if (this.tauntBadgeEl) {
          if (tauntSec > 0) {
            this.tauntBadgeEl.style.display = "inline-flex";
            this.tauntBadgeEl.textContent = `DAREDEVIL ${String(tauntSec)}s (+150)`;
          } else {
            this.tauntBadgeEl.style.display = "none";
          }
        }
      }
    }

    const wallStuck = hider?.wallStuck ?? false;
    const tauntCooling = (hider?.tauntWaveTimer ?? 0) > 0.2;
    const stripSig = `${snapshot.mode}:${snapshot.activeOverlay}:${useXbox ? "x" : "k"}:${wallStuck ? "1" : "0"}:${tauntCooling ? "1" : "0"}`;
    if (stripSig !== this.lastActionStripSig && this.actionStripEl) {
      this.lastActionStripSig = stripSig;
      this.renderActionStrip(
        snapshot.mode,
        snapshot.activeOverlay,
        useXbox,
        wallStuck,
        tauntCooling,
      );
    }
  }

  private renderActionStrip(
    mode: GameMode,
    overlay: ActiveOverlay,
    useXbox: boolean,
    wallStuck: boolean,
    tauntCooling: boolean,
  ): void {
    if (!this.actionStripEl) return;
    const doc = this.actionStripEl.ownerDocument;
    this.actionStripEl.textContent = "";

    const addPill = (
      glyph: XboxGlyphId,
      kbKey: string,
      label: string,
      extraClass: string,
      actionId: string,
      onClick?: () => void,
    ): void => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = extraClass ? `mc-action-pill ${extraClass}` : "mc-action-pill";
      btn.dataset["hudAction"] = actionId;
      if (useXbox) {
        btn.appendChild(createXboxGlyphElement(doc, glyph, { sizePx: 20, inline: true }));
      } else {
        btn.appendChild(createKeycap(doc, kbKey));
      }
      const txt = doc.createElement("span");
      txt.textContent = label;
      btn.appendChild(txt);
      if (onClick) {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
      }
      this.actionStripEl?.appendChild(btn);
    };

    if (mode === "prep") {
      addPill("Y", "Q", "Paint Studio", overlay === "paint" ? "active" : "", "toggle-paint", () => {
        this.actions.onTogglePaintOverlay();
      });
      addPill("RB", "F", "Pose Wheel", overlay === "pose" ? "active" : "", "toggle-pose", () => {
        this.actions.onTogglePoseOverlay();
      });
      addPill("LB", "Shift", "3D Eyedropper", "", "eyedropper", () => {
        this.actions.onTriggerEyedropper();
      });
      addPill(
        "X",
        "R",
        wallStuck ? "Detach Wall" : "Wall-Stick",
        wallStuck ? "active" : "",
        "wall",
        () => {
          this.actions.onToggleWallStick();
        },
      );
      addPill("LT", "E", "Lock Hide Early", "accent", "lock-hide", () => {
        this.actions.onLockHideEarly();
      });
    } else if (mode === "hunt") {
      addPill(
        "X",
        "R",
        tauntCooling ? "Whistling..." : "Whistle Taunt (+150)",
        "accent",
        "taunt",
        () => {
          this.actions.onTriggerTaunt();
        },
      );
      addPill("B", "Hold B", "Emergency Flee", "", "flee");
    }
  }

  private updateSeekerHud(snapshot: MecchaSnapshot, useXbox: boolean): void {
    const s = snapshot.seeker;
    const sonarReady = s.sonarCooldown <= 0.05;
    const sonarActive = s.sonarActiveTimer > 0;
    const sonarSec = Math.ceil(s.sonarCooldown);
    const sonarPillState = sonarActive ? "A" : sonarReady ? "R" : String(sonarSec);

    const sig = `${snapshot.mode}:${String(s.missHearts)}:${String(snapshot.remainingHiders)}:${sonarPillState}:${useXbox ? "x" : "k"}`;
    if (sig !== this.lastSeekerHudSig) {
      this.lastSeekerHudSig = sig;

      if (this.seekerPrepBannerEl) {
        this.seekerPrepBannerEl.style.display = snapshot.mode === "prep" ? "flex" : "none";
      }
      if (this.crosshairEl) {
        this.crosshairEl.style.display = snapshot.mode === "hunt" ? "flex" : "none";
      }

      for (let i = 0; i < this.heartEls.length; i += 1) {
        this.heartEls[i]?.classList.toggle("empty", i >= s.missHearts);
      }
      if (this.remainingNumEl) {
        this.remainingNumEl.textContent = String(snapshot.remainingHiders);
      }

      if (this.sonarPillEl) {
        const iconMode = useXbox ? "xbox" : "kbm";
        if (this.sonarPillIconMode !== iconMode) {
          this.sonarPillIconMode = iconMode;
          const doc = this.sonarPillEl.ownerDocument;
          this.sonarPillEl.textContent = "";
          this.sonarPillEl.appendChild(
            useXbox
              ? createXboxGlyphElement(doc, "RB", { sizePx: 18, inline: true })
              : createKeycap(doc, "F"),
          );
          const lbl = this.sonarPillLabelEl ?? doc.createElement("span");
          this.sonarPillLabelEl = lbl;
          this.sonarPillEl.appendChild(lbl);
        }

        const pillClass = sonarActive
          ? "mc-sonar-pill active"
          : sonarReady
            ? "mc-sonar-pill"
            : "mc-sonar-pill cooldown";
        if (this.lastSonarPillClass !== pillClass) {
          this.lastSonarPillClass = pillClass;
          this.sonarPillEl.className = pillClass;
        }

        const pillLabel = sonarActive
          ? "SONAR TRACKING!"
          : sonarReady
            ? "SONAR PING READY"
            : `SONAR ${String(sonarSec)}s`;
        if (this.sonarPillLabelEl && this.lastSonarPillLabel !== pillLabel) {
          this.lastSonarPillLabel = pillLabel;
          this.sonarPillLabelEl.textContent = pillLabel;
        }
      }

      if (this.sonarIndicatorEl) {
        this.sonarIndicatorEl.style.display = sonarActive ? "inline-flex" : "none";
      }
    }

    if (sonarActive && this.sonarArrowEl) {
      let arrowDeg = 0;
      if (s.sonarTargetDir) {
        const targetAngle = Math.atan2(s.sonarTargetDir.x, s.sonarTargetDir.z);
        const computed = Math.round(((targetAngle - s.yaw) * 180) / Math.PI);
        arrowDeg = Number.isFinite(computed) ? computed : 0;
      }
      if (arrowDeg !== this.lastSonarArrowDeg) {
        this.lastSonarArrowDeg = arrowDeg;
        this.sonarArrowEl.style.transform = `rotate(${String(arrowDeg)}deg)`;
      }
    }
  }

  private updatePaintStudio(snapshot: MecchaSnapshot): void {
    const tool = snapshot.paintTool;
    const hInt = Math.round(tool.hue);
    const sPct = Math.round(tool.saturation * 100);
    const vPct = Math.round(tool.value * 100);
    const roughStr = tool.roughness.toFixed(2);
    const roughLbl = getRoughnessLabel(tool.roughness);

    const paintSig = `${tool.activeHex}:${String(hInt)}:${String(sPct)}:${String(vPct)}:${roughStr}:${tool.pattern}:${tool.targetZone}:${tool.brushSize}:${String(tool.swatchIndex)}:${tool.lastEyedropperLabel}:${tool.focusSection}`;
    if (paintSig !== this.lastPaintSig) {
      this.lastPaintSig = paintSig;
      this.currentHsv = { h: tool.hue, s: tool.saturation, v: tool.value };

      for (const [sec, el] of this.paintFocusEls) {
        el.classList.toggle(
          "mc-paint-focus",
          tool.focusSection !== "swatch" && sec === tool.focusSection,
        );
      }

      if (this.paintPreviewEl) {
        this.paintPreviewEl.style.backgroundColor = tool.activeHex;
      }
      if (this.paintHexEl) {
        this.paintHexEl.textContent = tool.activeHex;
      }
      if (this.paintDropperLabelEl) {
        this.paintDropperLabelEl.textContent = `Surface: ${tool.lastEyedropperLabel}`;
      }
      if (this.hueSliderEl && this.hueValEl) {
        this.hueSliderEl.value = String(hInt);
        this.hueValEl.textContent = `${String(hInt)}°`;
      }
      if (this.satSliderEl && this.satValEl) {
        this.satSliderEl.value = String(sPct);
        this.satValEl.textContent = `${String(sPct)}%`;
      }
      if (this.valSliderEl && this.valValEl) {
        this.valSliderEl.value = String(vPct);
        this.valValEl.textContent = `${String(vPct)}%`;
      }
      if (this.roughnessSliderEl && this.roughnessReadoutEl) {
        this.roughnessSliderEl.value = roughStr;
        this.roughnessReadoutEl.textContent = `${roughStr} ${roughLbl}`;
      }

      for (let i = 0; i < this.swatchBtns.length; i += 1) {
        this.swatchBtns[i]?.classList.toggle("selected", i === tool.swatchIndex);
      }
      for (const [pat, btn] of this.patternBtns) {
        btn.classList.toggle("selected", pat === tool.pattern);
      }
      for (const [zone, btn] of this.zoneBtns) {
        btn.classList.toggle("selected", zone === tool.targetZone);
      }
      for (const [size, btn] of this.brushBtns) {
        btn.classList.toggle("selected", size === tool.brushSize);
      }
    }

    // Floating 3D Paintbrush Reticle
    const retX = Math.round(tool.cursorU * LOGICAL_W);
    const retY = Math.round(tool.cursorV * LOGICAL_H);
    const sizeEntry = BRUSH_SIZES.find((b) => b.id === tool.brushSize) ?? BRUSH_SIZES[1];
    const retPx = sizeEntry?.reticlePx ?? 34;
    const retSig = `${String(retX)}:${String(retY)}:${String(retPx)}:${tool.activeHex}`;
    if (retSig !== this.lastReticleSig && this.paintReticleEl) {
      this.lastReticleSig = retSig;
      this.paintReticleEl.style.left = `${String(retX)}px`;
      this.paintReticleEl.style.top = `${String(retY)}px`;
      this.paintReticleEl.style.width = `${String(retPx)}px`;
      this.paintReticleEl.style.height = `${String(retPx)}px`;
      this.paintReticleEl.style.backgroundColor = tool.activeHex;
    }
  }

  private updatePoseOverlay(snapshot: MecchaSnapshot): void {
    const activePose = snapshot.playerHider?.pose ?? "stand";
    const poseSig = `${activePose}:${String(snapshot.poseFocusIndex)}`;
    if (poseSig === this.lastPoseSig) {
      return;
    }
    this.lastPoseSig = poseSig;

    for (let i = 0; i < this.poseCards.length; i += 1) {
      const card = this.poseCards[i];
      if (!card) continue;
      card.btn.classList.toggle("active", card.pose === activePose);
      card.btn.classList.toggle("focused", i === snapshot.poseFocusIndex);
    }
  }

  private renderTitleHints(useXbox: boolean): void {
    if (!this.titleHintsEl) return;
    const doc = this.titleHintsEl.ownerDocument;
    this.titleHintsEl.textContent = "";
    if (useXbox) {
      appendInlineHintElements(
        doc,
        this.titleHintsEl,
        [
          { glyph: "LS" },
          " / ",
          { glyph: "DPAD" },
          " Navigate   ",
          { glyph: "A" },
          " Confirm / Play",
        ],
        { sizePx: 18, inline: true },
      );
    } else {
      this.titleHintsEl.appendChild(createKeycap(doc, "WASD / Arrows"));
      const nav = doc.createElement("span");
      nav.textContent = "Navigate";
      this.titleHintsEl.appendChild(nav);
      this.titleHintsEl.appendChild(createKeycap(doc, "Enter / Click"));
      const go = doc.createElement("span");
      go.textContent = "Play Round";
      this.titleHintsEl.appendChild(go);
    }
  }

  private updateTitleOverlay(snapshot: MecchaSnapshot): void {
    const hs = snapshot.highScores;
    const activeBestKey = `${snapshot.stageId}:${snapshot.role}`;
    const activeBest = hs.bestScoreByStageRole[activeBestKey] ?? 0;
    let stageBestSig = "";
    for (const id of STAGE_ORDER) {
      stageBestSig += `|${String(hs.bestScoreByStageRole[`${id}:${snapshot.role}`] ?? 0)}`;
    }
    const sig = `${snapshot.role}:${snapshot.stageId}:${String(snapshot.titleFocusIndex)}:${String(activeBest)}:${String(hs.bestCamoPercent)}${stageBestSig}`;
    if (sig === this.lastTitleSig) {
      return;
    }
    this.lastTitleSig = sig;

    if (this.titleBestBadgeEl) {
      this.titleBestBadgeEl.textContent = `STAGE BEST: ${String(activeBest)} PTS • BEST CAMO: ${String(Math.round(hs.bestCamoPercent))}%`;
    }

    for (const [role, btn] of this.roleBtns) {
      btn.classList.toggle("selected", role === snapshot.role);
    }
    for (const card of this.stageCards) {
      card.btn.classList.toggle("selected", card.id === snapshot.stageId);
      const b = hs.bestScoreByStageRole[`${card.id}:${snapshot.role}`] ?? 0;
      card.bestEl.textContent = b > 0 ? `BEST ${String(b)}` : "UNPLAYED";
    }

    // Focus indicators matching simulation.ts stepTitleNavigation (0=Start, 1=Role, 2=Stage, 3=Launcher)
    this.titleStartBtn?.classList.toggle("mc-focus-ring", snapshot.titleFocusIndex === 0);
    this.titleRoleSectionEl?.classList.toggle("focused", snapshot.titleFocusIndex === 1);
    this.titleStageSectionEl?.classList.toggle("focused", snapshot.titleFocusIndex === 2);
    this.titleLauncherBtn?.classList.toggle("mc-focus-ring", snapshot.titleFocusIndex === 3);
  }

  private updateRevealOverlay(snapshot: MecchaSnapshot): void {
    const bd = snapshot.revealBreakdown;
    const sig = bd
      ? `${bd.role}:${bd.rank}:${String(bd.totalScore)}:${bd.isNewBest ? "1" : "0"}:${bd.headline}:${String(snapshot.revealFocusIndex)}`
      : `none:${String(snapshot.revealFocusIndex)}`;
    if (sig === this.lastRevealSig) {
      return;
    }
    this.lastRevealSig = sig;

    if (bd) {
      if (this.revealBaseLabelEl) {
        this.revealBaseLabelEl.textContent =
          bd.role === "hider" ? "Survival Result" : "Chameleons Found";
      }
      if (this.revealCamoLabelEl) {
        this.revealCamoLabelEl.textContent =
          bd.role === "hider" ? "Camo Blend Score" : "Miss Hearts Bonus";
      }
      if (this.revealNerveLabelEl) {
        this.revealNerveLabelEl.textContent =
          bd.role === "hider" ? "Nerve & Quick-Hide" : "Shot Accuracy";
      }
      if (this.revealBonusLabelEl) {
        this.revealBonusLabelEl.textContent =
          bd.role === "hider" ? "Daredevil Taunt" : "Speed Bonus";
      }
      if (this.revealHeadlineEl) {
        this.revealHeadlineEl.textContent = bd.headline;
      }
      if (this.revealDetailEl) {
        this.revealDetailEl.textContent = bd.detailLine;
      }
      if (this.revealRankEl) {
        const rank: RankGrade = bd.rank;
        this.revealRankEl.textContent = rank;
        this.revealRankEl.className = `mc-rank-badge rank-${rank}`;
      }
      if (this.revealNewBestEl) {
        this.revealNewBestEl.style.display = bd.isNewBest ? "inline-block" : "none";
      }
      if (this.revealBaseScoreEl) {
        this.revealBaseScoreEl.textContent = `+${String(bd.baseScore)}`;
      }
      if (this.revealCamoScoreEl) {
        this.revealCamoScoreEl.textContent = `+${String(bd.camoScore)}`;
      }
      if (this.revealNerveScoreEl) {
        this.revealNerveScoreEl.textContent = `+${String(bd.nerveOrAccuracyScore)}`;
      }
      if (this.revealBonusScoreEl) {
        this.revealBonusScoreEl.textContent = `+${String(bd.tauntOrSpeedScore)}`;
      }
      if (this.revealTotalScoreEl) {
        this.revealTotalScoreEl.textContent = `${String(bd.totalScore)} PTS`;
      }
    }

    for (let i = 0; i < this.revealButtons.length; i += 1) {
      this.revealButtons[i]?.classList.toggle("selected", i === snapshot.revealFocusIndex);
    }
  }

  private updatePauseOverlay(snapshot: MecchaSnapshot, useXbox: boolean): void {
    const guideSig = `${useXbox ? "xbox" : "kbm"}:${snapshot.stageId}:${snapshot.role}`;
    if (guideSig !== this.lastPauseGuideSig) {
      this.lastPauseGuideSig = guideSig;
      const stageDef = getStageDefinition(snapshot.stageId);
      if (this.pauseSubEl) {
        this.pauseSubEl.textContent = `${stageDef.name.toUpperCase()} • ${snapshot.role.toUpperCase()}`;
      }
      this.renderPauseGuide(useXbox, snapshot.stageId);
    }

    if (this.lastPauseFocus !== snapshot.pauseFocusIndex) {
      this.lastPauseFocus = snapshot.pauseFocusIndex;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        this.pauseButtons[i]?.classList.toggle("selected", i === snapshot.pauseFocusIndex);
      }
    }
  }

  private renderPauseGuide(useXbox: boolean, stageId: StageId): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) return;
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXbox ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    for (const row of PAUSE_CONTROL_ROWS) {
      const rowEl = doc.createElement("div");
      rowEl.className = "mc-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "mc-ctrl-action";
      actionEl.textContent = row.action;
      rowEl.appendChild(actionEl);

      const dotsEl = doc.createElement("span");
      dotsEl.className = "mc-ctrl-dots";
      rowEl.appendChild(dotsEl);

      const keysEl = doc.createElement("span");
      keysEl.className = "mc-ctrl-keys";
      if (useXbox) {
        appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 19 });
      } else {
        for (let i = 0; i < row.keyboardKeys.length; i += 1) {
          if (i > 0) {
            const sep = doc.createElement("span");
            sep.textContent = "/";
            keysEl.appendChild(sep);
          }
          const k = row.keyboardKeys[i];
          if (k) keysEl.appendChild(createKeycap(doc, k));
        }
      }
      rowEl.appendChild(keysEl);
      this.pauseCtrlListEl.appendChild(rowEl);
    }

    const allTips: readonly PauseTipSpec[] = [...BASE_PAUSE_TIPS, STAGE_PAUSE_TIPS[stageId]];
    for (const tip of allTips) {
      const item = doc.createElement("div");
      const titleEl = doc.createElement("div");
      titleEl.className = "mc-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "mc-tip-body";
      if (useXbox) {
        appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 17, inline: true });
      } else {
        for (const part of tip.keyboardParts) {
          if (typeof part === "string") {
            const s = doc.createElement("span");
            s.textContent = part;
            bodyEl.appendChild(s);
          } else {
            bodyEl.appendChild(createKeycap(doc, part.key, true));
          }
        }
      }
      item.appendChild(bodyEl);
      this.pauseTipListEl.appendChild(item);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.root?.remove();
    this.styleEl?.remove();
  }
}
