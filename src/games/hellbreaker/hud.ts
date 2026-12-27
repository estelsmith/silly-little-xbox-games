import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import { GAME_TITLE, PALETTE } from "./constants.ts";
import type {
  GameMode,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  ShieldState,
  SlayerPortraitMood,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";
const SHIELD_ARC_CIRCUMFERENCE = 2 * Math.PI * 28; // r = 28

interface MenuButtonBinding {
  readonly element: HTMLButtonElement;
  readonly labelEl: HTMLSpanElement;
  readonly onActivate: () => void;
}

interface ControlBindingRow {
  readonly action: string;
  readonly xbox: readonly InlineHintToken[];
  readonly kbm: readonly string[];
}

interface TipRowSpec {
  readonly title: string;
  readonly accent: string;
  readonly xbox: readonly InlineHintToken[];
  readonly kbm: readonly string[];
}

const CONTROLS_ROWS: readonly ControlBindingRow[] = [
  { action: "Move / Auto-Sprint", xbox: [{ glyph: "LS" }], kbm: ["WASD"] },
  { action: "Look / Aim", xbox: [{ glyph: "RS" }], kbm: ["Mouse"] },
  { action: "Combat Shotgun", xbox: [{ glyph: "RT" }], kbm: ["LMB"] },
  { action: "Shield Block & Green Parry", xbox: [{ glyph: "LT" }], kbm: ["RMB", "E"] },
  { action: "Shield Saw Throw / Recall", xbox: [{ glyph: "LB" }], kbm: ["Shift"] },
  { action: "Power Gauntlet Melee", xbox: [{ glyph: "RB" }], kbm: ["F"] },
  { action: "Jump / Heavy Slam", xbox: [{ glyph: "A" }], kbm: ["Space"] },
  { action: "Pause / Resume", xbox: [{ glyph: "MENU" }], kbm: ["Esc"] },
];

const COMBAT_TIPS: readonly TipRowSpec[] = [
  {
    title: "GREEN HELL SURGE PARRY",
    accent: PALETTE.parryGreenCore,
    xbox: [
      "Tap ",
      { glyph: "LT" },
      " as a Green Surge orb or Hell Knight slam lands to reflect 2.5x damage & refill +1 Melee.",
    ],
    kbm: [
      "Tap RMB / E as a Green Surge orb or Hell Knight slam lands to reflect 2.5x damage & refill +1 Melee.",
    ],
  },
  {
    title: "SHIELD SAW THROW & EMBED",
    accent: PALETTE.shieldCyan,
    xbox: [
      "Press ",
      { glyph: "LB" },
      " to cleave Imp Stalkers and embed spinning into Armored Hell Knights for a 2.5s stun.",
    ],
    kbm: [
      "Press Shift to cleave Imp Stalkers and embed spinning into Armored Hell Knights for a 2.5s stun.",
    ],
  },
  {
    title: "NO-SOFTLOCK COMBAT LOOP",
    accent: PALETTE.focusEmber,
    xbox: [
      "Power Gauntlet hits (",
      { glyph: "RB" },
      ") always drop Shotgun shells; burning Shotgun kills drop Armor shards.",
    ],
    kbm: [
      "Power Gauntlet hits (F) always drop Shotgun shells; burning Shotgun kills drop Armor shards.",
    ],
  },
];

function createSvgElement(doc: Document, tag: string): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement(tag);
}

function setAttrs(el: Element, attrs: Readonly<Record<string, string>>): void {
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const secStr = secs < 10 ? `0${secs.toFixed(1)}` : secs.toFixed(1);
  return `${String(mins)}:${secStr}`;
}

function shieldStateLabel(state: ShieldState, parryActive: boolean): string {
  if (parryActive) return "PARRY";
  switch (state) {
    case "ready":
      return "READY";
    case "raising":
    case "blocking":
      return "BLOCK";
    case "thrown":
      return "THROWN";
    case "embedded":
      return "EMBED";
    case "recalling":
      return "RECALL";
    case "guard-broken":
      return "BROKEN";
  }
}

function isShieldRetracted(state: ShieldState): boolean {
  return state === "thrown" || state === "embedded" || state === "recalling";
}

function buildStyles(): string {
  return `
.hb-hud-root {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  color: #E7F2F4;
  z-index: 10;
}
.hb-hud-stage {
  position: absolute;
  left: 50%;
  top: 50%;
  width: ${String(LOGICAL_W)}px;
  height: ${String(LOGICAL_H)}px;
  transform-origin: center center;
  overflow: hidden;
}
.hb-hidden {
  display: none !important;
}
.hb-vignette-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.hb-damage-vignette,
.hb-lowhp-vignette,
.hb-parry-vignette {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 70ms linear;
}
.hb-lowhp-vignette {
  box-shadow: inset 0 0 92px 24px rgba(178, 18, 24, 0.72);
}
.hb-lowhp-vignette.is-active {
  opacity: 1;
}
.hb-parry-vignette {
  box-shadow: inset 0 0 76px 18px rgba(74, 255, 145, 0.62);
}
.hb-parry-vignette.is-active {
  opacity: 1;
}

/* Playing Combat HUD */
.hb-playing-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

/* Top-Left Objective Tracker (ref-03) */
.hb-objective-box {
  position: absolute;
  left: 64px;
  top: 36px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.hb-objective-bang {
  width: 4px;
  height: 36px;
  margin-top: 3px;
  background: linear-gradient(180deg, #B6F7FF 0%, ${PALETTE.hudCyan} 70%, transparent 100%);
  position: relative;
  flex-shrink: 0;
}
.hb-objective-bang::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -6px;
  width: 4px;
  height: 4px;
  background: ${PALETTE.hudCyan};
}
.hb-objective-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 300px;
}
.hb-objective-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #C7F6FC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
  line-height: 1.1;
}
.hb-objective-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #DCEEF2;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-objective-diamond {
  color: ${PALETTE.hudCyan};
  font-size: 12px;
}
.hb-objective-rule {
  height: 2px;
  width: 260px;
  background: linear-gradient(90deg, rgba(126, 230, 242, 0.72) 0%, rgba(126, 230, 242, 0.16) 80%, transparent 100%);
}
.hb-objective-meta {
  display: flex;
  gap: 16px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.09em;
  color: #9CC8D2;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-objective-parries {
  color: ${PALETTE.parryGreenCore};
}

/* Top-Center Wave Banner & Toast */
.hb-wave-banner {
  position: absolute;
  left: 50%;
  top: 46px;
  transform: translateX(-50%);
  padding: 8px 34px;
  background: linear-gradient(90deg, rgba(7, 13, 14, 0) 0%, rgba(11, 20, 22, 0.94) 18%, rgba(11, 20, 22, 0.94) 82%, rgba(7, 13, 14, 0) 100%);
  border-top: 1px solid rgba(232, 106, 36, 0.85);
  border-bottom: 1px solid rgba(232, 106, 36, 0.85);
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #F6DFC2;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.95);
  white-space: nowrap;
}
.hb-toast-banner {
  position: absolute;
  left: 50%;
  top: 98px;
  transform: translateX(-50%);
  padding: 4px 18px;
  background: rgba(7, 13, 14, 0.9);
  border: 1px solid rgba(126, 230, 242, 0.45);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #DDF7FB;
}
.hb-pointer-hint {
  position: absolute;
  right: 64px;
  top: 40px;
  padding: 6px 14px;
  background: rgba(7, 13, 14, 0.9);
  border: 1px solid rgba(232, 106, 36, 0.55);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #EBD8C3;
}

/* Center Reticle (ref-03) */
.hb-reticle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0;
  height: 0;
}
.hb-reticle-dot {
  position: absolute;
  left: -2px;
  top: -2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #F4FBFF;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.9);
}
.hb-reticle-arc {
  position: absolute;
  top: -16px;
  width: 10px;
  height: 32px;
  border: 2px solid rgba(220, 244, 249, 0.9);
  box-sizing: border-box;
}
.hb-reticle-arc-left {
  left: -24px;
  border-right: none;
  border-radius: 14px 0 0 14px;
}
.hb-reticle-arc-right {
  left: 14px;
  border-left: none;
  border-radius: 0 14px 14px 0;
}
.hb-reticle-hit {
  position: absolute;
  left: -14px;
  top: -14px;
  width: 28px;
  height: 28px;
  opacity: 0;
}
.hb-reticle-hit.is-active {
  opacity: 1;
}
.hb-reticle-parry-ring {
  position: absolute;
  left: -26px;
  top: -26px;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: 3px solid ${PALETTE.parryGreenCore};
  box-shadow: 0 0 12px rgba(34, 232, 94, 0.85);
  opacity: 0;
}
.hb-reticle-parry-ring.is-active {
  opacity: 1;
}
.hb-reticle-pips {
  position: absolute;
  left: -18px;
  top: 24px;
  width: 36px;
  display: flex;
  justify-content: center;
  gap: 5px;
}
.hb-reticle-pip {
  width: 6px;
  height: 11px;
  border-radius: 50% 50% 42% 42% / 72% 72% 28% 28%;
  background: rgba(160, 188, 198, 0.25);
  border: 1px solid rgba(220, 240, 246, 0.45);
  transform: rotate(12deg);
}
.hb-reticle-pip.is-filled {
  background: #F6FCFF;
  border-color: #FFFFFF;
  box-shadow: 0 0 5px rgba(180, 242, 255, 0.65);
}

/* Bottom-Left Shield Saw Dial (ref-03) */
.hb-shield-cluster {
  position: absolute;
  left: 64px;
  bottom: 36px;
  display: flex;
  align-items: flex-end;
  gap: 12px;
}
.hb-shield-dial-wrap {
  position: relative;
  width: 74px;
  height: 74px;
}
.hb-shield-svg {
  width: 74px;
  height: 74px;
  overflow: visible;
}
.hb-shield-teeth {
  transform-origin: 37px 37px;
  transition: transform 90ms ease-out, opacity 90ms ease-out;
}
.hb-shield-teeth.is-retracted {
  transform: scale(0.68);
  opacity: 0.35;
}
.hb-shield-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 4px;
}
.hb-shield-status {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: ${PALETTE.shieldCyan};
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-shield-status.is-parry {
  color: ${PALETTE.parryGreenCore};
}
.hb-shield-status.is-broken {
  color: #FF5252;
}
.hb-shield-prompts {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: #CBE2E8;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}

/* Bottom-Center Survival Cluster (ref-03) */
.hb-survival-cluster {
  position: absolute;
  left: 50%;
  bottom: 36px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
}
.hb-vital-num {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 28px;
  font-weight: 700;
  min-width: 52px;
  line-height: 1;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
}
.hb-armor-num {
  text-align: right;
  color: #DDFCE8;
}
.hb-health-num {
  text-align: left;
  color: #E2F3FF;
}
.hb-health-num.is-critical {
  color: #FF5252;
}
.hb-chevron-svg {
  width: 58px;
  height: 64px;
  flex-shrink: 0;
}
.hb-slayer-portrait {
  width: 56px;
  height: 62px;
  flex-shrink: 0;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.92));
}

/* Bottom-Right Melee & Combat Shotgun Cluster (ref-03) */
.hb-weapon-cluster {
  position: absolute;
  right: 64px;
  bottom: 36px;
  display: flex;
  align-items: flex-end;
  gap: 18px;
}
.hb-melee-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 2px;
}
.hb-melee-pips-col {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.hb-melee-pips {
  display: flex;
  gap: 5px;
}
.hb-melee-pip {
  width: 8px;
  height: 14px;
  border-radius: 50% 50% 42% 42% / 72% 72% 28% 28%;
  background: rgba(164, 194, 204, 0.22);
  border: 1px solid rgba(226, 245, 250, 0.45);
  transform: rotate(18deg);
}
.hb-melee-pip.is-filled {
  background: #F7FDFF;
  border-color: #FFFFFF;
}
.hb-melee-recharge-track {
  width: 40px;
  height: 3px;
  background: rgba(140, 174, 184, 0.26);
}
.hb-melee-recharge-fill {
  height: 100%;
  width: 0%;
  background: #D8F5FC;
}
.hb-melee-count {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 26px;
  font-weight: 700;
  color: #EFF9FC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
  line-height: 1;
}
.hb-weapon-divider {
  width: 1px;
  height: 40px;
  background: linear-gradient(180deg, transparent 0%, rgba(180, 214, 224, 0.55) 50%, transparent 100%);
}
.hb-shotgun-box {
  display: flex;
  align-items: center;
  gap: 10px;
}
.hb-ammo-count {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 32px;
  font-weight: 700;
  min-width: 40px;
  text-align: right;
  color: #F2FAFC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
  line-height: 1;
}
.hb-ammo-count.is-low {
  color: #FFB84D;
}
.hb-ammo-count.is-empty {
  color: #FF4D4D;
}
.hb-shotgun-icon-col {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}
.hb-prompt-inline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.hb-keycap {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(12, 22, 26, 0.94);
  border: 1px solid rgba(196, 224, 232, 0.72);
  color: #F2FAFC;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.05em;
  line-height: 1.2;
}

/* Overlays & Forged-Ember Sword-Bar Menus (ref-01) */
.hb-overlay {
  position: absolute;
  inset: 0;
  pointer-events: auto;
}
.hb-overlay-title {
  background: linear-gradient(90deg, rgba(7, 13, 14, 0.92) 0%, rgba(7, 13, 14, 0.74) 36%, rgba(7, 13, 14, 0.14) 68%, rgba(7, 13, 14, 0.0) 100%);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 58px 72px 44px 72px;
  box-sizing: border-box;
}
.hb-overlay-modal {
  background: rgba(7, 13, 14, 0.86);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 48px 64px 40px 64px;
  box-sizing: border-box;
}
.hb-brand-block {
  max-width: 460px;
}
.hb-brand-title {
  margin: 0;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 56px;
  font-weight: 900;
  letter-spacing: 0.09em;
  color: #E7D2B3;
  text-shadow: 0 4px 14px rgba(0, 0, 0, 0.95), 0 0 22px rgba(232, 106, 36, 0.32);
  line-height: 1.02;
}
.hb-brand-sub-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}
.hb-brand-rule {
  height: 2px;
  flex: 1;
  max-width: 68px;
  background: linear-gradient(90deg, transparent, ${PALETTE.focusEmber}, transparent);
}
.hb-brand-sub {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.22em;
  color: #DF9559;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
}
.hb-records-strip {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  padding: 10px 14px;
  background: rgba(13, 24, 28, 0.9);
  border-left: 3px solid ${PALETTE.focusEmber};
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #B4CDD4;
}
.hb-records-strip strong {
  color: #F4EFE6;
}
.hb-menu-list {
  display: flex;
  flex-direction: column;
  width: 360px;
  margin-top: 26px;
}
.hb-sword-btn {
  position: relative;
  appearance: none;
  border: none;
  border-top: 1px solid rgba(148, 178, 188, 0.16);
  border-bottom: 1px solid rgba(148, 178, 188, 0.16);
  background: transparent;
  color: #93ADB6;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-align: left;
  padding: 13px 22px 13px 26px;
  cursor: pointer;
  outline: none;
  transition: color 90ms ease, background 90ms ease;
}
.hb-sword-btn::before {
  content: "";
  position: absolute;
  left: -7px;
  top: 50%;
  width: 11px;
  height: 11px;
  transform: translateY(-50%) rotate(45deg);
  background: transparent;
  border: 1px solid transparent;
}
.hb-sword-btn.is-focused {
  color: #FFF7EC;
  background: linear-gradient(90deg, rgba(168, 60, 16, 0.74) 0%, rgba(74, 29, 11, 0.62) 58%, rgba(18, 12, 10, 0.08) 100%);
  border-top: 1px solid ${PALETTE.focusEmber};
  border-bottom: 1px solid ${PALETTE.focusEmber};
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9);
}
.hb-sword-btn.is-focused::before {
  background: #FFB46E;
  border-color: ${PALETTE.focusEmber};
  box-shadow: 0 0 10px ${PALETTE.focusEmber};
}

/* Pause Layout + Side-by-Side Controls Guide */
.hb-pause-grid {
  display: flex;
  align-items: flex-start;
  gap: 44px;
  flex: 1;
  margin-top: 18px;
}
.hb-pause-col {
  width: 370px;
  flex-shrink: 0;
}
.hb-modal-heading {
  margin: 0;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 40px;
  font-weight: 900;
  letter-spacing: 0.14em;
  color: #EDE1CE;
  text-shadow: 0 3px 10px rgba(0, 0, 0, 0.95);
}
.hb-modal-heading.is-victory {
  color: #8CF5B4;
}
.hb-modal-heading.is-defeat {
  color: #FF6E5E;
}
.hb-modal-sub {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #9BC0CA;
}
.hb-controls-panel {
  flex: 1;
  background: linear-gradient(180deg, rgba(11, 21, 24, 0.96) 0%, rgba(7, 13, 14, 0.95) 100%);
  border: 1px solid rgba(232, 106, 36, 0.58);
  padding: 20px 24px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.hb-panel-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #F4D2A7;
  border-bottom: 1px solid rgba(232, 106, 36, 0.42);
  padding-bottom: 8px;
}
.hb-controls-table {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 20px;
}
.hb-control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  background: rgba(18, 32, 36, 0.85);
  border-left: 2px solid rgba(126, 230, 242, 0.55);
  font-size: 13px;
  color: #DDEEF2;
}
.hb-tips-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hb-tip-card {
  padding: 8px 12px;
  background: rgba(15, 26, 30, 0.92);
  border-left: 3px solid ${PALETTE.focusEmber};
  font-size: 12px;
  line-height: 1.4;
  color: #CBE0E6;
}
.hb-tip-title {
  font-weight: 800;
  letter-spacing: 0.08em;
  margin-bottom: 2px;
}

/* Victory / Defeat Summary Grid */
.hb-summary-card {
  max-width: 720px;
  margin-top: 22px;
  padding: 18px 22px;
  background: linear-gradient(180deg, rgba(13, 24, 28, 0.96) 0%, rgba(7, 13, 14, 0.95) 100%);
  border: 1px solid rgba(232, 106, 36, 0.52);
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 14px;
}
.hb-stat-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hb-stat-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #8FB2BC;
}
.hb-stat-value {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 24px;
  font-weight: 700;
  color: #F6F1E8;
}

/* Footer Hint Bar */
.hb-hint-footer {
  display: flex;
  align-items: center;
  gap: 24px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #C4DAE0;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
`;
}

export class HellbreakerHud {
  private readonly actions: HellbreakerHudActions;
  private readonly doc: Document | null = null;
  private readonly root: HTMLDivElement | null = null;
  private readonly stage: HTMLDivElement | null = null;

  // Combat HUD elements
  private readonly playingHud: HTMLDivElement | null = null;
  private readonly damageVignette: HTMLDivElement | null = null;
  private readonly lowHpVignette: HTMLDivElement | null = null;
  private readonly parryVignette: HTMLDivElement | null = null;
  private readonly objectiveSubEl: HTMLSpanElement | null = null;
  private readonly scoreReadoutEl: HTMLSpanElement | null = null;
  private readonly parryReadoutEl: HTMLSpanElement | null = null;
  private readonly waveBannerEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;
  private readonly pointerHintEl: HTMLDivElement | null = null;

  // Center reticle
  private readonly reticleArcLeft: HTMLDivElement | null = null;
  private readonly reticleArcRight: HTMLDivElement | null = null;
  private readonly reticleHitSvg: Element | null = null;
  private readonly reticleHitLine1: Element | null = null;
  private readonly reticleHitLine2: Element | null = null;
  private readonly reticleParryRing: HTMLDivElement | null = null;
  private readonly reticlePips: HTMLDivElement[] = [];

  // Shield Saw Dial
  private readonly shieldArcEl: Element | null = null;
  private readonly shieldTeethGroup: Element | null = null;
  private readonly shieldStatusEl: HTMLDivElement | null = null;
  private readonly shieldPromptEl: HTMLDivElement | null = null;

  // Bottom-center survival cluster
  private readonly armorNumEl: HTMLDivElement | null = null;
  private readonly armorFillRect: Element | null = null;
  private readonly healthNumEl: HTMLDivElement | null = null;
  private readonly healthFillRect: Element | null = null;
  private readonly healthChevronStroke: Element | null = null;
  private readonly portraitSvg: Element | null = null;
  private readonly portraitMoodLayers = new Map<SlayerPortraitMood, Element>();

  // Bottom-right weapon cluster
  private readonly meleePips: HTMLDivElement[] = [];
  private readonly meleeCountEl: HTMLDivElement | null = null;
  private readonly meleeRechargeFill: HTMLDivElement | null = null;
  private readonly meleePromptEl: HTMLDivElement | null = null;
  private readonly ammoCountEl: HTMLDivElement | null = null;
  private readonly shotgunPromptEl: HTMLDivElement | null = null;

  // Overlays & Menus
  private readonly titleOverlay: HTMLDivElement | null = null;
  private readonly titleRecordsEl: HTMLDivElement | null = null;
  private readonly titleHintFooter: HTMLDivElement | null = null;

  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly controlsPanel: HTMLDivElement | null = null;
  private readonly controlsTableEl: HTMLDivElement | null = null;
  private readonly controlsTipsEl: HTMLDivElement | null = null;
  private readonly pauseHintFooter: HTMLDivElement | null = null;
  private readonly muteLabelEl: HTMLSpanElement | null = null;

  private readonly outcomeOverlay: HTMLDivElement | null = null;
  private readonly outcomeHeadingEl: HTMLHeadingElement | null = null;
  private readonly outcomeSubEl: HTMLDivElement | null = null;
  private readonly outcomeStatScore: HTMLDivElement | null = null;
  private readonly outcomeStatWaves: HTMLDivElement | null = null;
  private readonly outcomeStatParries: HTMLDivElement | null = null;
  private readonly outcomeStatTime: HTMLDivElement | null = null;
  private readonly outcomeStatBest: HTMLDivElement | null = null;
  private readonly outcomeHintFooter: HTMLDivElement | null = null;

  private readonly menuButtons: Record<Exclude<GameMode, "playing">, MenuButtonBinding[]> = {
    title: [],
    paused: [],
    victory: [],
    defeat: [],
  };

  private readonly cleanupListeners: (() => void)[] = [];

  // Logical state & zero-churn caches
  private disposed = false;
  private focusedIndex = 0;
  private controlsGuideOpen = false;
  private lastMode: GameMode | null = null;
  private lastInputMode: InputMode | null = null;
  private lastHp = -1;
  private lastMaxHp = -1;
  private lastArmor = -1;
  private lastMaxArmor = -1;
  private lastShells = -1;
  private lastShieldPct = -1;
  private lastShieldState: ShieldState | null = null;
  private lastParryActive = false;
  private lastMeleeCharges = -1;
  private lastMeleeRechargePct = -1;
  private lastWave = -1;
  private lastTotalWaves = -1;
  private lastEnemiesRemaining = -1;
  private lastScore = -1;
  private lastParries = -1;
  private lastMood: SlayerPortraitMood | null = null;
  private lastReticleSpreadPx = -1;
  private lastHitState: "none" | "hit" | "kill" = "none";
  private lastDamageKey = "";
  private lastLowHp = false;
  private lastWaveBannerKey = "";
  private lastToastKey = "";
  private lastPointerHintVisible = false;
  private lastMuted: boolean | null = null;
  private lastRecordsKey = "";
  private lastOutcomeKey = "";
  private lastWidth = -1;
  private lastHeight = -1;

  constructor(container: HTMLElement, actions: HellbreakerHudActions) {
    this.actions = actions;

    // Minimal mock DOM guard for headless tests (e.g. tests/gameContracts.test.ts)
    const doc = container.ownerDocument as Document | null | undefined;
    if (
      !doc ||
      typeof container.appendChild !== "function" ||
      typeof Reflect.get(doc, "createElement") !== "function"
    ) {
      return;
    }
    const probe = doc.createElement("div");
    if (!("classList" in probe) || typeof probe.appendChild !== "function") {
      return;
    }

    this.doc = doc;
    const root = doc.createElement("div");
    root.className = "hb-hud-root";
    root.dataset["gameHud"] = "hellbreaker";

    const styleEl = doc.createElement("style");
    styleEl.textContent = buildStyles();
    root.appendChild(styleEl);

    const stage = doc.createElement("div");
    stage.className = "hb-hud-stage";
    root.appendChild(stage);

    this.root = root;
    this.stage = stage;

    // Screen-edge vignettes
    const vignetteLayer = doc.createElement("div");
    vignetteLayer.className = "hb-vignette-layer";
    const damageVignette = doc.createElement("div");
    damageVignette.className = "hb-damage-vignette";
    const lowHpVignette = doc.createElement("div");
    lowHpVignette.className = "hb-lowhp-vignette";
    const parryVignette = doc.createElement("div");
    parryVignette.className = "hb-parry-vignette";
    vignetteLayer.appendChild(damageVignette);
    vignetteLayer.appendChild(lowHpVignette);
    vignetteLayer.appendChild(parryVignette);
    stage.appendChild(vignetteLayer);
    this.damageVignette = damageVignette;
    this.lowHpVignette = lowHpVignette;
    this.parryVignette = parryVignette;

    // --- Playing Combat HUD ---
    const playingHud = doc.createElement("div");
    playingHud.className = "hb-playing-hud hb-hidden";
    playingHud.dataset["hud"] = "playing";
    stage.appendChild(playingHud);
    this.playingHud = playingHud;

    // Top-left objective tracker
    const objBox = doc.createElement("div");
    objBox.className = "hb-objective-box";
    const objBang = doc.createElement("div");
    objBang.className = "hb-objective-bang";
    const objBody = doc.createElement("div");
    objBody.className = "hb-objective-body";
    const objTitle = doc.createElement("div");
    objTitle.className = "hb-objective-title";
    objTitle.textContent = "SLAY THE SIEGE HORDE";
    const objSubRow = doc.createElement("div");
    objSubRow.className = "hb-objective-sub";
    const objDiamond = doc.createElement("span");
    objDiamond.className = "hb-objective-diamond";
    objDiamond.textContent = "◇";
    const objSubText = doc.createElement("span");
    objSubText.textContent = "WAVE 1 / 3 · 0 REMAINING";
    objSubRow.appendChild(objDiamond);
    objSubRow.appendChild(objSubText);
    const objRule = doc.createElement("div");
    objRule.className = "hb-objective-rule";
    const objMeta = doc.createElement("div");
    objMeta.className = "hb-objective-meta";
    const scoreSpan = doc.createElement("span");
    scoreSpan.textContent = "SCORE 0";
    const parrySpan = doc.createElement("span");
    parrySpan.className = "hb-objective-parries";
    parrySpan.textContent = "PARRIES 0";
    objMeta.appendChild(scoreSpan);
    objMeta.appendChild(parrySpan);
    objBody.appendChild(objTitle);
    objBody.appendChild(objSubRow);
    objBody.appendChild(objRule);
    objBody.appendChild(objMeta);
    objBox.appendChild(objBang);
    objBox.appendChild(objBody);
    playingHud.appendChild(objBox);
    this.objectiveSubEl = objSubText;
    this.scoreReadoutEl = scoreSpan;
    this.parryReadoutEl = parrySpan;

    // Top-center wave banner, toast & pointer lock hint
    const waveBanner = doc.createElement("div");
    waveBanner.className = "hb-wave-banner hb-hidden";
    waveBanner.dataset["banner"] = "wave";
    playingHud.appendChild(waveBanner);
    this.waveBannerEl = waveBanner;

    const toastEl = doc.createElement("div");
    toastEl.className = "hb-toast-banner hb-hidden";
    toastEl.dataset["toast"] = "info";
    playingHud.appendChild(toastEl);
    this.toastEl = toastEl;

    const pointerHint = doc.createElement("div");
    pointerHint.className = "hb-pointer-hint hb-hidden";
    pointerHint.textContent = "Click arena to aim · Esc to pause";
    playingHud.appendChild(pointerHint);
    this.pointerHintEl = pointerHint;

    // Center reticle
    const reticle = doc.createElement("div");
    reticle.className = "hb-reticle";
    const dot = doc.createElement("div");
    dot.className = "hb-reticle-dot";
    const arcLeft = doc.createElement("div");
    arcLeft.className = "hb-reticle-arc hb-reticle-arc-left";
    const arcRight = doc.createElement("div");
    arcRight.className = "hb-reticle-arc hb-reticle-arc-right";
    const hitSvg = createSvgElement(doc, "svg");
    hitSvg.setAttribute("class", "hb-reticle-hit");
    hitSvg.setAttribute("viewBox", "0 0 28 28");
    const hitLine1 = createSvgElement(doc, "line");
    setAttrs(hitLine1, {
      x1: "5",
      y1: "5",
      x2: "23",
      y2: "23",
      stroke: "#FFFFFF",
      "stroke-width": "2.4",
    });
    const hitLine2 = createSvgElement(doc, "line");
    setAttrs(hitLine2, {
      x1: "23",
      y1: "5",
      x2: "5",
      y2: "23",
      stroke: "#FFFFFF",
      "stroke-width": "2.4",
    });
    hitSvg.appendChild(hitLine1);
    hitSvg.appendChild(hitLine2);
    const parryRing = doc.createElement("div");
    parryRing.className = "hb-reticle-parry-ring";
    const reticlePipsWrap = doc.createElement("div");
    reticlePipsWrap.className = "hb-reticle-pips";
    for (let i = 0; i < 3; i += 1) {
      const pip = doc.createElement("div");
      pip.className = "hb-reticle-pip";
      reticlePipsWrap.appendChild(pip);
      this.reticlePips.push(pip);
    }
    reticle.appendChild(dot);
    reticle.appendChild(arcLeft);
    reticle.appendChild(arcRight);
    reticle.appendChild(hitSvg);
    reticle.appendChild(parryRing);
    reticle.appendChild(reticlePipsWrap);
    playingHud.appendChild(reticle);
    this.reticleArcLeft = arcLeft;
    this.reticleArcRight = arcRight;
    this.reticleHitSvg = hitSvg;
    this.reticleHitLine1 = hitLine1;
    this.reticleHitLine2 = hitLine2;
    this.reticleParryRing = parryRing;

    // Bottom-left Shield Saw Dial
    const shieldCluster = doc.createElement("div");
    shieldCluster.className = "hb-shield-cluster";
    const dialWrap = doc.createElement("div");
    dialWrap.className = "hb-shield-dial-wrap";
    const shieldSvg = createSvgElement(doc, "svg");
    setAttrs(shieldSvg, { class: "hb-shield-svg", viewBox: "0 0 74 74" });
    // 6 outer serrated saw-teeth
    const teethGroup = createSvgElement(doc, "g");
    setAttrs(teethGroup, {
      class: "hb-shield-teeth",
      "data-shield-teeth": "true",
      "data-retracted": "false",
    });
    for (let i = 0; i < 6; i += 1) {
      const angleDeg = i * 60 - 90;
      const tooth = createSvgElement(doc, "polygon");
      setAttrs(tooth, {
        points: "34,2 40,2 37,-5",
        fill: "#B8DCE4",
        stroke: "#070D0E",
        "stroke-width": "1",
        transform: `rotate(${String(angleDeg)} 37 37)`,
      });
      teethGroup.appendChild(tooth);
    }
    shieldSvg.appendChild(teethGroup);
    // Dial dark plate & segmented durability track
    const dialPlate = createSvgElement(doc, "circle");
    setAttrs(dialPlate, {
      cx: "37",
      cy: "37",
      r: "31",
      fill: "rgba(9, 17, 20, 0.92)",
      stroke: "rgba(117, 222, 238, 0.35)",
      "stroke-width": "1.5",
    });
    const dialTrack = createSvgElement(doc, "circle");
    setAttrs(dialTrack, {
      cx: "37",
      cy: "37",
      r: "28",
      fill: "none",
      stroke: "rgba(38, 72, 82, 0.6)",
      "stroke-width": "5",
    });
    const dialArc = createSvgElement(doc, "circle");
    setAttrs(dialArc, {
      cx: "37",
      cy: "37",
      r: "28",
      fill: "none",
      stroke: PALETTE.shieldCyan,
      "stroke-width": "5",
      "stroke-dasharray": SHIELD_ARC_CIRCUMFERENCE.toFixed(2),
      "stroke-dashoffset": "0",
      "stroke-linecap": "butt",
      transform: "rotate(-90 37 37)",
    });
    const dialInner = createSvgElement(doc, "circle");
    setAttrs(dialInner, {
      cx: "37",
      cy: "37",
      r: "14",
      fill: "none",
      stroke: "rgba(117, 222, 238, 0.45)",
      "stroke-width": "1.5",
    });
    const dialHub = createSvgElement(doc, "path");
    setAttrs(dialHub, {
      d: "M37 21 V53 M21 37 H53",
      stroke: "rgba(117, 222, 238, 0.3)",
      "stroke-width": "1.2",
    });
    shieldSvg.appendChild(dialPlate);
    shieldSvg.appendChild(dialTrack);
    shieldSvg.appendChild(dialArc);
    shieldSvg.appendChild(dialInner);
    shieldSvg.appendChild(dialHub);
    dialWrap.appendChild(shieldSvg);

    const shieldInfo = doc.createElement("div");
    shieldInfo.className = "hb-shield-info";
    const shieldStatus = doc.createElement("div");
    shieldStatus.className = "hb-shield-status";
    shieldStatus.textContent = "READY";
    const shieldPrompts = doc.createElement("div");
    shieldPrompts.className = "hb-shield-prompts";
    shieldInfo.appendChild(shieldStatus);
    shieldInfo.appendChild(shieldPrompts);
    shieldCluster.appendChild(dialWrap);
    shieldCluster.appendChild(shieldInfo);
    playingHud.appendChild(shieldCluster);
    this.shieldArcEl = dialArc;
    this.shieldTeethGroup = teethGroup;
    this.shieldStatusEl = shieldStatus;
    this.shieldPromptEl = shieldPrompts;

    // Bottom-center Survival Cluster (Armor Chevron + Slayer Portrait + Health Chevron)
    const survival = doc.createElement("div");
    survival.className = "hb-survival-cluster";

    const armorNum = doc.createElement("div");
    armorNum.className = "hb-vital-num hb-armor-num";
    armorNum.textContent = "25";

    const { svg: armorSvg, fillRect: armorFill } = this.buildChevronSvg(doc, "left");
    const portraitSvg = this.buildSlayerPortraitSvg(doc);
    const {
      svg: healthSvg,
      fillRect: healthFill,
      strokePoly: healthStroke,
    } = this.buildChevronSvg(doc, "right");

    const healthNum = doc.createElement("div");
    healthNum.className = "hb-vital-num hb-health-num";
    healthNum.textContent = "100";

    survival.appendChild(armorNum);
    survival.appendChild(armorSvg);
    survival.appendChild(portraitSvg);
    survival.appendChild(healthSvg);
    survival.appendChild(healthNum);
    playingHud.appendChild(survival);
    this.armorNumEl = armorNum;
    this.armorFillRect = armorFill;
    this.healthNumEl = healthNum;
    this.healthFillRect = healthFill;
    this.healthChevronStroke = healthStroke;
    this.portraitSvg = portraitSvg;

    // Bottom-right Melee & Shotgun Cluster
    const weaponCluster = doc.createElement("div");
    weaponCluster.className = "hb-weapon-cluster";

    const meleeBox = doc.createElement("div");
    meleeBox.className = "hb-melee-box";
    const meleePipsCol = doc.createElement("div");
    meleePipsCol.className = "hb-melee-pips-col";
    const meleePipsRow = doc.createElement("div");
    meleePipsRow.className = "hb-melee-pips";
    for (let i = 0; i < 3; i += 1) {
      const pip = doc.createElement("div");
      pip.className = "hb-melee-pip";
      meleePipsRow.appendChild(pip);
      this.meleePips.push(pip);
    }
    const meleeTrack = doc.createElement("div");
    meleeTrack.className = "hb-melee-recharge-track";
    const meleeFill = doc.createElement("div");
    meleeFill.className = "hb-melee-recharge-fill";
    meleeTrack.appendChild(meleeFill);
    meleePipsCol.appendChild(meleePipsRow);
    meleePipsCol.appendChild(meleeTrack);

    const meleeCount = doc.createElement("div");
    meleeCount.className = "hb-melee-count";
    meleeCount.textContent = "3";
    const gauntletSvg = this.buildGauntletSvg(doc);
    const meleePrompt = doc.createElement("div");
    meleePrompt.className = "hb-prompt-inline";
    meleeBox.appendChild(meleePipsCol);
    meleeBox.appendChild(meleeCount);
    meleeBox.appendChild(gauntletSvg);
    meleeBox.appendChild(meleePrompt);

    const divider = doc.createElement("div");
    divider.className = "hb-weapon-divider";

    const shotgunBox = doc.createElement("div");
    shotgunBox.className = "hb-shotgun-box";
    const ammoCount = doc.createElement("div");
    ammoCount.className = "hb-ammo-count";
    ammoCount.textContent = "14";
    const shotgunCol = doc.createElement("div");
    shotgunCol.className = "hb-shotgun-icon-col";
    const shotgunSvg = this.buildShotgunSvg(doc);
    const shotgunPrompt = doc.createElement("div");
    shotgunPrompt.className = "hb-prompt-inline";
    shotgunCol.appendChild(shotgunSvg);
    shotgunCol.appendChild(shotgunPrompt);
    shotgunBox.appendChild(ammoCount);
    shotgunBox.appendChild(shotgunCol);

    weaponCluster.appendChild(meleeBox);
    weaponCluster.appendChild(divider);
    weaponCluster.appendChild(shotgunBox);
    playingHud.appendChild(weaponCluster);
    this.meleeCountEl = meleeCount;
    this.meleeRechargeFill = meleeFill;
    this.meleePromptEl = meleePrompt;
    this.ammoCountEl = ammoCount;
    this.shotgunPromptEl = shotgunPrompt;

    // --- Title Overlay (ref-01) ---
    const titleOverlay = doc.createElement("div");
    titleOverlay.className = "hb-overlay hb-overlay-title hb-hidden";
    titleOverlay.dataset["overlay"] = "title";
    const titleTop = doc.createElement("div");
    const brandBlock = doc.createElement("div");
    brandBlock.className = "hb-brand-block";
    const titleH1 = doc.createElement("h1");
    titleH1.className = "hb-brand-title";
    titleH1.textContent = GAME_TITLE;
    const subRow = doc.createElement("div");
    subRow.className = "hb-brand-sub-row";
    const ruleL = doc.createElement("div");
    ruleL.className = "hb-brand-rule";
    const subSpan = doc.createElement("span");
    subSpan.className = "hb-brand-sub";
    subSpan.textContent = "SENTINEL COURTYARD SIEGE";
    const ruleR = doc.createElement("div");
    ruleR.className = "hb-brand-rule";
    subRow.appendChild(ruleL);
    subRow.appendChild(subSpan);
    subRow.appendChild(ruleR);
    const recordsStrip = doc.createElement("div");
    recordsStrip.className = "hb-records-strip";
    brandBlock.appendChild(titleH1);
    brandBlock.appendChild(subRow);
    brandBlock.appendChild(recordsStrip);

    const titleMenuList = doc.createElement("div");
    titleMenuList.className = "hb-menu-list";
    this.registerMenuButton(doc, titleMenuList, "title", "PLAY SIEGE", () => {
      this.actions.onStartRun();
    });
    this.registerMenuButton(doc, titleMenuList, "title", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });

    titleTop.appendChild(brandBlock);
    titleTop.appendChild(titleMenuList);
    const titleFooter = doc.createElement("div");
    titleFooter.className = "hb-hint-footer";
    titleOverlay.appendChild(titleTop);
    titleOverlay.appendChild(titleFooter);
    stage.appendChild(titleOverlay);
    this.titleOverlay = titleOverlay;
    this.titleRecordsEl = recordsStrip;
    this.titleHintFooter = titleFooter;

    // --- Pause Overlay ---
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "hb-overlay hb-overlay-modal hb-hidden";
    pauseOverlay.dataset["overlay"] = "paused";
    const pauseGrid = doc.createElement("div");
    pauseGrid.className = "hb-pause-grid";
    const pauseCol = doc.createElement("div");
    pauseCol.className = "hb-pause-col";
    const pauseH = doc.createElement("h2");
    pauseH.className = "hb-modal-heading";
    pauseH.textContent = "PAUSED";
    const pauseSub = doc.createElement("div");
    pauseSub.className = "hb-modal-sub";
    pauseSub.textContent = "SENTINEL COURTYARD";
    const pauseMenuList = doc.createElement("div");
    pauseMenuList.className = "hb-menu-list";
    this.registerMenuButton(doc, pauseMenuList, "paused", "RESUME", () => {
      this.actions.onResume();
    });
    this.registerMenuButton(doc, pauseMenuList, "paused", "RESTART SIEGE", () => {
      this.actions.onRestart();
    });
    this.registerMenuButton(doc, pauseMenuList, "paused", "CONTROLS GUIDE", () => {
      this.setControlsGuideOpen(!this.controlsGuideOpen);
    });
    const muteBinding = this.registerMenuButton(doc, pauseMenuList, "paused", "AUDIO: ON", () => {
      this.actions.onToggleMute();
    });
    this.muteLabelEl = muteBinding.labelEl;
    this.registerMenuButton(doc, pauseMenuList, "paused", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });
    pauseCol.appendChild(pauseH);
    pauseCol.appendChild(pauseSub);
    pauseCol.appendChild(pauseMenuList);

    const controlsPanel = doc.createElement("div");
    controlsPanel.className = "hb-controls-panel hb-hidden";
    controlsPanel.dataset["panel"] = "controls";
    const panelTitle = doc.createElement("div");
    panelTitle.className = "hb-panel-title";
    panelTitle.textContent = "SLAYER CONTROLS & COMBAT TRIANGLE";
    const controlsTable = doc.createElement("div");
    controlsTable.className = "hb-controls-table";
    const controlsTips = doc.createElement("div");
    controlsTips.className = "hb-tips-list";
    controlsPanel.appendChild(panelTitle);
    controlsPanel.appendChild(controlsTable);
    controlsPanel.appendChild(controlsTips);

    pauseGrid.appendChild(pauseCol);
    pauseGrid.appendChild(controlsPanel);
    const pauseFooter = doc.createElement("div");
    pauseFooter.className = "hb-hint-footer";
    pauseOverlay.appendChild(pauseGrid);
    pauseOverlay.appendChild(pauseFooter);
    stage.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;
    this.controlsPanel = controlsPanel;
    this.controlsTableEl = controlsTable;
    this.controlsTipsEl = controlsTips;
    this.pauseHintFooter = pauseFooter;

    // --- Victory / Defeat Overlay ---
    const outcomeOverlay = doc.createElement("div");
    outcomeOverlay.className = "hb-overlay hb-overlay-modal hb-hidden";
    outcomeOverlay.dataset["overlay"] = "victory";
    const outcomeTop = doc.createElement("div");
    const outcomeHeading = doc.createElement("h2");
    outcomeHeading.className = "hb-modal-heading";
    outcomeHeading.textContent = "SIEGE BROKEN";
    const outcomeSub = doc.createElement("div");
    outcomeSub.className = "hb-modal-sub";
    outcomeSub.textContent = "ALL DEMONIC WAVES PURGED";
    const summaryCard = doc.createElement("div");
    summaryCard.className = "hb-summary-card";
    this.outcomeStatScore = this.appendStatCell(doc, summaryCard, "SCORE");
    this.outcomeStatWaves = this.appendStatCell(doc, summaryCard, "WAVES");
    this.outcomeStatParries = this.appendStatCell(doc, summaryCard, "GREEN PARRIES");
    this.outcomeStatTime = this.appendStatCell(doc, summaryCard, "TIME");
    this.outcomeStatBest = this.appendStatCell(doc, summaryCard, "BEST SCORE");

    const outcomeMenuList = doc.createElement("div");
    outcomeMenuList.className = "hb-menu-list";
    const bindOutcome = (label: string, onActivate: () => void): void => {
      const btn = this.registerMenuButton(doc, outcomeMenuList, "victory", label, onActivate);
      this.menuButtons.defeat.push(btn);
    };
    bindOutcome("PLAY AGAIN", () => {
      this.actions.onRestart();
    });
    bindOutcome("RETURN TO TITLE", () => {
      this.actions.onReturnToTitle();
    });
    bindOutcome("RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });

    outcomeTop.appendChild(outcomeHeading);
    outcomeTop.appendChild(outcomeSub);
    outcomeTop.appendChild(summaryCard);
    outcomeTop.appendChild(outcomeMenuList);
    const outcomeFooter = doc.createElement("div");
    outcomeFooter.className = "hb-hint-footer";
    outcomeOverlay.appendChild(outcomeTop);
    outcomeOverlay.appendChild(outcomeFooter);
    stage.appendChild(outcomeOverlay);
    this.outcomeOverlay = outcomeOverlay;
    this.outcomeHeadingEl = outcomeHeading;
    this.outcomeSubEl = outcomeSub;
    this.outcomeHintFooter = outcomeFooter;

    container.appendChild(root);
    this.resize(container.clientWidth || LOGICAL_W, container.clientHeight || LOGICAL_H);
    this.refreshMenuFocusStyles("title");
  }

  private appendStatCell(doc: Document, parent: HTMLElement, label: string): HTMLDivElement {
    const cell = doc.createElement("div");
    cell.className = "hb-stat-cell";
    const labelEl = doc.createElement("div");
    labelEl.className = "hb-stat-label";
    labelEl.textContent = label;
    const valEl = doc.createElement("div");
    valEl.className = "hb-stat-value";
    valEl.textContent = "0";
    cell.appendChild(labelEl);
    cell.appendChild(valEl);
    parent.appendChild(cell);
    return valEl;
  }

  private registerMenuButton(
    doc: Document,
    parent: HTMLElement,
    mode: Exclude<GameMode, "playing">,
    label: string,
    onActivate: () => void,
  ): MenuButtonBinding {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "hb-sword-btn";
    const labelSpan = doc.createElement("span");
    labelSpan.textContent = label;
    button.appendChild(labelSpan);

    const list = this.menuButtons[mode];
    const index = list.length;

    const onEnter = (): void => {
      if (this.disposed) return;
      this.focusedIndex = index;
      this.refreshMenuFocusStyles(this.lastMode ?? mode);
    };
    const onClick = (ev: Event): void => {
      if (this.disposed) return;
      const mouseEv = ev as { button?: number; stopPropagation?: () => void };
      if (typeof mouseEv.button === "number" && mouseEv.button !== 0) {
        return;
      }
      if (typeof mouseEv.stopPropagation === "function") {
        mouseEv.stopPropagation();
      }
      this.focusedIndex = index;
      this.refreshMenuFocusStyles(this.lastMode ?? mode);
      onActivate();
    };

    if (typeof button.addEventListener === "function") {
      button.addEventListener("mouseenter", onEnter);
      button.addEventListener("click", onClick);
      this.cleanupListeners.push(() => {
        if (typeof button.removeEventListener === "function") {
          button.removeEventListener("mouseenter", onEnter);
          button.removeEventListener("click", onClick);
        }
      });
    }

    parent.appendChild(button);
    const binding: MenuButtonBinding = { element: button, labelEl: labelSpan, onActivate };
    list.push(binding);
    return binding;
  }

  private buildChevronSvg(
    doc: Document,
    side: "left" | "right",
  ): { svg: Element; fillRect: Element; strokePoly: Element } {
    const isLeft = side === "left";
    const clipId = isLeft ? "hb-armor-chevron-clip" : "hb-health-chevron-clip";
    const trackColor = isLeft ? "#143A22" : "#142E4D";
    const fillColor = isLeft ? PALETTE.armorGreen : PALETTE.healthBlue;
    const outerPoints = isLeft
      ? "52,4 10,32 52,60 40,60 2,32 40,4"
      : "6,4 48,32 6,60 18,60 56,32 18,4";
    const pocketPoints = isLeft ? "54,10 18,32 54,54" : "4,10 40,32 4,54";

    const svg = createSvgElement(doc, "svg");
    setAttrs(svg, { class: "hb-chevron-svg", viewBox: "0 0 58 64" });

    const defs = createSvgElement(doc, "defs");
    const clipPath = createSvgElement(doc, "clipPath");
    clipPath.setAttribute("id", clipId);
    const clipPoly = createSvgElement(doc, "polygon");
    clipPoly.setAttribute("points", outerPoints);
    clipPath.appendChild(clipPoly);
    defs.appendChild(clipPath);
    svg.appendChild(defs);

    // Subtle dark backing pocket
    const pocket = createSvgElement(doc, "polygon");
    setAttrs(pocket, {
      points: pocketPoints,
      fill: "rgba(7, 13, 14, 0.84)",
    });
    svg.appendChild(pocket);

    // Chevron track
    const track = createSvgElement(doc, "polygon");
    setAttrs(track, {
      points: outerPoints,
      fill: trackColor,
    });
    svg.appendChild(track);

    // Clipped fill bar rising bottom-to-top
    const fillRect = createSvgElement(doc, "rect");
    setAttrs(fillRect, {
      x: "0",
      y: "4",
      width: "58",
      height: "56",
      fill: fillColor,
      "clip-path": `url(#${clipId})`,
    });
    svg.appendChild(fillRect);

    // Outer highlight stroke
    const strokePoly = createSvgElement(doc, "polygon");
    setAttrs(strokePoly, {
      points: outerPoints,
      fill: "none",
      stroke: fillColor,
      "stroke-width": "1.6",
    });
    svg.appendChild(strokePoly);

    // Nested armor vest or medical cross icon
    if (isLeft) {
      const vest = createSvgElement(doc, "path");
      setAttrs(vest, {
        d: "M35 23 L41 21 L47 23 L46 33 L41 42 L36 33 Z",
        fill: PALETTE.armorGreen,
        stroke: "#070D0E",
        "stroke-width": "1.2",
      });
      svg.appendChild(vest);
    } else {
      const crossBg = createSvgElement(doc, "circle");
      setAttrs(crossBg, {
        cx: "18",
        cy: "32",
        r: "8.5",
        fill: "rgba(7, 13, 14, 0.88)",
        stroke: PALETTE.healthBlue,
        "stroke-width": "1.4",
      });
      const cross = createSvgElement(doc, "path");
      setAttrs(cross, {
        d: "M18 26.5 V37.5 M12.5 32 H23.5",
        stroke: "#90D4FF",
        "stroke-width": "2.6",
      });
      svg.appendChild(crossBg);
      svg.appendChild(cross);
    }

    return { svg, fillRect, strokePoly };
  }

  private buildSlayerPortraitSvg(doc: Document): Element {
    const svg = createSvgElement(doc, "svg");
    setAttrs(svg, {
      class: "hb-slayer-portrait",
      viewBox: "0 0 56 62",
      "data-portrait-mood": "neutral",
    });

    // Armored collar & face silhouette (monochrome teal-silver ref-03)
    const backdrop = createSvgElement(doc, "polygon");
    setAttrs(backdrop, {
      points: "28,2 50,14 48,46 28,60 8,46 6,14",
      fill: "rgba(9, 20, 24, 0.92)",
      stroke: "#5E98AA",
      "stroke-width": "1.6",
    });
    const helm = createSvgElement(doc, "path");
    setAttrs(helm, {
      d: "M12 24 C12 11 20 6 28 6 C36 6 44 11 44 24 L42 42 L34 52 H22 L14 42 Z",
      fill: "#2A4A56",
      stroke: "#8EC6D6",
      "stroke-width": "1.3",
    });
    const facePlate = createSvgElement(doc, "path");
    setAttrs(facePlate, {
      d: "M16 25 H40 L38 40 L32 49 H24 L18 40 Z",
      fill: "#78B2C4",
    });
    const browRidge = createSvgElement(doc, "path");
    setAttrs(browRidge, {
      d: "M14 23 L28 27 L42 23 L40 28 L28 31 L16 28 Z",
      fill: "#162B33",
    });
    const chinGuard = createSvgElement(doc, "path");
    setAttrs(chinGuard, {
      d: "M21 43 H35 L33 50 H23 Z",
      fill: "#1E3842",
    });
    svg.appendChild(backdrop);
    svg.appendChild(helm);
    svg.appendChild(facePlate);
    svg.appendChild(browRidge);
    svg.appendChild(chinGuard);

    // Mood-specific expression layers
    const addMoodLayer = (mood: SlayerPortraitMood, build: (g: Element) => void): void => {
      const g = createSvgElement(doc, "g");
      setAttrs(g, { "data-mood-layer": mood, display: mood === "neutral" ? "inline" : "none" });
      build(g);
      svg.appendChild(g);
      this.portraitMoodLayers.set(mood, g);
    };

    addMoodLayer("neutral", (g) => {
      const eyes = createSvgElement(doc, "path");
      setAttrs(eyes, { d: "M19 32 H25 M31 32 H37", stroke: "#E6FAFF", "stroke-width": "2.2" });
      const mouth = createSvgElement(doc, "path");
      setAttrs(mouth, { d: "M23 40 H33", stroke: "#18303A", "stroke-width": "2" });
      g.appendChild(eyes);
      g.appendChild(mouth);
    });

    addMoodLayer("firing", (g) => {
      const eyes = createSvgElement(doc, "path");
      setAttrs(eyes, {
        d: "M18 31 L26 33 M38 31 L30 33",
        stroke: "#FFE4A3",
        "stroke-width": "2.4",
      });
      const grit = createSvgElement(doc, "rect");
      setAttrs(grit, {
        x: "22",
        y: "38",
        width: "12",
        height: "4",
        fill: "#F7FBFF",
        stroke: "#18303A",
      });
      g.appendChild(eyes);
      g.appendChild(grit);
    });

    addMoodLayer("parry", (g) => {
      const visorFlare = createSvgElement(doc, "path");
      setAttrs(visorFlare, {
        d: "M16 32 L28 30 L40 32 L28 35 Z",
        fill: PALETTE.parryGreenCore,
      });
      const brow = createSvgElement(doc, "path");
      setAttrs(brow, { d: "M22 40 H34", stroke: "#C9FFE0", "stroke-width": "2.2" });
      g.appendChild(visorFlare);
      g.appendChild(brow);
    });

    addMoodLayer("hurt", (g) => {
      const eyes = createSvgElement(doc, "path");
      setAttrs(eyes, {
        d: "M19 33 L25 31 M31 31 L37 33",
        stroke: "#FFD4D4",
        "stroke-width": "2.2",
      });
      const scratch = createSvgElement(doc, "path");
      setAttrs(scratch, {
        d: "M17 18 L39 44 M22 16 L41 38",
        stroke: "#D92B2B",
        "stroke-width": "2",
      });
      g.appendChild(eyes);
      g.appendChild(scratch);
    });

    addMoodLayer("critical", (g) => {
      const glow = createSvgElement(doc, "polygon");
      setAttrs(glow, {
        points: "28,4 48,15 46,45 28,58 10,45 8,15",
        fill: "rgba(217, 36, 36, 0.32)",
        stroke: "#FF4D4D",
        "stroke-width": "2",
      });
      const eyes = createSvgElement(doc, "path");
      setAttrs(eyes, { d: "M19 32 H25 M31 32 H37", stroke: "#FF5E5E", "stroke-width": "2.6" });
      const mouth = createSvgElement(doc, "path");
      setAttrs(mouth, {
        d: "M22 41 Q28 37 34 41",
        fill: "none",
        stroke: "#FF8585",
        "stroke-width": "2",
      });
      g.appendChild(glow);
      g.appendChild(eyes);
      g.appendChild(mouth);
    });

    addMoodLayer("victory", (g) => {
      const eyes = createSvgElement(doc, "path");
      setAttrs(eyes, { d: "M19 32 H25 M31 32 H37", stroke: "#94FFD0", "stroke-width": "2.4" });
      const mouth = createSvgElement(doc, "path");
      setAttrs(mouth, {
        d: "M22 39 Q28 43 34 39",
        fill: "none",
        stroke: "#C9FFE6",
        "stroke-width": "2",
      });
      g.appendChild(eyes);
      g.appendChild(mouth);
    });

    return svg;
  }

  private buildGauntletSvg(doc: Document): Element {
    const svg = createSvgElement(doc, "svg");
    setAttrs(svg, { width: "30", height: "30", viewBox: "0 0 32 32" });
    const fist = createSvgElement(doc, "path");
    setAttrs(fist, {
      d: "M7 14 L11 8 H22 L26 14 L23 25 H10 Z M11 11 V17 M16 10 V17 M21 11 V17",
      fill: "#D4EAF0",
      stroke: "#070D0E",
      "stroke-width": "1.6",
    });
    svg.appendChild(fist);
    return svg;
  }

  private buildShotgunSvg(doc: Document): Element {
    const svg = createSvgElement(doc, "svg");
    setAttrs(svg, { width: "78", height: "24", viewBox: "0 0 88 26" });
    const body = createSvgElement(doc, "path");
    setAttrs(body, {
      d: "M4 11 H64 L72 8 H84 V14 H64 L54 17 H36 L26 23 H16 L22 16 H4 Z",
      fill: "#C8DEE4",
      stroke: "#070D0E",
      "stroke-width": "1.4",
    });
    const rib = createSvgElement(doc, "rect");
    setAttrs(rib, { x: "30", y: "7", width: "34", height: "2.5", fill: "#EEF9FC" });
    svg.appendChild(body);
    svg.appendChild(rib);
    return svg;
  }

  private renderPromptInto(
    parent: HTMLElement | null,
    inputMode: InputMode,
    xboxTokens: readonly InlineHintToken[],
    kbmKeys: readonly string[],
    sizePx = 20,
  ): void {
    const doc = this.doc;
    if (!doc || !parent) return;
    parent.textContent = "";
    if (inputMode === "gamepad") {
      appendInlineHintElements(doc, parent, xboxTokens, { sizePx, inline: true });
      return;
    }
    for (let i = 0; i < kbmKeys.length; i += 1) {
      if (i > 0) {
        const sep = doc.createElement("span");
        sep.textContent = "/";
        parent.appendChild(sep);
      }
      const key = doc.createElement("span");
      key.className = "hb-keycap";
      key.textContent = kbmKeys[i] ?? "";
      parent.appendChild(key);
    }
  }

  private renderFooterHints(
    footer: HTMLElement | null,
    inputMode: InputMode,
    items: readonly { readonly glyph: XboxGlyphId; readonly key: string; readonly label: string }[],
  ): void {
    const doc = this.doc;
    if (!doc || !footer) return;
    footer.textContent = "";
    for (const item of items) {
      const wrap = doc.createElement("span");
      wrap.className = "hb-prompt-inline";
      if (inputMode === "gamepad") {
        wrap.appendChild(createXboxGlyphElement(doc, item.glyph, { sizePx: 20, inline: true }));
      } else {
        const keycap = doc.createElement("span");
        keycap.className = "hb-keycap";
        keycap.textContent = item.key;
        wrap.appendChild(keycap);
      }
      const txt = doc.createElement("span");
      txt.textContent = item.label;
      wrap.appendChild(txt);
      footer.appendChild(wrap);
    }
  }

  private rebuildInputModeElements(inputMode: InputMode): void {
    const doc = this.doc;
    if (!doc) return;

    // Bottom-left shield throw / block prompts
    if (this.shieldPromptEl) {
      this.shieldPromptEl.textContent = "";
      const throwWrap = doc.createElement("span");
      throwWrap.className = "hb-prompt-inline";
      this.renderPromptInto(throwWrap, inputMode, [{ glyph: "LB" }], ["SHIFT"], 18);
      const throwLbl = doc.createElement("span");
      throwLbl.textContent = "THROW";
      throwWrap.appendChild(throwLbl);

      const blockWrap = doc.createElement("span");
      blockWrap.className = "hb-prompt-inline";
      this.renderPromptInto(blockWrap, inputMode, [{ glyph: "LT" }], ["RMB"], 18);
      const blockLbl = doc.createElement("span");
      blockLbl.textContent = "PARRY";
      blockWrap.appendChild(blockLbl);

      this.shieldPromptEl.appendChild(throwWrap);
      this.shieldPromptEl.appendChild(blockWrap);
    }

    // Bottom-right melee & shotgun prompts
    this.renderPromptInto(this.meleePromptEl, inputMode, [{ glyph: "RB" }], ["F"], 20);
    this.renderPromptInto(this.shotgunPromptEl, inputMode, [{ glyph: "RT" }], ["LMB"], 18);

    // Controls guide table & combat tips
    if (this.controlsTableEl) {
      this.controlsTableEl.textContent = "";
      for (const row of CONTROLS_ROWS) {
        const rowEl = doc.createElement("div");
        rowEl.className = "hb-control-row";
        const actEl = doc.createElement("span");
        actEl.textContent = row.action;
        const bindEl = doc.createElement("span");
        bindEl.className = "hb-prompt-inline";
        this.renderPromptInto(bindEl, inputMode, row.xbox, row.kbm, 20);
        rowEl.appendChild(actEl);
        rowEl.appendChild(bindEl);
        this.controlsTableEl.appendChild(rowEl);
      }
    }

    if (this.controlsTipsEl) {
      this.controlsTipsEl.textContent = "";
      for (const tip of COMBAT_TIPS) {
        const card = doc.createElement("div");
        card.className = "hb-tip-card";
        card.style.borderLeftColor = tip.accent;
        const heading = doc.createElement("div");
        heading.className = "hb-tip-title";
        heading.style.color = tip.accent;
        heading.textContent = tip.title;
        const body = doc.createElement("div");
        if (inputMode === "gamepad") {
          appendInlineHintElements(doc, body, tip.xbox, { sizePx: 18, inline: true });
        } else {
          body.textContent = tip.kbm.join(" ");
        }
        card.appendChild(heading);
        card.appendChild(body);
        this.controlsTipsEl.appendChild(card);
      }
    }

    // Overlay footers
    this.renderFooterHints(this.titleHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S", label: "Navigate" },
      { glyph: "A", key: "ENTER", label: "Select" },
      { glyph: "B", key: "ESC", label: "Launcher" },
    ]);
    this.renderFooterHints(this.pauseHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S", label: "Navigate" },
      { glyph: "A", key: "ENTER", label: "Confirm" },
      { glyph: "B", key: "ESC", label: "Resume / Close" },
    ]);
    this.renderFooterHints(this.outcomeHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S", label: "Navigate" },
      { glyph: "A", key: "ENTER", label: "Confirm" },
      { glyph: "B", key: "ESC", label: "Title" },
    ]);
  }

  private refreshMenuFocusStyles(mode: GameMode): void {
    if (mode === "playing") return;
    const list = this.menuButtons[mode];
    if (list.length === 0) return;
    const clamped = ((this.focusedIndex % list.length) + list.length) % list.length;
    this.focusedIndex = clamped;
    for (let i = 0; i < list.length; i += 1) {
      const btn = list[i];
      if (!btn) continue;
      btn.element.classList.toggle("is-focused", i === clamped);
    }
  }

  private renderRecordsStrip(records: HellbreakerRecords): void {
    const doc = this.doc;
    const strip = this.titleRecordsEl;
    if (!doc || !strip) return;
    const fastest = records.fastestClearSec > 0 ? formatTime(records.fastestClearSec) : "--:--";
    const key = `${String(records.bestScore)}|${String(records.bestWave)}|${String(records.totalParries)}|${fastest}`;
    if (key === this.lastRecordsKey) return;
    this.lastRecordsKey = key;

    strip.textContent = "";
    const entries: readonly [string, string][] = [
      ["BEST SCORE", String(records.bestScore)],
      ["BEST WAVE", `${String(records.bestWave)} / 3`],
      ["TOTAL PARRIES", String(records.totalParries)],
      ["FASTEST CLEAR", fastest],
    ];
    for (const [label, value] of entries) {
      const span = doc.createElement("span");
      span.textContent = `${label} `;
      const strong = doc.createElement("strong");
      strong.textContent = value;
      span.appendChild(strong);
      strip.appendChild(span);
    }
  }

  render(state: HellbreakerHudRenderState): void {
    if (this.disposed || !this.root) return;

    const {
      snapshot,
      inputMode,
      records,
      pointerLocked,
      muted,
      waveBannerText,
      waveBannerTimer,
      toastText,
    } = state;
    const { mode, player } = snapshot;

    // Input mode prompts rebuild (only on change)
    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.rebuildInputModeElements(inputMode);
    }

    // Mode / overlay visibility transitions (only on change)
    if (this.lastMode !== mode) {
      this.lastMode = mode;
      this.focusedIndex = 0;
      if (mode !== "paused") {
        this.controlsGuideOpen = false;
        this.controlsPanel?.classList.add("hb-hidden");
      }
      this.playingHud?.classList.toggle("hb-hidden", mode !== "playing");
      this.titleOverlay?.classList.toggle("hb-hidden", mode !== "title");
      this.pauseOverlay?.classList.toggle("hb-hidden", mode !== "paused");
      const isOutcome = mode === "victory" || mode === "defeat";
      this.outcomeOverlay?.classList.toggle("hb-hidden", !isOutcome);
      if (isOutcome && this.outcomeOverlay) {
        this.outcomeOverlay.dataset["overlay"] = mode;
        if (this.outcomeHeadingEl) {
          this.outcomeHeadingEl.textContent =
            mode === "victory" ? "SIEGE BROKEN" : "FALLEN IN BATTLE";
          this.outcomeHeadingEl.classList.toggle("is-victory", mode === "victory");
          this.outcomeHeadingEl.classList.toggle("is-defeat", mode === "defeat");
        }
        if (this.outcomeSubEl) {
          this.outcomeSubEl.textContent =
            mode === "victory"
              ? "SENTINEL COURTYARD PURGED OF HELL'S HORDE"
              : "THE SLAYER HAS FALLEN — RISE AGAIN";
        }
      }
      this.refreshMenuFocusStyles(mode);
    }

    // Mute label in Pause menu
    if (this.lastMuted !== muted) {
      this.lastMuted = muted;
      if (this.muteLabelEl) {
        this.muteLabelEl.textContent = muted ? "AUDIO: MUTED" : "AUDIO: ON";
      }
    }

    // Title records strip
    if (mode === "title") {
      this.renderRecordsStrip(records);
    }

    // Outcome summary stats
    if (mode === "victory" || mode === "defeat") {
      const clearStr = formatTime(snapshot.elapsedSec);
      const outcomeKey = `${mode}|${String(snapshot.score)}|${String(snapshot.wave)}|${String(snapshot.parriesCount)}|${clearStr}|${String(records.bestScore)}`;
      if (outcomeKey !== this.lastOutcomeKey) {
        this.lastOutcomeKey = outcomeKey;
        if (this.outcomeStatScore) this.outcomeStatScore.textContent = String(snapshot.score);
        if (this.outcomeStatWaves) {
          this.outcomeStatWaves.textContent = `${String(snapshot.wave)} / ${String(snapshot.totalWaves)}`;
        }
        if (this.outcomeStatParries)
          this.outcomeStatParries.textContent = String(snapshot.parriesCount);
        if (this.outcomeStatTime) this.outcomeStatTime.textContent = clearStr;
        if (this.outcomeStatBest) {
          this.outcomeStatBest.textContent = String(Math.max(records.bestScore, snapshot.score));
        }
      }
    }

    // Skip live combat HUD updates & clear vignettes whenever an overlay is active
    if (mode !== "playing") {
      this.setVignettesZero();
      return;
    }

    // Objective & score
    if (
      snapshot.wave !== this.lastWave ||
      snapshot.totalWaves !== this.lastTotalWaves ||
      snapshot.enemiesRemaining !== this.lastEnemiesRemaining
    ) {
      this.lastWave = snapshot.wave;
      this.lastTotalWaves = snapshot.totalWaves;
      this.lastEnemiesRemaining = snapshot.enemiesRemaining;
      if (this.objectiveSubEl) {
        this.objectiveSubEl.textContent = `WAVE ${String(snapshot.wave)} / ${String(snapshot.totalWaves)} · ${String(snapshot.enemiesRemaining)} REMAINING`;
      }
    }
    if (snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      if (this.scoreReadoutEl) this.scoreReadoutEl.textContent = `SCORE ${String(snapshot.score)}`;
    }
    if (snapshot.parriesCount !== this.lastParries) {
      this.lastParries = snapshot.parriesCount;
      if (this.parryReadoutEl) {
        this.parryReadoutEl.textContent = `PARRIES ${String(snapshot.parriesCount)}`;
      }
    }

    // Wave banner & toast
    const bannerKey = waveBannerText && waveBannerTimer > 0 ? waveBannerText : "";
    if (bannerKey !== this.lastWaveBannerKey) {
      this.lastWaveBannerKey = bannerKey;
      if (this.waveBannerEl) {
        this.waveBannerEl.classList.toggle("hb-hidden", bannerKey.length === 0);
        if (bannerKey.length > 0) this.waveBannerEl.textContent = bannerKey;
      }
    }
    const toastKey = toastText ?? "";
    if (toastKey !== this.lastToastKey) {
      this.lastToastKey = toastKey;
      if (this.toastEl) {
        this.toastEl.classList.toggle("hb-hidden", toastKey.length === 0);
        if (toastKey.length > 0) this.toastEl.textContent = toastKey;
      }
    }

    // Pointer-lock hint (only in playing + keyboard-mouse + unlocked)
    const showPtrHint = inputMode === "keyboard-mouse" && !pointerLocked;
    if (showPtrHint !== this.lastPointerHintVisible) {
      this.lastPointerHintVisible = showPtrHint;
      this.pointerHintEl?.classList.toggle("hb-hidden", !showPtrHint);
    }

    // Health & Armor Chevrons
    const hpInt = Math.max(0, Math.ceil(player.hp));
    const maxHp = Math.max(1, player.maxHp);
    if (hpInt !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hpInt;
      this.lastMaxHp = maxHp;
      const ratio = Math.max(0, Math.min(1, player.hp / maxHp));
      const fillH = Math.round(56 * ratio);
      const fillY = 60 - fillH;
      const isCrit = hpInt <= 25;
      const color = isCrit ? "#FF3B3B" : PALETTE.healthBlue;
      if (this.healthNumEl) {
        this.healthNumEl.textContent = String(hpInt);
        this.healthNumEl.classList.toggle("is-critical", isCrit);
      }
      if (this.healthFillRect) {
        this.healthFillRect.setAttribute("y", String(fillY));
        this.healthFillRect.setAttribute("height", String(fillH));
        this.healthFillRect.setAttribute("fill", color);
      }
      if (this.healthChevronStroke) {
        this.healthChevronStroke.setAttribute("stroke", color);
      }
    }

    const armorInt = Math.max(0, Math.ceil(player.armor));
    const maxArmor = Math.max(1, player.maxArmor);
    if (armorInt !== this.lastArmor || maxArmor !== this.lastMaxArmor) {
      this.lastArmor = armorInt;
      this.lastMaxArmor = maxArmor;
      const ratio = Math.max(0, Math.min(1, player.armor / maxArmor));
      const fillH = Math.round(56 * ratio);
      const fillY = 60 - fillH;
      if (this.armorNumEl) {
        this.armorNumEl.textContent = String(armorInt);
      }
      if (this.armorFillRect) {
        this.armorFillRect.setAttribute("y", String(fillY));
        this.armorFillRect.setAttribute("height", String(fillH));
      }
    }

    // Slayer Live Portrait Mood
    if (player.portraitMood !== this.lastMood) {
      this.lastMood = player.portraitMood;
      this.portraitSvg?.setAttribute("data-portrait-mood", player.portraitMood);
      for (const [mood, layer] of this.portraitMoodLayers) {
        layer.setAttribute("display", mood === player.portraitMood ? "inline" : "none");
      }
    }

    // Shield Saw Dial & 6 Retractable Saw Teeth
    const shieldPct = Math.round(
      Math.max(0, Math.min(1, player.shieldHp / Math.max(1, player.maxShieldHp))) * 100,
    );
    const parryActive = player.parryFlashTimer > 0;
    if (
      shieldPct !== this.lastShieldPct ||
      player.shieldState !== this.lastShieldState ||
      parryActive !== this.lastParryActive
    ) {
      this.lastShieldPct = shieldPct;
      this.lastShieldState = player.shieldState;
      this.lastParryActive = parryActive;

      if (this.shieldArcEl) {
        const dashOffset = SHIELD_ARC_CIRCUMFERENCE * (1 - shieldPct / 100);
        this.shieldArcEl.setAttribute("stroke-dashoffset", dashOffset.toFixed(2));
        const arcColor = parryActive
          ? PALETTE.parryGreenCore
          : player.shieldState === "guard-broken"
            ? "#FF4D4D"
            : PALETTE.shieldCyan;
        this.shieldArcEl.setAttribute("stroke", arcColor);
      }
      if (this.shieldTeethGroup) {
        const retracted = isShieldRetracted(player.shieldState);
        this.shieldTeethGroup.setAttribute("data-retracted", retracted ? "true" : "false");
        this.shieldTeethGroup.classList.toggle("is-retracted", retracted);
      }
      if (this.shieldStatusEl) {
        this.shieldStatusEl.textContent = shieldStateLabel(player.shieldState, parryActive);
        this.shieldStatusEl.classList.toggle("is-parry", parryActive);
        this.shieldStatusEl.classList.toggle("is-broken", player.shieldState === "guard-broken");
      }
      this.reticleParryRing?.classList.toggle("is-active", parryActive);
      this.parryVignette?.classList.toggle("is-active", parryActive);
    }

    // Power Gauntlet Melee Pips & Recharge Bar
    const charges = Math.max(0, Math.min(3, Math.floor(player.meleeCharges)));
    if (charges !== this.lastMeleeCharges) {
      this.lastMeleeCharges = charges;
      if (this.meleeCountEl) this.meleeCountEl.textContent = String(charges);
      for (let i = 0; i < 3; i += 1) {
        const filled = i < charges;
        this.reticlePips[i]?.classList.toggle("is-filled", filled);
        this.meleePips[i]?.classList.toggle("is-filled", filled);
      }
    }
    const rechargePct =
      charges >= 3 ? 100 : Math.round(Math.max(0, Math.min(1, player.meleeRechargeProgress)) * 100);
    if (rechargePct !== this.lastMeleeRechargePct) {
      this.lastMeleeRechargePct = rechargePct;
      if (this.meleeRechargeFill) {
        this.meleeRechargeFill.style.width = `${String(rechargePct)}%`;
      }
    }

    // Combat Shotgun Ammo
    const shells = Math.max(0, Math.floor(player.shells));
    if (shells !== this.lastShells) {
      this.lastShells = shells;
      if (this.ammoCountEl) {
        this.ammoCountEl.textContent = String(shells);
        this.ammoCountEl.classList.toggle("is-empty", shells === 0);
        this.ammoCountEl.classList.toggle("is-low", shells > 0 && shells <= 4);
      }
    }

    // Center Reticle Dynamic Spread & Hit/Kill Markers
    const spreadPx = Math.round(
      14 + Math.max(0, player.shotgunRecoil) * 18 + (player.sprinting ? 4 : 0),
    );
    if (spreadPx !== this.lastReticleSpreadPx) {
      this.lastReticleSpreadPx = spreadPx;
      if (this.reticleArcLeft) this.reticleArcLeft.style.left = `${String(-(spreadPx + 10))}px`;
      if (this.reticleArcRight) this.reticleArcRight.style.left = `${String(spreadPx)}px`;
    }

    const hitState: "none" | "hit" | "kill" =
      player.killMarkerTimer > 0 ? "kill" : player.hitMarkerTimer > 0 ? "hit" : "none";
    if (hitState !== this.lastHitState) {
      this.lastHitState = hitState;
      this.reticleHitSvg?.classList.toggle("is-active", hitState !== "none");
      const stroke = hitState === "kill" ? "#FF3B3B" : "#FFFFFF";
      this.reticleHitLine1?.setAttribute("stroke", stroke);
      this.reticleHitLine2?.setAttribute("stroke", stroke);
    }

    // Screen-edge directional damage & low-HP vignettes
    const lowHp = hpInt > 0 && hpInt <= 25;
    if (lowHp !== this.lastLowHp) {
      this.lastLowHp = lowHp;
      this.lowHpVignette?.classList.toggle("is-active", lowHp);
    }

    const dmgAlpha =
      player.damageFlashTimer > 0
        ? Math.min(0.75, Math.round(player.damageFlashTimer * 20) / 10)
        : 0;
    const dirBucket = Math.round((player.damageDirectionRad / Math.PI) * 4);
    const dmgKey = dmgAlpha > 0 ? `${dmgAlpha.toFixed(2)}|${String(dirBucket)}` : "0";
    if (dmgKey !== this.lastDamageKey) {
      this.lastDamageKey = dmgKey;
      if (this.damageVignette) {
        if (dmgAlpha <= 0) {
          this.damageVignette.style.opacity = "0";
        } else {
          const cx = Math.round(50 + Math.sin(player.damageDirectionRad) * 44);
          const cy = Math.round(50 - Math.cos(player.damageDirectionRad) * 44);
          this.damageVignette.style.background = `radial-gradient(circle at ${String(cx)}% ${String(cy)}%, rgba(210, 22, 26, 0.56) 0%, rgba(125, 17, 17, 0.12) 48%, transparent 72%)`;
          this.damageVignette.style.opacity = String(dmgAlpha);
        }
      }
    }
  }

  private setVignettesZero(): void {
    if (this.lastDamageKey !== "0") {
      this.lastDamageKey = "0";
      if (this.damageVignette) this.damageVignette.style.opacity = "0";
    }
    if (this.lastLowHp) {
      this.lastLowHp = false;
      this.lowHpVignette?.classList.remove("is-active");
    }
    if (this.lastParryActive) {
      this.lastParryActive = false;
      this.lastShieldPct = -1;
      this.parryVignette?.classList.remove("is-active");
      this.reticleParryRing?.classList.remove("is-active");
    }
  }

  handleMenuNav(nav: HudMenuNavInput, mode: GameMode): boolean {
    if (this.disposed || mode === "playing") {
      return false;
    }

    if (nav.cancel) {
      if (mode === "paused") {
        if (this.controlsGuideOpen) {
          this.setControlsGuideOpen(false);
          return true;
        }
        this.actions.onResume();
        return true;
      }
      if (mode === "title") {
        this.actions.onReturnToLauncher();
        return true;
      }
      this.actions.onReturnToTitle();
      return true;
    }

    const list = this.menuButtons[mode];
    const count = list.length;
    if (count === 0) {
      return false;
    }

    if (nav.up || nav.left) {
      this.focusedIndex = (this.focusedIndex - 1 + count) % count;
      this.refreshMenuFocusStyles(mode);
      return true;
    }

    if (nav.down || nav.right) {
      this.focusedIndex = (this.focusedIndex + 1) % count;
      this.refreshMenuFocusStyles(mode);
      return true;
    }

    if (nav.confirm) {
      const clamped = ((this.focusedIndex % count) + count) % count;
      this.focusedIndex = clamped;
      list[clamped]?.onActivate();
      return true;
    }

    return false;
  }

  getFocusedMenuIndex(): number {
    return this.focusedIndex;
  }

  setFocusedMenuIndex(index: number): void {
    const mode = this.lastMode && this.lastMode !== "playing" ? this.lastMode : "title";
    const count = this.menuButtons[mode].length;
    if (count === 0) {
      this.focusedIndex = Math.max(0, Math.floor(index));
      return;
    }
    const safe = Math.floor(Number.isFinite(index) ? index : 0);
    this.focusedIndex = ((safe % count) + count) % count;
    this.refreshMenuFocusStyles(mode);
  }

  setControlsGuideOpen(open: boolean): void {
    this.controlsGuideOpen = open;
    this.controlsPanel?.classList.toggle("hb-hidden", !open);
  }

  isControlsGuideOpen(): boolean {
    return this.controlsGuideOpen;
  }

  resize(width: number, height: number): void {
    if (this.disposed || !this.stage) return;
    const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : LOGICAL_W));
    const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : LOGICAL_H));
    if (safeW === this.lastWidth && safeH === this.lastHeight) return;
    this.lastWidth = safeW;
    this.lastHeight = safeH;
    const scale = Math.min(safeW / LOGICAL_W, safeH / LOGICAL_H);
    this.stage.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners.length = 0;
    if (this.root && typeof this.root.remove === "function") {
      this.root.remove();
    }
  }
}
