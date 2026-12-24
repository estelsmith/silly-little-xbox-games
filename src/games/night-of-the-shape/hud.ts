import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  GAME_TITLE,
  PLAYABLE_CHARACTERS,
  type NightId,
  type PlayableCharacterId,
} from "./config.ts";
import type {
  CameraPerspective,
  ContextualPrompt,
  EvilWithinTier,
  GameMode,
  HudToast,
  MenuOptionId,
  PauseOptionId,
  StalkerSimulation,
  VictoryOptionId,
} from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const VIGNETTE_BG_KILL_CAM =
  "radial-gradient(ellipse at center, rgba(150, 14, 20, 0) 52%, rgba(150, 14, 20, 0.52) 100%)";
const VIGNETTE_BG_TIER3 =
  "radial-gradient(ellipse at center, rgba(185, 16, 24, 0) 56%, rgba(185, 16, 24, 0.56) 100%)";
const VIGNETTE_BG_STALK =
  "radial-gradient(ellipse at center, rgba(180, 75, 18, 0) 56%, rgba(180, 75, 18, 0.34) 100%)";
const VIGNETTE_BG_DEFAULT =
  "radial-gradient(ellipse at center, rgba(165, 16, 22, 0) 56%, rgba(165, 16, 22, 0.48) 100%)";

const COMPASS_ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"] as const;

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
  { action: "Walk / Creep", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  { action: "Look / Orbit", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  {
    action: "Kitchen Knife Slash",
    xboxTokens: [{ glyph: "RT" }, " / ", { glyph: "X" }],
    keyboardKeys: ["LMB", "R"],
  },
  {
    action: "Stalk (Silent + Sense)",
    xboxTokens: [{ glyph: "LT" }, " / ", { glyph: "LB" }],
    keyboardKeys: ["Shift", "E"],
  },
  {
    action: "Toggle 3rd / 1st Person",
    xboxTokens: [{ glyph: "Y" }],
    keyboardKeys: ["Q"],
  },
  { action: "Pause / Resume", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "SILENT & ENVIRONMENTAL KILLS",
    colorHex: "#fb923c",
    xboxTokens: [
      "Strike unaware prey with ",
      { glyph: "RT" },
      " for a kill cam. Watch the reticle for HOOD SLAM & WALL PIN setups.",
    ],
    keyboardParts: [
      "Strike unaware prey with ",
      { key: "LMB" },
      " for a kill cam. Watch the reticle for HOOD SLAM & WALL PIN setups.",
    ],
  },
  {
    title: "FUSE BOXES & BODY DISCOVERY",
    colorHex: "#38bdf8",
    xboxTokens: [
      "Slash green breaker boxes on open houses to cut power and lure residents outside. Keep bodies off main streets!",
    ],
    keyboardParts: [
      "Slash green breaker boxes on open houses to cut power and lure residents outside. Keep bodies off main streets!",
    ],
  },
  {
    title: "EVIL WITHIN (STALK METER)",
    colorHex: "#fde047",
    xboxTokens: [
      "Hold ",
      { glyph: "LT" },
      " while watching townspeople (even through open windows) to reach Tier III Exposed for 1-hit takedowns.",
    ],
    keyboardParts: [
      "Hold ",
      { key: "Shift" },
      " while watching townspeople (even through open windows) to reach Tier III Exposed for 1-hit takedowns.",
    ],
  },
  {
    title: "WATCH PATROLS & CAUTIOUS PREY",
    colorHex: "#f87171",
    xboxTokens: [
      "Flank flashlight patrollers from behind and watch for nervous walkers glancing over their shoulder.",
    ],
    keyboardParts: [
      "Flank flashlight patrollers from behind and watch for nervous walkers glancing over their shoulder.",
    ],
  },
];

const HUD_STYLES = `
.shape-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 2;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f2f4f8;
  user-select: none;
  box-sizing: border-box;
}
.shape-hud-root * {
  box-sizing: border-box;
}
.shape-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  will-change: opacity;
  transition: opacity 160ms linear;
}
.shape-letterbox-bar {
  position: absolute;
  left: 0;
  right: 0;
  height: 58px;
  background: #04060a;
  pointer-events: none;
  display: none;
}
.shape-letterbox-bar.top {
  top: 0;
  border-bottom: 1px solid rgba(185, 28, 28, 0.35);
}
.shape-letterbox-bar.bottom {
  bottom: 0;
  border-top: 1px solid rgba(185, 28, 28, 0.35);
}
.shape-panel {
  background: rgba(10, 12, 18, 0.90);
  border: 2px solid rgba(110, 122, 148, 0.35);
  border-radius: 12px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
}
.shape-top-left {
  position: absolute;
  top: 22px;
  left: 26px;
  padding: 14px 20px;
  min-width: 268px;
}
.shape-kicker {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #9aa7bd;
}
.shape-targets-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  margin-top: 4px;
}
.shape-targets-val {
  font-size: 30px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.shape-clock {
  font-size: 18px;
  font-weight: 800;
  color: #f59e0b;
  font-variant-numeric: tabular-nums;
}
.shape-pips {
  display: flex;
  gap: 5px;
  margin-top: 10px;
}
.shape-pip {
  width: 15px;
  height: 8px;
  border-radius: 3px;
  background: #f59e0b;
  border: 1px solid rgba(255, 215, 130, 0.45);
}
.shape-pip.dead {
  background: #991b1b;
  border-color: rgba(239, 68, 68, 0.7);
}
.shape-top-right {
  position: absolute;
  top: 22px;
  right: 26px;
  padding: 14px 20px;
  min-width: 264px;
  text-align: right;
}
.shape-stance {
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #cbd5e1;
}
.shape-stance.stalking {
  color: #f59e0b;
}
.shape-stance.chase {
  color: #ef4444;
}
.shape-compass {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 700;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.shape-evil-wrap {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid rgba(110, 122, 148, 0.28);
}
.shape-evil-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.shape-evil-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #cbd5e1;
}
.shape-evil-label.draining {
  color: #fde68a;
}
.shape-evil-label.tier3 {
  color: #f87171;
}
.shape-evil-sub {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #94a3b8;
}
.shape-evil-sub.tier3 {
  color: #fca5a5;
}
.shape-evil-track {
  margin-top: 6px;
  height: 8px;
  border-radius: 5px;
  background: rgba(30, 38, 56, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.3);
  overflow: hidden;
}
.shape-evil-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(0);
  background: linear-gradient(90deg, #94a3b8, #f8fafc);
  will-change: transform;
  transition: transform 70ms linear;
}
.shape-evil-fill.draining {
  background: linear-gradient(90deg, #f59e0b, #fef08a);
}
.shape-evil-fill.tier3 {
  background: linear-gradient(90deg, #dc2626, #f87171);
}
.shape-reticle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  margin-top: -5px;
  border-radius: 50%;
  border: 2px solid rgba(240, 244, 250, 0.75);
  background: rgba(15, 18, 26, 0.4);
}
.shape-reticle.in-range {
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  border-color: #ef4444;
  background: rgba(239, 68, 68, 0.32);
}
.shape-reticle.fuse-range {
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.3);
}
.shape-reticle-prompt {
  position: absolute;
  left: 50%;
  top: calc(50% + 18px);
  transform: translateX(-50%);
  padding: 4px 12px;
  border-radius: 6px;
  background: rgba(10, 12, 18, 0.88);
  border: 1.5px solid rgba(239, 68, 68, 0.85);
  color: #fecaca;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  white-space: nowrap;
  display: none;
}
.shape-reticle-prompt.env {
  border-color: rgba(251, 146, 60, 0.92);
  color: #ffedd5;
}
.shape-reticle-prompt.fuse {
  border-color: rgba(56, 189, 248, 0.9);
  color: #e0f2fe;
}
.shape-night-picker {
  width: 310px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 4px;
  border-radius: 12px;
  background: rgba(10, 14, 24, 0.92);
  border: 2px solid rgba(148, 163, 184, 0.32);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.42);
}
.shape-night-arrow {
  width: 34px;
  height: 36px;
  border-radius: 8px;
  border: 1.5px solid rgba(148, 163, 184, 0.4);
  background: rgba(22, 30, 46, 0.94);
  color: #e2e8f0;
  font-family: inherit;
  font-size: 15px;
  font-weight: 900;
  cursor: pointer;
  pointer-events: auto;
  flex-shrink: 0;
}
.shape-night-arrow:hover {
  border-color: #ef4444;
  color: #ffffff;
}
.shape-night-meta {
  flex: 1;
  text-align: center;
  min-width: 0;
}
.shape-night-name {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #f8fafc;
}
.shape-night-name.blood {
  color: #f87171;
}
.shape-night-sub {
  margin-top: 2px;
  font-size: 11.5px;
  font-weight: 700;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.shape-rank-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin: 18px 0 18px;
  padding: 14px 20px;
  border-radius: 14px;
  background: rgba(16, 20, 32, 0.95);
  border: 1.5px solid rgba(148, 163, 184, 0.35);
}
.shape-rank-badge {
  width: 60px;
  height: 60px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36px;
  font-weight: 900;
  background: rgba(127, 29, 29, 0.92);
  border: 2px solid #f59e0b;
  color: #fef08a;
  flex-shrink: 0;
}
.shape-rank-badge.rank-A {
  border-color: #ef4444;
  color: #fecaca;
}
.shape-rank-badge.rank-B {
  background: rgba(30, 41, 59, 0.95);
  border-color: #94a3b8;
  color: #f1f5f9;
}
.shape-rank-badge.rank-C {
  background: rgba(30, 41, 59, 0.95);
  border-color: #64748b;
  color: #cbd5e1;
}
.shape-rank-details {
  text-align: left;
}
.shape-rank-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #fb923c;
}
.shape-rank-score {
  font-size: 32px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.shape-new-record {
  display: inline-block;
  margin-left: 10px;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(245, 158, 11, 0.22);
  border: 1px solid #f59e0b;
  color: #fde047;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
  vertical-align: middle;
}
.shape-toast {
  position: absolute;
  top: 26px;
  left: 50%;
  transform: translateX(-50%);
  padding: 10px 22px;
  border-radius: 10px;
  background: rgba(12, 14, 20, 0.92);
  border: 2px solid rgba(245, 158, 11, 0.65);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #fef3c7;
  display: none;
  white-space: nowrap;
}
.shape-toast.blood {
  border-color: rgba(220, 38, 38, 0.85);
  color: #fecaca;
}
.shape-toast.stealth {
  border-color: rgba(249, 115, 22, 0.88);
  color: #ffedd5;
}
.shape-toast.alert {
  border-color: rgba(239, 68, 68, 0.9);
  color: #fee2e2;
}
.shape-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(6, 8, 14, 0.72);
  pointer-events: auto;
}
.shape-overlay.visible {
  display: flex;
}
.shape-overlay.shape-sidebar-backdrop {
  background: linear-gradient(
    90deg,
    rgba(6, 10, 18, 0.76) 0%,
    rgba(6, 10, 18, 0.34) 36%,
    rgba(6, 10, 18, 0) 68%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.shape-overlay.shape-pause-backdrop {
  background: linear-gradient(
    90deg,
    rgba(6, 10, 18, 0.84) 0%,
    rgba(6, 10, 18, 0.58) 45%,
    rgba(6, 10, 18, 0.44) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.shape-sidebar-shell {
  width: 100%;
  height: 100%;
  padding: 48px 56px 52px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.shape-pause-shell {
  width: 100%;
  height: 100%;
  padding: 48px 48px 52px 56px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 36px;
}
.shape-pause-left {
  width: 310px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.shape-sidebar-title {
  margin: 0;
  font-size: 52px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #ffffff;
  line-height: 1.06;
  text-shadow: 0 4px 20px rgba(0, 0, 0, 0.8);
}
.shape-sidebar-menu {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.shape-sidebar-btn {
  width: 310px;
  min-height: 54px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  border-radius: 12px;
  background: rgba(12, 16, 26, 0.92);
  border: 2px solid rgba(148, 163, 184, 0.35);
  color: #f1f5f9;
  font-family: inherit;
  font-size: 18px;
  font-weight: 800;
  text-align: left;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.42);
}
.shape-sidebar-btn.selected {
  background: rgba(127, 24, 28, 0.94);
  border-color: #ef4444;
  color: #ffffff;
  box-shadow: 0 0 22px rgba(239, 68, 68, 0.38);
}
.shape-pause-guide {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  align-self: center;
}
.shape-guide-card {
  background: rgba(14, 20, 34, 0.94);
  border: 1.5px solid rgba(71, 85, 105, 0.85);
  border-radius: 14px;
  padding: 22px 24px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);
}
.shape-guide-heading {
  text-align: center;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 1px;
  margin-bottom: 18px;
}
.shape-guide-heading.controls {
  color: #fde047;
}
.shape-guide-heading.howto {
  color: #fb923c;
}
.shape-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.shape-ctrl-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.shape-ctrl-action {
  font-size: 16px;
  font-weight: 700;
  color: #f1f5f9;
  white-space: nowrap;
}
.shape-ctrl-dots {
  flex: 1;
  border-bottom: 2px dotted rgba(148, 163, 184, 0.25);
  transform: translateY(2px);
}
.shape-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #94a3b8;
  font-size: 14px;
  font-weight: 700;
}
.shape-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.96);
  border: 1.5px solid rgba(148, 163, 184, 0.6);
  color: #f8fafc;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 1.3;
}
.shape-keycap.inline {
  padding: 1px 6px;
  font-size: 12px;
  margin: 0 2px;
  vertical-align: baseline;
}
.shape-tip-list {
  display: flex;
  flex-direction: column;
  gap: 15px;
}
.shape-tip-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.7px;
  margin-bottom: 4px;
}
.shape-tip-body {
  font-size: 14.5px;
  font-weight: 600;
  color: #cbd5e1;
  line-height: 1.48;
}
.shape-menu-card {
  width: 680px;
  padding: 36px 42px;
  background: rgba(11, 13, 20, 0.95);
  border: 2px solid rgba(185, 28, 28, 0.55);
  border-radius: 18px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.75);
  text-align: center;
}
.shape-eyebrow {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 3.2px;
  text-transform: uppercase;
  color: #f97316;
}
.shape-title {
  margin: 10px 0 0;
  font-size: 46px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f8fafc;
}
.shape-btn-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
}
.shape-btn {
  width: 360px;
  padding: 15px 24px;
  border-radius: 12px;
  border: 2px solid rgba(100, 116, 139, 0.55);
  background: rgba(22, 27, 39, 0.96);
  color: #e2e8f0;
  font-size: 19px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.shape-btn.selected {
  border-color: #ef4444;
  background: linear-gradient(180deg, rgba(153, 27, 27, 0.95), rgba(107, 17, 22, 0.98));
  color: #ffffff;
  box-shadow: 0 0 22px rgba(239, 68, 68, 0.42);
}
.shape-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin: 0 0 22px;
}
.shape-stat-box {
  background: rgba(18, 22, 32, 0.95);
  border: 1px solid rgba(100, 116, 139, 0.35);
  border-radius: 12px;
  padding: 14px 12px;
}
.shape-stat-val {
  font-size: 28px;
  font-weight: 900;
  color: #f8fafc;
  font-variant-numeric: tabular-nums;
}
.shape-stat-lbl {
  margin-top: 4px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #94a3b8;
}
.shape-overlay.shape-char-backdrop {
  background: linear-gradient(
    180deg,
    rgba(6, 10, 18, 0.68) 0%,
    rgba(6, 10, 18, 0) 24%,
    rgba(6, 10, 18, 0) 68%,
    rgba(6, 10, 18, 0.84) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.shape-char-shell {
  width: 100%;
  height: 100%;
  padding: 28px 56px 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
}
.shape-char-title {
  margin: 0;
  font-size: 42px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 1.06;
  text-shadow: 0 4px 20px rgba(0, 0, 0, 0.85);
}
.shape-char-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.shape-char-cards {
  display: flex;
  justify-content: center;
  gap: 36px;
}
.shape-char-card {
  width: 256px;
  padding: 10px 16px;
  border-radius: 12px;
  background: rgba(12, 16, 26, 0.86);
  border: 2px solid rgba(148, 163, 184, 0.34);
  color: #e2e8f0;
  font-family: inherit;
  text-align: center;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
  transition:
    transform 160ms ease-out,
    border-color 160ms ease-out,
    background 160ms ease-out,
    box-shadow 160ms ease-out;
}
.shape-char-card.selected {
  background: rgba(127, 24, 28, 0.92);
  border-color: #ef4444;
  color: #ffffff;
  transform: translateY(-4px);
  box-shadow: 0 0 26px rgba(239, 68, 68, 0.44);
}
.shape-char-name {
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #ffffff;
}
.shape-char-weapon {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #fb923c;
}
.shape-char-card.selected .shape-char-weapon {
  color: #fde68a;
}
.shape-char-tagline {
  margin-top: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: #cbd5e1;
}
.shape-char-actions {
  display: flex;
  justify-content: center;
  gap: 14px;
}
.shape-char-action-btn {
  min-width: 156px;
  padding: 10px 22px;
  border-radius: 10px;
  border: 2px solid rgba(148, 163, 184, 0.38);
  background: rgba(14, 18, 28, 0.9);
  color: #e2e8f0;
  font-family: inherit;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.shape-char-action-btn.primary {
  border-color: #ef4444;
  background: rgba(127, 24, 28, 0.94);
  color: #ffffff;
  box-shadow: 0 0 18px rgba(239, 68, 68, 0.32);
}
`;

export function formatNightClock(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function directionArrowIndex(angleDiff: number): number {
  const deg = (angleDiff * 180) / Math.PI;
  if (deg >= -22.5 && deg < 22.5) return 0;
  if (deg >= 22.5 && deg < 67.5) return 1;
  if (deg >= 67.5 && deg < 112.5) return 2;
  if (deg >= 112.5 && deg < 157.5) return 3;
  if (deg >= -67.5 && deg < -22.5) return 7;
  if (deg >= -112.5 && deg < -67.5) return 6;
  if (deg >= -157.5 && deg < -112.5) return 5;
  return 4;
}

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "shape-keycap inline" : "shape-keycap";
  el.textContent = label;
  return el;
}

export class StalkerHud {
  private readonly sim: StalkerSimulation;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  private readonly vignetteEl: HTMLDivElement | null = null;
  private readonly letterboxTopEl: HTMLDivElement | null = null;
  private readonly letterboxBottomEl: HTMLDivElement | null = null;
  private readonly gameplayLayer: HTMLDivElement | null = null;
  private readonly targetsKickerEl: HTMLDivElement | null = null;
  private readonly targetsValEl: HTMLDivElement | null = null;
  private readonly clockEl: HTMLDivElement | null = null;
  private readonly pips: HTMLDivElement[] = [];
  private readonly stanceKickerEl: HTMLDivElement | null = null;
  private readonly stanceEl: HTMLDivElement | null = null;
  private readonly compassEl: HTMLDivElement | null = null;
  private readonly evilLabelEl: HTMLDivElement | null = null;
  private readonly evilSubEl: HTMLDivElement | null = null;
  private readonly evilFillEl: HTMLDivElement | null = null;
  private readonly reticleEl: HTMLDivElement | null = null;
  private readonly reticlePromptEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  private readonly menuOverlay: HTMLDivElement | null = null;
  private readonly menuButtons: HTMLButtonElement[] = [];
  private readonly nightNameEl: HTMLDivElement | null = null;
  private readonly nightSubEl: HTMLDivElement | null = null;
  private readonly characterSelectOverlay: HTMLDivElement | null = null;
  private readonly characterCards: {
    readonly id: PlayableCharacterId;
    readonly el: HTMLButtonElement;
  }[] = [];
  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;
  private readonly victoryOverlay: HTMLDivElement | null = null;
  private readonly victoryButtons: {
    readonly id: VictoryOptionId;
    readonly el: HTMLButtonElement;
  }[] = [];
  private readonly victoryEyebrowEl: HTMLDivElement | null = null;
  private readonly victoryRankBadgeEl: HTMLDivElement | null = null;
  private readonly victoryRankTitleEl: HTMLDivElement | null = null;
  private readonly victoryScoreTextEl: HTMLSpanElement | null = null;
  private readonly victoryNewRecordEl: HTMLSpanElement | null = null;
  private readonly victoryTimeEl: HTMLDivElement | null = null;
  private readonly victoryStealthEl: HTMLDivElement | null = null;
  private readonly victoryEnvEl: HTMLDivElement | null = null;
  private readonly victoryAlertsEl: HTMLDivElement | null = null;

  private lastMode: GameMode | null = null;
  private lastKillCamActive: boolean | null = null;
  private lastPauseUseXbox: boolean | null = null;
  private lastPauseCharacterId: PlayableCharacterId | null = null;
  private lastMenuNightId: NightId | -1 = -1;
  private lastMenuRecordRank = "";
  private lastMenuRecordScore = -1;
  private lastMenuSelectedIndex = -1;
  private lastCharPreviewIndex = -1;
  private lastPauseSelectedIndex = -1;
  private lastVictoryBtnNightId: NightId | -1 = -1;
  private lastVictoryBtnSelectedId: VictoryOptionId | null = null;
  private lastVictoryNightId: NightId | -1 = -1;
  private lastVictoryRank = "";
  private lastVictoryScore = -1;
  private lastVictoryNewRecord: boolean | null = null;
  private lastVictoryClockSec = -1;
  private lastVictoryStealth = -1;
  private lastVictoryEnv = -1;
  private lastVictoryFuse = -1;
  private lastVictoryChases = -1;
  private lastVictoryBodies = -1;
  private lastVignetteBg = "";
  private lastVignetteOpacityBucket = -1;
  private lastPlayingNightId: NightId | -1 = -1;
  private lastStanceCharacterId: PlayableCharacterId | null = null;
  private lastRemainingCount = -1;
  private lastTotalCount = -1;
  private lastEliminatedMask = -1;
  private lastClockWholeSec = -1;
  private lastStanceMode: "chase" | "stalking" | "prowling" | null = null;
  private lastStanceCameraMode: CameraPerspective | null = null;
  private lastCompassDistMeters = -2;
  private lastCompassArrowIdx = -1;
  private lastEvilTier: EvilWithinTier | 0 = 0;
  private lastEvilDraining = false;
  private lastEvilPct = -1;
  private lastEvilTier3Sec = -1;
  private lastPrompt: ContextualPrompt | null | undefined = undefined;
  private lastToastRef: HudToast | null | undefined = undefined;
  private lastToastTone = "";
  private lastToastText = "";
  private disposed = false;

  constructor(container: HTMLElement, sim: StalkerSimulation) {
    this.sim = sim;

    const doc = container.ownerDocument;
    if (typeof container.appendChild !== "function") {
      this.styleEl = null;
      this.root = null;
      return;
    }

    // Headless unit test stubs may return plain objects lacking classList/appendChild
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
    root.className = "shape-hud-root";
    container.appendChild(root);
    this.root = root;

    // Heartbeat / Stalk crimson edge vignette
    const vignette = doc.createElement("div");
    vignette.className = "shape-vignette";
    root.appendChild(vignette);
    this.vignetteEl = vignette;

    // Cinematic letterbox bars shown during 3rd-person silent kill cams
    const lbTop = doc.createElement("div");
    lbTop.className = "shape-letterbox-bar top";
    lbTop.dataset["killCamLetterbox"] = "true";
    const lbBottom = doc.createElement("div");
    lbBottom.className = "shape-letterbox-bar bottom";
    root.appendChild(lbTop);
    root.appendChild(lbBottom);
    this.letterboxTopEl = lbTop;
    this.letterboxBottomEl = lbBottom;

    // --- Live Gameplay HUD (clean, zero controller hint clutter) ---
    const gameplay = doc.createElement("div");
    gameplay.style.position = "absolute";
    gameplay.style.inset = "0";
    root.appendChild(gameplay);
    this.gameplayLayer = gameplay;

    const topLeft = doc.createElement("div");
    topLeft.className = "shape-panel shape-top-left";
    const kicker = doc.createElement("div");
    kicker.className = "shape-kicker";
    kicker.textContent = "HOLLOWBROOK • NIGHT 1";
    topLeft.appendChild(kicker);
    this.targetsKickerEl = kicker;

    const targetsRow = doc.createElement("div");
    targetsRow.className = "shape-targets-row";
    const targetsVal = doc.createElement("div");
    targetsVal.className = "shape-targets-val";
    const clock = doc.createElement("div");
    clock.className = "shape-clock";
    targetsRow.appendChild(targetsVal);
    targetsRow.appendChild(clock);
    topLeft.appendChild(targetsRow);

    const pipsWrap = doc.createElement("div");
    pipsWrap.className = "shape-pips";
    for (let i = 0; i < sim.townspeople.length; i += 1) {
      const pip = doc.createElement("div");
      pip.className = "shape-pip";
      pipsWrap.appendChild(pip);
      this.pips.push(pip);
    }
    topLeft.appendChild(pipsWrap);
    gameplay.appendChild(topLeft);
    this.targetsValEl = targetsVal;
    this.clockEl = clock;

    const topRight = doc.createElement("div");
    topRight.className = "shape-panel shape-top-right";
    const stanceKicker = doc.createElement("div");
    stanceKicker.className = "shape-kicker";
    stanceKicker.textContent = "THE SHAPE";
    topRight.appendChild(stanceKicker);
    this.stanceKickerEl = stanceKicker;

    const stance = doc.createElement("div");
    stance.className = "shape-stance";
    topRight.appendChild(stance);
    const compass = doc.createElement("div");
    compass.className = "shape-compass";
    topRight.appendChild(compass);

    const evilWrap = doc.createElement("div");
    evilWrap.className = "shape-evil-wrap";
    const evilRow = doc.createElement("div");
    evilRow.className = "shape-evil-row";
    const evilLabel = doc.createElement("div");
    evilLabel.className = "shape-evil-label";
    const evilSub = doc.createElement("div");
    evilSub.className = "shape-evil-sub";
    evilRow.appendChild(evilLabel);
    evilRow.appendChild(evilSub);
    const evilTrack = doc.createElement("div");
    evilTrack.className = "shape-evil-track";
    const evilFill = doc.createElement("div");
    evilFill.className = "shape-evil-fill";
    evilTrack.appendChild(evilFill);
    evilWrap.appendChild(evilRow);
    evilWrap.appendChild(evilTrack);
    topRight.appendChild(evilWrap);

    gameplay.appendChild(topRight);
    this.stanceEl = stance;
    this.compassEl = compass;
    this.evilLabelEl = evilLabel;
    this.evilSubEl = evilSub;
    this.evilFillEl = evilFill;

    const reticle = doc.createElement("div");
    reticle.className = "shape-reticle";
    gameplay.appendChild(reticle);
    this.reticleEl = reticle;

    const reticlePrompt = doc.createElement("div");
    reticlePrompt.className = "shape-reticle-prompt";
    reticlePrompt.dataset["contextualPrompt"] = "true";
    gameplay.appendChild(reticlePrompt);
    this.reticlePromptEl = reticlePrompt;

    const toast = doc.createElement("div");
    toast.className = "shape-toast";
    gameplay.appendChild(toast);
    this.toastEl = toast;

    // --- Main Menu / Title Screen (clean sidebar mirroring I'm Diggin' Your Hole) ---
    const menuOverlay = doc.createElement("div");
    menuOverlay.className = "shape-overlay shape-sidebar-backdrop";
    const menuShell = doc.createElement("div");
    menuShell.className = "shape-sidebar-shell";

    const title = doc.createElement("h1");
    title.className = "shape-sidebar-title";
    title.textContent = GAME_TITLE;
    menuShell.appendChild(title);

    const menuStack = doc.createElement("div");
    menuStack.className = "shape-sidebar-menu";

    // Compact Night selector (Night 1: Hollowbrook Eve / Night 2: Curfew Watch / Night 3: Blood Moon)
    const nightPicker = doc.createElement("div");
    nightPicker.className = "shape-night-picker";
    nightPicker.dataset["nightPicker"] = "true";

    const prevNightBtn = doc.createElement("button");
    prevNightBtn.type = "button";
    prevNightBtn.tabIndex = -1;
    prevNightBtn.className = "shape-night-arrow";
    prevNightBtn.dataset["nightPrev"] = "true";
    prevNightBtn.textContent = "◀";
    prevNightBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.sim.cycleNight(-1);
    });

    const nightMeta = doc.createElement("div");
    nightMeta.className = "shape-night-meta";
    const nightName = doc.createElement("div");
    nightName.className = "shape-night-name";
    const nightSub = doc.createElement("div");
    nightSub.className = "shape-night-sub";
    nightMeta.appendChild(nightName);
    nightMeta.appendChild(nightSub);
    this.nightNameEl = nightName;
    this.nightSubEl = nightSub;

    const nextNightBtn = doc.createElement("button");
    nextNightBtn.type = "button";
    nextNightBtn.tabIndex = -1;
    nextNightBtn.className = "shape-night-arrow";
    nextNightBtn.dataset["nightNext"] = "true";
    nextNightBtn.textContent = "▶";
    nextNightBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.sim.cycleNight(1);
    });

    nightPicker.appendChild(prevNightBtn);
    nightPicker.appendChild(nightMeta);
    nightPicker.appendChild(nextNightBtn);
    menuStack.appendChild(nightPicker);

    const menuDefs: readonly { readonly id: MenuOptionId; readonly label: string }[] = [
      { id: "start", label: "Begin the Hunt" },
      { id: "character", label: "Choose Character" },
      { id: "launcher", label: "Return to Launcher" },
    ];
    for (let idx = 0; idx < menuDefs.length; idx += 1) {
      const def = menuDefs[idx];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "shape-sidebar-btn";
      btn.dataset["menuOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.sim.setMenuSelectedIndex(idx);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sim.menuSelectedIndex = idx;
        this.sim.activateMenuOption(def.id);
      });
      menuStack.appendChild(btn);
      this.menuButtons.push(btn);
    }
    menuShell.appendChild(menuStack);
    menuOverlay.appendChild(menuShell);
    root.appendChild(menuOverlay);
    this.menuOverlay = menuOverlay;

    // --- 3D Side-by-Side Character Select Overlay ---
    const charOverlay = doc.createElement("div");
    charOverlay.className = "shape-overlay shape-char-backdrop";
    charOverlay.dataset["characterSelect"] = "true";
    const charShell = doc.createElement("div");
    charShell.className = "shape-char-shell";

    const charTitle = doc.createElement("h2");
    charTitle.className = "shape-char-title";
    charTitle.textContent = "Choose Character";
    charShell.appendChild(charTitle);

    const charBottom = doc.createElement("div");
    charBottom.className = "shape-char-bottom";

    const charCards = doc.createElement("div");
    charCards.className = "shape-char-cards";
    for (let idx = 0; idx < PLAYABLE_CHARACTERS.length; idx += 1) {
      const spec = PLAYABLE_CHARACTERS[idx];
      if (!spec) continue;
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "shape-char-card";
      card.dataset["characterCard"] = spec.id;

      const nameEl = doc.createElement("div");
      nameEl.className = "shape-char-name";
      nameEl.textContent = spec.displayName;
      card.appendChild(nameEl);

      const weaponEl = doc.createElement("div");
      weaponEl.className = "shape-char-weapon";
      weaponEl.textContent = spec.weaponName;
      card.appendChild(weaponEl);

      const tagEl = doc.createElement("div");
      tagEl.className = "shape-char-tagline";
      tagEl.textContent = spec.tagline;
      card.appendChild(tagEl);

      card.addEventListener("mouseenter", () => {
        this.sim.setCharacterPreviewIndex(idx);
      });
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.sim.characterPreviewIndex !== idx) {
          this.sim.setCharacterPreviewIndex(idx);
        } else {
          this.sim.confirmCharacterSelection();
        }
      });

      charCards.appendChild(card);
      this.characterCards.push({ id: spec.id, el: card });
    }
    charBottom.appendChild(charCards);

    const charActions = doc.createElement("div");
    charActions.className = "shape-char-actions";
    const selectBtn = doc.createElement("button");
    selectBtn.type = "button";
    selectBtn.tabIndex = -1;
    selectBtn.className = "shape-char-action-btn primary";
    selectBtn.dataset["characterConfirm"] = "true";
    selectBtn.textContent = "Select";
    selectBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.sim.confirmCharacterSelection();
    });
    const backBtn = doc.createElement("button");
    backBtn.type = "button";
    backBtn.tabIndex = -1;
    backBtn.className = "shape-char-action-btn";
    backBtn.dataset["characterBack"] = "true";
    backBtn.textContent = "Back";
    backBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.sim.cancelCharacterSelection();
    });
    charActions.appendChild(selectBtn);
    charActions.appendChild(backBtn);
    charBottom.appendChild(charActions);

    charShell.appendChild(charBottom);
    charOverlay.appendChild(charShell);
    root.appendChild(charOverlay);
    this.characterSelectOverlay = charOverlay;

    // --- Pause Screen (bottom-left buttons + right Controls & How to Play cards) ---
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "shape-overlay shape-pause-backdrop";
    const pauseShell = doc.createElement("div");
    pauseShell.className = "shape-pause-shell";

    const pauseLeft = doc.createElement("div");
    pauseLeft.className = "shape-pause-left";
    const pauseTitle = doc.createElement("h2");
    pauseTitle.className = "shape-sidebar-title";
    pauseTitle.textContent = "PAUSED";
    pauseLeft.appendChild(pauseTitle);

    const pauseActions = doc.createElement("div");
    pauseActions.className = "shape-sidebar-menu";
    const pauseDefs: readonly { readonly id: PauseOptionId; readonly label: string }[] = [
      { id: "resume", label: "Resume" },
      { id: "restart", label: "Restart Night" },
      { id: "menu", label: "Main Menu" },
    ];
    for (let idx = 0; idx < pauseDefs.length; idx += 1) {
      const def = pauseDefs[idx];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "shape-sidebar-btn";
      btn.dataset["pauseOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.sim.setPauseSelectedIndex(idx);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sim.pauseSelectedIndex = idx;
        this.sim.activatePauseOption(def.id);
      });
      pauseActions.appendChild(btn);
      this.pauseButtons.push(btn);
    }
    pauseLeft.appendChild(pauseActions);
    pauseShell.appendChild(pauseLeft);

    const pauseGuide = doc.createElement("div");
    pauseGuide.className = "shape-pause-guide";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "shape-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlHead = doc.createElement("div");
    ctrlHead.className = "shape-guide-heading controls";
    ctrlHead.textContent = "CONTROLS";
    ctrlCard.appendChild(ctrlHead);
    const ctrlList = doc.createElement("div");
    ctrlList.className = "shape-ctrl-list";
    ctrlCard.appendChild(ctrlList);
    this.pauseCtrlListEl = ctrlList;
    pauseGuide.appendChild(ctrlCard);

    const howToCard = doc.createElement("div");
    howToCard.className = "shape-guide-card";
    const howToHead = doc.createElement("div");
    howToHead.className = "shape-guide-heading howto";
    howToHead.textContent = "HOW TO PLAY";
    howToCard.appendChild(howToHead);
    const tipList = doc.createElement("div");
    tipList.className = "shape-tip-list";
    howToCard.appendChild(tipList);
    this.pauseTipListEl = tipList;
    pauseGuide.appendChild(howToCard);

    pauseShell.appendChild(pauseGuide);
    pauseOverlay.appendChild(pauseShell);
    root.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;

    // --- Victory Modal ---
    const victoryOverlay = doc.createElement("div");
    victoryOverlay.className = "shape-overlay";
    const vicCard = doc.createElement("div");
    vicCard.className = "shape-menu-card";

    const vicEyebrow = doc.createElement("div");
    vicEyebrow.className = "shape-eyebrow";
    vicEyebrow.textContent = "HOLLOWBROOK FALLS SILENT";
    vicCard.appendChild(vicEyebrow);
    this.victoryEyebrowEl = vicEyebrow;

    const vicTitle = doc.createElement("h2");
    vicTitle.className = "shape-title";
    vicTitle.textContent = "THE NIGHT IS YOURS";
    vicCard.appendChild(vicTitle);

    const rankBanner = doc.createElement("div");
    rankBanner.className = "shape-rank-banner";
    const rankBadge = doc.createElement("div");
    rankBadge.className = "shape-rank-badge";
    rankBadge.dataset["victoryRank"] = "true";
    const rankDetails = doc.createElement("div");
    rankDetails.className = "shape-rank-details";
    const rankTitle = doc.createElement("div");
    rankTitle.className = "shape-rank-title";
    const rankScore = doc.createElement("div");
    rankScore.className = "shape-rank-score";
    rankScore.dataset["victoryScore"] = "true";
    const rankScoreText = doc.createElement("span");
    const newRecordBadge = doc.createElement("span");
    newRecordBadge.className = "shape-new-record";
    newRecordBadge.textContent = "NEW RECORD";
    newRecordBadge.style.display = "none";
    rankScore.appendChild(rankScoreText);
    rankScore.appendChild(newRecordBadge);
    rankDetails.appendChild(rankTitle);
    rankDetails.appendChild(rankScore);
    rankBanner.appendChild(rankBadge);
    rankBanner.appendChild(rankDetails);
    vicCard.appendChild(rankBanner);
    this.victoryRankBadgeEl = rankBadge;
    this.victoryRankTitleEl = rankTitle;
    this.victoryScoreTextEl = rankScoreText;
    this.victoryNewRecordEl = newRecordBadge;

    const statsGrid = doc.createElement("div");
    statsGrid.className = "shape-stats-grid";

    const makeStat = (label: string): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "shape-stat-box";
      const val = doc.createElement("div");
      val.className = "shape-stat-val";
      const lbl = doc.createElement("div");
      lbl.className = "shape-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      statsGrid.appendChild(box);
      return val;
    };
    this.victoryTimeEl = makeStat("Night Time");
    this.victoryStealthEl = makeStat("Stealth Kills");
    this.victoryEnvEl = makeStat("Env / Power");
    this.victoryAlertsEl = makeStat("Alerts / Found");
    vicCard.appendChild(statsGrid);

    const vicStack = doc.createElement("div");
    vicStack.className = "shape-btn-stack";
    const vicDefs: readonly { readonly id: VictoryOptionId; readonly label: string }[] = [
      { id: "next", label: "Next Night" },
      { id: "restart", label: "Hunt Again" },
      { id: "menu", label: "Main Menu" },
    ];
    for (const def of vicDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "shape-btn";
      btn.dataset["victoryOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        const opts = this.sim.getVictoryOptions();
        const optIdx = opts.indexOf(def.id);
        if (optIdx >= 0) {
          this.sim.setVictorySelectedIndex(optIdx);
        }
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const opts = this.sim.getVictoryOptions();
        const optIdx = opts.indexOf(def.id);
        if (optIdx >= 0) {
          this.sim.victorySelectedIndex = optIdx;
        }
        this.sim.activateVictoryOption(def.id);
      });
      vicStack.appendChild(btn);
      this.victoryButtons.push({ id: def.id, el: btn });
    }
    vicCard.appendChild(vicStack);
    victoryOverlay.appendChild(vicCard);
    root.appendChild(victoryOverlay);
    this.victoryOverlay = victoryOverlay;
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (!this.root) {
      return;
    }
    const scaleX = fittedWidth / LOGICAL_W;
    const scaleY = fittedHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  private renderPauseGuide(useXboxControls: boolean): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) {
      return;
    }
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXboxControls ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    for (const row of PAUSE_CONTROL_ROWS) {
      const rowEl = doc.createElement("div");
      rowEl.className = "shape-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "shape-ctrl-action";
      actionEl.textContent =
        row.action === "Kitchen Knife Slash"
          ? `${this.sim.getSelectedCharacterSpec().weaponName} Slash`
          : row.action;
      rowEl.appendChild(actionEl);

      const dotsEl = doc.createElement("span");
      dotsEl.className = "shape-ctrl-dots";
      rowEl.appendChild(dotsEl);

      const keysEl = doc.createElement("span");
      keysEl.className = "shape-ctrl-keys";
      if (useXboxControls) {
        appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 22 });
      } else {
        for (let i = 0; i < row.keyboardKeys.length; i += 1) {
          if (i > 0) {
            const sep = doc.createElement("span");
            sep.textContent = "/";
            keysEl.appendChild(sep);
          }
          const keyLabel = row.keyboardKeys[i];
          if (keyLabel) {
            keysEl.appendChild(createKeycap(doc, keyLabel));
          }
        }
      }
      rowEl.appendChild(keysEl);
      this.pauseCtrlListEl.appendChild(rowEl);
    }

    for (const tip of PAUSE_TIPS) {
      const item = doc.createElement("div");
      const titleEl = doc.createElement("div");
      titleEl.className = "shape-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "shape-tip-body";
      if (useXboxControls) {
        appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 18, inline: true });
      } else {
        for (const part of tip.keyboardParts) {
          if (typeof part === "string") {
            const span = doc.createElement("span");
            span.textContent = part;
            bodyEl.appendChild(span);
          } else {
            bodyEl.appendChild(createKeycap(doc, part.key, true));
          }
        }
      }
      item.appendChild(bodyEl);
      this.pauseTipListEl.appendChild(item);
    }
  }

  update(useXboxControls: boolean): void {
    if (this.disposed || !this.root) {
      return;
    }
    const sim = this.sim;

    const killCamActive = sim.mode === "playing" && sim.activeKillCam !== null;
    if (this.lastMode !== sim.mode || this.lastKillCamActive !== killCamActive) {
      this.lastMode = sim.mode;
      this.lastKillCamActive = killCamActive;
      if (this.gameplayLayer) {
        this.gameplayLayer.style.display =
          sim.mode === "playing" && !killCamActive ? "block" : "none";
      }
      if (this.letterboxTopEl && this.letterboxBottomEl) {
        const lbDisplay = killCamActive ? "block" : "none";
        this.letterboxTopEl.style.display = lbDisplay;
        this.letterboxBottomEl.style.display = lbDisplay;
      }
      this.menuOverlay?.classList.toggle("visible", sim.mode === "menu");
      this.characterSelectOverlay?.classList.toggle("visible", sim.mode === "character-select");
      this.pauseOverlay?.classList.toggle("visible", sim.mode === "paused");
      this.victoryOverlay?.classList.toggle("visible", sim.mode === "victory");
    }

    if (killCamActive) {
      this.setVignette(VIGNETTE_BG_KILL_CAM, 45);
      return;
    }

    if (sim.mode === "menu") {
      const preset = sim.getNightPreset();
      const rec = sim.nightRecords[preset.id];
      const recRank = rec?.bestRank ?? "";
      const recScore = rec?.bestScore ?? -1;
      if (
        preset.id !== this.lastMenuNightId ||
        recRank !== this.lastMenuRecordRank ||
        recScore !== this.lastMenuRecordScore
      ) {
        this.lastMenuNightId = preset.id;
        this.lastMenuRecordRank = recRank;
        this.lastMenuRecordScore = recScore;
        if (this.nightNameEl) {
          this.nightNameEl.textContent = `${preset.name} • ${preset.subtitle}`;
          this.nightNameEl.className = preset.bloodMoon
            ? "shape-night-name blood"
            : "shape-night-name";
        }
        if (this.nightSubEl) {
          this.nightSubEl.textContent = rec
            ? `${String(preset.targetCount)} Targets • Best ${rec.bestRank} (${rec.bestScore.toLocaleString()})`
            : `${String(preset.targetCount)} Targets`;
        }
      }
      if (this.lastMenuSelectedIndex !== sim.menuSelectedIndex) {
        this.lastMenuSelectedIndex = sim.menuSelectedIndex;
        for (let i = 0; i < this.menuButtons.length; i += 1) {
          this.menuButtons[i]?.classList.toggle("selected", i === sim.menuSelectedIndex);
        }
      }
      this.setVignette(null, 0);
      return;
    }

    if (sim.mode === "character-select") {
      if (this.lastCharPreviewIndex !== sim.characterPreviewIndex) {
        this.lastCharPreviewIndex = sim.characterPreviewIndex;
        for (let i = 0; i < this.characterCards.length; i += 1) {
          const card = this.characterCards[i];
          if (!card) continue;
          card.el.classList.toggle("selected", i === sim.characterPreviewIndex);
        }
      }
      this.setVignette(null, 0);
      return;
    }

    if (sim.mode === "paused") {
      if (
        this.lastPauseUseXbox !== useXboxControls ||
        this.lastPauseCharacterId !== sim.selectedCharacterId
      ) {
        this.lastPauseUseXbox = useXboxControls;
        this.lastPauseCharacterId = sim.selectedCharacterId;
        this.renderPauseGuide(useXboxControls);
      }
      if (this.lastPauseSelectedIndex !== sim.pauseSelectedIndex) {
        this.lastPauseSelectedIndex = sim.pauseSelectedIndex;
        for (let i = 0; i < this.pauseButtons.length; i += 1) {
          this.pauseButtons[i]?.classList.toggle("selected", i === sim.pauseSelectedIndex);
        }
      }
      return;
    }

    if (sim.mode === "victory") {
      this.setVignette(null, 0);
      const preset = sim.getNightPreset();
      const opts = sim.getVictoryOptions();
      const selectedId = opts[sim.victorySelectedIndex] ?? "restart";
      if (
        preset.id !== this.lastVictoryBtnNightId ||
        selectedId !== this.lastVictoryBtnSelectedId
      ) {
        this.lastVictoryBtnNightId = preset.id;
        this.lastVictoryBtnSelectedId = selectedId;
        for (const btn of this.victoryButtons) {
          const visible = opts.includes(btn.id);
          btn.el.style.display = visible ? "block" : "none";
          btn.el.classList.toggle("selected", visible && btn.id === selectedId);
        }
      }
      const breakdown = sim.lastScoreBreakdown;
      const vicRank = breakdown?.rank ?? "";
      const vicScore = breakdown?.totalScore ?? -1;
      const vicClockSec = Math.max(0, Math.floor(sim.elapsedNightSec));
      if (
        preset.id !== this.lastVictoryNightId ||
        vicRank !== this.lastVictoryRank ||
        vicScore !== this.lastVictoryScore ||
        sim.lastRunWasNewRecord !== this.lastVictoryNewRecord ||
        vicClockSec !== this.lastVictoryClockSec ||
        sim.stealthKills !== this.lastVictoryStealth ||
        sim.environmentalKills !== this.lastVictoryEnv ||
        sim.fuseBoxesSabotaged !== this.lastVictoryFuse ||
        sim.chasesTriggered !== this.lastVictoryChases ||
        sim.bodiesDiscovered !== this.lastVictoryBodies
      ) {
        this.lastVictoryNightId = preset.id;
        this.lastVictoryRank = vicRank;
        this.lastVictoryScore = vicScore;
        this.lastVictoryNewRecord = sim.lastRunWasNewRecord;
        this.lastVictoryClockSec = vicClockSec;
        this.lastVictoryStealth = sim.stealthKills;
        this.lastVictoryEnv = sim.environmentalKills;
        this.lastVictoryFuse = sim.fuseBoxesSabotaged;
        this.lastVictoryChases = sim.chasesTriggered;
        this.lastVictoryBodies = sim.bodiesDiscovered;
        if (this.victoryEyebrowEl) {
          this.victoryEyebrowEl.textContent = `${preset.name.toUpperCase()} • ${preset.subtitle.toUpperCase()} COMPLETE`;
        }
        if (
          this.victoryRankBadgeEl &&
          this.victoryRankTitleEl &&
          this.victoryScoreTextEl &&
          this.victoryNewRecordEl &&
          breakdown
        ) {
          this.victoryRankBadgeEl.textContent = breakdown.rank;
          this.victoryRankBadgeEl.className = `shape-rank-badge rank-${breakdown.rank}`;
          this.victoryRankTitleEl.textContent = `SLASHER RANK • ${breakdown.rankTitle}`;
          this.victoryScoreTextEl.textContent = `${breakdown.totalScore.toLocaleString()} PTS`;
          this.victoryNewRecordEl.style.display = sim.lastRunWasNewRecord ? "inline-block" : "none";
        }
        if (this.victoryTimeEl) {
          this.victoryTimeEl.textContent = formatNightClock(vicClockSec);
        }
        if (this.victoryStealthEl) {
          this.victoryStealthEl.textContent = `${String(sim.stealthKills)} / ${String(sim.townspeople.length)}`;
        }
        if (this.victoryEnvEl) {
          this.victoryEnvEl.textContent = `${String(sim.environmentalKills)} / ${String(sim.fuseBoxesSabotaged)}`;
        }
        if (this.victoryAlertsEl) {
          this.victoryAlertsEl.textContent = `${String(sim.chasesTriggered)} / ${String(sim.bodiesDiscovered)}`;
        }
      }
      return;
    }

    // --- Live Gameplay HUD updates (primitive-cached for zero per-frame allocations & DOM churn) ---
    if (this.targetsKickerEl && sim.selectedNightId !== this.lastPlayingNightId) {
      this.lastPlayingNightId = sim.selectedNightId;
      const preset = sim.getNightPreset();
      this.targetsKickerEl.textContent = `${preset.subtitle.toUpperCase()} • ${preset.name.toUpperCase()}`;
    }

    const total = sim.townspeople.length;
    let eliminatedCount = 0;
    let eliminatedMask = 0;
    for (let i = 0; i < total; i += 1) {
      if (sim.townspeople[i]?.state === "eliminated") {
        eliminatedCount += 1;
        eliminatedMask |= 1 << i;
      }
    }
    const remaining = total - eliminatedCount;
    if (
      this.targetsValEl &&
      (remaining !== this.lastRemainingCount ||
        total !== this.lastTotalCount ||
        eliminatedMask !== this.lastEliminatedMask)
    ) {
      this.lastRemainingCount = remaining;
      this.lastTotalCount = total;
      this.lastEliminatedMask = eliminatedMask;
      this.targetsValEl.textContent = `${String(remaining)} / ${String(total)} LEFT`;
      for (let i = 0; i < this.pips.length; i += 1) {
        this.pips[i]?.classList.toggle("dead", (eliminatedMask & (1 << i)) !== 0);
      }
    }

    const wholeClockSec = Math.max(0, Math.floor(sim.elapsedNightSec));
    if (this.clockEl && wholeClockSec !== this.lastClockWholeSec) {
      this.lastClockWholeSec = wholeClockSec;
      this.clockEl.textContent = formatNightClock(wholeClockSec);
    }

    if (this.stanceKickerEl && sim.selectedCharacterId !== this.lastStanceCharacterId) {
      this.lastStanceCharacterId = sim.selectedCharacterId;
      this.stanceKickerEl.textContent = sim.getSelectedCharacterSpec().displayName.toUpperCase();
    }

    const stanceMode =
      sim.activeChaseCount > 0 ? "chase" : sim.isStalking ? "stalking" : "prowling";
    if (
      this.stanceEl &&
      (stanceMode !== this.lastStanceMode || sim.cameraMode !== this.lastStanceCameraMode)
    ) {
      this.lastStanceMode = stanceMode;
      this.lastStanceCameraMode = sim.cameraMode;
      const stanceLabel =
        stanceMode === "chase"
          ? "PREY FLEEING!"
          : stanceMode === "stalking"
            ? "STALKING • SILENT"
            : sim.cameraMode === "third-person"
              ? "PROWLING • 3RD PERSON"
              : "PROWLING";
      this.stanceEl.textContent = stanceLabel;
      this.stanceEl.className =
        stanceMode === "prowling" ? "shape-stance" : `shape-stance ${stanceMode}`;
    }

    const hasFiniteDist = Number.isFinite(sim.nearestTargetDist);
    const compassDistMeters = hasFiniteDist ? Math.round(sim.nearestTargetDist) : -1;
    const compassArrowIdx = hasFiniteDist ? directionArrowIndex(sim.nearestTargetAngleDiff) : -1;
    if (
      this.compassEl &&
      (compassDistMeters !== this.lastCompassDistMeters ||
        compassArrowIdx !== this.lastCompassArrowIdx)
    ) {
      this.lastCompassDistMeters = compassDistMeters;
      this.lastCompassArrowIdx = compassArrowIdx;
      this.compassEl.textContent = hasFiniteDist
        ? `Nearest Prey: ${String(compassDistMeters)}m ${COMPASS_ARROWS[compassArrowIdx] ?? "↑"}`
        : "Hollowbrook is silent";
    }

    const draining = sim.stalkingTargetId !== null && sim.evilTier < 3;
    const evilPct = Math.round(Math.max(0, Math.min(1, sim.evilProgress)) * 100);
    const evilTier3Sec = sim.evilTier === 3 ? Math.ceil(sim.evilTier3RemainingSec) : 0;
    if (
      this.evilLabelEl &&
      this.evilSubEl &&
      this.evilFillEl &&
      (sim.evilTier !== this.lastEvilTier ||
        draining !== this.lastEvilDraining ||
        evilPct !== this.lastEvilPct ||
        evilTier3Sec !== this.lastEvilTier3Sec)
    ) {
      const stateChanged = sim.evilTier !== this.lastEvilTier || draining !== this.lastEvilDraining;
      const subChanged = stateChanged || evilTier3Sec !== this.lastEvilTier3Sec;
      const pctChanged = evilPct !== this.lastEvilPct;
      this.lastEvilTier = sim.evilTier;
      this.lastEvilDraining = draining;
      this.lastEvilPct = evilPct;
      this.lastEvilTier3Sec = evilTier3Sec;

      if (stateChanged) {
        const tierRoman = sim.evilTier === 3 ? "III" : sim.evilTier === 2 ? "II" : "I";
        const cls = sim.evilTier === 3 ? "tier3" : draining ? "draining" : "";
        this.evilLabelEl.textContent = `EVIL WITHIN ${tierRoman}`;
        this.evilLabelEl.className = cls ? `shape-evil-label ${cls}` : "shape-evil-label";
        this.evilSubEl.className = sim.evilTier === 3 ? "shape-evil-sub tier3" : "shape-evil-sub";
        this.evilFillEl.className = cls ? `shape-evil-fill ${cls}` : "shape-evil-fill";
      }
      if (subChanged) {
        this.evilSubEl.textContent =
          sim.evilTier === 3
            ? `EXPOSED ${String(evilTier3Sec)}s`
            : draining
              ? "FEEDING..."
              : sim.evilTier === 1
                ? "UNDETECTABLE"
                : "EMPOWERED";
      }
      if (pctChanged) {
        this.evilFillEl.style.transform = `scaleX(${String(evilPct / 100)})`;
      }
    }

    const prompt = sim.contextualPrompt;
    if (prompt !== this.lastPrompt) {
      this.lastPrompt = prompt;
      const isFuse = prompt?.kind === "fuse-box";
      const isKill = prompt !== null && !isFuse;
      if (this.reticleEl) {
        this.reticleEl.classList.toggle("in-range", isKill);
        this.reticleEl.classList.toggle("fuse-range", isFuse);
      }
      if (this.reticlePromptEl) {
        if (!prompt) {
          this.reticlePromptEl.style.display = "none";
        } else {
          this.reticlePromptEl.textContent = prompt.label;
          const variantCls =
            prompt.kind === "sedan-slam" || prompt.kind === "wall-pin"
              ? " env"
              : prompt.kind === "fuse-box"
                ? " fuse"
                : "";
          this.reticlePromptEl.className = `shape-reticle-prompt${variantCls}`;
          this.reticlePromptEl.style.display = "block";
        }
      }
    }

    // Subtle DbD crimson heartbeat edge vignette (intensifies during Evil Within III)
    const edgeAlpha =
      sim.evilTier === 3
        ? 0.44
        : sim.activeChaseCount > 0
          ? 0.42
          : sim.isStalking
            ? 0.24
            : sim.heartbeatIntensity * 0.28;
    const vignetteBg =
      sim.evilTier === 3
        ? VIGNETTE_BG_TIER3
        : sim.isStalking && sim.activeChaseCount === 0
          ? VIGNETTE_BG_STALK
          : VIGNETTE_BG_DEFAULT;
    this.setVignette(vignetteBg, Math.round(edgeAlpha * 100));

    this.updateToast(sim.toast);
  }

  private setVignette(background: string | null, opacityBucket: number): void {
    if (!this.vignetteEl) {
      return;
    }
    if (background !== null && background !== this.lastVignetteBg) {
      this.lastVignetteBg = background;
      this.vignetteEl.style.background = background;
    }
    if (opacityBucket !== this.lastVignetteOpacityBucket) {
      this.lastVignetteOpacityBucket = opacityBucket;
      this.vignetteEl.style.opacity = String(opacityBucket / 100);
    }
  }

  private updateToast(toast: HudToast | null): void {
    if (!this.toastEl) {
      return;
    }
    if (toast === this.lastToastRef) {
      return;
    }
    this.lastToastRef = toast;
    if (!toast) {
      if (this.lastToastText !== "" || this.lastToastTone !== "") {
        this.lastToastTone = "";
        this.lastToastText = "";
        this.toastEl.style.display = "none";
      }
      return;
    }
    if (toast.tone === this.lastToastTone && toast.text === this.lastToastText) {
      return;
    }
    this.lastToastTone = toast.tone;
    this.lastToastText = toast.text;
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `shape-toast ${toast.tone}`;
    this.toastEl.style.display = "block";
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
