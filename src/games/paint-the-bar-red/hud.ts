import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  BERSERK_DURATION_SEC,
  BERSERK_RAGE_COST,
  GAME_TITLE,
  LEVEL_IDS,
  PLAYER_MAX_STAMINA,
  RAGE_BAR_SIZE,
  SHOCKWAVE_RAGE_COST,
  getWeaponSpec,
  type LevelId,
  type RankGrade,
  type WeaponKind,
} from "./config.ts";
import { getLevelDefinition } from "./levels.ts";
import type {
  BrawlSimulation,
  BrawlStateSnapshot,
  EndOptionId,
  GameMode,
  HudToast,
  MenuOptionId,
  PauseOptionId,
} from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const VIGNETTE_HIT = "inset 0 0 135px rgba(217, 35, 41, 0.72)";
const VIGNETTE_LOW_HP = "inset 0 0 120px rgba(175, 18, 24, 0.62)";
const VIGNETTE_BERSERK =
  "inset 0 0 115px rgba(245, 158, 11, 0.45), inset 0 0 42px rgba(217, 35, 41, 0.65)";
const VIGNETTE_PARRY = "inset 0 0 90px rgba(56, 189, 248, 0.42)";

interface BarHudBossInfo {
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
}

export interface BarHudInput {
  readonly snapshot: BrawlStateSnapshot;
  readonly toast: HudToast | null;
  readonly menuSelectedIndex: number;
  readonly howToPlayOpen: boolean;
  readonly pauseSelectedIndex: number;
  readonly endSelectedIndex: number;
  readonly useXboxControls: boolean;
  readonly gamepadConnected?: boolean;
  readonly pointerLocked?: boolean;
  readonly targetedPickupDurability?: number;
  readonly targetedPickupMaxDurability?: number;
  readonly boss?: BarHudBossInfo | null;
  readonly killFeed?: readonly string[];
}

export interface BarHudCallbacks {
  readonly onSelectMenuOption?: (option: MenuOptionId) => void;
  readonly onHoverMenuOption?: (index: number) => void;
  readonly onSelectLevel?: (levelId: LevelId) => void;
  readonly onSelectPauseOption?: (option: PauseOptionId) => void;
  readonly onHoverPauseOption?: (index: number) => void;
  readonly onSelectEndOption?: (option: EndOptionId) => void;
  readonly onHoverEndOption?: (index: number) => void;
  readonly onPointerLockMouseDown?: () => void;
  readonly onPointerLockRequest?: () => void;
}

interface ControlGuideRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface BrawlTipSpec {
  readonly title: string;
  readonly colorHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly (string | { readonly key: string })[];
}

const CONTROL_GUIDE_ROWS: readonly ControlGuideRow[] = [
  { action: "Move / Strafe", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  { action: "Look / Aim", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  {
    action: "Light / Hold Heavy Strike",
    xboxTokens: [{ glyph: "RT" }],
    keyboardKeys: ["LMB"],
  },
  {
    action: "Block & Timed Parry",
    xboxTokens: [{ glyph: "LT" }],
    keyboardKeys: ["RMB", "E"],
  },
  { action: "Front Kick (Bowl Enemies)", xboxTokens: [{ glyph: "LB" }], keyboardKeys: ["Shift"] },
  { action: "Pick Up / Swap Weapon", xboxTokens: [{ glyph: "RB" }], keyboardKeys: ["F"] },
  { action: "Throw Held Weapon", xboxTokens: [{ glyph: "Y" }], keyboardKeys: ["Q"] },
  { action: "Rage: Shockwave / Berserk", xboxTokens: [{ glyph: "X" }], keyboardKeys: ["R"] },
  { action: "Jump / Vault Tables", xboxTokens: [{ glyph: "A" }], keyboardKeys: ["Space"] },
  { action: "Pause / Controls", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const BRAWL_TIPS: readonly BrawlTipSpec[] = [
  {
    title: "CALM BEFORE THE STORM",
    colorHex: "#f87171",
    xboxTokens: [
      "Scout the venue first or grab a weapon off a table. Throwing a punch, crossing the Prison yellow line, or pulling the Moose Machete with ",
      { glyph: "RB" },
      " ignites the brawl!",
    ],
    keyboardParts: [
      "Scout the venue first or grab a weapon off a table. Throwing a punch, crossing the Prison yellow line, or pulling the Moose Machete with ",
      { key: "F" },
      " ignites the brawl!",
    ],
  },
  {
    title: "BLOCK & TIMED PARRY",
    colorHex: "#38bdf8",
    xboxTokens: [
      "Tap ",
      { glyph: "LT" },
      " right as a raised swing lands to Parry for 0 damage, stun the attacker, and gain +18 Rage!",
    ],
    keyboardParts: [
      "Tap ",
      { key: "RMB" },
      " right as a raised swing lands to Parry for 0 damage, stun the attacker, and gain +18 Rage!",
    ],
  },
  {
    title: "BOTTLES, CHAIRS & FRONT KICKS",
    colorHex: "#fbbf24",
    xboxTokens: [
      "Bottles shatter into sharp glass shards. Kick foes with ",
      { glyph: "LB" },
      " to bowl them into crowds, or hurl weapons with ",
      { glyph: "Y" },
      ".",
    ],
    keyboardParts: [
      "Bottles shatter into sharp glass shards. Kick foes with ",
      { key: "Shift" },
      " to bowl them into crowds, or hurl weapons with ",
      { key: "Q" },
      ".",
    ],
  },
  {
    title: "2-BAR RAGE POWERS",
    colorHex: "#ef4444",
    xboxTokens: [
      "Press ",
      { glyph: "X" },
      " at 1 bar for a 360° Crimson Shockwave, or at full 2 bars to unleash Berserk slow-mo super-fists!",
    ],
    keyboardParts: [
      "Press ",
      { key: "R" },
      " at 1 bar for a 360° Crimson Shockwave, or at full 2 bars to unleash Berserk slow-mo super-fists!",
    ],
  },
];

const RANK_TITLES: Readonly<Record<RankGrade, string>> = {
  S: "CRIMSON LEGEND",
  A: "BARROOM BRAWLER",
  B: "TOUGH CUSTOMER",
  C: "LAST CALL SURVIVOR",
};

const WEAPON_KIND_LABELS: Readonly<Record<WeaponKind, string>> = {
  blunt: "BLUNT",
  "heavy-blunt": "HEAVY BLUNT",
  sharp: "SHARP",
};

const LEVEL_ERA_BADGES: Readonly<Record<LevelId, string>> = {
  "biker-bar": "1970s",
  disco: "1978",
  prison: "1994",
};

const HUD_STYLES = `
.bar-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 2;
  font-family: "Bahnschrift", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8f5f5;
  user-select: none;
  box-sizing: border-box;
}
.bar-hud-root * {
  box-sizing: border-box;
}
.bar-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 110ms linear;
}
.bar-panel {
  background: rgba(16, 9, 10, 0.92);
  border: 2px solid #9e191d;
  border-radius: 3px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
}

/* ---- Top-Left Status & Boss Banner ---- */
.bar-top-left {
  position: absolute;
  top: 20px;
  left: 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bar-status-card {
  padding: 10px 16px;
  min-width: 266px;
  border-left: 5px solid #d92329;
}
.bar-status-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 18px;
}
.bar-alive-count {
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
}
.bar-clock {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.8px;
  color: #f59e0b;
  font-variant-numeric: tabular-nums;
}
.bar-brawl-badge {
  margin-top: 4px;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #cbd5e1;
}
.bar-brawl-badge.brawl {
  color: #ef4444;
}
.bar-brawl-badge.boss {
  color: #facc15;
}
.bar-boss-banner {
  display: none;
  padding: 10px 14px;
  min-width: 310px;
  background: rgba(38, 8, 11, 0.95);
  border: 2px solid #d92329;
  border-radius: 3px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.7);
}
.bar-boss-banner.visible {
  display: block;
}
.bar-boss-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}
.bar-boss-name {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #fecaca;
}
.bar-boss-hp-text {
  font-size: 12px;
  font-weight: 800;
  color: #f87171;
  font-variant-numeric: tabular-nums;
}
.bar-boss-track {
  height: 10px;
  background: #140809;
  border: 1px solid #7f1d1d;
  overflow: hidden;
}
.bar-boss-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #991b1b, #ef4444);
  transform-origin: left center;
}

/* ---- Top-Right Score, Combo & Kill Feed ---- */
.bar-top-right {
  position: absolute;
  top: 20px;
  right: 24px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.bar-score-card {
  padding: 10px 16px;
  min-width: 210px;
  text-align: right;
  border-right: 5px solid #d92329;
}
.bar-score-kicker {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #d96569;
}
.bar-score-val {
  margin-top: 2px;
  font-size: 26px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
}
.bar-combo-badge {
  display: none;
  margin-top: 5px;
  padding: 3px 10px;
  background: #9e191d;
  border: 1px solid #f87171;
  border-radius: 2px;
  color: #fef08a;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
}
.bar-combo-badge.visible {
  display: inline-block;
}
.bar-killfeed {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.bar-killfeed-item {
  padding: 4px 10px;
  background: rgba(16, 9, 10, 0.88);
  border-right: 3px solid #d92329;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #fecaca;
}

/* ---- Top-Center Toast ---- */
.bar-toast {
  position: absolute;
  top: 22px;
  left: 50%;
  transform: translateX(-50%);
  padding: 9px 22px;
  background: rgba(28, 7, 10, 0.94);
  border: 2px solid #d92329;
  border-radius: 3px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
  display: none;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
}
.bar-toast.blood {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-toast.alert {
  border-color: #f59e0b;
  color: #fef3c7;
}
.bar-toast.power {
  border-color: #facc15;
  color: #fef08a;
}
.bar-toast.info {
  border-color: #9e191d;
  color: #f8fafc;
}

/* ---- Center Crosshair & Pickup Prompt ---- */
.bar-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  margin-top: -4px;
  border-radius: 50%;
  background: #ffffff;
  border: 1.5px solid #10090a;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.85);
}
.bar-crosshair.in-range {
  width: 12px;
  height: 12px;
  margin-left: -6px;
  margin-top: -6px;
  background: #ef4444;
  border-color: #fecaca;
}
.bar-crosshair.charging {
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  background: rgba(250, 204, 21, 0.45);
  border: 2px solid #facc15;
}
.bar-crosshair.blocking {
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  background: rgba(56, 189, 248, 0.35);
  border: 2px solid #38bdf8;
}
.bar-pickup-prompt {
  position: absolute;
  left: 50%;
  top: calc(50% + 28px);
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 7px;
  padding: 6px 14px;
  background: rgba(16, 9, 10, 0.94);
  border: 2px solid #d92329;
  border-radius: 3px;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
}
.bar-pickup-prompt.visible {
  display: inline-flex;
}
.bar-pickup-prompt.moose {
  border-color: #facc15;
  color: #fef08a;
}

/* ---- Bottom-Left Health, Stamina & 2-Segment Rage ---- */
.bar-bottom-left {
  position: absolute;
  bottom: 22px;
  left: 24px;
  width: 336px;
  padding: 12px 16px 13px;
  border-left: 5px solid #d92329;
}
.bar-meter-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 5px;
}
.bar-meter-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #e2d5d6;
}
.bar-meter-val {
  font-size: 18px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.bar-meter-val.low {
  color: #f87171;
}
.bar-hp-track {
  height: 16px;
  background: #1a0c0e;
  border: 1.5px solid #7f1d1d;
  overflow: hidden;
}
.bar-hp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #9e191d, #ef4444);
  transform-origin: left center;
}
.bar-hp-fill.low {
  background: linear-gradient(90deg, #b91c1c, #fca5a5);
}
.bar-stamina-track {
  margin-top: 7px;
  height: 7px;
  background: #181010;
  border: 1px solid #573619;
  overflow: hidden;
}
.bar-stamina-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #b45309, #fbbf24);
  transform-origin: left center;
}
.bar-rage-section {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid rgba(158, 25, 29, 0.5);
}
.bar-rage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  min-height: 22px;
}
.bar-rage-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #b8a3a5;
}
.bar-rage-status.shockwave {
  color: #fde047;
}
.bar-rage-status.berserk {
  color: #ff6b6b;
}
.bar-rage-status.active {
  color: #fef08a;
}
.bar-rage-segments {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.bar-rage-seg {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.bar-rage-track {
  height: 11px;
  background: #1a0c0e;
  border: 1.5px solid #591c1f;
  overflow: hidden;
}
.bar-rage-track.ready {
  border-color: #facc15;
  box-shadow: 0 0 10px rgba(250, 204, 21, 0.45);
}
.bar-rage-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #9e191d, #f59e0b);
  transform-origin: left center;
  transform: scaleX(0);
}
.bar-rage-fill.ready {
  background: linear-gradient(90deg, #ef4444, #facc15);
}
.bar-rage-seg-lbl {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #9e8587;
}
.bar-rage-seg-lbl.ready {
  color: #fde047;
}

/* ---- Bottom-Right Weapon Card & Action Hints ---- */
.bar-bottom-right {
  position: absolute;
  bottom: 22px;
  right: 24px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.bar-weapon-card {
  min-width: 276px;
  padding: 11px 16px;
  border-right: 5px solid #d92329;
  text-align: right;
}
.bar-weapon-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.bar-weapon-kind {
  padding: 2px 7px;
  border-radius: 2px;
  background: #2b1114;
  border: 1px solid #9e191d;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #fca5a5;
}
.bar-weapon-kind.sharp {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-weapon-name {
  font-size: 21px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-weapon-dur-row {
  margin-top: 7px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.bar-weapon-dur-track {
  flex: 1;
  height: 8px;
  background: #1a0c0e;
  border: 1px solid #591c1f;
  overflow: hidden;
}
.bar-weapon-dur-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #b91c1c, #f87171);
  transform-origin: left center;
}
.bar-weapon-dur-text {
  min-width: 56px;
  font-size: 13px;
  font-weight: 900;
  color: #e2d5d6;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.bar-action-hints {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  background: rgba(16, 9, 10, 0.88);
  border: 1.5px solid rgba(158, 25, 29, 0.7);
  border-radius: 3px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #d6c7c8;
}
.bar-hint-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* ---- Desktop Pointer-Lock Prompt ---- */
.bar-lock-prompt {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  padding: 7px 16px;
  background: rgba(16, 9, 10, 0.92);
  border: 1.5px solid #9e191d;
  border-radius: 3px;
  color: #f8e5e6;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.bar-lock-prompt.visible {
  display: block;
}
.bar-lock-prompt:hover {
  border-color: #ef4444;
  color: #ffffff;
}

/* ---- Keycaps ---- */
.bar-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 3px;
  background: #1f1416;
  border: 1.5px solid #a84247;
  color: #ffffff;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1.25;
}
.bar-keycap.inline {
  padding: 1px 5px;
  font-size: 11.5px;
  margin: 0 2px;
}

/* ---- Overlays (PTTR Dark-Crimson & Black Framing) ---- */
.bar-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(10, 4, 5, 0.78);
  pointer-events: auto;
}
.bar-overlay.visible {
  display: flex;
}
.bar-overlay.menu-backdrop {
  background: linear-gradient(
    90deg,
    rgba(24, 5, 7, 0.94) 0%,
    rgba(24, 5, 7, 0.78) 38%,
    rgba(16, 6, 7, 0.14) 68%,
    rgba(10, 4, 5, 0) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.bar-overlay.pause-backdrop {
  background: linear-gradient(
    90deg,
    rgba(22, 5, 7, 0.94) 0%,
    rgba(16, 6, 7, 0.82) 55%,
    rgba(12, 5, 6, 0.74) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.bar-menu-shell {
  width: 100%;
  height: 100%;
  padding: 46px 52px 38px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 36px;
}
.bar-menu-left {
  width: 400px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.bar-eyebrow {
  display: inline-block;
  padding: 4px 10px;
  background: #7f1317;
  border: 1.5px solid #d92329;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 2.4px;
  text-transform: uppercase;
  color: #fecaca;
}
.bar-title {
  margin: 12px 0 0;
  font-size: 54px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 0.98;
  text-shadow: 0 4px 0 #7f1317, 0 10px 24px rgba(0, 0, 0, 0.85);
}
.bar-tagline {
  margin: 12px 0 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.6px;
  color: #e6b8ba;
}
.bar-record-strip {
  display: none;
  margin-top: 16px;
  padding: 9px 14px;
  background: rgba(16, 9, 10, 0.92);
  border: 1.5px solid #9e191d;
  border-left: 4px solid #d92329;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #fde68a;
  font-variant-numeric: tabular-nums;
}
.bar-record-strip.visible {
  display: block;
}
.bar-sidebar-menu {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
}
.bar-sidebar-btn {
  width: 340px;
  min-height: 54px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-radius: 3px;
  background: #160d0f;
  border: 2px solid #591c1f;
  color: #f3e4e5;
  font-family: inherit;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  text-align: left;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
}
.bar-sidebar-btn.selected {
  background: linear-gradient(90deg, #9e191d, #6b0f13);
  border-color: #ff4d52;
  color: #ffffff;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.5);
}
.bar-menu-footer {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  padding: 7px 14px;
  background: rgba(16, 9, 10, 0.9);
  border: 1.5px solid #6b1a1e;
  border-radius: 3px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #d6c3c5;
}
.bar-howto-drawer {
  display: none;
  flex: 1;
  align-self: center;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}
.bar-howto-drawer.visible {
  display: grid;
}

/* ---- Main Menu Bottom-Right Scenario Selector (PTTR Framed Cards) ---- */
.bar-level-selector {
  display: none;
  flex-direction: column;
  gap: 10px;
  width: 708px;
  max-width: 708px;
  align-self: flex-end;
  padding: 12px 14px 14px;
  background: rgba(24, 5, 7, 0.92);
  border: 2px solid #9e191d;
  border-radius: 3px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
  pointer-events: auto;
}
.bar-level-selector.visible {
  display: flex;
}
.bar-level-selector-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 7px;
  border-bottom: 1.5px solid rgba(158, 25, 29, 0.72);
}
.bar-level-selector-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #fecaca;
}
.bar-level-switch-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #d6c3c5;
}
.bar-level-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.bar-level-card {
  display: flex;
  flex-direction: column;
  padding: 0;
  background: #17080a;
  border: 2px solid #591c1f;
  border-radius: 3px;
  overflow: hidden;
  text-align: left;
  font-family: inherit;
  color: #f8f5f5;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
}
.bar-level-card:hover {
  border-color: #d92329;
}
.bar-level-card.selected {
  background: #2b090d;
  border-color: #ff4d52;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.58), inset 0 0 18px rgba(217, 35, 41, 0.22);
}
.bar-level-card-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 10px;
  background: #6b1216;
  border-bottom: 1px solid #9e191d;
}
.bar-level-card.selected .bar-level-card-banner {
  background: linear-gradient(90deg, #b91c1c, #8e1418);
  border-bottom-color: #ff4d52;
}
.bar-level-card-title {
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
}
.bar-level-card-era {
  padding: 1px 6px;
  background: rgba(16, 6, 8, 0.72);
  border: 1px solid rgba(254, 202, 202, 0.35);
  border-radius: 2px;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #fde68a;
  white-space: nowrap;
}
.bar-level-card-body {
  padding: 8px 10px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.bar-level-card-meta {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #d6c3c5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bar-level-card-record {
  display: inline-block;
  align-self: flex-start;
  padding: 2px 7px;
  border-radius: 2px;
  background: #100607;
  border: 1px solid #591c1f;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #9e8587;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bar-level-card-record.has-record {
  border-color: #b45309;
  color: #fde68a;
  background: rgba(120, 53, 15, 0.28);
}
.bar-level-card-accent {
  height: 3px;
  width: 100%;
  opacity: 0.4;
}
.bar-level-card.selected .bar-level-card-accent {
  opacity: 1;
}

/* ---- Pause Guide Layout ---- */
.bar-pause-shell {
  width: 100%;
  height: 100%;
  padding: 46px 46px 46px 52px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 32px;
}
.bar-pause-left {
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.bar-pause-guide {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  align-self: center;
}
.bar-guide-card {
  background: rgba(34, 7, 10, 0.94);
  border: 2px solid #9e191d;
  border-radius: 3px;
  padding: 18px 20px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
}
.bar-guide-heading {
  text-align: center;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 14px;
  padding-bottom: 8px;
  border-bottom: 1.5px solid #7f1d1d;
  color: #f87171;
}
.bar-guide-heading.tips {
  color: #fde047;
}
.bar-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bar-ctrl-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bar-ctrl-action {
  font-size: 14px;
  font-weight: 800;
  color: #f8f5f5;
  white-space: nowrap;
}
.bar-ctrl-dots {
  flex: 1;
  border-bottom: 2px dotted rgba(248, 113, 113, 0.25);
  transform: translateY(2px);
}
.bar-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #d6c3c5;
  font-size: 13px;
  font-weight: 800;
}
.bar-tip-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.bar-tip-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1px;
  margin-bottom: 3px;
}
.bar-tip-body {
  font-size: 13.5px;
  font-weight: 600;
  color: #e6d5d6;
  line-height: 1.42;
}

/* ---- Victory & Defeat End Card ---- */
.bar-end-card {
  width: 720px;
  padding: 32px 38px;
  background: rgba(28, 6, 9, 0.96);
  border: 2px solid #d92329;
  border-radius: 3px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.82);
  text-align: center;
}
.bar-end-title {
  margin: 10px 0 0;
  font-size: 46px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 3px 0 #7f1317;
}
.bar-end-title.defeat {
  color: #fca5a5;
}
.bar-rank-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin: 18px 0 18px;
  padding: 14px 20px;
  background: #140809;
  border: 1.5px solid #9e191d;
}
.bar-rank-badge {
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36px;
  font-weight: 900;
  background: #7f1317;
  border: 2px solid #facc15;
  color: #fef08a;
  flex-shrink: 0;
}
.bar-rank-badge.rank-A {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-rank-badge.rank-B {
  background: #271518;
  border-color: #d6c3c5;
  color: #ffffff;
}
.bar-rank-badge.rank-C {
  background: #1f1214;
  border-color: #7f5a5d;
  color: #d6c3c5;
}
.bar-rank-details {
  text-align: left;
}
.bar-rank-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f87171;
}
.bar-rank-score {
  font-size: 32px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.bar-new-record {
  display: none;
  margin-left: 10px;
  padding: 2px 8px;
  background: rgba(250, 204, 21, 0.2);
  border: 1px solid #facc15;
  color: #fef08a;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1px;
  vertical-align: middle;
}
.bar-new-record.visible {
  display: inline-block;
}
.bar-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 0 0 22px;
}
.bar-stat-box {
  background: #140809;
  border: 1px solid #6b1a1e;
  padding: 11px 10px;
}
.bar-stat-val {
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.bar-stat-lbl {
  margin-top: 3px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #d96569;
}
.bar-end-btn-row {
  display: flex;
  justify-content: center;
  gap: 12px;
}
.bar-end-btn {
  min-width: 196px;
  padding: 14px 18px;
  border-radius: 3px;
  border: 2px solid #591c1f;
  background: #160d0f;
  color: #f3e4e5;
  font-family: inherit;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.bar-end-btn.selected {
  border-color: #ff4d52;
  background: linear-gradient(180deg, #b91c1c, #7f1317);
  color: #ffffff;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.45);
}
`;

export function formatBarClock(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Convenience adapter building a `BarHudInput` from a live `BrawlSimulation`.
 */
export function createBarHudInputFromSim(
  sim: BrawlSimulation,
  options: {
    readonly snapshot?: BrawlStateSnapshot;
    readonly useXboxControls: boolean;
    readonly gamepadConnected?: boolean;
    readonly pointerLocked?: boolean;
    readonly killFeed?: readonly string[];
  },
): BarHudInput {
  const snapshot = options.snapshot ?? sim.getStateSnapshot();
  const bossPatron = sim.patrons.find((p) => p.archetype === "boss");
  const boss: BarHudBossInfo | null =
    snapshot.bossActive && bossPatron && bossPatron.state !== "downed"
      ? {
          name: bossPatron.name,
          hp: Math.max(0, Math.round(bossPatron.hp)),
          maxHp: bossPatron.maxHp,
        }
      : null;

  let targetedPickupDurability: number | undefined;
  let targetedPickupMaxDurability: number | undefined;
  if (snapshot.targetedPickup) {
    const pickup = sim.pickups.find((p) => p.id === snapshot.targetedPickup?.id);
    const spec = getWeaponSpec(snapshot.targetedPickup.weaponId);
    targetedPickupDurability = pickup ? pickup.durability : spec.durability;
    targetedPickupMaxDurability = spec.durability;
  }

  return {
    snapshot,
    toast: sim.toast,
    menuSelectedIndex: sim.menuSelectedIndex,
    howToPlayOpen: sim.howToPlayOpen,
    pauseSelectedIndex: sim.pauseSelectedIndex,
    endSelectedIndex: sim.endSelectedIndex,
    useXboxControls: options.useXboxControls,
    gamepadConnected: options.gamepadConnected,
    pointerLocked: options.pointerLocked,
    targetedPickupDurability,
    targetedPickupMaxDurability,
    boss,
    killFeed: options.killFeed,
  };
}

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "bar-keycap inline" : "bar-keycap";
  el.textContent = label;
  return el;
}

function populateGuideCards(
  doc: Document,
  ctrlListEl: HTMLDivElement,
  tipListEl: HTMLDivElement,
  useXboxControls: boolean,
): void {
  ctrlListEl.dataset["inputMode"] = useXboxControls ? "xbox" : "keyboard-mouse";
  ctrlListEl.textContent = "";
  tipListEl.textContent = "";

  for (const row of CONTROL_GUIDE_ROWS) {
    const rowEl = doc.createElement("div");
    rowEl.className = "bar-ctrl-row";

    const actionEl = doc.createElement("span");
    actionEl.className = "bar-ctrl-action";
    actionEl.textContent = row.action;
    rowEl.appendChild(actionEl);

    const dotsEl = doc.createElement("span");
    dotsEl.className = "bar-ctrl-dots";
    rowEl.appendChild(dotsEl);

    const keysEl = doc.createElement("span");
    keysEl.className = "bar-ctrl-keys";
    if (useXboxControls) {
      appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 20 });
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
    ctrlListEl.appendChild(rowEl);
  }

  for (const tip of BRAWL_TIPS) {
    const item = doc.createElement("div");
    const titleEl = doc.createElement("div");
    titleEl.className = "bar-tip-title";
    titleEl.style.color = tip.colorHex;
    titleEl.textContent = tip.title;
    item.appendChild(titleEl);

    const bodyEl = doc.createElement("div");
    bodyEl.className = "bar-tip-body";
    if (useXboxControls) {
      appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 17, inline: true });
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
    tipListEl.appendChild(item);
  }
}

/**
 * 1280x720 10-foot Xbox TV DOM HUD & Overlays for Paint the Bar Red.
 * Styled after Paint the Town Red's dark-crimson & black framing with zero
 * `backdrop-filter` and strict dirty-checking for zero per-frame DOM churn.
 */
export class BarHud {
  private readonly callbacks: BarHudCallbacks;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Screen-edge & Playing HUD elements
  private readonly vignetteEl: HTMLDivElement | null = null;
  private readonly gameplayLayer: HTMLDivElement | null = null;
  private readonly aliveCountEl: HTMLDivElement | null = null;
  private readonly clockEl: HTMLDivElement | null = null;
  private readonly brawlBadgeEl: HTMLDivElement | null = null;
  private readonly bossBannerEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLDivElement | null = null;
  private readonly bossHpTextEl: HTMLDivElement | null = null;
  private readonly bossFillEl: HTMLDivElement | null = null;

  private readonly scoreValEl: HTMLDivElement | null = null;
  private readonly comboBadgeEl: HTMLDivElement | null = null;
  private readonly killFeedEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly pickupPromptEl: HTMLDivElement | null = null;
  private readonly lockPromptBtn: HTMLButtonElement | null = null;

  private readonly hpValEl: HTMLDivElement | null = null;
  private readonly hpFillEl: HTMLDivElement | null = null;
  private readonly staminaFillEl: HTMLDivElement | null = null;
  private readonly rageStatusEl: HTMLDivElement | null = null;
  private readonly rageTrack1El: HTMLDivElement | null = null;
  private readonly rageFill1El: HTMLDivElement | null = null;
  private readonly rageLbl1El: HTMLDivElement | null = null;
  private readonly rageTrack2El: HTMLDivElement | null = null;
  private readonly rageFill2El: HTMLDivElement | null = null;
  private readonly rageLbl2El: HTMLDivElement | null = null;

  private readonly weaponKindEl: HTMLSpanElement | null = null;
  private readonly weaponNameEl: HTMLSpanElement | null = null;
  private readonly weaponDurFillEl: HTMLDivElement | null = null;
  private readonly weaponDurTextEl: HTMLSpanElement | null = null;
  private readonly actionHintsEl: HTMLDivElement | null = null;

  // Overlays
  private readonly menuOverlay: HTMLDivElement | null = null;
  private readonly menuEyebrowEl: HTMLDivElement | null = null;
  private readonly menuTaglineEl: HTMLParagraphElement | null = null;
  private readonly menuButtons: HTMLButtonElement[] = [];
  private readonly menuRecordEl: HTMLDivElement | null = null;
  private readonly menuFooterEl: HTMLDivElement | null = null;
  private readonly levelSelectorEl: HTMLDivElement | null = null;
  private readonly levelSwitchHintEl: HTMLDivElement | null = null;
  private readonly levelCardEls = new Map<LevelId, HTMLButtonElement>();
  private readonly levelRecordEls = new Map<LevelId, HTMLDivElement>();
  private readonly menuHowToDrawer: HTMLDivElement | null = null;
  private readonly menuCtrlListEl: HTMLDivElement | null = null;
  private readonly menuTipListEl: HTMLDivElement | null = null;

  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly pauseEyebrowEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;

  private readonly endOverlay: HTMLDivElement | null = null;
  private readonly endEyebrowEl: HTMLDivElement | null = null;
  private readonly endTitleEl: HTMLHeadingElement | null = null;
  private readonly endRankBadgeEl: HTMLDivElement | null = null;
  private readonly endRankTitleEl: HTMLDivElement | null = null;
  private readonly endScoreTextEl: HTMLSpanElement | null = null;
  private readonly endNewRecordEl: HTMLSpanElement | null = null;
  private readonly endStatKosEl: HTMLDivElement | null = null;
  private readonly endStatTimeEl: HTMLDivElement | null = null;
  private readonly endStatComboEl: HTMLDivElement | null = null;
  private readonly endStatParriesEl: HTMLDivElement | null = null;
  private readonly endStatWeaponsEl: HTMLDivElement | null = null;
  private readonly endStatBestTimeEl: HTMLDivElement | null = null;
  private readonly endButtons: HTMLButtonElement[] = [];

  // Dirty-check primitive caches for zero per-frame DOM & allocation churn
  private lastMode: GameMode | null = null;
  private lastMenuLevelId: LevelId | null = null;
  private lastMenuSelectedIndex = -1;
  private lastHowToPlayOpen: boolean | null = null;
  private lastMenuRecLevelId: LevelId | null = null;
  private lastMenuRecScore = -1;
  private lastMenuRecTime = -1;
  private lastMenuRecWins = -1;
  private lastMenuRecCombo = -1;
  private readonly lastLevelRecScores: number[] = LEVEL_IDS.map(() => -1);
  private readonly lastLevelRecTimes: number[] = LEVEL_IDS.map(() => -1);
  private readonly lastLevelRecWins: number[] = LEVEL_IDS.map(() => -1);
  private lastMenuInputMode: string | null = null;
  private lastPauseSelectedIndex = -1;
  private lastPauseLevelSig = "";
  private lastPauseInputMode: string | null = null;
  private lastEndSelectedIndex = -1;
  private lastEndSig = "";

  private lastRemainingPatrons = -1;
  private lastClockSeconds = -1;
  private lastBrawlLevelId: LevelId | null = null;
  private lastBrawlStatusClass = "";
  private lastBossVisible: boolean | null = null;
  private lastBossLevelId: LevelId | null = null;
  private lastBossName = "";
  private lastBossHp = -1;
  private lastBossMaxHp = -1;
  private lastScore = -1;
  private lastCombo = -1;
  private lastKillFeedCount = -1;
  private lastKillFeed0 = "";
  private lastKillFeed1 = "";
  private lastKillFeed2 = "";
  private lastToastTone = "";
  private lastToastText = "";
  private lastCrosshairSig = "";
  private lastPickupId: string | null | undefined = undefined;
  private lastPickupDurPct = -1;
  private lastPickupXbox: boolean | null = null;
  private lastPickupMoose: boolean | null = null;
  private lastLockPromptVisible: boolean | null = null;
  private lastHp = -1;
  private lastHpPct = -1;
  private lastLowHp: boolean | null = null;
  private lastStaminaPct = -1;
  private lastRageSeg1Pct = -1;
  private lastRageSeg2Pct = -1;
  private lastRageValue = -1;
  private lastRageShockwaveReady: boolean | null = null;
  private lastRageBerserkReady: boolean | null = null;
  private lastRageBerserkActive: boolean | null = null;
  private lastRageBerserkTenths = -1;
  private lastRageXbox: boolean | null = null;
  private lastWeaponId = "";
  private lastWeaponDurability = -1;
  private lastWeaponMaxDurability = -1;
  private lastWeaponBerserk: boolean | null = null;
  private lastActionHintsMode: string | null = null;
  private lastVignetteShadow = "";
  private lastVignetteOpacityHundredths = -1;

  private disposed = false;

  constructor(container: HTMLElement, callbacks: BarHudCallbacks = {}) {
    this.callbacks = callbacks;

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
    root.className = "bar-hud-root";
    root.dataset["barHud"] = "true";
    container.appendChild(root);
    this.root = root;

    // 1. Screen-edge Vignette
    const vignette = doc.createElement("div");
    vignette.className = "bar-vignette";
    root.appendChild(vignette);
    this.vignetteEl = vignette;

    // 2. Gameplay HUD Layer
    const gameplayLayer = doc.createElement("div");
    gameplayLayer.dataset["hudLayer"] = "playing";
    root.appendChild(gameplayLayer);
    this.gameplayLayer = gameplayLayer;

    // Top-Left: Remaining enemies, brawl status & boss banner
    const topLeft = doc.createElement("div");
    topLeft.className = "bar-top-left";

    const statusCard = doc.createElement("div");
    statusCard.className = "bar-panel bar-status-card";
    const statusRow = doc.createElement("div");
    statusRow.className = "bar-status-row";
    const aliveCountEl = doc.createElement("div");
    aliveCountEl.className = "bar-alive-count";
    aliveCountEl.dataset["hudField"] = "alive";
    const clockEl = doc.createElement("div");
    clockEl.className = "bar-clock";
    clockEl.dataset["hudField"] = "clock";
    statusRow.appendChild(aliveCountEl);
    statusRow.appendChild(clockEl);
    const brawlBadgeEl = doc.createElement("div");
    brawlBadgeEl.className = "bar-brawl-badge";
    brawlBadgeEl.dataset["hudField"] = "brawl-status";
    statusCard.appendChild(statusRow);
    statusCard.appendChild(brawlBadgeEl);
    topLeft.appendChild(statusCard);

    const bossBanner = doc.createElement("div");
    bossBanner.className = "bar-boss-banner";
    bossBanner.dataset["hudField"] = "boss-banner";
    const bossHeader = doc.createElement("div");
    bossHeader.className = "bar-boss-header";
    const bossNameEl = doc.createElement("div");
    bossNameEl.className = "bar-boss-name";
    const bossHpTextEl = doc.createElement("div");
    bossHpTextEl.className = "bar-boss-hp-text";
    bossHeader.appendChild(bossNameEl);
    bossHeader.appendChild(bossHpTextEl);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "bar-boss-track";
    const bossFillEl = doc.createElement("div");
    bossFillEl.className = "bar-boss-fill";
    bossTrack.appendChild(bossFillEl);
    bossBanner.appendChild(bossHeader);
    bossBanner.appendChild(bossTrack);
    topLeft.appendChild(bossBanner);

    gameplayLayer.appendChild(topLeft);
    this.aliveCountEl = aliveCountEl;
    this.clockEl = clockEl;
    this.brawlBadgeEl = brawlBadgeEl;
    this.bossBannerEl = bossBanner;
    this.bossNameEl = bossNameEl;
    this.bossHpTextEl = bossHpTextEl;
    this.bossFillEl = bossFillEl;

    // Top-Right: Score, Combo & Kill Feed
    const topRight = doc.createElement("div");
    topRight.className = "bar-top-right";

    const scoreCard = doc.createElement("div");
    scoreCard.className = "bar-panel bar-score-card";
    const scoreKicker = doc.createElement("div");
    scoreKicker.className = "bar-score-kicker";
    scoreKicker.textContent = "BRAWL SCORE";
    const scoreValEl = doc.createElement("div");
    scoreValEl.className = "bar-score-val";
    scoreValEl.dataset["hudField"] = "score";
    const comboBadgeEl = doc.createElement("div");
    comboBadgeEl.className = "bar-combo-badge";
    comboBadgeEl.dataset["hudField"] = "combo";
    scoreCard.appendChild(scoreKicker);
    scoreCard.appendChild(scoreValEl);
    scoreCard.appendChild(comboBadgeEl);
    topRight.appendChild(scoreCard);

    const killFeedEl = doc.createElement("div");
    killFeedEl.className = "bar-killfeed";
    killFeedEl.dataset["hudField"] = "killfeed";
    topRight.appendChild(killFeedEl);

    gameplayLayer.appendChild(topRight);
    this.scoreValEl = scoreValEl;
    this.comboBadgeEl = comboBadgeEl;
    this.killFeedEl = killFeedEl;

    // Top-Center Toast
    const toastEl = doc.createElement("div");
    toastEl.className = "bar-toast";
    toastEl.dataset["hudField"] = "toast";
    gameplayLayer.appendChild(toastEl);
    this.toastEl = toastEl;

    // Center Crosshair & Pickup Prompt
    const crosshairEl = doc.createElement("div");
    crosshairEl.className = "bar-crosshair";
    crosshairEl.dataset["hudField"] = "crosshair";
    gameplayLayer.appendChild(crosshairEl);
    this.crosshairEl = crosshairEl;

    const pickupPromptEl = doc.createElement("div");
    pickupPromptEl.className = "bar-pickup-prompt";
    pickupPromptEl.dataset["hudField"] = "pickup-prompt";
    gameplayLayer.appendChild(pickupPromptEl);
    this.pickupPromptEl = pickupPromptEl;

    // Desktop Pointer-Lock Prompt
    const lockPromptBtn = doc.createElement("button");
    lockPromptBtn.type = "button";
    lockPromptBtn.tabIndex = -1;
    lockPromptBtn.className = "bar-lock-prompt";
    lockPromptBtn.dataset["hudField"] = "pointer-lock-prompt";
    lockPromptBtn.textContent = "Click canvas to lock mouse • Esc to pause";
    lockPromptBtn.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      this.callbacks.onPointerLockMouseDown?.();
    });
    lockPromptBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onPointerLockRequest?.();
    });
    gameplayLayer.appendChild(lockPromptBtn);
    this.lockPromptBtn = lockPromptBtn;

    // Bottom-Left: Health, Stamina & 2-Segment Rage
    const bottomLeft = doc.createElement("div");
    bottomLeft.className = "bar-panel bar-bottom-left";

    const hpHeader = doc.createElement("div");
    hpHeader.className = "bar-meter-header";
    const hpLabel = doc.createElement("div");
    hpLabel.className = "bar-meter-label";
    hpLabel.textContent = "HEALTH";
    const hpValEl = doc.createElement("div");
    hpValEl.className = "bar-meter-val";
    hpValEl.dataset["hudField"] = "hp";
    hpHeader.appendChild(hpLabel);
    hpHeader.appendChild(hpValEl);

    const hpTrack = doc.createElement("div");
    hpTrack.className = "bar-hp-track";
    const hpFillEl = doc.createElement("div");
    hpFillEl.className = "bar-hp-fill";
    hpTrack.appendChild(hpFillEl);

    const staminaTrack = doc.createElement("div");
    staminaTrack.className = "bar-stamina-track";
    const staminaFillEl = doc.createElement("div");
    staminaFillEl.className = "bar-stamina-fill";
    staminaTrack.appendChild(staminaFillEl);

    const rageSection = doc.createElement("div");
    rageSection.className = "bar-rage-section";
    const rageHeader = doc.createElement("div");
    rageHeader.className = "bar-rage-header";
    const rageTitle = doc.createElement("div");
    rageTitle.className = "bar-meter-label";
    rageTitle.textContent = "RAGE POWER";
    const rageStatusEl = doc.createElement("div");
    rageStatusEl.className = "bar-rage-status";
    rageStatusEl.dataset["hudField"] = "rage-status";
    rageHeader.appendChild(rageTitle);
    rageHeader.appendChild(rageStatusEl);

    const rageSegments = doc.createElement("div");
    rageSegments.className = "bar-rage-segments";

    const makeRageSeg = (label: string) => {
      const wrap = doc.createElement("div");
      wrap.className = "bar-rage-seg";
      const track = doc.createElement("div");
      track.className = "bar-rage-track";
      const fill = doc.createElement("div");
      fill.className = "bar-rage-fill";
      track.appendChild(fill);
      const lbl = doc.createElement("div");
      lbl.className = "bar-rage-seg-lbl";
      lbl.textContent = label;
      wrap.appendChild(track);
      wrap.appendChild(lbl);
      rageSegments.appendChild(wrap);
      return { track, fill, lbl };
    };
    const seg1 = makeRageSeg("SHOCKWAVE");
    const seg2 = makeRageSeg("BERSERK");

    rageSection.appendChild(rageHeader);
    rageSection.appendChild(rageSegments);

    bottomLeft.appendChild(hpHeader);
    bottomLeft.appendChild(hpTrack);
    bottomLeft.appendChild(staminaTrack);
    bottomLeft.appendChild(rageSection);
    gameplayLayer.appendChild(bottomLeft);

    this.hpValEl = hpValEl;
    this.hpFillEl = hpFillEl;
    this.staminaFillEl = staminaFillEl;
    this.rageStatusEl = rageStatusEl;
    this.rageTrack1El = seg1.track;
    this.rageFill1El = seg1.fill;
    this.rageLbl1El = seg1.lbl;
    this.rageTrack2El = seg2.track;
    this.rageFill2El = seg2.fill;
    this.rageLbl2El = seg2.lbl;

    // Bottom-Right: Equipped Weapon Card & Compact Action Hints
    const bottomRight = doc.createElement("div");
    bottomRight.className = "bar-bottom-right";

    const weaponCard = doc.createElement("div");
    weaponCard.className = "bar-panel bar-weapon-card";
    const weaponTop = doc.createElement("div");
    weaponTop.className = "bar-weapon-top";
    const weaponKindEl = doc.createElement("span");
    weaponKindEl.className = "bar-weapon-kind";
    weaponKindEl.dataset["hudField"] = "weapon-kind";
    const weaponNameEl = doc.createElement("span");
    weaponNameEl.className = "bar-weapon-name";
    weaponNameEl.dataset["hudField"] = "weapon-name";
    weaponTop.appendChild(weaponKindEl);
    weaponTop.appendChild(weaponNameEl);

    const weaponDurRow = doc.createElement("div");
    weaponDurRow.className = "bar-weapon-dur-row";
    const weaponDurTrack = doc.createElement("div");
    weaponDurTrack.className = "bar-weapon-dur-track";
    const weaponDurFillEl = doc.createElement("div");
    weaponDurFillEl.className = "bar-weapon-dur-fill";
    weaponDurTrack.appendChild(weaponDurFillEl);
    const weaponDurTextEl = doc.createElement("span");
    weaponDurTextEl.className = "bar-weapon-dur-text";
    weaponDurTextEl.dataset["hudField"] = "weapon-durability";
    weaponDurRow.appendChild(weaponDurTrack);
    weaponDurRow.appendChild(weaponDurTextEl);

    weaponCard.appendChild(weaponTop);
    weaponCard.appendChild(weaponDurRow);
    bottomRight.appendChild(weaponCard);

    const actionHintsEl = doc.createElement("div");
    actionHintsEl.className = "bar-action-hints";
    actionHintsEl.dataset["hudField"] = "action-hints";
    bottomRight.appendChild(actionHintsEl);

    gameplayLayer.appendChild(bottomRight);
    this.weaponKindEl = weaponKindEl;
    this.weaponNameEl = weaponNameEl;
    this.weaponDurFillEl = weaponDurFillEl;
    this.weaponDurTextEl = weaponDurTextEl;
    this.actionHintsEl = actionHintsEl;

    // 3. Title / Main Menu Overlay
    const menuOverlay = doc.createElement("div");
    menuOverlay.className = "bar-overlay menu-backdrop";
    menuOverlay.dataset["overlay"] = "menu";

    const menuShell = doc.createElement("div");
    menuShell.className = "bar-menu-shell";

    const menuLeft = doc.createElement("div");
    menuLeft.className = "bar-menu-left";

    const titleGroup = doc.createElement("div");
    const menuEyebrow = doc.createElement("div");
    menuEyebrow.className = "bar-eyebrow";
    menuEyebrow.dataset["hudField"] = "menu-eyebrow";
    menuEyebrow.textContent = "RED DEVIL BIKER BAR • 1970s";
    const menuTitle = doc.createElement("h1");
    menuTitle.className = "bar-title";
    menuTitle.textContent = GAME_TITLE.toUpperCase();
    const menuTagline = doc.createElement("p");
    menuTagline.className = "bar-tagline";
    menuTagline.dataset["hudField"] = "menu-tagline";
    menuTagline.textContent = "Punch first. Ask questions never.";
    const menuRecordEl = doc.createElement("div");
    menuRecordEl.className = "bar-record-strip";
    menuRecordEl.dataset["hudField"] = "best-record";
    titleGroup.appendChild(menuEyebrow);
    titleGroup.appendChild(menuTitle);
    titleGroup.appendChild(menuTagline);
    titleGroup.appendChild(menuRecordEl);

    const menuList = doc.createElement("div");
    menuList.className = "bar-sidebar-menu";
    const menuDefs: readonly { readonly id: MenuOptionId; readonly label: string }[] = [
      { id: "start", label: "START BRAWL" },
      { id: "how-to-play", label: "HOW TO PLAY" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < menuDefs.length; i += 1) {
      const def = menuDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-sidebar-btn";
      btn.dataset["menuOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverMenuOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectMenuOption?.(def.id);
      });
      menuList.appendChild(btn);
      this.menuButtons.push(btn);
    }

    const menuFooterEl = doc.createElement("div");
    menuFooterEl.className = "bar-menu-footer";
    menuFooterEl.dataset["hudField"] = "menu-footer";

    menuLeft.appendChild(titleGroup);
    menuLeft.appendChild(menuList);
    menuLeft.appendChild(menuFooterEl);
    menuShell.appendChild(menuLeft);

    // Bottom-Right Scenario Selector Strip (3 clickable framed PTTR cards)
    const levelSelectorEl = doc.createElement("div");
    levelSelectorEl.className = "bar-level-selector visible";
    levelSelectorEl.dataset["levelSelector"] = "true";

    const levelSelectorHeader = doc.createElement("div");
    levelSelectorHeader.className = "bar-level-selector-header";
    const levelSelectorTitle = doc.createElement("div");
    levelSelectorTitle.className = "bar-level-selector-title";
    levelSelectorTitle.textContent = "SELECT SCENARIO";
    const levelSwitchHintEl = doc.createElement("div");
    levelSwitchHintEl.className = "bar-level-switch-hint";
    levelSwitchHintEl.dataset["hudField"] = "level-switch-hint";
    levelSelectorHeader.appendChild(levelSelectorTitle);
    levelSelectorHeader.appendChild(levelSwitchHintEl);

    const levelGrid = doc.createElement("div");
    levelGrid.className = "bar-level-grid";

    for (const levelId of LEVEL_IDS) {
      const def = getLevelDefinition(levelId);
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "bar-level-card";
      card.dataset["levelCard"] = levelId;

      const banner = doc.createElement("div");
      banner.className = "bar-level-card-banner";
      const titleSpan = doc.createElement("span");
      titleSpan.className = "bar-level-card-title";
      titleSpan.textContent = def.shortName;
      const eraSpan = doc.createElement("span");
      eraSpan.className = "bar-level-card-era";
      eraSpan.textContent = LEVEL_ERA_BADGES[levelId];
      banner.appendChild(titleSpan);
      banner.appendChild(eraSpan);

      const body = doc.createElement("div");
      body.className = "bar-level-card-body";
      const meta = doc.createElement("div");
      meta.className = "bar-level-card-meta";
      meta.textContent = `${String(def.patrons.length)} FOES • ${def.bossName.toUpperCase()}`;
      const recBadge = doc.createElement("div");
      recBadge.className = "bar-level-card-record";
      recBadge.dataset["levelRecord"] = levelId;
      recBadge.textContent = "UNPLAYED";
      body.appendChild(meta);
      body.appendChild(recBadge);

      const accent = doc.createElement("div");
      accent.className = "bar-level-card-accent";
      accent.style.background = def.accentHex;

      card.appendChild(banner);
      card.appendChild(body);
      card.appendChild(accent);

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectLevel?.(levelId);
      });

      levelGrid.appendChild(card);
      this.levelCardEls.set(levelId, card);
      this.levelRecordEls.set(levelId, recBadge);
    }

    levelSelectorEl.appendChild(levelSelectorHeader);
    levelSelectorEl.appendChild(levelGrid);
    menuShell.appendChild(levelSelectorEl);

    // Optional right-side How-To-Play drawer on main menu
    const menuHowToDrawer = doc.createElement("div");
    menuHowToDrawer.className = "bar-howto-drawer";
    menuHowToDrawer.dataset["hudField"] = "how-to-play-drawer";

    const menuCtrlCard = doc.createElement("div");
    menuCtrlCard.className = "bar-guide-card";
    const menuCtrlHeading = doc.createElement("div");
    menuCtrlHeading.className = "bar-guide-heading";
    menuCtrlHeading.textContent = "CONTROLS";
    const menuCtrlListEl = doc.createElement("div");
    menuCtrlListEl.className = "bar-ctrl-list";
    menuCtrlCard.appendChild(menuCtrlHeading);
    menuCtrlCard.appendChild(menuCtrlListEl);

    const menuTipCard = doc.createElement("div");
    menuTipCard.className = "bar-guide-card";
    const menuTipHeading = doc.createElement("div");
    menuTipHeading.className = "bar-guide-heading tips";
    menuTipHeading.textContent = "BAR BRAWL TIPS";
    const menuTipListEl = doc.createElement("div");
    menuTipListEl.className = "bar-tip-list";
    menuTipCard.appendChild(menuTipHeading);
    menuTipCard.appendChild(menuTipListEl);

    menuHowToDrawer.appendChild(menuCtrlCard);
    menuHowToDrawer.appendChild(menuTipCard);
    menuShell.appendChild(menuHowToDrawer);

    menuOverlay.appendChild(menuShell);
    root.appendChild(menuOverlay);
    this.menuOverlay = menuOverlay;
    this.menuEyebrowEl = menuEyebrow;
    this.menuTaglineEl = menuTagline;
    this.menuRecordEl = menuRecordEl;
    this.menuFooterEl = menuFooterEl;
    this.levelSelectorEl = levelSelectorEl;
    this.levelSwitchHintEl = levelSwitchHintEl;
    this.menuHowToDrawer = menuHowToDrawer;
    this.menuCtrlListEl = menuCtrlListEl;
    this.menuTipListEl = menuTipListEl;

    // 4. Pause Overlay
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "bar-overlay pause-backdrop";
    pauseOverlay.dataset["overlay"] = "paused";

    const pauseShell = doc.createElement("div");
    pauseShell.className = "bar-pause-shell";

    const pauseLeft = doc.createElement("div");
    pauseLeft.className = "bar-pause-left";

    const pauseHeader = doc.createElement("div");
    const pauseEyebrow = doc.createElement("div");
    pauseEyebrow.className = "bar-eyebrow";
    pauseEyebrow.dataset["hudField"] = "pause-eyebrow";
    pauseEyebrow.textContent = "RED DEVIL BIKER BAR";
    const pauseTitle = doc.createElement("h2");
    pauseTitle.className = "bar-title";
    pauseTitle.textContent = "PAUSED";
    pauseHeader.appendChild(pauseEyebrow);
    pauseHeader.appendChild(pauseTitle);

    const pauseMenuList = doc.createElement("div");
    pauseMenuList.className = "bar-sidebar-menu";
    const pauseDefs: readonly { readonly id: PauseOptionId; readonly label: string }[] = [
      { id: "resume", label: "RESUME" },
      { id: "restart", label: "RESTART BRAWL" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < pauseDefs.length; i += 1) {
      const def = pauseDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-sidebar-btn";
      btn.dataset["pauseOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverPauseOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectPauseOption?.(def.id);
      });
      pauseMenuList.appendChild(btn);
      this.pauseButtons.push(btn);
    }

    pauseLeft.appendChild(pauseHeader);
    pauseLeft.appendChild(pauseMenuList);
    pauseShell.appendChild(pauseLeft);

    const pauseGuide = doc.createElement("div");
    pauseGuide.className = "bar-pause-guide";

    const pauseCtrlCard = doc.createElement("div");
    pauseCtrlCard.className = "bar-guide-card";
    const pauseCtrlHeading = doc.createElement("div");
    pauseCtrlHeading.className = "bar-guide-heading";
    pauseCtrlHeading.textContent = "CONTROLS";
    const pauseCtrlListEl = doc.createElement("div");
    pauseCtrlListEl.className = "bar-ctrl-list";
    pauseCtrlListEl.dataset["pauseControls"] = "true";
    pauseCtrlCard.appendChild(pauseCtrlHeading);
    pauseCtrlCard.appendChild(pauseCtrlListEl);

    const pauseTipCard = doc.createElement("div");
    pauseTipCard.className = "bar-guide-card";
    const pauseTipHeading = doc.createElement("div");
    pauseTipHeading.className = "bar-guide-heading tips";
    pauseTipHeading.textContent = "HOW TO BRAWL";
    const pauseTipListEl = doc.createElement("div");
    pauseTipListEl.className = "bar-tip-list";
    pauseTipCard.appendChild(pauseTipHeading);
    pauseTipCard.appendChild(pauseTipListEl);

    pauseGuide.appendChild(pauseCtrlCard);
    pauseGuide.appendChild(pauseTipCard);
    pauseShell.appendChild(pauseGuide);
    pauseOverlay.appendChild(pauseShell);
    root.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;
    this.pauseEyebrowEl = pauseEyebrow;
    this.pauseCtrlListEl = pauseCtrlListEl;
    this.pauseTipListEl = pauseTipListEl;

    // 5. Victory / Defeat End Overlay
    const endOverlay = doc.createElement("div");
    endOverlay.className = "bar-overlay";
    endOverlay.dataset["overlay"] = "end";

    const endCard = doc.createElement("div");
    endCard.className = "bar-end-card";

    const endEyebrowEl = doc.createElement("div");
    endEyebrowEl.className = "bar-eyebrow";
    endEyebrowEl.dataset["hudField"] = "end-eyebrow";
    const endTitleEl = doc.createElement("h2");
    endTitleEl.className = "bar-end-title";
    endTitleEl.dataset["hudField"] = "end-title";

    const rankBanner = doc.createElement("div");
    rankBanner.className = "bar-rank-banner";
    const endRankBadgeEl = doc.createElement("div");
    endRankBadgeEl.className = "bar-rank-badge";
    endRankBadgeEl.dataset["hudField"] = "end-rank";
    const rankDetails = doc.createElement("div");
    rankDetails.className = "bar-rank-details";
    const endRankTitleEl = doc.createElement("div");
    endRankTitleEl.className = "bar-rank-title";
    const rankScoreWrap = doc.createElement("div");
    rankScoreWrap.className = "bar-rank-score";
    const endScoreTextEl = doc.createElement("span");
    const endNewRecordEl = doc.createElement("span");
    endNewRecordEl.className = "bar-new-record";
    endNewRecordEl.textContent = "NEW RECORD";
    rankScoreWrap.appendChild(endScoreTextEl);
    rankScoreWrap.appendChild(endNewRecordEl);
    rankDetails.appendChild(endRankTitleEl);
    rankDetails.appendChild(rankScoreWrap);
    rankBanner.appendChild(endRankBadgeEl);
    rankBanner.appendChild(rankDetails);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "bar-stats-grid";
    const makeStatBox = (label: string): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "bar-stat-box";
      const val = doc.createElement("div");
      val.className = "bar-stat-val";
      const lbl = doc.createElement("div");
      lbl.className = "bar-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      statsGrid.appendChild(box);
      return val;
    };
    this.endStatKosEl = makeStatBox("PATRONS KO'D");
    this.endStatTimeEl = makeStatBox("BRAWL TIME");
    this.endStatComboEl = makeStatBox("BEST COMBO");
    this.endStatParriesEl = makeStatBox("PARRIES");
    this.endStatWeaponsEl = makeStatBox("WEAPON KOS / SPLATTERS");
    this.endStatBestTimeEl = makeStatBox("BEST TIME");

    const endBtnRow = doc.createElement("div");
    endBtnRow.className = "bar-end-btn-row";
    const endDefs: readonly { readonly id: EndOptionId; readonly label: string }[] = [
      { id: "restart", label: "PLAY AGAIN" },
      { id: "menu", label: "SELECT LEVEL" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < endDefs.length; i += 1) {
      const def = endDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-end-btn";
      btn.dataset["endOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverEndOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectEndOption?.(def.id);
      });
      endBtnRow.appendChild(btn);
      this.endButtons.push(btn);
    }

    endCard.appendChild(endEyebrowEl);
    endCard.appendChild(endTitleEl);
    endCard.appendChild(rankBanner);
    endCard.appendChild(statsGrid);
    endCard.appendChild(endBtnRow);
    endOverlay.appendChild(endCard);
    root.appendChild(endOverlay);

    this.endOverlay = endOverlay;
    this.endEyebrowEl = endEyebrowEl;
    this.endTitleEl = endTitleEl;
    this.endRankBadgeEl = endRankBadgeEl;
    this.endRankTitleEl = endRankTitleEl;
    this.endScoreTextEl = endScoreTextEl;
    this.endNewRecordEl = endNewRecordEl;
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

  update(input: BarHudInput): void {
    if (this.disposed || !this.root) {
      return;
    }
    const { snapshot } = input;
    const isEnd = snapshot.mode === "victory" || snapshot.mode === "defeat";

    if (this.lastMode !== snapshot.mode) {
      this.lastMode = snapshot.mode;
      if (this.gameplayLayer) {
        this.gameplayLayer.style.display = snapshot.mode === "playing" ? "block" : "none";
      }
      this.menuOverlay?.classList.toggle("visible", snapshot.mode === "menu");
      this.pauseOverlay?.classList.toggle("visible", snapshot.mode === "paused");
      this.endOverlay?.classList.toggle("visible", isEnd);
    }

    if (snapshot.mode === "menu") {
      this.updateMenuOverlay(input);
      this.setVignette(null, 0);
      return;
    }

    if (snapshot.mode === "paused") {
      this.updatePauseOverlay(input);
      return;
    }

    if (isEnd) {
      this.updateEndOverlay(input);
      this.setVignette(null, 0);
      return;
    }

    this.updatePlayingHud(input);
  }

  private updateMenuOverlay(input: BarHudInput): void {
    const { snapshot, useXboxControls } = input;
    const doc = this.root?.ownerDocument;

    if (this.lastMenuLevelId !== snapshot.levelId) {
      this.lastMenuLevelId = snapshot.levelId;
      if (this.menuEyebrowEl) {
        const eraLabel =
          snapshot.levelId === "biker-bar"
            ? LEVEL_ERA_BADGES["biker-bar"]
            : snapshot.levelEra.toUpperCase();
        this.menuEyebrowEl.textContent = `${snapshot.levelBannerTitle} • ${eraLabel}`;
      }
      if (this.menuTaglineEl) {
        this.menuTaglineEl.textContent = snapshot.levelTagline;
      }
      for (const levelId of LEVEL_IDS) {
        const card = this.levelCardEls.get(levelId);
        card?.classList.toggle("selected", levelId === snapshot.levelId);
      }
    }

    if (this.lastMenuSelectedIndex !== input.menuSelectedIndex) {
      this.lastMenuSelectedIndex = input.menuSelectedIndex;
      for (let i = 0; i < this.menuButtons.length; i += 1) {
        this.menuButtons[i]?.classList.toggle("selected", i === input.menuSelectedIndex);
      }
    }

    if (this.lastHowToPlayOpen !== input.howToPlayOpen) {
      this.lastHowToPlayOpen = input.howToPlayOpen;
      this.menuHowToDrawer?.classList.toggle("visible", input.howToPlayOpen);
      this.levelSelectorEl?.classList.toggle("visible", !input.howToPlayOpen);
    }

    const rec = snapshot.records;
    if (
      this.menuRecordEl &&
      (snapshot.levelId !== this.lastMenuRecLevelId ||
        rec.bestScore !== this.lastMenuRecScore ||
        rec.bestTimeSec !== this.lastMenuRecTime ||
        rec.wins !== this.lastMenuRecWins ||
        rec.bestCombo !== this.lastMenuRecCombo)
    ) {
      this.lastMenuRecLevelId = snapshot.levelId;
      this.lastMenuRecScore = rec.bestScore;
      this.lastMenuRecTime = rec.bestTimeSec;
      this.lastMenuRecWins = rec.wins;
      this.lastMenuRecCombo = rec.bestCombo;
      const hasRecord = rec.bestScore > 0 || rec.wins > 0;
      this.menuRecordEl.classList.toggle("visible", hasRecord);
      if (hasRecord) {
        const bestTime = rec.bestTimeSec > 0 ? formatBarClock(rec.bestTimeSec) : "--:--";
        this.menuRecordEl.textContent = `BEST ${rec.bestScore.toLocaleString()} PTS • FASTEST ${bestTime} • ${String(rec.wins)} WINS`;
      }
    }

    for (let i = 0; i < LEVEL_IDS.length; i += 1) {
      const id = LEVEL_IDS[i];
      if (!id) continue;
      const r = snapshot.allLevelRecords[id];
      if (
        r.bestScore === this.lastLevelRecScores[i] &&
        r.bestTimeSec === this.lastLevelRecTimes[i] &&
        r.wins === this.lastLevelRecWins[i]
      ) {
        continue;
      }
      this.lastLevelRecScores[i] = r.bestScore;
      this.lastLevelRecTimes[i] = r.bestTimeSec;
      this.lastLevelRecWins[i] = r.wins;
      const badge = this.levelRecordEls.get(id);
      if (!badge) continue;
      const hasRec = r.bestScore > 0 || r.wins > 0;
      badge.classList.toggle("has-record", hasRec);
      if (hasRec) {
        const timePart = r.bestTimeSec > 0 ? ` • ${formatBarClock(r.bestTimeSec)}` : "";
        badge.textContent = `BEST ${r.bestScore.toLocaleString()}${timePart}`;
      } else {
        badge.textContent = "UNPLAYED";
      }
    }

    const inputModeKey = useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && inputModeKey !== this.lastMenuInputMode) {
      this.lastMenuInputMode = inputModeKey;
      if (this.menuFooterEl) {
        this.menuFooterEl.textContent = "";
        if (useXboxControls) {
          appendInlineHintElements(
            doc,
            this.menuFooterEl,
            [
              { glyph: "DPAD" },
              " Navigate   ",
              { glyph: "A" },
              " Select   ",
              { glyph: "B" },
              " Back",
            ],
            { sizePx: 18 },
          );
        } else {
          this.menuFooterEl.appendChild(createKeycap(doc, "W/S"));
          const nav = doc.createElement("span");
          nav.textContent = "Navigate";
          this.menuFooterEl.appendChild(nav);
          this.menuFooterEl.appendChild(createKeycap(doc, "Enter"));
          const sel = doc.createElement("span");
          sel.textContent = "Select";
          this.menuFooterEl.appendChild(sel);
        }
      }
      if (this.levelSwitchHintEl) {
        this.levelSwitchHintEl.dataset["inputMode"] = inputModeKey;
        this.levelSwitchHintEl.textContent = "";
        if (useXboxControls) {
          appendInlineHintElements(
            doc,
            this.levelSwitchHintEl,
            [{ glyph: "LB" }, "/", { glyph: "RB" }, " SWITCH SCENARIO"],
            { sizePx: 16 },
          );
        } else {
          this.levelSwitchHintEl.appendChild(createKeycap(doc, "A/D", true));
          const sep = doc.createElement("span");
          sep.textContent = "or";
          this.levelSwitchHintEl.appendChild(sep);
          this.levelSwitchHintEl.appendChild(createKeycap(doc, "←/→", true));
          const lbl = doc.createElement("span");
          lbl.textContent = "SWITCH SCENARIO";
          this.levelSwitchHintEl.appendChild(lbl);
        }
      }
      if (this.menuCtrlListEl && this.menuTipListEl) {
        populateGuideCards(doc, this.menuCtrlListEl, this.menuTipListEl, useXboxControls);
      }
    }
  }

  private updatePauseOverlay(input: BarHudInput): void {
    const doc = this.root?.ownerDocument;
    if (this.lastPauseSelectedIndex !== input.pauseSelectedIndex) {
      this.lastPauseSelectedIndex = input.pauseSelectedIndex;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        this.pauseButtons[i]?.classList.toggle("selected", i === input.pauseSelectedIndex);
      }
    }

    const pauseLevelSig = `${input.snapshot.levelId}:${input.snapshot.levelBannerTitle}`;
    if (this.pauseEyebrowEl && pauseLevelSig !== this.lastPauseLevelSig) {
      this.lastPauseLevelSig = pauseLevelSig;
      this.pauseEyebrowEl.textContent = input.snapshot.levelBannerTitle;
    }

    const inputModeKey = input.useXboxControls ? "xbox" : "keyboard-mouse";
    if (
      doc &&
      this.pauseCtrlListEl &&
      this.pauseTipListEl &&
      inputModeKey !== this.lastPauseInputMode
    ) {
      this.lastPauseInputMode = inputModeKey;
      populateGuideCards(doc, this.pauseCtrlListEl, this.pauseTipListEl, input.useXboxControls);
    }
  }

  private updateEndOverlay(input: BarHudInput): void {
    const { snapshot } = input;
    const isVictory = snapshot.mode === "victory";

    if (this.lastEndSelectedIndex !== input.endSelectedIndex) {
      this.lastEndSelectedIndex = input.endSelectedIndex;
      for (let i = 0; i < this.endButtons.length; i += 1) {
        this.endButtons[i]?.classList.toggle("selected", i === input.endSelectedIndex);
      }
    }

    const bestTimeStr =
      snapshot.records.bestTimeSec > 0 ? formatBarClock(snapshot.records.bestTimeSec) : "--:--";
    const endSig = [
      snapshot.levelId,
      snapshot.levelBannerTitle,
      snapshot.victoryTitle,
      snapshot.mode,
      snapshot.lastRank,
      snapshot.score,
      snapshot.lastRunWasNewRecord ? "1" : "0",
      snapshot.koCount,
      snapshot.totalPatrons,
      Math.floor(snapshot.elapsedSec),
      snapshot.maxCombo,
      snapshot.parryCount,
      snapshot.weaponKoCount,
      snapshot.bloodSplatterCount,
      bestTimeStr,
    ].join(":");

    if (endSig === this.lastEndSig) {
      return;
    }
    this.lastEndSig = endSig;

    if (this.endEyebrowEl) {
      this.endEyebrowEl.textContent = isVictory
        ? `${snapshot.levelBannerTitle} CLEARED`
        : `${snapshot.levelBannerTitle} • OVER`;
    }
    if (this.endTitleEl) {
      this.endTitleEl.textContent = isVictory ? snapshot.victoryTitle : "KNOCKED OUT";
      this.endTitleEl.className = isVictory ? "bar-end-title" : "bar-end-title defeat";
    }
    if (this.endRankBadgeEl) {
      this.endRankBadgeEl.textContent = isVictory ? snapshot.lastRank : "KO";
      this.endRankBadgeEl.className = isVictory
        ? `bar-rank-badge rank-${snapshot.lastRank}`
        : "bar-rank-badge rank-C";
    }
    if (this.endRankTitleEl) {
      this.endRankTitleEl.textContent = isVictory
        ? `BRAWLER RANK • ${RANK_TITLES[snapshot.lastRank]}`
        : `OUTNUMBERED IN ${snapshot.levelShortName}`;
    }
    if (this.endScoreTextEl) {
      this.endScoreTextEl.textContent = `${snapshot.score.toLocaleString()} PTS`;
    }
    if (this.endNewRecordEl) {
      this.endNewRecordEl.classList.toggle("visible", snapshot.lastRunWasNewRecord);
    }
    if (this.endStatKosEl) {
      this.endStatKosEl.textContent = `${String(snapshot.koCount)} / ${String(snapshot.totalPatrons)}`;
    }
    if (this.endStatTimeEl) {
      this.endStatTimeEl.textContent = formatBarClock(snapshot.elapsedSec);
    }
    if (this.endStatComboEl) {
      this.endStatComboEl.textContent = `${String(snapshot.maxCombo)}×`;
    }
    if (this.endStatParriesEl) {
      this.endStatParriesEl.textContent = String(snapshot.parryCount);
    }
    if (this.endStatWeaponsEl) {
      this.endStatWeaponsEl.textContent = `${String(snapshot.weaponKoCount)} / ${String(snapshot.bloodSplatterCount)}`;
    }
    if (this.endStatBestTimeEl) {
      this.endStatBestTimeEl.textContent = bestTimeStr;
    }
  }

  private updatePlayingHud(input: BarHudInput): void {
    const { snapshot, useXboxControls } = input;
    const doc = this.root?.ownerDocument;

    // 1. Top-Left Status & Clock
    if (this.aliveCountEl && snapshot.remainingPatrons !== this.lastRemainingPatrons) {
      this.lastRemainingPatrons = snapshot.remainingPatrons;
      this.aliveCountEl.textContent = `${String(snapshot.remainingPatrons)} ALIVE`;
    }

    const clockSeconds = Math.max(0, Math.floor(snapshot.elapsedSec));
    if (this.clockEl && clockSeconds !== this.lastClockSeconds) {
      this.lastClockSeconds = clockSeconds;
      this.clockEl.textContent = formatBarClock(clockSeconds);
    }

    // 2. Boss Health Bar Banner & Status Badge (clears "ACTIVE!" once Boss is KO'd)
    const boss = snapshot.bossActive && input.boss && input.boss.hp > 0 ? input.boss : null;
    const bossAlive = boss !== null;

    const brawlStatusClass = bossAlive ? "boss" : snapshot.brawlActive ? "brawl" : "calm";
    if (
      this.brawlBadgeEl &&
      (snapshot.levelId !== this.lastBrawlLevelId || brawlStatusClass !== this.lastBrawlStatusClass)
    ) {
      this.lastBrawlLevelId = snapshot.levelId;
      this.lastBrawlStatusClass = brawlStatusClass;
      const brawlStatusLabel = bossAlive
        ? `${snapshot.brawlBadgeLabel} • ${snapshot.bossName.toUpperCase()} ACTIVE!`
        : snapshot.brawlActive
          ? `${snapshot.brawlBadgeLabel}!`
          : `${snapshot.calmBadgeLabel} — START A FIGHT`;
      this.brawlBadgeEl.textContent = brawlStatusLabel;
      this.brawlBadgeEl.className =
        brawlStatusClass === "calm" ? "bar-brawl-badge" : `bar-brawl-badge ${brawlStatusClass}`;
    }

    const bossLabelName = boss ? boss.name : "";
    const bossHp = boss ? boss.hp : -1;
    const bossMaxHp = boss ? boss.maxHp : -1;
    if (
      this.bossBannerEl &&
      (bossAlive !== this.lastBossVisible ||
        (bossAlive &&
          (snapshot.levelId !== this.lastBossLevelId ||
            bossLabelName !== this.lastBossName ||
            bossHp !== this.lastBossHp ||
            bossMaxHp !== this.lastBossMaxHp)))
    ) {
      this.lastBossVisible = bossAlive;
      this.lastBossLevelId = snapshot.levelId;
      this.lastBossName = bossLabelName;
      this.lastBossHp = bossHp;
      this.lastBossMaxHp = bossMaxHp;
      this.bossBannerEl.classList.toggle("visible", bossAlive);
      if (boss && this.bossNameEl && this.bossHpTextEl && this.bossFillEl) {
        const ratio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
        this.bossNameEl.textContent = `${bossLabelName.toUpperCase()} • SCENARIO BOSS`;
        this.bossHpTextEl.textContent = `${String(boss.hp)} / ${String(boss.maxHp)}`;
        this.bossFillEl.style.transform = `scaleX(${String(Math.round(ratio * 100) / 100)})`;
      }
    }

    // 3. Score, Combo & Kill Feed
    if (this.scoreValEl && snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      this.scoreValEl.textContent = `${snapshot.score.toLocaleString()} PTS`;
    }

    const displayCombo = snapshot.combo >= 2 ? snapshot.combo : 0;
    if (this.comboBadgeEl && displayCombo !== this.lastCombo) {
      this.lastCombo = displayCombo;
      this.comboBadgeEl.classList.toggle("visible", displayCombo > 0);
      if (displayCombo > 0) {
        this.comboBadgeEl.textContent = `${String(displayCombo)}× COMBO`;
      }
    }

    const rawFeed = input.killFeed;
    const rawLen = rawFeed ? rawFeed.length : 0;
    const visibleCount = Math.min(3, rawLen);
    const startIdx = rawLen - visibleCount;
    const f0 = visibleCount > 0 ? (rawFeed?.[startIdx] ?? "") : "";
    const f1 = visibleCount > 1 ? (rawFeed?.[startIdx + 1] ?? "") : "";
    const f2 = visibleCount > 2 ? (rawFeed?.[startIdx + 2] ?? "") : "";
    if (
      doc &&
      this.killFeedEl &&
      (visibleCount !== this.lastKillFeedCount ||
        f0 !== this.lastKillFeed0 ||
        f1 !== this.lastKillFeed1 ||
        f2 !== this.lastKillFeed2)
    ) {
      this.lastKillFeedCount = visibleCount;
      this.lastKillFeed0 = f0;
      this.lastKillFeed1 = f1;
      this.lastKillFeed2 = f2;
      this.killFeedEl.textContent = "";
      for (let i = 0; i < visibleCount; i += 1) {
        const line = i === 0 ? f0 : i === 1 ? f1 : f2;
        const item = doc.createElement("div");
        item.className = "bar-killfeed-item";
        item.textContent = line;
        this.killFeedEl.appendChild(item);
      }
    }

    // 4. Center Crosshair & Pickup Prompt
    const crosshairState =
      snapshot.isBlocking || snapshot.parryFlashTimer > 0
        ? "blocking"
        : snapshot.heavyChargeRatio > 0.05
          ? "charging"
          : snapshot.enemyInStrikeRange
            ? "in-range"
            : "idle";
    if (this.crosshairEl && crosshairState !== this.lastCrosshairSig) {
      this.lastCrosshairSig = crosshairState;
      this.crosshairEl.className =
        crosshairState === "idle" ? "bar-crosshair" : `bar-crosshair ${crosshairState}`;
    }

    const pickup = snapshot.targetedPickup;
    const pickupId = pickup ? pickup.id : null;
    const pickupMoose = Boolean(pickup?.isMooseMachete);
    const pickupDurPct =
      pickup && input.targetedPickupMaxDurability && input.targetedPickupMaxDurability > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(
                ((input.targetedPickupDurability ?? input.targetedPickupMaxDurability) /
                  input.targetedPickupMaxDurability) *
                  100,
              ),
            ),
          )
        : 100;
    if (
      doc &&
      this.pickupPromptEl &&
      (pickupId !== this.lastPickupId ||
        (pickup !== null &&
          (pickupDurPct !== this.lastPickupDurPct ||
            useXboxControls !== this.lastPickupXbox ||
            pickupMoose !== this.lastPickupMoose)))
    ) {
      this.lastPickupId = pickupId;
      this.lastPickupDurPct = pickupDurPct;
      this.lastPickupXbox = useXboxControls;
      this.lastPickupMoose = pickupMoose;
      this.pickupPromptEl.classList.toggle("visible", pickup !== null);
      this.pickupPromptEl.classList.toggle("moose", pickupMoose);
      this.pickupPromptEl.textContent = "";
      if (pickup) {
        const verb = pickup.isMooseMachete ? "PULL" : "GRAB";
        const label = `${verb} ${pickup.name.toUpperCase()} • ${String(pickupDurPct)}%`;
        if (useXboxControls) {
          appendInlineHintElements(doc, this.pickupPromptEl, [{ glyph: "RB" }, ` ${label}`], {
            sizePx: 20,
          });
        } else {
          this.pickupPromptEl.appendChild(createKeycap(doc, "F"));
          const span = doc.createElement("span");
          span.textContent = label;
          this.pickupPromptEl.appendChild(span);
        }
      }
    }

    // 5. Desktop Pointer-Lock Prompt
    const showLockPrompt = !input.gamepadConnected && !input.pointerLocked;
    if (this.lockPromptBtn && showLockPrompt !== this.lastLockPromptVisible) {
      this.lastLockPromptVisible = showLockPrompt;
      this.lockPromptBtn.classList.toggle("visible", showLockPrompt);
    }

    // 6. Bottom-Left Health, Stamina & 2-Segment Rage (GPU-composited scaleX fills)
    const hpPct = Math.max(
      0,
      Math.min(100, Math.round((snapshot.playerHp / Math.max(1, snapshot.playerMaxHp)) * 100)),
    );
    const lowHp = snapshot.playerHp <= 30;
    if (
      this.hpValEl &&
      this.hpFillEl &&
      (snapshot.playerHp !== this.lastHp || hpPct !== this.lastHpPct || lowHp !== this.lastLowHp)
    ) {
      this.lastHp = snapshot.playerHp;
      this.lastHpPct = hpPct;
      this.lastLowHp = lowHp;
      this.hpValEl.textContent = String(snapshot.playerHp);
      this.hpValEl.className = lowHp ? "bar-meter-val low" : "bar-meter-val";
      this.hpFillEl.style.transform = `scaleX(${String(hpPct / 100)})`;
      this.hpFillEl.className = lowHp ? "bar-hp-fill low" : "bar-hp-fill";
    }

    const staminaPct = Math.max(
      0,
      Math.min(100, Math.round((snapshot.playerStamina / PLAYER_MAX_STAMINA) * 100)),
    );
    if (this.staminaFillEl && staminaPct !== this.lastStaminaPct) {
      this.lastStaminaPct = staminaPct;
      this.staminaFillEl.style.transform = `scaleX(${String(staminaPct / 100)})`;
    }

    const seg1Pct = snapshot.berserkActive
      ? Math.max(
          0,
          Math.min(100, Math.round((snapshot.berserkRemainingSec / BERSERK_DURATION_SEC) * 100)),
        )
      : Math.max(0, Math.min(100, Math.round((snapshot.playerRage / RAGE_BAR_SIZE) * 100)));
    const seg2Pct = snapshot.berserkActive
      ? seg1Pct
      : Math.max(
          0,
          Math.min(100, Math.round(((snapshot.playerRage - RAGE_BAR_SIZE) / RAGE_BAR_SIZE) * 100)),
        );
    const shockwaveReady = !snapshot.berserkActive && snapshot.playerRage >= SHOCKWAVE_RAGE_COST;
    const berserkReady = !snapshot.berserkActive && snapshot.playerRage >= BERSERK_RAGE_COST;
    const berserkTenths = snapshot.berserkActive
      ? Math.round(snapshot.berserkRemainingSec * 10)
      : -1;

    if (
      doc &&
      this.rageStatusEl &&
      this.rageTrack1El &&
      this.rageFill1El &&
      this.rageLbl1El &&
      this.rageTrack2El &&
      this.rageFill2El &&
      this.rageLbl2El &&
      (seg1Pct !== this.lastRageSeg1Pct ||
        seg2Pct !== this.lastRageSeg2Pct ||
        snapshot.playerRage !== this.lastRageValue ||
        shockwaveReady !== this.lastRageShockwaveReady ||
        berserkReady !== this.lastRageBerserkReady ||
        snapshot.berserkActive !== this.lastRageBerserkActive ||
        berserkTenths !== this.lastRageBerserkTenths ||
        useXboxControls !== this.lastRageXbox)
    ) {
      this.lastRageSeg1Pct = seg1Pct;
      this.lastRageSeg2Pct = seg2Pct;
      this.lastRageValue = snapshot.playerRage;
      this.lastRageShockwaveReady = shockwaveReady;
      this.lastRageBerserkReady = berserkReady;
      this.lastRageBerserkActive = snapshot.berserkActive;
      this.lastRageBerserkTenths = berserkTenths;
      this.lastRageXbox = useXboxControls;

      this.rageFill1El.style.transform = `scaleX(${String(seg1Pct / 100)})`;
      this.rageFill2El.style.transform = `scaleX(${String(seg2Pct / 100)})`;

      const seg1Lit = shockwaveReady || snapshot.berserkActive;
      const seg2Lit = berserkReady || snapshot.berserkActive;
      this.rageTrack1El.classList.toggle("ready", seg1Lit);
      this.rageFill1El.classList.toggle("ready", seg1Lit);
      this.rageLbl1El.classList.toggle("ready", seg1Lit);
      this.rageTrack2El.classList.toggle("ready", seg2Lit);
      this.rageFill2El.classList.toggle("ready", seg2Lit);
      this.rageLbl2El.classList.toggle("ready", seg2Lit);

      this.rageStatusEl.textContent = "";
      if (snapshot.berserkActive) {
        this.rageStatusEl.className = "bar-rage-status active";
        this.rageStatusEl.textContent = `BERSERK ${snapshot.berserkRemainingSec.toFixed(1)}s`;
      } else if (berserkReady) {
        this.rageStatusEl.className = "bar-rage-status berserk";
        if (useXboxControls) {
          appendInlineHintElements(doc, this.rageStatusEl, [{ glyph: "X" }, " BERSERK READY"], {
            sizePx: 18,
          });
        } else {
          this.rageStatusEl.appendChild(createKeycap(doc, "R", true));
          const span = doc.createElement("span");
          span.textContent = "BERSERK READY";
          this.rageStatusEl.appendChild(span);
        }
      } else if (shockwaveReady) {
        this.rageStatusEl.className = "bar-rage-status shockwave";
        if (useXboxControls) {
          appendInlineHintElements(doc, this.rageStatusEl, [{ glyph: "X" }, " SHOCKWAVE READY"], {
            sizePx: 18,
          });
        } else {
          this.rageStatusEl.appendChild(createKeycap(doc, "R", true));
          const span = doc.createElement("span");
          span.textContent = "SHOCKWAVE READY";
          this.rageStatusEl.appendChild(span);
        }
      } else {
        this.rageStatusEl.className = "bar-rage-status";
        this.rageStatusEl.textContent = `${String(snapshot.playerRage)}% RAGE`;
      }
    }

    // 7. Bottom-Right Equipped Weapon Card & Compact Hints (shows BERSERK FISTS during Berserk)
    if (
      this.weaponKindEl &&
      this.weaponNameEl &&
      this.weaponDurFillEl &&
      this.weaponDurTextEl &&
      (snapshot.berserkActive !== this.lastWeaponBerserk ||
        snapshot.equippedWeapon !== this.lastWeaponId ||
        snapshot.weaponDurability !== this.lastWeaponDurability ||
        snapshot.weaponMaxDurability !== this.lastWeaponMaxDurability)
    ) {
      this.lastWeaponBerserk = snapshot.berserkActive;
      this.lastWeaponId = snapshot.equippedWeapon;
      this.lastWeaponDurability = snapshot.weaponDurability;
      this.lastWeaponMaxDurability = snapshot.weaponMaxDurability;

      if (snapshot.berserkActive) {
        this.weaponKindEl.textContent = "RAGE";
        this.weaponKindEl.className = "bar-weapon-kind sharp";
        this.weaponNameEl.textContent = "BERSERK FISTS";
        this.weaponDurFillEl.style.transform = "scaleX(1)";
        this.weaponDurTextEl.textContent = "∞";
      } else {
        const weaponSpec = getWeaponSpec(snapshot.equippedWeapon);
        const isFists = snapshot.equippedWeapon === "fists" || snapshot.weaponMaxDurability <= 0;
        const weaponDurPct = isFists
          ? 100
          : Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  (snapshot.weaponDurability / Math.max(1, snapshot.weaponMaxDurability)) * 100,
                ),
              ),
            );
        this.weaponKindEl.textContent = WEAPON_KIND_LABELS[weaponSpec.kind];
        this.weaponKindEl.className = weaponSpec.sharp
          ? "bar-weapon-kind sharp"
          : "bar-weapon-kind";
        this.weaponNameEl.textContent = weaponSpec.name.toUpperCase();
        this.weaponDurFillEl.style.transform = `scaleX(${String(weaponDurPct / 100)})`;
        this.weaponDurTextEl.textContent = isFists
          ? "∞"
          : `${String(snapshot.weaponDurability)} / ${String(snapshot.weaponMaxDurability)}`;
      }
    }

    const hintsModeKey = useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && this.actionHintsEl && hintsModeKey !== this.lastActionHintsMode) {
      this.lastActionHintsMode = hintsModeKey;
      this.actionHintsEl.textContent = "";
      const entries: readonly {
        readonly glyph: "RT" | "LT" | "LB" | "Y";
        readonly key: string;
        readonly label: string;
      }[] = [
        { glyph: "RT", key: "LMB", label: "Strike" },
        { glyph: "LT", key: "RMB", label: "Block" },
        { glyph: "LB", key: "Shift", label: "Kick" },
        { glyph: "Y", key: "Q", label: "Throw" },
      ];
      for (const entry of entries) {
        const item = doc.createElement("span");
        item.className = "bar-hint-item";
        if (useXboxControls) {
          appendInlineHintElements(doc, item, [{ glyph: entry.glyph }, ` ${entry.label}`], {
            sizePx: 17,
          });
        } else {
          item.appendChild(createKeycap(doc, entry.key, true));
          const span = doc.createElement("span");
          span.textContent = entry.label;
          item.appendChild(span);
        }
        this.actionHintsEl.appendChild(item);
      }
    }

    // 8. Screen-Edge Vignette (damage flash, low HP, Berserk tint, parry flash)
    let vignetteShadow: string | null = null;
    let vignetteOpacity = 0;
    if (snapshot.damageFlashTimer > 0) {
      vignetteShadow = VIGNETTE_HIT;
      vignetteOpacity = Math.min(0.9, 0.35 + snapshot.damageFlashTimer * 1.6);
    } else if (snapshot.berserkActive) {
      vignetteShadow = VIGNETTE_BERSERK;
      vignetteOpacity = 0.72;
    } else if (snapshot.parryFlashTimer > 0) {
      vignetteShadow = VIGNETTE_PARRY;
      vignetteOpacity = Math.min(0.7, snapshot.parryFlashTimer * 2.2);
    } else if (snapshot.playerHp <= 35) {
      vignetteShadow = VIGNETTE_LOW_HP;
      vignetteOpacity = Math.max(0.25, ((35 - snapshot.playerHp) / 35) * 0.78);
    }
    this.setVignette(vignetteShadow, Math.round(vignetteOpacity * 100));

    // 9. Toast Banner
    this.updateToast(input.toast);
  }

  private setVignette(boxShadow: string | null, opacityHundredths: number): void {
    if (!this.vignetteEl) {
      return;
    }
    if (boxShadow !== null && boxShadow !== this.lastVignetteShadow) {
      this.lastVignetteShadow = boxShadow;
      this.vignetteEl.style.boxShadow = boxShadow;
    }
    if (opacityHundredths !== this.lastVignetteOpacityHundredths) {
      this.lastVignetteOpacityHundredths = opacityHundredths;
      this.vignetteEl.style.opacity = (opacityHundredths / 100).toFixed(2);
    }
  }

  private updateToast(toast: HudToast | null): void {
    if (!this.toastEl) {
      return;
    }
    const tone = toast ? toast.tone : "";
    const text = toast ? toast.text : "";
    if (tone === this.lastToastTone && text === this.lastToastText) {
      return;
    }
    this.lastToastTone = tone;
    this.lastToastText = text;
    if (!toast) {
      this.toastEl.style.display = "none";
      return;
    }
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `bar-toast ${toast.tone}`;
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
