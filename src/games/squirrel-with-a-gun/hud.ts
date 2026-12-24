import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  GAME_TITLE,
  MAX_RELOAD_CIRCLES,
  PLAYER_MAX_HP,
  WEAPON_ORDER,
  WEAPON_SPECS,
  type WeaponId,
} from "./config.ts";
import { getLevelDefinition, getNextLevelId, LEVEL_ORDER, type LevelId } from "./levels.ts";
import type {
  EndOptionId,
  GameMode,
  HudToast,
  MenuOptionId,
  PauseOptionId,
  SquirrelSimulation,
} from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_BULLET_PIPS = 12;
const RELOAD_RING_RADIUS = 10;
const RELOAD_RING_CIRCUMFERENCE = 2 * Math.PI * RELOAD_RING_RADIUS;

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
  { action: "Scurry / Air Steer", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  { action: "Aim / Camera Orbit", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  { action: "Jump", xboxTokens: [{ glyph: "A" }], keyboardKeys: ["Space"] },
  { action: "Fire / Recoil Boost", xboxTokens: [{ glyph: "RT" }], keyboardKeys: ["LMB"] },
  { action: "Aim-Down-Sights", xboxTokens: [{ glyph: "LT" }], keyboardKeys: ["RMB", "E"] },
  { action: "Bite / Disarm / Reload", xboxTokens: [{ glyph: "X" }], keyboardKeys: ["R", "X"] },
  { action: "Slow-Mo Takedown", xboxTokens: [{ glyph: "Y" }], keyboardKeys: ["Q"] },
  { action: "Dodge-Roll Dash", xboxTokens: [{ glyph: "B" }], keyboardKeys: ["B"] },
  {
    action: "Switch Weapons",
    xboxTokens: [{ glyph: "LB" }, { glyph: "RB" }, " / ", { glyph: "DPAD" }],
    keyboardKeys: ["1-4", "Shift", "F"],
  },
  { action: "Pause / Resume", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const BASE_PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "RECOIL-JETPACK FLIGHT",
    colorHex: "#fbbf24",
    xboxTokens: [
      "Aim down mid-air and hold ",
      { glyph: "RT" },
      " with the Uzi SMG or blast the Shotgun to soar across rooftops and follow brown acorn sky-arcs!",
    ],
    keyboardParts: [
      "Aim down mid-air and hold ",
      { key: "LMB" },
      " with the Uzi SMG or blast the Shotgun to soar across rooftops and follow brown acorn sky-arcs!",
    ],
  },
  {
    title: "GOLDEN RELOAD CIRCLES",
    colorHex: "#fde047",
    xboxTokens: [
      "Reloading spends 1 Golden Circle. Circles recharge on solid ground, or instantly from floating brown acorns (+0.25) and Takedowns (+1.5).",
    ],
    keyboardParts: [
      "Reloading spends 1 Golden Circle. Circles recharge on solid ground, or instantly from floating brown acorns (+0.25) and Takedowns (+1.5).",
    ],
  },
  {
    title: "BITE, DISARM & SLOW-MO TAKEDOWNS",
    colorHex: "#38bdf8",
    xboxTokens: [
      "Chomp an Agent with ",
      { glyph: "X" },
      " or land a headshot to stagger them, then press ",
      { glyph: "Y" },
      " for a slow-mo finisher that refills your mag & heals +1 heart!",
    ],
    keyboardParts: [
      "Chomp an Agent with ",
      { key: "R" },
      " or land a headshot to stagger them, then press ",
      { key: "Q" },
      " for a slow-mo finisher that refills your mag & heals +1 heart!",
    ],
  },
];

const HUD_STYLES = `
.sq-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 2;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  user-select: none;
  box-sizing: border-box;
}
.sq-hud-root * {
  box-sizing: border-box;
}
.sq-panel {
  background: rgba(15, 23, 42, 0.88);
  border: 2px solid rgba(251, 191, 36, 0.45);
  border-radius: 14px;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.36);
}
.sq-top-left {
  position: absolute;
  top: 20px;
  left: 24px;
  padding: 10px 18px 12px;
  min-width: 276px;
}
.sq-stage-label {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #94a3b8;
  margin-bottom: 6px;
}
.sq-status-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.sq-golden-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(245, 158, 11, 0.24);
  border: 1.5px solid #fbbf24;
  color: #fef08a;
  font-size: 20px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}
.sq-acorn-count {
  font-size: 16px;
  font-weight: 800;
  color: #fed7aa;
  font-variant-numeric: tabular-nums;
}
.sq-hearts-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  gap: 12px;
}
.sq-hearts {
  display: flex;
  gap: 6px;
}
.sq-heart {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: #ef4444;
  border: 1.5px solid #fecaca;
  box-shadow: 0 2px 6px rgba(239, 68, 68, 0.45);
}
.sq-heart.empty {
  background: rgba(51, 65, 85, 0.8);
  border-color: rgba(148, 163, 184, 0.35);
  box-shadow: none;
}
.sq-wanted {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #f87171;
  min-width: 56px;
  text-align: right;
}
.sq-boss-bar {
  position: absolute;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  width: 560px;
  padding: 10px 18px;
  background: rgba(15, 23, 42, 0.92);
  border: 2px solid rgba(248, 113, 113, 0.78);
  border-radius: 12px;
  display: none;
}
.sq-boss-bar.tank-stunned {
  border-color: #fde047;
  box-shadow: 0 0 22px rgba(250, 204, 21, 0.42);
}
.sq-boss-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 14px;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #fecaca;
  white-space: nowrap;
}
.sq-boss-bar.tank-stunned .sq-boss-head {
  color: #fef08a;
}
.sq-boss-track {
  margin-top: 6px;
  height: 11px;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.95);
  overflow: hidden;
  border: 1px solid rgba(248, 113, 113, 0.45);
}
.sq-boss-bar.tank-stunned .sq-boss-track {
  border-color: rgba(250, 204, 21, 0.65);
}
.sq-boss-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #dc2626, #f59e0b);
}
.sq-boss-bar.tank-stunned .sq-boss-fill {
  background: linear-gradient(90deg, #f59e0b, #fde047);
}
.sq-stage-objective {
  position: absolute;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  padding: 7px 18px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.9);
  border: 1.5px solid rgba(56, 189, 248, 0.7);
  color: #e0f2fe;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  white-space: nowrap;
  display: none;
}
.sq-stage-objective.below-boss {
  top: 78px;
}
.sq-stage-objective.complete {
  border-color: #fbbf24;
  color: #fef08a;
}
.sq-toast {
  position: absolute;
  top: 114px;
  left: 50%;
  transform: translateX(-50%);
  padding: 9px 22px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.92);
  border: 2px solid #fbbf24;
  color: #fef3c7;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.7px;
  white-space: nowrap;
  display: none;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42);
}
.sq-toast.action {
  border-color: #38bdf8;
  color: #e0f2fe;
}
.sq-toast.danger {
  border-color: #ef4444;
  color: #fee2e2;
}
.sq-toast.info {
  border-color: #94a3b8;
  color: #f1f5f9;
}
.sq-reticle-wrap {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 48px;
  height: 52px;
  margin-left: -24px;
  margin-top: -26px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 90ms ease-out;
}
.sq-reticle-wrap svg {
  filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.92))
    drop-shadow(0 0 1px rgba(15, 23, 42, 0.85));
}
.sq-reticle-wrap.ads {
  transform: scale(0.72);
}
.sq-reticle-wrap.hit .sq-acorn-stroke {
  stroke: #fbbf24;
}
.sq-reticle-wrap.crit .sq-acorn-stroke {
  stroke: #f87171;
}
.sq-reticle-wrap.crit .sq-acorn-dot {
  fill: #f87171;
}
.sq-diegetic-arc {
  position: absolute;
  left: calc(50% + 54px);
  top: calc(50% - 70px);
  width: 92px;
  height: 148px;
}
.sq-reload-ring {
  position: absolute;
  width: 26px;
  height: 26px;
}
.sq-reload-ring.spent {
  opacity: 0.32;
}
.sq-reload-ring.ready {
  opacity: 1;
}
.sq-bullet-pip {
  position: absolute;
  width: 15px;
  height: 6px;
  border-radius: 3px;
  background: #f8fafc;
  border: 1px solid rgba(15, 23, 42, 0.85);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
}
.sq-bullet-pip.spent {
  background: rgba(248, 250, 252, 0.16);
  border-color: rgba(248, 250, 252, 0.42);
  box-shadow: none;
}
.sq-bullet-pip.shell {
  width: 20px;
  height: 11px;
  background: #ef4444;
  border-color: #fde047;
}
.sq-bullet-pip.shell.spent {
  background: rgba(239, 68, 68, 0.18);
  border-color: rgba(253, 224, 71, 0.35);
}
.sq-bullet-pip.rocket {
  width: 24px;
  height: 13px;
  border-radius: 6px;
  background: #f97316;
  border-color: #fef08a;
}
.sq-bullet-pip.rocket.spent {
  background: rgba(249, 115, 22, 0.2);
  border-color: rgba(254, 240, 138, 0.35);
}
.sq-prompt-pill {
  position: absolute;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 8px;
  padding: 8px 18px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.92);
  border: 2px solid #fbbf24;
  color: #fef08a;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  white-space: nowrap;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.42);
}
.sq-prompt-pill.bite {
  border-color: #38bdf8;
  color: #e0f2fe;
}
.sq-prompt-pill.reload {
  border-color: #f97316;
  color: #ffedd5;
}
.sq-prompt-pill.pointer {
  border-color: rgba(248, 250, 252, 0.55);
  color: #f8fafc;
}
.sq-bottom-right {
  position: absolute;
  right: 24px;
  bottom: 20px;
  padding: 12px 18px;
  min-width: 280px;
  text-align: right;
}
.sq-weapon-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
}
.sq-weapon-name {
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 0.9px;
  color: #ffffff;
}
.sq-weapon-ammo {
  font-size: 22px;
  font-weight: 900;
  color: #fbbf24;
  font-variant-numeric: tabular-nums;
}
.sq-weapon-slots {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
}
.sq-slot-pill {
  padding: 3px 9px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.5px;
  background: rgba(30, 41, 59, 0.9);
  border: 1.5px solid rgba(148, 163, 184, 0.35);
  color: #64748b;
}
.sq-slot-pill.unlocked {
  color: #e2e8f0;
  border-color: rgba(148, 163, 184, 0.65);
}
.sq-slot-pill.active {
  background: rgba(245, 158, 11, 0.25);
  border-color: #fbbf24;
  color: #fef08a;
}
.sq-bottom-hints {
  position: absolute;
  left: 24px;
  bottom: 20px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.84);
  border: 1.5px solid rgba(148, 163, 184, 0.3);
  font-size: 13px;
  font-weight: 700;
  color: #e2e8f0;
}
.sq-hint-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.sq-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.96);
  border: 1.5px solid rgba(148, 163, 184, 0.65);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 800;
  line-height: 1.25;
}
.sq-keycap.inline {
  padding: 1px 6px;
  margin: 0 2px;
}
.sq-letterbox {
  position: absolute;
  left: 0;
  right: 0;
  height: 54px;
  background: #090d16;
  display: none;
}
.sq-letterbox.top {
  top: 0;
  border-bottom: 2px solid rgba(251, 191, 36, 0.55);
}
.sq-letterbox.bottom {
  bottom: 0;
  border-top: 2px solid rgba(251, 191, 36, 0.55);
}
.sq-takedown-banner {
  position: absolute;
  left: 50%;
  bottom: 72px;
  transform: translateX(-50%);
  padding: 6px 20px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.9);
  border: 2px solid #fbbf24;
  color: #fef08a;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2.5px;
  display: none;
}
.sq-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(9, 15, 28, 0.72);
  pointer-events: auto;
}
.sq-overlay.visible {
  display: flex;
}
.sq-overlay.title-backdrop {
  background: linear-gradient(
    90deg,
    rgba(12, 22, 42, 0.84) 0%,
    rgba(12, 22, 42, 0.42) 44%,
    rgba(12, 22, 42, 0.08) 76%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.sq-title-shell {
  width: 100%;
  height: 100%;
  padding: 36px 48px 30px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
}
.sq-title-top {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
.sq-title-badge {
  display: inline-block;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(245, 158, 11, 0.22);
  border: 1.5px solid #fbbf24;
  color: #fde047;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2.1px;
  text-transform: uppercase;
}
.sq-main-title {
  margin: 10px 0 0;
  font-size: 52px;
  font-weight: 900;
  letter-spacing: 1px;
  line-height: 1.02;
  color: #ffffff;
  text-shadow: 0 5px 18px rgba(0, 0, 0, 0.65);
}
.sq-title-pills {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}
.sq-pill-chip {
  padding: 5px 13px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.88);
  border: 1.5px solid rgba(251, 191, 36, 0.45);
  color: #fef3c7;
  font-size: 13px;
  font-weight: 800;
}
.sq-sidebar-menu {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.sq-sidebar-btn {
  width: 288px;
  min-height: 50px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 11px 20px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.92);
  border: 2px solid rgba(148, 163, 184, 0.4);
  color: #f1f5f9;
  font-family: inherit;
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.sq-sidebar-btn.selected {
  background: linear-gradient(180deg, #d97706, #b45309);
  border-color: #fde047;
  color: #ffffff;
  box-shadow: 0 0 22px rgba(251, 191, 36, 0.42);
}
.sq-stage-selector-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.sq-stage-selector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #e2e8f0;
}
.sq-stage-selector-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.45);
  color: #cbd5e1;
  font-size: 12px;
  font-weight: 800;
}
.sq-stage-strip {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 12px;
  width: 100%;
}
.sq-stage-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: left;
  padding: 11px 14px;
  min-height: 110px;
  border-radius: 13px;
  background: rgba(15, 23, 42, 0.9);
  border: 2px solid rgba(148, 163, 184, 0.38);
  color: #f8fafc;
  font-family: inherit;
  cursor: pointer;
  pointer-events: auto;
  transition: transform 110ms ease-out, border-color 110ms ease-out;
}
.sq-stage-card.selected {
  transform: translateY(-4px);
  border-color: #fde047;
  background: rgba(24, 34, 58, 0.96);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45), 0 0 18px rgba(251, 191, 36, 0.35);
}
.sq-stage-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.sq-stage-num {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #fde047;
}
.sq-stage-acorns {
  font-size: 12px;
  font-weight: 900;
  color: #fef08a;
  font-variant-numeric: tabular-nums;
}
.sq-stage-name {
  margin-top: 4px;
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
  line-height: 1.15;
}
.sq-stage-sub {
  margin-top: 2px;
  font-size: 11.5px;
  font-weight: 700;
  color: #94a3b8;
}
.sq-stage-meta {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.7px;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.sq-stage-meta.cleared {
  color: #86efac;
}
.sq-pause-shell {
  width: 100%;
  height: 100%;
  padding: 44px 48px 48px 54px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 32px;
}
.sq-pause-left {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.sq-pause-guide {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  align-self: center;
}
.sq-guide-card {
  background: rgba(15, 23, 42, 0.94);
  border: 1.5px solid rgba(148, 163, 184, 0.45);
  border-radius: 14px;
  padding: 20px 22px;
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45);
}
.sq-guide-heading {
  text-align: center;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 1px;
  margin-bottom: 14px;
}
.sq-guide-heading.controls {
  color: #fde047;
}
.sq-guide-heading.tips {
  color: #38bdf8;
}
.sq-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.sq-ctrl-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sq-ctrl-action {
  font-size: 14.5px;
  font-weight: 700;
  color: #f1f5f9;
  white-space: nowrap;
}
.sq-ctrl-dots {
  flex: 1;
  border-bottom: 2px dotted rgba(148, 163, 184, 0.25);
  transform: translateY(2px);
}
.sq-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #94a3b8;
  font-size: 13px;
  font-weight: 700;
}
.sq-tip-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.sq-tip-title {
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 0.7px;
  margin-bottom: 3px;
}
.sq-tip-body {
  font-size: 13.5px;
  font-weight: 600;
  color: #cbd5e1;
  line-height: 1.44;
}
.sq-end-card {
  width: 660px;
  padding: 30px 40px;
  background: rgba(15, 23, 42, 0.96);
  border: 2px solid #fbbf24;
  border-radius: 18px;
  text-align: center;
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.65);
}
.sq-end-card.defeat {
  border-color: #ef4444;
}
.sq-end-eyebrow {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2.6px;
  text-transform: uppercase;
  color: #fbbf24;
}
.sq-end-card.defeat .sq-end-eyebrow {
  color: #f87171;
}
.sq-end-title {
  margin: 8px 0 0;
  font-size: 42px;
  font-weight: 900;
  letter-spacing: 1.2px;
  color: #ffffff;
}
.sq-rank-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin: 16px 0;
  padding: 12px 20px;
  border-radius: 14px;
  background: rgba(30, 41, 59, 0.9);
  border: 1.5px solid rgba(251, 191, 36, 0.45);
}
.sq-rank-badge {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  font-weight: 900;
  background: linear-gradient(180deg, #f59e0b, #b45309);
  border: 2px solid #fef08a;
  color: #ffffff;
}
.sq-rank-meta {
  text-align: left;
}
.sq-rank-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.8px;
  color: #fde047;
}
.sq-rank-score {
  font-size: 28px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.sq-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin: 14px 0 18px;
}
.sq-stat-box {
  background: rgba(30, 41, 59, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 12px;
  padding: 10px 10px;
}
.sq-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.sq-stat-lbl {
  margin-top: 3px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #94a3b8;
}
.sq-end-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
}
`;

export function formatHeistClock(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "sq-keycap inline" : "sq-keycap";
  el.textContent = label;
  return el;
}

function createSvgElement(doc: Document, tag: string): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement(tag);
}

interface ReloadRingNodes {
  readonly wrap: HTMLDivElement;
  readonly progressCircle: Element;
}

interface StageCardNodes {
  readonly id: LevelId;
  readonly btn: HTMLButtonElement;
  readonly acornsEl: HTMLSpanElement;
  readonly metaEl: HTMLDivElement;
}

interface EndButtonNode {
  readonly id: EndOptionId;
  readonly btn: HTMLButtonElement;
}

export class SquirrelHud {
  private readonly sim: SquirrelSimulation;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  private readonly gameplayLayer: HTMLDivElement | null = null;
  private readonly letterboxTopEl: HTMLDivElement | null = null;
  private readonly letterboxBottomEl: HTMLDivElement | null = null;
  private readonly takedownBannerEl: HTMLDivElement | null = null;
  private readonly stageLabelEl: HTMLDivElement | null = null;
  private readonly goldenPillEl: HTMLDivElement | null = null;
  private readonly brownCountEl: HTMLDivElement | null = null;
  private readonly heartEls: HTMLDivElement[] = [];
  private readonly wantedEl: HTMLDivElement | null = null;
  private readonly bossBarEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLSpanElement | null = null;
  private readonly bossHpTextEl: HTMLSpanElement | null = null;
  private readonly bossFillEl: HTMLDivElement | null = null;
  private readonly stageObjectiveEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;
  private readonly reticleWrapEl: HTMLDivElement | null = null;
  private readonly reloadRings: ReloadRingNodes[] = [];
  private readonly bulletPips: HTMLDivElement[] = [];
  private readonly promptPillEl: HTMLDivElement | null = null;
  private readonly weaponNameEl: HTMLDivElement | null = null;
  private readonly weaponAmmoEl: HTMLDivElement | null = null;
  private readonly weaponSlotEls: { readonly id: WeaponId; readonly el: HTMLDivElement }[] = [];
  private readonly bottomHintsEl: HTMLDivElement | null = null;

  private readonly titleOverlay: HTMLDivElement | null = null;
  private readonly titleBadgeEl: HTMLDivElement | null = null;
  private readonly titleChipEls: HTMLSpanElement[] = [];
  private readonly titleButtons: HTMLButtonElement[] = [];
  private readonly stageSelectorHintEl: HTMLDivElement | null = null;
  private readonly stageCards: StageCardNodes[] = [];

  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;

  private readonly endOverlay: HTMLDivElement | null = null;
  private readonly endCardEl: HTMLDivElement | null = null;
  private readonly endEyebrowEl: HTMLDivElement | null = null;
  private readonly endTitleEl: HTMLHeadingElement | null = null;
  private readonly endRankRowEl: HTMLDivElement | null = null;
  private readonly endRankBadgeEl: HTMLDivElement | null = null;
  private readonly endRankLabelEl: HTMLDivElement | null = null;
  private readonly endRankScoreEl: HTMLDivElement | null = null;
  private readonly endTimeEl: HTMLDivElement | null = null;
  private readonly endGoldenEl: HTMLDivElement | null = null;
  private readonly endTakedownsEl: HTMLDivElement | null = null;
  private readonly endAcornsEl: HTMLDivElement | null = null;
  private readonly endButtons: EndButtonNode[] = [];

  private lastMode: GameMode | null = null;
  private lastTakedownActive: boolean | null = null;
  private lastInputModeSig = "";
  private lastTitleStageSig = "";
  private lastPauseGuideSig = "";
  private lastTitleSelected = -1;
  private lastPauseSelected = -1;
  private lastEndSelected = -1;
  private lastEndSig = "";
  private lastStatusSig = "";
  private lastBossSig = "";
  private lastObjectiveSig = "";
  private lastReticleSig = "";
  private lastReloadRingsBucket = -1;
  private lastBulletPipsWeapon: WeaponId | null = null;
  private lastBulletPipsAmmo = -1;
  private lastWeaponSig = "";
  private lastPromptSig = "";
  private lastToastSig = "";
  private disposed = false;

  constructor(container: HTMLElement, sim: SquirrelSimulation) {
    this.sim = sim;
    const doc = container.ownerDocument;
    if (typeof container.appendChild !== "function") {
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
    root.className = "sq-hud-root";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Cinematic takedown letterbox bars
    const lbTop = doc.createElement("div");
    lbTop.className = "sq-letterbox top";
    lbTop.dataset["takedownLetterbox"] = "true";
    const lbBottom = doc.createElement("div");
    lbBottom.className = "sq-letterbox bottom";
    const tdBanner = doc.createElement("div");
    tdBanner.className = "sq-takedown-banner";
    tdBanner.textContent = "SLOW-MO TAKEDOWN!";
    root.appendChild(lbTop);
    root.appendChild(lbBottom);
    root.appendChild(tdBanner);
    this.letterboxTopEl = lbTop;
    this.letterboxBottomEl = lbBottom;
    this.takedownBannerEl = tdBanner;

    // --- Live Gameplay Layer ---
    const gameplay = doc.createElement("div");
    gameplay.style.position = "absolute";
    gameplay.style.inset = "0";
    root.appendChild(gameplay);
    this.gameplayLayer = gameplay;

    // Top-left status bar
    const topLeft = doc.createElement("div");
    topLeft.className = "sq-panel sq-top-left";
    const stageLabel = doc.createElement("div");
    stageLabel.className = "sq-stage-label";
    stageLabel.dataset["stageLabel"] = "true";
    topLeft.appendChild(stageLabel);
    this.stageLabelEl = stageLabel;

    const statusTop = doc.createElement("div");
    statusTop.className = "sq-status-top";
    const goldenPill = doc.createElement("div");
    goldenPill.className = "sq-golden-pill";
    goldenPill.dataset["goldenAcorns"] = "true";
    const brownCount = doc.createElement("div");
    brownCount.className = "sq-acorn-count";
    brownCount.dataset["brownAcorns"] = "true";
    statusTop.appendChild(goldenPill);
    statusTop.appendChild(brownCount);
    topLeft.appendChild(statusTop);

    const heartsRow = doc.createElement("div");
    heartsRow.className = "sq-hearts-row";
    const heartsWrap = doc.createElement("div");
    heartsWrap.className = "sq-hearts";
    for (let i = 0; i < PLAYER_MAX_HP; i += 1) {
      const heart = doc.createElement("div");
      heart.className = "sq-heart";
      heartsWrap.appendChild(heart);
      this.heartEls.push(heart);
    }
    const wanted = doc.createElement("div");
    wanted.className = "sq-wanted";
    wanted.dataset["wantedStars"] = "true";
    heartsRow.appendChild(heartsWrap);
    heartsRow.appendChild(wanted);
    topLeft.appendChild(heartsRow);
    gameplay.appendChild(topLeft);
    this.goldenPillEl = goldenPill;
    this.brownCountEl = brownCount;
    this.wantedEl = wanted;

    // Boss HP bar (Agent Bosses & Father's Tank)
    const bossBar = doc.createElement("div");
    bossBar.className = "sq-boss-bar";
    bossBar.dataset["bossBar"] = "true";
    const bossHead = doc.createElement("div");
    bossHead.className = "sq-boss-head";
    const bossName = doc.createElement("span");
    bossName.textContent = "BOSS • AGENT VANCE";
    const bossHpText = doc.createElement("span");
    bossHead.appendChild(bossName);
    bossHead.appendChild(bossHpText);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "sq-boss-track";
    const bossFill = doc.createElement("div");
    bossFill.className = "sq-boss-fill";
    bossTrack.appendChild(bossFill);
    bossBar.appendChild(bossHead);
    bossBar.appendChild(bossTrack);
    gameplay.appendChild(bossBar);
    this.bossBarEl = bossBar;
    this.bossNameEl = bossName;
    this.bossHpTextEl = bossHpText;
    this.bossFillEl = bossFill;

    // Stage Mechanic Objective Pill (Targets / Slides / Sky Islands)
    const stageObjective = doc.createElement("div");
    stageObjective.className = "sq-stage-objective";
    stageObjective.dataset["stageObjective"] = "true";
    gameplay.appendChild(stageObjective);
    this.stageObjectiveEl = stageObjective;

    // Toast banner
    const toast = doc.createElement("div");
    toast.className = "sq-toast";
    toast.dataset["hudToast"] = "true";
    gameplay.appendChild(toast);
    this.toastEl = toast;

    // Center Acorn-Outline Crosshair Reticle
    const reticleWrap = doc.createElement("div");
    reticleWrap.className = "sq-reticle-wrap";
    reticleWrap.dataset["acornReticle"] = "true";
    reticleWrap.appendChild(this.buildAcornReticleSvg(doc));
    gameplay.appendChild(reticleWrap);
    this.reticleWrapEl = reticleWrap;

    // Signature curved Golden Reload Circles + Bullet-Pip Arc
    const diegeticArc = doc.createElement("div");
    diegeticArc.className = "sq-diegetic-arc";
    diegeticArc.dataset["ammoArc"] = "true";

    for (let i = 0; i < MAX_RELOAD_CIRCLES; i += 1) {
      const t = i / (MAX_RELOAD_CIRCLES - 1);
      const curveX = Math.round(Math.sin(t * Math.PI) * 10);
      const curveY = Math.round(14 + t * 100);
      const ringNodes = this.buildReloadRing(doc, curveX, curveY, i);
      diegeticArc.appendChild(ringNodes.wrap);
      this.reloadRings.push(ringNodes);
    }

    for (let i = 0; i < MAX_BULLET_PIPS; i += 1) {
      const pip = doc.createElement("div");
      pip.className = "sq-bullet-pip";
      pip.dataset["bulletPip"] = String(i);
      diegeticArc.appendChild(pip);
      this.bulletPips.push(pip);
    }
    gameplay.appendChild(diegeticArc);

    // Contextual action prompt pill
    const promptPill = doc.createElement("div");
    promptPill.className = "sq-prompt-pill";
    promptPill.dataset["contextualPrompt"] = "true";
    gameplay.appendChild(promptPill);
    this.promptPillEl = promptPill;

    // Bottom-right Weapon & Slot badge
    const bottomRight = doc.createElement("div");
    bottomRight.className = "sq-panel sq-bottom-right";
    const weaponHead = doc.createElement("div");
    weaponHead.className = "sq-weapon-head";
    const weaponName = doc.createElement("div");
    weaponName.className = "sq-weapon-name";
    weaponName.dataset["weaponName"] = "true";
    const weaponAmmo = doc.createElement("div");
    weaponAmmo.className = "sq-weapon-ammo";
    weaponAmmo.dataset["weaponAmmo"] = "true";
    weaponHead.appendChild(weaponName);
    weaponHead.appendChild(weaponAmmo);
    bottomRight.appendChild(weaponHead);

    const slotRow = doc.createElement("div");
    slotRow.className = "sq-weapon-slots";
    for (const id of WEAPON_ORDER) {
      const spec = WEAPON_SPECS[id];
      const pill = doc.createElement("div");
      pill.className = "sq-slot-pill";
      pill.dataset["weaponSlot"] = id;
      pill.textContent = `${String(spec.slot)} ${spec.shortName}`;
      slotRow.appendChild(pill);
      this.weaponSlotEls.push({ id, el: pill });
    }
    bottomRight.appendChild(slotRow);
    gameplay.appendChild(bottomRight);
    this.weaponNameEl = weaponName;
    this.weaponAmmoEl = weaponAmmo;

    // Bottom-left compact control hints strip
    const bottomHints = doc.createElement("div");
    bottomHints.className = "sq-bottom-hints";
    bottomHints.dataset["controlHints"] = "true";
    gameplay.appendChild(bottomHints);
    this.bottomHintsEl = bottomHints;

    // --- Title / Start Overlay + 5-Stage Level Selector ---
    const titleOverlay = doc.createElement("div");
    titleOverlay.className = "sq-overlay title-backdrop";
    titleOverlay.dataset["titleOverlay"] = "true";
    const titleShell = doc.createElement("div");
    titleShell.className = "sq-title-shell";

    const titleTop = doc.createElement("div");
    titleTop.className = "sq-title-top";
    const badge = doc.createElement("div");
    badge.className = "sq-title-badge";
    badge.dataset["titleStageBadge"] = "true";
    const mainTitle = doc.createElement("h1");
    mainTitle.className = "sq-main-title";
    mainTitle.textContent = GAME_TITLE;
    const pillRow = doc.createElement("div");
    pillRow.className = "sq-title-pills";
    for (let i = 0; i < 3; i += 1) {
      const chip = doc.createElement("span");
      chip.className = "sq-pill-chip";
      pillRow.appendChild(chip);
      this.titleChipEls.push(chip);
    }
    titleTop.appendChild(badge);
    titleTop.appendChild(mainTitle);
    titleTop.appendChild(pillRow);
    titleShell.appendChild(titleTop);
    this.titleBadgeEl = badge;

    const titleMenu = doc.createElement("div");
    titleMenu.className = "sq-sidebar-menu";
    const titleDefs: readonly { readonly id: MenuOptionId; readonly label: string }[] = [
      { id: "start", label: "Start Heist" },
      { id: "launcher", label: "Return to Launcher" },
    ];
    for (let i = 0; i < titleDefs.length; i += 1) {
      const def = titleDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "sq-sidebar-btn";
      btn.dataset["menuOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.sim.setMenuSelectedIndex(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sim.menuSelectedIndex = i;
        this.sim.activateMenuOption(def.id);
      });
      titleMenu.appendChild(btn);
      this.titleButtons.push(btn);
    }
    titleShell.appendChild(titleMenu);

    // 5-Stage Level Selector Strip
    const selectorWrap = doc.createElement("div");
    selectorWrap.className = "sq-stage-selector-wrap";
    selectorWrap.dataset["stageSelector"] = "true";

    const selectorHead = doc.createElement("div");
    selectorHead.className = "sq-stage-selector-head";
    const selectorLabel = doc.createElement("span");
    selectorLabel.textContent = "SELECT HEIST STAGE";
    const selectorHint = doc.createElement("div");
    selectorHint.className = "sq-stage-selector-hint";
    selectorHint.dataset["stageSelectorHint"] = "true";
    selectorHead.appendChild(selectorLabel);
    selectorHead.appendChild(selectorHint);
    selectorWrap.appendChild(selectorHead);
    this.stageSelectorHintEl = selectorHint;

    const strip = doc.createElement("div");
    strip.className = "sq-stage-strip";
    for (const id of LEVEL_ORDER) {
      const lvl = getLevelDefinition(id);
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "sq-stage-card";
      card.dataset["stageCard"] = id;

      const topRow = doc.createElement("div");
      topRow.className = "sq-stage-card-top";
      const numEl = doc.createElement("span");
      numEl.className = "sq-stage-num";
      numEl.textContent = `STAGE ${String(lvl.stageNumber)}`;
      const acornsEl = doc.createElement("span");
      acornsEl.className = "sq-stage-acorns";
      acornsEl.textContent = `★ 0/${String(lvl.goldenAcorns.length)}`;
      topRow.appendChild(numEl);
      topRow.appendChild(acornsEl);

      const nameEl = doc.createElement("div");
      nameEl.className = "sq-stage-name";
      nameEl.textContent = lvl.title;

      const subEl = doc.createElement("div");
      subEl.className = "sq-stage-sub";
      subEl.textContent = lvl.subtitle;

      const metaEl = doc.createElement("div");
      metaEl.className = "sq-stage-meta";
      metaEl.textContent = "OPEN";

      card.appendChild(topRow);
      card.appendChild(nameEl);
      card.appendChild(subEl);
      card.appendChild(metaEl);

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.sim.levelId !== id) {
          this.sim.selectMenuLevel(id);
        }
      });

      strip.appendChild(card);
      this.stageCards.push({ id, btn: card, acornsEl, metaEl });
    }
    selectorWrap.appendChild(strip);
    titleShell.appendChild(selectorWrap);

    titleOverlay.appendChild(titleShell);
    root.appendChild(titleOverlay);
    this.titleOverlay = titleOverlay;

    // --- Pause Overlay ---
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "sq-overlay";
    pauseOverlay.dataset["pauseOverlay"] = "true";
    const pauseShell = doc.createElement("div");
    pauseShell.className = "sq-pause-shell";

    const pauseLeft = doc.createElement("div");
    pauseLeft.className = "sq-pause-left";
    const pauseTitle = doc.createElement("h2");
    pauseTitle.className = "sq-main-title";
    pauseTitle.textContent = "PAUSED";
    pauseLeft.appendChild(pauseTitle);

    const pauseMenu = doc.createElement("div");
    pauseMenu.className = "sq-sidebar-menu";
    const pauseDefs: readonly { readonly id: PauseOptionId; readonly label: string }[] = [
      { id: "resume", label: "Resume" },
      { id: "restart", label: "Restart Stage" },
      { id: "stage-select", label: "Change Stage" },
      { id: "launcher", label: "Return to Launcher" },
    ];
    for (let i = 0; i < pauseDefs.length; i += 1) {
      const def = pauseDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "sq-sidebar-btn";
      btn.dataset["pauseOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.sim.setPauseSelectedIndex(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sim.pauseSelectedIndex = i;
        this.sim.activatePauseOption(def.id);
      });
      pauseMenu.appendChild(btn);
      this.pauseButtons.push(btn);
    }
    pauseLeft.appendChild(pauseMenu);
    pauseShell.appendChild(pauseLeft);

    const pauseGuide = doc.createElement("div");
    pauseGuide.className = "sq-pause-guide";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "sq-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlHead = doc.createElement("div");
    ctrlHead.className = "sq-guide-heading controls";
    ctrlHead.textContent = "CONTROLS";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "sq-ctrl-list";
    ctrlCard.appendChild(ctrlHead);
    ctrlCard.appendChild(ctrlList);
    this.pauseCtrlListEl = ctrlList;
    pauseGuide.appendChild(ctrlCard);

    const tipsCard = doc.createElement("div");
    tipsCard.className = "sq-guide-card";
    const tipsHead = doc.createElement("div");
    tipsHead.className = "sq-guide-heading tips";
    tipsHead.textContent = "HEIST TIPS";
    const tipList = doc.createElement("div");
    tipList.className = "sq-tip-list";
    tipsCard.appendChild(tipsHead);
    tipsCard.appendChild(tipList);
    this.pauseTipListEl = tipList;
    pauseGuide.appendChild(tipsCard);

    pauseShell.appendChild(pauseGuide);
    pauseOverlay.appendChild(pauseShell);
    root.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;

    // --- Victory / Defeat Overlay ---
    const endOverlay = doc.createElement("div");
    endOverlay.className = "sq-overlay";
    endOverlay.dataset["endOverlay"] = "true";
    const endCard = doc.createElement("div");
    endCard.className = "sq-end-card";
    const endEyebrow = doc.createElement("div");
    endEyebrow.className = "sq-end-eyebrow";
    const endTitle = doc.createElement("h2");
    endTitle.className = "sq-end-title";
    endCard.appendChild(endEyebrow);
    endCard.appendChild(endTitle);

    const rankRow = doc.createElement("div");
    rankRow.className = "sq-rank-row";
    const rankBadge = doc.createElement("div");
    rankBadge.className = "sq-rank-badge";
    rankBadge.dataset["heistRank"] = "true";
    const rankMeta = doc.createElement("div");
    rankMeta.className = "sq-rank-meta";
    const rankLabel = doc.createElement("div");
    rankLabel.className = "sq-rank-label";
    const rankScore = doc.createElement("div");
    rankScore.className = "sq-rank-score";
    rankMeta.appendChild(rankLabel);
    rankMeta.appendChild(rankScore);
    rankRow.appendChild(rankBadge);
    rankRow.appendChild(rankMeta);
    endCard.appendChild(rankRow);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "sq-stats-grid";
    const makeStat = (label: string): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "sq-stat-box";
      const val = doc.createElement("div");
      val.className = "sq-stat-val";
      const lbl = doc.createElement("div");
      lbl.className = "sq-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      statsGrid.appendChild(box);
      return val;
    };
    this.endTimeEl = makeStat("Heist Time");
    this.endGoldenEl = makeStat("Golden Acorns");
    this.endTakedownsEl = makeStat("Takedowns");
    this.endAcornsEl = makeStat("Brown Acorns");
    endCard.appendChild(statsGrid);

    const endActions = doc.createElement("div");
    endActions.className = "sq-end-actions";
    const endDefs: readonly { readonly id: EndOptionId; readonly label: string }[] = [
      { id: "next-stage", label: "Next Stage" },
      { id: "restart", label: "Play Again" },
      { id: "stage-select", label: "Change Stage" },
      { id: "launcher", label: "Return to Launcher" },
    ];
    for (const def of endDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "sq-sidebar-btn";
      btn.dataset["endOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        const opts = this.sim.getAvailableEndOptions();
        const idx = opts.indexOf(def.id);
        if (idx >= 0) {
          this.sim.setEndSelectedIndex(idx);
        }
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const opts = this.sim.getAvailableEndOptions();
        const idx = opts.indexOf(def.id);
        if (idx >= 0) {
          this.sim.endSelectedIndex = idx;
        }
        this.sim.activateEndOption(def.id);
      });
      endActions.appendChild(btn);
      this.endButtons.push({ id: def.id, btn });
    }
    endCard.appendChild(endActions);
    endOverlay.appendChild(endCard);
    root.appendChild(endOverlay);

    this.endOverlay = endOverlay;
    this.endCardEl = endCard;
    this.endEyebrowEl = endEyebrow;
    this.endTitleEl = endTitle;
    this.endRankRowEl = rankRow;
    this.endRankBadgeEl = rankBadge;
    this.endRankLabelEl = rankLabel;
    this.endRankScoreEl = rankScore;
  }

  private buildAcornReticleSvg(doc: Document): Element {
    const svg = createSvgElement(doc, "svg");
    svg.setAttribute("viewBox", "0 0 48 52");
    svg.setAttribute("width", "48");
    svg.setAttribute("height", "52");

    const cap = createSvgElement(doc, "path");
    cap.setAttribute("d", "M24 4 L24 9 M11 18 C11 11 37 11 37 18 L35 21 L13 21 Z");
    cap.setAttribute("fill", "none");
    cap.setAttribute("stroke", "rgba(255, 255, 255, 0.92)");
    cap.setAttribute("stroke-width", "2.4");
    cap.setAttribute("stroke-linecap", "round");
    cap.setAttribute("stroke-linejoin", "round");
    cap.setAttribute("class", "sq-acorn-stroke");

    const body = createSvgElement(doc, "path");
    body.setAttribute("d", "M14 22 C13 35 19 43 24 47 C29 43 35 35 34 22");
    body.setAttribute("fill", "none");
    body.setAttribute("stroke", "rgba(255, 255, 255, 0.88)");
    body.setAttribute("stroke-width", "2.2");
    body.setAttribute("stroke-linecap", "round");
    body.setAttribute("class", "sq-acorn-stroke");

    const dot = createSvgElement(doc, "circle");
    dot.setAttribute("cx", "24");
    dot.setAttribute("cy", "28");
    dot.setAttribute("r", "2.6");
    dot.setAttribute("fill", "#ffffff");
    dot.setAttribute("class", "sq-acorn-dot");

    svg.appendChild(cap);
    svg.appendChild(body);
    svg.appendChild(dot);
    return svg;
  }

  private buildReloadRing(doc: Document, x: number, y: number, index: number): ReloadRingNodes {
    const wrap = doc.createElement("div");
    wrap.className = "sq-reload-ring ready";
    wrap.dataset["reloadCircle"] = String(index);
    wrap.style.left = `${String(x)}px`;
    wrap.style.top = `${String(y)}px`;

    const svg = createSvgElement(doc, "svg");
    svg.setAttribute("viewBox", "0 0 26 26");
    svg.setAttribute("width", "26");
    svg.setAttribute("height", "26");

    const track = createSvgElement(doc, "circle");
    track.setAttribute("cx", "13");
    track.setAttribute("cy", "13");
    track.setAttribute("r", String(RELOAD_RING_RADIUS));
    track.setAttribute("fill", "rgba(15, 23, 42, 0.72)");
    track.setAttribute("stroke", "rgba(251, 191, 36, 0.28)");
    track.setAttribute("stroke-width", "3.2");

    const progress = createSvgElement(doc, "circle");
    progress.setAttribute("cx", "13");
    progress.setAttribute("cy", "13");
    progress.setAttribute("r", String(RELOAD_RING_RADIUS));
    progress.setAttribute("fill", "none");
    progress.setAttribute("stroke", "#fbbf24");
    progress.setAttribute("stroke-width", "3.4");
    progress.setAttribute("stroke-dasharray", RELOAD_RING_CIRCUMFERENCE.toFixed(2));
    progress.setAttribute("stroke-dashoffset", "0");
    progress.setAttribute("transform", "rotate(-90 13 13)");

    const hub = createSvgElement(doc, "circle");
    hub.setAttribute("cx", "13");
    hub.setAttribute("cy", "13");
    hub.setAttribute("r", "3");
    hub.setAttribute("fill", "#fef08a");

    svg.appendChild(track);
    svg.appendChild(progress);
    svg.appendChild(hub);
    wrap.appendChild(svg);
    return { wrap, progressCircle: progress };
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

  private renderStageSelectorHint(useXboxControls: boolean): void {
    if (!this.stageSelectorHintEl) return;
    const doc = this.stageSelectorHintEl.ownerDocument;
    this.stageSelectorHintEl.textContent = "";
    if (useXboxControls) {
      appendInlineHintElements(
        doc,
        this.stageSelectorHintEl,
        [{ glyph: "LB" }, { glyph: "RB" }, " / ", { glyph: "DPAD" }, " Switch Stage"],
        { sizePx: 17, inline: true },
      );
    } else {
      this.stageSelectorHintEl.appendChild(createKeycap(doc, "A"));
      this.stageSelectorHintEl.appendChild(createKeycap(doc, "D"));
      const txt = doc.createElement("span");
      txt.textContent = "or Click Stage";
      this.stageSelectorHintEl.appendChild(txt);
    }
  }

  private renderBottomHints(useXboxControls: boolean): void {
    if (!this.bottomHintsEl) return;
    const doc = this.bottomHintsEl.ownerDocument;
    this.bottomHintsEl.textContent = "";
    this.bottomHintsEl.dataset["inputMode"] = useXboxControls ? "xbox" : "keyboard-mouse";

    const items: readonly {
      readonly xbox: readonly InlineHintToken[];
      readonly kbKey: string;
      readonly label: string;
    }[] = [
      { xbox: [{ glyph: "RT" }], kbKey: "LMB", label: "Fire/Boost" },
      { xbox: [{ glyph: "LT" }], kbKey: "RMB", label: "Aim" },
      { xbox: [{ glyph: "X" }], kbKey: "R", label: "Bite/Reload" },
      { xbox: [{ glyph: "Y" }], kbKey: "Q", label: "Takedown" },
      { xbox: [{ glyph: "B" }], kbKey: "B", label: "Dash" },
    ];

    for (const item of items) {
      const span = doc.createElement("span");
      span.className = "sq-hint-item";
      if (useXboxControls) {
        appendInlineHintElements(doc, span, item.xbox, { sizePx: 18, inline: true });
      } else {
        span.appendChild(createKeycap(doc, item.kbKey));
      }
      const txt = doc.createElement("span");
      txt.textContent = item.label;
      span.appendChild(txt);
      this.bottomHintsEl.appendChild(span);
    }
  }

  private renderPauseGuide(useXboxControls: boolean): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) return;
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXboxControls ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    for (const row of PAUSE_CONTROL_ROWS) {
      const rowEl = doc.createElement("div");
      rowEl.className = "sq-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "sq-ctrl-action";
      actionEl.textContent = row.action;
      rowEl.appendChild(actionEl);

      const dotsEl = doc.createElement("span");
      dotsEl.className = "sq-ctrl-dots";
      rowEl.appendChild(dotsEl);

      const keysEl = doc.createElement("span");
      keysEl.className = "sq-ctrl-keys";
      if (useXboxControls) {
        appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 20 });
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

    const lvl = this.sim.level;
    const stageTip: PauseTipSpec = {
      title: lvl.pauseTipTitle,
      colorHex: lvl.pauseTipColorHex,
      xboxTokens: [lvl.pauseTipText],
      keyboardParts: [lvl.pauseTipText],
    };
    const allTips: readonly PauseTipSpec[] = [...BASE_PAUSE_TIPS, stageTip];

    for (const tip of allTips) {
      const item = doc.createElement("div");
      const titleEl = doc.createElement("div");
      titleEl.className = "sq-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "sq-tip-body";
      if (useXboxControls) {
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

  private updateTitleStageSelector(): void {
    const sim = this.sim;
    let sig = sim.levelId;
    for (let i = 0; i < LEVEL_ORDER.length; i += 1) {
      const id = LEVEL_ORDER[i];
      if (!id) continue;
      const rec = sim.levelProgress[id];
      sig += `|${String(rec.bestGoldenAcorns)}:${rec.cleared ? "1" : "0"}:${String(rec.bestClearTimeSec ?? "-")}:${rec.bestRank ?? "-"}`;
    }
    if (sig === this.lastTitleStageSig) {
      return;
    }
    this.lastTitleStageSig = sig;

    const lvl = sim.level;
    if (this.titleBadgeEl) {
      this.titleBadgeEl.textContent = lvl.badge;
      this.titleBadgeEl.style.borderColor = lvl.theme.accentHex;
    }
    for (let i = 0; i < this.titleChipEls.length; i += 1) {
      const chip = this.titleChipEls[i];
      if (chip) {
        chip.textContent = lvl.featureChips[i] ?? "";
      }
    }

    for (const card of this.stageCards) {
      const rec = sim.levelProgress[card.id];
      const def = getLevelDefinition(card.id);
      card.btn.classList.toggle("selected", card.id === sim.levelId);
      card.acornsEl.textContent = `★ ${String(rec.bestGoldenAcorns)}/${String(def.goldenAcorns.length)}`;
      card.metaEl.classList.toggle("cleared", rec.cleared);
      if (rec.cleared) {
        const timeStr =
          rec.bestClearTimeSec !== null ? formatHeistClock(rec.bestClearTimeSec) : "CLEARED";
        const rankStr = rec.bestRank ? ` • RANK ${rec.bestRank}` : "";
        card.metaEl.textContent = `${timeStr}${rankStr}`;
      } else {
        card.metaEl.textContent = "OPEN";
      }
    }
  }

  update(useXboxControls: boolean, pointerLocked = true): void {
    if (this.disposed || !this.root) {
      return;
    }
    const sim = this.sim;
    const inputMode = useXboxControls ? "xbox" : "keyboard-mouse";
    if (this.lastInputModeSig !== inputMode) {
      this.lastInputModeSig = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.renderBottomHints(useXboxControls);
      this.renderStageSelectorHint(useXboxControls);
    }

    const takedownActive = sim.mode === "playing" && sim.activeTakedown !== null;
    if (this.lastMode !== sim.mode || this.lastTakedownActive !== takedownActive) {
      this.lastMode = sim.mode;
      this.lastTakedownActive = takedownActive;
      if (this.gameplayLayer) {
        this.gameplayLayer.style.display =
          sim.mode === "playing" && !takedownActive ? "block" : "none";
      }
      if (this.letterboxTopEl && this.letterboxBottomEl && this.takedownBannerEl) {
        const d = takedownActive ? "block" : "none";
        this.letterboxTopEl.style.display = d;
        this.letterboxBottomEl.style.display = d;
        this.takedownBannerEl.style.display = d;
      }
      this.titleOverlay?.classList.toggle("visible", sim.mode === "menu");
      this.pauseOverlay?.classList.toggle("visible", sim.mode === "paused");
      this.endOverlay?.classList.toggle("visible", sim.mode === "victory" || sim.mode === "defeat");
      // Force selection refresh on mode switch
      this.lastEndSelected = -1;
      this.lastPauseSelected = -1;
      this.lastTitleSelected = -1;
    }

    if (takedownActive) {
      return;
    }

    if (sim.mode === "menu") {
      this.updateTitleStageSelector();
      if (this.lastTitleSelected !== sim.menuSelectedIndex) {
        this.lastTitleSelected = sim.menuSelectedIndex;
        for (let i = 0; i < this.titleButtons.length; i += 1) {
          this.titleButtons[i]?.classList.toggle("selected", i === sim.menuSelectedIndex);
        }
      }
      return;
    }

    if (sim.mode === "paused") {
      const pauseSig = `${inputMode}:${sim.levelId}`;
      if (this.lastPauseGuideSig !== pauseSig) {
        this.lastPauseGuideSig = pauseSig;
        this.renderPauseGuide(useXboxControls);
      }
      if (this.lastPauseSelected !== sim.pauseSelectedIndex) {
        this.lastPauseSelected = sim.pauseSelectedIndex;
        for (let i = 0; i < this.pauseButtons.length; i += 1) {
          this.pauseButtons[i]?.classList.toggle("selected", i === sim.pauseSelectedIndex);
        }
      }
      return;
    }

    if (sim.mode === "victory" || sim.mode === "defeat") {
      const availableOpts = sim.getAvailableEndOptions();
      const hasNextStage = sim.mode === "victory" && getNextLevelId(sim.levelId) !== null;
      const endSig = `${sim.mode}:${sim.levelId}:${hasNextStage ? "1" : "0"}:${sim.rankSummary.rank}:${String(sim.rankSummary.score)}:${String(sim.goldenAcornCount)}:${String(sim.takedownCount)}:${String(sim.brownAcornCount)}:${formatHeistClock(sim.elapsedSec)}`;
      if (this.lastEndSig !== endSig) {
        this.lastEndSig = endSig;
        const isVictory = sim.mode === "victory";
        this.endCardEl?.classList.toggle("defeat", !isVictory);
        if (this.endEyebrowEl) {
          this.endEyebrowEl.textContent = isVictory
            ? sim.level.clearEyebrow
            : "MEN-IN-BLACK CONTAINMENT";
        }
        if (this.endTitleEl) {
          this.endTitleEl.textContent = isVictory ? "HEIST COMPLETE!" : "CAUGHT BY THE AGENCY!";
        }
        if (this.endRankRowEl) {
          this.endRankRowEl.style.display = isVictory ? "flex" : "none";
        }
        if (this.endRankBadgeEl && this.endRankLabelEl && this.endRankScoreEl) {
          this.endRankBadgeEl.textContent = sim.rankSummary.rank;
          this.endRankLabelEl.textContent = `HEIST RANK • ${sim.rankSummary.rankTitle}`;
          this.endRankScoreEl.textContent = `${sim.rankSummary.score.toLocaleString()} PTS`;
        }
        if (this.endTimeEl) this.endTimeEl.textContent = formatHeistClock(sim.elapsedSec);
        if (this.endGoldenEl) {
          this.endGoldenEl.textContent = `${String(sim.goldenAcornCount)} / ${String(sim.goldenAcorns.length)}`;
        }
        if (this.endTakedownsEl) this.endTakedownsEl.textContent = String(sim.takedownCount);
        if (this.endAcornsEl) this.endAcornsEl.textContent = String(sim.brownAcornCount);
        for (const item of this.endButtons) {
          const visible = availableOpts.includes(item.id);
          item.btn.style.display = visible ? "flex" : "none";
        }
      }
      if (this.lastEndSelected !== sim.endSelectedIndex) {
        this.lastEndSelected = sim.endSelectedIndex;
        const selectedId = availableOpts[sim.endSelectedIndex];
        for (const item of this.endButtons) {
          item.btn.classList.toggle("selected", item.id === selectedId);
        }
      }
      return;
    }

    // --- Live Gameplay HUD updates (dirty-checked for zero DOM thrash) ---
    this.updateStatusBar();
    const bossVisible = this.updateBossBar();
    this.updateStageObjective(bossVisible);
    this.updateReticle();
    this.updateDiegeticAmmoArc();
    this.updateWeaponStrip();
    this.updateContextualPrompt(useXboxControls, pointerLocked);
    this.updateToast(sim.toast);
  }

  private updateStatusBar(): void {
    const sim = this.sim;
    const sig = `${sim.levelId}:${String(sim.goldenAcornCount)}:${String(sim.brownAcornCount)}:${String(sim.player.hp)}:${String(sim.wantedStars)}`;
    if (sig === this.lastStatusSig) return;
    this.lastStatusSig = sig;

    if (this.stageLabelEl) {
      this.stageLabelEl.textContent = `STAGE ${String(sim.level.stageNumber)} • ${sim.level.title.toUpperCase()}`;
    }
    if (this.goldenPillEl) {
      this.goldenPillEl.textContent = `★ ${String(sim.goldenAcornCount)} / ${String(sim.goldenAcorns.length)}`;
    }
    if (this.brownCountEl) {
      this.brownCountEl.textContent = `ACORNS: ${String(sim.brownAcornCount)}`;
    }
    for (let i = 0; i < this.heartEls.length; i += 1) {
      this.heartEls[i]?.classList.toggle("empty", i >= sim.player.hp);
    }
    if (this.wantedEl) {
      this.wantedEl.textContent = sim.wantedStars > 0 ? "★".repeat(sim.wantedStars) : "";
    }
  }

  private updateBossBar(): boolean {
    if (!this.bossBarEl || !this.bossNameEl || !this.bossHpTextEl || !this.bossFillEl) {
      return false;
    }

    const tank = this.sim.getActiveBossTank();
    if (tank) {
      let intactTreads = 0;
      for (let i = 0; i < tank.treads.length; i += 1) {
        if (!tank.treads[i]?.destroyed) {
          intactTreads += 1;
        }
      }
      const stunned = tank.state === "stunned_hatch_open";
      const sig = `tank:${String(tank.phase)}:${tank.state}:${String(tank.phaseHp)}/${String(tank.phaseMaxHp)}:${String(intactTreads)}`;
      if (sig !== this.lastBossSig) {
        this.lastBossSig = sig;
        this.bossBarEl.style.display = "block";
        this.bossBarEl.classList.toggle("tank-stunned", stunned);
        this.bossNameEl.textContent = stunned
          ? `FATHER'S TANK • PHASE ${String(tank.phase)}/3 — HATCH OPEN!`
          : `FATHER'S TANK • PHASE ${String(tank.phase)}/3`;
        this.bossHpTextEl.textContent = stunned
          ? `HATCH ${String(tank.phaseHp)}/${String(tank.phaseMaxHp)}`
          : `TREADS ${String(intactTreads)}/4 • HP ${String(tank.phaseHp)}`;
        const pct = Math.max(0, Math.min(100, Math.round((tank.phaseHp / tank.phaseMaxHp) * 100)));
        this.bossFillEl.style.width = `${String(pct)}%`;
      }
      return true;
    }

    const boss = this.sim.getActiveBoss();
    const sig = boss ? `agent:${boss.name}:${String(boss.hp)}/${String(boss.maxHp)}` : "none";
    if (sig !== this.lastBossSig) {
      this.lastBossSig = sig;
      this.bossBarEl.classList.toggle("tank-stunned", false);
      if (!boss) {
        this.bossBarEl.style.display = "none";
      } else {
        this.bossBarEl.style.display = "block";
        this.bossNameEl.textContent = `BOSS • ${boss.name.toUpperCase()}`;
        this.bossHpTextEl.textContent = `${String(boss.hp)} / ${String(boss.maxHp)}`;
        const pct = Math.max(0, Math.min(100, Math.round((boss.hp / boss.maxHp) * 100)));
        this.bossFillEl.style.width = `${String(pct)}%`;
      }
    }
    return boss !== null;
  }

  private updateStageObjective(bossVisible: boolean): void {
    if (!this.stageObjectiveEl) return;
    const sim = this.sim;
    let text = "";
    let complete = false;

    if (sim.shootTargets.length > 0) {
      let westTotal = 0;
      let westLit = 0;
      let eastTotal = 0;
      let eastLit = 0;
      for (let i = 0; i < sim.shootTargets.length; i += 1) {
        const t = sim.shootTargets[i];
        if (!t) continue;
        if (t.groupId === "west-targets") {
          westTotal += 1;
          if (t.lit) westLit += 1;
        } else if (t.groupId === "east-targets") {
          eastTotal += 1;
          if (t.lit) eastLit += 1;
        }
      }
      text = `TARGETS • WEST ${String(westLit)}/${String(westTotal)} • EAST ${String(eastLit)}/${String(eastTotal)}`;
      complete = westLit === westTotal && eastLit === eastTotal;
    } else if (sim.slideChutes.length > 0) {
      let done = 0;
      for (let i = 0; i < sim.slideChutes.length; i += 1) {
        if (sim.slideChutes[i]?.completed) {
          done += 1;
        }
      }
      text =
        done === sim.slideChutes.length
          ? `SLIDE FAST PASS • ${String(done)}/${String(sim.slideChutes.length)} GOLD UNLOCKED!`
          : `SLIDE FAST PASS • ${String(done)} / ${String(sim.slideChutes.length)} GOLD`;
      complete = done === sim.slideChutes.length;
    } else if (sim.movingPlatforms.length > 0) {
      let lockedGroups = 0;
      for (let i = 0; i < sim.goldenAcorns.length; i += 1) {
        const g = sim.goldenAcorns[i];
        if (g && g.lockKind === "agent-group" && !sim.isGoldenAcornUnlocked(g)) {
          lockedGroups += 1;
        }
      }
      text =
        lockedGroups > 0
          ? `SKY ISLANDS • ${String(lockedGroups)} SQUAD LOCK${lockedGroups === 1 ? "" : "S"} REMAINING`
          : "SKY ISLANDS • ALL SQUADS CLEARED — REACH SUMMIT FLAGPOLE!";
      complete = lockedGroups === 0;
    }

    const sig = `${text}:${complete ? "1" : "0"}:${bossVisible ? "1" : "0"}`;
    if (sig === this.lastObjectiveSig) return;
    this.lastObjectiveSig = sig;

    if (!text) {
      this.stageObjectiveEl.style.display = "none";
      return;
    }
    this.stageObjectiveEl.style.display = "block";
    this.stageObjectiveEl.textContent = text;
    this.stageObjectiveEl.classList.toggle("below-boss", bossVisible);
    this.stageObjectiveEl.classList.toggle("complete", complete);
  }

  private updateReticle(): void {
    if (!this.reticleWrapEl) return;
    const p = this.sim.player;
    const hitState = p.hitMarkerTimer > 0 ? (p.hitMarkerCrit ? "crit" : "hit") : "idle";
    const sig = `${p.adsActive ? "1" : "0"}:${hitState}`;
    if (sig === this.lastReticleSig) return;
    this.lastReticleSig = sig;
    this.reticleWrapEl.classList.toggle("ads", p.adsActive);
    this.reticleWrapEl.classList.toggle("hit", hitState === "hit");
    this.reticleWrapEl.classList.toggle("crit", hitState === "crit");
  }

  private updateDiegeticAmmoArc(): void {
    const p = this.sim.player;
    const spec = WEAPON_SPECS[p.equippedWeapon];
    const ammo = p.ammoByWeapon[p.equippedWeapon];
    const circleBucket = Math.round(p.reloadCircles * 20);

    // 1. Update Golden Reload Rings only when quantized reload circle bucket changes
    if (circleBucket !== this.lastReloadRingsBucket) {
      this.lastReloadRingsBucket = circleBucket;
      for (let i = 0; i < this.reloadRings.length; i += 1) {
        const ring = this.reloadRings[i];
        if (!ring) continue;
        const fill = Math.max(0, Math.min(1, p.reloadCircles - i));
        const offset = RELOAD_RING_CIRCUMFERENCE * (1 - fill);
        ring.progressCircle.setAttribute("stroke-dashoffset", offset.toFixed(2));
        ring.wrap.classList.toggle("ready", fill >= 0.99);
        ring.wrap.classList.toggle("spent", fill < 0.05);
      }
    }

    // 2. Update Bullet Pips only when weapon or ammo count actually changes
    const weaponChanged = p.equippedWeapon !== this.lastBulletPipsWeapon;
    if (!weaponChanged && ammo === this.lastBulletPipsAmmo) {
      return;
    }
    this.lastBulletPipsWeapon = p.equippedWeapon;
    this.lastBulletPipsAmmo = ammo;

    const pipCount = spec.id === "smg" ? 12 : Math.min(MAX_BULLET_PIPS, spec.magSize);
    const filledPips =
      spec.id === "smg" ? Math.ceil((ammo / spec.magSize) * pipCount) : Math.min(pipCount, ammo);
    const variantClass = spec.id === "shotgun" ? "shell" : spec.id === "rocket" ? "rocket" : "";

    for (let i = 0; i < this.bulletPips.length; i += 1) {
      const pip = this.bulletPips[i];
      if (!pip) continue;
      if (i >= pipCount) {
        if (weaponChanged) {
          pip.style.display = "none";
        }
        continue;
      }
      if (weaponChanged) {
        pip.style.display = "block";
        const t = pipCount === 1 ? 0.5 : i / (pipCount - 1);
        const x = Math.round(44 + Math.sin(t * Math.PI) * 18);
        const y = Math.round(14 + t * 110);
        const tiltDeg = Math.round((t - 0.5) * 28);
        pip.style.left = `${String(x)}px`;
        pip.style.top = `${String(y)}px`;
        pip.style.transform = `rotate(${String(tiltDeg)}deg)`;
      }
      const isLoaded = pipCount - 1 - i < filledPips;
      pip.className = `sq-bullet-pip${variantClass ? ` ${variantClass}` : ""}${isLoaded ? "" : " spent"}`;
    }
  }

  private updateWeaponStrip(): void {
    const p = this.sim.player;
    const spec = WEAPON_SPECS[p.equippedWeapon];
    const ammo = p.ammoByWeapon[p.equippedWeapon];
    const reloading = p.reloadingTimer > 0;
    let unlockedMask = 0;
    for (let i = 0; i < WEAPON_ORDER.length; i += 1) {
      const wId = WEAPON_ORDER[i];
      if (wId && p.unlockedWeapons.includes(wId)) {
        unlockedMask |= 1 << i;
      }
    }
    const sig = `${p.equippedWeapon}:${String(ammo)}:${reloading ? "1" : "0"}:${String(unlockedMask)}`;
    if (sig === this.lastWeaponSig) return;
    this.lastWeaponSig = sig;

    if (this.weaponNameEl) {
      this.weaponNameEl.textContent = spec.name.toUpperCase();
    }
    if (this.weaponAmmoEl) {
      this.weaponAmmoEl.textContent = reloading
        ? "RELOADING..."
        : `${String(ammo)} / ${String(spec.magSize)}`;
    }
    for (const slot of this.weaponSlotEls) {
      const unlocked = p.unlockedWeapons.includes(slot.id);
      const active = p.equippedWeapon === slot.id;
      slot.el.classList.toggle("unlocked", unlocked);
      slot.el.classList.toggle("active", active);
    }
  }

  private updateContextualPrompt(useXboxControls: boolean, pointerLocked: boolean): void {
    if (!this.promptPillEl) return;
    const prompt = this.sim.contextualPrompt;
    const showPointerHint = !prompt && !useXboxControls && !pointerLocked;
    const sig = prompt
      ? `${prompt.kind}:${prompt.label}:${useXboxControls ? "x" : "k"}`
      : showPointerHint
        ? "pointer"
        : "none";
    if (sig === this.lastPromptSig) return;
    this.lastPromptSig = sig;

    if (sig === "none") {
      this.promptPillEl.style.display = "none";
      return;
    }

    const doc = this.promptPillEl.ownerDocument;
    this.promptPillEl.textContent = "";
    this.promptPillEl.style.display = "inline-flex";

    if (showPointerHint) {
      this.promptPillEl.className = "sq-prompt-pill pointer";
      const txt = doc.createElement("span");
      txt.textContent = "CLICK TO AIM";
      this.promptPillEl.appendChild(txt);
      return;
    }

    if (!prompt) return;
    const variantCls = prompt.kind === "bite" ? " bite" : prompt.kind === "reload" ? " reload" : "";
    this.promptPillEl.className = `sq-prompt-pill${variantCls}`;

    if (useXboxControls) {
      const glyph = prompt.kind === "takedown" ? "Y" : "X";
      appendInlineHintElements(doc, this.promptPillEl, [{ glyph }, ` ${prompt.label}`], {
        sizePx: 22,
        inline: true,
      });
    } else {
      const key = prompt.kind === "takedown" ? "Q" : "R";
      this.promptPillEl.appendChild(createKeycap(doc, key));
      const txt = doc.createElement("span");
      txt.textContent = prompt.label;
      this.promptPillEl.appendChild(txt);
    }
  }

  private updateToast(toast: HudToast | null): void {
    if (!this.toastEl) return;
    const sig = toast ? `${toast.tone}:${toast.text}` : "";
    if (sig === this.lastToastSig) return;
    this.lastToastSig = sig;
    if (!toast) {
      this.toastEl.style.display = "none";
      return;
    }
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `sq-toast ${toast.tone}`;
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
