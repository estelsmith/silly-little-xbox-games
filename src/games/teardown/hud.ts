import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import { BLUEPRINT_MAP_SIZE, BlueprintMapRenderer } from "./blueprintMap.ts";
import { GAME_TITLE, TOOL_BY_ID, TOOLS } from "./constants.ts";
import { MISSIONS } from "./levels.ts";
import type { TeardownSimulation } from "./simulation.ts";
import type {
  ActiveOverlay,
  ActivePrompt,
  GameMode,
  HeistPhase,
  HudSnapshot,
  InputMode,
  MissionId,
  ToolId,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface HudActions {
  readonly onSelectMission: (missionId: MissionId) => void;
  readonly onToggleSandbox: () => void;
  readonly onToggleRelaxedTimer: () => void;
  readonly onStartMission: () => void;
  readonly onResume: () => void;
  readonly onCloseMap: () => void;
  readonly onSavePrepSnapshot: () => void;
  readonly onRetryFromPrep: () => void;
  readonly onRestartMission: () => void;
  readonly onNextMission: () => void;
  readonly onReturnToTitle: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onToggleMute?: () => void;
  readonly onSelectTool?: (toolId: ToolId) => void;
}

export interface HudMenuNavInput {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly confirm: boolean;
  readonly cancel: boolean;
  readonly altToggle: boolean;
}

interface ControlRowSpec {
  readonly action: string;
  readonly xbox: readonly InlineHintToken[];
  readonly keys: readonly string[];
}

interface HeistTipSpec {
  readonly title: string;
  readonly accent: string;
  readonly xbox: readonly InlineHintToken[];
  readonly keyboard: readonly (string | { readonly key: string })[];
}

const PAUSE_CONTROLS: readonly ControlRowSpec[] = [
  { action: "Move / Drive Steer", xbox: [{ glyph: "LS" }], keys: ["WASD"] },
  { action: "Look / Aim", xbox: [{ glyph: "RS" }], keys: ["Mouse"] },
  { action: "Use Tool / Gas", xbox: [{ glyph: "RT" }], keys: ["LMB"] },
  { action: "Grab Propane / Brake", xbox: [{ glyph: "LT" }], keys: ["RMB", "E"] },
  { action: "Jump / Handbrake", xbox: [{ glyph: "A" }], keys: ["Space"] },
  { action: "Crouch / Duck", xbox: [{ glyph: "B" }], keys: ["B"] },
  { action: "Steal / Drive / Escape", xbox: [{ glyph: "X" }], keys: ["X", "R"] },
  { action: "Blueprint Map", xbox: [{ glyph: "Y" }], keys: ["Q"] },
  {
    action: "Cycle 7 Tools",
    xbox: [{ glyph: "LB" }, " / ", { glyph: "RB" }],
    keys: ["Shift", "F", "Wheel"],
  },
  { action: "Quick-Equip Core 4", xbox: [{ glyph: "DPAD" }], keys: ["1-4"] },
  { action: "Pause / Resume", xbox: [{ glyph: "MENU" }], keys: ["Esc"] },
];

const PAUSE_TIPS: readonly HeistTipSpec[] = [
  {
    title: "ZERO-FRUSTRATION PREP SNAPSHOT",
    accent: "#F5C518",
    xbox: [
      "Your shortcuts, planks, and staged vehicles auto-save the instant the first alarm trips. Use ",
      { glyph: "A" },
      " on Retry From Prep to re-run the 60s dash without re-carving!",
    ],
    keyboard: [
      "Your shortcuts, planks, and staged vehicles auto-save the instant the first alarm trips. Hit ",
      { key: "Retry From Prep" },
      " to re-run the 60s dash without re-carving!",
    ],
  },
  {
    title: "PLANK BRIDGES & SPRAY TRAILS",
    accent: "#2EC4B6",
    xbox: [
      "Equip Plank Gun, pull ",
      { glyph: "RT" },
      " twice to span canals or balconies, and paint bright yellow arrows with Spray Can so you never lose your route!",
    ],
    keyboard: [
      "Equip Plank Gun, click ",
      { key: "LMB" },
      " twice to span canals or balconies, and paint bright yellow arrows with Spray Can so you never lose your route!",
    ],
  },
  {
    title: "MATCH THE TOOL TO THE WALL",
    accent: "#E63946",
    xbox: [
      "Sledge/Shotgun shred wood & brick; Blowtorch melts steel bars; Pipe Bombs, Propane (",
      { glyph: "LT" },
      "), & Dump Trucks breach heavy walls!",
    ],
    keyboard: [
      "Sledge/Shotgun shred wood & brick; Blowtorch melts steel bars; Pipe Bombs, Propane (",
      { key: "RMB" },
      "), & Dump Trucks breach heavy walls!",
    ],
  },
];

const TOOL_SVG_PATHS: Readonly<Record<ToolId, string>> = {
  sledgehammer: "M10 30 L24 16 L27 19 L13 33 Z M21 10 L32 21 L28 25 L17 14 Z",
  "spray-can": "M14 14 H26 V32 H14 Z M17 9 H23 V14 H17 Z M26 11 L32 8 M26 13 L33 13",
  shotgun: "M6 21 H26 L32 17 V22 L27 25 H17 L13 30 H9 L12 25 H6 Z",
  blowtorch: "M12 21 H22 V32 H12 Z M16 14 H26 V18 H16 Z M27 16 L34 13 L31 19 Z",
  "plank-gun": "M6 17 H34 V23 H6 Z M10 17 V23 M30 17 V23 M18 14 H22 V26 H18 Z",
  "pipe-bomb": "M12 16 H26 V28 H12 Z M26 19 C30 19 30 12 34 11 M16 16 V28 M22 16 V28",
  extinguisher: "M13 15 H23 V32 H13 Z M16 10 H24 V14 H16 Z M23 14 L30 19 L28 22 L23 18 Z",
};

const MISSION_ORDER: readonly MissionId[] = ["lee-chemicals", "west-point-marina", "villa-gordon"];

const LEGEND_ITEMS: readonly {
  readonly color: string;
  readonly shape: string;
  readonly label: string;
}[] = [
  { color: "#F5C518", shape: "diamond", label: "Required Target" },
  { color: "#F8FAFC", shape: "circle", label: "Optional Safe" },
  { color: "#E63946", shape: "dash", label: "Alarm Wire / Box" },
  { color: "#F59E0B", shape: "square", label: "Open Door / Breach" },
  { color: "#D4A373", shape: "line", label: "Placed Plank" },
  { color: "#F5D21B", shape: "dot", label: "Spray Paint Trail" },
  { color: "#2EC4B6", shape: "ring", label: "Escape Van Zone" },
  { color: "#F97316", shape: "circle", label: "Propane Tank" },
  { color: "#38BDF8", shape: "arrow", label: "Player Heading" },
];

export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  return `${clamped.toFixed(1)}s`;
}

export function formatScore(score: number): string {
  const clean = Math.max(0, Math.round(Number.isFinite(score) ? score : 0));
  return `$${clean.toLocaleString("en-US")}`;
}

export function formatStarString(stars: number): string {
  const clamped = Math.max(0, Math.min(3, Math.round(stars)));
  return "★".repeat(clamped) + "☆".repeat(3 - clamped);
}

export function formatToolAmmo(ammo: number | null, toolId: ToolId, sandbox: boolean): string {
  if (sandbox || ammo === null) {
    return "∞";
  }
  const clean = Math.max(0, Math.round(ammo));
  if (toolId === "blowtorch" || toolId === "extinguisher") {
    return `${String(clean)}%`;
  }
  return String(clean);
}

const HUD_STYLES = `
.td-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.td-hud-root * {
  box-sizing: border-box;
}
.td-panel {
  background: rgba(14, 18, 25, 0.88);
  border: 1.5px solid rgba(148, 163, 184, 0.28);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
}
.td-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 4px;
  background: #1e293b;
  border: 1.5px solid #94a3b8;
  color: #f8fafc;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 1.2;
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.55);
  white-space: nowrap;
}
.td-keycap.inline {
  padding: 1px 5px;
  font-size: 11px;
  margin: 0 2px;
}

/* ---- Alarm Vignette ---- */
.td-alarm-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(circle at center, rgba(230, 57, 70, 0) 54%, rgba(230, 57, 70, 0.52) 100%);
  box-shadow: inset 0 0 60px rgba(230, 57, 70, 0.45);
}

/* ---- Active Gameplay Layer ---- */
.td-active-hud {
  position: absolute;
  inset: 0;
  display: none;
  pointer-events: none;
}
.td-active-hud.visible {
  display: block;
}

/* Top-Left Mission & Objectives */
.td-top-left {
  position: absolute;
  top: 18px;
  left: 22px;
  width: 312px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.td-mission-card {
  padding: 10px 14px;
  border-left: 4px solid #f5c518;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.td-mission-card.alarm {
  border-left-color: #e63946;
  border-color: rgba(230, 57, 70, 0.65);
  background: rgba(34, 12, 16, 0.92);
}
.td-mission-card.sandbox {
  border-left-color: #2ec4b6;
}
.td-mission-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.td-mission-name {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #f8fafc;
}
.td-phase-badge {
  padding: 2px 8px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  background: rgba(245, 197, 24, 0.16);
  border: 1px solid rgba(245, 197, 24, 0.55);
  color: #fde047;
  white-space: nowrap;
}
.td-phase-badge.alarm {
  background: #e63946;
  border-color: #fca5a5;
  color: #ffffff;
}
.td-phase-badge.sandbox {
  background: rgba(46, 196, 182, 0.2);
  border-color: #2ec4b6;
  color: #99f6e4;
}
.td-targets-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-variant-numeric: tabular-nums;
}
.td-target-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.4px;
}
.td-target-pill.req {
  color: #f5c518;
}
.td-target-pill.req.ready {
  color: #2ec4b6;
}
.td-target-pill.opt {
  color: #e2e8f0;
}
.td-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  flex-shrink: 0;
}
.td-dot.req {
  background: #f5c518;
  transform: rotate(45deg);
}
.td-dot.req.ready {
  background: #2ec4b6;
}
.td-dot.opt {
  border-radius: 999px;
  border: 2px solid #f8fafc;
}

/* Timer Banner */
.td-timer-card {
  padding: 8px 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  border-left: 4px solid #64748b;
}
.td-timer-card.alarm {
  border-left-color: #e63946;
  border-color: rgba(230, 57, 70, 0.85);
  background: rgba(45, 10, 15, 0.94);
  box-shadow: 0 0 22px rgba(230, 57, 70, 0.38);
}
.td-timer-card.critical {
  background: rgba(88, 12, 20, 0.96);
  border-color: #ff6b6b;
}
.td-timer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.td-timer-caption {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #94a3b8;
  white-space: nowrap;
}
.td-timer-card.alarm .td-timer-caption {
  color: #fca5a5;
}
.td-timer-value {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 0.5px;
  line-height: 1;
  color: #e2e8f0;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.td-timer-card.alarm .td-timer-value {
  color: #ffffff;
  font-size: 32px;
}
.td-timer-card.critical .td-timer-value {
  color: #fde047;
}
.td-timer-track {
  height: 6px;
  border-radius: 3px;
  background: rgba(15, 23, 42, 0.92);
  overflow: hidden;
  display: none;
}
.td-timer-card.alarm .td-timer-track {
  display: block;
}
.td-timer-fill {
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, #e63946, #f59e0b);
  transform-origin: left center;
  transform: scaleX(1);
}

/* Top-Right Strip & Toast */
.td-top-right {
  position: absolute;
  top: 18px;
  right: 22px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: 390px;
}
.td-controls-strip {
  padding: 6px 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #e2e8f0;
}
.td-strip-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.td-strip-sep {
  color: #475569;
}
.td-demolished-pill {
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.td-toast {
  display: none;
  padding: 8px 14px;
  border-radius: 5px;
  background: rgba(14, 18, 25, 0.94);
  border: 2px solid #f5c518;
  color: #fef9c3;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.52);
  text-align: right;
}
.td-toast.visible {
  display: block;
}

/* Center Pointer Lock Hint */
.td-lock-hint {
  position: absolute;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  padding: 5px 14px;
  border-radius: 4px;
  background: rgba(14, 18, 25, 0.86);
  border: 1.5px solid rgba(245, 197, 24, 0.55);
  color: #fef08a;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
}
.td-lock-hint.visible {
  display: block;
}

/* Center Reticle & Prompt */
.td-reticle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 24px;
  height: 24px;
  transform: translate(-50%, -50%);
}
.td-reticle-dot {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #ffffff;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.75);
}
.td-reticle-tick {
  position: absolute;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 0 2px rgba(0, 0, 0, 0.85);
}
.td-reticle-tick.n { left: 11px; top: 1px; width: 2px; height: 6px; }
.td-reticle-tick.s { left: 11px; bottom: 1px; width: 2px; height: 6px; }
.td-reticle-tick.w { top: 11px; left: 1px; width: 6px; height: 2px; }
.td-reticle-tick.e { top: 11px; right: 1px; width: 6px; height: 2px; }
.td-reticle.plank .td-reticle-dot,
.td-reticle.plank .td-reticle-tick {
  background: #f5c518;
}
.td-reticle.driving {
  opacity: 0;
}

.td-plank-hint {
  position: absolute;
  left: 50%;
  top: calc(50% - 46px);
  transform: translateX(-50%);
  display: none;
  padding: 4px 12px;
  border-radius: 4px;
  background: rgba(14, 18, 25, 0.9);
  border: 1.5px solid #d4a373;
  color: #fde68a;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  white-space: nowrap;
}
.td-plank-hint.visible {
  display: block;
}

.td-prompt {
  position: absolute;
  left: 50%;
  top: calc(50% + 28px);
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-radius: 5px;
  background: rgba(14, 18, 25, 0.92);
  border: 2px solid #f5c518;
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
}
.td-prompt.visible {
  display: inline-flex;
}
.td-prompt.escape {
  border-color: #2ec4b6;
  background: rgba(10, 34, 34, 0.94);
  color: #ccfbf1;
}
.td-prompt.vehicle,
.td-prompt.propane {
  border-color: #f59e0b;
}

/* Vehicle Badge */
.td-vehicle-badge {
  position: absolute;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 14px;
  padding: 9px 18px;
  border-radius: 6px;
  background: rgba(14, 18, 25, 0.92);
  border: 2px solid #f5c518;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
}
.td-vehicle-badge.visible {
  display: flex;
}
.td-veh-label {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #f5c518;
}
.td-veh-speed {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  min-width: 82px;
  text-align: right;
}
.td-veh-hints {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 800;
  color: #cbd5e1;
  border-left: 1px solid rgba(148, 163, 184, 0.3);
  padding-left: 12px;
}

/* Bottom-Center Iconic Minimalist Teardown Tool Hotbar */
.td-hotbar-wrap {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.td-hotbar-wrap.driving {
  display: none;
}
.td-tool-name {
  padding: 3px 12px;
  border-radius: 4px;
  background: rgba(14, 18, 25, 0.88);
  border: 1px solid rgba(245, 197, 24, 0.45);
  color: #f8fafc;
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
}
.td-hotbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.td-hotbar-cycle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 6px;
  border-radius: 5px;
  background: rgba(14, 18, 25, 0.8);
  border: 1px solid rgba(148, 163, 184, 0.25);
}
.td-hotbar-slots {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  pointer-events: auto;
}
.td-slot {
  position: relative;
  width: 74px;
  height: 66px;
  border-radius: 5px;
  background: rgba(14, 18, 25, 0.86);
  border: 1.5px solid rgba(148, 163, 184, 0.32);
  color: #cbd5e1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px 4px 6px;
  cursor: pointer;
  transition: transform 90ms ease, border-color 90ms ease;
}
.td-slot.active {
  background: rgba(24, 30, 42, 0.96);
  border: 2.5px solid #f5c518;
  color: #ffffff;
  transform: translateY(-4px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.55);
}
.td-slot-num {
  position: absolute;
  top: 3px;
  left: 5px;
  font-size: 10px;
  font-weight: 900;
  color: #94a3b8;
}
.td-slot.active .td-slot-num {
  color: #f5c518;
}
.td-slot-ammo {
  position: absolute;
  top: 3px;
  right: 5px;
  font-size: 10px;
  font-weight: 900;
  color: #e2e8f0;
  font-variant-numeric: tabular-nums;
}
.td-slot-ammo.empty {
  color: #ef4444;
}
.td-slot-label {
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  line-height: 1;
}
.td-slot-accent {
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: 3px;
  height: 3px;
  border-radius: 2px;
  opacity: 0.4;
}
.td-slot.active .td-slot-accent {
  opacity: 1;
}

/* ---- Shared Overlay Backdrop ---- */
.td-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  background: rgba(8, 12, 19, 0.72);
}
.td-overlay.visible {
  display: flex;
}

/* ---- Title / Mission Select Overlay ---- */
.td-title-overlay {
  background: linear-gradient(180deg, rgba(10, 14, 21, 0.78) 0%, rgba(10, 14, 21, 0.68) 45%, rgba(10, 14, 21, 0.92) 100%);
  padding: 28px 42px;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
}
.td-title-top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}
.td-brand-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.td-brand-kicker {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 3.5px;
  text-transform: uppercase;
  color: #f5c518;
}
.td-brand-title {
  margin: 0;
  font-size: 62px;
  font-weight: 900;
  letter-spacing: 4px;
  line-height: 0.92;
  color: #ffffff;
  text-shadow: 0 6px 24px rgba(0, 0, 0, 0.72);
}
.td-brand-stripe {
  width: 148px;
  height: 5px;
  background: #f5c518;
  margin-top: 4px;
}
.td-title-meta {
  padding: 10px 16px;
  max-width: 440px;
  border-left: 3px solid #2ec4b6;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  color: #e2e8f0;
}
.td-mission-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}
.td-mission-select-card {
  padding: 16px 18px;
  border-radius: 6px;
  background: rgba(14, 18, 25, 0.9);
  border: 2px solid rgba(148, 163, 184, 0.3);
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.td-mission-select-card.selected {
  border-color: #f5c518;
  background: rgba(24, 30, 42, 0.96);
  box-shadow: 0 0 0 2px rgba(245, 197, 24, 0.35), 0 12px 26px rgba(0, 0, 0, 0.55);
}
.td-mc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.td-mc-idx {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.5px;
  color: #f5c518;
}
.td-mc-stars {
  font-size: 16px;
  letter-spacing: 2px;
  color: #f5c518;
}
.td-mc-title {
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #ffffff;
  line-height: 1.1;
}
.td-mc-sub {
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #94a3b8;
}
.td-mc-stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(148, 163, 184, 0.22);
  font-size: 12px;
  font-weight: 800;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.td-mc-best {
  color: #2ec4b6;
}
.td-title-briefing {
  padding: 12px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  border-left: 4px solid #f5c518;
}
.td-briefing-text {
  font-size: 13.5px;
  font-weight: 700;
  color: #e2e8f0;
  line-height: 1.4;
}
.td-title-actions {
  display: grid;
  grid-template-columns: 1.5fr 1fr 1fr 0.9fr;
  gap: 12px;
}
.td-btn {
  padding: 13px 18px;
  border-radius: 5px;
  background: rgba(24, 32, 46, 0.94);
  border: 2px solid rgba(148, 163, 184, 0.42);
  color: #f8fafc;
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.td-btn.primary {
  background: #f5c518;
  border-color: #fef08a;
  color: #0b111b;
}
.td-btn.cyan {
  background: rgba(46, 196, 182, 0.22);
  border-color: #2ec4b6;
  color: #ccfbf1;
}
.td-btn.toggle-on {
  background: rgba(46, 196, 182, 0.24);
  border-color: #2ec4b6;
  color: #ccfbf1;
}
.td-btn.focused {
  outline: 3px solid #2ec4b6;
  outline-offset: 2px;
  box-shadow: 0 0 0 2px rgba(11, 17, 27, 0.95), 0 0 18px rgba(46, 196, 182, 0.55);
}
.td-btn.primary.focused {
  outline-color: #ffffff;
  box-shadow: 0 0 0 2px rgba(11, 17, 27, 0.95), 0 0 22px rgba(245, 197, 24, 0.72);
}
.td-btn:disabled,
.td-btn.disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.td-title-hints {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  font-size: 12.5px;
  font-weight: 800;
  color: #cbd5e1;
}
.td-hint-pair {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* ---- Tactical Blueprint Map Overlay ---- */
.td-map-card {
  width: 960px;
  height: 604px;
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border: 2px solid rgba(56, 189, 248, 0.55);
  background: rgba(11, 19, 31, 0.96);
}
.td-map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1.5px solid rgba(148, 163, 184, 0.22);
  padding-bottom: 10px;
}
.td-map-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 14px;
}
.td-map-title {
  font-size: 21px;
  font-weight: 900;
  letter-spacing: 1.8px;
  color: #38bdf8;
}
.td-map-subtitle {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #f5c518;
}
.td-map-body {
  display: grid;
  grid-template-columns: 520px 1fr;
  gap: 20px;
  align-items: start;
}
.td-map-canvas-wrap {
  width: 520px;
  height: 520px;
  border-radius: 4px;
  overflow: hidden;
  border: 1.5px solid rgba(96, 165, 250, 0.45);
  background: #0b1726;
}
.td-map-canvas-wrap canvas {
  display: block;
  width: 520px;
  height: 520px;
}
.td-map-sidebar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  height: 520px;
}
.td-map-section {
  padding: 12px 14px;
  border-radius: 5px;
  background: rgba(16, 27, 42, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.22);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.td-section-title {
  font-size: 11.5px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #93c5fd;
}
.td-obj-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.td-obj-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 800;
  color: #f8fafc;
}
.td-obj-item.done {
  color: #64748b;
  text-decoration: line-through;
}
.td-obj-tag {
  font-size: 10px;
  font-weight: 900;
  padding: 1px 6px;
  border-radius: 3px;
  letter-spacing: 0.7px;
}
.td-obj-tag.req {
  background: rgba(245, 197, 24, 0.2);
  color: #f5c518;
}
.td-obj-tag.opt {
  background: rgba(226, 232, 240, 0.14);
  color: #e2e8f0;
}
.td-legend-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px 10px;
}
.td-legend-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  font-weight: 700;
  color: #cbd5e1;
}
.td-legend-swatch {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  display: inline-block;
}
.td-legend-swatch.diamond { transform: rotate(45deg) scale(0.82); }
.td-legend-swatch.circle { border-radius: 999px; }
.td-legend-swatch.ring { border-radius: 999px; background: transparent !important; border: 2px solid #2ec4b6; }
.td-legend-swatch.line { height: 4px; border-radius: 2px; }
.td-legend-swatch.dash { height: 3px; }
.td-legend-swatch.dot { width: 7px; height: 7px; border-radius: 999px; margin: 0 2px; }
.td-legend-swatch.arrow { clip-path: polygon(0 0, 100% 50%, 0 100%, 28% 50%); }
.td-map-stats {
  margin-top: auto;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.td-stat-box {
  padding: 8px 10px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.22);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.td-stat-val {
  font-size: 18px;
  font-weight: 900;
  color: #f5c518;
  font-variant-numeric: tabular-nums;
}
.td-stat-lbl {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #94a3b8;
}

/* ---- Pause Overlay ---- */
.td-pause-layout {
  width: 1100px;
  display: grid;
  grid-template-columns: 330px 1fr;
  gap: 20px;
  align-items: stretch;
}
.td-pause-menu {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top: 4px solid #f5c518;
}
.td-pause-title {
  margin: 0;
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #ffffff;
  line-height: 1;
}
.td-pause-sub {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #f5c518;
  margin-bottom: 4px;
}
.td-pause-btn-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.td-pause-btn-list .td-btn {
  padding: 10px 14px;
  font-size: 13.5px;
  justify-content: space-between;
}
.td-pause-guide {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-top: 4px solid #2ec4b6;
}
.td-guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.td-guide-title {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #f8fafc;
}
.td-guide-mode-pill {
  padding: 3px 10px;
  border-radius: 4px;
  background: rgba(46, 196, 182, 0.2);
  border: 1px solid #2ec4b6;
  color: #99f6e4;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
}
.td-controls-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 7px 18px;
}
.td-ctrl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 4px;
  background: rgba(24, 33, 47, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.16);
}
.td-ctrl-action {
  font-size: 12px;
  font-weight: 800;
  color: #e2e8f0;
}
.td-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 800;
  color: #94a3b8;
}
.td-tips-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: auto;
}
.td-tip-card {
  padding: 10px 11px;
  border-radius: 5px;
  background: rgba(18, 25, 36, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.2);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.td-tip-title {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
}
.td-tip-body {
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.38;
  color: #cbd5e1;
}

/* ---- Victory & Failed Overlays ---- */
.td-end-card {
  width: 680px;
  padding: 28px 32px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  border-top: 5px solid #2ec4b6;
}
.td-end-card.failed {
  border-top-color: #e63946;
}
.td-end-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.td-end-kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #2ec4b6;
}
.td-end-card.failed .td-end-kicker {
  color: #f87171;
}
.td-end-title {
  margin: 2px 0 0;
  font-size: 40px;
  font-weight: 900;
  letter-spacing: 1.5px;
  line-height: 1;
  color: #ffffff;
}
.td-end-stars {
  font-size: 38px;
  letter-spacing: 5px;
  color: #f5c518;
  line-height: 1;
}
.td-end-reason {
  font-size: 14px;
  font-weight: 800;
  color: #cbd5e1;
}
.td-end-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.td-end-stat {
  padding: 12px;
  border-radius: 5px;
  background: rgba(21, 29, 41, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.24);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.td-end-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.td-end-stat-val.gold {
  color: #f5c518;
}
.td-end-stat-val.cyan {
  color: #2ec4b6;
}
.td-end-stat-lbl {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #94a3b8;
}
.td-end-actions {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
`;

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "td-keycap inline" : "td-keycap";
  el.textContent = label;
  return el;
}

function createToolSvg(doc: Document, toolId: ToolId): Element | null {
  if (typeof Reflect.get(doc, "createElementNS") !== "function") {
    return null;
  }
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.setAttribute("width", "30");
  svg.setAttribute("height", "30");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", TOOL_SVG_PATHS[toolId]);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2.6");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

interface MissionCardRefs {
  readonly id: MissionId;
  readonly btn: HTMLButtonElement;
  readonly starsEl: HTMLSpanElement;
  readonly bestEl: HTMLSpanElement;
}

interface HotbarSlotRefs {
  readonly toolId: ToolId;
  readonly slotEl: HTMLButtonElement;
  readonly ammoEl: HTMLSpanElement;
}

interface PauseButtonRefs {
  readonly id: string;
  readonly btn: HTMLButtonElement;
  readonly labelEl: HTMLSpanElement;
  readonly badgeEl: HTMLSpanElement;
  readonly action: () => void;
}

interface EndButtonRefs {
  readonly id: string;
  readonly btn: HTMLButtonElement;
  readonly action: () => void;
}

export class TeardownHud {
  private readonly actions: HudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Alarm vignette & active HUD
  private readonly alarmVignetteEl: HTMLDivElement | null = null;
  private readonly activeHudEl: HTMLDivElement | null = null;
  private readonly missionCardEl: HTMLDivElement | null = null;
  private readonly missionNameEl: HTMLDivElement | null = null;
  private readonly phaseBadgeEl: HTMLSpanElement | null = null;
  private readonly reqDotEl: HTMLSpanElement | null = null;
  private readonly reqPillEl: HTMLSpanElement | null = null;
  private readonly reqTextEl: HTMLSpanElement | null = null;
  private readonly optTextEl: HTMLSpanElement | null = null;
  private readonly timerCardEl: HTMLDivElement | null = null;
  private readonly timerCaptionEl: HTMLSpanElement | null = null;
  private readonly timerValueEl: HTMLSpanElement | null = null;
  private readonly timerFillEl: HTMLDivElement | null = null;
  private readonly controlsStripEl: HTMLDivElement | null = null;
  private readonly demolishedPillEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;
  private readonly lockHintEl: HTMLDivElement | null = null;
  private readonly reticleEl: HTMLDivElement | null = null;
  private readonly plankHintEl: HTMLDivElement | null = null;
  private readonly promptEl: HTMLDivElement | null = null;
  private readonly vehicleBadgeEl: HTMLDivElement | null = null;
  private readonly vehicleLabelEl: HTMLSpanElement | null = null;
  private readonly vehicleSpeedEl: HTMLSpanElement | null = null;
  private readonly vehicleHintsEl: HTMLSpanElement | null = null;
  private readonly hotbarWrapEl: HTMLDivElement | null = null;
  private readonly toolNameEl: HTMLDivElement | null = null;
  private readonly cycleLeftEl: HTMLSpanElement | null = null;
  private readonly cycleRightEl: HTMLSpanElement | null = null;
  private readonly hotbarSlots: HotbarSlotRefs[] = [];

  // Title overlay
  private readonly titleOverlayEl: HTMLDivElement | null = null;
  private readonly missionCards: MissionCardRefs[] = [];
  private readonly titleBriefingEl: HTMLDivElement | null = null;
  private readonly titleStartBtn: HTMLButtonElement | null = null;
  private readonly titleSandboxBtn: HTMLButtonElement | null = null;
  private readonly titleTimerBtn: HTMLButtonElement | null = null;
  private readonly titleActionButtons: HTMLButtonElement[] = [];
  private readonly titleHintsEl: HTMLDivElement | null = null;

  // Map overlay
  private readonly mapOverlayEl: HTMLDivElement | null = null;
  private readonly mapSubtitleEl: HTMLSpanElement | null = null;
  private readonly mapCloseBtn: HTMLButtonElement | null = null;
  private readonly mapRenderer: BlueprintMapRenderer | null = null;
  private readonly mapObjListEl: HTMLDivElement | null = null;
  private readonly mapStatDemolishedEl: HTMLSpanElement | null = null;
  private readonly mapStatPlanksEl: HTMLSpanElement | null = null;
  private readonly mapStatSprayEl: HTMLSpanElement | null = null;

  // Pause overlay
  private readonly pauseOverlayEl: HTMLDivElement | null = null;
  private readonly pauseSubEl: HTMLDivElement | null = null;
  private readonly pauseGuideEl: HTMLDivElement | null = null;
  private readonly pauseModePillEl: HTMLSpanElement | null = null;
  private readonly pauseCtrlGridEl: HTMLDivElement | null = null;
  private readonly pauseTipsGridEl: HTMLDivElement | null = null;
  private readonly pauseButtons: PauseButtonRefs[] = [];

  // Victory overlay
  private readonly victoryOverlayEl: HTMLDivElement | null = null;
  private readonly victoryMissionEl: HTMLDivElement | null = null;
  private readonly victoryStarsEl: HTMLDivElement | null = null;
  private readonly victoryReasonEl: HTMLDivElement | null = null;
  private readonly victoryTimeEl: HTMLSpanElement | null = null;
  private readonly victoryTargetsEl: HTMLSpanElement | null = null;
  private readonly victoryDemolishedEl: HTMLSpanElement | null = null;
  private readonly victoryScoreEl: HTMLSpanElement | null = null;
  private readonly victoryButtons: EndButtonRefs[] = [];

  // Failed overlay
  private readonly failedOverlayEl: HTMLDivElement | null = null;
  private readonly failedMissionEl: HTMLDivElement | null = null;
  private readonly failedReasonEl: HTMLDivElement | null = null;
  private readonly failedRequiredEl: HTMLSpanElement | null = null;
  private readonly failedOptionalEl: HTMLSpanElement | null = null;
  private readonly failedDemolishedEl: HTMLSpanElement | null = null;
  private readonly failedPrepStatusEl: HTMLSpanElement | null = null;
  private readonly failedButtons: EndButtonRefs[] = [];

  // Navigation & state
  private currentOverlay: ActiveOverlay = "title";
  private currentMissionId: MissionId = "lee-chemicals";
  private currentHasPrepSnapshot = false;
  private currentPhase: HudSnapshot["phase"] = "planning";
  private focusIndex = 0;
  private muted = false;
  private disposed = false;

  // Dirty-check caches for zero per-frame DOM churn
  private lastInputMode: InputMode | null = null;
  private lastVisMode: GameMode | null = null;
  private lastVisOverlay: ActiveOverlay | null = null;
  private lastAlarmVigBucket = -1;
  private lastHudMissionId: MissionId | null = null;
  private lastHudPhase: HeistPhase | null = null;
  private lastReqCollected = -1;
  private lastReqTotal = -1;
  private lastOptCollected = -1;
  private lastOptTotal = -1;
  private lastCanEscape: boolean | null = null;
  private lastTimerPhase: HeistPhase | null = null;
  private lastTimerTenths = -1;
  private lastTimerDuration = -1;
  private lastTimerHasPrep: boolean | null = null;
  private lastTimerCritical: boolean | null = null;
  private lastTimerFillBucket = -1;
  private hotbarInitialized = false;
  private lastHotbarSelectedTool: ToolId | null = null;
  private lastHotbarSandbox: boolean | null = null;
  private readonly lastToolAmmo: (number | null)[] = new Array<number | null>(TOOLS.length).fill(
    null,
  );
  private lastPromptVisible: boolean | null = null;
  private lastPromptKind: ActivePrompt["kind"] | null = null;
  private lastPromptActionKey: ActivePrompt["actionKey"] | null = null;
  private lastPromptLabel = "";
  private lastPromptUseXbox: boolean | null = null;
  private lastDriving: boolean | null = null;
  private lastPlankAnchorActive: boolean | null = null;
  private lastPlankHintUseXbox: boolean | null = null;
  private lastVehicleVisible: boolean | null = null;
  private lastVehicleId: string | null = null;
  private lastVehicleSpeedKmh = -1;
  private lastToastText: string | null = null;
  private lastDemolishedCount = -1;
  private lastLockHintVisible: boolean | null = null;
  private lastTitleSig = "";
  private lastPauseGuideUseXbox: boolean | null = null;
  private lastPauseMissionId: MissionId | null = null;
  private lastPausePhase: HeistPhase | null = null;
  private lastPauseHasPrep: boolean | null = null;
  private lastPauseMuted: boolean | null = null;
  private lastPauseFocusIndex = -1;
  private lastMapIntelSig = "";
  private lastVictorySig = "";
  private lastFailedSig = "";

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
    root.className = "td-hud-root";
    root.dataset["teardownHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Alarm vignette
    const vignette = doc.createElement("div");
    vignette.className = "td-alarm-vignette";
    vignette.dataset["hudField"] = "alarm-vignette";
    root.appendChild(vignette);
    this.alarmVignetteEl = vignette;

    // Build active gameplay HUD
    const active = this.buildActiveHud(doc);
    root.appendChild(active.layer);
    this.activeHudEl = active.layer;
    this.missionCardEl = active.missionCard;
    this.missionNameEl = active.missionName;
    this.phaseBadgeEl = active.phaseBadge;
    this.reqDotEl = active.reqDot;
    this.reqPillEl = active.reqPill;
    this.reqTextEl = active.reqText;
    this.optTextEl = active.optText;
    this.timerCardEl = active.timerCard;
    this.timerCaptionEl = active.timerCaption;
    this.timerValueEl = active.timerValue;
    this.timerFillEl = active.timerFill;
    this.controlsStripEl = active.controlsStrip;
    this.demolishedPillEl = active.demolishedPill;
    this.toastEl = active.toast;
    this.lockHintEl = active.lockHint;
    this.reticleEl = active.reticle;
    this.plankHintEl = active.plankHint;
    this.promptEl = active.prompt;
    this.vehicleBadgeEl = active.vehicleBadge;
    this.vehicleLabelEl = active.vehicleLabel;
    this.vehicleSpeedEl = active.vehicleSpeed;
    this.vehicleHintsEl = active.vehicleHints;
    this.hotbarWrapEl = active.hotbarWrap;
    this.toolNameEl = active.toolName;
    this.cycleLeftEl = active.cycleLeft;
    this.cycleRightEl = active.cycleRight;

    // Build overlays
    const title = this.buildTitleOverlay(doc);
    root.appendChild(title.overlay);
    this.titleOverlayEl = title.overlay;
    this.titleBriefingEl = title.briefing;
    this.titleStartBtn = title.startBtn;
    this.titleSandboxBtn = title.sandboxBtn;
    this.titleTimerBtn = title.timerBtn;
    this.titleHintsEl = title.hints;

    const map = this.buildMapOverlay(doc);
    root.appendChild(map.overlay);
    this.mapOverlayEl = map.overlay;
    this.mapSubtitleEl = map.subtitle;
    this.mapCloseBtn = map.closeBtn;
    this.mapRenderer = map.renderer;
    this.mapObjListEl = map.objList;
    this.mapStatDemolishedEl = map.statDemolished;
    this.mapStatPlanksEl = map.statPlanks;
    this.mapStatSprayEl = map.statSpray;

    const pause = this.buildPauseOverlay(doc);
    root.appendChild(pause.overlay);
    this.pauseOverlayEl = pause.overlay;
    this.pauseSubEl = pause.sub;
    this.pauseGuideEl = pause.guide;
    this.pauseModePillEl = pause.modePill;
    this.pauseCtrlGridEl = pause.ctrlGrid;
    this.pauseTipsGridEl = pause.tipsGrid;

    const victory = this.buildVictoryOverlay(doc);
    root.appendChild(victory.overlay);
    this.victoryOverlayEl = victory.overlay;
    this.victoryMissionEl = victory.mission;
    this.victoryStarsEl = victory.stars;
    this.victoryReasonEl = victory.reason;
    this.victoryTimeEl = victory.time;
    this.victoryTargetsEl = victory.targets;
    this.victoryDemolishedEl = victory.demolished;
    this.victoryScoreEl = victory.score;

    const failed = this.buildFailedOverlay(doc);
    root.appendChild(failed.overlay);
    this.failedOverlayEl = failed.overlay;
    this.failedMissionEl = failed.mission;
    this.failedReasonEl = failed.reason;
    this.failedRequiredEl = failed.required;
    this.failedOptionalEl = failed.optional;
    this.failedDemolishedEl = failed.demolished;
    this.failedPrepStatusEl = failed.prepStatus;
  }

  private buildActiveHud(doc: Document): {
    layer: HTMLDivElement;
    missionCard: HTMLDivElement;
    missionName: HTMLDivElement;
    phaseBadge: HTMLSpanElement;
    reqDot: HTMLSpanElement;
    reqPill: HTMLSpanElement;
    reqText: HTMLSpanElement;
    optText: HTMLSpanElement;
    timerCard: HTMLDivElement;
    timerCaption: HTMLSpanElement;
    timerValue: HTMLSpanElement;
    timerFill: HTMLDivElement;
    controlsStrip: HTMLDivElement;
    demolishedPill: HTMLDivElement;
    toast: HTMLDivElement;
    lockHint: HTMLDivElement;
    reticle: HTMLDivElement;
    plankHint: HTMLDivElement;
    prompt: HTMLDivElement;
    vehicleBadge: HTMLDivElement;
    vehicleLabel: HTMLSpanElement;
    vehicleSpeed: HTMLSpanElement;
    vehicleHints: HTMLSpanElement;
    hotbarWrap: HTMLDivElement;
    toolName: HTMLDivElement;
    cycleLeft: HTMLSpanElement;
    cycleRight: HTMLSpanElement;
  } {
    const layer = doc.createElement("div");
    layer.className = "td-active-hud";

    // Top-Left Mission + Objectives + Alarm Timer
    const topLeft = doc.createElement("div");
    topLeft.className = "td-top-left";

    const missionCard = doc.createElement("div");
    missionCard.className = "td-panel td-mission-card";
    const missionHead = doc.createElement("div");
    missionHead.className = "td-mission-head";
    const missionName = doc.createElement("div");
    missionName.className = "td-mission-name";
    missionName.textContent = "LEE CHEMICALS";
    const phaseBadge = doc.createElement("span");
    phaseBadge.className = "td-phase-badge";
    phaseBadge.dataset["hudField"] = "phase";
    phaseBadge.textContent = "PLANNING";
    missionHead.appendChild(missionName);
    missionHead.appendChild(phaseBadge);

    const targetsRow = doc.createElement("div");
    targetsRow.className = "td-targets-row";
    targetsRow.dataset["hudField"] = "targets";

    const reqPill = doc.createElement("span");
    reqPill.className = "td-target-pill req";
    const reqDot = doc.createElement("span");
    reqDot.className = "td-dot req";
    const reqText = doc.createElement("span");
    reqText.textContent = "REQUIRED 0/3";
    reqPill.appendChild(reqDot);
    reqPill.appendChild(reqText);

    const optPill = doc.createElement("span");
    optPill.className = "td-target-pill opt";
    const optDot = doc.createElement("span");
    optDot.className = "td-dot opt";
    const optText = doc.createElement("span");
    optText.textContent = "OPT 0/1";
    optPill.appendChild(optDot);
    optPill.appendChild(optText);

    targetsRow.appendChild(reqPill);
    targetsRow.appendChild(optPill);
    missionCard.appendChild(missionHead);
    missionCard.appendChild(targetsRow);
    topLeft.appendChild(missionCard);

    const timerCard = doc.createElement("div");
    timerCard.className = "td-panel td-timer-card";
    const timerTop = doc.createElement("div");
    timerTop.className = "td-timer-top";
    const timerCaption = doc.createElement("span");
    timerCaption.className = "td-timer-caption";
    timerCaption.textContent = "PREP PHASE";
    const timerValue = doc.createElement("span");
    timerValue.className = "td-timer-value";
    timerValue.dataset["hudField"] = "timer";
    timerValue.textContent = "60.0s";
    timerTop.appendChild(timerCaption);
    timerTop.appendChild(timerValue);

    const timerTrack = doc.createElement("div");
    timerTrack.className = "td-timer-track";
    const timerFill = doc.createElement("div");
    timerFill.className = "td-timer-fill";
    timerTrack.appendChild(timerFill);

    timerCard.appendChild(timerTop);
    timerCard.appendChild(timerTrack);
    topLeft.appendChild(timerCard);
    layer.appendChild(topLeft);

    // Top-Right Strip + Demolished + Toast
    const topRight = doc.createElement("div");
    topRight.className = "td-top-right";

    const controlsStrip = doc.createElement("div");
    controlsStrip.className = "td-panel td-controls-strip";
    topRight.appendChild(controlsStrip);

    const demolishedPill = doc.createElement("div");
    demolishedPill.className = "td-panel td-demolished-pill";
    demolishedPill.textContent = "DEMOLISHED: 0";
    topRight.appendChild(demolishedPill);

    const toast = doc.createElement("div");
    toast.className = "td-toast";
    toast.dataset["hudField"] = "toast";
    topRight.appendChild(toast);
    layer.appendChild(topRight);

    // Pointer-lock hint
    const lockHint = doc.createElement("div");
    lockHint.className = "td-lock-hint";
    lockHint.textContent = "CLICK VIEWPORT TO LOCK AIM";
    layer.appendChild(lockHint);

    // Center reticle
    const reticle = doc.createElement("div");
    reticle.className = "td-reticle";
    const dot = doc.createElement("div");
    dot.className = "td-reticle-dot";
    reticle.appendChild(dot);
    for (const dir of ["n", "s", "w", "e"]) {
      const tick = doc.createElement("div");
      tick.className = `td-reticle-tick ${dir}`;
      reticle.appendChild(tick);
    }
    layer.appendChild(reticle);

    // Plank preview hint
    const plankHint = doc.createElement("div");
    plankHint.className = "td-plank-hint";
    layer.appendChild(plankHint);

    // Center interaction prompt
    const prompt = doc.createElement("div");
    prompt.className = "td-prompt";
    prompt.dataset["hudField"] = "prompt";
    layer.appendChild(prompt);

    // Vehicle badge
    const vehicleBadge = doc.createElement("div");
    vehicleBadge.className = "td-vehicle-badge";
    vehicleBadge.dataset["hudField"] = "vehicle";
    const vehicleLabel = doc.createElement("span");
    vehicleLabel.className = "td-veh-label";
    const vehicleSpeed = doc.createElement("span");
    vehicleSpeed.className = "td-veh-speed";
    const vehicleHints = doc.createElement("span");
    vehicleHints.className = "td-veh-hints";
    vehicleBadge.appendChild(vehicleLabel);
    vehicleBadge.appendChild(vehicleSpeed);
    vehicleBadge.appendChild(vehicleHints);
    layer.appendChild(vehicleBadge);

    // Bottom-Center Tool Hotbar
    const hotbarWrap = doc.createElement("div");
    hotbarWrap.className = "td-hotbar-wrap";

    const toolName = doc.createElement("div");
    toolName.className = "td-tool-name";
    toolName.dataset["hudField"] = "tool-name";
    toolName.textContent = "1 • SLEDGEHAMMER";
    hotbarWrap.appendChild(toolName);

    const hotbarRow = doc.createElement("div");
    hotbarRow.className = "td-hotbar-row";

    const cycleLeft = doc.createElement("span");
    cycleLeft.className = "td-hotbar-cycle";
    hotbarRow.appendChild(cycleLeft);

    const slotsWrap = doc.createElement("div");
    slotsWrap.className = "td-hotbar-slots";
    slotsWrap.dataset["hudField"] = "hotbar";

    for (const tool of TOOLS) {
      const slotBtn = doc.createElement("button");
      slotBtn.type = "button";
      slotBtn.className = "td-slot";
      slotBtn.dataset["toolSlot"] = String(tool.slot);
      slotBtn.dataset["toolId"] = tool.id;

      const num = doc.createElement("span");
      num.className = "td-slot-num";
      num.textContent = String(tool.slot + 1);
      slotBtn.appendChild(num);

      const ammo = doc.createElement("span");
      ammo.className = "td-slot-ammo";
      ammo.textContent = formatToolAmmo(tool.maxAmmo, tool.id, false);
      slotBtn.appendChild(ammo);

      const icon = createToolSvg(doc, tool.id);
      if (icon) {
        slotBtn.appendChild(icon);
      }

      const lbl = doc.createElement("span");
      lbl.className = "td-slot-label";
      lbl.textContent = tool.shortLabel;
      slotBtn.appendChild(lbl);

      const accent = doc.createElement("span");
      accent.className = "td-slot-accent";
      accent.style.background = tool.accentHex;
      slotBtn.appendChild(accent);

      slotBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectTool?.(tool.id);
      });

      slotsWrap.appendChild(slotBtn);
      this.hotbarSlots.push({ toolId: tool.id, slotEl: slotBtn, ammoEl: ammo });
    }

    hotbarRow.appendChild(slotsWrap);

    const cycleRight = doc.createElement("span");
    cycleRight.className = "td-hotbar-cycle";
    hotbarRow.appendChild(cycleRight);

    hotbarWrap.appendChild(hotbarRow);
    layer.appendChild(hotbarWrap);

    return {
      layer,
      missionCard,
      missionName,
      phaseBadge,
      reqDot,
      reqPill,
      reqText,
      optText,
      timerCard,
      timerCaption,
      timerValue,
      timerFill,
      controlsStrip,
      demolishedPill,
      toast,
      lockHint,
      reticle,
      plankHint,
      prompt,
      vehicleBadge,
      vehicleLabel,
      vehicleSpeed,
      vehicleHints,
      hotbarWrap,
      toolName,
      cycleLeft,
      cycleRight,
    };
  }

  private buildTitleOverlay(doc: Document): {
    overlay: HTMLDivElement;
    briefing: HTMLDivElement;
    startBtn: HTMLButtonElement;
    sandboxBtn: HTMLButtonElement;
    timerBtn: HTMLButtonElement;
    hints: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "td-overlay td-title-overlay";
    overlay.dataset["overlay"] = "title";

    // Brand header
    const top = doc.createElement("div");
    top.className = "td-title-top";

    const brand = doc.createElement("div");
    brand.className = "td-brand-block";
    const kicker = doc.createElement("div");
    kicker.className = "td-brand-kicker";
    kicker.textContent = "VOXEL HEIST & DEMOLITION";
    const h1 = doc.createElement("h1");
    h1.className = "td-brand-title";
    h1.textContent = GAME_TITLE.toUpperCase();
    const stripe = doc.createElement("div");
    stripe.className = "td-brand-stripe";
    brand.appendChild(kicker);
    brand.appendChild(h1);
    brand.appendChild(stripe);

    const meta = doc.createElement("div");
    meta.className = "td-panel td-title-meta";
    meta.textContent =
      "Carve shortcuts through brick & steel, build plank ramps, stage getaway vehicles, then snatch every target in a 60-second alarm dash.";
    top.appendChild(brand);
    top.appendChild(meta);
    overlay.appendChild(top);

    // 3 Mission cards
    const grid = doc.createElement("div");
    grid.className = "td-mission-grid";
    for (const mission of MISSIONS) {
      const card = doc.createElement("button");
      card.type = "button";
      card.className = "td-mission-select-card";
      card.dataset["missionCard"] = mission.id;

      const head = doc.createElement("div");
      head.className = "td-mc-head";
      const idx = doc.createElement("span");
      idx.className = "td-mc-idx";
      idx.textContent = `HEIST 0${String(mission.index + 1)}`;
      const starsEl = doc.createElement("span");
      starsEl.className = "td-mc-stars";
      starsEl.textContent = "☆☆☆";
      head.appendChild(idx);
      head.appendChild(starsEl);

      const titleEl = doc.createElement("div");
      titleEl.className = "td-mc-title";
      titleEl.textContent = mission.title;

      const subEl = doc.createElement("div");
      subEl.className = "td-mc-sub";
      subEl.textContent = mission.subtitle;

      const stats = doc.createElement("div");
      stats.className = "td-mc-stats";
      const counts = doc.createElement("span");
      counts.textContent = `${String(mission.requiredCount)} REQ • ${String(mission.optionalCount)} OPT`;
      const bestEl = doc.createElement("span");
      bestEl.className = "td-mc-best";
      bestEl.textContent = "UNPLAYED";
      stats.appendChild(counts);
      stats.appendChild(bestEl);

      card.appendChild(head);
      card.appendChild(titleEl);
      card.appendChild(subEl);
      card.appendChild(stats);

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectMission(mission.id);
      });

      grid.appendChild(card);
      this.missionCards.push({ id: mission.id, btn: card, starsEl, bestEl });
    }
    overlay.appendChild(grid);

    // Selected mission briefing
    const briefingWrap = doc.createElement("div");
    briefingWrap.className = "td-panel td-title-briefing";
    const briefing = doc.createElement("div");
    briefing.className = "td-briefing-text";
    briefingWrap.appendChild(briefing);
    overlay.appendChild(briefingWrap);

    // Action Row
    const actionsRow = doc.createElement("div");
    actionsRow.className = "td-title-actions";

    const startBtn = doc.createElement("button");
    startBtn.type = "button";
    startBtn.className = "td-btn primary";
    startBtn.dataset["titleAction"] = "start";
    startBtn.textContent = "START HEIST";
    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartMission();
    });

    const sandboxBtn = doc.createElement("button");
    sandboxBtn.type = "button";
    sandboxBtn.className = "td-btn";
    sandboxBtn.dataset["titleAction"] = "sandbox";
    sandboxBtn.textContent = "SANDBOX: OFF";
    sandboxBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onToggleSandbox();
    });

    const timerBtn = doc.createElement("button");
    timerBtn.type = "button";
    timerBtn.className = "td-btn";
    timerBtn.dataset["titleAction"] = "timer";
    timerBtn.textContent = "ALARM: 60s";
    timerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onToggleRelaxedTimer();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.className = "td-btn";
    launcherBtn.dataset["titleAction"] = "launcher";
    launcherBtn.textContent = "LAUNCHER";
    launcherBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onReturnToLauncher();
    });

    actionsRow.appendChild(startBtn);
    actionsRow.appendChild(sandboxBtn);
    actionsRow.appendChild(timerBtn);
    actionsRow.appendChild(launcherBtn);
    overlay.appendChild(actionsRow);

    this.titleActionButtons.push(startBtn, sandboxBtn, timerBtn, launcherBtn);

    // Bottom dynamic hint bar
    const hints = doc.createElement("div");
    hints.className = "td-title-hints";
    overlay.appendChild(hints);

    return { overlay, briefing, startBtn, sandboxBtn, timerBtn, hints };
  }

  private buildMapOverlay(doc: Document): {
    overlay: HTMLDivElement;
    subtitle: HTMLSpanElement;
    closeBtn: HTMLButtonElement;
    renderer: BlueprintMapRenderer;
    objList: HTMLDivElement;
    statDemolished: HTMLSpanElement;
    statPlanks: HTMLSpanElement;
    statSpray: HTMLSpanElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "td-overlay";
    overlay.dataset["overlay"] = "map";
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) {
        this.actions.onCloseMap();
      }
    });

    const card = doc.createElement("div");
    card.className = "td-panel td-map-card";

    const head = doc.createElement("div");
    head.className = "td-map-head";
    const titleWrap = doc.createElement("div");
    titleWrap.className = "td-map-title-wrap";
    const title = doc.createElement("span");
    title.className = "td-map-title";
    title.textContent = "TACTICAL BLUEPRINT MAP — PAUSED";
    const subtitle = doc.createElement("span");
    subtitle.className = "td-map-subtitle";
    subtitle.textContent = "LEE CHEMICALS";
    titleWrap.appendChild(title);
    titleWrap.appendChild(subtitle);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "td-btn cyan focused";
    closeBtn.dataset["mapAction"] = "close";
    closeBtn.textContent = "CLOSE MAP";
    closeBtn.style.padding = "7px 14px";
    closeBtn.style.fontSize = "12px";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseMap();
    });

    head.appendChild(titleWrap);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const body = doc.createElement("div");
    body.className = "td-map-body";

    const canvasWrap = doc.createElement("div");
    canvasWrap.className = "td-map-canvas-wrap";
    const renderer = new BlueprintMapRenderer(doc, BLUEPRINT_MAP_SIZE);
    canvasWrap.appendChild(renderer.canvas);
    body.appendChild(canvasWrap);

    const sidebar = doc.createElement("div");
    sidebar.className = "td-map-sidebar";

    // Objectives checklist section
    const objSec = doc.createElement("div");
    objSec.className = "td-map-section";
    const objHead = doc.createElement("div");
    objHead.className = "td-section-title";
    objHead.textContent = "MISSION OBJECTIVES";
    const objList = doc.createElement("div");
    objList.className = "td-obj-list";
    objSec.appendChild(objHead);
    objSec.appendChild(objList);
    sidebar.appendChild(objSec);

    // Legend section
    const legSec = doc.createElement("div");
    legSec.className = "td-map-section";
    const legHead = doc.createElement("div");
    legHead.className = "td-section-title";
    legHead.textContent = "BLUEPRINT LEGEND";
    const legGrid = doc.createElement("div");
    legGrid.className = "td-legend-grid";
    for (const item of LEGEND_ITEMS) {
      const row = doc.createElement("div");
      row.className = "td-legend-row";
      const sw = doc.createElement("span");
      sw.className = `td-legend-swatch ${item.shape}`;
      sw.style.background = item.color;
      const lbl = doc.createElement("span");
      lbl.textContent = item.label;
      row.appendChild(sw);
      row.appendChild(lbl);
      legGrid.appendChild(row);
    }
    legSec.appendChild(legHead);
    legSec.appendChild(legGrid);
    sidebar.appendChild(legSec);

    // Live site stats
    const statsRow = doc.createElement("div");
    statsRow.className = "td-map-stats";
    const makeStat = (label: string): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "td-stat-box";
      const val = doc.createElement("span");
      val.className = "td-stat-val";
      val.textContent = "0";
      const lbl = doc.createElement("span");
      lbl.className = "td-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      statsRow.appendChild(box);
      return val;
    };
    const statDemolished = makeStat("VOXELS");
    const statPlanks = makeStat("PLANKS");
    const statSpray = makeStat("SPRAY");
    sidebar.appendChild(statsRow);

    body.appendChild(sidebar);
    card.appendChild(body);
    overlay.appendChild(card);

    return {
      overlay,
      subtitle,
      closeBtn,
      renderer,
      objList,
      statDemolished,
      statPlanks,
      statSpray,
    };
  }

  private buildPauseOverlay(doc: Document): {
    overlay: HTMLDivElement;
    sub: HTMLDivElement;
    guide: HTMLDivElement;
    modePill: HTMLSpanElement;
    ctrlGrid: HTMLDivElement;
    tipsGrid: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "td-overlay";
    overlay.dataset["overlay"] = "pause";

    const layout = doc.createElement("div");
    layout.className = "td-pause-layout";

    // Left menu column
    const menu = doc.createElement("div");
    menu.className = "td-panel td-pause-menu";

    const title = doc.createElement("h2");
    title.className = "td-pause-title";
    title.textContent = "PAUSED";
    const sub = doc.createElement("div");
    sub.className = "td-pause-sub";
    sub.textContent = "LEE CHEMICALS • PLANNING";
    menu.appendChild(title);
    menu.appendChild(sub);

    const btnList = doc.createElement("div");
    btnList.className = "td-pause-btn-list";

    const defs: readonly {
      readonly id: string;
      readonly label: string;
      readonly primary?: boolean;
      readonly action: () => void;
    }[] = [
      {
        id: "resume",
        label: "RESUME HEIST",
        primary: true,
        action: () => {
          this.actions.onResume();
        },
      },
      {
        id: "retry-prep",
        label: "RETRY FROM PREP",
        action: () => {
          this.actions.onRetryFromPrep();
        },
      },
      {
        id: "save-prep",
        label: "SAVE PREP SNAPSHOT",
        action: () => {
          this.actions.onSavePrepSnapshot();
        },
      },
      {
        id: "restart",
        label: "RESTART MISSION",
        action: () => {
          this.actions.onRestartMission();
        },
      },
      {
        id: "mute",
        label: "MUTE AUDIO",
        action: () => {
          this.triggerMuteToggle();
        },
      },
      {
        id: "title",
        label: "MISSION SELECT",
        action: () => {
          this.actions.onReturnToTitle();
        },
      },
      {
        id: "launcher",
        label: "RETURN TO LAUNCHER",
        action: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (const def of defs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = def.primary ? "td-btn primary" : "td-btn";
      btn.dataset["pauseAction"] = def.id;

      const labelEl = doc.createElement("span");
      labelEl.textContent = def.label;
      const badgeEl = doc.createElement("span");
      badgeEl.style.fontSize = "10.5px";
      badgeEl.style.opacity = "0.85";
      btn.appendChild(labelEl);
      btn.appendChild(badgeEl);

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!btn.disabled) {
          def.action();
        }
      });

      btnList.appendChild(btn);
      this.pauseButtons.push({ id: def.id, btn, labelEl, badgeEl, action: def.action });
    }

    menu.appendChild(btnList);
    layout.appendChild(menu);

    // Right controls & tips column
    const guide = doc.createElement("div");
    guide.className = "td-panel td-pause-guide";
    guide.dataset["pauseControls"] = "keyboard-mouse";

    const guideHead = doc.createElement("div");
    guideHead.className = "td-guide-head";
    const guideTitle = doc.createElement("div");
    guideTitle.className = "td-guide-title";
    guideTitle.textContent = "CONTROLS & HEIST GUIDE";
    const modePill = doc.createElement("span");
    modePill.className = "td-guide-mode-pill";
    modePill.textContent = "KEYBOARD & MOUSE";
    guideHead.appendChild(guideTitle);
    guideHead.appendChild(modePill);
    guide.appendChild(guideHead);

    const ctrlGrid = doc.createElement("div");
    ctrlGrid.className = "td-controls-grid";
    guide.appendChild(ctrlGrid);

    const tipsGrid = doc.createElement("div");
    tipsGrid.className = "td-tips-grid";
    guide.appendChild(tipsGrid);

    layout.appendChild(guide);
    overlay.appendChild(layout);

    return { overlay, sub, guide, modePill, ctrlGrid, tipsGrid };
  }

  private buildVictoryOverlay(doc: Document): {
    overlay: HTMLDivElement;
    mission: HTMLDivElement;
    stars: HTMLDivElement;
    reason: HTMLDivElement;
    time: HTMLSpanElement;
    targets: HTMLSpanElement;
    demolished: HTMLSpanElement;
    score: HTMLSpanElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "td-overlay";
    overlay.dataset["overlay"] = "victory";

    const card = doc.createElement("div");
    card.className = "td-panel td-end-card";

    const head = doc.createElement("div");
    head.className = "td-end-head";
    const headLeft = doc.createElement("div");
    const mission = doc.createElement("div");
    mission.className = "td-end-kicker";
    mission.textContent = "LEE CHEMICALS";
    const title = doc.createElement("h2");
    title.className = "td-end-title";
    title.textContent = "HEIST COMPLETE";
    headLeft.appendChild(mission);
    headLeft.appendChild(title);

    const stars = doc.createElement("div");
    stars.className = "td-end-stars";
    stars.textContent = "★★★";
    head.appendChild(headLeft);
    head.appendChild(stars);
    card.appendChild(head);

    const reason = doc.createElement("div");
    reason.className = "td-end-reason";
    reason.textContent = "ESCAPED CLEANLY!";
    card.appendChild(reason);

    const stats = doc.createElement("div");
    stats.className = "td-end-stats";
    const makeStat = (label: string, extraClass = ""): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "td-end-stat";
      const val = doc.createElement("span");
      val.className = extraClass ? `td-end-stat-val ${extraClass}` : "td-end-stat-val";
      val.textContent = "0";
      const lbl = doc.createElement("span");
      lbl.className = "td-end-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      stats.appendChild(box);
      return val;
    };
    const time = makeStat("TIME LEFT", "cyan");
    const targets = makeStat("TARGETS");
    const demolished = makeStat("DEMOLISHED");
    const score = makeStat("SCORE", "gold");
    card.appendChild(stats);

    const actions = doc.createElement("div");
    actions.className = "td-end-actions";
    const defs: readonly {
      readonly id: string;
      readonly label: string;
      readonly primary?: boolean;
      readonly action: () => void;
    }[] = [
      {
        id: "next",
        label: "NEXT MISSION",
        primary: true,
        action: () => {
          this.actions.onNextMission();
        },
      },
      {
        id: "retry",
        label: "RETRY MISSION",
        action: () => {
          this.actions.onRestartMission();
        },
      },
      {
        id: "title",
        label: "MISSION SELECT",
        action: () => {
          this.actions.onReturnToTitle();
        },
      },
      {
        id: "launcher",
        label: "RETURN TO LAUNCHER",
        action: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];
    for (const def of defs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = def.primary ? "td-btn primary" : "td-btn";
      btn.dataset["victoryAction"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        def.action();
      });
      actions.appendChild(btn);
      this.victoryButtons.push({ id: def.id, btn, action: def.action });
    }
    card.appendChild(actions);
    overlay.appendChild(card);

    return { overlay, mission, stars, reason, time, targets, demolished, score };
  }

  private buildFailedOverlay(doc: Document): {
    overlay: HTMLDivElement;
    mission: HTMLDivElement;
    reason: HTMLDivElement;
    required: HTMLSpanElement;
    optional: HTMLSpanElement;
    demolished: HTMLSpanElement;
    prepStatus: HTMLSpanElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "td-overlay";
    overlay.dataset["overlay"] = "failed";

    const card = doc.createElement("div");
    card.className = "td-panel td-end-card failed";

    const head = doc.createElement("div");
    head.className = "td-end-head";
    const headLeft = doc.createElement("div");
    const mission = doc.createElement("div");
    mission.className = "td-end-kicker";
    mission.textContent = "LEE CHEMICALS";
    const title = doc.createElement("h2");
    title.className = "td-end-title";
    title.textContent = "HEIST FAILED";
    headLeft.appendChild(mission);
    headLeft.appendChild(title);
    head.appendChild(headLeft);
    card.appendChild(head);

    const reason = doc.createElement("div");
    reason.className = "td-end-reason";
    reason.textContent = "SECURITY ARRIVED — TIME EXPIRED!";
    card.appendChild(reason);

    const stats = doc.createElement("div");
    stats.className = "td-end-stats";
    const makeStat = (label: string, extraClass = ""): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "td-end-stat";
      const val = doc.createElement("span");
      val.className = extraClass ? `td-end-stat-val ${extraClass}` : "td-end-stat-val";
      val.textContent = "0";
      const lbl = doc.createElement("span");
      lbl.className = "td-end-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      stats.appendChild(box);
      return val;
    };
    const required = makeStat("REQUIRED", "gold");
    const optional = makeStat("OPTIONAL");
    const demolished = makeStat("DEMOLISHED");
    const prepStatus = makeStat("PREP SNAPSHOT", "cyan");
    card.appendChild(stats);

    const actions = doc.createElement("div");
    actions.className = "td-end-actions";
    const defs: readonly {
      readonly id: string;
      readonly label: string;
      readonly primary?: boolean;
      readonly action: () => void;
    }[] = [
      {
        id: "retry-prep",
        label: "RETRY FROM PREP",
        primary: true,
        action: () => {
          this.actions.onRetryFromPrep();
        },
      },
      {
        id: "restart",
        label: "RESTART MISSION",
        action: () => {
          this.actions.onRestartMission();
        },
      },
      {
        id: "title",
        label: "MISSION SELECT",
        action: () => {
          this.actions.onReturnToTitle();
        },
      },
      {
        id: "launcher",
        label: "RETURN TO LAUNCHER",
        action: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];
    for (const def of defs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = def.primary ? "td-btn primary" : "td-btn";
      btn.dataset["failedAction"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!btn.disabled) {
          def.action();
        }
      });
      actions.appendChild(btn);
      this.failedButtons.push({ id: def.id, btn, action: def.action });
    }
    card.appendChild(actions);
    overlay.appendChild(card);

    return { overlay, mission, reason, required, optional, demolished, prepStatus };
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

  setMuted(muted: boolean): void {
    if (this.muted === muted) {
      return;
    }
    this.muted = muted;
    this.refreshPauseButtonLabels();
  }

  private triggerMuteToggle(): void {
    if (this.actions.onToggleMute) {
      this.actions.onToggleMute();
      return;
    }
    this.setMuted(!this.muted);
  }

  getFocusIndex(): number {
    return this.focusIndex;
  }

  setFocusIndex(index: number): void {
    const count = this.getFocusableCountForOverlay(this.currentOverlay);
    if (count <= 0) {
      this.focusIndex = 0;
      return;
    }
    const normalized = ((Math.trunc(index) % count) + count) % count;
    this.focusIndex = this.resolveEnabledFocusIndex(normalized, 1);
    this.applyFocusHighlight();
  }

  handleMenuInput(nav: HudMenuNavInput): void {
    if (this.disposed || this.currentOverlay === "none") {
      return;
    }

    if (this.currentOverlay === "title") {
      this.handleTitleNav(nav);
      return;
    }

    if (this.currentOverlay === "map") {
      if (nav.cancel || nav.altToggle || nav.confirm) {
        this.actions.onCloseMap();
      }
      return;
    }

    if (this.currentOverlay === "pause") {
      if (nav.cancel) {
        this.actions.onResume();
        return;
      }
      if (nav.up || nav.left) {
        this.moveFocus(-1);
      } else if (nav.down || nav.right) {
        this.moveFocus(1);
      }
      if (nav.confirm && !this.isFocusIndexDisabled("pause", this.focusIndex)) {
        this.activatePauseIndex(this.focusIndex);
      }
      return;
    }

    if (this.currentOverlay === "victory") {
      if (nav.cancel) {
        this.actions.onReturnToTitle();
        return;
      }
      if (nav.up) {
        this.moveFocusGridVertical(-1);
      } else if (nav.down) {
        this.moveFocusGridVertical(1);
      } else if (nav.left) {
        this.moveFocus(-1);
      } else if (nav.right) {
        this.moveFocus(1);
      }
      if (nav.confirm) {
        this.activateVictoryIndex(this.focusIndex);
      }
      return;
    }

    // Failed overlay
    if (nav.cancel) {
      this.actions.onReturnToTitle();
      return;
    }
    if (nav.up) {
      this.moveFocusGridVertical(-1);
    } else if (nav.down) {
      this.moveFocusGridVertical(1);
    } else if (nav.left) {
      this.moveFocus(-1);
    } else if (nav.right) {
      this.moveFocus(1);
    }
    if (nav.confirm && !this.isFocusIndexDisabled("failed", this.focusIndex)) {
      this.activateFailedIndex(this.focusIndex);
    }
  }

  private activatePauseIndex(index: number): void {
    const entry = this.pauseButtons[index];
    if (entry) {
      entry.action();
      return;
    }
    switch (index) {
      case 0:
        this.actions.onResume();
        break;
      case 1:
        this.actions.onRetryFromPrep();
        break;
      case 2:
        this.actions.onSavePrepSnapshot();
        break;
      case 3:
        this.actions.onRestartMission();
        break;
      case 4:
        this.triggerMuteToggle();
        break;
      case 5:
        this.actions.onReturnToTitle();
        break;
      case 6:
        this.actions.onReturnToLauncher();
        break;
    }
  }

  private activateVictoryIndex(index: number): void {
    const entry = this.victoryButtons[index];
    if (entry) {
      entry.action();
      return;
    }
    switch (index) {
      case 0:
        this.actions.onNextMission();
        break;
      case 1:
        this.actions.onRestartMission();
        break;
      case 2:
        this.actions.onReturnToTitle();
        break;
      case 3:
        this.actions.onReturnToLauncher();
        break;
    }
  }

  private activateFailedIndex(index: number): void {
    const entry = this.failedButtons[index];
    if (entry) {
      entry.action();
      return;
    }
    switch (index) {
      case 0:
        this.actions.onRetryFromPrep();
        break;
      case 1:
        this.actions.onRestartMission();
        break;
      case 2:
        this.actions.onReturnToTitle();
        break;
      case 3:
        this.actions.onReturnToLauncher();
        break;
    }
  }

  private handleTitleNav(nav: HudMenuNavInput): void {
    if (nav.cancel) {
      this.actions.onReturnToLauncher();
      return;
    }
    if (nav.altToggle) {
      this.actions.onToggleSandbox();
      return;
    }
    if (nav.left || nav.right) {
      const currIdx = Math.max(0, MISSION_ORDER.indexOf(this.currentMissionId));
      const delta = nav.right ? 1 : -1;
      const nextIdx = (currIdx + delta + MISSION_ORDER.length) % MISSION_ORDER.length;
      const nextId = MISSION_ORDER[nextIdx];
      if (nextId) {
        this.currentMissionId = nextId;
        this.actions.onSelectMission(nextId);
      }
    }
    if (nav.up) {
      this.moveFocus(-1);
    } else if (nav.down) {
      this.moveFocus(1);
    }
    if (nav.confirm) {
      switch (this.focusIndex) {
        case 0:
          this.actions.onStartMission();
          break;
        case 1:
          this.actions.onToggleSandbox();
          break;
        case 2:
          this.actions.onToggleRelaxedTimer();
          break;
        case 3:
          this.actions.onReturnToLauncher();
          break;
      }
    }
  }

  private getFocusableCountForOverlay(overlay: ActiveOverlay): number {
    switch (overlay) {
      case "title":
        return 4;
      case "pause":
        return 7;
      case "victory":
        return 4;
      case "failed":
        return 4;
      case "map":
        return 1;
      case "none":
        return 0;
    }
  }

  private isFocusIndexDisabled(overlay: ActiveOverlay, index: number): boolean {
    if (overlay === "pause") {
      if (this.pauseButtons[index]) {
        return this.pauseButtons[index].btn.disabled;
      }
      if (index === 1) return !this.currentHasPrepSnapshot;
      if (index === 2) return this.currentPhase === "alarm";
      return false;
    }
    if (overlay === "failed") {
      if (this.failedButtons[index]) {
        return this.failedButtons[index].btn.disabled;
      }
      if (index === 0) return !this.currentHasPrepSnapshot;
      return false;
    }
    return false;
  }

  private resolveEnabledFocusIndex(startIndex: number, dir: 1 | -1): number {
    const count = this.getFocusableCountForOverlay(this.currentOverlay);
    if (count <= 0) {
      return 0;
    }
    let idx = ((startIndex % count) + count) % count;
    for (let step = 0; step < count; step += 1) {
      if (!this.isFocusIndexDisabled(this.currentOverlay, idx)) {
        return idx;
      }
      idx = (idx + dir + count) % count;
    }
    return 0;
  }

  private moveFocus(delta: 1 | -1): void {
    const count = this.getFocusableCountForOverlay(this.currentOverlay);
    if (count <= 0) {
      return;
    }
    this.focusIndex = this.resolveEnabledFocusIndex(this.focusIndex + delta, delta);
    this.applyFocusHighlight();
  }

  private moveFocusGridVertical(dir: 1 | -1): void {
    const count = this.getFocusableCountForOverlay(this.currentOverlay);
    if (count <= 0) {
      return;
    }
    const target = (this.focusIndex + dir * 2 + count) % count;
    if (!this.isFocusIndexDisabled(this.currentOverlay, target)) {
      this.focusIndex = target;
    } else {
      const altCol = target ^ 1;
      if (altCol < count && !this.isFocusIndexDisabled(this.currentOverlay, altCol)) {
        this.focusIndex = altCol;
      } else {
        this.focusIndex = this.resolveEnabledFocusIndex(target, dir);
      }
    }
    this.applyFocusHighlight();
  }

  private applyFocusHighlight(): void {
    if (!this.root) {
      return;
    }
    for (let i = 0; i < this.titleActionButtons.length; i += 1) {
      this.titleActionButtons[i]?.classList.toggle(
        "focused",
        this.currentOverlay === "title" && i === this.focusIndex,
      );
    }
    for (let i = 0; i < this.pauseButtons.length; i += 1) {
      this.pauseButtons[i]?.btn.classList.toggle(
        "focused",
        this.currentOverlay === "pause" && i === this.focusIndex,
      );
    }
    for (let i = 0; i < this.victoryButtons.length; i += 1) {
      this.victoryButtons[i]?.btn.classList.toggle(
        "focused",
        this.currentOverlay === "victory" && i === this.focusIndex,
      );
    }
    for (let i = 0; i < this.failedButtons.length; i += 1) {
      this.failedButtons[i]?.btn.classList.toggle(
        "focused",
        this.currentOverlay === "failed" && i === this.focusIndex,
      );
    }
  }

  update(snapshot: HudSnapshot, sim?: TeardownSimulation): void {
    if (this.disposed) {
      return;
    }

    const prevOverlay = this.currentOverlay;
    this.currentOverlay = snapshot.overlay;
    this.currentMissionId = snapshot.missionId;
    this.currentHasPrepSnapshot = snapshot.hasPrepSnapshot;
    this.currentPhase = snapshot.phase;

    if (!this.root) {
      if (prevOverlay !== snapshot.overlay) {
        this.focusIndex = snapshot.overlay === "failed" && !snapshot.hasPrepSnapshot ? 1 : 0;
      }
      return;
    }

    const useXbox = snapshot.inputMode === "xbox";
    if (this.lastInputMode !== snapshot.inputMode) {
      this.lastInputMode = snapshot.inputMode;
      this.root.dataset["inputMode"] = snapshot.inputMode;
      this.renderInputModeStaticHints(useXbox);
    }

    // 1. Visibility transitions
    if (snapshot.mode !== this.lastVisMode || snapshot.overlay !== this.lastVisOverlay) {
      this.lastVisMode = snapshot.mode;
      this.lastVisOverlay = snapshot.overlay;
      const showActiveHud = snapshot.mode === "playing" && snapshot.overlay === "none";
      this.activeHudEl?.classList.toggle("visible", showActiveHud);
      this.titleOverlayEl?.classList.toggle("visible", snapshot.overlay === "title");
      this.mapOverlayEl?.classList.toggle("visible", snapshot.overlay === "map");
      this.pauseOverlayEl?.classList.toggle("visible", snapshot.overlay === "pause");
      this.victoryOverlayEl?.classList.toggle("visible", snapshot.overlay === "victory");
      this.failedOverlayEl?.classList.toggle("visible", snapshot.overlay === "failed");
    }

    if (prevOverlay !== snapshot.overlay) {
      if (snapshot.overlay === "failed") {
        this.syncFailedButtonEnabled(snapshot.hasPrepSnapshot);
        this.focusIndex = snapshot.hasPrepSnapshot ? 0 : 1;
      } else if (snapshot.overlay === "pause") {
        this.syncPauseButtonState(snapshot);
        this.focusIndex = 0;
      } else {
        this.focusIndex = 0;
      }
      this.applyFocusHighlight();
    }

    // 2. Alarm red pulse vignette
    this.updateAlarmVignette(snapshot);

    // 3. Overlay-specific updates
    if (snapshot.overlay === "title") {
      this.updateTitleOverlay(snapshot);
      return;
    }

    if (snapshot.overlay === "map") {
      this.updateMapOverlay(snapshot, sim);
      return;
    }

    if (snapshot.overlay === "pause") {
      this.updatePauseOverlay(snapshot, useXbox);
      return;
    }

    if (snapshot.overlay === "victory") {
      this.updateVictoryOverlay(snapshot);
      return;
    }

    if (snapshot.overlay === "failed") {
      this.updateFailedOverlay(snapshot);
      return;
    }

    // 4. Active gameplay HUD
    this.updateActiveHud(snapshot, useXbox);
  }

  private renderInputModeStaticHints(useXbox: boolean): void {
    if (!this.root) return;
    const doc = this.root.ownerDocument;

    // Top-right strip
    if (this.controlsStripEl) {
      this.controlsStripEl.textContent = "";
      const mapGrp = doc.createElement("span");
      mapGrp.className = "td-strip-group";
      if (useXbox) {
        appendInlineHintElements(doc, mapGrp, [{ glyph: "Y" }, " MAP"], { sizePx: 18 });
      } else {
        mapGrp.appendChild(createKeycap(doc, "Q"));
        const t = doc.createElement("span");
        t.textContent = "MAP";
        mapGrp.appendChild(t);
      }

      const sep = doc.createElement("span");
      sep.className = "td-strip-sep";
      sep.textContent = "•";

      const pauseGrp = doc.createElement("span");
      pauseGrp.className = "td-strip-group";
      if (useXbox) {
        appendInlineHintElements(doc, pauseGrp, [{ glyph: "MENU" }, " PAUSE"], { sizePx: 18 });
      } else {
        pauseGrp.appendChild(createKeycap(doc, "Esc"));
        const t = doc.createElement("span");
        t.textContent = "PAUSE";
        pauseGrp.appendChild(t);
      }

      this.controlsStripEl.appendChild(mapGrp);
      this.controlsStripEl.appendChild(sep);
      this.controlsStripEl.appendChild(pauseGrp);
    }

    // Hotbar cycle buttons
    if (this.cycleLeftEl) {
      this.cycleLeftEl.textContent = "";
      if (useXbox) {
        this.cycleLeftEl.appendChild(createXboxGlyphElement(doc, "LB", { sizePx: 18 }));
      } else {
        this.cycleLeftEl.appendChild(createKeycap(doc, "Shift"));
      }
    }
    if (this.cycleRightEl) {
      this.cycleRightEl.textContent = "";
      if (useXbox) {
        this.cycleRightEl.appendChild(createXboxGlyphElement(doc, "RB", { sizePx: 18 }));
      } else {
        this.cycleRightEl.appendChild(createKeycap(doc, "F"));
      }
    }

    // Title bottom hints
    if (this.titleHintsEl) {
      this.titleHintsEl.textContent = "";
      const addHint = (
        tokens: readonly InlineHintToken[],
        kbm: readonly string[],
        label: string,
      ): void => {
        const pair = doc.createElement("span");
        pair.className = "td-hint-pair";
        if (useXbox) {
          appendInlineHintElements(doc, pair, tokens, { sizePx: 18 });
        } else {
          for (const k of kbm) {
            pair.appendChild(createKeycap(doc, k));
          }
        }
        const lbl = doc.createElement("span");
        lbl.textContent = label;
        pair.appendChild(lbl);
        this.titleHintsEl?.appendChild(pair);
      };

      addHint([{ glyph: "LS" }, "/", { glyph: "DPAD" }], ["←", "→"], "SELECT HEIST");
      addHint([{ glyph: "A" }], ["Enter"], "START / TOGGLE");
      addHint([{ glyph: "Y" }], ["Q"], "SANDBOX");
      addHint([{ glyph: "B" }], ["Esc"], "LAUNCHER");
    }

    // Map close button hint
    if (this.mapCloseBtn) {
      this.mapCloseBtn.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.mapCloseBtn,
          [{ glyph: "Y" }, " / ", { glyph: "B" }, " CLOSE MAP"],
          {
            sizePx: 17,
          },
        );
      } else {
        this.mapCloseBtn.appendChild(createKeycap(doc, "Q"));
        const t = doc.createElement("span");
        t.textContent = "CLOSE MAP";
        this.mapCloseBtn.appendChild(t);
      }
    }

    // Vehicle badge driving hints (rebuilt only on input-mode switches, never on speed ticks)
    if (this.vehicleHintsEl) {
      this.vehicleHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.vehicleHintsEl,
          [{ glyph: "RT" }, " GAS • ", { glyph: "LT" }, " REV • ", { glyph: "X" }, " EXIT"],
          { sizePx: 17 },
        );
      } else {
        this.vehicleHintsEl.appendChild(createKeycap(doc, "W/S"));
        const d = doc.createElement("span");
        d.textContent = "DRIVE •";
        this.vehicleHintsEl.appendChild(d);
        this.vehicleHintsEl.appendChild(createKeycap(doc, "X"));
        const x = doc.createElement("span");
        x.textContent = "EXIT";
        this.vehicleHintsEl.appendChild(x);
      }
    }
  }

  private updateAlarmVignette(snapshot: HudSnapshot): void {
    const activeAlarm =
      snapshot.mode === "playing" && snapshot.overlay === "none" && snapshot.phase === "alarm";
    let bucket = 0;
    if (activeAlarm) {
      const pulse = 0.5 + 0.5 * Math.sin(snapshot.alarmTimeRemaining * Math.PI * 2);
      const urgency = snapshot.alarmTimeRemaining <= 15 ? 0.92 : 0.6;
      bucket = Math.round((0.28 + pulse * 0.42) * urgency * 20);
    }
    if (bucket !== this.lastAlarmVigBucket) {
      this.lastAlarmVigBucket = bucket;
      if (this.alarmVignetteEl) {
        this.alarmVignetteEl.style.opacity = (bucket / 20).toFixed(2);
      }
    }
  }

  private updateActiveHud(snapshot: HudSnapshot, useXbox: boolean): void {
    if (!this.root) return;
    const doc = this.root.ownerDocument;

    // Mission & phase
    if (snapshot.missionId !== this.lastHudMissionId || snapshot.phase !== this.lastHudPhase) {
      this.lastHudMissionId = snapshot.missionId;
      this.lastHudPhase = snapshot.phase;
      if (this.missionNameEl) {
        this.missionNameEl.textContent = snapshot.mission.title.toUpperCase();
      }
      this.missionCardEl?.classList.toggle("alarm", snapshot.phase === "alarm");
      this.missionCardEl?.classList.toggle("sandbox", snapshot.phase === "sandbox");
      if (this.phaseBadgeEl) {
        this.phaseBadgeEl.classList.toggle("alarm", snapshot.phase === "alarm");
        this.phaseBadgeEl.classList.toggle("sandbox", snapshot.phase === "sandbox");
        this.phaseBadgeEl.textContent =
          snapshot.phase === "alarm"
            ? "ALARM ACTIVE"
            : snapshot.phase === "sandbox"
              ? "SANDBOX"
              : "PLANNING";
      }
    }

    // Targets
    if (
      snapshot.requiredCollected !== this.lastReqCollected ||
      snapshot.requiredTotal !== this.lastReqTotal ||
      snapshot.optionalCollected !== this.lastOptCollected ||
      snapshot.optionalTotal !== this.lastOptTotal ||
      snapshot.canEscape !== this.lastCanEscape
    ) {
      this.lastReqCollected = snapshot.requiredCollected;
      this.lastReqTotal = snapshot.requiredTotal;
      this.lastOptCollected = snapshot.optionalCollected;
      this.lastOptTotal = snapshot.optionalTotal;
      this.lastCanEscape = snapshot.canEscape;
      this.reqPillEl?.classList.toggle("ready", snapshot.canEscape);
      this.reqDotEl?.classList.toggle("ready", snapshot.canEscape);
      if (this.reqTextEl) {
        this.reqTextEl.textContent = snapshot.canEscape
          ? "ESCAPE VAN READY!"
          : `REQUIRED ${String(snapshot.requiredCollected)}/${String(snapshot.requiredTotal)}`;
      }
      if (this.optTextEl) {
        this.optTextEl.textContent = `OPTIONAL ${String(snapshot.optionalCollected)}/${String(snapshot.optionalTotal)}`;
      }
    }

    // Timer
    const safeRemaining = Number.isFinite(snapshot.alarmTimeRemaining)
      ? Math.max(0, snapshot.alarmTimeRemaining)
      : 0;
    const tenths = snapshot.phase === "alarm" ? Math.round(safeRemaining * 10) : -1;
    const isCritical = snapshot.phase === "alarm" && safeRemaining <= 15;
    if (
      snapshot.phase !== this.lastTimerPhase ||
      tenths !== this.lastTimerTenths ||
      snapshot.alarmDuration !== this.lastTimerDuration ||
      snapshot.hasPrepSnapshot !== this.lastTimerHasPrep ||
      isCritical !== this.lastTimerCritical
    ) {
      this.lastTimerPhase = snapshot.phase;
      this.lastTimerTenths = tenths;
      this.lastTimerDuration = snapshot.alarmDuration;
      this.lastTimerHasPrep = snapshot.hasPrepSnapshot;
      this.lastTimerCritical = isCritical;
      this.timerCardEl?.classList.toggle("alarm", snapshot.phase === "alarm");
      this.timerCardEl?.classList.toggle("critical", isCritical);
      if (this.timerCaptionEl) {
        if (snapshot.phase === "alarm") {
          this.timerCaptionEl.textContent = isCritical
            ? "SECURITY SEARCHLIGHT!"
            : "ALARM COUNTDOWN";
        } else if (snapshot.phase === "sandbox") {
          this.timerCaptionEl.textContent = "FREE DEMOLITION";
        } else {
          this.timerCaptionEl.textContent = snapshot.hasPrepSnapshot
            ? "PREP PHASE • SNAPSHOT READY"
            : "PREP PHASE • NO TIMER";
        }
      }
      if (this.timerValueEl) {
        if (snapshot.phase === "alarm") {
          this.timerValueEl.textContent = formatCountdown(snapshot.alarmTimeRemaining);
        } else if (snapshot.phase === "sandbox") {
          this.timerValueEl.textContent = "NO ALARM";
        } else {
          this.timerValueEl.textContent = `${String(snapshot.alarmDuration)}.0s READY`;
        }
      }
    }

    const ratio =
      snapshot.phase === "alarm" && snapshot.alarmDuration > 0
        ? Math.max(0, Math.min(1, snapshot.alarmTimeRemaining / snapshot.alarmDuration))
        : 1;
    const fillBucket = Math.round(ratio * 200);
    if (fillBucket !== this.lastTimerFillBucket) {
      this.lastTimerFillBucket = fillBucket;
      if (this.timerFillEl) {
        this.timerFillEl.style.transform = `scaleX(${(fillBucket / 200).toFixed(3)})`;
      }
    }

    // Demolished voxels
    if (snapshot.demolishedVoxels !== this.lastDemolishedCount) {
      this.lastDemolishedCount = snapshot.demolishedVoxels;
      if (this.demolishedPillEl) {
        this.demolishedPillEl.textContent = `DEMOLISHED: ${String(snapshot.demolishedVoxels)}`;
      }
    }

    // Toast
    if (snapshot.toastText !== this.lastToastText) {
      this.lastToastText = snapshot.toastText;
      if (this.toastEl) {
        const hasToast = Boolean(snapshot.toastText);
        this.toastEl.classList.toggle("visible", hasToast);
        if (hasToast) {
          this.toastEl.textContent = snapshot.toastText ?? "";
        }
      }
    }

    // Pointer lock hint (KBM only)
    const showLockHint = !useXbox && !snapshot.pointerLocked;
    if (showLockHint !== this.lastLockHintVisible) {
      this.lastLockHintVisible = showLockHint;
      this.lockHintEl?.classList.toggle("visible", showLockHint);
    }

    // Reticle, driving hotbar toggle & plank anchor preview hint
    const isDriving = snapshot.activeVehicle !== null;
    if (isDriving !== this.lastDriving) {
      this.lastDriving = isDriving;
      this.reticleEl?.classList.toggle("driving", isDriving);
      this.hotbarWrapEl?.classList.toggle("driving", isDriving);
    }

    if (
      snapshot.plankAnchorActive !== this.lastPlankAnchorActive ||
      useXbox !== this.lastPlankHintUseXbox
    ) {
      this.lastPlankAnchorActive = snapshot.plankAnchorActive;
      this.lastPlankHintUseXbox = useXbox;
      this.reticleEl?.classList.toggle("plank", snapshot.plankAnchorActive);
      if (this.plankHintEl) {
        this.plankHintEl.classList.toggle("visible", snapshot.plankAnchorActive);
        if (snapshot.plankAnchorActive) {
          this.plankHintEl.textContent = useXbox
            ? "PLANK ANCHOR SET — RT PLACE • LT CANCEL"
            : "PLANK ANCHOR SET — LMB PLACE • RMB CANCEL";
        }
      }
    }

    // Context prompt (suppress redundant center EXIT prompt while driving — vehicle badge already shows exit key)
    const effectivePrompt =
      isDriving && snapshot.prompt?.kind === "vehicle" ? null : snapshot.prompt;
    this.updatePrompt(doc, effectivePrompt, useXbox);

    // Active vehicle badge
    this.updateVehicleBadge(snapshot.activeVehicle);

    // Tool hotbar
    this.updateHotbar(snapshot);
  }

  private updatePrompt(doc: Document, prompt: ActivePrompt | null, useXbox: boolean): void {
    if (!prompt) {
      if (this.lastPromptVisible === false) {
        return;
      }
      this.lastPromptVisible = false;
      this.lastPromptKind = null;
      this.lastPromptActionKey = null;
      this.lastPromptLabel = "";
      this.promptEl?.classList.remove("visible");
      return;
    }

    if (
      this.lastPromptVisible === true &&
      this.lastPromptKind === prompt.kind &&
      this.lastPromptActionKey === prompt.actionKey &&
      this.lastPromptLabel === prompt.label &&
      this.lastPromptUseXbox === useXbox
    ) {
      return;
    }
    this.lastPromptVisible = true;
    this.lastPromptKind = prompt.kind;
    this.lastPromptActionKey = prompt.actionKey;
    this.lastPromptLabel = prompt.label;
    this.lastPromptUseXbox = useXbox;
    if (!this.promptEl) return;

    this.promptEl.classList.add("visible");
    this.promptEl.classList.toggle("escape", prompt.kind === "escape");
    this.promptEl.classList.toggle("vehicle", prompt.kind === "vehicle");
    this.promptEl.classList.toggle("propane", prompt.kind === "propane");
    this.promptEl.textContent = "";

    const glyph: XboxGlyphId =
      prompt.actionKey === "interact" ? "X" : prompt.actionKey === "alt" ? "LT" : "RT";
    const keyLabel =
      prompt.actionKey === "interact" ? "X / R" : prompt.actionKey === "alt" ? "RMB / E" : "LMB";

    if (useXbox) {
      this.promptEl.appendChild(createXboxGlyphElement(doc, glyph, { sizePx: 20 }));
    } else {
      this.promptEl.appendChild(createKeycap(doc, keyLabel));
    }

    const text = doc.createElement("span");
    text.textContent = prompt.label;
    this.promptEl.appendChild(text);
  }

  private updateVehicleBadge(vehicle: HudSnapshot["activeVehicle"]): void {
    if (!vehicle) {
      if (this.lastVehicleVisible === false) {
        return;
      }
      this.lastVehicleVisible = false;
      this.lastVehicleId = null;
      this.lastVehicleSpeedKmh = -1;
      this.vehicleBadgeEl?.classList.remove("visible");
      return;
    }

    if (this.lastVehicleVisible !== true) {
      this.lastVehicleVisible = true;
      this.vehicleBadgeEl?.classList.add("visible");
    }
    if (this.lastVehicleId !== vehicle.id) {
      this.lastVehicleId = vehicle.id;
      if (this.vehicleLabelEl) {
        this.vehicleLabelEl.textContent = vehicle.label.toUpperCase();
      }
    }
    if (this.lastVehicleSpeedKmh !== vehicle.speedKmh) {
      this.lastVehicleSpeedKmh = vehicle.speedKmh;
      if (this.vehicleSpeedEl) {
        this.vehicleSpeedEl.textContent = `${String(vehicle.speedKmh)} KM/H`;
      }
    }
  }

  private updateHotbar(snapshot: HudSnapshot): void {
    let changed =
      !this.hotbarInitialized ||
      snapshot.selectedTool !== this.lastHotbarSelectedTool ||
      snapshot.sandbox !== this.lastHotbarSandbox;
    if (!changed) {
      for (let i = 0; i < TOOLS.length; i += 1) {
        const tool = TOOLS[i];
        if (!tool) continue;
        if (snapshot.toolAmmo[tool.id] !== this.lastToolAmmo[i]) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      return;
    }

    this.hotbarInitialized = true;
    this.lastHotbarSelectedTool = snapshot.selectedTool;
    this.lastHotbarSandbox = snapshot.sandbox;
    for (let i = 0; i < TOOLS.length; i += 1) {
      const tool = TOOLS[i];
      if (!tool) continue;
      this.lastToolAmmo[i] = snapshot.toolAmmo[tool.id];
    }

    const selectedDef = TOOL_BY_ID[snapshot.selectedTool];
    if (this.toolNameEl) {
      const ammoText = formatToolAmmo(
        snapshot.toolAmmo[snapshot.selectedTool],
        snapshot.selectedTool,
        snapshot.sandbox,
      );
      this.toolNameEl.textContent = `${String(selectedDef.slot + 1)} • ${selectedDef.label.toUpperCase()} (${ammoText})`;
    }

    for (const slot of this.hotbarSlots) {
      const active = slot.toolId === snapshot.selectedTool;
      slot.slotEl.classList.toggle("active", active);
      const rawAmmo = snapshot.toolAmmo[slot.toolId];
      slot.ammoEl.textContent = formatToolAmmo(rawAmmo, slot.toolId, snapshot.sandbox);
      slot.ammoEl.classList.toggle("empty", !snapshot.sandbox && rawAmmo !== null && rawAmmo <= 0);
    }
  }

  private updateTitleOverlay(snapshot: HudSnapshot): void {
    const progSig = MISSION_ORDER.map((id) => {
      const p = snapshot.progress[id];
      return `${p.completed ? "1" : "0"}-${String(p.bestStars)}-${String(p.bestTimeRemaining)}-${String(p.bestScore)}`;
    }).join("|");
    const sig = `${snapshot.missionId}:${snapshot.sandbox ? "1" : "0"}:${snapshot.relaxedTimer ? "1" : "0"}:${String(this.focusIndex)}:${progSig}`;
    if (sig === this.lastTitleSig) {
      return;
    }
    this.lastTitleSig = sig;

    for (const card of this.missionCards) {
      const isSelected = card.id === snapshot.missionId;
      card.btn.classList.toggle("selected", isSelected);
      const rec = snapshot.progress[card.id];
      card.starsEl.textContent = formatStarString(rec.bestStars);
      card.bestEl.textContent = rec.completed
        ? `${formatCountdown(rec.bestTimeRemaining)} • ${formatScore(rec.bestScore)}`
        : "UNPLAYED";
    }

    if (this.titleBriefingEl) {
      this.titleBriefingEl.textContent = `${snapshot.mission.title.toUpperCase()} — ${snapshot.mission.briefing}`;
    }

    if (this.titleStartBtn) {
      this.titleStartBtn.textContent = snapshot.sandbox ? "START SANDBOX" : "START HEIST";
    }
    if (this.titleSandboxBtn) {
      this.titleSandboxBtn.textContent = snapshot.sandbox ? "SANDBOX: ON" : "SANDBOX: OFF";
      this.titleSandboxBtn.classList.toggle("toggle-on", snapshot.sandbox);
    }
    if (this.titleTimerBtn) {
      this.titleTimerBtn.textContent = snapshot.relaxedTimer
        ? "ALARM: 90s RELAXED"
        : "ALARM: 60s STANDARD";
      this.titleTimerBtn.classList.toggle("toggle-on", snapshot.relaxedTimer);
    }

    this.applyFocusHighlight();
  }

  private updateMapOverlay(snapshot: HudSnapshot, sim?: TeardownSimulation): void {
    if (!this.root) return;
    const doc = this.root.ownerDocument;

    if (sim && this.mapRenderer) {
      this.mapRenderer.render(sim);
    }

    const targetsMask = sim
      ? sim.targets.map((t) => `${t.id}:${t.collected ? "1" : "0"}`).join(",")
      : `${String(snapshot.requiredCollected)}/${String(snapshot.requiredTotal)}`;
    const plankCount = sim ? sim.planks.length : 0;
    const sprayCount = sim ? sim.sprayMarks.length : 0;
    const intelSig = `${snapshot.missionId}:${String(snapshot.demolishedVoxels)}:${String(plankCount)}:${String(sprayCount)}:${targetsMask}`;
    if (intelSig === this.lastMapIntelSig) {
      return;
    }
    this.lastMapIntelSig = intelSig;

    if (this.mapSubtitleEl) {
      this.mapSubtitleEl.textContent = `${snapshot.mission.title.toUpperCase()} — ${snapshot.mission.subtitle.toUpperCase()}`;
    }
    if (this.mapStatDemolishedEl) {
      this.mapStatDemolishedEl.textContent = String(snapshot.demolishedVoxels);
    }
    if (this.mapStatPlanksEl) {
      this.mapStatPlanksEl.textContent = String(plankCount);
    }
    if (this.mapStatSprayEl) {
      this.mapStatSprayEl.textContent = String(sprayCount);
    }

    if (this.mapObjListEl && sim) {
      this.mapObjListEl.textContent = "";
      for (const target of sim.targets) {
        const row = doc.createElement("div");
        row.className = target.collected ? "td-obj-item done" : "td-obj-item";
        const name = doc.createElement("span");
        name.textContent = `${target.collected ? "✓ " : "• "}${target.label}`;
        const tag = doc.createElement("span");
        tag.className = target.required ? "td-obj-tag req" : "td-obj-tag opt";
        tag.textContent = target.required ? "REQ" : "OPT";
        row.appendChild(name);
        row.appendChild(tag);
        this.mapObjListEl.appendChild(row);
      }
    }
  }

  private syncPauseButtonState(snapshot: HudSnapshot): void {
    for (const entry of this.pauseButtons) {
      if (entry.id === "retry-prep") {
        entry.btn.disabled = !snapshot.hasPrepSnapshot;
        entry.btn.classList.toggle("disabled", !snapshot.hasPrepSnapshot);
        entry.btn.classList.toggle("cyan", snapshot.hasPrepSnapshot);
        entry.badgeEl.textContent = snapshot.hasPrepSnapshot ? "READY" : "NO SNAPSHOT";
      } else if (entry.id === "save-prep") {
        const canSave = snapshot.phase !== "alarm";
        entry.btn.disabled = !canSave;
        entry.btn.classList.toggle("disabled", !canSave);
        entry.badgeEl.textContent = canSave ? "PLANNING" : "ALARM LOCK";
      } else if (entry.id === "mute") {
        entry.labelEl.textContent = this.muted ? "UNMUTE AUDIO" : "MUTE AUDIO";
        entry.badgeEl.textContent = this.muted ? "OFF" : "ON";
      }
    }
  }

  private refreshPauseButtonLabels(): void {
    for (const entry of this.pauseButtons) {
      if (entry.id === "mute") {
        entry.labelEl.textContent = this.muted ? "UNMUTE AUDIO" : "MUTE AUDIO";
        entry.badgeEl.textContent = this.muted ? "OFF" : "ON";
      }
    }
  }

  private updatePauseOverlay(snapshot: HudSnapshot, useXbox: boolean): void {
    if (
      snapshot.missionId !== this.lastPauseMissionId ||
      snapshot.phase !== this.lastPausePhase ||
      snapshot.hasPrepSnapshot !== this.lastPauseHasPrep ||
      this.muted !== this.lastPauseMuted ||
      this.focusIndex !== this.lastPauseFocusIndex
    ) {
      this.lastPauseMissionId = snapshot.missionId;
      this.lastPausePhase = snapshot.phase;
      this.lastPauseHasPrep = snapshot.hasPrepSnapshot;
      this.lastPauseMuted = this.muted;
      this.lastPauseFocusIndex = this.focusIndex;
      if (this.pauseSubEl) {
        this.pauseSubEl.textContent = `${snapshot.mission.title.toUpperCase()} • ${snapshot.phase.toUpperCase()}`;
      }
      this.syncPauseButtonState(snapshot);
      if (this.isFocusIndexDisabled("pause", this.focusIndex)) {
        this.focusIndex = this.resolveEnabledFocusIndex(0, 1);
        this.lastPauseFocusIndex = this.focusIndex;
      }
      this.applyFocusHighlight();
    }

    if (useXbox !== this.lastPauseGuideUseXbox) {
      this.lastPauseGuideUseXbox = useXbox;
      this.renderPauseGuide(useXbox);
    }
  }

  private renderPauseGuide(useXbox: boolean): void {
    if (!this.pauseGuideEl || !this.pauseCtrlGridEl || !this.pauseTipsGridEl) {
      return;
    }
    const doc = this.pauseGuideEl.ownerDocument;
    this.pauseGuideEl.dataset["pauseControls"] = useXbox ? "xbox" : "keyboard-mouse";
    if (this.pauseModePillEl) {
      this.pauseModePillEl.textContent = useXbox ? "XBOX CONTROLLER" : "KEYBOARD & MOUSE";
    }

    this.pauseCtrlGridEl.textContent = "";
    for (const row of PAUSE_CONTROLS) {
      const rowEl = doc.createElement("div");
      rowEl.className = "td-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "td-ctrl-action";
      actionEl.textContent = row.action;

      const keysEl = doc.createElement("span");
      keysEl.className = "td-ctrl-keys";
      if (useXbox) {
        appendInlineHintElements(doc, keysEl, row.xbox, { sizePx: 18 });
      } else {
        for (let i = 0; i < row.keys.length; i += 1) {
          if (i > 0) {
            const sep = doc.createElement("span");
            sep.textContent = "/";
            keysEl.appendChild(sep);
          }
          const k = row.keys[i];
          if (k) {
            keysEl.appendChild(createKeycap(doc, k));
          }
        }
      }

      rowEl.appendChild(actionEl);
      rowEl.appendChild(keysEl);
      this.pauseCtrlGridEl.appendChild(rowEl);
    }

    this.pauseTipsGridEl.textContent = "";
    for (const tip of PAUSE_TIPS) {
      const card = doc.createElement("div");
      card.className = "td-tip-card";

      const t = doc.createElement("div");
      t.className = "td-tip-title";
      t.style.color = tip.accent;
      t.textContent = tip.title;

      const body = doc.createElement("div");
      body.className = "td-tip-body";
      if (useXbox) {
        appendInlineHintElements(doc, body, tip.xbox, { sizePx: 16, inline: true });
      } else {
        for (const part of tip.keyboard) {
          if (typeof part === "string") {
            const s = doc.createElement("span");
            s.textContent = part;
            body.appendChild(s);
          } else {
            body.appendChild(createKeycap(doc, part.key, true));
          }
        }
      }

      card.appendChild(t);
      card.appendChild(body);
      this.pauseTipsGridEl.appendChild(card);
    }
  }

  private updateVictoryOverlay(snapshot: HudSnapshot): void {
    const s = snapshot.endSummary;
    const sig = `${snapshot.missionId}:${String(s?.stars ?? 0)}:${String(s?.score ?? 0)}:${String(s?.timeRemaining ?? 0)}:${String(s?.demolishedVoxels ?? snapshot.demolishedVoxels)}:${String(this.focusIndex)}`;
    if (sig === this.lastVictorySig) {
      return;
    }
    this.lastVictorySig = sig;

    if (this.victoryMissionEl) {
      this.victoryMissionEl.textContent = `${snapshot.mission.title.toUpperCase()} — ${snapshot.mission.subtitle.toUpperCase()}`;
    }
    if (this.victoryStarsEl) {
      this.victoryStarsEl.textContent = formatStarString(s?.stars ?? 1);
    }
    if (this.victoryReasonEl) {
      this.victoryReasonEl.textContent = s?.reason ?? "ESCAPED CLEANLY!";
    }
    if (this.victoryTimeEl) {
      this.victoryTimeEl.textContent = formatCountdown(
        s?.timeRemaining ?? snapshot.alarmTimeRemaining,
      );
    }
    if (this.victoryTargetsEl) {
      const reqC = s?.requiredCollected ?? snapshot.requiredCollected;
      const reqT = s?.requiredTotal ?? snapshot.requiredTotal;
      const optC = s?.optionalCollected ?? snapshot.optionalCollected;
      const optT = s?.optionalTotal ?? snapshot.optionalTotal;
      this.victoryTargetsEl.textContent = `${String(reqC)}/${String(reqT)} + ${String(optC)}/${String(optT)}`;
    }
    if (this.victoryDemolishedEl) {
      this.victoryDemolishedEl.textContent = String(
        s?.demolishedVoxels ?? snapshot.demolishedVoxels,
      );
    }
    if (this.victoryScoreEl) {
      this.victoryScoreEl.textContent = formatScore(s?.score ?? 0);
    }
    this.applyFocusHighlight();
  }

  private syncFailedButtonEnabled(hasPrepSnapshot: boolean): void {
    const retryBtn = this.failedButtons[0];
    if (!retryBtn) return;
    retryBtn.btn.disabled = !hasPrepSnapshot;
    retryBtn.btn.classList.toggle("disabled", !hasPrepSnapshot);
  }

  private updateFailedOverlay(snapshot: HudSnapshot): void {
    const s = snapshot.endSummary;
    const sig = `${snapshot.missionId}:${s?.reason ?? ""}:${snapshot.hasPrepSnapshot ? "1" : "0"}:${String(s?.demolishedVoxels ?? snapshot.demolishedVoxels)}:${String(this.focusIndex)}`;
    if (sig === this.lastFailedSig) {
      return;
    }
    this.lastFailedSig = sig;

    this.syncFailedButtonEnabled(snapshot.hasPrepSnapshot);
    if (this.isFocusIndexDisabled("failed", this.focusIndex)) {
      this.focusIndex = this.resolveEnabledFocusIndex(1, 1);
    }

    if (this.failedMissionEl) {
      this.failedMissionEl.textContent = `${snapshot.mission.title.toUpperCase()} — ${snapshot.mission.subtitle.toUpperCase()}`;
    }
    if (this.failedReasonEl) {
      this.failedReasonEl.textContent = s?.reason ?? "SECURITY ARRIVED — TIME EXPIRED!";
    }
    if (this.failedRequiredEl) {
      const reqC = s?.requiredCollected ?? snapshot.requiredCollected;
      const reqT = s?.requiredTotal ?? snapshot.requiredTotal;
      this.failedRequiredEl.textContent = `${String(reqC)} / ${String(reqT)}`;
    }
    if (this.failedOptionalEl) {
      const optC = s?.optionalCollected ?? snapshot.optionalCollected;
      const optT = s?.optionalTotal ?? snapshot.optionalTotal;
      this.failedOptionalEl.textContent = `${String(optC)} / ${String(optT)}`;
    }
    if (this.failedDemolishedEl) {
      this.failedDemolishedEl.textContent = String(
        s?.demolishedVoxels ?? snapshot.demolishedVoxels,
      );
    }
    if (this.failedPrepStatusEl) {
      this.failedPrepStatusEl.textContent = snapshot.hasPrepSnapshot ? "READY" : "NONE";
    }
    this.applyFocusHighlight();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mapRenderer?.dispose();
    this.root?.remove();
    this.styleEl?.remove();
  }
}
