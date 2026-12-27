import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  CLASS_ORDER,
  CLASS_SPECS,
  GAME_TITLE,
  OPERATION_ORDER,
  OPERATION_SPECS,
  WEAPON_ORDER,
  WEAPON_SPECS,
} from "./constants.ts";
import type {
  ClassSpec,
  CommandoClassId,
  ContextPrompt,
  GameMode,
  HubModalKind,
  InputDisplayMode,
  MissionRank,
  MissionStage,
  OperationId,
  ToxicHudActions,
  ToxicHudSnapshot,
  ToxicLoadingState,
  WeaponId,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";

type TextOrKeyPart = string | { readonly key: string };
type BarracksFocusSection = ToxicHudSnapshot["barracksFocusSection"];
type BossTelegraphKind = ToxicHudSnapshot["bossTelegraph"];

interface PauseControlRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface PauseTipSpec {
  readonly title: string;
  readonly colorHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly TextOrKeyPart[];
}

const ON_FOOT_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Move / Strafe", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["W A S D"] },
  { action: "Aim / Look", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  {
    action: "Fire / Aim Down Sights",
    xboxTokens: [{ glyph: "RT" }, " / ", { glyph: "LT" }],
    keyboardKeys: ["LMB", "RMB / E"],
  },
  {
    action: "Jump / Sprint",
    xboxTokens: [{ glyph: "A" }, " / ", { glyph: "LS" }, " Click"],
    keyboardKeys: ["Space", "Shift"],
  },
  {
    action: '"WONDERBOY" Quick Melee',
    xboxTokens: [{ glyph: "B" }],
    keyboardKeys: ["B", "Backspace"],
  },
  {
    action: "Reload / Interact / Fortify",
    xboxTokens: [{ glyph: "X" }],
    keyboardKeys: ["R", "X"],
  },
  {
    action: "Cycle / Select Weapon",
    xboxTokens: [{ glyph: "Y" }],
    keyboardKeys: ["Q", "1 2 3"],
  },
  {
    action: "Throw Frag Grenade",
    xboxTokens: [{ glyph: "LB" }],
    keyboardKeys: ["G", "4"],
  },
  {
    action: "Class Tactical Skill",
    xboxTokens: [{ glyph: "RB" }],
    keyboardKeys: ["F"],
  },
];

const VEHICLE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Drive / Reverse / Steer", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["W A S D"] },
  {
    action: "Roof HMG Aim & Fire",
    xboxTokens: [{ glyph: "RS" }, " + ", { glyph: "RT" }],
    keyboardKeys: ["Mouse", "LMB"],
  },
  {
    action: "Steel Winch (Mud / Gate)",
    xboxTokens: [{ glyph: "LT" }, " / ", { glyph: "LB" }],
    keyboardKeys: ["RMB", "Shift / E"],
  },
  {
    action: "EMP Shockwave Blast",
    xboxTokens: [{ glyph: "RB" }, " / ", { glyph: "A" }],
    keyboardKeys: ["F", "Space"],
  },
  {
    action: "Exit Maverick / Pause",
    xboxTokens: [{ glyph: "X" }, " / ", { glyph: "MENU" }],
    keyboardKeys: ["R / X", "Esc"],
  },
];

const PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "OUTPOST HUB & BARRACKS OPS",
    colorHex: "#5CFF3B",
    xboxTokens: [
      "Test weapons on the Firing Range, swap classes at the Armory Locker, and tap ",
      { glyph: "X" },
      " at the Barracks Terminal to choose an Operation & deploy.",
    ],
    keyboardParts: [
      "Test weapons on the Firing Range, swap classes at the Armory Locker, and tap ",
      { key: "R / X" },
      " at the Barracks Terminal to choose an Operation & deploy.",
    ],
  },
  {
    title: "HELIPAD FORTIFICATIONS • SPARE PARTS",
    colorHex: "#3DE8FF",
    xboxTokens: [
      "Earn Spare Parts from Sludge Nests & Supply Crates. Tap ",
      { glyph: "X" },
      " on Helipad choke pads to deploy Barbed Wire, Shock Coils & Auto-Turrets!",
    ],
    keyboardParts: [
      "Earn Spare Parts from Sludge Nests & Supply Crates. Tap ",
      { key: "R / X" },
      " on Helipad choke pads to deploy Barbed Wire, Shock Coils & Auto-Turrets!",
    ],
  },
  {
    title: "SLOB PUSTULES & TELEGRAPHS",
    colorHex: "#FF2E88",
    xboxTokens: [
      "Aim down sights (",
      { glyph: "LT" },
      ") at glowing crimson shoulder pustules for 2.5× crits. Evade immediately when Ground Slam or Bull Rush warnings flash!",
    ],
    keyboardParts: [
      "Aim down sights (",
      { key: "RMB" },
      ") at glowing crimson shoulder pustules for 2.5× crits. Evade immediately when Ground Slam or Bull Rush warnings flash!",
    ],
  },
  {
    title: "STEEL WINCH, BAT & EMP RECOVERY",
    colorHex: "#FF7A14",
    xboxTokens: [
      "Hold ",
      { glyph: "LT" },
      " in the Maverick to winch out of mud or rip open the Blast Gate. Tap ",
      { glyph: "B" },
      " for Wonderboy bat knockback & ",
      { glyph: "RB" },
      " for vehicle EMP!",
    ],
    keyboardParts: [
      "Hold ",
      { key: "RMB" },
      " in the Maverick to winch out of mud or rip open the Blast Gate. Tap ",
      { key: "B" },
      " for Wonderboy bat knockback & ",
      { key: "F" },
      " for vehicle EMP!",
    ],
  },
];

const CLASS_ICON_PATHS: Readonly<Record<CommandoClassId, string>> = {
  strike:
    "M14 3c1.8 4.2 6.5 6.8 6.5 12.2A6.5 6.5 0 0 1 14 21.8a6.5 6.5 0 0 1-6.5-6.6c0-2.5 1.3-4.9 3-6.7.2 2.1 1.4 3.4 2.7 3.8-.8-3.2-.4-6.3.8-9.3Z",
  operator:
    "M4 8h6l2 2h4l2-2h6v3h-5l-1 4 3 3-2 2-3-3h-4l-3 3-2-2 3-3-1-4H4V8Zm10 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  medic: "M11 4h6v7h7v6h-7v7h-6v-7H4v-6h7V4Z",
  defender:
    "M14 3 23 7v6.5c0 5.4-3.8 9.9-9 11.5-5.2-1.6-9-6.1-9-11.5V7l9-4Zm0 5-4 6h3.5l-1 5 4.5-6.5h-3.4L14 8Z",
};

const HUD_STYLES = `
.tc-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Bahnschrift", "Segoe UI", "Trebuchet MS", system-ui, -apple-system, sans-serif;
  color: #f1f5f9;
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.tc-hud-root * {
  box-sizing: border-box;
}
.tc-panel {
  background: rgba(11, 16, 23, 0.92);
  border: 1.5px solid rgba(92, 255, 59, 0.34);
  border-radius: 10px;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.58);
}
.tc-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 5px;
  background: #17202c;
  border: 1.5px solid #3de8ff;
  color: #f8fafc;
  font-family: inherit;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.45px;
  line-height: 1.2;
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.65);
  white-space: nowrap;
}
.tc-keycap.inline {
  padding: 1px 5px;
  font-size: 10.5px;
  margin: 0 2px;
}
.tc-focus-ring {
  outline: 3px solid #5cff3b;
  outline-offset: 2px;
  box-shadow: 0 0 0 2px rgba(11, 16, 23, 0.96), 0 0 22px rgba(92, 255, 59, 0.58);
}

/* ---- Vignettes & Screen-Edge Blood Spatter ---- */
.tc-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  display: none;
  will-change: opacity;
  z-index: 1;
}
.tc-vignette.damage {
  background: radial-gradient(circle at center, rgba(255, 30, 38, 0) 48%, rgba(255, 30, 38, 0.72) 100%);
}
.tc-vignette.sludge {
  background: radial-gradient(circle at center, rgba(92, 255, 59, 0) 58%, rgba(50, 217, 78, 0.48) 100%);
}
.tc-blood-spatter {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  display: none;
  will-change: opacity;
  z-index: 1;
}
.tc-blood-spatter svg {
  display: block;
  width: 100%;
  height: 100%;
}
.tc-blood-cluster {
  opacity: 0;
}
.tc-blood-cluster.active {
  opacity: 1;
}

/* ---- Live HUD Root (Playable Outpost Hub + Active Mission) ---- */
.tc-playing-hud {
  position: absolute;
  inset: 0;
  display: none;
  z-index: 2;
}
.tc-playing-hud.visible {
  display: block;
}

/* ---- Top-Left Score, Spare Parts & Radio ---- */
.tc-top-left {
  position: absolute;
  top: 28px;
  left: 28px;
  width: 348px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  contain: layout style;
}
.tc-score-strip {
  padding: 8px 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border-left: 4px solid #ff2e88;
  contain: layout style paint;
}
.tc-score-strip.hidden {
  display: none;
}
.tc-stat-mini {
  display: flex;
  flex-direction: column;
  line-height: 1.05;
}
.tc-stat-mini-lbl {
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #94a3b8;
}
.tc-stat-mini-val {
  font-size: 18px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
}
.tc-stat-mini-val.score {
  color: #5cff3b;
}
.tc-stat-mini-val.horde {
  color: #ff7a14;
}
.tc-spare-parts-badge {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 8px;
  background: rgba(14, 22, 30, 0.94);
  border: 1.5px solid rgba(245, 158, 32, 0.55);
  border-left: 4px solid #f59e20;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
  contain: layout style paint;
}
.tc-spare-parts-badge.hidden {
  display: none;
}
.tc-spare-parts-badge.empty {
  border-color: rgba(148, 163, 184, 0.34);
  border-left-color: #64748b;
}
.tc-spare-parts-main {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #ffd24d;
  font-variant-numeric: tabular-nums;
}
.tc-spare-parts-badge.empty .tc-spare-parts-main {
  color: #94a3b8;
}
.tc-spare-parts-sub {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-radio-banner {
  display: none;
  padding: 9px 13px;
  border-left: 4px solid #5cff3b;
  border-color: rgba(92, 255, 59, 0.62);
  background: rgba(10, 18, 16, 0.93);
  contain: layout style paint;
}
.tc-radio-banner.visible {
  display: block;
}
.tc-radio-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 3px;
}
.tc-radio-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #5cff3b;
  box-shadow: 0 0 8px #5cff3b;
}
.tc-radio-speaker {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #5cff3b;
}
.tc-radio-text {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.28;
  color: #e2e8f0;
}

/* ---- Top-Center Outpost Hub Banner, Objective, Compass, Boss & Extraction ---- */
.tc-top-center {
  position: absolute;
  top: 26px;
  left: 50%;
  transform: translateX(-50%);
  width: 520px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  contain: layout style;
}
.tc-hub-banner {
  display: none;
  width: 100%;
  padding: 9px 16px;
  flex-direction: column;
  gap: 4px;
  background: rgba(10, 17, 22, 0.93);
  border: 1.5px solid rgba(245, 158, 32, 0.56);
  border-top: 3px solid #f59e20;
  border-radius: 10px;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.58);
  contain: layout style paint;
}
.tc-hub-banner.visible {
  display: flex;
}
.tc-hub-banner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.tc-hub-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #ffd24d;
}
.tc-hub-op-chip {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(18, 30, 42, 0.96);
  border: 1px solid rgba(61, 232, 255, 0.6);
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #3de8ff;
  white-space: nowrap;
}
.tc-hub-guidance {
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #e2e8f0;
}
.tc-range-badge {
  display: none;
  align-items: center;
  gap: 10px;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(12, 22, 18, 0.94);
  border: 1.5px solid #5cff3b;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
}
.tc-range-badge.visible {
  display: inline-flex;
}
.tc-range-tag {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #f59e20;
}
.tc-range-stats {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #5cff3b;
  font-variant-numeric: tabular-nums;
}
.tc-objective-card {
  width: 100%;
  padding: 9px 16px;
  border-top: 3px solid #3de8ff;
  border-color: rgba(61, 232, 255, 0.48);
  display: flex;
  flex-direction: column;
  gap: 4px;
  contain: layout style paint;
}
.tc-objective-card.hidden {
  display: none;
}
.tc-obj-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.tc-stage-tag {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-compass-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(20, 32, 46, 0.95);
  border: 1px solid rgba(61, 232, 255, 0.55);
  font-size: 11.5px;
  font-weight: 900;
  color: #e0f2fe;
  font-variant-numeric: tabular-nums;
}
.tc-compass-arrow {
  display: inline-block;
  font-size: 13px;
  line-height: 1;
  color: #5cff3b;
  will-change: transform;
  contain: layout style;
}
.tc-obj-title {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 1.1;
}
.tc-obj-detail {
  font-size: 12.5px;
  font-weight: 700;
  color: #cbd5e1;
}
.tc-gate-progress {
  display: none;
  width: 100%;
  margin-top: 4px;
}
.tc-gate-progress.visible {
  display: block;
}
.tc-gate-label {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #ff7a14;
  margin-bottom: 3px;
}
.tc-bar-track {
  width: 100%;
  height: 9px;
  border-radius: 999px;
  background: rgba(20, 27, 38, 0.96);
  border: 1px solid rgba(148, 163, 184, 0.34);
  overflow: hidden;
}
.tc-bar-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-bar-fill.gate {
  background: linear-gradient(90deg, #ff7a14, #ffd24d);
}
.tc-boss-bar {
  display: none;
  width: 100%;
  padding: 9px 15px;
  background: rgba(28, 8, 16, 0.94);
  border: 2px solid #ff2e88;
  border-radius: 10px;
  box-shadow: 0 0 24px rgba(255, 30, 38, 0.42);
  contain: layout style paint;
}
.tc-boss-bar.visible {
  display: block;
}
.tc-boss-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}
.tc-boss-name {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #ff2e88;
}
.tc-boss-hp {
  font-size: 13.5px;
  font-weight: 900;
  color: #ffe4e6;
  font-variant-numeric: tabular-nums;
}
.tc-boss-track {
  height: 13px;
  border-radius: 999px;
  background: rgba(15, 10, 18, 0.96);
  border: 1.5px solid rgba(255, 46, 136, 0.65);
  overflow: hidden;
}
.tc-boss-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #ff1e26, #ff2e88);
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
  contain: layout style;
}
.tc-boss-hint {
  margin-top: 4px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #fda4af;
  text-align: center;
}
@keyframes tc-telegraph-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.78;
    transform: scale(1.015);
  }
}
.tc-boss-telegraph {
  display: none;
  width: 100%;
  padding: 7px 16px;
  border-radius: 9px;
  background: rgba(74, 8, 18, 0.96);
  border: 2px solid #ff2e4c;
  box-shadow: 0 0 24px rgba(255, 30, 48, 0.72);
  color: #fff1f2;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  text-align: center;
  will-change: transform, opacity;
  animation: tc-telegraph-pulse 0.65s ease-in-out infinite;
}
.tc-boss-telegraph.visible {
  display: block;
}
.tc-extract-bar {
  display: none;
  width: 100%;
  padding: 9px 15px;
  background: rgba(10, 22, 28, 0.94);
  border: 2px solid #3de8ff;
  border-radius: 10px;
  box-shadow: 0 0 22px rgba(61, 232, 255, 0.34);
  contain: layout style paint;
}
.tc-extract-bar.visible {
  display: block;
}
.tc-extract-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}
.tc-extract-title {
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-extract-status {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  background: rgba(255, 122, 20, 0.24);
  border: 1px solid #ff7a14;
  color: #fed7aa;
}
.tc-extract-status.inside {
  background: rgba(92, 255, 59, 0.22);
  border-color: #5cff3b;
  color: #bbf7d0;
}
.tc-extract-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #3de8ff, #5cff3b);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}

/* ---- Center Crosshair, Hitmarker & Context Prompt ---- */
.tc-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 44px;
  height: 44px;
  margin-left: -22px;
  margin-top: -22px;
  pointer-events: none;
  will-change: transform;
  contain: layout style;
}
.tc-ch-arm {
  position: absolute;
  background: rgba(248, 250, 252, 0.94);
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.95);
  border-radius: 1px;
}
.tc-ch-top {
  left: 21px;
  top: 4px;
  width: 2px;
  height: 10px;
}
.tc-ch-bottom {
  left: 21px;
  bottom: 4px;
  width: 2px;
  height: 10px;
}
.tc-ch-left {
  top: 21px;
  left: 4px;
  width: 10px;
  height: 2px;
}
.tc-ch-right {
  top: 21px;
  right: 4px;
  width: 10px;
  height: 2px;
}
.tc-ch-dot {
  position: absolute;
  left: 20px;
  top: 20px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #5cff3b;
  box-shadow: 0 0 6px #5cff3b;
}
.tc-crosshair.ads .tc-ch-arm {
  opacity: 0;
}
.tc-crosshair.ads .tc-ch-dot {
  opacity: 0.22;
  background: #ff2e88;
  box-shadow: 0 0 6px #ff2e88;
}
.tc-crosshair.vehicle .tc-ch-arm {
  background: #3de8ff;
}
.tc-hitmarker {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  display: none;
  pointer-events: none;
}
.tc-hitmarker.visible {
  display: block;
}
.tc-hitmarker-crit-tag {
  position: absolute;
  left: 50%;
  top: -18px;
  transform: translateX(-50%);
  display: none;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.2px;
  color: #ff2e88;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
  white-space: nowrap;
}
.tc-hitmarker.crit .tc-hitmarker-crit-tag {
  display: block;
}
.tc-prompt-pill {
  position: absolute;
  left: 50%;
  bottom: 34px;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 9px;
  padding: 8px 18px;
  border-radius: 999px;
  background: rgba(11, 16, 23, 0.95);
  border: 2px solid #5cff3b;
  color: #ffffff;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65);
  white-space: nowrap;
}
.tc-prompt-pill.visible {
  display: inline-flex;
}
.tc-prompt-pill.winch {
  border-color: #ff7a14;
  color: #ffedd5;
}
.tc-prompt-pill.hub {
  border-color: #f59e20;
  color: #fef3c7;
}
.tc-prompt-pill.fortification {
  border-color: #3de8ff;
  color: #e0f2fe;
}

/* ---- Bottom-Left Vitals & Vehicle HUD ---- */
.tc-bottom-left {
  position: absolute;
  left: 28px;
  bottom: 28px;
  width: 372px;
  padding: 12px 15px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  border-left: 4px solid #5cff3b;
  contain: layout style paint;
}
.tc-vitals-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.tc-class-tag {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #5cff3b;
}
.tc-hp-readout {
  font-size: 24px;
  font-weight: 900;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
}
.tc-hp-readout.mid {
  color: #fbbf24;
}
.tc-hp-readout.low {
  color: #ff3b1f;
}
.tc-hp-track {
  height: 12px;
  border-radius: 999px;
  background: rgba(20, 27, 38, 0.96);
  border: 1px solid rgba(148, 163, 184, 0.35);
  overflow: hidden;
}
.tc-hp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #22c55e, #5cff3b);
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
  contain: layout style;
}
.tc-hp-fill.mid {
  background: linear-gradient(90deg, #f59e0b, #fbbf24);
}
.tc-hp-fill.low {
  background: linear-gradient(90deg, #dc2626, #ff3b1f);
}
.tc-sludge-row {
  display: none;
  flex-direction: column;
  gap: 3px;
}
.tc-sludge-row.visible {
  display: flex;
}
.tc-sludge-head {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #5cff3b;
}
.tc-sludge-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #32d94e, #a3e635);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-onfoot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tc-onfoot-row.hidden {
  display: none;
}
.tc-skill-pill {
  flex: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(18, 28, 38, 0.95);
  border: 1.5px solid #3de8ff;
  min-width: 0;
}
.tc-skill-pill.active {
  border-color: #5cff3b;
  background: rgba(20, 48, 28, 0.95);
}
.tc-skill-pill.cooldown {
  border-color: rgba(148, 163, 184, 0.35);
}
.tc-skill-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.1;
}
.tc-skill-name {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #f8fafc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tc-skill-status {
  font-size: 11px;
  font-weight: 900;
  color: #5cff3b;
  font-variant-numeric: tabular-nums;
}
.tc-skill-pill.cooldown .tc-skill-status {
  color: #94a3b8;
}
.tc-grenade-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(24, 24, 34, 0.95);
  border: 1.5px solid #ff7a14;
  color: #ffedd5;
  font-size: 14px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tc-grenade-pill.empty {
  border-color: rgba(148, 163, 184, 0.32);
  color: #64748b;
}
.tc-vehicle-recover-badge {
  display: none;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(48, 22, 10, 0.94);
  border: 1px solid #ff7a14;
  color: #fed7aa;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
}
.tc-vehicle-recover-badge.visible {
  display: block;
}

/* ---- Maverick 4x4 Vehicle Telemetry ---- */
.tc-vehicle-hud {
  display: none;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid rgba(148, 163, 184, 0.24);
}
.tc-vehicle-hud.visible {
  display: flex;
}
.tc-veh-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tc-veh-title {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #ff7a14;
}
.tc-veh-speed {
  font-size: 22px;
  font-weight: 900;
  line-height: 1;
  color: #3de8ff;
  font-variant-numeric: tabular-nums;
}
.tc-veh-bars {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.tc-veh-bar-col {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.tc-veh-bar-head {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.tc-bar-fill.armor {
  background: linear-gradient(90deg, #38bdf8, #3de8ff);
}
.tc-bar-fill.fuel {
  background: linear-gradient(90deg, #f59e0b, #ff7a14);
}
.tc-veh-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.tc-mud-badge {
  display: none;
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(120, 35, 10, 0.95);
  border: 1.5px solid #ff7a14;
  color: #fef08a;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
}
.tc-mud-badge.visible {
  display: inline-block;
}
.tc-veh-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(20, 30, 42, 0.94);
  border: 1.5px solid rgba(148, 163, 184, 0.4);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.tc-veh-pill.ready {
  border-color: #5cff3b;
  color: #bbf7d0;
}
.tc-veh-pill.active {
  border-color: #ff7a14;
  background: rgba(88, 34, 12, 0.95);
  color: #ffedd5;
}
.tc-veh-pill-icon {
  display: inline-flex;
  align-items: center;
}

/* ---- Bottom-Right Weapons & Turret ---- */
.tc-bottom-right {
  position: absolute;
  right: 28px;
  bottom: 28px;
  width: 356px;
  padding: 12px 15px;
  border-right: 4px solid #ff7a14;
  contain: layout style paint;
}
.tc-onfoot-weapons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tc-onfoot-weapons.hidden {
  display: none;
}
.tc-weapon-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.tc-weapon-name {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #ff7a14;
}
.tc-ammo-counter {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.tc-ammo-mag {
  font-size: 34px;
  font-weight: 900;
  color: #ffffff;
}
.tc-ammo-mag.low {
  color: #ff3b1f;
}
.tc-ammo-sep {
  font-size: 18px;
  font-weight: 800;
  color: #64748b;
}
.tc-ammo-res {
  font-size: 19px;
  font-weight: 800;
  color: #94a3b8;
}
.tc-reload-wrap {
  display: none;
  flex-direction: column;
  gap: 3px;
}
.tc-reload-wrap.visible {
  display: flex;
}
.tc-reload-label {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.1px;
  color: #3de8ff;
}
.tc-bar-fill.reload {
  background: linear-gradient(90deg, #3de8ff, #5cff3b);
}
.tc-weapon-slots {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.tc-wslot {
  padding: 5px 6px;
  border-radius: 7px;
  background: rgba(18, 25, 36, 0.92);
  border: 1.5px solid rgba(148, 163, 184, 0.28);
  text-align: center;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #94a3b8;
}
.tc-wslot.active {
  border-color: #5cff3b;
  background: rgba(24, 46, 30, 0.94);
  color: #ffffff;
}
.tc-melee-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.22);
  font-size: 11.5px;
  font-weight: 800;
  color: #cbd5e1;
}
.tc-hint-inline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.tc-turret-panel {
  display: none;
  flex-direction: column;
  gap: 9px;
}
.tc-turret-panel.visible {
  display: flex;
}
.tc-turret-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-turret-sub {
  font-size: 24px;
  font-weight: 900;
  color: #5cff3b;
  letter-spacing: 0.8px;
}
.tc-turret-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11.5px;
  font-weight: 800;
  color: #cbd5e1;
}

/* ---- Shared Modal Overlay Base ---- */
.tc-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 32px;
  pointer-events: auto;
  z-index: 5;
}
.tc-overlay.visible {
  display: flex;
}
.tc-kicker {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 3.4px;
  text-transform: uppercase;
  color: #ff2e88;
  text-shadow: 0 0 12px rgba(255, 46, 136, 0.58);
}
.tc-title-sub {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-best-badge {
  padding: 8px 14px;
  border-radius: 9px;
  background: rgba(12, 22, 26, 0.96);
  border: 1.5px solid rgba(92, 255, 59, 0.48);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 240px;
}
.tc-best-top {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #5cff3b;
  font-variant-numeric: tabular-nums;
}
.tc-best-sub {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.9px;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.tc-close-btn {
  padding: 8px 14px;
  border-radius: 8px;
  border: 1.5px solid rgba(148, 163, 184, 0.45);
  background: rgba(18, 28, 36, 0.95);
  color: #e2e8f0;
  font-family: inherit;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  cursor: pointer;
}
.tc-close-btn:hover {
  border-color: #ff7a14;
  color: #ffffff;
}
.tc-btn {
  min-width: 224px;
  padding: 12px 22px;
  border-radius: 10px;
  font-family: inherit;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  cursor: pointer;
  border: 2px solid rgba(148, 163, 184, 0.45);
  background: rgba(18, 26, 38, 0.95);
  color: #f8fafc;
}
.tc-btn.primary {
  background: linear-gradient(180deg, #32d94e, #1a9c32);
  border-color: #5cff3b;
  color: #061208;
  box-shadow: 0 6px 20px rgba(92, 255, 59, 0.32);
}
.tc-btn.selected {
  border-color: #5cff3b;
  background: rgba(22, 42, 34, 0.98);
  color: #ffffff;
}
.tc-btn.primary.selected {
  background: linear-gradient(180deg, #5cff3b, #28b43e);
  color: #041006;
  box-shadow: 0 0 28px rgba(92, 255, 59, 0.52);
}
.tc-hints-footer {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 14px;
  padding: 6px 18px;
  border-radius: 999px;
  background: rgba(11, 16, 23, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.32);
  font-size: 12.5px;
  font-weight: 800;
  color: #cbd5e1;
}

/* ---- Barracks // OPS Mission Terminal Overlay ---- */
.tc-barracks-overlay {
  background: rgba(7, 13, 18, 0.94);
  justify-content: space-between;
  gap: 10px;
  padding: 18px 30px;
}
.tc-barracks-frame {
  width: 100%;
  max-width: 1200px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  min-height: 0;
  padding: 14px 18px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(10, 20, 22, 0.96) 0%, rgba(7, 14, 19, 0.98) 100%);
  border: 2px solid rgba(92, 255, 59, 0.44);
  box-shadow: inset 0 0 36px rgba(92, 255, 59, 0.06), 0 14px 36px rgba(0, 0, 0, 0.72);
}
.tc-barracks-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 10px;
  border-bottom: 2px solid rgba(245, 158, 32, 0.52);
}
.tc-barracks-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tc-barracks-kicker {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 2.8px;
  text-transform: uppercase;
  color: #f59e20;
}
.tc-barracks-title {
  margin: 0;
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #5cff3b;
  text-shadow: 0 0 18px rgba(92, 255, 59, 0.36);
}
.tc-barracks-header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.tc-terminal-section {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 12px;
  border-radius: 10px;
  background: rgba(11, 18, 25, 0.92);
  border: 1.5px solid rgba(148, 163, 184, 0.25);
}
.tc-terminal-section.focused {
  border-color: #5cff3b;
  box-shadow: 0 0 18px rgba(92, 255, 59, 0.24);
}
.tc-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #94a3b8;
}
.tc-terminal-section.focused .tc-section-head {
  color: #e2e8f0;
}
.tc-op-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.tc-op-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 9px;
  background: rgba(14, 23, 32, 0.96);
  border: 2px solid rgba(148, 163, 184, 0.28);
  color: #f8fafc;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  min-height: 122px;
}
.tc-op-card:hover {
  border-color: rgba(248, 250, 252, 0.6);
}
.tc-op-card.selected {
  background: rgba(18, 32, 42, 0.98);
  box-shadow: 0 0 18px rgba(61, 232, 255, 0.2);
}
.tc-op-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tc-op-code-name {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-op-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.tc-op-tag {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  background: rgba(10, 16, 24, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.45);
}
.tc-op-mult {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.8px;
  background: rgba(22, 42, 28, 0.94);
  border: 1px solid rgba(92, 255, 59, 0.55);
  color: #5cff3b;
}
.tc-op-tagline {
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.3;
  color: #cbd5e1;
}
.tc-op-meta {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #ffd24d;
}
.tc-class-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.tc-class-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  background: rgba(16, 23, 33, 0.95);
  border: 2px solid rgba(148, 163, 184, 0.28);
  color: #f8fafc;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.tc-class-card.compact {
  min-height: 186px;
}
.tc-class-card.locker {
  min-height: 290px;
  padding: 14px 15px;
  gap: 10px;
}
.tc-class-card:hover {
  border-color: rgba(248, 250, 252, 0.65);
}
.tc-class-card.selected {
  background: rgba(20, 33, 46, 0.98);
  box-shadow: 0 0 20px rgba(92, 255, 59, 0.22);
}
.tc-class-accent-bar {
  height: 4px;
  width: 100%;
  border-radius: 999px;
}
.tc-class-card-top {
  display: flex;
  align-items: center;
  gap: 9px;
}
.tc-class-icon-box {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(11, 16, 23, 0.92);
  border: 1.5px solid rgba(255, 255, 255, 0.25);
  flex-shrink: 0;
}
.tc-class-card.locker .tc-class-icon-box {
  width: 44px;
  height: 44px;
}
.tc-class-names {
  display: flex;
  flex-direction: column;
  line-height: 1.08;
  min-width: 0;
  flex: 1;
}
.tc-class-name {
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-class-card.locker .tc-class-name {
  font-size: 20px;
}
.tc-class-merc {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #94a3b8;
}
.tc-class-role {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
}
.tc-equipped-pill {
  display: none;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(24, 62, 32, 0.96);
  border: 1px solid #5cff3b;
  color: #5cff3b;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  white-space: nowrap;
}
.tc-equipped-pill.visible {
  display: inline-block;
}
.tc-class-skill-box {
  padding: 7px 9px;
  border-radius: 7px;
  background: rgba(10, 15, 22, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.24);
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
}
.tc-class-skill-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.tc-class-skill-name {
  font-size: 11.5px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: #ffffff;
}
.tc-class-skill-cd {
  font-size: 10.5px;
  font-weight: 900;
  color: #3de8ff;
  white-space: nowrap;
}
.tc-class-skill-desc {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.28;
  color: #cbd5e1;
}
.tc-class-card.locker .tc-class-skill-desc {
  font-size: 12.5px;
  line-height: 1.36;
}
.tc-class-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.tc-stat-chip {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(25, 35, 48, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.35);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #e2e8f0;
}
.tc-barracks-deploy-row {
  display: flex;
  align-items: center;
  justify-content: center;
  padding-top: 2px;
}
.tc-deploy-btn {
  min-width: 360px;
  padding: 13px 34px;
  font-size: 18px;
  letter-spacing: 2px;
}

/* ---- Armory // Class Locker Overlay ---- */
.tc-locker-overlay {
  background: rgba(7, 13, 18, 0.93);
  gap: 16px;
}
.tc-locker-frame {
  width: 100%;
  max-width: 1160px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px;
  border-radius: 12px;
  background: rgba(11, 18, 26, 0.97);
  border: 2px solid rgba(61, 232, 255, 0.55);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72), 0 0 26px rgba(61, 232, 255, 0.14);
}
.tc-locker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 12px;
  border-bottom: 2px solid rgba(61, 232, 255, 0.42);
}
.tc-locker-title {
  margin: 0;
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 2.4px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-locker-sub {
  margin-top: 3px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #94a3b8;
}

/* ---- Pause Overlay ---- */
.tc-pause-overlay {
  background: rgba(7, 10, 16, 0.9);
  justify-content: space-between;
  gap: 14px;
}
.tc-pause-header {
  text-align: center;
}
.tc-pause-title {
  margin: 0;
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #5cff3b;
  text-shadow: 0 0 18px rgba(92, 255, 59, 0.4);
}
.tc-pause-sub {
  margin-top: 3px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #3de8ff;
}
.tc-pause-cards {
  width: 100%;
  max-width: 1180px;
  display: grid;
  grid-template-columns: 1.24fr 1fr;
  gap: 18px;
  flex: 1;
  min-height: 0;
}
.tc-guide-card {
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.tc-guide-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #ff2e88;
  padding-bottom: 6px;
  border-bottom: 1.5px solid rgba(255, 46, 136, 0.42);
}
.tc-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.tc-ctrl-subhead {
  margin-top: 4px;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #5cff3b;
}
.tc-ctrl-subhead.vehicle {
  color: #ff7a14;
  margin-top: 8px;
}
.tc-ctrl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 22px;
}
.tc-ctrl-action {
  font-size: 12.5px;
  font-weight: 700;
  color: #e2e8f0;
  white-space: nowrap;
}
.tc-ctrl-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(148, 163, 184, 0.35);
  height: 1px;
}
.tc-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 800;
  color: #94a3b8;
}
.tc-tip-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.tc-tip-item {
  padding: 9px 11px;
  border-radius: 8px;
  background: rgba(16, 23, 33, 0.92);
  border-left: 3.5px solid #5cff3b;
}
.tc-tip-title {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  margin-bottom: 4px;
}
.tc-tip-body {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.36;
  color: #cbd5e1;
}
.tc-pause-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}
.tc-pause-actions .tc-btn {
  min-width: 215px;
  padding: 11px 18px;
  font-size: 15px;
}

/* ---- Victory / Defeat Overlay ---- */
.tc-gameover-overlay {
  background: rgba(7, 10, 16, 0.91);
  gap: 14px;
}
.tc-gameover-card {
  width: 100%;
  max-width: 880px;
  padding: 22px 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  border: 2px solid rgba(92, 255, 59, 0.55);
}
.tc-gameover-card.defeat {
  border-color: rgba(255, 46, 136, 0.72);
}
.tc-go-header {
  text-align: center;
}
.tc-go-title {
  margin: 0;
  font-size: 42px;
  font-weight: 900;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #5cff3b;
}
.tc-gameover-card.defeat .tc-go-title {
  color: #ff2e88;
}
.tc-go-sub {
  margin-top: 4px;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #cbd5e1;
}
.tc-go-hero {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  padding: 14px 18px;
  border-radius: 10px;
  background: rgba(14, 21, 31, 0.95);
  border: 1.5px solid rgba(148, 163, 184, 0.25);
}
.tc-rank-badge {
  width: 96px;
  height: 96px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 56px;
  font-weight: 900;
  line-height: 1;
  background: rgba(11, 16, 23, 0.96);
  border: 3px solid #5cff3b;
  color: #5cff3b;
  box-shadow: 0 0 24px rgba(92, 255, 59, 0.35);
}
.tc-rank-badge.rank-S {
  border-color: #ff2e88;
  color: #ffd24d;
  box-shadow: 0 0 28px rgba(255, 46, 136, 0.55);
}
.tc-rank-badge.rank-A {
  border-color: #5cff3b;
  color: #5cff3b;
}
.tc-rank-badge.rank-B {
  border-color: #3de8ff;
  color: #3de8ff;
}
.tc-rank-badge.rank-C {
  border-color: #ff7a14;
  color: #ff7a14;
}
.tc-go-score-col {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.tc-go-score-lbl {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #94a3b8;
}
.tc-go-score-val {
  font-size: 40px;
  font-weight: 900;
  line-height: 1;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.tc-go-best-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  font-weight: 800;
  color: #3de8ff;
  font-variant-numeric: tabular-nums;
}
.tc-new-best-pill {
  display: none;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(255, 46, 136, 0.24);
  border: 1px solid #ff2e88;
  color: #ffd24d;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
}
.tc-new-best-pill.visible {
  display: inline-block;
}
.tc-go-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.tc-go-stat-box {
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(15, 22, 32, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.24);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.tc-go-stat-lbl {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #94a3b8;
}
.tc-go-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #f8fafc;
  font-variant-numeric: tabular-nums;
}
.tc-go-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}
.tc-go-actions .tc-btn {
  min-width: 230px;
  padding: 12px 18px;
  font-size: 15px;
}

/* ---- Dedicated Loading Screen Overlay ---- */
.tc-loading-overlay {
  background:
    radial-gradient(circle at 50% 28%, rgba(92, 255, 59, 0.12) 0%, rgba(11, 18, 26, 0) 56%),
    radial-gradient(circle at 50% 82%, rgba(255, 46, 136, 0.14) 0%, rgba(10, 12, 20, 0) 54%),
    linear-gradient(180deg, #070b11 0%, #0b131b 52%, #110b16 100%);
  justify-content: space-between;
  padding: 56px 72px 40px;
  z-index: 6;
}
.tc-loading-header {
  width: 100%;
  max-width: 820px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
}
.tc-loading-title {
  margin: 0;
  font-size: 62px;
  font-weight: 900;
  letter-spacing: 3.5px;
  line-height: 0.96;
  text-transform: uppercase;
  color: #5cff3b;
  text-shadow: 0 4px 0 #08120c, 0 0 28px rgba(92, 255, 59, 0.48);
}
.tc-loading-accent {
  width: 100%;
  max-width: 540px;
  height: 3px;
  margin-top: 10px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    rgba(92, 255, 59, 0) 0%,
    #5cff3b 28%,
    #ff2e88 72%,
    rgba(255, 46, 136, 0) 100%
  );
  box-shadow: 0 0 14px rgba(255, 46, 136, 0.45);
}
.tc-loading-card {
  width: 100%;
  max-width: 740px;
  padding: 26px 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  background: rgba(11, 16, 24, 0.96);
  border: 2px solid rgba(92, 255, 59, 0.5);
  border-top: 3px solid #ff2e88;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72), 0 0 28px rgba(92, 255, 59, 0.14);
}
.tc-loading-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.tc-loading-stage {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f8fafc;
}
.tc-loading-pct {
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #5cff3b;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 0 14px rgba(92, 255, 59, 0.45);
}
.tc-loading-track {
  width: 100%;
  height: 16px;
  border-radius: 999px;
  background: #101824;
  border: 1.5px solid rgba(61, 232, 255, 0.45);
  overflow: hidden;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.75);
}
.tc-loading-bar {
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, #32d94e 0%, #5cff3b 62%, #ff2e88 100%);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-loading-detail {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.6px;
  color: #94a3b8;
  min-height: 20px;
}
`;

export function formatMissionTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatBearingLabel(bearingDeg: number): string {
  const safe = Number.isFinite(bearingDeg) ? bearingDeg : 0;
  const abs = Math.abs(safe);
  if (abs <= 22) return "AHEAD";
  if (abs >= 158) return "BEHIND";
  return safe > 0 ? "RIGHT" : "LEFT";
}

function formatScoreMultiplier(mult: number): string {
  const roundedHundredths = Math.round(mult * 100);
  return roundedHundredths % 10 !== 0 ? `${mult.toFixed(2)}×` : `${mult.toFixed(1)}×`;
}

function getStageTagText(stage: MissionStage): string {
  switch (stage) {
    case "nests":
      return "STAGE 1/3 • SLUDGE NESTS";
    case "boss":
      return "STAGE 2/3 • BOSS ENCOUNTER";
    case "extraction":
      return "STAGE 3/3 • EXTRACTION";
  }
}

function getBossTelegraphText(telegraph: BossTelegraphKind): string {
  if (telegraph === "slam") {
    return "INCOMING GROUND SLAM — EVADE!";
  }
  if (telegraph === "charge") {
    return "SLOB BULL RUSH — DODGE!";
  }
  return "";
}

function createKeycap(doc: Document, label: string, inline = false): HTMLElement {
  const kbd = doc.createElement("kbd");
  kbd.className = inline ? "tc-keycap inline" : "tc-keycap";
  kbd.dataset["keycap"] = "true";
  kbd.textContent = label;
  return kbd;
}

function createSvgElement(
  doc: Document,
  tag: "svg" | "g" | "path" | "line" | "circle" | "ellipse",
): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement("span");
}

interface BloodClusterSpec {
  readonly paths: readonly {
    readonly d: string;
    readonly fill: string;
    readonly opacity: string;
  }[];
  readonly droplets: readonly {
    readonly cx: number;
    readonly cy: number;
    readonly rx: number;
    readonly ry: number;
    readonly fill: string;
    readonly opacity: string;
    readonly rot?: number;
  }[];
}

// 4 irregular dark-crimson splatter & drip clusters hugging ONLY outer screen edges/corners
// (center 240..1040 x 130..580 stays 100% clear of crosshair and HUD text)
const BLOOD_CLUSTER_SPECS: readonly BloodClusterSpec[] = [
  {
    paths: [
      {
        d: "M-8 -8 L168 -8 C154 24 134 22 118 44 C106 60 124 72 98 84 C74 96 62 72 44 92 C28 110 46 138 24 162 C12 174 4 156 -8 170 Z",
        fill: "#6E050E",
        opacity: "0.86",
      },
      {
        d: "M12 14 C36 20 56 36 48 64 C42 84 62 94 56 122 C52 138 40 132 36 112 C32 90 14 78 6 54 Z",
        fill: "#A60C19",
        opacity: "0.68",
      },
      {
        d: "M82 62 C88 86 91 124 85 156 C83 166 76 164 76 152 C76 122 73 88 76 64 Z",
        fill: "#580309",
        opacity: "0.82",
      },
      {
        d: "M1288 728 L1112 728 C1126 694 1148 686 1166 664 C1180 648 1164 630 1192 612 C1214 598 1234 614 1252 586 C1264 566 1274 558 1288 548 Z",
        fill: "#68040C",
        opacity: "0.85",
      },
      {
        d: "M1264 686 C1232 674 1208 652 1218 626 C1226 608 1252 600 1272 628 Z",
        fill: "#9E0B18",
        opacity: "0.64",
      },
    ],
    droplets: [
      { cx: 184, cy: 36, rx: 11, ry: 6, fill: "#840813", opacity: "0.82", rot: -24 },
      { cx: 146, cy: 84, rx: 8, ry: 5, fill: "#9E0B18", opacity: "0.75", rot: 18 },
      { cx: 64, cy: 182, rx: 5, ry: 13, fill: "#60040B", opacity: "0.84" },
      { cx: 112, cy: 132, rx: 4, ry: 4, fill: "#B81220", opacity: "0.72" },
      { cx: 1104, cy: 668, rx: 12, ry: 6, fill: "#820712", opacity: "0.8", rot: 28 },
      { cx: 1152, cy: 626, rx: 7, ry: 4.5, fill: "#A60C19", opacity: "0.72", rot: -16 },
      { cx: 1228, cy: 536, rx: 6, ry: 11, fill: "#64040C", opacity: "0.78" },
    ],
  },
  {
    paths: [
      {
        d: "M1288 -8 L1106 -8 C1122 22 1154 28 1168 54 C1180 76 1160 94 1188 112 C1210 126 1226 106 1244 134 C1256 154 1242 182 1262 204 C1272 214 1280 202 1288 210 Z",
        fill: "#6B040D",
        opacity: "0.88",
      },
      {
        d: "M1214 66 C1222 108 1225 162 1218 214 C1216 226 1207 224 1208 210 C1210 160 1206 110 1208 68 Z",
        fill: "#530208",
        opacity: "0.84",
      },
      {
        d: "M1156 26 C1160 54 1161 92 1157 122 C1155 130 1149 128 1150 118 C1152 88 1150 56 1152 28 Z",
        fill: "#8A0914",
        opacity: "0.76",
      },
      {
        d: "M-8 728 L182 728 C166 696 142 692 124 666 C110 646 126 626 98 610 C74 596 58 616 38 592 C22 574 16 544 -8 534 Z",
        fill: "#6F050E",
        opacity: "0.86",
      },
      {
        d: "M24 692 C52 678 82 664 72 634 C64 612 36 606 14 636 Z",
        fill: "#A90E1C",
        opacity: "0.66",
      },
    ],
    droplets: [
      { cx: 1082, cy: 38, rx: 10, ry: 5.5, fill: "#880914", opacity: "0.8", rot: 22 },
      { cx: 1126, cy: 96, rx: 6.5, ry: 4, fill: "#AD101D", opacity: "0.72", rot: -30 },
      { cx: 1214, cy: 244, rx: 4.5, ry: 9, fill: "#5A0309", opacity: "0.82" },
      { cx: 198, cy: 678, rx: 11, ry: 5.5, fill: "#860813", opacity: "0.8", rot: -20 },
      { cx: 144, cy: 632, rx: 7, ry: 4.5, fill: "#B0101E", opacity: "0.72", rot: 14 },
      { cx: 52, cy: 544, rx: 5.5, ry: 11, fill: "#63040B", opacity: "0.78" },
    ],
  },
  {
    paths: [
      {
        d: "M-8 232 C28 242 54 256 72 276 C86 292 64 312 88 332 C104 346 80 368 56 376 C36 382 48 408 26 426 C12 438 4 422 -8 432 Z",
        fill: "#73050F",
        opacity: "0.82",
      },
      {
        d: "M1288 248 C1250 258 1222 272 1204 294 C1190 310 1212 332 1188 352 C1172 366 1196 388 1220 396 C1240 402 1230 430 1254 448 C1268 458 1278 446 1288 456 Z",
        fill: "#70050E",
        opacity: "0.82",
      },
      {
        d: "M356 -6 L388 -6 C384 18 386 46 379 68 C376 76 368 74 369 64 C371 42 362 18 356 -6 Z",
        fill: "#5E030A",
        opacity: "0.78",
      },
      {
        d: "M898 -6 L928 -6 C922 22 925 54 918 76 C915 84 908 82 909 72 C911 48 903 20 898 -6 Z",
        fill: "#64040C",
        opacity: "0.78",
      },
    ],
    droplets: [
      { cx: 112, cy: 292, rx: 12, ry: 4.5, fill: "#9B0B17", opacity: "0.78", rot: 14 },
      { cx: 132, cy: 344, rx: 8, ry: 3.5, fill: "#B81220", opacity: "0.7", rot: -10 },
      { cx: 88, cy: 404, rx: 6, ry: 4, fill: "#7C0611", opacity: "0.74", rot: 26 },
      { cx: 1166, cy: 308, rx: 12, ry: 4.5, fill: "#9A0B17", opacity: "0.78", rot: -15 },
      { cx: 1146, cy: 360, rx: 8, ry: 3.5, fill: "#B5111F", opacity: "0.7", rot: 12 },
      { cx: 1190, cy: 422, rx: 6, ry: 4, fill: "#7C0611", opacity: "0.74", rot: -22 },
      { cx: 374, cy: 86, rx: 4, ry: 7, fill: "#7A0610", opacity: "0.76" },
      { cx: 913, cy: 94, rx: 4, ry: 7, fill: "#7A0610", opacity: "0.76" },
    ],
  },
  {
    paths: [
      {
        d: "M-8 112 C22 120 42 138 36 164 C30 186 52 204 42 232 C36 248 16 244 -8 258 Z",
        fill: "#4E0208",
        opacity: "0.84",
      },
      {
        d: "M1288 128 C1256 138 1236 156 1244 182 C1250 202 1228 220 1238 248 C1244 264 1266 260 1288 274 Z",
        fill: "#4E0208",
        opacity: "0.84",
      },
      {
        d: "M272 728 L334 728 C324 704 306 692 292 696 C278 700 278 714 272 728 Z",
        fill: "#66040C",
        opacity: "0.78",
      },
      {
        d: "M942 728 L1008 728 C998 702 982 688 966 694 C952 700 948 712 942 728 Z",
        fill: "#66040C",
        opacity: "0.78",
      },
    ],
    droplets: [
      { cx: 68, cy: 146, rx: 5, ry: 5, fill: "#C41422", opacity: "0.72" },
      { cx: 94, cy: 212, rx: 4, ry: 9, fill: "#7C0611", opacity: "0.78", rot: 16 },
      { cx: 1212, cy: 162, rx: 5, ry: 5, fill: "#C41422", opacity: "0.72" },
      { cx: 1184, cy: 224, rx: 4, ry: 9, fill: "#7C0611", opacity: "0.78", rot: -16 },
      { cx: 298, cy: 672, rx: 6, ry: 4, fill: "#9E0B18", opacity: "0.72", rot: -18 },
      { cx: 974, cy: 670, rx: 6, ry: 4, fill: "#9E0B18", opacity: "0.72", rot: 18 },
      { cx: 44, cy: 486, rx: 9, ry: 4.5, fill: "#8E0915", opacity: "0.76", rot: -28 },
      { cx: 1236, cy: 492, rx: 9, ry: 4.5, fill: "#8E0915", opacity: "0.76", rot: 28 },
    ],
  },
];

function buildBloodSpatterOverlay(doc: Document): {
  readonly root: HTMLDivElement;
  readonly clusters: readonly Element[];
} {
  const root = doc.createElement("div");
  root.className = "tc-blood-spatter";
  root.dataset["hudField"] = "blood-spatter";

  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(LOGICAL_W)} ${String(LOGICAL_H)}`);
  svg.setAttribute("width", String(LOGICAL_W));
  svg.setAttribute("height", String(LOGICAL_H));
  svg.setAttribute("aria-hidden", "true");

  const clusters: Element[] = [];
  for (let i = 0; i < BLOOD_CLUSTER_SPECS.length; i += 1) {
    const spec = BLOOD_CLUSTER_SPECS[i];
    if (!spec) continue;
    const g = createSvgElement(doc, "g");
    g.setAttribute("class", "tc-blood-cluster");
    g.setAttribute("data-blood-cluster", String(i));

    for (const pathSpec of spec.paths) {
      const p = createSvgElement(doc, "path");
      p.setAttribute("d", pathSpec.d);
      p.setAttribute("fill", pathSpec.fill);
      p.setAttribute("fill-opacity", pathSpec.opacity);
      g.appendChild(p);
    }

    for (const drop of spec.droplets) {
      const e = createSvgElement(doc, "ellipse");
      e.setAttribute("cx", String(drop.cx));
      e.setAttribute("cy", String(drop.cy));
      e.setAttribute("rx", String(drop.rx));
      e.setAttribute("ry", String(drop.ry));
      e.setAttribute("fill", drop.fill);
      e.setAttribute("fill-opacity", drop.opacity);
      if (drop.rot !== undefined) {
        e.setAttribute(
          "transform",
          `rotate(${String(drop.rot)} ${String(drop.cx)} ${String(drop.cy)})`,
        );
      }
      g.appendChild(e);
    }

    svg.appendChild(g);
    clusters.push(g);
  }

  root.appendChild(svg);
  return { root, clusters };
}

function buildClassIconSvg(doc: Document, spec: ClassSpec): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");

  const path = createSvgElement(doc, "path");
  path.setAttribute("d", CLASS_ICON_PATHS[spec.id]);
  path.setAttribute("fill", spec.accentHex);
  svg.appendChild(path);
  return svg;
}

function buildHitmarkerSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 34 34");
  svg.setAttribute("width", "34");
  svg.setAttribute("height", "34");

  const paths: readonly string[] = ["M6 6 L13 13", "M28 6 L21 13", "M6 28 L13 21", "M28 28 L21 21"];
  for (const d of paths) {
    const p = createSvgElement(doc, "path");
    p.setAttribute("d", d);
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2.6");
    p.setAttribute("stroke-linecap", "round");
    svg.appendChild(p);
  }
  return svg;
}

function appendBindingBadge(
  doc: Document,
  parent: HTMLElement,
  useXbox: boolean,
  glyph: XboxGlyphId,
  keyLabel: string,
  sizePx = 20,
): void {
  if (useXbox) {
    parent.appendChild(createXboxGlyphElement(doc, glyph, { sizePx }));
  } else {
    parent.appendChild(createKeycap(doc, keyLabel));
  }
}

function getPromptBinding(kind: ContextPrompt["kind"]): {
  readonly glyph: XboxGlyphId;
  readonly keyLabel: string;
  readonly variant: "winch" | "hub" | "fortification" | "default";
} {
  if (kind === "winch-gate" || kind === "winch-mud") {
    return { glyph: "LT", keyLabel: "RMB / E", variant: "winch" };
  }
  if (
    kind === "hub-barracks" ||
    kind === "hub-locker" ||
    kind === "hub-ammo" ||
    kind === "hub-maverick"
  ) {
    return { glyph: "X", keyLabel: "R / X", variant: "hub" };
  }
  if (kind === "build-fortification") {
    return { glyph: "X", keyLabel: "R / X", variant: "fortification" };
  }
  return { glyph: "X", keyLabel: "R / X", variant: "default" };
}

function getClassPassiveChip(spec: ClassSpec): string {
  if (spec.damageMult > 1) return `+${String(Math.round((spec.damageMult - 1) * 100))}% GUN DMG`;
  if (spec.vehicleArmorMult > 1)
    return `+${String(Math.round((spec.vehicleArmorMult - 1) * 100))}% ARMOR & WINCH`;
  if (spec.reloadSpeedMult > 1)
    return `+${String(Math.round((spec.reloadSpeedMult - 1) * 100))}% RELOAD`;
  return `+${String(Math.round((spec.meleeMult - 1) * 100))}% MELEE`;
}

function isPrimaryPointerButton(event: Event): boolean {
  if ("button" in event && typeof event.button === "number") {
    return event.button === 0;
  }
  return true;
}

function clampIndex(index: number, count: number): number {
  if (count <= 0 || !Number.isFinite(index)) {
    return 0;
  }
  return Math.max(0, Math.min(count - 1, Math.floor(index)));
}

export class ToxicCommandoHud {
  private readonly actions: ToxicHudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;
  private readonly cleanups: (() => void)[] = [];

  // Vignettes & Screen-Edge Blood Spatter
  private readonly damageVignetteEl: HTMLDivElement | null = null;
  private readonly sludgeVignetteEl: HTMLDivElement | null = null;
  private readonly bloodSpatterEl: HTMLDivElement | null = null;
  private readonly bloodClusterEls: readonly Element[] = [];

  // Live HUD containers (shared by Playable Outpost Hub + Active Mission)
  private readonly playingHudEl: HTMLDivElement | null = null;
  private readonly scoreStripEl: HTMLDivElement | null = null;
  private readonly scoreValEl: HTMLSpanElement | null = null;
  private readonly killsValEl: HTMLSpanElement | null = null;
  private readonly hordeValEl: HTMLSpanElement | null = null;
  private readonly timeValEl: HTMLSpanElement | null = null;
  private readonly sparePartsBadgeEl: HTMLDivElement | null = null;
  private readonly sparePartsValEl: HTMLSpanElement | null = null;
  private readonly radioBannerEl: HTMLDivElement | null = null;
  private readonly radioSpeakerEl: HTMLSpanElement | null = null;
  private readonly radioTextEl: HTMLDivElement | null = null;

  // Top-center Hub Banner & Range Counter
  private readonly hubBannerEl: HTMLDivElement | null = null;
  private readonly hubOpChipEl: HTMLSpanElement | null = null;
  private readonly rangeBadgeEl: HTMLDivElement | null = null;
  private readonly rangeStatsEl: HTMLSpanElement | null = null;

  // Top-center Mission Objective, Compass, Gate, Boss, Telegraph & Extraction
  private readonly objCardEl: HTMLDivElement | null = null;
  private readonly stageTagEl: HTMLSpanElement | null = null;
  private readonly compassArrowEl: HTMLSpanElement | null = null;
  private readonly compassDistEl: HTMLSpanElement | null = null;
  private readonly objTitleEl: HTMLDivElement | null = null;
  private readonly objDetailEl: HTMLDivElement | null = null;
  private readonly gateProgressEl: HTMLDivElement | null = null;
  private readonly gatePctEl: HTMLSpanElement | null = null;
  private readonly gateFillEl: HTMLDivElement | null = null;
  private readonly bossBarEl: HTMLDivElement | null = null;
  private readonly bossHpEl: HTMLSpanElement | null = null;
  private readonly bossFillEl: HTMLDivElement | null = null;
  private readonly bossTelegraphEl: HTMLDivElement | null = null;
  private readonly extractBarEl: HTMLDivElement | null = null;
  private readonly extractTitleEl: HTMLSpanElement | null = null;
  private readonly extractStatusEl: HTMLSpanElement | null = null;
  private readonly extractFillEl: HTMLDivElement | null = null;

  // Center reticle, hitmarker & context prompt
  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly hitmarkerEl: HTMLDivElement | null = null;
  private readonly promptPillEl: HTMLDivElement | null = null;

  // Bottom-left vitals & vehicle telemetry
  private readonly vitalsCardEl: HTMLDivElement | null = null;
  private readonly classTagEl: HTMLSpanElement | null = null;
  private readonly hpReadoutEl: HTMLSpanElement | null = null;
  private readonly hpFillEl: HTMLDivElement | null = null;
  private readonly sludgeRowEl: HTMLDivElement | null = null;
  private readonly sludgeValEl: HTMLSpanElement | null = null;
  private readonly sludgeFillEl: HTMLDivElement | null = null;
  private readonly onFootRowEl: HTMLDivElement | null = null;
  private readonly skillPillEl: HTMLDivElement | null = null;
  private readonly skillIconSlotEl: HTMLSpanElement | null = null;
  private readonly skillNameEl: HTMLSpanElement | null = null;
  private readonly skillStatusEl: HTMLSpanElement | null = null;
  private readonly grenadePillEl: HTMLDivElement | null = null;
  private readonly grenadeIconSlotEl: HTMLSpanElement | null = null;
  private readonly grenadeCountEl: HTMLSpanElement | null = null;
  private readonly vehicleRecoverBadgeEl: HTMLDivElement | null = null;
  private readonly vehicleHudEl: HTMLDivElement | null = null;
  private readonly vehicleSpeedEl: HTMLSpanElement | null = null;
  private readonly vehicleArmorValEl: HTMLSpanElement | null = null;
  private readonly vehicleArmorFillEl: HTMLDivElement | null = null;
  private readonly vehicleFuelValEl: HTMLSpanElement | null = null;
  private readonly vehicleFuelFillEl: HTMLDivElement | null = null;
  private readonly mudBadgeEl: HTMLSpanElement | null = null;
  private readonly winchPillEl: HTMLSpanElement | null = null;
  private readonly winchIconSlotEl: HTMLSpanElement | null = null;
  private readonly winchLabelEl: HTMLSpanElement | null = null;
  private readonly empPillEl: HTMLSpanElement | null = null;
  private readonly empIconSlotEl: HTMLSpanElement | null = null;
  private readonly empLabelEl: HTMLSpanElement | null = null;

  // Bottom-right weapons & turret
  private readonly onFootWeaponsEl: HTMLDivElement | null = null;
  private readonly weaponNameEl: HTMLSpanElement | null = null;
  private readonly ammoMagEl: HTMLSpanElement | null = null;
  private readonly ammoResEl: HTMLSpanElement | null = null;
  private readonly reloadWrapEl: HTMLDivElement | null = null;
  private readonly reloadFillEl: HTMLDivElement | null = null;
  private readonly weaponSlotEls = new Map<WeaponId, HTMLDivElement>();
  private readonly meleeHintEl: HTMLDivElement | null = null;
  private readonly turretPanelEl: HTMLDivElement | null = null;
  private readonly turretHintsEl: HTMLDivElement | null = null;

  // Loading overlay
  private readonly loadingOverlayEl: HTMLDivElement | null = null;
  private readonly loadingStageEl: HTMLDivElement | null = null;
  private readonly loadingPctEl: HTMLSpanElement | null = null;
  private readonly loadingBarEl: HTMLDivElement | null = null;
  private readonly loadingDetailEl: HTMLDivElement | null = null;
  private readonly loadingHintsEl: HTMLDivElement | null = null;

  // Barracks // OPS Mission Terminal overlay
  private readonly barracksOverlayEl: HTMLDivElement | null = null;
  private readonly barracksBestTopEl: HTMLDivElement | null = null;
  private readonly barracksBestSubEl: HTMLDivElement | null = null;
  private readonly barracksOpSectionEl: HTMLDivElement | null = null;
  private readonly barracksClassSectionEl: HTMLDivElement | null = null;
  private readonly barracksOpCards = new Map<OperationId, HTMLButtonElement>();
  private readonly barracksClassCards = new Map<CommandoClassId, HTMLButtonElement>();
  private readonly barracksDeployBtnEl: HTMLButtonElement | null = null;
  private readonly barracksHintsEl: HTMLDivElement | null = null;

  // Armory // Class Locker overlay
  private readonly lockerOverlayEl: HTMLDivElement | null = null;
  private readonly lockerClassCards = new Map<CommandoClassId, HTMLButtonElement>();
  private readonly lockerEquippedPills = new Map<CommandoClassId, HTMLSpanElement>();
  private readonly lockerHintsEl: HTMLDivElement | null = null;

  // Pause overlay
  private readonly pauseOverlayEl: HTMLDivElement | null = null;
  private readonly pauseTitleEl: HTMLHeadingElement | null = null;
  private readonly pauseSubEl: HTMLDivElement | null = null;
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];

  // Victory / Defeat overlay
  private readonly gameOverOverlayEl: HTMLDivElement | null = null;
  private readonly gameOverCardEl: HTMLDivElement | null = null;
  private readonly gameOverTitleEl: HTMLHeadingElement | null = null;
  private readonly gameOverSubEl: HTMLDivElement | null = null;
  private readonly gameOverRankEl: HTMLDivElement | null = null;
  private readonly gameOverScoreEl: HTMLDivElement | null = null;
  private readonly gameOverBestEl: HTMLSpanElement | null = null;
  private readonly gameOverNewBestEl: HTMLSpanElement | null = null;
  private readonly gameOverKillsEl: HTMLSpanElement | null = null;
  private readonly gameOverCritsEl: HTMLSpanElement | null = null;
  private readonly gameOverRoadkillsEl: HTMLSpanElement | null = null;
  private readonly gameOverMeleeEl: HTMLSpanElement | null = null;
  private readonly gameOverTimeEl: HTMLSpanElement | null = null;
  private readonly gameOverDamageEl: HTMLSpanElement | null = null;
  private readonly gameOverButtons: HTMLButtonElement[] = [];
  private readonly gameOverHintsEl: HTMLDivElement | null = null;

  // Dirty-check caches (primitive fields for zero per-frame string/DOM churn)
  private lastInputMode: InputDisplayMode | null = null;
  private lastOverlayMode: GameMode | null = null;
  private lastOverlayHubModal: HubModalKind | null = null;
  private lastOverlayPaused: boolean | null = null;
  private lastOverlayLoading: boolean | null = null;

  private lastLoadingPct = -1;
  private lastLoadingStage: string | null = null;
  private lastLoadingDetail: string | null = null;
  private lastLoadingHintMode: InputDisplayMode | null = null;

  private lastHubOpId: OperationId | null = null;
  private lastRangeHits = -1;
  private lastRangeHeadshots = -1;

  private lastBarracksBestScore = -1;
  private lastBarracksBestRank: MissionRank | null | undefined = undefined;
  private lastBarracksTotalKills = -1;
  private lastBarracksMissionsCompleted = -1;
  private lastBarracksOpId: OperationId | null = null;
  private lastBarracksClassId: CommandoClassId | null = null;
  private lastBarracksFocusSection: BarracksFocusSection | null = null;
  private lastBarracksFocusIndex = -1;
  private lastBarracksHintMode: InputDisplayMode | null = null;

  private lastLockerClassId: CommandoClassId | null = null;
  private lastLockerFocusIndex = -1;
  private lastLockerHintMode: InputDisplayMode | null = null;

  private lastScore = -1;
  private lastKills = -1;
  private lastHorde = -1;
  private lastElapsedFloor = -1;
  private lastSpareParts = -1;

  private lastRadioPresent: boolean | null = null;
  private lastRadioSpeaker = "";
  private lastRadioText = "";

  private lastStage: MissionStage | null = null;
  private lastObjTitle = "";
  private lastObjDetail = "";
  private lastCompassBearing = Number.NaN;
  private lastCompassDist = -1;
  private lastCompassLabel = "";
  private lastGateVisible: boolean | null = null;
  private lastGatePct = -1;

  private lastBossVisible: boolean | null = null;
  private lastBossHp = -1;
  private lastBossMaxHp = -1;
  private lastBossTelegraph: BossTelegraphKind | null = null;

  private lastExtractVisible: boolean | null = null;
  private lastExtractRemainCeil = -1;
  private lastExtractInside: boolean | null = null;
  private lastExtractPct = -1;

  private lastChInVehicle: boolean | null = null;
  private lastChWeapon: WeaponId | null = null;
  private lastChAdsBucket = -1;
  private lastHitState: -1 | 0 | 1 | 2 = -1;

  private lastDamageBucket = -1;
  private lastSludgeBucket = -1;
  private lastBloodBucket = -1;
  private lastBloodSeed = -1;
  private lastBloodActiveCount = -1;

  private lastPromptKind: ContextPrompt["kind"] | null | undefined = undefined;
  private lastPromptLabel = "";
  private lastPromptInputMode: InputDisplayMode | null = null;

  private lastVitalsClassId: CommandoClassId | null = null;
  private lastVitalsHp = -1;
  private lastVitalsMaxHp = -1;
  private lastVitalsHpTier: "high" | "mid" | "low" | null = null;
  private lastVitalsSludge = -1;
  private lastVitalsSludgeVisible: boolean | null = null;
  private lastVitalsInVehicle: boolean | null = null;
  private lastVitalsSkillMode: -1 | 0 | 1 | 2 = -1;
  private lastVitalsSkillSec = -1;
  private lastVitalsGrenades = -1;
  private lastVitalsRecoverVisible: boolean | null = null;
  private lastVitalsDisabledCeil = -1;
  private lastVitalsIconMode: InputDisplayMode | null = null;

  private lastVehVisible: boolean | null = null;
  private lastVehSpeedKph = Number.NaN;
  private lastVehArmor = -1;
  private lastVehMaxArmor = -1;
  private lastVehFuel = -1;
  private lastVehMaxFuel = -1;
  private lastVehInMud: boolean | null = null;
  private lastVehIconMode: InputDisplayMode | null = null;
  private lastVehWinchState: -1 | 0 | 1 | 2 = -1;
  private lastVehEmpCeil = -1;

  private lastWepInVehicle: boolean | null = null;
  private lastWepActive: WeaponId | null = null;
  private lastWepMag = -1;
  private lastWepMagSize = -1;
  private lastWepReserve = -1;
  private lastWepReloading: boolean | null = null;
  private lastWepReloadPct = -1;
  private lastWeaponsHintMode: InputDisplayMode | null = null;

  private lastPauseMode: GameMode | null = null;
  private lastPauseOpId: OperationId | null = null;
  private lastPauseInputMode: InputDisplayMode | null = null;
  private lastPauseClassId: CommandoClassId | null = null;
  private lastPauseStage: MissionStage | null = null;
  private lastPauseFocus = -1;

  private lastGoMode: GameMode | null = null;
  private lastGoOpId: OperationId | null = null;
  private lastGoClassId: CommandoClassId | null = null;
  private lastGoRank: MissionRank | null = null;
  private lastGoScore = -1;
  private lastGoBestScore = -1;
  private lastGoProgressBestScore = -1;
  private lastGoKills = -1;
  private lastGoCrits = -1;
  private lastGoRoadkills = -1;
  private lastGoMeleeKills = -1;
  private lastGoElapsedFloor = -1;
  private lastGoDamageTaken = -1;
  private lastGoFocus = -1;
  private lastGameOverHintMode: InputDisplayMode | null = null;

  private disposed = false;

  constructor(container: HTMLElement, actions: ToxicHudActions) {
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
    if (
      !("classList" in probe) ||
      typeof probe.appendChild !== "function" ||
      typeof probe.addEventListener !== "function"
    ) {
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
    root.className = "tc-hud-root";
    root.dataset["toxicHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Vignettes & Screen-Edge Blood Spatter
    const damageVig = doc.createElement("div");
    damageVig.className = "tc-vignette damage";
    damageVig.dataset["hudField"] = "damage-vignette";
    root.appendChild(damageVig);
    this.damageVignetteEl = damageVig;

    const sludgeVig = doc.createElement("div");
    sludgeVig.className = "tc-vignette sludge";
    sludgeVig.dataset["hudField"] = "sludge-vignette";
    root.appendChild(sludgeVig);
    this.sludgeVignetteEl = sludgeVig;

    const bloodSpatter = buildBloodSpatterOverlay(doc);
    root.appendChild(bloodSpatter.root);
    this.bloodSpatterEl = bloodSpatter.root;
    this.bloodClusterEls = bloodSpatter.clusters;

    // Build Live HUD (shared between Playable Outpost Hub & Active Mission)
    const playing = this.buildPlayingHud(doc);
    root.appendChild(playing.root);
    this.playingHudEl = playing.root;
    this.scoreStripEl = playing.scoreStrip;
    this.scoreValEl = playing.scoreVal;
    this.killsValEl = playing.killsVal;
    this.hordeValEl = playing.hordeVal;
    this.timeValEl = playing.timeVal;
    this.sparePartsBadgeEl = playing.sparePartsBadge;
    this.sparePartsValEl = playing.sparePartsVal;
    this.radioBannerEl = playing.radioBanner;
    this.radioSpeakerEl = playing.radioSpeaker;
    this.radioTextEl = playing.radioText;
    this.hubBannerEl = playing.hubBanner;
    this.hubOpChipEl = playing.hubOpChip;
    this.rangeBadgeEl = playing.rangeBadge;
    this.rangeStatsEl = playing.rangeStats;
    this.objCardEl = playing.objCard;
    this.stageTagEl = playing.stageTag;
    this.compassArrowEl = playing.compassArrow;
    this.compassDistEl = playing.compassDist;
    this.objTitleEl = playing.objTitle;
    this.objDetailEl = playing.objDetail;
    this.gateProgressEl = playing.gateProgress;
    this.gatePctEl = playing.gatePct;
    this.gateFillEl = playing.gateFill;
    this.bossBarEl = playing.bossBar;
    this.bossHpEl = playing.bossHp;
    this.bossFillEl = playing.bossFill;
    this.bossTelegraphEl = playing.bossTelegraph;
    this.extractBarEl = playing.extractBar;
    this.extractTitleEl = playing.extractTitle;
    this.extractStatusEl = playing.extractStatus;
    this.extractFillEl = playing.extractFill;
    this.crosshairEl = playing.crosshair;
    this.hitmarkerEl = playing.hitmarker;
    this.promptPillEl = playing.promptPill;
    this.vitalsCardEl = playing.vitalsCard;
    this.classTagEl = playing.classTag;
    this.hpReadoutEl = playing.hpReadout;
    this.hpFillEl = playing.hpFill;
    this.sludgeRowEl = playing.sludgeRow;
    this.sludgeValEl = playing.sludgeVal;
    this.sludgeFillEl = playing.sludgeFill;
    this.onFootRowEl = playing.onFootRow;
    this.skillPillEl = playing.skillPill;
    this.skillIconSlotEl = playing.skillIconSlot;
    this.skillNameEl = playing.skillName;
    this.skillStatusEl = playing.skillStatus;
    this.grenadePillEl = playing.grenadePill;
    this.grenadeIconSlotEl = playing.grenadeIconSlot;
    this.grenadeCountEl = playing.grenadeCount;
    this.vehicleRecoverBadgeEl = playing.vehicleRecoverBadge;
    this.vehicleHudEl = playing.vehicleHud;
    this.vehicleSpeedEl = playing.vehicleSpeed;
    this.vehicleArmorValEl = playing.vehicleArmorVal;
    this.vehicleArmorFillEl = playing.vehicleArmorFill;
    this.vehicleFuelValEl = playing.vehicleFuelVal;
    this.vehicleFuelFillEl = playing.vehicleFuelFill;
    this.mudBadgeEl = playing.mudBadge;
    this.winchPillEl = playing.winchPill;
    this.winchIconSlotEl = playing.winchIconSlot;
    this.winchLabelEl = playing.winchLabel;
    this.empPillEl = playing.empPill;
    this.empIconSlotEl = playing.empIconSlot;
    this.empLabelEl = playing.empLabel;
    this.onFootWeaponsEl = playing.onFootWeapons;
    this.weaponNameEl = playing.weaponName;
    this.ammoMagEl = playing.ammoMag;
    this.ammoResEl = playing.ammoRes;
    this.reloadWrapEl = playing.reloadWrap;
    this.reloadFillEl = playing.reloadFill;
    this.meleeHintEl = playing.meleeHint;
    this.turretPanelEl = playing.turretPanel;
    this.turretHintsEl = playing.turretHints;

    // Build Loading Overlay
    const loading = this.buildLoadingOverlay(doc);
    root.appendChild(loading.overlay);
    this.loadingOverlayEl = loading.overlay;
    this.loadingStageEl = loading.stage;
    this.loadingPctEl = loading.pct;
    this.loadingBarEl = loading.bar;
    this.loadingDetailEl = loading.detail;
    this.loadingHintsEl = loading.hints;

    // Build Barracks // OPS Mission Terminal Overlay
    const barracks = this.buildBarracksOverlay(doc);
    root.appendChild(barracks.overlay);
    this.barracksOverlayEl = barracks.overlay;
    this.barracksBestTopEl = barracks.bestTop;
    this.barracksBestSubEl = barracks.bestSub;
    this.barracksOpSectionEl = barracks.opSection;
    this.barracksClassSectionEl = barracks.classSection;
    this.barracksDeployBtnEl = barracks.deployBtn;
    this.barracksHintsEl = barracks.hints;

    // Build Armory // Class Locker Overlay
    const locker = this.buildLockerOverlay(doc);
    root.appendChild(locker.overlay);
    this.lockerOverlayEl = locker.overlay;
    this.lockerHintsEl = locker.hints;

    // Build Pause Overlay
    const pause = this.buildPauseOverlay(doc);
    root.appendChild(pause.overlay);
    this.pauseOverlayEl = pause.overlay;
    this.pauseTitleEl = pause.title;
    this.pauseSubEl = pause.sub;
    this.pauseCtrlListEl = pause.ctrlList;
    this.pauseTipListEl = pause.tipList;

    // Build Victory / Defeat Overlay
    const gameOver = this.buildGameOverOverlay(doc);
    root.appendChild(gameOver.overlay);
    this.gameOverOverlayEl = gameOver.overlay;
    this.gameOverCardEl = gameOver.card;
    this.gameOverTitleEl = gameOver.title;
    this.gameOverSubEl = gameOver.sub;
    this.gameOverRankEl = gameOver.rank;
    this.gameOverScoreEl = gameOver.score;
    this.gameOverBestEl = gameOver.best;
    this.gameOverNewBestEl = gameOver.newBest;
    this.gameOverKillsEl = gameOver.kills;
    this.gameOverCritsEl = gameOver.crits;
    this.gameOverRoadkillsEl = gameOver.roadkills;
    this.gameOverMeleeEl = gameOver.melee;
    this.gameOverTimeEl = gameOver.time;
    this.gameOverDamageEl = gameOver.damage;
    this.gameOverHintsEl = gameOver.hints;
  }

  private bindClick(el: HTMLElement, handler: () => void): void {
    let armed = false;
    let suppressNextClick = false;

    const onPointerDown = (event: Event): void => {
      if (!isPrimaryPointerButton(event)) {
        armed = false;
        return;
      }
      armed = true;
      suppressNextClick = false;
      event.stopPropagation();
    };

    const onPointerCancel = (): void => {
      armed = false;
    };

    const onPointerUp = (event: Event): void => {
      if (!armed || !isPrimaryPointerButton(event)) {
        armed = false;
        return;
      }
      armed = false;
      suppressNextClick = true;
      event.stopPropagation();
      handler();
    };

    const onClick = (event: Event): void => {
      if (suppressNextClick) {
        suppressNextClick = false;
        event.stopPropagation();
        return;
      }
      if (!isPrimaryPointerButton(event)) {
        return;
      }
      // Reject stray mouse clicks (detail > 0) that did not complete matched pointerdown->pointerup
      if ("detail" in event && typeof event.detail === "number" && event.detail > 0) {
        return;
      }
      event.stopPropagation();
      handler();
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointerleave", onPointerCancel);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("click", onClick);

    this.cleanups.push(() => {
      armed = false;
      suppressNextClick = false;
      if (typeof el.removeEventListener === "function") {
        el.removeEventListener("pointerdown", onPointerDown);
        el.removeEventListener("pointerleave", onPointerCancel);
        el.removeEventListener("pointercancel", onPointerCancel);
        el.removeEventListener("pointerup", onPointerUp);
        el.removeEventListener("click", onClick);
      }
    });
  }

  private buildPlayingHud(doc: Document) {
    const root = doc.createElement("div");
    root.className = "tc-playing-hud";
    root.dataset["hudRoot"] = "playing";

    // Top-Left: Score Strip + Spare Parts Badge + Radio Banner
    const topLeft = doc.createElement("div");
    topLeft.className = "tc-top-left";

    const scoreStrip = doc.createElement("div");
    scoreStrip.className = "tc-panel tc-score-strip";
    scoreStrip.dataset["hudField"] = "score-strip";

    const makeMiniStat = (label: string, valClass = ""): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "tc-stat-mini";
      const lbl = doc.createElement("span");
      lbl.className = "tc-stat-mini-lbl";
      lbl.textContent = label;
      const val = doc.createElement("span");
      val.className = valClass ? `tc-stat-mini-val ${valClass}` : "tc-stat-mini-val";
      val.textContent = "0";
      box.appendChild(lbl);
      box.appendChild(val);
      scoreStrip.appendChild(box);
      return val;
    };

    const scoreVal = makeMiniStat("SCORE", "score");
    const killsVal = makeMiniStat("KILLS");
    const hordeVal = makeMiniStat("HORDE", "horde");
    const timeVal = makeMiniStat("TIME");
    timeVal.textContent = "00:00";
    topLeft.appendChild(scoreStrip);

    const sparePartsBadge = doc.createElement("div");
    sparePartsBadge.className = "tc-spare-parts-badge";
    sparePartsBadge.dataset["hudField"] = "spare-parts";
    const sparePartsVal = doc.createElement("span");
    sparePartsVal.className = "tc-spare-parts-main";
    sparePartsVal.textContent = "SPARE PARTS: 0";
    const sparePartsSub = doc.createElement("span");
    sparePartsSub.className = "tc-spare-parts-sub";
    sparePartsSub.textContent = "FORTIFICATIONS";
    sparePartsBadge.appendChild(sparePartsVal);
    sparePartsBadge.appendChild(sparePartsSub);
    topLeft.appendChild(sparePartsBadge);

    const radioBanner = doc.createElement("div");
    radioBanner.className = "tc-panel tc-radio-banner";
    radioBanner.dataset["hudField"] = "radio";
    const radioHead = doc.createElement("div");
    radioHead.className = "tc-radio-head";
    const radioDot = doc.createElement("span");
    radioDot.className = "tc-radio-dot";
    const radioSpeaker = doc.createElement("span");
    radioSpeaker.className = "tc-radio-speaker";
    radioHead.appendChild(radioDot);
    radioHead.appendChild(radioSpeaker);
    const radioText = doc.createElement("div");
    radioText.className = "tc-radio-text";
    radioBanner.appendChild(radioHead);
    radioBanner.appendChild(radioText);
    topLeft.appendChild(radioBanner);
    root.appendChild(topLeft);

    // Top-Center: Hub Banner + Range Counter | Mission Objective + Boss + Telegraph + Extraction
    const topCenter = doc.createElement("div");
    topCenter.className = "tc-top-center";

    // Outpost Hub Banner
    const hubBanner = doc.createElement("div");
    hubBanner.className = "tc-hub-banner";
    hubBanner.dataset["hudField"] = "hub-banner";
    const hubHead = doc.createElement("div");
    hubHead.className = "tc-hub-banner-head";
    const hubTitle = doc.createElement("span");
    hubTitle.className = "tc-hub-title";
    hubTitle.textContent = "OUTPOST HUB • LEON'S RIDGE";
    const hubOpChip = doc.createElement("span");
    hubOpChip.className = "tc-hub-op-chip";
    hubOpChip.dataset["hudField"] = "hub-op-chip";
    hubHead.appendChild(hubTitle);
    hubHead.appendChild(hubOpChip);
    const hubGuidance = doc.createElement("div");
    hubGuidance.className = "tc-hub-guidance";
    hubGuidance.textContent = "TEST WEAPONS ON RANGE • ENTER BARRACKS TERMINAL TO DEPLOY";
    hubBanner.appendChild(hubHead);
    hubBanner.appendChild(hubGuidance);
    topCenter.appendChild(hubBanner);

    // Firing Range Counter Badge
    const rangeBadge = doc.createElement("div");
    rangeBadge.className = "tc-range-badge";
    rangeBadge.dataset["hudField"] = "range-badge";
    const rangeTag = doc.createElement("span");
    rangeTag.className = "tc-range-tag";
    rangeTag.textContent = "FIRING RANGE";
    const rangeStats = doc.createElement("span");
    rangeStats.className = "tc-range-stats";
    rangeStats.dataset["hudField"] = "range-stats";
    rangeStats.textContent = "HITS: 0 • HEADSHOTS: 0";
    rangeBadge.appendChild(rangeTag);
    rangeBadge.appendChild(rangeStats);
    topCenter.appendChild(rangeBadge);

    // Mission Objective Card
    const objCard = doc.createElement("div");
    objCard.className = "tc-panel tc-objective-card";
    objCard.dataset["hudField"] = "objective";

    const objTopRow = doc.createElement("div");
    objTopRow.className = "tc-obj-top-row";
    const stageTag = doc.createElement("span");
    stageTag.className = "tc-stage-tag";
    const compassChip = doc.createElement("span");
    compassChip.className = "tc-compass-chip";
    compassChip.dataset["hudField"] = "compass";
    const compassArrow = doc.createElement("span");
    compassArrow.className = "tc-compass-arrow";
    compassArrow.textContent = "▲";
    const compassDist = doc.createElement("span");
    compassDist.textContent = "0m AHEAD";
    compassChip.appendChild(compassArrow);
    compassChip.appendChild(compassDist);
    objTopRow.appendChild(stageTag);
    objTopRow.appendChild(compassChip);

    const objTitle = doc.createElement("div");
    objTitle.className = "tc-obj-title";
    const objDetail = doc.createElement("div");
    objDetail.className = "tc-obj-detail";

    const gateProgress = doc.createElement("div");
    gateProgress.className = "tc-gate-progress";
    gateProgress.dataset["hudField"] = "gate-bar";
    const gateLabel = doc.createElement("div");
    gateLabel.className = "tc-gate-label";
    const gateTitle = doc.createElement("span");
    gateTitle.textContent = "WINCHING STEEL BLAST GATE";
    const gatePct = doc.createElement("span");
    gatePct.textContent = "0%";
    gateLabel.appendChild(gateTitle);
    gateLabel.appendChild(gatePct);
    const gateTrack = doc.createElement("div");
    gateTrack.className = "tc-bar-track";
    const gateFill = doc.createElement("div");
    gateFill.className = "tc-bar-fill gate";
    gateTrack.appendChild(gateFill);
    gateProgress.appendChild(gateLabel);
    gateProgress.appendChild(gateTrack);

    objCard.appendChild(objTopRow);
    objCard.appendChild(objTitle);
    objCard.appendChild(objDetail);
    objCard.appendChild(gateProgress);
    topCenter.appendChild(objCard);

    // Slob Boss Health Bar
    const bossBar = doc.createElement("div");
    bossBar.className = "tc-boss-bar";
    bossBar.dataset["hudField"] = "boss-bar";
    const bossHead = doc.createElement("div");
    bossHead.className = "tc-boss-head";
    const bossName = doc.createElement("span");
    bossName.className = "tc-boss-name";
    bossName.textContent = "THE SLOB ABOMINATION";
    const bossHp = doc.createElement("span");
    bossHp.className = "tc-boss-hp";
    bossHead.appendChild(bossName);
    bossHead.appendChild(bossHp);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "tc-boss-track";
    const bossFill = doc.createElement("div");
    bossFill.className = "tc-boss-fill";
    bossTrack.appendChild(bossFill);
    const bossHint = doc.createElement("div");
    bossHint.className = "tc-boss-hint";
    bossHint.textContent = "WEAK SPOT: SHOOT GLOWING CRIMSON SHOULDER PUSTULES (2.5× CRIT)";
    bossBar.appendChild(bossHead);
    bossBar.appendChild(bossTrack);
    bossBar.appendChild(bossHint);
    topCenter.appendChild(bossBar);

    // Slob Boss Attack Telegraph Warning Banner
    const bossTelegraph = doc.createElement("div");
    bossTelegraph.className = "tc-boss-telegraph";
    bossTelegraph.dataset["hudField"] = "boss-telegraph";
    bossTelegraph.dataset["telegraphKind"] = "none";
    topCenter.appendChild(bossTelegraph);

    // Extraction Holdout Bar
    const extractBar = doc.createElement("div");
    extractBar.className = "tc-extract-bar";
    extractBar.dataset["hudField"] = "extraction-bar";
    const extractHead = doc.createElement("div");
    extractHead.className = "tc-extract-head";
    const extractTitle = doc.createElement("span");
    extractTitle.className = "tc-extract-title";
    const extractStatus = doc.createElement("span");
    extractStatus.className = "tc-extract-status";
    extractHead.appendChild(extractTitle);
    extractHead.appendChild(extractStatus);
    const extractTrack = doc.createElement("div");
    extractTrack.className = "tc-bar-track";
    const extractFill = doc.createElement("div");
    extractFill.className = "tc-extract-fill";
    extractTrack.appendChild(extractFill);
    extractBar.appendChild(extractHead);
    extractBar.appendChild(extractTrack);
    topCenter.appendChild(extractBar);

    root.appendChild(topCenter);

    // Center Crosshair, Hitmarker & Context Prompt
    const crosshair = doc.createElement("div");
    crosshair.className = "tc-crosshair";
    crosshair.dataset["hudField"] = "crosshair";
    for (const cls of [
      "tc-ch-arm tc-ch-top",
      "tc-ch-arm tc-ch-bottom",
      "tc-ch-arm tc-ch-left",
      "tc-ch-arm tc-ch-right",
      "tc-ch-dot",
    ]) {
      const part = doc.createElement("span");
      part.className = cls;
      crosshair.appendChild(part);
    }
    root.appendChild(crosshair);

    const hitmarker = doc.createElement("div");
    hitmarker.className = "tc-hitmarker";
    hitmarker.dataset["hudField"] = "hitmarker";
    hitmarker.appendChild(buildHitmarkerSvg(doc));
    const critTag = doc.createElement("span");
    critTag.className = "tc-hitmarker-crit-tag";
    critTag.textContent = "CRIT!";
    hitmarker.appendChild(critTag);
    root.appendChild(hitmarker);

    const promptPill = doc.createElement("div");
    promptPill.className = "tc-prompt-pill";
    promptPill.dataset["hudField"] = "prompt";
    root.appendChild(promptPill);

    // Bottom-Left: Vitals & Vehicle Telemetry
    const vitalsCard = doc.createElement("div");
    vitalsCard.className = "tc-panel tc-bottom-left";
    vitalsCard.dataset["hudField"] = "vitals";

    const vitalsHead = doc.createElement("div");
    vitalsHead.className = "tc-vitals-head";
    const classTag = doc.createElement("span");
    classTag.className = "tc-class-tag";
    const hpReadout = doc.createElement("span");
    hpReadout.className = "tc-hp-readout";
    vitalsHead.appendChild(classTag);
    vitalsHead.appendChild(hpReadout);

    const hpTrack = doc.createElement("div");
    hpTrack.className = "tc-hp-track";
    const hpFill = doc.createElement("div");
    hpFill.className = "tc-hp-fill";
    hpTrack.appendChild(hpFill);

    const sludgeRow = doc.createElement("div");
    sludgeRow.className = "tc-sludge-row";
    sludgeRow.dataset["hudField"] = "sludge-meter";
    const sludgeHead = doc.createElement("div");
    sludgeHead.className = "tc-sludge-head";
    const sludgeTitle = doc.createElement("span");
    sludgeTitle.textContent = "SLUDGE CONTAMINATION";
    const sludgeVal = doc.createElement("span");
    sludgeHead.appendChild(sludgeTitle);
    sludgeHead.appendChild(sludgeVal);
    const sludgeTrack = doc.createElement("div");
    sludgeTrack.className = "tc-bar-track";
    const sludgeFill = doc.createElement("div");
    sludgeFill.className = "tc-sludge-fill";
    sludgeTrack.appendChild(sludgeFill);
    sludgeRow.appendChild(sludgeHead);
    sludgeRow.appendChild(sludgeTrack);

    // On-Foot Skill & Grenade Strip
    const onFootRow = doc.createElement("div");
    onFootRow.className = "tc-onfoot-row";
    onFootRow.dataset["hudField"] = "onfoot-vitals";

    const skillPill = doc.createElement("div");
    skillPill.className = "tc-skill-pill";
    skillPill.dataset["hudField"] = "skill-pill";
    const skillIconSlot = doc.createElement("span");
    const skillMeta = doc.createElement("div");
    skillMeta.className = "tc-skill-meta";
    const skillName = doc.createElement("span");
    skillName.className = "tc-skill-name";
    const skillStatus = doc.createElement("span");
    skillStatus.className = "tc-skill-status";
    skillMeta.appendChild(skillName);
    skillMeta.appendChild(skillStatus);
    skillPill.appendChild(skillIconSlot);
    skillPill.appendChild(skillMeta);

    const grenadePill = doc.createElement("div");
    grenadePill.className = "tc-grenade-pill";
    grenadePill.dataset["hudField"] = "grenades";
    const grenadeIconSlot = doc.createElement("span");
    const grenadeCount = doc.createElement("span");
    grenadePill.appendChild(grenadeIconSlot);
    grenadePill.appendChild(grenadeCount);

    onFootRow.appendChild(skillPill);
    onFootRow.appendChild(grenadePill);

    const vehicleRecoverBadge = doc.createElement("div");
    vehicleRecoverBadge.className = "tc-vehicle-recover-badge";
    vehicleRecoverBadge.dataset["hudField"] = "vehicle-recover";

    // In-Vehicle Maverick 4x4 Telemetry
    const vehicleHud = doc.createElement("div");
    vehicleHud.className = "tc-vehicle-hud";
    vehicleHud.dataset["hudField"] = "vehicle-hud";

    const vehHeader = doc.createElement("div");
    vehHeader.className = "tc-veh-header";
    const vehTitle = doc.createElement("span");
    vehTitle.className = "tc-veh-title";
    vehTitle.textContent = "MAVERICK 4x4 ARMORED";
    const vehicleSpeed = doc.createElement("span");
    vehicleSpeed.className = "tc-veh-speed";
    vehicleSpeed.dataset["hudField"] = "vehicle-speed";
    vehHeader.appendChild(vehTitle);
    vehHeader.appendChild(vehicleSpeed);

    const vehBars = doc.createElement("div");
    vehBars.className = "tc-veh-bars";

    const armorCol = doc.createElement("div");
    armorCol.className = "tc-veh-bar-col";
    const armorHead = doc.createElement("div");
    armorHead.className = "tc-veh-bar-head";
    const armorLbl = doc.createElement("span");
    armorLbl.textContent = "HULL ARMOR";
    const vehicleArmorVal = doc.createElement("span");
    armorHead.appendChild(armorLbl);
    armorHead.appendChild(vehicleArmorVal);
    const armorTrack = doc.createElement("div");
    armorTrack.className = "tc-bar-track";
    const vehicleArmorFill = doc.createElement("div");
    vehicleArmorFill.className = "tc-bar-fill armor";
    armorTrack.appendChild(vehicleArmorFill);
    armorCol.appendChild(armorHead);
    armorCol.appendChild(armorTrack);

    const fuelCol = doc.createElement("div");
    fuelCol.className = "tc-veh-bar-col";
    const fuelHead = doc.createElement("div");
    fuelHead.className = "tc-veh-bar-head";
    const fuelLbl = doc.createElement("span");
    fuelLbl.textContent = "FUEL";
    const vehicleFuelVal = doc.createElement("span");
    fuelHead.appendChild(fuelLbl);
    fuelHead.appendChild(vehicleFuelVal);
    const fuelTrack = doc.createElement("div");
    fuelTrack.className = "tc-bar-track";
    const vehicleFuelFill = doc.createElement("div");
    vehicleFuelFill.className = "tc-bar-fill fuel";
    fuelTrack.appendChild(vehicleFuelFill);
    fuelCol.appendChild(fuelHead);
    fuelCol.appendChild(fuelTrack);

    vehBars.appendChild(armorCol);
    vehBars.appendChild(fuelCol);

    const vehBadges = doc.createElement("div");
    vehBadges.className = "tc-veh-badges";
    const mudBadge = doc.createElement("span");
    mudBadge.className = "tc-mud-badge";
    mudBadge.dataset["hudField"] = "mud-badge";
    mudBadge.textContent = "MUD BOGGED!";
    const winchPill = doc.createElement("span");
    winchPill.className = "tc-veh-pill";
    winchPill.dataset["hudField"] = "winch-pill";
    const winchIconSlot = doc.createElement("span");
    winchIconSlot.className = "tc-veh-pill-icon";
    const winchLabel = doc.createElement("span");
    winchPill.appendChild(winchIconSlot);
    winchPill.appendChild(winchLabel);

    const empPill = doc.createElement("span");
    empPill.className = "tc-veh-pill";
    empPill.dataset["hudField"] = "emp-pill";
    const empIconSlot = doc.createElement("span");
    empIconSlot.className = "tc-veh-pill-icon";
    const empLabel = doc.createElement("span");
    empPill.appendChild(empIconSlot);
    empPill.appendChild(empLabel);

    vehBadges.appendChild(mudBadge);
    vehBadges.appendChild(winchPill);
    vehBadges.appendChild(empPill);

    vehicleHud.appendChild(vehHeader);
    vehicleHud.appendChild(vehBars);
    vehicleHud.appendChild(vehBadges);

    vitalsCard.appendChild(vitalsHead);
    vitalsCard.appendChild(hpTrack);
    vitalsCard.appendChild(sludgeRow);
    vitalsCard.appendChild(onFootRow);
    vitalsCard.appendChild(vehicleRecoverBadge);
    vitalsCard.appendChild(vehicleHud);
    root.appendChild(vitalsCard);

    // Bottom-Right: Weapons / Turret Panel
    const weaponsCard = doc.createElement("div");
    weaponsCard.className = "tc-panel tc-bottom-right";
    weaponsCard.dataset["hudField"] = "weapons";

    const onFootWeapons = doc.createElement("div");
    onFootWeapons.className = "tc-onfoot-weapons";
    onFootWeapons.dataset["hudField"] = "onfoot-weapons";

    const weaponHead = doc.createElement("div");
    weaponHead.className = "tc-weapon-head";
    const weaponName = doc.createElement("span");
    weaponName.className = "tc-weapon-name";
    const ammoCounter = doc.createElement("div");
    ammoCounter.className = "tc-ammo-counter";
    const ammoMag = doc.createElement("span");
    ammoMag.className = "tc-ammo-mag";
    const ammoSep = doc.createElement("span");
    ammoSep.className = "tc-ammo-sep";
    ammoSep.textContent = "/";
    const ammoRes = doc.createElement("span");
    ammoRes.className = "tc-ammo-res";
    ammoCounter.appendChild(ammoMag);
    ammoCounter.appendChild(ammoSep);
    ammoCounter.appendChild(ammoRes);
    weaponHead.appendChild(weaponName);
    weaponHead.appendChild(ammoCounter);

    const reloadWrap = doc.createElement("div");
    reloadWrap.className = "tc-reload-wrap";
    reloadWrap.dataset["hudField"] = "reload-bar";
    const reloadLabel = doc.createElement("div");
    reloadLabel.className = "tc-reload-label";
    reloadLabel.textContent = "RELOADING...";
    const reloadTrack = doc.createElement("div");
    reloadTrack.className = "tc-bar-track";
    const reloadFill = doc.createElement("div");
    reloadFill.className = "tc-bar-fill reload";
    reloadTrack.appendChild(reloadFill);
    reloadWrap.appendChild(reloadLabel);
    reloadWrap.appendChild(reloadTrack);

    const weaponSlots = doc.createElement("div");
    weaponSlots.className = "tc-weapon-slots";
    for (let i = 0; i < WEAPON_ORDER.length; i += 1) {
      const weaponId = WEAPON_ORDER[i];
      if (!weaponId) continue;
      const spec = WEAPON_SPECS[weaponId];
      const slotEl = doc.createElement("div");
      slotEl.className = "tc-wslot";
      slotEl.dataset["weaponSlot"] = weaponId;
      slotEl.textContent = `${String(i + 1)} • ${spec.shortName}`;
      weaponSlots.appendChild(slotEl);
      this.weaponSlotEls.set(weaponId, slotEl);
    }

    const meleeHint = doc.createElement("div");
    meleeHint.className = "tc-melee-hint";

    onFootWeapons.appendChild(weaponHead);
    onFootWeapons.appendChild(reloadWrap);
    onFootWeapons.appendChild(weaponSlots);
    onFootWeapons.appendChild(meleeHint);

    // Turret Panel (In-Vehicle)
    const turretPanel = doc.createElement("div");
    turretPanel.className = "tc-turret-panel";
    turretPanel.dataset["hudField"] = "turret-panel";
    const turretTitle = doc.createElement("div");
    turretTitle.className = "tc-turret-title";
    turretTitle.textContent = "ROOF-MOUNTED TWIN HMG TURRET";
    const turretSub = doc.createElement("div");
    turretSub.className = "tc-turret-sub";
    turretSub.textContent = "∞ BELT-FED";
    const turretHints = doc.createElement("div");
    turretHints.className = "tc-turret-hints";
    turretPanel.appendChild(turretTitle);
    turretPanel.appendChild(turretSub);
    turretPanel.appendChild(turretHints);

    weaponsCard.appendChild(onFootWeapons);
    weaponsCard.appendChild(turretPanel);
    root.appendChild(weaponsCard);

    return {
      root,
      scoreStrip,
      scoreVal,
      killsVal,
      hordeVal,
      timeVal,
      sparePartsBadge,
      sparePartsVal,
      radioBanner,
      radioSpeaker,
      radioText,
      hubBanner,
      hubOpChip,
      rangeBadge,
      rangeStats,
      objCard,
      stageTag,
      compassArrow,
      compassDist,
      objTitle,
      objDetail,
      gateProgress,
      gatePct,
      gateFill,
      bossBar,
      bossHp,
      bossFill,
      bossTelegraph,
      extractBar,
      extractTitle,
      extractStatus,
      extractFill,
      crosshair,
      hitmarker,
      promptPill,
      vitalsCard,
      classTag,
      hpReadout,
      hpFill,
      sludgeRow,
      sludgeVal,
      sludgeFill,
      onFootRow,
      skillPill,
      skillIconSlot,
      skillName,
      skillStatus,
      grenadePill,
      grenadeIconSlot,
      grenadeCount,
      vehicleRecoverBadge,
      vehicleHud,
      vehicleSpeed,
      vehicleArmorVal,
      vehicleArmorFill,
      vehicleFuelVal,
      vehicleFuelFill,
      mudBadge,
      winchPill,
      winchIconSlot,
      winchLabel,
      empPill,
      empIconSlot,
      empLabel,
      onFootWeapons,
      weaponName,
      ammoMag,
      ammoRes,
      reloadWrap,
      reloadFill,
      meleeHint,
      turretPanel,
      turretHints,
    };
  }

  private buildLoadingOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-loading-overlay";
    overlay.dataset["overlay"] = "loading";

    const header = doc.createElement("div");
    header.className = "tc-loading-header";

    const kicker = doc.createElement("div");
    kicker.className = "tc-kicker";
    kicker.textContent = "JOHN CARPENTER'S";

    const title = doc.createElement("h1");
    title.className = "tc-loading-title";
    title.textContent = GAME_TITLE.toUpperCase();

    const sub = doc.createElement("div");
    sub.className = "tc-title-sub";
    sub.textContent = "80s HORDE SURVIVAL • MAVERICK 4x4 OFF-ROAD EXTRACTION";

    const accent = doc.createElement("div");
    accent.className = "tc-loading-accent";

    header.appendChild(kicker);
    header.appendChild(title);
    header.appendChild(sub);
    header.appendChild(accent);

    const card = doc.createElement("div");
    card.className = "tc-panel tc-loading-card";

    const headRow = doc.createElement("div");
    headRow.className = "tc-loading-head";

    const stage = doc.createElement("div");
    stage.className = "tc-loading-stage";
    stage.dataset["loadingField"] = "stage";
    stage.textContent = "INITIALIZING...";

    const pct = doc.createElement("span");
    pct.className = "tc-loading-pct";
    pct.dataset["loadingField"] = "pct";
    pct.textContent = "0%";

    headRow.appendChild(stage);
    headRow.appendChild(pct);

    const track = doc.createElement("div");
    track.className = "tc-loading-track";

    const bar = doc.createElement("div");
    bar.className = "tc-loading-bar";
    bar.dataset["loadingField"] = "bar";
    track.appendChild(bar);

    const detail = doc.createElement("div");
    detail.className = "tc-loading-detail";
    detail.dataset["loadingField"] = "detail";

    card.appendChild(headRow);
    card.appendChild(track);
    card.appendChild(detail);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["loadingField"] = "hints";

    overlay.appendChild(header);
    overlay.appendChild(card);
    overlay.appendChild(hints);

    return { overlay, stage, pct, bar, detail, hints };
  }

  private buildClassCard(
    doc: Document,
    spec: ClassSpec,
    variant: "compact" | "locker",
  ): { readonly card: HTMLButtonElement; readonly equippedPill: HTMLSpanElement | null } {
    const card = doc.createElement("button");
    card.type = "button";
    card.tabIndex = -1;
    card.className = variant === "compact" ? "tc-class-card compact" : "tc-class-card locker";
    card.dataset["classId"] = spec.id;

    const accentBar = doc.createElement("div");
    accentBar.className = "tc-class-accent-bar";
    accentBar.style.backgroundColor = spec.accentHex;

    const topRow = doc.createElement("div");
    topRow.className = "tc-class-card-top";
    const iconBox = doc.createElement("div");
    iconBox.className = "tc-class-icon-box";
    iconBox.style.borderColor = spec.accentHex;
    iconBox.appendChild(buildClassIconSvg(doc, spec));

    const names = doc.createElement("div");
    names.className = "tc-class-names";
    const nameEl = doc.createElement("span");
    nameEl.className = "tc-class-name";
    nameEl.textContent = spec.name;
    const mercEl = doc.createElement("span");
    mercEl.className = "tc-class-merc";
    mercEl.textContent = spec.mercName;
    const roleEl = doc.createElement("span");
    roleEl.className = "tc-class-role";
    roleEl.style.color = spec.accentHex;
    roleEl.textContent = spec.roleTag;
    names.appendChild(nameEl);
    names.appendChild(mercEl);
    names.appendChild(roleEl);
    topRow.appendChild(iconBox);
    topRow.appendChild(names);

    let equippedPill: HTMLSpanElement | null = null;
    if (variant === "locker") {
      equippedPill = doc.createElement("span");
      equippedPill.className = "tc-equipped-pill";
      equippedPill.textContent = "EQUIPPED";
      topRow.appendChild(equippedPill);
    }

    const skillBox = doc.createElement("div");
    skillBox.className = "tc-class-skill-box";
    const skillHead = doc.createElement("div");
    skillHead.className = "tc-class-skill-head";
    const skillNameEl = doc.createElement("span");
    skillNameEl.className = "tc-class-skill-name";
    skillNameEl.textContent = spec.skillName;
    const skillCdEl = doc.createElement("span");
    skillCdEl.className = "tc-class-skill-cd";
    skillCdEl.textContent = `${String(spec.skillCooldownSec)}s CD`;
    skillHead.appendChild(skillNameEl);
    skillHead.appendChild(skillCdEl);
    const skillDesc = doc.createElement("div");
    skillDesc.className = "tc-class-skill-desc";
    skillDesc.textContent = spec.skillSummary;
    skillBox.appendChild(skillHead);
    skillBox.appendChild(skillDesc);

    const statsRow = doc.createElement("div");
    statsRow.className = "tc-class-stats";
    const hpChip = doc.createElement("span");
    hpChip.className = "tc-stat-chip";
    hpChip.textContent = `HP ${String(spec.maxHp)}`;
    const bonusChip = doc.createElement("span");
    bonusChip.className = "tc-stat-chip";
    bonusChip.textContent = getClassPassiveChip(spec);
    statsRow.appendChild(hpChip);
    statsRow.appendChild(bonusChip);

    card.appendChild(accentBar);
    card.appendChild(topRow);
    card.appendChild(skillBox);
    card.appendChild(statsRow);

    this.bindClick(card, () => {
      this.actions.onSelectClass(spec.id);
    });

    return { card, equippedPill };
  }

  private buildBarracksOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-barracks-overlay";
    overlay.dataset["overlay"] = "barracks";

    const frame = doc.createElement("div");
    frame.className = "tc-barracks-frame";

    // Header + Best Score Stamp + Close
    const header = doc.createElement("div");
    header.className = "tc-barracks-header";

    const titleWrap = doc.createElement("div");
    titleWrap.className = "tc-barracks-title-wrap";
    const kicker = doc.createElement("div");
    kicker.className = "tc-barracks-kicker";
    kicker.textContent = "LEON'S RIDGE OUTPOST • TACTICAL COMMAND";
    const title = doc.createElement("h2");
    title.className = "tc-barracks-title";
    title.textContent = "BARRACKS // OPS MISSION TERMINAL";
    titleWrap.appendChild(kicker);
    titleWrap.appendChild(title);

    const headerRight = doc.createElement("div");
    headerRight.className = "tc-barracks-header-right";

    const bestBadge = doc.createElement("div");
    bestBadge.className = "tc-best-badge";
    bestBadge.dataset["barracksField"] = "best-badge";
    const bestTop = doc.createElement("div");
    bestTop.className = "tc-best-top";
    const bestSub = doc.createElement("div");
    bestSub.className = "tc-best-sub";
    bestBadge.appendChild(bestTop);
    bestBadge.appendChild(bestSub);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "tc-close-btn";
    closeBtn.dataset["action"] = "close-barracks";
    closeBtn.textContent = "CLOSE";
    this.bindClick(closeBtn, () => {
      this.actions.onCloseHubModal();
    });

    headerRight.appendChild(bestBadge);
    headerRight.appendChild(closeBtn);
    header.appendChild(titleWrap);
    header.appendChild(headerRight);
    frame.appendChild(header);

    // Row 1: Select Operation (3 Interactive Cards)
    const opSection = doc.createElement("div");
    opSection.className = "tc-terminal-section";
    opSection.dataset["barracksSection"] = "operation";
    const opHead = doc.createElement("div");
    opHead.className = "tc-section-head";
    const opHeadLeft = doc.createElement("span");
    opHeadLeft.textContent = "01 // SELECT OPERATION";
    const opHeadRight = doc.createElement("span");
    opHeadRight.textContent = "3 DEPLOYMENT PROFILES";
    opHead.appendChild(opHeadLeft);
    opHead.appendChild(opHeadRight);
    opSection.appendChild(opHead);

    const opGrid = doc.createElement("div");
    opGrid.className = "tc-op-grid";
    for (const opId of OPERATION_ORDER) {
      const spec = OPERATION_SPECS[opId];
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "tc-op-card";
      card.dataset["opId"] = opId;

      const accentBar = doc.createElement("div");
      accentBar.className = "tc-class-accent-bar";
      accentBar.style.backgroundColor = spec.accentHex;

      const topRow = doc.createElement("div");
      topRow.className = "tc-op-top";
      const opName = doc.createElement("span");
      opName.className = "tc-op-code-name";
      opName.textContent = `${spec.code}: ${spec.name}`;
      topRow.appendChild(opName);

      const badges = doc.createElement("div");
      badges.className = "tc-op-badges";
      const diffTag = doc.createElement("span");
      diffTag.className = "tc-op-tag";
      diffTag.style.borderColor = spec.accentHex;
      diffTag.style.color = spec.accentHex;
      diffTag.textContent = spec.difficultyTag;
      const multTag = doc.createElement("span");
      multTag.className = "tc-op-mult";
      multTag.textContent = `${formatScoreMultiplier(spec.scoreMult)} SCORE`;
      badges.appendChild(diffTag);
      badges.appendChild(multTag);

      const tagline = doc.createElement("div");
      tagline.className = "tc-op-tagline";
      tagline.textContent = spec.tagline;

      const meta = doc.createElement("div");
      meta.className = "tc-op-meta";
      const partsWord = spec.startingSpareParts === 1 ? "PART" : "PARTS";
      meta.textContent = `${String(spec.startingSpareParts)} SPARE ${partsWord} • ${String(spec.extractionDurationSec)}s EXTRACTION`;

      card.appendChild(accentBar);
      card.appendChild(topRow);
      card.appendChild(badges);
      card.appendChild(tagline);
      card.appendChild(meta);

      this.bindClick(card, () => {
        this.actions.onSelectOperation(opId);
      });

      opGrid.appendChild(card);
      this.barracksOpCards.set(opId, card);
    }
    opSection.appendChild(opGrid);
    frame.appendChild(opSection);

    // Row 2: Select Commando Class (4 Compact Interactive Cards)
    const classSection = doc.createElement("div");
    classSection.className = "tc-terminal-section";
    classSection.dataset["barracksSection"] = "class";
    const classHead = doc.createElement("div");
    classHead.className = "tc-section-head";
    const classHeadLeft = doc.createElement("span");
    classHeadLeft.textContent = "02 // SELECT COMMANDO CLASS";
    const classHeadRight = doc.createElement("span");
    classHeadRight.textContent = "4 MERCENARY LOADOUTS";
    classHead.appendChild(classHeadLeft);
    classHead.appendChild(classHeadRight);
    classSection.appendChild(classHead);

    const classGrid = doc.createElement("div");
    classGrid.className = "tc-class-grid";
    for (const classId of CLASS_ORDER) {
      const spec = CLASS_SPECS[classId];
      const { card } = this.buildClassCard(doc, spec, "compact");
      classGrid.appendChild(card);
      this.barracksClassCards.set(classId, card);
    }
    classSection.appendChild(classGrid);
    frame.appendChild(classSection);

    // Row 3: Primary Deploy CTA Button
    const deployRow = doc.createElement("div");
    deployRow.className = "tc-barracks-deploy-row";
    const deployBtn = doc.createElement("button");
    deployBtn.type = "button";
    deployBtn.tabIndex = -1;
    deployBtn.className = "tc-btn primary tc-deploy-btn";
    deployBtn.dataset["action"] = "deploy-mission";
    deployBtn.textContent = "DEPLOY ON OPERATION";
    this.bindClick(deployBtn, () => {
      this.actions.onDeployMission();
    });
    deployRow.appendChild(deployBtn);
    frame.appendChild(deployRow);

    overlay.appendChild(frame);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["barracksField"] = "hints";
    overlay.appendChild(hints);

    return { overlay, bestTop, bestSub, opSection, classSection, deployBtn, hints };
  }

  private buildLockerOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-locker-overlay";
    overlay.dataset["overlay"] = "locker";

    const frame = doc.createElement("div");
    frame.className = "tc-locker-frame";

    const header = doc.createElement("div");
    header.className = "tc-locker-header";
    const titleWrap = doc.createElement("div");
    const kicker = doc.createElement("div");
    kicker.className = "tc-barracks-kicker";
    kicker.textContent = "LEON'S RIDGE OUTPOST • LIVE LOADOUT SWAP";
    const title = doc.createElement("h2");
    title.className = "tc-locker-title";
    title.textContent = "ARMORY // CLASS LOCKER";
    const sub = doc.createElement("div");
    sub.className = "tc-locker-sub";
    sub.textContent =
      "SELECT A MERCENARY CLASS TO SWAP IMMEDIATELY & TEST SKILLS ON THE FIRING RANGE";
    titleWrap.appendChild(kicker);
    titleWrap.appendChild(title);
    titleWrap.appendChild(sub);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "tc-close-btn";
    closeBtn.dataset["action"] = "close-locker";
    closeBtn.textContent = "CLOSE";
    this.bindClick(closeBtn, () => {
      this.actions.onCloseHubModal();
    });

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    frame.appendChild(header);

    const grid = doc.createElement("div");
    grid.className = "tc-class-grid";
    for (const classId of CLASS_ORDER) {
      const spec = CLASS_SPECS[classId];
      const { card, equippedPill } = this.buildClassCard(doc, spec, "locker");
      grid.appendChild(card);
      this.lockerClassCards.set(classId, card);
      if (equippedPill) {
        this.lockerEquippedPills.set(classId, equippedPill);
      }
    }
    frame.appendChild(grid);
    overlay.appendChild(frame);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["lockerField"] = "hints";
    overlay.appendChild(hints);

    return { overlay, hints };
  }

  private buildPauseOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-pause-overlay";
    overlay.dataset["overlay"] = "paused";

    const header = doc.createElement("div");
    header.className = "tc-pause-header";
    const title = doc.createElement("h2");
    title.className = "tc-pause-title";
    title.textContent = "MISSION PAUSED";
    const sub = doc.createElement("div");
    sub.className = "tc-pause-sub";
    header.appendChild(title);
    header.appendChild(sub);
    overlay.appendChild(header);

    const cards = doc.createElement("div");
    cards.className = "tc-pause-cards";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "tc-panel tc-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "tc-guide-title";
    ctrlTitle.textContent = "TACTICAL CONTROLS • ON-FOOT & MAVERICK 4x4";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "tc-ctrl-list";
    ctrlList.dataset["inputMode"] = "keyboard-mouse";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(ctrlList);

    const tipCard = doc.createElement("div");
    tipCard.className = "tc-panel tc-guide-card";
    tipCard.dataset["pauseTipsCard"] = "true";
    const tipTitle = doc.createElement("div");
    tipTitle.className = "tc-guide-title";
    tipTitle.textContent = "FIELD SURVIVAL TIPS";
    const tipList = doc.createElement("div");
    tipList.className = "tc-tip-list";
    tipCard.appendChild(tipTitle);
    tipCard.appendChild(tipList);

    cards.appendChild(ctrlCard);
    cards.appendChild(tipCard);
    overlay.appendChild(cards);

    const actionsRow = doc.createElement("div");
    actionsRow.className = "tc-pause-actions";
    const pauseDefs: readonly {
      readonly action: "resume" | "restart" | "hub" | "launcher";
      readonly label: string;
      readonly primary?: boolean;
      readonly fn: () => void;
    }[] = [
      {
        action: "resume",
        label: "RESUME MISSION",
        primary: true,
        fn: () => {
          this.actions.onResume();
        },
      },
      {
        action: "restart",
        label: "RETRY OPERATION",
        fn: () => {
          this.actions.onRestart();
        },
      },
      {
        action: "hub",
        label: "RETURN TO OUTPOST HUB",
        fn: () => {
          this.actions.onReturnToHub();
        },
      },
      {
        action: "launcher",
        label: "RETURN TO LAUNCHER",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (const def of pauseDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = def.primary ? "tc-btn primary" : "tc-btn";
      btn.dataset["pauseAction"] = def.action;
      btn.textContent = def.label;
      this.bindClick(btn, def.fn);
      actionsRow.appendChild(btn);
      this.pauseButtons.push(btn);
    }
    overlay.appendChild(actionsRow);

    return { overlay, title, sub, ctrlList, tipList };
  }

  private buildGameOverOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-gameover-overlay";
    overlay.dataset["overlay"] = "gameover";

    const card = doc.createElement("div");
    card.className = "tc-panel tc-gameover-card";

    const header = doc.createElement("div");
    header.className = "tc-go-header";
    const title = doc.createElement("h2");
    title.className = "tc-go-title";
    const sub = doc.createElement("div");
    sub.className = "tc-go-sub";
    header.appendChild(title);
    header.appendChild(sub);

    const hero = doc.createElement("div");
    hero.className = "tc-go-hero";
    const rank = doc.createElement("div");
    rank.className = "tc-rank-badge";
    rank.dataset["gameoverField"] = "rank";
    rank.textContent = "C";

    const scoreCol = doc.createElement("div");
    scoreCol.className = "tc-go-score-col";
    const scoreLbl = doc.createElement("div");
    scoreLbl.className = "tc-go-score-lbl";
    scoreLbl.textContent = "MISSION SCORE";
    const score = doc.createElement("div");
    score.className = "tc-go-score-val";
    score.dataset["gameoverField"] = "score";
    const bestRow = doc.createElement("div");
    bestRow.className = "tc-go-best-row";
    const best = doc.createElement("span");
    best.dataset["gameoverField"] = "best-score";
    const newBest = doc.createElement("span");
    newBest.className = "tc-new-best-pill";
    newBest.textContent = "NEW RECORD!";
    bestRow.appendChild(best);
    bestRow.appendChild(newBest);
    scoreCol.appendChild(scoreLbl);
    scoreCol.appendChild(score);
    scoreCol.appendChild(bestRow);

    hero.appendChild(rank);
    hero.appendChild(scoreCol);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "tc-go-stats";
    const makeStatBox = (label: string, field: string): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "tc-go-stat-box";
      const lbl = doc.createElement("span");
      lbl.className = "tc-go-stat-lbl";
      lbl.textContent = label;
      const val = doc.createElement("span");
      val.className = "tc-go-stat-val";
      val.dataset["gameoverField"] = field;
      val.textContent = "0";
      box.appendChild(lbl);
      box.appendChild(val);
      statsGrid.appendChild(box);
      return val;
    };

    const kills = makeStatBox("ZOMBIES SLAIN", "kills");
    const crits = makeStatBox("WEAK-SPOT CRITS", "crits");
    const roadkills = makeStatBox("MAVERICK ROADKILLS", "roadkills");
    const melee = makeStatBox("WONDERBOY MELEE", "melee");
    const time = makeStatBox("MISSION TIME", "time");
    const damage = makeStatBox("DAMAGE TAKEN", "damage");

    const actionsRow = doc.createElement("div");
    actionsRow.className = "tc-go-actions";
    const goDefs: readonly {
      readonly action: "retry" | "hub" | "launcher";
      readonly label: string;
      readonly primary?: boolean;
      readonly fn: () => void;
    }[] = [
      {
        action: "retry",
        label: "RETRY OPERATION",
        primary: true,
        fn: () => {
          this.actions.onRestart();
        },
      },
      {
        action: "hub",
        label: "RETURN TO OUTPOST HUB",
        fn: () => {
          this.actions.onReturnToHub();
        },
      },
      {
        action: "launcher",
        label: "RETURN TO LAUNCHER",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (const def of goDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = def.primary ? "tc-btn primary" : "tc-btn";
      btn.dataset["gameoverAction"] = def.action;
      btn.textContent = def.label;
      this.bindClick(btn, def.fn);
      actionsRow.appendChild(btn);
      this.gameOverButtons.push(btn);
    }

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["gameoverField"] = "hints";

    card.appendChild(header);
    card.appendChild(hero);
    card.appendChild(statsGrid);
    card.appendChild(actionsRow);
    overlay.appendChild(card);
    overlay.appendChild(hints);

    return {
      overlay,
      card,
      title,
      sub,
      rank,
      score,
      best,
      newBest,
      kills,
      crits,
      roadkills,
      melee,
      time,
      damage,
      hints,
    };
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    const safeWidth = Number.isFinite(fittedWidth) ? fittedWidth : LOGICAL_W;
    const safeHeight = Number.isFinite(fittedHeight) ? fittedHeight : LOGICAL_H;
    const scaleX = safeWidth / LOGICAL_W;
    const scaleY = safeHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  update(snapshot: ToxicHudSnapshot): void {
    if (this.disposed || !this.root) {
      return;
    }

    const useXbox = snapshot.inputMode === "xbox";
    if (this.lastInputMode !== snapshot.inputMode) {
      this.lastInputMode = snapshot.inputMode;
      this.root.dataset["inputMode"] = snapshot.inputMode;
    }

    const loadingState = snapshot.loading?.active === true ? snapshot.loading : null;
    const isLoading = loadingState !== null;
    this.updateOverlayVisibility(snapshot.mode, snapshot.hubModal, snapshot.isPaused, isLoading);

    if (loadingState) {
      this.updateLoadingOverlay(loadingState, snapshot.inputMode, useXbox);
      this.clearPlayingVignettes();
      return;
    }

    if (snapshot.isPaused && (snapshot.mode === "playing" || snapshot.mode === "hub")) {
      this.clearPlayingVignettes();
      this.updatePauseOverlay(snapshot, useXbox);
      return;
    }

    if (snapshot.mode === "hub") {
      if (snapshot.hubModal === "barracks") {
        this.clearPlayingVignettes();
        this.updateBarracksOverlay(snapshot, useXbox);
        return;
      }
      if (snapshot.hubModal === "locker") {
        this.clearPlayingVignettes();
        this.updateLockerOverlay(snapshot, useXbox);
        return;
      }
      this.updateHubLiveHud(snapshot, useXbox);
      return;
    }

    if (snapshot.mode === "playing") {
      this.updatePlayingHud(snapshot, useXbox);
      return;
    }

    this.clearPlayingVignettes();
    this.updateGameOverOverlay(snapshot, useXbox);
  }

  private updateOverlayVisibility(
    mode: GameMode,
    hubModal: HubModalKind,
    isPaused: boolean,
    isLoading: boolean,
  ): void {
    if (
      mode === this.lastOverlayMode &&
      hubModal === this.lastOverlayHubModal &&
      isPaused === this.lastOverlayPaused &&
      isLoading === this.lastOverlayLoading
    ) {
      return;
    }
    this.lastOverlayMode = mode;
    this.lastOverlayHubModal = hubModal;
    this.lastOverlayPaused = isPaused;
    this.lastOverlayLoading = isLoading;

    const showLoading = isLoading;
    const showPaused = !isLoading && isPaused && (mode === "playing" || mode === "hub");
    const showBarracks = !isLoading && !isPaused && mode === "hub" && hubModal === "barracks";
    const showLocker = !isLoading && !isPaused && mode === "hub" && hubModal === "locker";
    const isHubLive = !isLoading && !isPaused && mode === "hub" && hubModal === "none";
    const isPlayingLive = !isLoading && !isPaused && mode === "playing";
    const showLiveHud = isHubLive || isPlayingLive;
    const showGameOver = !isLoading && (mode === "victory" || mode === "defeat");

    this.loadingOverlayEl?.classList.toggle("visible", showLoading);
    this.barracksOverlayEl?.classList.toggle("visible", showBarracks);
    this.lockerOverlayEl?.classList.toggle("visible", showLocker);
    this.playingHudEl?.classList.toggle("visible", showLiveHud);
    this.playingHudEl?.classList.toggle("hub-mode", isHubLive);
    this.pauseOverlayEl?.classList.toggle("visible", showPaused);
    this.gameOverOverlayEl?.classList.toggle("visible", showGameOver);

    // Toggle Hub vs Mission top-chrome cards cleanly
    this.hubBannerEl?.classList.toggle("visible", isHubLive);
    if (!isHubLive) {
      this.rangeBadgeEl?.classList.toggle("visible", false);
      this.lastRangeHits = -1;
      this.lastRangeHeadshots = -1;
    }
    this.scoreStripEl?.classList.toggle("hidden", !isPlayingLive);
    this.sparePartsBadgeEl?.classList.toggle("hidden", !isPlayingLive);
    this.objCardEl?.classList.toggle("hidden", !isPlayingLive);

    if (!isPlayingLive) {
      this.hideMissionOnlyBars();
    }

    if (this.crosshairEl) {
      this.crosshairEl.style.display = showLiveHud ? "block" : "none";
    }
  }

  private hideMissionOnlyBars(): void {
    if (this.lastGateVisible !== false) {
      this.lastGateVisible = false;
      this.lastGatePct = 0;
      this.gateProgressEl?.classList.toggle("visible", false);
    }
    if (this.lastBossVisible !== false) {
      this.lastBossVisible = false;
      this.bossBarEl?.classList.toggle("visible", false);
    }
    if (this.lastBossTelegraph !== "none") {
      this.lastBossTelegraph = "none";
      if (this.bossTelegraphEl) {
        this.bossTelegraphEl.classList.toggle("visible", false);
        this.bossTelegraphEl.dataset["telegraphKind"] = "none";
        this.bossTelegraphEl.textContent = "";
      }
    }
    if (this.lastExtractVisible !== false) {
      this.lastExtractVisible = false;
      this.extractBarEl?.classList.toggle("visible", false);
    }
  }

  private updateLoadingOverlay(
    loading: ToxicLoadingState,
    inputMode: InputDisplayMode,
    useXbox: boolean,
  ): void {
    const safeProgress = Number.isFinite(loading.progress)
      ? Math.max(0, Math.min(1, loading.progress))
      : 0;
    const pct = Math.round(safeProgress * 100);
    if (pct !== this.lastLoadingPct) {
      this.lastLoadingPct = pct;
      if (this.loadingPctEl) {
        this.loadingPctEl.textContent = `${String(pct)}%`;
      }
      if (this.loadingBarEl) {
        this.loadingBarEl.style.transform = `scaleX(${(pct / 100).toFixed(2)})`;
      }
    }

    if (loading.stageLabel !== this.lastLoadingStage) {
      this.lastLoadingStage = loading.stageLabel;
      if (this.loadingStageEl) {
        this.loadingStageEl.textContent = loading.stageLabel;
      }
    }

    if (loading.detailLabel !== this.lastLoadingDetail) {
      this.lastLoadingDetail = loading.detailLabel;
      if (this.loadingDetailEl) {
        this.loadingDetailEl.textContent = loading.detailLabel;
      }
    }

    if (this.loadingHintsEl && this.lastLoadingHintMode !== inputMode) {
      this.lastLoadingHintMode = inputMode;
      const doc = this.loadingHintsEl.ownerDocument;
      this.loadingHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.loadingHintsEl,
          [{ glyph: "B" }, " Return to Launcher"],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.loadingHintsEl, [
          { key: "Esc" },
          " Return to Launcher",
        ]);
      }
    }
  }

  private clearPlayingVignettes(): void {
    if (this.lastDamageBucket !== 0) {
      this.lastDamageBucket = 0;
      if (this.damageVignetteEl) {
        this.damageVignetteEl.style.opacity = "0";
        this.damageVignetteEl.style.display = "none";
      }
    }
    if (this.lastSludgeBucket !== 0) {
      this.lastSludgeBucket = 0;
      if (this.sludgeVignetteEl) {
        this.sludgeVignetteEl.style.opacity = "0";
        this.sludgeVignetteEl.style.display = "none";
      }
    }
    if (this.lastBloodBucket !== 0) {
      this.lastBloodBucket = 0;
      if (this.bloodSpatterEl) {
        this.bloodSpatterEl.style.opacity = "0";
        this.bloodSpatterEl.style.display = "none";
      }
    }
    if (this.lastBloodActiveCount !== 0) {
      this.lastBloodActiveCount = 0;
      for (const cluster of this.bloodClusterEls) {
        cluster.classList.toggle("active", false);
      }
    }
  }

  private updateHubLiveHud(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (snapshot.operationId !== this.lastHubOpId) {
      this.lastHubOpId = snapshot.operationId;
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      if (this.hubOpChipEl) {
        this.hubOpChipEl.textContent = `${opSpec.code}: ${opSpec.name}`;
        this.hubOpChipEl.style.borderColor = opSpec.accentHex;
        this.hubOpChipEl.style.color = opSpec.accentHex;
      }
    }

    const safeHits = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.rangeHits) ? snapshot.rangeHits : 0),
    );
    const safeHeads = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.rangeHeadshots) ? snapshot.rangeHeadshots : 0),
    );
    if (safeHits !== this.lastRangeHits || safeHeads !== this.lastRangeHeadshots) {
      this.lastRangeHits = safeHits;
      this.lastRangeHeadshots = safeHeads;
      this.rangeBadgeEl?.classList.toggle("visible", safeHits > 0);
      if (this.rangeStatsEl) {
        this.rangeStatsEl.textContent = `HITS: ${String(safeHits)} • HEADSHOTS: ${String(safeHeads)}`;
      }
    }

    this.updateLiveHudCommon(snapshot, useXbox);
  }

  private updateBarracksOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const p = snapshot.progress;
    if (
      p.bestScore !== this.lastBarracksBestScore ||
      p.bestRank !== this.lastBarracksBestRank ||
      p.totalKills !== this.lastBarracksTotalKills ||
      p.missionsCompleted !== this.lastBarracksMissionsCompleted
    ) {
      this.lastBarracksBestScore = p.bestScore;
      this.lastBarracksBestRank = p.bestRank;
      this.lastBarracksTotalKills = p.totalKills;
      this.lastBarracksMissionsCompleted = p.missionsCompleted;
      if (this.barracksBestTopEl) {
        const rankLabel = p.bestRank ? `RANK ${p.bestRank}` : "UNRANKED";
        this.barracksBestTopEl.textContent = `BEST ${String(p.bestScore)} PTS • ${rankLabel}`;
      }
      if (this.barracksBestSubEl) {
        this.barracksBestSubEl.textContent = `${String(p.totalKills)} KILLS • ${String(p.missionsCompleted)} CLEARED`;
      }
    }

    if (
      snapshot.operationId !== this.lastBarracksOpId ||
      snapshot.classId !== this.lastBarracksClassId ||
      snapshot.barracksFocusSection !== this.lastBarracksFocusSection ||
      snapshot.focusIndex !== this.lastBarracksFocusIndex
    ) {
      this.lastBarracksOpId = snapshot.operationId;
      this.lastBarracksClassId = snapshot.classId;
      this.lastBarracksFocusSection = snapshot.barracksFocusSection;
      this.lastBarracksFocusIndex = snapshot.focusIndex;

      const isOpSection = snapshot.barracksFocusSection === "operation";
      const isClassSection = snapshot.barracksFocusSection === "class";
      const isDeploySection = snapshot.barracksFocusSection === "deploy";

      this.barracksOpSectionEl?.classList.toggle("focused", isOpSection);
      this.barracksClassSectionEl?.classList.toggle("focused", isClassSection);

      const focusedOpIdx = clampIndex(snapshot.focusIndex, OPERATION_ORDER.length);
      for (let i = 0; i < OPERATION_ORDER.length; i += 1) {
        const opId = OPERATION_ORDER[i];
        if (!opId) continue;
        const btn = this.barracksOpCards.get(opId);
        if (!btn) continue;
        const spec = OPERATION_SPECS[opId];
        const isSelected = opId === snapshot.operationId;
        const isFocused = isOpSection && i === focusedOpIdx;
        btn.classList.toggle("selected", isSelected);
        btn.style.borderColor = isSelected ? spec.accentHex : "";
        btn.classList.toggle("tc-focus-ring", isFocused);
      }

      const focusedClassIdx = clampIndex(snapshot.focusIndex, CLASS_ORDER.length);
      for (let i = 0; i < CLASS_ORDER.length; i += 1) {
        const classId = CLASS_ORDER[i];
        if (!classId) continue;
        const btn = this.barracksClassCards.get(classId);
        if (!btn) continue;
        const spec = CLASS_SPECS[classId];
        const isSelected = classId === snapshot.classId;
        const isFocused = isClassSection && i === focusedClassIdx;
        btn.classList.toggle("selected", isSelected);
        btn.style.borderColor = isSelected ? spec.accentHex : "";
        btn.classList.toggle("tc-focus-ring", isFocused);
      }

      if (this.barracksDeployBtnEl) {
        this.barracksDeployBtnEl.classList.toggle("selected", isDeploySection);
        this.barracksDeployBtnEl.classList.toggle("tc-focus-ring", isDeploySection);
      }
    }

    if (this.barracksHintsEl && this.lastBarracksHintMode !== snapshot.inputMode) {
      this.lastBarracksHintMode = snapshot.inputMode;
      const doc = this.barracksHintsEl.ownerDocument;
      this.barracksHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.barracksHintsEl,
          [
            { glyph: "LS" },
            " / ",
            { glyph: "DPAD" },
            " Navigate   •   ",
            { glyph: "A" },
            " Select / Deploy   •   ",
            { glyph: "B" },
            " Close Terminal",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.barracksHintsEl, [
          { key: "W A S D" },
          " / ",
          { key: "Arrows" },
          " Navigate   •   ",
          { key: "Enter" },
          " / ",
          { key: "Click" },
          " Select / Deploy   •   ",
          { key: "Esc" },
          " Close Terminal",
        ]);
      }
    }
  }

  private updateLockerOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (
      snapshot.classId !== this.lastLockerClassId ||
      snapshot.focusIndex !== this.lastLockerFocusIndex
    ) {
      this.lastLockerClassId = snapshot.classId;
      this.lastLockerFocusIndex = snapshot.focusIndex;

      const focusedIdx = clampIndex(snapshot.focusIndex, CLASS_ORDER.length);
      for (let i = 0; i < CLASS_ORDER.length; i += 1) {
        const classId = CLASS_ORDER[i];
        if (!classId) continue;
        const btn = this.lockerClassCards.get(classId);
        const equipped = this.lockerEquippedPills.get(classId);
        const spec = CLASS_SPECS[classId];
        const isSelected = classId === snapshot.classId;
        const isFocused = i === focusedIdx;
        if (btn) {
          btn.classList.toggle("selected", isSelected);
          btn.style.borderColor = isSelected ? spec.accentHex : "";
          btn.classList.toggle("tc-focus-ring", isFocused);
        }
        equipped?.classList.toggle("visible", isSelected);
      }
    }

    if (this.lockerHintsEl && this.lastLockerHintMode !== snapshot.inputMode) {
      this.lastLockerHintMode = snapshot.inputMode;
      const doc = this.lockerHintsEl.ownerDocument;
      this.lockerHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.lockerHintsEl,
          [
            { glyph: "LS" },
            " / ",
            { glyph: "DPAD" },
            " Pick Class   •   ",
            { glyph: "A" },
            " Equip & Close   •   ",
            { glyph: "B" },
            " Back to Outpost",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.lockerHintsEl, [
          { key: "A / D" },
          " / ",
          { key: "Arrows" },
          " Pick Class   •   ",
          { key: "Enter" },
          " / ",
          { key: "Click" },
          " Equip & Close   •   ",
          { key: "Esc" },
          " Back to Outpost",
        ]);
      }
    }
  }

  private updatePlayingHud(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // Top-Left Score Strip
    const elapsedFloor = Math.floor(Math.max(0, snapshot.stats.elapsedSec));
    if (snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      if (this.scoreValEl) this.scoreValEl.textContent = String(snapshot.score);
    }
    if (snapshot.stats.kills !== this.lastKills) {
      this.lastKills = snapshot.stats.kills;
      if (this.killsValEl) this.killsValEl.textContent = String(snapshot.stats.kills);
    }
    if (snapshot.activeHordeCount !== this.lastHorde) {
      this.lastHorde = snapshot.activeHordeCount;
      if (this.hordeValEl) this.hordeValEl.textContent = String(snapshot.activeHordeCount);
    }
    if (elapsedFloor !== this.lastElapsedFloor) {
      this.lastElapsedFloor = elapsedFloor;
      if (this.timeValEl) this.timeValEl.textContent = formatMissionTime(elapsedFloor);
    }

    // Spare Parts Badge
    const safeParts = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.spareParts) ? snapshot.spareParts : 0),
    );
    if (safeParts !== this.lastSpareParts) {
      this.lastSpareParts = safeParts;
      if (this.sparePartsValEl) {
        this.sparePartsValEl.textContent = `SPARE PARTS: ${String(safeParts)}`;
      }
      this.sparePartsBadgeEl?.classList.toggle("empty", safeParts <= 0);
    }

    // Top-Center Objective & Stage (decoupled from compass bearing so mouse look never rewrites text)
    if (snapshot.stage !== this.lastStage) {
      this.lastStage = snapshot.stage;
      if (this.stageTagEl) {
        this.stageTagEl.textContent = getStageTagText(snapshot.stage);
      }
    }
    if (snapshot.objectiveTitle !== this.lastObjTitle) {
      this.lastObjTitle = snapshot.objectiveTitle;
      if (this.objTitleEl) {
        this.objTitleEl.textContent = snapshot.objectiveTitle;
      }
    }
    if (snapshot.objectiveDetail !== this.lastObjDetail) {
      this.lastObjDetail = snapshot.objectiveDetail;
      if (this.objDetailEl) {
        this.objDetailEl.textContent = snapshot.objectiveDetail;
      }
    }

    // Compass Chip (updates independently during camera turns and movement; quantized to 2 deg steps)
    const safeBearing = Number.isFinite(snapshot.objectiveBearingDeg)
      ? snapshot.objectiveBearingDeg
      : 0;
    const quantizedBearing = Math.round(safeBearing / 2) * 2 || 0;
    if (quantizedBearing !== this.lastCompassBearing) {
      this.lastCompassBearing = quantizedBearing;
      if (this.compassArrowEl) {
        this.compassArrowEl.style.transform = `rotate(${String(quantizedBearing)}deg)`;
      }
    }
    const bearingLabel = formatBearingLabel(snapshot.objectiveBearingDeg);
    if (
      snapshot.objectiveDistanceM !== this.lastCompassDist ||
      bearingLabel !== this.lastCompassLabel
    ) {
      this.lastCompassDist = snapshot.objectiveDistanceM;
      this.lastCompassLabel = bearingLabel;
      if (this.compassDistEl) {
        this.compassDistEl.textContent = `${String(snapshot.objectiveDistanceM)}m ${bearingLabel}`;
      }
    }

    // Blast Gate Pull Progress
    const gatePct = Math.round(Math.max(0, Math.min(1, snapshot.blastGatePullRatio)) * 100);
    const showGateBar = !snapshot.blastGateOpen && gatePct > 0;
    if (showGateBar !== this.lastGateVisible || (showGateBar && gatePct !== this.lastGatePct)) {
      this.lastGateVisible = showGateBar;
      this.lastGatePct = showGateBar ? gatePct : 0;
      if (this.gateProgressEl) {
        this.gateProgressEl.classList.toggle("visible", showGateBar);
      }
      if (showGateBar) {
        if (this.gatePctEl) this.gatePctEl.textContent = `${String(gatePct)}%`;
        if (this.gateFillEl) {
          this.gateFillEl.style.transform = `scaleX(${(gatePct / 100).toFixed(2)})`;
        }
      }
    }

    // Slob Boss Health Bar
    if (
      snapshot.bossVisible !== this.lastBossVisible ||
      (snapshot.bossVisible &&
        (snapshot.bossHp !== this.lastBossHp || snapshot.bossMaxHp !== this.lastBossMaxHp))
    ) {
      this.lastBossVisible = snapshot.bossVisible;
      this.lastBossHp = snapshot.bossHp;
      this.lastBossMaxHp = snapshot.bossMaxHp;
      this.bossBarEl?.classList.toggle("visible", snapshot.bossVisible);
      if (snapshot.bossVisible) {
        const ratio =
          snapshot.bossMaxHp > 0
            ? Math.max(0, Math.min(1, snapshot.bossHp / snapshot.bossMaxHp))
            : 0;
        if (this.bossHpEl) {
          this.bossHpEl.textContent = `${String(snapshot.bossHp)} / ${String(snapshot.bossMaxHp)}`;
        }
        if (this.bossFillEl) {
          this.bossFillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
      }
    }

    // Slob Boss Attack Telegraph Warning Banner
    if (snapshot.bossTelegraph !== this.lastBossTelegraph) {
      this.lastBossTelegraph = snapshot.bossTelegraph;
      const showTelegraph = snapshot.bossTelegraph !== "none";
      if (this.bossTelegraphEl) {
        this.bossTelegraphEl.classList.toggle("visible", showTelegraph);
        this.bossTelegraphEl.dataset["telegraphKind"] = snapshot.bossTelegraph;
        this.bossTelegraphEl.textContent = getBossTelegraphText(snapshot.bossTelegraph);
      }
    }

    // Extraction Holdout Bar (decoupled so progress ticks never rewrite title/status DOM)
    const showExtract = snapshot.stage === "extraction";
    if (showExtract !== this.lastExtractVisible) {
      this.lastExtractVisible = showExtract;
      this.extractBarEl?.classList.toggle("visible", showExtract);
    }
    if (showExtract) {
      const extRemainCeil = Math.ceil(Math.max(0, snapshot.extractionRemainingSec));
      if (extRemainCeil !== this.lastExtractRemainCeil) {
        this.lastExtractRemainCeil = extRemainCeil;
        if (this.extractTitleEl) {
          this.extractTitleEl.textContent = `EXTRACTION CHOPPER • ${String(extRemainCeil)}s`;
        }
      }
      if (snapshot.extractionInside !== this.lastExtractInside) {
        this.lastExtractInside = snapshot.extractionInside;
        if (this.extractStatusEl) {
          this.extractStatusEl.textContent = snapshot.extractionInside
            ? "HOLDING HELIPAD"
            : "ENTER HELIPAD RING!";
          this.extractStatusEl.classList.toggle("inside", snapshot.extractionInside);
        }
      }
      const extProgressPct =
        snapshot.extractionTotalSec > 0
          ? Math.round(
              Math.max(
                0,
                Math.min(
                  1,
                  (snapshot.extractionTotalSec - snapshot.extractionRemainingSec) /
                    snapshot.extractionTotalSec,
                ),
              ) * 100,
            )
          : 0;
      if (extProgressPct !== this.lastExtractPct) {
        this.lastExtractPct = extProgressPct;
        if (this.extractFillEl) {
          this.extractFillEl.style.transform = `scaleX(${(extProgressPct / 100).toFixed(2)})`;
        }
      }
    }

    this.updateLiveHudCommon(snapshot, useXbox);
  }

  private updateLiveHudCommon(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // Damage & Sludge Vignettes (hidden via display:none when opacity === 0)
    const dmgBucket = Math.min(20, Math.round(Math.max(0, snapshot.damageFlashSec) * 60));
    if (dmgBucket !== this.lastDamageBucket) {
      const firstWrite = this.lastDamageBucket < 0;
      const prevVisible = this.lastDamageBucket > 0;
      const nextVisible = dmgBucket > 0;
      this.lastDamageBucket = dmgBucket;
      if (this.damageVignetteEl) {
        const opacity = Math.min(1, dmgBucket / 20);
        this.damageVignetteEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.damageVignetteEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    const sludgeBucket = Math.min(10, Math.round(Math.max(0, snapshot.sludgeContamination) / 10));
    if (sludgeBucket !== this.lastSludgeBucket) {
      const firstWrite = this.lastSludgeBucket < 0;
      const prevVisible = this.lastSludgeBucket > 0;
      const nextVisible = sludgeBucket > 0;
      this.lastSludgeBucket = sludgeBucket;
      if (this.sludgeVignetteEl) {
        const opacity = (sludgeBucket / 10) * 0.75;
        this.sludgeVignetteEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.sludgeVignetteEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    // Screen-Edge Blood Spatter (opacity decoupled from SVG cluster class toggles to eliminate fade churn)
    const rawBlood = snapshot.screenBloodIntensity ?? 0;
    const safeBlood = Number.isFinite(rawBlood) ? Math.max(0, Math.min(1, rawBlood)) : 0;
    const bloodBucket = snapshot.isPaused ? 0 : Math.min(25, Math.round(safeBlood * 25));
    const rawSeed = snapshot.screenBloodSeed ?? 0;
    const bloodSeed = Number.isFinite(rawSeed) ? Math.max(0, Math.floor(rawSeed)) : 0;
    if (bloodBucket !== this.lastBloodBucket) {
      const firstWrite = this.lastBloodBucket < 0;
      const prevVisible = this.lastBloodBucket > 0;
      const nextVisible = bloodBucket > 0;
      this.lastBloodBucket = bloodBucket;
      if (this.bloodSpatterEl) {
        const opacity = Math.min(0.92, (bloodBucket / 25) * 0.92);
        this.bloodSpatterEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.bloodSpatterEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    const activeBloodCount =
      bloodBucket <= 0
        ? 0
        : bloodBucket >= 19
          ? 4
          : bloodBucket >= 13
            ? 3
            : bloodBucket >= 7
              ? 2
              : 1;
    if (
      activeBloodCount !== this.lastBloodActiveCount ||
      (activeBloodCount > 0 && bloodSeed !== this.lastBloodSeed)
    ) {
      this.lastBloodActiveCount = activeBloodCount;
      if (activeBloodCount > 0 && bloodSeed !== this.lastBloodSeed) {
        this.lastBloodSeed = bloodSeed;
        if (this.bloodSpatterEl) {
          this.bloodSpatterEl.dataset["bloodSeed"] = String(bloodSeed);
        }
      }
      const clusterCount = this.bloodClusterEls.length;
      if (clusterCount > 0) {
        const baseIdx = Math.max(0, this.lastBloodSeed) % clusterCount;
        for (let i = 0; i < clusterCount; i += 1) {
          const offset = (i - baseIdx + clusterCount) % clusterCount;
          this.bloodClusterEls[i]?.classList.toggle("active", offset < activeBloodCount);
        }
      }
    }

    // Radio / Toast Banner (cleanly cleared when null)
    const hasRadio = snapshot.radio !== null;
    const radioSpeaker = snapshot.radio ? snapshot.radio.speaker : "";
    const radioText = snapshot.radio ? snapshot.radio.text : "";
    if (
      hasRadio !== this.lastRadioPresent ||
      radioSpeaker !== this.lastRadioSpeaker ||
      radioText !== this.lastRadioText
    ) {
      this.lastRadioPresent = hasRadio;
      this.lastRadioSpeaker = radioSpeaker;
      this.lastRadioText = radioText;
      if (this.radioBannerEl) {
        this.radioBannerEl.classList.toggle("visible", hasRadio);
      }
      if (this.radioSpeakerEl) this.radioSpeakerEl.textContent = radioSpeaker;
      if (this.radioTextEl) this.radioTextEl.textContent = radioText;
    }

    // Center Crosshair & Hitmarker
    const adsBucket = Math.round(Math.max(0, Math.min(1, snapshot.adsBlend)) * 10);
    if (
      snapshot.inVehicle !== this.lastChInVehicle ||
      (!snapshot.inVehicle && snapshot.activeWeapon !== this.lastChWeapon) ||
      adsBucket !== this.lastChAdsBucket
    ) {
      this.lastChInVehicle = snapshot.inVehicle;
      this.lastChWeapon = snapshot.activeWeapon;
      this.lastChAdsBucket = adsBucket;
      if (this.crosshairEl) {
        const baseScale = snapshot.inVehicle
          ? 1.15
          : snapshot.activeWeapon === "holo-shotgun"
            ? 1.25
            : snapshot.activeWeapon === "flamethrower"
              ? 1.35
              : 1;
        const scale = Math.max(0.55, baseScale * (1 - (adsBucket / 10) * 0.42));
        this.crosshairEl.style.transform = `scale(${scale.toFixed(2)})`;
        this.crosshairEl.classList.toggle("ads", !snapshot.inVehicle && adsBucket >= 4);
        this.crosshairEl.classList.toggle("vehicle", snapshot.inVehicle);
      }
    }

    const hitVisible = snapshot.hitMarkerSec > 0;
    const hitState: 0 | 1 | 2 = hitVisible ? (snapshot.hitMarkerCrit ? 2 : 1) : 0;
    if (hitState !== this.lastHitState) {
      this.lastHitState = hitState;
      if (this.hitmarkerEl) {
        this.hitmarkerEl.classList.toggle("visible", hitState !== 0);
        this.hitmarkerEl.classList.toggle("crit", hitState === 2);
        this.hitmarkerEl.style.color = hitState === 2 ? "#FF2E88" : "#FFFFFF";
      }
    }

    // Context Prompt Pill
    const promptKind = snapshot.prompt ? snapshot.prompt.kind : null;
    const promptLabel = snapshot.prompt ? snapshot.prompt.label : "";
    if (
      promptKind !== this.lastPromptKind ||
      promptLabel !== this.lastPromptLabel ||
      (promptKind !== null && snapshot.inputMode !== this.lastPromptInputMode)
    ) {
      this.lastPromptKind = promptKind;
      this.lastPromptLabel = promptLabel;
      this.lastPromptInputMode = snapshot.inputMode;
      if (this.promptPillEl) {
        this.promptPillEl.classList.toggle("visible", snapshot.prompt !== null);
        this.promptPillEl.textContent = "";
        if (snapshot.prompt) {
          const binding = getPromptBinding(snapshot.prompt.kind);
          this.promptPillEl.classList.toggle("winch", binding.variant === "winch");
          this.promptPillEl.classList.toggle("hub", binding.variant === "hub");
          this.promptPillEl.classList.toggle("fortification", binding.variant === "fortification");
          const doc = this.promptPillEl.ownerDocument;
          appendBindingBadge(doc, this.promptPillEl, useXbox, binding.glyph, binding.keyLabel, 20);
          const lbl = doc.createElement("span");
          lbl.textContent = snapshot.prompt.label;
          this.promptPillEl.appendChild(lbl);
        } else {
          this.promptPillEl.classList.toggle("winch", false);
          this.promptPillEl.classList.toggle("hub", false);
          this.promptPillEl.classList.toggle("fortification", false);
        }
      }
    }

    // Bottom-Left Vitals & On-Foot / Vehicle Telemetry
    this.updateVitalsAndVehicle(snapshot, useXbox);

    // Bottom-Right Weapons / Roof Turret
    this.updateWeaponsPanel(snapshot, useXbox);
  }

  private updateVitalsAndVehicle(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // Class accent, tag & tactical skill name
    if (snapshot.classId !== this.lastVitalsClassId) {
      this.lastVitalsClassId = snapshot.classId;
      const classSpec = CLASS_SPECS[snapshot.classId];
      if (this.vitalsCardEl) {
        this.vitalsCardEl.style.borderLeftColor = classSpec.accentHex;
      }
      if (this.classTagEl) {
        this.classTagEl.textContent = `${classSpec.mercName} • ${classSpec.name}`;
        this.classTagEl.style.color = classSpec.accentHex;
      }
      if (this.skillNameEl) {
        this.skillNameEl.textContent = classSpec.skillName;
      }
    }

    // HP readout & fill bar
    if (snapshot.hp !== this.lastVitalsHp || snapshot.maxHp !== this.lastVitalsMaxHp) {
      this.lastVitalsHp = snapshot.hp;
      this.lastVitalsMaxHp = snapshot.maxHp;
      const hpRatio =
        snapshot.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.hp / snapshot.maxHp)) : 0;
      const hpTier: "high" | "mid" | "low" =
        hpRatio <= 0.3 ? "low" : hpRatio <= 0.6 ? "mid" : "high";
      if (this.hpReadoutEl) {
        this.hpReadoutEl.textContent = `${String(snapshot.hp)} / ${String(snapshot.maxHp)}`;
      }
      if (this.hpFillEl) {
        this.hpFillEl.style.transform = `scaleX(${hpRatio.toFixed(3)})`;
      }
      if (hpTier !== this.lastVitalsHpTier) {
        this.lastVitalsHpTier = hpTier;
        if (this.hpReadoutEl) {
          this.hpReadoutEl.classList.toggle("mid", hpTier === "mid");
          this.hpReadoutEl.classList.toggle("low", hpTier === "low");
        }
        if (this.hpFillEl) {
          this.hpFillEl.classList.toggle("mid", hpTier === "mid");
          this.hpFillEl.classList.toggle("low", hpTier === "low");
        }
      }
    }

    // Sludge contamination meter
    if (snapshot.sludgeContamination !== this.lastVitalsSludge) {
      this.lastVitalsSludge = snapshot.sludgeContamination;
      const showSludge = snapshot.sludgeContamination > 0;
      if (showSludge !== this.lastVitalsSludgeVisible) {
        this.lastVitalsSludgeVisible = showSludge;
        this.sludgeRowEl?.classList.toggle("visible", showSludge);
      }
      if (showSludge) {
        if (this.sludgeValEl) {
          this.sludgeValEl.textContent = `${String(snapshot.sludgeContamination)}%`;
        }
        if (this.sludgeFillEl) {
          const sRatio = Math.max(0, Math.min(1, snapshot.sludgeContamination / 100));
          this.sludgeFillEl.style.transform = `scaleX(${sRatio.toFixed(2)})`;
        }
      }
    }

    // On-foot strip visibility
    if (snapshot.inVehicle !== this.lastVitalsInVehicle) {
      this.lastVitalsInVehicle = snapshot.inVehicle;
      this.onFootRowEl?.classList.toggle("hidden", snapshot.inVehicle);
    }

    // Input binding icons for skill & grenades
    if (this.lastVitalsIconMode !== snapshot.inputMode) {
      this.lastVitalsIconMode = snapshot.inputMode;
      if (this.skillIconSlotEl) {
        const doc = this.skillIconSlotEl.ownerDocument;
        this.skillIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.skillIconSlotEl, useXbox, "RB", "F", 18);
      }
      if (this.grenadeIconSlotEl) {
        const doc = this.grenadeIconSlotEl.ownerDocument;
        this.grenadeIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.grenadeIconSlotEl, useXbox, "LB", "G", 18);
      }
    }

    // Skill status / cooldown
    const skillMode: 0 | 1 | 2 =
      snapshot.skillActiveSec > 0 ? 2 : snapshot.skillCooldownSec > 0 ? 1 : 0;
    const skillSec =
      skillMode === 2
        ? Math.ceil(snapshot.skillActiveSec)
        : skillMode === 1
          ? Math.ceil(snapshot.skillCooldownSec)
          : 0;
    if (skillMode !== this.lastVitalsSkillMode || skillSec !== this.lastVitalsSkillSec) {
      const modeChanged = skillMode !== this.lastVitalsSkillMode;
      this.lastVitalsSkillMode = skillMode;
      this.lastVitalsSkillSec = skillSec;
      if (modeChanged && this.skillPillEl) {
        this.skillPillEl.classList.toggle("active", skillMode === 2);
        this.skillPillEl.classList.toggle("cooldown", skillMode === 1);
      }
      if (this.skillStatusEl) {
        this.skillStatusEl.textContent =
          skillMode === 2
            ? `ACTIVE ${String(skillSec)}s`
            : skillMode === 1
              ? `COOLDOWN ${String(skillSec)}s`
              : "READY";
      }
    }

    // Grenades
    if (snapshot.grenades !== this.lastVitalsGrenades) {
      this.lastVitalsGrenades = snapshot.grenades;
      this.grenadePillEl?.classList.toggle("empty", snapshot.grenades <= 0);
      if (this.grenadeCountEl) {
        this.grenadeCountEl.textContent = `FRAG ×${String(snapshot.grenades)}`;
      }
    }

    // Maverick auto-recovery badge
    const disabledCeil = Math.ceil(Math.max(0, snapshot.vehicleDisabledSec));
    const showRecover = !snapshot.inVehicle && disabledCeil > 0;
    if (
      showRecover !== this.lastVitalsRecoverVisible ||
      (showRecover && disabledCeil !== this.lastVitalsDisabledCeil)
    ) {
      this.lastVitalsRecoverVisible = showRecover;
      this.lastVitalsDisabledCeil = disabledCeil;
      if (this.vehicleRecoverBadgeEl) {
        this.vehicleRecoverBadgeEl.classList.toggle("visible", showRecover);
        if (showRecover) {
          this.vehicleRecoverBadgeEl.textContent = `MAVERICK AUTO-RECOVERING: ${String(disabledCeil)}s`;
        }
      }
    }

    // Maverick 4x4 Vehicle Telemetry (decoupled per-field updates so speed ticks never recreate DOM nodes)
    if (snapshot.inVehicle !== this.lastVehVisible) {
      this.lastVehVisible = snapshot.inVehicle;
      this.vehicleHudEl?.classList.toggle("visible", snapshot.inVehicle);
    }

    if (!snapshot.inVehicle) {
      return;
    }

    if (snapshot.vehicleSpeedKph !== this.lastVehSpeedKph) {
      this.lastVehSpeedKph = snapshot.vehicleSpeedKph;
      if (this.vehicleSpeedEl) {
        this.vehicleSpeedEl.textContent = `${String(snapshot.vehicleSpeedKph)} KPH`;
      }
    }

    if (
      snapshot.vehicleArmor !== this.lastVehArmor ||
      snapshot.vehicleMaxArmor !== this.lastVehMaxArmor
    ) {
      this.lastVehArmor = snapshot.vehicleArmor;
      this.lastVehMaxArmor = snapshot.vehicleMaxArmor;
      const armorRatio =
        snapshot.vehicleMaxArmor > 0
          ? Math.max(0, Math.min(1, snapshot.vehicleArmor / snapshot.vehicleMaxArmor))
          : 0;
      if (this.vehicleArmorValEl) {
        this.vehicleArmorValEl.textContent = `${String(snapshot.vehicleArmor)}/${String(snapshot.vehicleMaxArmor)}`;
      }
      if (this.vehicleArmorFillEl) {
        this.vehicleArmorFillEl.style.transform = `scaleX(${armorRatio.toFixed(3)})`;
      }
    }

    if (
      snapshot.vehicleFuel !== this.lastVehFuel ||
      snapshot.vehicleMaxFuel !== this.lastVehMaxFuel
    ) {
      this.lastVehFuel = snapshot.vehicleFuel;
      this.lastVehMaxFuel = snapshot.vehicleMaxFuel;
      const fuelRatio =
        snapshot.vehicleMaxFuel > 0
          ? Math.max(0, Math.min(1, snapshot.vehicleFuel / snapshot.vehicleMaxFuel))
          : 0;
      if (this.vehicleFuelValEl) {
        this.vehicleFuelValEl.textContent = `${String(snapshot.vehicleFuel)}%`;
      }
      if (this.vehicleFuelFillEl) {
        this.vehicleFuelFillEl.style.transform = `scaleX(${fuelRatio.toFixed(3)})`;
      }
    }

    if (snapshot.vehicleInMud !== this.lastVehInMud) {
      this.lastVehInMud = snapshot.vehicleInMud;
      this.mudBadgeEl?.classList.toggle("visible", snapshot.vehicleInMud);
    }

    if (this.lastVehIconMode !== snapshot.inputMode) {
      this.lastVehIconMode = snapshot.inputMode;
      if (this.winchIconSlotEl) {
        const doc = this.winchIconSlotEl.ownerDocument;
        this.winchIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.winchIconSlotEl, useXbox, "LT", "RMB", 16);
      }
      if (this.empIconSlotEl) {
        const doc = this.empIconSlotEl.ownerDocument;
        this.empIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.empIconSlotEl, useXbox, "RB", "F", 16);
      }
    }

    const winchState: 0 | 1 | 2 = snapshot.vehicleWinchActive
      ? 2
      : snapshot.vehicleWinchAvailable
        ? 1
        : 0;
    if (winchState !== this.lastVehWinchState) {
      this.lastVehWinchState = winchState;
      if (this.winchPillEl) {
        this.winchPillEl.classList.toggle("active", winchState === 2);
        this.winchPillEl.classList.toggle("ready", winchState === 1);
      }
      if (this.winchLabelEl) {
        this.winchLabelEl.textContent =
          winchState === 2 ? "WINCHING" : winchState === 1 ? "WINCH READY" : "NO ANCHOR";
      }
    }

    const empCeil = Math.ceil(Math.max(0, snapshot.vehicleEmpCooldownSec));
    if (empCeil !== this.lastVehEmpCeil) {
      this.lastVehEmpCeil = empCeil;
      if (this.empPillEl) {
        this.empPillEl.classList.toggle("ready", empCeil <= 0);
      }
      if (this.empLabelEl) {
        this.empLabelEl.textContent = empCeil <= 0 ? "EMP READY" : `EMP ${String(empCeil)}s`;
      }
    }
  }

  private updateWeaponsPanel(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (snapshot.inVehicle !== this.lastWepInVehicle) {
      this.lastWepInVehicle = snapshot.inVehicle;
      this.onFootWeaponsEl?.classList.toggle("hidden", snapshot.inVehicle);
      this.turretPanelEl?.classList.toggle("visible", snapshot.inVehicle);
    }

    if (!snapshot.inVehicle) {
      // Active weapon name & slot highlights
      if (snapshot.activeWeapon !== this.lastWepActive) {
        this.lastWepActive = snapshot.activeWeapon;
        const spec = WEAPON_SPECS[snapshot.activeWeapon];
        if (this.weaponNameEl) {
          this.weaponNameEl.textContent = spec.name;
        }
        for (const [id, slotEl] of this.weaponSlotEls) {
          slotEl.classList.toggle("active", id === snapshot.activeWeapon);
        }
      }

      // Magazine count & low-ammo indicator
      if (snapshot.mag !== this.lastWepMag || snapshot.magSize !== this.lastWepMagSize) {
        this.lastWepMag = snapshot.mag;
        this.lastWepMagSize = snapshot.magSize;
        if (this.ammoMagEl) {
          this.ammoMagEl.textContent = String(snapshot.mag);
          const lowAmmo =
            snapshot.magSize > 0 && snapshot.mag <= Math.ceil(snapshot.magSize * 0.25);
          this.ammoMagEl.classList.toggle("low", lowAmmo);
        }
      }

      // Reserve ammo count
      if (snapshot.reserve !== this.lastWepReserve) {
        this.lastWepReserve = snapshot.reserve;
        if (this.ammoResEl) {
          this.ammoResEl.textContent = String(snapshot.reserve);
        }
      }

      // Reload progress bar
      const reloadPct = Math.round(Math.max(0, Math.min(1, snapshot.reloadingRatio)) * 100);
      const reloading = reloadPct > 0;
      if (reloading !== this.lastWepReloading) {
        this.lastWepReloading = reloading;
        this.reloadWrapEl?.classList.toggle("visible", reloading);
      }
      if (reloadPct !== this.lastWepReloadPct) {
        this.lastWepReloadPct = reloadPct;
        if (reloading && this.reloadFillEl) {
          this.reloadFillEl.style.transform = `scaleX(${(reloadPct / 100).toFixed(2)})`;
        }
      }
    }

    if (this.lastWeaponsHintMode !== snapshot.inputMode) {
      this.lastWeaponsHintMode = snapshot.inputMode;
      if (this.meleeHintEl) {
        const doc = this.meleeHintEl.ownerDocument;
        this.meleeHintEl.textContent = "";

        const meleeGroup = doc.createElement("span");
        meleeGroup.className = "tc-hint-inline";
        appendBindingBadge(doc, meleeGroup, useXbox, "B", "B", 16);
        const meleeLbl = doc.createElement("span");
        meleeLbl.textContent = '"WONDERBOY" BAT';
        meleeGroup.appendChild(meleeLbl);

        const swapGroup = doc.createElement("span");
        swapGroup.className = "tc-hint-inline";
        appendBindingBadge(doc, swapGroup, useXbox, "Y", "Q", 16);
        const swapLbl = doc.createElement("span");
        swapLbl.textContent = "SWAP";
        swapGroup.appendChild(swapLbl);

        this.meleeHintEl.appendChild(meleeGroup);
        this.meleeHintEl.appendChild(swapGroup);
      }

      if (this.turretHintsEl) {
        const doc = this.turretHintsEl.ownerDocument;
        this.turretHintsEl.textContent = "";
        const items: readonly {
          readonly g: XboxGlyphId;
          readonly k: string;
          readonly label: string;
        }[] = [
          { g: "RT", k: "LMB", label: "Fire HMG" },
          { g: "LT", k: "RMB", label: "Winch" },
          { g: "RB", k: "F", label: "EMP" },
          { g: "X", k: "R", label: "Exit" },
        ];
        for (const item of items) {
          const grp = doc.createElement("span");
          grp.className = "tc-hint-inline";
          appendBindingBadge(doc, grp, useXbox, item.g, item.k, 16);
          const lbl = doc.createElement("span");
          lbl.textContent = item.label;
          grp.appendChild(lbl);
          this.turretHintsEl.appendChild(grp);
        }
      }
    }
  }

  private updatePauseOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (
      snapshot.mode !== this.lastPauseMode ||
      snapshot.operationId !== this.lastPauseOpId ||
      snapshot.classId !== this.lastPauseClassId ||
      snapshot.stage !== this.lastPauseStage
    ) {
      this.lastPauseMode = snapshot.mode;
      this.lastPauseOpId = snapshot.operationId;
      this.lastPauseClassId = snapshot.classId;
      this.lastPauseStage = snapshot.stage;
      const spec = CLASS_SPECS[snapshot.classId];
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      if (this.pauseTitleEl) {
        this.pauseTitleEl.textContent =
          snapshot.mode === "hub" ? "OUTPOST PAUSED" : "MISSION PAUSED";
      }
      if (this.pauseSubEl) {
        this.pauseSubEl.textContent =
          snapshot.mode === "hub"
            ? `OUTPOST HUB • LEON'S RIDGE • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()})`
            : `${opSpec.code}: ${opSpec.name} • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()}) • ${getStageTagText(snapshot.stage)}`;
      }
    }

    if (snapshot.inputMode !== this.lastPauseInputMode) {
      this.lastPauseInputMode = snapshot.inputMode;
      this.renderPauseGuide(useXbox);
    }

    if (this.lastPauseFocus !== snapshot.focusIndex) {
      this.lastPauseFocus = snapshot.focusIndex;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        const focused = i === snapshot.focusIndex;
        this.pauseButtons[i]?.classList.toggle("selected", focused);
        this.pauseButtons[i]?.classList.toggle("tc-focus-ring", focused);
      }
    }
  }

  private renderPauseGuide(useXbox: boolean): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) {
      return;
    }
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXbox ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    const renderSection = (
      heading: string,
      rows: readonly PauseControlRow[],
      isVehicle: boolean,
    ) => {
      const subHead = doc.createElement("div");
      subHead.className = isVehicle ? "tc-ctrl-subhead vehicle" : "tc-ctrl-subhead";
      subHead.textContent = heading;
      this.pauseCtrlListEl?.appendChild(subHead);

      for (const row of rows) {
        const rowEl = doc.createElement("div");
        rowEl.className = "tc-ctrl-row";

        const actionEl = doc.createElement("span");
        actionEl.className = "tc-ctrl-action";
        actionEl.textContent = row.action;
        rowEl.appendChild(actionEl);

        const dotsEl = doc.createElement("span");
        dotsEl.className = "tc-ctrl-dots";
        rowEl.appendChild(dotsEl);

        const keysEl = doc.createElement("span");
        keysEl.className = "tc-ctrl-keys";
        if (useXbox) {
          appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 18 });
        } else {
          for (let i = 0; i < row.keyboardKeys.length; i += 1) {
            if (i > 0) {
              const sep = doc.createElement("span");
              sep.textContent = "/";
              keysEl.appendChild(sep);
            }
            const k = row.keyboardKeys[i];
            if (k) {
              keysEl.appendChild(createKeycap(doc, k));
            }
          }
        }
        rowEl.appendChild(keysEl);
        this.pauseCtrlListEl?.appendChild(rowEl);
      }
    };

    renderSection("ON-FOOT COMMANDO", ON_FOOT_CONTROL_ROWS, false);
    renderSection("MAVERICK 4x4 VEHICLE", VEHICLE_CONTROL_ROWS, true);

    for (const tip of PAUSE_TIPS) {
      const item = doc.createElement("div");
      item.className = "tc-tip-item";
      item.style.borderLeftColor = tip.colorHex;

      const titleEl = doc.createElement("div");
      titleEl.className = "tc-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "tc-tip-body";
      if (useXbox) {
        appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 16, inline: true });
      } else {
        this.appendKeyboardHintParts(doc, bodyEl, tip.keyboardParts);
      }
      item.appendChild(bodyEl);
      this.pauseTipListEl.appendChild(item);
    }
  }

  private updateGameOverOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const elapsedFloor = Math.floor(Math.max(0, snapshot.stats.elapsedSec));
    const bestScore = Math.max(snapshot.progress.bestScore, snapshot.score);
    const damageRounded = Math.round(snapshot.stats.damageTaken);

    if (
      snapshot.mode !== this.lastGoMode ||
      snapshot.operationId !== this.lastGoOpId ||
      snapshot.classId !== this.lastGoClassId ||
      snapshot.rank !== this.lastGoRank ||
      snapshot.score !== this.lastGoScore ||
      bestScore !== this.lastGoBestScore ||
      snapshot.progress.bestScore !== this.lastGoProgressBestScore ||
      snapshot.stats.kills !== this.lastGoKills ||
      snapshot.stats.crits !== this.lastGoCrits ||
      snapshot.stats.roadkills !== this.lastGoRoadkills ||
      snapshot.stats.meleeKills !== this.lastGoMeleeKills ||
      elapsedFloor !== this.lastGoElapsedFloor ||
      damageRounded !== this.lastGoDamageTaken
    ) {
      this.lastGoMode = snapshot.mode;
      this.lastGoOpId = snapshot.operationId;
      this.lastGoClassId = snapshot.classId;
      this.lastGoRank = snapshot.rank;
      this.lastGoScore = snapshot.score;
      this.lastGoBestScore = bestScore;
      this.lastGoProgressBestScore = snapshot.progress.bestScore;
      this.lastGoKills = snapshot.stats.kills;
      this.lastGoCrits = snapshot.stats.crits;
      this.lastGoRoadkills = snapshot.stats.roadkills;
      this.lastGoMeleeKills = snapshot.stats.meleeKills;
      this.lastGoElapsedFloor = elapsedFloor;
      this.lastGoDamageTaken = damageRounded;

      const isVictory = snapshot.mode === "victory";
      const spec = CLASS_SPECS[snapshot.classId];
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      this.gameOverCardEl?.classList.toggle("defeat", !isVictory);
      if (this.gameOverTitleEl) {
        this.gameOverTitleEl.textContent = isVictory ? "MISSION COMPLETE" : "SQUAD OVERRUN";
      }
      if (this.gameOverSubEl) {
        this.gameOverSubEl.textContent = isVictory
          ? `${opSpec.code}: ${opSpec.name} • EXTRACTION SUCCESSFUL • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()})`
          : `${opSpec.code}: ${opSpec.name} • THE SLUDGE HORDE PREVAILED • REDEPLOY FROM OUTPOST`;
      }
      if (this.gameOverRankEl) {
        const rank: MissionRank = snapshot.rank;
        this.gameOverRankEl.textContent = rank;
        this.gameOverRankEl.className = `tc-rank-badge rank-${rank}`;
      }
      if (this.gameOverScoreEl) {
        this.gameOverScoreEl.textContent = `${String(snapshot.score)} PTS`;
      }
      if (this.gameOverBestEl) {
        this.gameOverBestEl.textContent = `BEST SCORE: ${String(bestScore)} PTS`;
      }
      const isNewBest = snapshot.score > 0 && snapshot.score >= snapshot.progress.bestScore;
      this.gameOverNewBestEl?.classList.toggle("visible", isNewBest);

      if (this.gameOverKillsEl) this.gameOverKillsEl.textContent = String(snapshot.stats.kills);
      if (this.gameOverCritsEl) this.gameOverCritsEl.textContent = String(snapshot.stats.crits);
      if (this.gameOverRoadkillsEl) {
        this.gameOverRoadkillsEl.textContent = String(snapshot.stats.roadkills);
      }
      if (this.gameOverMeleeEl) {
        this.gameOverMeleeEl.textContent = String(snapshot.stats.meleeKills);
      }
      if (this.gameOverTimeEl) {
        this.gameOverTimeEl.textContent = formatMissionTime(elapsedFloor);
      }
      if (this.gameOverDamageEl) {
        this.gameOverDamageEl.textContent = String(damageRounded);
      }
    }

    if (snapshot.focusIndex !== this.lastGoFocus) {
      this.lastGoFocus = snapshot.focusIndex;
      for (let i = 0; i < this.gameOverButtons.length; i += 1) {
        const focused = i === snapshot.focusIndex;
        this.gameOverButtons[i]?.classList.toggle("selected", focused);
        this.gameOverButtons[i]?.classList.toggle("tc-focus-ring", focused);
      }
    }

    if (this.gameOverHintsEl && this.lastGameOverHintMode !== snapshot.inputMode) {
      this.lastGameOverHintMode = snapshot.inputMode;
      const doc = this.gameOverHintsEl.ownerDocument;
      this.gameOverHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.gameOverHintsEl,
          [
            { glyph: "DPAD" },
            " / ",
            { glyph: "LS" },
            " Choose Option   •   ",
            { glyph: "A" },
            " Confirm   •   ",
            { glyph: "B" },
            " Outpost Hub",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.gameOverHintsEl, [
          { key: "A / D" },
          " Choose Option   •   ",
          { key: "Enter" },
          " / ",
          { key: "Click" },
          " Confirm   •   ",
          { key: "Esc" },
          " Outpost Hub",
        ]);
      }
    }
  }

  private appendKeyboardHintParts(
    doc: Document,
    parent: HTMLElement,
    parts: readonly TextOrKeyPart[],
  ): void {
    for (const part of parts) {
      if (typeof part === "string") {
        const span = doc.createElement("span");
        span.textContent = part;
        parent.appendChild(span);
      } else {
        parent.appendChild(createKeycap(doc, part.key, true));
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root?.remove();
    this.styleEl?.remove();
  }
}
