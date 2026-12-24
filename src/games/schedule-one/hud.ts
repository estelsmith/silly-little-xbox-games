import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  BASE_STRAINS,
  HOTBAR_SIZE,
  RANKS,
  SHOP_ITEMS,
  WORLD_HALF_SIZE,
  getRankDefByXp,
  isRankUnlocked,
} from "./constants.ts";
import {
  getBudInventorySlots,
  getIngredientInventorySlots,
  getOrderedPhoneThreadIds,
} from "./simulation.ts";
import { formatEffectBadge, mixStrain } from "./strains.ts";
import {
  ATM_KIOSK_SPOT,
  SHOP_COUNTER_SPOT,
  SWEATSHOP_DOOR_SPOT,
  getCustomerSpotById,
  getZoneNameAt,
} from "./townLayout.ts";
import type {
  ActiveOverlay,
  BaseStrainId,
  CustomerState,
  DayPhase,
  DealOffer,
  GameMode,
  InventoryItem,
  PhoneMessage,
  PhoneTab,
  ScheduleOneSnapshot,
  StrainDefinition,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

export type InputMode = "gamepad" | "keyboard";

export interface HudActions {
  readonly onActivateTitleOption?: (index: number) => void;
  readonly onActivatePauseOption?: (index: number) => void;
  readonly onOpenOverlay?: (overlay: ActiveOverlay) => void;
  readonly onCloseOverlay?: () => void;
  readonly onSelectHotbarSlot?: (slotIndex: number) => void;
  readonly onSelectPhoneTab?: (tab: PhoneTab) => void;
  readonly onSelectPhoneThread?: (threadIndex: number) => void;
  readonly onExecutePhoneAction?: (actionIndex: number) => void;
  readonly onAdjustCounterOffer?: (priceDelta: number, qtyDelta?: number) => void;
  readonly onToggleProductListed?: (strainIndex: number) => void;
  readonly onAdjustProductPrice?: (delta: number, strainIndex: number) => void;
  readonly onOrderSupplierSeed?: (baseStrainId: BaseStrainId, quantity?: number) => void;
  readonly onBuyShopItem?: (itemIndex: number) => void;
  readonly onSelectMixingBud?: (budListIndex: number) => void;
  readonly onSelectMixingIngredient?: (ingredientListIndex: number) => void;
  readonly onSelectPackagingBud?: (budListIndex: number) => void;
  readonly onSelectPackagingMode?: (mode: "baggie" | "jar") => void;
  readonly onExecuteMix?: (budListIndex: number, ingredientListIndex: number) => void;
  readonly onExecutePackage?: (budListIndex: number, mode: "baggie" | "jar") => void;
  readonly onExecuteDialogueOption?: (optionIndex: number) => void;
  readonly onExecuteAtmAction?: (actionIndex: number) => void;
  readonly onDismissDaySummary?: () => void;
  readonly onRequestPointerLock?: () => void;
}

interface ControlRowSpec {
  readonly action: string;
  readonly xbox: readonly InlineHintToken[];
  readonly keys: readonly string[];
}

interface TipSpec {
  readonly title: string;
  readonly color: string;
  readonly xbox: readonly InlineHintToken[];
  readonly keyboard: readonly (string | { readonly key: string })[];
}

const CONTROL_ROWS: readonly ControlRowSpec[] = [
  { action: "Move / Strafe", xbox: [{ glyph: "LS" }], keys: ["WASD"] },
  { action: "Look / Aim", xbox: [{ glyph: "RS" }], keys: ["Mouse"] },
  {
    action: "Interact / Hold Action",
    xbox: [{ glyph: "RT" }, " / ", { glyph: "X" }],
    keys: ["LMB", "R"],
  },
  { action: "Jump / Skateboard Ollie", xbox: [{ glyph: "A" }], keys: ["Space"] },
  { action: "Sprint / Board Push", xbox: [{ glyph: "LT" }], keys: ["E", "RMB"] },
  { action: "Crouch / Stealth", xbox: [{ glyph: "B" }], keys: ["B"] },
  {
    action: "Cycle 8-Slot Hotbar",
    xbox: [{ glyph: "LB" }, " / ", { glyph: "RB" }],
    keys: ["Shift", "F", "Wheel"],
  },
  {
    action: "Open Smartphone",
    xbox: [{ glyph: "Y" }, " / ", { glyph: "DPAD" }, "↑"],
    keys: ["Q", "1"],
  },
  { action: "Ride Skateboard", xbox: [{ glyph: "DPAD" }, "↓"], keys: ["3"] },
  { action: "Pause / Close Menu", xbox: [{ glyph: "MENU" }], keys: ["Esc"] },
];

const PAUSE_TIPS: readonly TipSpec[] = [
  {
    title: "GROW, MIX & PACKAGE",
    color: "#4ade80",
    xbox: [
      "Hold ",
      { glyph: "RT" },
      " on Motel pots to pour soil, plant seeds, water & harvest. Mix buds with Chili or Battery to invent wild strains, then bag 'em!",
    ],
    keyboard: [
      "Hold ",
      { key: "LMB" },
      " on Motel pots to pour soil, plant seeds, water & harvest. Mix buds with Chili or Battery to invent wild strains, then bag 'em!",
    ],
  },
  {
    title: "SMARTPHONE HUSTLE",
    color: "#38bdf8",
    xbox: [
      "Open Phone with ",
      { glyph: "Y" },
      " to accept texts, counter-offer higher prices, list custom strains, and order seeds from Albert Hoover's alley dead drops.",
    ],
    keyboard: [
      "Open Phone with ",
      { key: "Q" },
      " to accept texts, counter-offer higher prices, list custom strains, and order seeds from Albert Hoover's alley dead drops.",
    ],
  },
  {
    title: "9 PM CURFEW +20% BONUS",
    color: "#fbbf24",
    xbox: [
      "Deals closed after 9:00 PM pay +20% cash! Duck behind dumpsters or crouch with ",
      { glyph: "B" },
      " to dodge police flashlights.",
    ],
    keyboard: [
      "Deals closed after 9:00 PM pay +20% cash! Duck behind dumpsters or crouch with ",
      { key: "B" },
      " to dodge police flashlights.",
    ],
  },
  {
    title: "SKATEBOARD & SWEATSHOP",
    color: "#c084fc",
    xbox: [
      "Grab the Skateboard ($150) at Gas-Mart to cruise fast, deposit cash at the ATM, and unlock the NE Sweatshop for +4 Grow Pots!",
    ],
    keyboard: [
      "Grab the Skateboard ($150) at Gas-Mart to cruise fast, deposit cash at the ATM, and unlock the NE Sweatshop for +4 Grow Pots!",
    ],
  },
];

const HUD_STYLES = `
.s1-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Bahnschrift", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.s1-hud-root * {
  box-sizing: border-box;
}
.s1-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 150ms linear;
}
.s1-card {
  background: rgba(15, 20, 28, 0.88);
  border: 1.5px solid rgba(148, 163, 184, 0.28);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
}
.s1-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 5px;
  background: #1e293b;
  border: 1.5px solid #64748b;
  color: #f8fafc;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 1.25;
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.45);
}
.s1-keycap.inline {
  padding: 1px 5px;
  font-size: 11px;
  margin: 0 2px;
}

/* ---- Top-Left Status ---- */
.s1-top-left {
  position: absolute;
  top: 18px;
  left: 22px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 340px;
}
.s1-clock-card {
  padding: 9px 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  border-left: 4px solid #4ade80;
}
.s1-clock-card.curfew {
  border-left-color: #ef4444;
  background: rgba(34, 14, 18, 0.92);
  border-color: rgba(248, 113, 113, 0.55);
}
.s1-clock-card.freeze {
  border-left-color: #f59e0b;
  background: rgba(36, 20, 12, 0.92);
  border-color: rgba(251, 191, 36, 0.55);
}
.s1-clock-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
}
.s1-day-label {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #94a3b8;
}
.s1-clock-time {
  font-size: 24px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.s1-phase-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.s1-zone-name {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #cbd5e1;
}
.s1-phase-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #7dd3fc;
  white-space: nowrap;
}
.s1-phase-pill.curfew {
  background: rgba(239, 68, 68, 0.25);
  border-color: #f87171;
  color: #fecaca;
}
.s1-phase-pill.freeze {
  background: rgba(245, 158, 11, 0.24);
  border-color: #fbbf24;
  color: #fef08a;
}
.s1-rank-card {
  padding: 8px 13px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.s1-rank-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.s1-rank-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #e2e8f0;
}
.s1-rank-xp {
  font-size: 11.5px;
  font-weight: 800;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.s1-xp-track {
  height: 7px;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.22);
  overflow: hidden;
}
.s1-xp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #22c55e, #a855f7);
  transform-origin: left center;
  transform: scaleX(0);
}

/* ---- Top-Right Money, Objective & Police ---- */
.s1-top-right {
  position: absolute;
  top: 18px;
  right: 22px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: 370px;
}
.s1-money-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}
.s1-money-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  border-radius: 10px;
  background: rgba(15, 22, 28, 0.9);
  border: 1.5px solid rgba(148, 163, 184, 0.3);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
}
.s1-money-pill.cash {
  border-color: rgba(74, 222, 128, 0.55);
}
.s1-money-pill.bank {
  border-color: rgba(56, 189, 248, 0.55);
}
.s1-money-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 22px;
  border-radius: 5px;
  font-size: 13px;
  font-weight: 900;
}
.s1-money-pill.cash .s1-money-icon {
  background: #166534;
  border: 1px solid #4ade80;
  color: #bbf7d0;
}
.s1-money-pill.bank .s1-money-icon {
  background: #075985;
  border: 1px solid #38bdf8;
  color: #e0f2fe;
}
.s1-money-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.05;
}
.s1-money-lbl {
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #94a3b8;
}
.s1-money-val {
  font-size: 20px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}
.s1-money-pill.cash .s1-money-val {
  color: #4ade80;
}
.s1-money-pill.bank .s1-money-val {
  color: #38bdf8;
}
.s1-objective-card {
  padding: 9px 13px;
  width: 340px;
  border-right: 4px solid #38bdf8;
}
.s1-obj-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 3px;
}
.s1-obj-kicker {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #7dd3fc;
}
.s1-compass-pill {
  display: none;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(34, 197, 94, 0.2);
  border: 1px solid rgba(74, 222, 128, 0.5);
  color: #86efac;
  font-size: 11px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}
.s1-compass-pill.visible {
  display: inline-block;
}
.s1-obj-text {
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1.3;
  color: #f1f5f9;
}
.s1-police-card {
  display: none;
  padding: 9px 14px;
  width: 340px;
  border-radius: 10px;
  background: rgba(42, 10, 14, 0.94);
  border: 2px solid #ef4444;
  box-shadow: 0 0 20px rgba(239, 68, 68, 0.35);
}
.s1-police-card.visible {
  display: block;
}
.s1-police-card.suspicious {
  background: rgba(42, 26, 8, 0.94);
  border-color: #f59e0b;
  box-shadow: 0 0 18px rgba(245, 158, 11, 0.3);
}
.s1-police-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 5px;
}
.s1-police-title {
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #fecaca;
}
.s1-police-card.suspicious .s1-police-title {
  color: #fde68a;
}
.s1-police-timer {
  font-size: 12px;
  font-weight: 900;
  color: #93c5fd;
  font-variant-numeric: tabular-nums;
}
.s1-police-track {
  height: 7px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.9);
  overflow: hidden;
}
.s1-police-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #ef4444, #3b82f6);
  transform-origin: left center;
}

/* ---- Toast Notification ---- */
.s1-toast {
  position: absolute;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  max-width: 540px;
  padding: 9px 18px;
  border-radius: 999px;
  background: rgba(15, 23, 34, 0.94);
  border: 2px solid #4ade80;
  color: #f0fdf4;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.3px;
  text-align: center;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55);
  z-index: 25;
}
.s1-toast.visible {
  display: block;
}
.s1-toast.warn {
  border-color: #f59e0b;
  color: #fef3c7;
  background: rgba(38, 22, 8, 0.95);
}
.s1-toast.danger {
  border-color: #ef4444;
  color: #fee2e2;
  background: rgba(42, 10, 14, 0.96);
}

/* ---- Center Reticle, Interact Prompt, Body Search & Stance ---- */
.s1-reticle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  margin-top: -4px;
  border-radius: 50%;
  background: #ffffff;
  border: 1.5px solid rgba(15, 23, 42, 0.9);
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.8);
}
.s1-reticle.active {
  width: 11px;
  height: 11px;
  margin-left: -5.5px;
  margin-top: -5.5px;
  background: #4ade80;
  border-color: #052e16;
}
.s1-prompt-box {
  position: absolute;
  left: 50%;
  top: calc(50% + 26px);
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 240px;
  max-width: 440px;
  padding: 9px 16px;
  border-radius: 10px;
  background: rgba(13, 18, 26, 0.9);
  border: 1.5px solid rgba(74, 222, 128, 0.65);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
}
.s1-prompt-box.visible {
  display: flex;
}
.s1-prompt-box.blocked {
  border-color: rgba(251, 191, 36, 0.5);
}
.s1-prompt-title {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #94a3b8;
}
.s1-prompt-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
  white-space: nowrap;
}
.s1-prompt-sub {
  font-size: 12px;
  font-weight: 700;
  color: #cbd5e1;
  text-align: center;
}
.s1-prompt-hold-track {
  display: none;
  width: 210px;
  height: 7px;
  margin-top: 2px;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.95);
  overflow: hidden;
}
.s1-prompt-hold-track.visible {
  display: block;
}
.s1-prompt-hold-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #4ade80, #38bdf8);
  transform-origin: left center;
  transform: scaleX(0);
}

/* Faithful 07-police-search.jpg horizontal bar */
.s1-body-search {
  position: absolute;
  left: 50%;
  bottom: 146px;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 400px;
}
.s1-body-search.visible {
  display: flex;
}
.s1-body-search-label {
  font-size: 17px;
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9);
  letter-spacing: 0.3px;
}
.s1-body-search-track {
  width: 100%;
  height: 10px;
  background: rgba(255, 255, 255, 0.28);
  border-radius: 2px;
  overflow: hidden;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.6);
}
.s1-body-search-fill {
  height: 100%;
  width: 100%;
  background: #ffffff;
  transform-origin: left center;
  transform: scaleX(0);
}

.s1-stance-badge {
  position: absolute;
  left: 50%;
  bottom: 118px;
  transform: translateX(-50%);
  display: none;
  padding: 4px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 34, 0.88);
  border: 1.5px solid #f97316;
  color: #fed7aa;
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
}
.s1-stance-badge.visible {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.s1-stance-badge.crouch {
  border-color: #38bdf8;
  color: #bae6fd;
}

.s1-lock-prompt {
  position: absolute;
  left: 50%;
  top: 66px;
  transform: translateX(-50%);
  display: none;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 34, 0.88);
  border: 1.5px solid rgba(148, 163, 184, 0.45);
  color: #e2e8f0;
  font-family: inherit;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.5px;
  cursor: pointer;
  pointer-events: auto;
}
.s1-lock-prompt.visible {
  display: block;
}
.s1-lock-prompt:hover {
  border-color: #4ade80;
  color: #ffffff;
}

/* ---- Bottom 8-Slot Translucent Hotbar (08-hotbar-hud.jpg style) ---- */
.s1-bottom-dock {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.s1-hotbar-row {
  display: flex;
  align-items: center;
  gap: 7px;
  pointer-events: auto;
}
.s1-hotbar-bumper {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
}
.s1-slot {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: 9px;
  background: rgba(18, 24, 32, 0.82);
  border: 2px solid rgba(255, 255, 255, 0.16);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4px;
  cursor: pointer;
  color: #f8fafc;
  font-family: inherit;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
}
.s1-slot:hover {
  border-color: rgba(255, 255, 255, 0.45);
}
.s1-slot.selected {
  background: rgba(26, 42, 60, 0.92);
  border-color: #4bb2e8;
  box-shadow: 0 0 0 2px rgba(75, 178, 232, 0.35), 0 6px 16px rgba(0, 0, 0, 0.55);
}
.s1-slot-star {
  position: absolute;
  top: 3px;
  left: 5px;
  font-size: 10px;
  line-height: 1;
  display: none;
}
.s1-slot-star.visible {
  display: block;
}
.s1-slot-icon {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 900;
  margin-top: 9px;
  margin-bottom: 3px;
}
.s1-slot-label {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.15px;
  color: #e2e8f0;
  max-width: 58px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  line-height: 1.15;
}
.s1-slot-qty {
  position: absolute;
  top: 2px;
  right: 5px;
  font-size: 10px;
  font-weight: 900;
  line-height: 1;
  color: #fbbf24;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95);
  font-variant-numeric: tabular-nums;
}
.s1-hotbar-divider {
  width: 2px;
  height: 48px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 2px;
}
.s1-phone-tile {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: 9px;
  background: rgba(20, 28, 38, 0.86);
  border: 2px solid rgba(75, 178, 232, 0.5);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
  color: #f8fafc;
  font-family: inherit;
}
.s1-phone-tile:hover {
  border-color: #7dd3fc;
  background: rgba(28, 42, 58, 0.94);
}
.s1-phone-tile-icon {
  font-size: 21px;
  line-height: 1;
}
.s1-phone-tile-lbl {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #bae6fd;
}
.s1-unread-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 21px;
  height: 21px;
  padding: 0 5px;
  border-radius: 999px;
  background: #ef4444;
  border: 2px solid #0f172a;
  color: #ffffff;
  font-size: 11px;
  font-weight: 900;
  display: none;
  align-items: center;
  justify-content: center;
}
.s1-unread-badge.visible {
  display: inline-flex;
}
.s1-legend-strip {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  padding: 4px 14px;
  border-radius: 999px;
  background: rgba(12, 17, 24, 0.82);
  border: 1px solid rgba(148, 163, 184, 0.22);
  font-size: 11.5px;
  font-weight: 800;
  color: #cbd5e1;
}
.s1-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

/* ---- Generic Overlay Backdrop ---- */
.s1-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(8, 12, 18, 0.66);
  pointer-events: auto;
  z-index: 12;
}
.s1-overlay.visible {
  display: flex;
}
.s1-overlay.clear-bg {
  background: transparent;
}
.s1-overlay.title-bg {
  background: linear-gradient(
    90deg,
    rgba(10, 14, 22, 0.94) 0%,
    rgba(12, 17, 26, 0.82) 42%,
    rgba(12, 17, 26, 0.22) 72%,
    rgba(10, 14, 22, 0.05) 100%
  );
  justify-content: flex-start;
  align-items: stretch;
}
.s1-overlay.pause-bg {
  background: rgba(9, 13, 20, 0.86);
  justify-content: flex-start;
  align-items: stretch;
}

/* ---- Smartphone Overlay (04-smartphone-messages.jpg inspired) ---- */
.s1-phone-shell {
  width: 720px;
  height: 624px;
  border-radius: 30px;
  background: #241d19;
  border: 4px solid #3c3029;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.78);
  padding: 18px 20px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.s1-phone-speaker-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.s1-phone-camera {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #14100e;
  border: 1px solid #493b33;
}
.s1-phone-speaker {
  width: 68px;
  height: 6px;
  border-radius: 4px;
  background: #14100e;
  border: 1px solid #493b33;
}
.s1-phone-screen {
  width: 100%;
  flex: 1;
  min-height: 0;
  border-radius: 14px;
  background: #f1f5f9;
  color: #0f172a;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 2px solid #16110e;
}
.s1-phone-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  background: #1e293b;
  color: #f8fafc;
  font-size: 12px;
  font-weight: 800;
}
.s1-phone-status-money {
  display: flex;
  align-items: center;
  gap: 12px;
}
.s1-phone-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.s1-phone-tabs {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  background: #e2e8f0;
  border-top: 1.5px solid #cbd5e1;
}
.s1-phone-tab {
  position: relative;
  border: none;
  background: transparent;
  padding: 9px 6px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 900;
  color: #475569;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.s1-phone-tab:hover {
  background: #d6dfe9;
  color: #0f172a;
}
.s1-phone-tab.active {
  background: #ffffff;
  color: #0284c7;
  box-shadow: inset 0 3px 0 #0284c7;
}
.s1-phone-home-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px;
}
.s1-phone-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 800;
  color: #cbbcb2;
}
.s1-phone-home-btn {
  width: 72px;
  height: 24px;
  border-radius: 7px;
  background: #332924;
  border: 2px solid #4e3f37;
  color: #d6c5ba;
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.8px;
  cursor: pointer;
}
.s1-phone-home-btn:hover {
  border-color: #94a3b8;
  color: #ffffff;
}

/* Phone Messages Split View */
.s1-msg-sidebar {
  width: 204px;
  background: #e5e7eb;
  border-right: 1.5px solid #cbd5e1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.s1-thread-btn {
  border: none;
  border-bottom: 1px solid #d1d5db;
  background: transparent;
  padding: 10px 10px;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: inherit;
  color: #0f172a;
}
.s1-thread-btn:hover {
  background: #dbeafe;
}
.s1-thread-btn.selected {
  background: #ffffff;
  box-shadow: inset 4px 0 0 #0284c7;
}
.s1-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 900;
  color: #ffffff;
  border: 2px solid rgba(15, 23, 42, 0.2);
}
.s1-thread-meta {
  min-width: 0;
  flex: 1;
}
.s1-thread-name {
  font-size: 13px;
  font-weight: 900;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.s1-thread-sub {
  font-size: 11px;
  font-weight: 700;
  color: #475569;
}
.s1-thread-sub.deal {
  color: #16a34a;
  font-weight: 900;
}
.s1-msg-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #f3f4f6;
}
.s1-chat-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 14px;
  background: #e2e8f0;
  border-bottom: 1px solid #cbd5e1;
}
.s1-chat-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.s1-chat-contact {
  font-size: 15px;
  font-weight: 900;
  color: #0f172a;
}
.s1-chat-sub {
  font-size: 11.5px;
  font-weight: 700;
  color: #475569;
}
.s1-chat-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.s1-bubble {
  max-width: 86%;
  padding: 9px 13px;
  border-radius: 14px;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.38;
  color: #111827;
  background: #dde1e7;
  align-self: flex-start;
  border-bottom-left-radius: 4px;
}
.s1-bubble.outgoing {
  align-self: flex-end;
  background: #38bdf8;
  color: #ffffff;
  border-bottom-left-radius: 14px;
  border-bottom-right-radius: 4px;
}
.s1-bubble-time {
  margin-top: 3px;
  font-size: 10px;
  font-weight: 700;
  opacity: 0.68;
}
.s1-money-hl {
  color: #16a34a;
  font-weight: 900;
}
.s1-chat-actions {
  padding: 10px 14px 12px;
  background: #e9edf2;
  border-top: 1px solid #cbd5e1;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.s1-counter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  font-size: 12px;
  font-weight: 800;
  color: #1e293b;
}
.s1-stepper-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.s1-mini-btn {
  border: 1px solid #94a3b8;
  background: #f1f5f9;
  color: #0f172a;
  border-radius: 5px;
  padding: 2px 8px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
}
.s1-mini-btn:hover {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
}
.s1-pill-row {
  display: flex;
  gap: 7px;
}
.s1-sms-pill {
  flex: 1;
  border: 2px solid transparent;
  border-radius: 10px;
  padding: 9px 10px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 900;
  color: #ffffff;
  background: #4bb2e8;
  cursor: pointer;
  text-align: center;
}
.s1-sms-pill.counter {
  background: #0284c7;
}
.s1-sms-pill.decline {
  background: #ef4444;
}
.s1-sms-pill.focused {
  border-color: #0f172a;
  box-shadow: 0 0 0 2px #facc15;
}
.s1-supplier-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}
.s1-seed-card {
  padding: 8px 10px;
  border-radius: 9px;
  background: #ffffff;
  border: 2px solid #cbd5e1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  color: #0f172a;
}
.s1-seed-card.focused {
  border-color: #0284c7;
  background: #f0f9ff;
}
.s1-seed-card.locked {
  opacity: 0.55;
}

/* Phone Products / Map / Empire Panels */
.s1-phone-page {
  flex: 1;
  padding: 12px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #f1f5f9;
}
.s1-product-row {
  padding: 10px 12px;
  border-radius: 10px;
  background: #ffffff;
  border: 2px solid #cbd5e1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.s1-product-row.selected {
  border-color: #0284c7;
  background: #f0f9ff;
}
.s1-badge-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 4px;
}
.s1-effect-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  background: #0f172a;
  color: #ffffff;
}
.s1-list-toggle {
  border: none;
  border-radius: 8px;
  padding: 6px 11px;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 900;
  cursor: pointer;
  color: #ffffff;
  background: #64748b;
}
.s1-list-toggle.listed {
  background: #16a34a;
}

/* Phone 2D Hyland Point Map */
.s1-map-wrap {
  display: flex;
  gap: 12px;
  height: 100%;
  align-items: stretch;
}
.s1-map-canvas {
  position: relative;
  width: 410px;
  height: 410px;
  flex-shrink: 0;
  border-radius: 12px;
  background: #1a2433;
  border: 2px solid #334155;
  overflow: hidden;
}
.s1-map-road {
  position: absolute;
  background: #334155;
}
.s1-map-bldg {
  position: absolute;
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #ffffff;
  text-align: center;
  padding: 2px;
  border: 1.5px solid rgba(255, 255, 255, 0.25);
}
.s1-map-pin {
  position: absolute;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  border: 2px solid #ffffff;
}
.s1-map-player {
  position: absolute;
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4ade80;
  font-size: 15px;
  font-weight: 900;
  text-shadow: 0 0 6px #000000;
}
.s1-map-legend {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 12px;
  font-weight: 700;
  color: #1e293b;
}
.s1-map-legend-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 8px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
}
.s1-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

/* ---- Street Dealing Dialogue (03-dealing-dialogue.jpg inspired) ---- */
.s1-dialogue-wrap {
  position: absolute;
  left: 50%;
  bottom: 126px;
  transform: translateX(-50%);
  width: 480px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.s1-dialogue-speaker {
  padding: 4px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 34, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.4);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #bae6fd;
}
.s1-dialogue-line {
  font-size: 20px;
  font-weight: 800;
  color: #ffffff;
  text-align: center;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
  padding: 0 12px;
}
.s1-dialogue-options {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.s1-dialogue-opt {
  width: 100%;
  border: 1.5px solid rgba(255, 255, 255, 0.22);
  border-radius: 7px;
  padding: 11px 16px;
  background: rgba(12, 16, 22, 0.8);
  color: #f8fafc;
  font-family: inherit;
  font-size: 15px;
  font-weight: 800;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
}
.s1-dialogue-opt:hover,
.s1-dialogue-opt.selected {
  background: rgba(24, 48, 72, 0.94);
  border-color: #4bb2e8;
  box-shadow: 0 0 0 2px rgba(75, 178, 232, 0.35);
}
.s1-dialogue-idx {
  color: #7dd3fc;
  font-weight: 900;
}

/* ---- Station Modals (Shop / Mixing / Packaging / ATM) ---- */
.s1-modal {
  width: 780px;
  max-height: 610px;
  border-radius: 14px;
  background: #111827;
  border: 2px solid #334155;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.75);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.s1-modal.narrow {
  width: 520px;
}
.s1-modal-header {
  padding: 14px 20px;
  background: #1e293b;
  border-bottom: 1.5px solid #334155;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.s1-modal-title {
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #ffffff;
}
.s1-modal-sub {
  font-size: 12.5px;
  font-weight: 700;
  color: #94a3b8;
}
.s1-close-btn {
  border: 1.5px solid #475569;
  border-radius: 7px;
  background: #0f172a;
  color: #e2e8f0;
  padding: 6px 12px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
}
.s1-close-btn:hover {
  border-color: #f87171;
  color: #ffffff;
}
.s1-modal-body {
  padding: 16px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.s1-modal-footer {
  padding: 11px 20px;
  background: #0f172a;
  border-top: 1px solid #1e293b;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  font-weight: 800;
  color: #94a3b8;
}
.s1-primary-btn {
  border: 2px solid #4ade80;
  border-radius: 8px;
  background: #15803d;
  color: #ffffff;
  padding: 10px 20px;
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  cursor: pointer;
}
.s1-primary-btn:hover {
  background: #16a34a;
}
.s1-primary-btn.blue {
  border-color: #38bdf8;
  background: #0284c7;
}
.s1-primary-btn.blue:hover {
  background: #0ea5e9;
}
.s1-list-row {
  width: 100%;
  border: 1.5px solid #334155;
  border-radius: 9px;
  background: #1e293b;
  color: #f8fafc;
  padding: 10px 14px;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.s1-list-row:hover {
  border-color: #64748b;
}
.s1-list-row.selected {
  border-color: #4bb2e8;
  background: #172d44;
  box-shadow: 0 0 0 2px rgba(75, 178, 232, 0.28);
}
.s1-list-row.locked {
  opacity: 0.55;
}
.s1-mix-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.s1-mix-col {
  padding: 11px;
  border-radius: 10px;
  background: #0f172a;
  border: 2px solid #1e293b;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-height: 210px;
}
.s1-mix-col.active-col {
  border-color: #a855f7;
}
.s1-mix-preview {
  padding: 13px 16px;
  border-radius: 10px;
  background: #172033;
  border: 2px solid #22c55e;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

/* ---- Title & Pause & Day Summary Overlays ---- */
.s1-title-panel {
  width: 460px;
  padding: 52px 46px 40px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.s1-kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #4ade80;
}
.s1-title-h1 {
  margin: 6px 0 10px;
  font-size: 56px;
  font-weight: 900;
  letter-spacing: 1px;
  line-height: 0.96;
  color: #ffffff;
  text-shadow: 0 4px 20px rgba(168, 85, 247, 0.4);
}
.s1-title-desc {
  margin: 0 0 26px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.45;
  color: #cbd5e1;
}
.s1-menu-btn-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.s1-menu-btn {
  width: 100%;
  border: 2px solid #334155;
  border-radius: 10px;
  background: rgba(20, 28, 40, 0.92);
  color: #f8fafc;
  padding: 14px 20px;
  font-family: inherit;
  font-size: 17px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  text-align: left;
  cursor: pointer;
}
.s1-menu-btn:hover,
.s1-menu-btn.selected {
  background: #14532d;
  border-color: #4ade80;
  color: #ffffff;
  box-shadow: 0 0 0 2px rgba(74, 222, 128, 0.3);
}
.s1-pause-shell {
  width: 100%;
  height: 100%;
  padding: 44px 48px;
  display: flex;
  gap: 32px;
  align-items: stretch;
}
.s1-pause-left {
  width: 310px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.s1-pause-guides {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  align-content: center;
}
.s1-guide-card {
  padding: 20px 22px;
  border-radius: 12px;
  background: rgba(17, 24, 39, 0.95);
  border: 1.5px solid #334155;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.s1-guide-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #4ade80;
  padding-bottom: 6px;
  border-bottom: 1px solid #334155;
}
.s1-ctrl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  font-weight: 700;
  color: #e2e8f0;
}
.s1-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.s1-tip-title {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  margin-bottom: 2px;
}
.s1-tip-body {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.4;
  color: #cbd5e1;
}
.s1-summary-card {
  width: 660px;
  border-radius: 16px;
  background: #111827;
  border: 2px solid #4ade80;
  padding: 28px 32px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.s1-summary-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.s1-stat-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: #1e293b;
  border: 1px solid #334155;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.s1-stat-val {
  font-size: 24px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.s1-stat-val.green {
  color: #4ade80;
}
.s1-stat-val.amber {
  color: #fbbf24;
}
.s1-stat-lbl {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #94a3b8;
}
`;

function createKeycap(doc: Document, text: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "s1-keycap inline" : "s1-keycap";
  el.textContent = text;
  return el;
}

function getItemGlyph(item: InventoryItem): string {
  switch (item.category) {
    case "tool":
      return item.id.includes("water") ? "💧" : "✂";
    case "soil":
      return "▒";
    case "seed":
      return "●";
    case "ingredient":
      return "⚗";
    case "packaging":
      return item.packageType === "jar" ? "⬡" : "▢";
    case "bud":
      return "♣";
    case "packaged":
      return item.packageType === "jar" ? "⬢" : "▣";
    case "skateboard":
      return "🛹";
  }
}

function getStrainStarColor(
  item: InventoryItem,
  strains: readonly StrainDefinition[],
): string | null {
  if (item.category !== "bud" && item.category !== "packaged") {
    return null;
  }
  let strain: StrainDefinition | null = null;
  if (item.strainId) {
    for (let i = 0; i < strains.length; i += 1) {
      const candidate = strains[i];
      if (candidate && candidate.id === item.strainId) {
        strain = candidate;
        break;
      }
    }
  }
  if (!strain) {
    return "#38bdf8";
  }
  if (strain.effects.length >= 3) {
    return "#facc15";
  }
  if (strain.effects.length === 2) {
    return "#c084fc";
  }
  return "#38bdf8";
}

function appendMoneyHighlightedText(doc: Document, container: HTMLElement, text: string): void {
  const regex = /(\$\d+)/g;
  let lastIndex = 0;
  let match = regex.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      const span = doc.createElement("span");
      span.textContent = text.slice(lastIndex, match.index);
      container.appendChild(span);
    }
    const hl = doc.createElement("span");
    hl.className = "s1-money-hl";
    hl.textContent = match[0];
    container.appendChild(hl);
    lastIndex = match.index + match[0].length;
    match = regex.exec(text);
  }
  if (lastIndex < text.length) {
    const tail = doc.createElement("span");
    tail.textContent = text.slice(lastIndex);
    container.appendChild(tail);
  }
}

const COMPASS_ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"] as const;

function formatCompassArrow(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  targetX: number,
  targetZ: number,
): string {
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  const dist = Math.round(Math.hypot(dx, dz));
  const worldAngle = Math.atan2(dx, dz);
  const rel = Math.atan2(Math.sin(worldAngle - playerYaw), Math.cos(worldAngle - playerYaw));
  const octant = Math.round((rel / (Math.PI * 2)) * 8 + 8) % 8;
  return `${COMPASS_ARROWS[octant] ?? "↑"} ${String(dist)}m`;
}

function worldToMapPct(val: number, invert = false): number {
  const norm = (val + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2);
  const clamped = Math.max(0.03, Math.min(0.97, norm));
  return (invert ? 1 - clamped : clamped) * 100;
}

function getThreadDisplayName(
  threadId: string,
  customers: readonly CustomerState[],
): { readonly name: string; readonly subtitle: string; readonly color: string } {
  if (threadId === "albert") {
    return { name: "Albert Hoover", subtitle: "Seed Supplier • Alley Drops", color: "#15803d" };
  }
  if (threadId === "uncle-nelson") {
    return { name: "Uncle Nelson", subtitle: "Mentor • Empire Tips", color: "#b45309" };
  }
  for (let i = 0; i < customers.length; i += 1) {
    const cust = customers[i];
    if (cust && cust.id === threadId) {
      const fav = formatEffectBadge(cust.favoriteEffect);
      return {
        name: cust.name,
        subtitle: `Trust ${String(cust.relationship)}% • Likes ${fav.label}`,
        color: cust.appearance.shirtHex,
      };
    }
  }
  return { name: threadId, subtitle: "Hyland Point Local", color: "#475569" };
}

interface SlotDom {
  readonly btn: HTMLButtonElement;
  readonly starEl: HTMLSpanElement;
  readonly iconEl: HTMLDivElement;
  readonly labelEl: HTMLDivElement;
  readonly qtyEl: HTMLSpanElement;
}

export class ScheduleOneHud {
  private readonly actions: HudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;
  private disposed = false;

  // Root layers
  private readonly vignetteEl: HTMLDivElement | null = null;
  private readonly gameplayLayer: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  // Top-Left
  private readonly clockCardEl: HTMLDivElement | null = null;
  private readonly dayLabelEl: HTMLDivElement | null = null;
  private readonly clockTimeEl: HTMLDivElement | null = null;
  private readonly zoneNameEl: HTMLDivElement | null = null;
  private readonly phasePillEl: HTMLSpanElement | null = null;
  private readonly rankTitleEl: HTMLDivElement | null = null;
  private readonly rankXpEl: HTMLDivElement | null = null;
  private readonly xpFillEl: HTMLDivElement | null = null;

  // Top-Right
  private readonly cashValEl: HTMLDivElement | null = null;
  private readonly bankValEl: HTMLDivElement | null = null;
  private readonly compassEl: HTMLSpanElement | null = null;
  private readonly objectiveTextEl: HTMLDivElement | null = null;
  private readonly policeCardEl: HTMLDivElement | null = null;
  private readonly policeTitleEl: HTMLDivElement | null = null;
  private readonly policeTimerEl: HTMLDivElement | null = null;
  private readonly policeFillEl: HTMLDivElement | null = null;

  // Center
  private readonly reticleEl: HTMLDivElement | null = null;
  private readonly promptBoxEl: HTMLDivElement | null = null;
  private readonly promptTitleEl: HTMLDivElement | null = null;
  private readonly promptActionEl: HTMLDivElement | null = null;
  private readonly promptSubEl: HTMLDivElement | null = null;
  private readonly promptHoldTrackEl: HTMLDivElement | null = null;
  private readonly promptHoldFillEl: HTMLDivElement | null = null;
  private readonly bodySearchEl: HTMLDivElement | null = null;
  private readonly bodySearchFillEl: HTMLDivElement | null = null;
  private readonly stanceBadgeEl: HTMLDivElement | null = null;
  private readonly lockPromptBtn: HTMLButtonElement | null = null;

  // Bottom Hotbar
  private readonly bumperLeftEl: HTMLSpanElement | null = null;
  private readonly bumperRightEl: HTMLSpanElement | null = null;
  private readonly slotDoms: SlotDom[] = [];
  private readonly unreadBadgeEl: HTMLSpanElement | null = null;
  private readonly legendStripEl: HTMLDivElement | null = null;

  // Overlays
  private readonly titleOverlay: HTMLDivElement | null = null;
  private readonly titleBtnList: HTMLDivElement | null = null;
  private readonly titleFooterEl: HTMLDivElement | null = null;

  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseCtrlList: HTMLDivElement | null = null;
  private readonly pauseTipList: HTMLDivElement | null = null;

  private readonly summaryOverlay: HTMLDivElement | null = null;
  private readonly summaryCardEl: HTMLDivElement | null = null;

  private readonly phoneOverlay: HTMLDivElement | null = null;
  private readonly phoneClockEl: HTMLSpanElement | null = null;
  private readonly phoneCashEl: HTMLSpanElement | null = null;
  private readonly phoneBankEl: HTMLSpanElement | null = null;
  private readonly phoneBodyEl: HTMLDivElement | null = null;
  private readonly phoneTabButtons: HTMLButtonElement[] = [];
  private readonly phoneHintEl: HTMLDivElement | null = null;

  private readonly stationOverlay: HTMLDivElement | null = null;
  private readonly stationModalEl: HTMLDivElement | null = null;

  private readonly dialogueOverlay: HTMLDivElement | null = null;
  private readonly dialogueWrapEl: HTMLDivElement | null = null;

  // Dirty-check primitive caches (zero per-frame DOM churn / allocations)
  private lastScale = -1;
  private lastMode: GameMode | null = null;
  private lastOverlay: ActiveOverlay | null = null;
  private lastDay = -1;
  private lastClockText = "";
  private lastDayPhase: DayPhase | null = null;
  private lastCurfew: boolean | null = null;
  private lastLateNightFreeze: boolean | null = null;
  private lastZoneName = "";
  private lastRankTitle = "";
  private lastXp = -1;
  private lastNextRankXp: number | null | undefined = undefined;
  private lastCash = -1;
  private lastBank = -1;
  private lastObjective = "";
  private lastCompass = "";
  private lastCompassHasTarget: boolean | null = null;
  private lastCompassTargetX = Number.NaN;
  private lastCompassTargetZ = Number.NaN;
  private lastCompassPxBucket = Number.NaN;
  private lastCompassPzBucket = Number.NaN;
  private lastCompassYawBucket = Number.NaN;
  private lastPoliceWantedLevel = -1;
  private lastPoliceHeatSec = -1;
  private lastVignetteWanted = -1;
  private lastVignetteCurfew: boolean | null = null;
  private lastToastText: string | null = null;
  private lastPromptVisible: boolean | null = null;
  private lastPromptTargetId = "";
  private lastPromptTitle = "";
  private lastPromptActionLabel = "";
  private lastPromptSubLabel = "";
  private lastPromptRequiresHold = false;
  private lastPromptCanAct = false;
  private lastPromptInputMode: InputMode | null = null;
  private lastHoldPct = -1;
  private lastBodySearchPct = -1;
  private lastRidingSkateboard: boolean | null = null;
  private lastCrouching: boolean | null = null;
  private lastStanceSpeedKmh = -1;
  private lastLockVisible: boolean | null = null;
  private hotbarInitialized = false;
  private lastHotbarSelectedSlot = -1;
  private lastHotbarStrainCount = -1;
  private readonly lastHotbarIds: (string | null)[] = new Array<string | null>(HOTBAR_SIZE).fill(
    null,
  );
  private readonly lastHotbarQtys: number[] = new Array<number>(HOTBAR_SIZE).fill(-1);
  private lastHotbarMode: InputMode | null = null;
  private lastUnread = -1;
  private lastTitleSig = "";
  private lastPauseSel = -1;
  private lastPauseMode: InputMode | null = null;
  private lastSummarySig = "";
  private lastPhoneDay = -1;
  private lastPhoneClockText = "";
  private lastPhoneCash = -1;
  private lastPhoneBank = -1;
  private lastPhoneBodySig = "";
  private currentPhoneThreads: readonly string[] = [];
  private currentPhoneActiveThreadId = "albert";
  private lastScrolledPhoneThreadIdx = -1;
  private lastScrolledChatThreadId = "";
  private lastScrolledChatMsgCount = -1;
  private lastScrolledPhoneProductIdx = -1;
  private lastScrolledShopIdx = -1;
  private lastStationOverlay: ActiveOverlay | null = null;
  private lastStationCash = -1;
  private lastStationBank = -1;
  private lastStationRankId = "";
  private lastStationOwnsSkateboard = false;
  private lastStationSweatshopUnlocked = false;
  private lastStationShopIdx = -1;
  private lastStationMixCol = -1;
  private lastStationMixBudIdx = -1;
  private lastStationMixIngIdx = -1;
  private lastStationPackBudIdx = -1;
  private lastStationPackMode = "";
  private lastStationAtmIdx = -1;
  private lastStationStrainCount = -1;
  private lastStationInputMode: InputMode | null = null;
  private readonly lastStationHotbarIds: (string | null)[] = new Array<string | null>(
    HOTBAR_SIZE,
  ).fill(null);
  private readonly lastStationHotbarQtys: number[] = new Array<number>(HOTBAR_SIZE).fill(-1);
  private readonly lastStationBackpackIds: string[] = [];
  private readonly lastStationBackpackQtys: number[] = [];
  private lastDialogueSig = "";

  constructor(container: HTMLElement, actions: HudActions = {}) {
    this.actions = actions;

    if (typeof document === "undefined" || typeof container.appendChild !== "function") {
      this.styleEl = null;
      this.root = null;
      return;
    }

    const doc = container.ownerDocument;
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
    root.className = "s1-hud-root";
    root.dataset["scheduleOneHud"] = "true";
    container.appendChild(root);
    this.root = root;

    // 1. Vignette
    const vignette = doc.createElement("div");
    vignette.className = "s1-vignette";
    root.appendChild(vignette);
    this.vignetteEl = vignette;

    // 2. Gameplay HUD Layer
    const gameplayLayer = doc.createElement("div");
    gameplayLayer.dataset["hudLayer"] = "playing";
    root.appendChild(gameplayLayer);
    this.gameplayLayer = gameplayLayer;

    // Top-Left Status
    const topLeft = doc.createElement("div");
    topLeft.className = "s1-top-left";

    const clockCard = doc.createElement("div");
    clockCard.className = "s1-card s1-clock-card";
    const clockTop = doc.createElement("div");
    clockTop.className = "s1-clock-top";
    const dayLabel = doc.createElement("div");
    dayLabel.className = "s1-day-label";
    dayLabel.dataset["hudField"] = "day";
    const clockTime = doc.createElement("div");
    clockTime.className = "s1-clock-time";
    clockTime.dataset["hudField"] = "clock";
    clockTop.appendChild(dayLabel);
    clockTop.appendChild(clockTime);

    const phaseRow = doc.createElement("div");
    phaseRow.className = "s1-phase-row";
    const zoneName = doc.createElement("div");
    zoneName.className = "s1-zone-name";
    zoneName.dataset["hudField"] = "zone";
    const phasePill = doc.createElement("span");
    phasePill.className = "s1-phase-pill";
    phasePill.dataset["hudField"] = "phase";
    phaseRow.appendChild(zoneName);
    phaseRow.appendChild(phasePill);

    clockCard.appendChild(clockTop);
    clockCard.appendChild(phaseRow);
    topLeft.appendChild(clockCard);

    const rankCard = doc.createElement("div");
    rankCard.className = "s1-card s1-rank-card";
    const rankRow = doc.createElement("div");
    rankRow.className = "s1-rank-row";
    const rankTitle = doc.createElement("div");
    rankTitle.className = "s1-rank-title";
    rankTitle.dataset["hudField"] = "rank";
    const rankXp = doc.createElement("div");
    rankXp.className = "s1-rank-xp";
    rankRow.appendChild(rankTitle);
    rankRow.appendChild(rankXp);
    const xpTrack = doc.createElement("div");
    xpTrack.className = "s1-xp-track";
    const xpFill = doc.createElement("div");
    xpFill.className = "s1-xp-fill";
    xpTrack.appendChild(xpFill);
    rankCard.appendChild(rankRow);
    rankCard.appendChild(xpTrack);
    topLeft.appendChild(rankCard);
    gameplayLayer.appendChild(topLeft);

    this.clockCardEl = clockCard;
    this.dayLabelEl = dayLabel;
    this.clockTimeEl = clockTime;
    this.zoneNameEl = zoneName;
    this.phasePillEl = phasePill;
    this.rankTitleEl = rankTitle;
    this.rankXpEl = rankXp;
    this.xpFillEl = xpFill;

    // Top-Right Money, Objective & Police Alert
    const topRight = doc.createElement("div");
    topRight.className = "s1-top-right";

    const moneyRow = doc.createElement("div");
    moneyRow.className = "s1-money-row";

    const makeMoneyPill = (
      kind: "cash" | "bank",
      iconText: string,
      labelText: string,
    ): HTMLDivElement => {
      const pill = doc.createElement("div");
      pill.className = `s1-money-pill ${kind}`;
      const icon = doc.createElement("div");
      icon.className = "s1-money-icon";
      icon.textContent = iconText;
      const meta = doc.createElement("div");
      meta.className = "s1-money-meta";
      const lbl = doc.createElement("div");
      lbl.className = "s1-money-lbl";
      lbl.textContent = labelText;
      const val = doc.createElement("div");
      val.className = "s1-money-val";
      val.dataset["hudField"] = kind;
      meta.appendChild(lbl);
      meta.appendChild(val);
      pill.appendChild(icon);
      pill.appendChild(meta);
      moneyRow.appendChild(pill);
      return val;
    };
    this.cashValEl = makeMoneyPill("cash", "$", "CASH");
    this.bankValEl = makeMoneyPill("bank", "▭", "BANK");
    topRight.appendChild(moneyRow);

    const objCard = doc.createElement("div");
    objCard.className = "s1-card s1-objective-card";
    const objHeader = doc.createElement("div");
    objHeader.className = "s1-obj-header";
    const objKicker = doc.createElement("span");
    objKicker.className = "s1-obj-kicker";
    objKicker.textContent = "ACTIVE OBJECTIVE";
    const compassEl = doc.createElement("span");
    compassEl.className = "s1-compass-pill";
    compassEl.dataset["hudField"] = "compass";
    objHeader.appendChild(objKicker);
    objHeader.appendChild(compassEl);
    const objectiveTextEl = doc.createElement("div");
    objectiveTextEl.className = "s1-obj-text";
    objectiveTextEl.dataset["hudField"] = "objective";
    objCard.appendChild(objHeader);
    objCard.appendChild(objectiveTextEl);
    topRight.appendChild(objCard);
    this.compassEl = compassEl;
    this.objectiveTextEl = objectiveTextEl;

    const policeCard = doc.createElement("div");
    policeCard.className = "s1-police-card";
    policeCard.dataset["hudField"] = "police-alert";
    const policeHeader = doc.createElement("div");
    policeHeader.className = "s1-police-header";
    const policeTitle = doc.createElement("div");
    policeTitle.className = "s1-police-title";
    const policeTimer = doc.createElement("div");
    policeTimer.className = "s1-police-timer";
    policeHeader.appendChild(policeTitle);
    policeHeader.appendChild(policeTimer);
    const policeTrack = doc.createElement("div");
    policeTrack.className = "s1-police-track";
    const policeFill = doc.createElement("div");
    policeFill.className = "s1-police-fill";
    policeTrack.appendChild(policeFill);
    policeCard.appendChild(policeHeader);
    policeCard.appendChild(policeTrack);
    topRight.appendChild(policeCard);
    gameplayLayer.appendChild(topRight);

    this.policeCardEl = policeCard;
    this.policeTitleEl = policeTitle;
    this.policeTimerEl = policeTimer;
    this.policeFillEl = policeFill;

    // Top-Center Toast (on root so it shows over overlays too!)
    const toastEl = doc.createElement("div");
    toastEl.className = "s1-toast";
    toastEl.dataset["hudField"] = "toast";
    root.appendChild(toastEl);
    this.toastEl = toastEl;

    // Center Reticle, Prompt, Body Search, Stance & Pointer-Lock
    const reticleEl = doc.createElement("div");
    reticleEl.className = "s1-reticle";
    gameplayLayer.appendChild(reticleEl);
    this.reticleEl = reticleEl;

    const promptBox = doc.createElement("div");
    promptBox.className = "s1-prompt-box";
    promptBox.dataset["hudField"] = "prompt";
    const promptTitle = doc.createElement("div");
    promptTitle.className = "s1-prompt-title";
    const promptAction = doc.createElement("div");
    promptAction.className = "s1-prompt-action";
    const promptSub = doc.createElement("div");
    promptSub.className = "s1-prompt-sub";
    const promptHoldTrack = doc.createElement("div");
    promptHoldTrack.className = "s1-prompt-hold-track";
    const promptHoldFill = doc.createElement("div");
    promptHoldFill.className = "s1-prompt-hold-fill";
    promptHoldTrack.appendChild(promptHoldFill);
    promptBox.appendChild(promptTitle);
    promptBox.appendChild(promptAction);
    promptBox.appendChild(promptSub);
    promptBox.appendChild(promptHoldTrack);
    gameplayLayer.appendChild(promptBox);

    this.promptBoxEl = promptBox;
    this.promptTitleEl = promptTitle;
    this.promptActionEl = promptAction;
    this.promptSubEl = promptSub;
    this.promptHoldTrackEl = promptHoldTrack;
    this.promptHoldFillEl = promptHoldFill;

    const bodySearchEl = doc.createElement("div");
    bodySearchEl.className = "s1-body-search";
    bodySearchEl.dataset["hudField"] = "body-search";
    const bodySearchLbl = doc.createElement("div");
    bodySearchLbl.className = "s1-body-search-label";
    bodySearchLbl.textContent = "Body search in progress...";
    const bodySearchTrack = doc.createElement("div");
    bodySearchTrack.className = "s1-body-search-track";
    const bodySearchFill = doc.createElement("div");
    bodySearchFill.className = "s1-body-search-fill";
    bodySearchTrack.appendChild(bodySearchFill);
    bodySearchEl.appendChild(bodySearchLbl);
    bodySearchEl.appendChild(bodySearchTrack);
    gameplayLayer.appendChild(bodySearchEl);
    this.bodySearchEl = bodySearchEl;
    this.bodySearchFillEl = bodySearchFill;

    const stanceBadgeEl = doc.createElement("div");
    stanceBadgeEl.className = "s1-stance-badge";
    stanceBadgeEl.dataset["hudField"] = "stance";
    gameplayLayer.appendChild(stanceBadgeEl);
    this.stanceBadgeEl = stanceBadgeEl;

    const lockPromptBtn = doc.createElement("button");
    lockPromptBtn.type = "button";
    lockPromptBtn.tabIndex = -1;
    lockPromptBtn.className = "s1-lock-prompt";
    lockPromptBtn.dataset["hudField"] = "pointer-lock-prompt";
    lockPromptBtn.textContent = "Click canvas to look around • Q Phone • Esc Pause";
    lockPromptBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onRequestPointerLock?.();
    });
    gameplayLayer.appendChild(lockPromptBtn);
    this.lockPromptBtn = lockPromptBtn;

    // Bottom 8-Slot Hotbar + Phone Tile + Legend
    const bottomDock = doc.createElement("div");
    bottomDock.className = "s1-bottom-dock";
    const hotbarRow = doc.createElement("div");
    hotbarRow.className = "s1-hotbar-row";
    hotbarRow.dataset["hudField"] = "hotbar";

    const bumperLeft = doc.createElement("span");
    bumperLeft.className = "s1-hotbar-bumper";
    hotbarRow.appendChild(bumperLeft);
    this.bumperLeftEl = bumperLeft;

    for (let i = 0; i < HOTBAR_SIZE; i += 1) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "s1-slot";
      btn.dataset["hotbarSlot"] = String(i);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectHotbarSlot?.(i);
      });

      const starEl = doc.createElement("span");
      starEl.className = "s1-slot-star";
      starEl.textContent = "★";
      const iconEl = doc.createElement("div");
      iconEl.className = "s1-slot-icon";
      const labelEl = doc.createElement("div");
      labelEl.className = "s1-slot-label";
      const qtyEl = doc.createElement("span");
      qtyEl.className = "s1-slot-qty";

      btn.appendChild(starEl);
      btn.appendChild(iconEl);
      btn.appendChild(labelEl);
      btn.appendChild(qtyEl);
      hotbarRow.appendChild(btn);
      this.slotDoms.push({ btn, starEl, iconEl, labelEl, qtyEl });
    }

    const bumperRight = doc.createElement("span");
    bumperRight.className = "s1-hotbar-bumper";
    hotbarRow.appendChild(bumperRight);
    this.bumperRightEl = bumperRight;

    const divider = doc.createElement("div");
    divider.className = "s1-hotbar-divider";
    hotbarRow.appendChild(divider);

    const phoneTile = doc.createElement("button");
    phoneTile.type = "button";
    phoneTile.tabIndex = -1;
    phoneTile.className = "s1-phone-tile";
    phoneTile.dataset["hudAction"] = "open-phone";
    phoneTile.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onOpenOverlay?.("phone");
    });
    const phoneIcon = doc.createElement("div");
    phoneIcon.className = "s1-phone-tile-icon";
    phoneIcon.textContent = "📱";
    const phoneLbl = doc.createElement("div");
    phoneLbl.className = "s1-phone-tile-lbl";
    phoneLbl.textContent = "PHONE";
    const unreadBadge = doc.createElement("span");
    unreadBadge.className = "s1-unread-badge";
    unreadBadge.dataset["hudField"] = "unread-badge";
    phoneTile.appendChild(phoneIcon);
    phoneTile.appendChild(phoneLbl);
    phoneTile.appendChild(unreadBadge);
    hotbarRow.appendChild(phoneTile);
    this.unreadBadgeEl = unreadBadge;

    const legendStrip = doc.createElement("div");
    legendStrip.className = "s1-legend-strip";
    bottomDock.appendChild(hotbarRow);
    bottomDock.appendChild(legendStrip);
    gameplayLayer.appendChild(bottomDock);
    this.legendStripEl = legendStrip;

    // 3. Title Overlay
    const titleOverlay = doc.createElement("div");
    titleOverlay.className = "s1-overlay title-bg";
    titleOverlay.dataset["overlay"] = "title";
    const titlePanel = doc.createElement("div");
    titlePanel.className = "s1-title-panel";
    const titleTop = doc.createElement("div");
    const kicker = doc.createElement("div");
    kicker.className = "s1-kicker";
    kicker.textContent = "HYLAND POINT STREET-EMPIRE SIM";
    const h1 = doc.createElement("h1");
    h1.className = "s1-title-h1";
    h1.textContent = "SCHEDULE I";
    const desc = doc.createElement("p");
    desc.className = "s1-title-desc";
    desc.textContent =
      "Grow botanicals under purple LEDs, mix absurd custom strains, deal via smartphone, skate the plaza, and dodge curfew cops.";
    const titleBtnList = doc.createElement("div");
    titleBtnList.className = "s1-menu-btn-list";
    titleTop.appendChild(kicker);
    titleTop.appendChild(h1);
    titleTop.appendChild(desc);
    titleTop.appendChild(titleBtnList);

    const titleFooter = doc.createElement("div");
    titleFooter.className = "s1-phone-hint";
    titlePanel.appendChild(titleTop);
    titlePanel.appendChild(titleFooter);
    titleOverlay.appendChild(titlePanel);
    root.appendChild(titleOverlay);
    this.titleOverlay = titleOverlay;
    this.titleBtnList = titleBtnList;
    this.titleFooterEl = titleFooter;

    // 4. Pause Overlay
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "s1-overlay pause-bg";
    pauseOverlay.dataset["overlay"] = "paused";
    const pauseShell = doc.createElement("div");
    pauseShell.className = "s1-pause-shell";

    const pauseLeft = doc.createElement("div");
    pauseLeft.className = "s1-pause-left";
    const pauseTop = doc.createElement("div");
    const pauseKicker = doc.createElement("div");
    pauseKicker.className = "s1-kicker";
    pauseKicker.textContent = "HYLAND POINT";
    const pauseTitle = doc.createElement("h2");
    pauseTitle.className = "s1-title-h1";
    pauseTitle.style.fontSize = "44px";
    pauseTitle.textContent = "PAUSED";
    const pauseBtnList = doc.createElement("div");
    pauseBtnList.className = "s1-menu-btn-list";
    const pauseLabels = ["Resume", "Reset Empire", "Save & Exit to Launcher"] as const;
    for (let i = 0; i < pauseLabels.length; i += 1) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "s1-menu-btn";
      btn.dataset["pauseOption"] = String(i);
      btn.textContent = pauseLabels[i] ?? "";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onActivatePauseOption?.(i);
      });
      pauseBtnList.appendChild(btn);
      this.pauseButtons.push(btn);
    }
    pauseTop.appendChild(pauseKicker);
    pauseTop.appendChild(pauseTitle);
    pauseTop.appendChild(pauseBtnList);
    pauseLeft.appendChild(pauseTop);

    const pauseGuides = doc.createElement("div");
    pauseGuides.className = "s1-pause-guides";
    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "s1-guide-card";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "s1-guide-title";
    ctrlTitle.textContent = "CONTROLS";
    const pauseCtrlList = doc.createElement("div");
    pauseCtrlList.style.display = "flex";
    pauseCtrlList.style.flexDirection = "column";
    pauseCtrlList.style.gap = "7px";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(pauseCtrlList);

    const tipCard = doc.createElement("div");
    tipCard.className = "s1-guide-card";
    const tipTitle = doc.createElement("div");
    tipTitle.className = "s1-guide-title";
    tipTitle.textContent = "STREET EMPIRE TIPS";
    const pauseTipList = doc.createElement("div");
    pauseTipList.style.display = "flex";
    pauseTipList.style.flexDirection = "column";
    pauseTipList.style.gap = "10px";
    tipCard.appendChild(tipTitle);
    tipCard.appendChild(pauseTipList);

    pauseGuides.appendChild(ctrlCard);
    pauseGuides.appendChild(tipCard);
    pauseShell.appendChild(pauseLeft);
    pauseShell.appendChild(pauseGuides);
    pauseOverlay.appendChild(pauseShell);
    root.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;
    this.pauseCtrlList = pauseCtrlList;
    this.pauseTipList = pauseTipList;

    // 5. Day Summary Overlay
    const summaryOverlay = doc.createElement("div");
    summaryOverlay.className = "s1-overlay";
    summaryOverlay.dataset["overlay"] = "day-summary";
    const summaryCardEl = doc.createElement("div");
    summaryCardEl.className = "s1-summary-card";
    summaryOverlay.appendChild(summaryCardEl);
    root.appendChild(summaryOverlay);
    this.summaryOverlay = summaryOverlay;
    this.summaryCardEl = summaryCardEl;

    // 6. Centered Smartphone Overlay
    const phoneOverlay = doc.createElement("div");
    phoneOverlay.className = "s1-overlay";
    phoneOverlay.dataset["overlay"] = "phone";
    const phoneShell = doc.createElement("div");
    phoneShell.className = "s1-phone-shell";

    const speakerRow = doc.createElement("div");
    speakerRow.className = "s1-phone-speaker-row";
    const cam = doc.createElement("div");
    cam.className = "s1-phone-camera";
    const spk = doc.createElement("div");
    spk.className = "s1-phone-speaker";
    speakerRow.appendChild(cam);
    speakerRow.appendChild(spk);

    const phoneScreen = doc.createElement("div");
    phoneScreen.className = "s1-phone-screen";

    const statusBar = doc.createElement("div");
    statusBar.className = "s1-phone-status-bar";
    const carrier = doc.createElement("span");
    carrier.textContent = "HYLAND 5G";
    const phoneClockEl = doc.createElement("span");
    phoneClockEl.dataset["phoneField"] = "clock";
    const statusMoney = doc.createElement("div");
    statusMoney.className = "s1-phone-status-money";
    const phoneCashEl = doc.createElement("span");
    phoneCashEl.style.color = "#4ade80";
    const phoneBankEl = doc.createElement("span");
    phoneBankEl.style.color = "#38bdf8";
    statusMoney.appendChild(phoneCashEl);
    statusMoney.appendChild(phoneBankEl);
    statusBar.appendChild(carrier);
    statusBar.appendChild(phoneClockEl);
    statusBar.appendChild(statusMoney);

    const phoneBodyEl = doc.createElement("div");
    phoneBodyEl.className = "s1-phone-body";

    const tabsRow = doc.createElement("div");
    tabsRow.className = "s1-phone-tabs";
    const tabDefs: readonly {
      readonly key: "messages" | "supplier" | "products" | "map" | "empire";
      readonly label: string;
    }[] = [
      { key: "messages", label: "💬 Messages" },
      { key: "supplier", label: "📦 Supplier" },
      { key: "products", label: "🌿 Products" },
      { key: "map", label: "🗺 Map" },
      { key: "empire", label: "💳 Bank/Rank" },
    ];
    for (const def of tabDefs) {
      const tabBtn = doc.createElement("button");
      tabBtn.type = "button";
      tabBtn.tabIndex = -1;
      tabBtn.className = "s1-phone-tab";
      tabBtn.dataset["phoneTab"] = def.key;
      tabBtn.textContent = def.label;
      tabBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (def.key === "supplier") {
          this.actions.onSelectPhoneTab?.("messages");
          const albertIdx = this.currentPhoneThreads.indexOf("albert");
          if (albertIdx >= 0) {
            this.actions.onSelectPhoneThread?.(albertIdx);
          }
        } else if (def.key === "messages") {
          this.actions.onSelectPhoneTab?.("messages");
          if (
            this.currentPhoneActiveThreadId === "albert" &&
            this.currentPhoneThreads.length > 0 &&
            this.currentPhoneThreads[0] !== "albert"
          ) {
            this.actions.onSelectPhoneThread?.(0);
          }
        } else {
          this.actions.onSelectPhoneTab?.(def.key);
        }
      });
      tabsRow.appendChild(tabBtn);
      this.phoneTabButtons.push(tabBtn);
    }

    phoneScreen.appendChild(statusBar);
    phoneScreen.appendChild(phoneBodyEl);
    phoneScreen.appendChild(tabsRow);

    const homeRow = doc.createElement("div");
    homeRow.className = "s1-phone-home-row";
    const phoneHintEl = doc.createElement("div");
    phoneHintEl.className = "s1-phone-hint";
    const homeBtn = doc.createElement("button");
    homeBtn.type = "button";
    homeBtn.tabIndex = -1;
    homeBtn.className = "s1-phone-home-btn";
    homeBtn.dataset["phoneAction"] = "close";
    homeBtn.textContent = "CLOSE";
    homeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseOverlay?.();
    });
    homeRow.appendChild(phoneHintEl);
    homeRow.appendChild(homeBtn);

    phoneShell.appendChild(speakerRow);
    phoneShell.appendChild(phoneScreen);
    phoneShell.appendChild(homeRow);
    phoneOverlay.appendChild(phoneShell);
    root.appendChild(phoneOverlay);

    this.phoneOverlay = phoneOverlay;
    this.phoneClockEl = phoneClockEl;
    this.phoneCashEl = phoneCashEl;
    this.phoneBankEl = phoneBankEl;
    this.phoneBodyEl = phoneBodyEl;
    this.phoneHintEl = phoneHintEl;

    // 7. Station Modal Overlay (Shop / Mixing / Packaging / ATM)
    const stationOverlay = doc.createElement("div");
    stationOverlay.className = "s1-overlay";
    stationOverlay.dataset["overlay"] = "station";
    const stationModalEl = doc.createElement("div");
    stationModalEl.className = "s1-modal";
    stationOverlay.appendChild(stationModalEl);
    root.appendChild(stationOverlay);
    this.stationOverlay = stationOverlay;
    this.stationModalEl = stationModalEl;

    // 8. Street Dialogue Overlay
    const dialogueOverlay = doc.createElement("div");
    dialogueOverlay.className = "s1-overlay clear-bg";
    dialogueOverlay.dataset["overlay"] = "dialogue";
    const dialogueWrapEl = doc.createElement("div");
    dialogueWrapEl.className = "s1-dialogue-wrap";
    dialogueOverlay.appendChild(dialogueWrapEl);
    root.appendChild(dialogueOverlay);
    this.dialogueOverlay = dialogueOverlay;
    this.dialogueWrapEl = dialogueWrapEl;
  }

  public resize(fittedWidth: number, fittedHeight: number): void {
    if (
      !this.root ||
      !Number.isFinite(fittedWidth) ||
      !Number.isFinite(fittedHeight) ||
      fittedWidth <= 0 ||
      fittedHeight <= 0
    ) {
      return;
    }
    const scaleX = fittedWidth / LOGICAL_W;
    const scaleY = fittedHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    if (scale === this.lastScale) {
      return;
    }
    this.lastScale = scale;
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  public sync(snapshot: ScheduleOneSnapshot, inputMode: InputMode, isPointerLocked = false): void {
    if (this.disposed || !this.root) {
      return;
    }

    const modeChanged = this.lastMode !== snapshot.mode;
    const overlayChanged = this.lastOverlay !== snapshot.activeOverlay;
    if (modeChanged || overlayChanged) {
      this.lastMode = snapshot.mode;
      this.lastOverlay = snapshot.activeOverlay;

      const showGameplay = snapshot.mode === "playing";
      if (this.gameplayLayer) {
        this.gameplayLayer.style.display = showGameplay ? "block" : "none";
      }
      this.titleOverlay?.classList.toggle("visible", snapshot.mode === "title");
      this.pauseOverlay?.classList.toggle("visible", snapshot.mode === "paused");
      this.summaryOverlay?.classList.toggle("visible", snapshot.mode === "day-summary");

      const activeOv = showGameplay ? snapshot.activeOverlay : "none";
      this.phoneOverlay?.classList.toggle("visible", activeOv === "phone");
      this.stationOverlay?.classList.toggle(
        "visible",
        activeOv === "shop" ||
          activeOv === "mixing" ||
          activeOv === "packaging" ||
          activeOv === "atm",
      );
      this.dialogueOverlay?.classList.toggle("visible", activeOv === "dialogue");

      if (activeOv !== "phone") {
        this.lastScrolledPhoneThreadIdx = -1;
        this.lastScrolledChatThreadId = "";
        this.lastScrolledChatMsgCount = -1;
        this.lastScrolledPhoneProductIdx = -1;
      }
      if (activeOv !== "shop") {
        this.lastScrolledShopIdx = -1;
      }
    }

    this.syncToast(snapshot.toastText);

    if (snapshot.mode === "title") {
      this.syncTitleOverlay(snapshot, inputMode);
      this.syncVignette(0, false);
      return;
    }

    if (snapshot.mode === "paused") {
      this.syncPauseOverlay(snapshot, inputMode);
      return;
    }

    if (snapshot.mode === "day-summary") {
      this.syncDaySummary(snapshot, inputMode);
      this.syncVignette(0, false);
      return;
    }

    this.syncGameplayHud(snapshot, inputMode, isPointerLocked);

    if (snapshot.activeOverlay === "phone") {
      this.syncPhoneOverlay(snapshot, inputMode);
    } else if (
      snapshot.activeOverlay === "shop" ||
      snapshot.activeOverlay === "mixing" ||
      snapshot.activeOverlay === "packaging" ||
      snapshot.activeOverlay === "atm"
    ) {
      this.syncStationOverlay(snapshot, inputMode);
    } else if (snapshot.activeOverlay === "dialogue") {
      this.syncDialogueOverlay(snapshot, inputMode);
    }
  }

  private syncToast(toastText: string | null): void {
    if (!this.toastEl || toastText === this.lastToastText) {
      return;
    }
    this.lastToastText = toastText;
    if (!toastText) {
      this.toastEl.className = "s1-toast";
      this.toastEl.textContent = "";
      return;
    }
    const lower = toastText.toLowerCase();
    const tone =
      lower.includes("busted") || lower.includes("wanted")
        ? "danger"
        : lower.includes("curfew") || lower.includes("police") || lower.includes("need ")
          ? "warn"
          : "";
    this.toastEl.className = tone ? `s1-toast visible ${tone}` : "s1-toast visible";
    this.toastEl.textContent = toastText;
  }

  private syncVignette(wantedLevel: number, isCurfew: boolean): void {
    if (!this.vignetteEl) {
      return;
    }
    if (wantedLevel === this.lastVignetteWanted && isCurfew === this.lastVignetteCurfew) {
      return;
    }
    this.lastVignetteWanted = wantedLevel;
    this.lastVignetteCurfew = isCurfew;
    if (wantedLevel >= 2) {
      this.vignetteEl.style.boxShadow =
        "inset 0 0 120px rgba(239, 68, 68, 0.58), inset 0 0 42px rgba(59, 130, 246, 0.52)";
      this.vignetteEl.style.opacity = "1";
    } else if (wantedLevel === 1) {
      this.vignetteEl.style.boxShadow = "inset 0 0 90px rgba(245, 158, 11, 0.42)";
      this.vignetteEl.style.opacity = "1";
    } else {
      this.vignetteEl.style.opacity = "0";
    }
  }

  private syncGameplayHud(
    snapshot: ScheduleOneSnapshot,
    inputMode: InputMode,
    isPointerLocked: boolean,
  ): void {
    const doc = this.root?.ownerDocument;
    if (!doc) {
      return;
    }

    // 1. Top-Left Clock, Zone & Curfew
    if (
      snapshot.day !== this.lastDay ||
      snapshot.clockText !== this.lastClockText ||
      snapshot.dayPhase !== this.lastDayPhase ||
      snapshot.isCurfew !== this.lastCurfew ||
      snapshot.isLateNightFreeze !== this.lastLateNightFreeze
    ) {
      this.lastDay = snapshot.day;
      this.lastClockText = snapshot.clockText;
      this.lastDayPhase = snapshot.dayPhase;
      this.lastCurfew = snapshot.isCurfew;
      this.lastLateNightFreeze = snapshot.isLateNightFreeze;
      if (this.dayLabelEl) {
        this.dayLabelEl.textContent = `DAY ${String(snapshot.day)}`;
      }
      if (this.clockTimeEl) {
        this.clockTimeEl.textContent = snapshot.clockText;
      }
      if (this.clockCardEl) {
        this.clockCardEl.className = snapshot.isLateNightFreeze
          ? "s1-card s1-clock-card freeze"
          : snapshot.isCurfew
            ? "s1-card s1-clock-card curfew"
            : "s1-card s1-clock-card";
      }
      if (this.phasePillEl) {
        if (snapshot.isLateNightFreeze) {
          this.phasePillEl.className = "s1-phase-pill freeze";
          this.phasePillEl.textContent = "SLEEP TO ADVANCE";
        } else if (snapshot.isCurfew) {
          this.phasePillEl.className = "s1-phase-pill curfew";
          this.phasePillEl.textContent = "CURFEW +20%";
        } else {
          this.phasePillEl.className = "s1-phase-pill";
          this.phasePillEl.textContent = snapshot.dayPhase.toUpperCase();
        }
      }
    }

    const zone = getZoneNameAt(snapshot.playerX, snapshot.playerZ);
    if (this.zoneNameEl && zone !== this.lastZoneName) {
      this.lastZoneName = zone;
      this.zoneNameEl.textContent = zone;
    }

    // Rank & XP
    if (
      snapshot.xp !== this.lastXp ||
      snapshot.rankTitle !== this.lastRankTitle ||
      snapshot.nextRankXp !== this.lastNextRankXp
    ) {
      this.lastXp = snapshot.xp;
      this.lastRankTitle = snapshot.rankTitle;
      this.lastNextRankXp = snapshot.nextRankXp;
      const currentRank = getRankDefByXp(snapshot.xp);
      const rankRatio =
        snapshot.nextRankXp !== null
          ? Math.max(
              0,
              Math.min(
                1,
                (snapshot.xp - currentRank.minXp) /
                  Math.max(1, snapshot.nextRankXp - currentRank.minXp),
              ),
            )
          : 1;
      if (this.rankTitleEl) {
        this.rankTitleEl.textContent = snapshot.rankTitle;
      }
      if (this.rankXpEl) {
        this.rankXpEl.textContent =
          snapshot.nextRankXp !== null
            ? `${String(snapshot.xp)} / ${String(snapshot.nextRankXp)} XP`
            : `${String(snapshot.xp)} XP • MAX`;
      }
      if (this.xpFillEl) {
        this.xpFillEl.style.transform = `scaleX(${rankRatio.toFixed(3)})`;
      }
    }

    // 2. Top-Right Cash, Bank, Objective, Compass & Police
    if (this.cashValEl && snapshot.cash !== this.lastCash) {
      this.lastCash = snapshot.cash;
      this.cashValEl.textContent = `$${snapshot.cash.toLocaleString()}`;
    }
    if (this.bankValEl && snapshot.bank !== this.lastBank) {
      this.lastBank = snapshot.bank;
      this.bankValEl.textContent = `$${snapshot.bank.toLocaleString()}`;
    }
    if (this.objectiveTextEl && snapshot.activeObjective !== this.lastObjective) {
      this.lastObjective = snapshot.activeObjective;
      this.objectiveTextEl.textContent = snapshot.activeObjective;
    }

    if (this.compassEl) {
      let hasTarget = false;
      let targetX = 0;
      let targetZ = 0;
      for (let i = 0; i < snapshot.deadDrops.length; i += 1) {
        const drop = snapshot.deadDrops[i];
        if (drop && drop.hasLoot) {
          hasTarget = true;
          targetX = drop.x;
          targetZ = drop.z;
          break;
        }
      }
      if (!hasTarget) {
        for (let i = 0; i < snapshot.deals.length; i += 1) {
          const deal = snapshot.deals[i];
          if (deal && deal.status === "accepted") {
            hasTarget = true;
            targetX = deal.meetupX;
            targetZ = deal.meetupZ;
            break;
          }
        }
      }

      if (!hasTarget) {
        if (this.lastCompassHasTarget !== false) {
          this.lastCompassHasTarget = false;
          this.lastCompass = "";
          this.compassEl.classList.remove("visible");
        }
      } else {
        const pxBucket = Math.round(snapshot.playerX * 4);
        const pzBucket = Math.round(snapshot.playerZ * 4);
        const yawBucket = Math.round(snapshot.playerYaw * 20);
        if (
          this.lastCompassHasTarget !== true ||
          targetX !== this.lastCompassTargetX ||
          targetZ !== this.lastCompassTargetZ ||
          pxBucket !== this.lastCompassPxBucket ||
          pzBucket !== this.lastCompassPzBucket ||
          yawBucket !== this.lastCompassYawBucket
        ) {
          this.lastCompassHasTarget = true;
          this.lastCompassTargetX = targetX;
          this.lastCompassTargetZ = targetZ;
          this.lastCompassPxBucket = pxBucket;
          this.lastCompassPzBucket = pzBucket;
          this.lastCompassYawBucket = yawBucket;
          const compassText = formatCompassArrow(
            snapshot.playerX,
            snapshot.playerZ,
            snapshot.playerYaw,
            targetX,
            targetZ,
          );
          if (compassText !== this.lastCompass) {
            this.lastCompass = compassText;
            this.compassEl.classList.add("visible");
            this.compassEl.textContent = compassText;
          }
        }
      }
    }

    const heatTenths = Math.ceil(snapshot.policeHeatTimer);
    if (
      this.policeCardEl &&
      (snapshot.policeWantedLevel !== this.lastPoliceWantedLevel ||
        heatTenths !== this.lastPoliceHeatSec)
    ) {
      this.lastPoliceWantedLevel = snapshot.policeWantedLevel;
      this.lastPoliceHeatSec = heatTenths;
      const showPolice = snapshot.policeWantedLevel > 0;
      this.policeCardEl.className = showPolice
        ? snapshot.policeWantedLevel >= 2
          ? "s1-police-card visible"
          : "s1-police-card visible suspicious"
        : "s1-police-card";
      if (showPolice) {
        if (this.policeTitleEl) {
          this.policeTitleEl.textContent =
            snapshot.policeWantedLevel >= 2 ? "🚨 WANTED — EVADE POLICE" : "⚠ CURFEW ALERT";
        }
        if (this.policeTimerEl) {
          this.policeTimerEl.textContent = `${String(heatTenths)}s`;
        }
        if (this.policeFillEl) {
          const pct = Math.max(0, Math.min(1, snapshot.policeHeatTimer / 22));
          this.policeFillEl.style.transform = `scaleX(${pct.toFixed(2)})`;
        }
      }
    }
    this.syncVignette(snapshot.policeWantedLevel, snapshot.isCurfew);

    // 3. Center Reticle & Context Prompt
    const showPrompt = snapshot.activeOverlay === "none" && snapshot.prompt !== null;
    const p = showPrompt ? snapshot.prompt : null;
    const hasPrompt = p !== null;
    const promptChanged =
      hasPrompt !== this.lastPromptVisible ||
      (p !== null &&
        (p.targetId !== this.lastPromptTargetId ||
          p.title !== this.lastPromptTitle ||
          p.actionLabel !== this.lastPromptActionLabel ||
          p.subLabel !== this.lastPromptSubLabel ||
          p.requiresHold !== this.lastPromptRequiresHold ||
          p.canAct !== this.lastPromptCanAct ||
          inputMode !== this.lastPromptInputMode));
    if (promptChanged) {
      this.lastPromptVisible = hasPrompt;
      if (p) {
        this.lastPromptTargetId = p.targetId;
        this.lastPromptTitle = p.title;
        this.lastPromptActionLabel = p.actionLabel;
        this.lastPromptSubLabel = p.subLabel;
        this.lastPromptRequiresHold = p.requiresHold;
        this.lastPromptCanAct = p.canAct;
        this.lastPromptInputMode = inputMode;
      }
      this.reticleEl?.classList.toggle("active", Boolean(p?.canAct));
      if (this.promptBoxEl) {
        this.promptBoxEl.className = p
          ? p.canAct
            ? "s1-prompt-box visible"
            : "s1-prompt-box visible blocked"
          : "s1-prompt-box";
      }
      if (p) {
        if (this.promptTitleEl) {
          this.promptTitleEl.textContent = p.title;
        }
        if (this.promptActionEl) {
          this.promptActionEl.textContent = "";
          if (p.canAct) {
            if (inputMode === "gamepad") {
              appendInlineHintElements(doc, this.promptActionEl, [{ glyph: "RT" }], { sizePx: 20 });
            } else {
              this.promptActionEl.appendChild(createKeycap(doc, "LMB"));
            }
          }
          const span = doc.createElement("span");
          span.textContent = p.actionLabel;
          this.promptActionEl.appendChild(span);
        }
        if (this.promptSubEl) {
          this.promptSubEl.textContent = p.subLabel;
        }
        this.promptHoldTrackEl?.classList.toggle("visible", p.requiresHold && p.canAct);
      }
    }

    const holdPct = p && p.requiresHold ? Math.round(p.progress * 100) : 0;
    if (this.promptHoldFillEl && holdPct !== this.lastHoldPct) {
      this.lastHoldPct = holdPct;
      this.promptHoldFillEl.style.transform = `scaleX(${(holdPct / 100).toFixed(2)})`;
    }

    // Body search bar (07-police-search.jpg)
    const searchPct = Math.round(snapshot.bodySearchProgress * 100);
    if (this.bodySearchEl && this.bodySearchFillEl && searchPct !== this.lastBodySearchPct) {
      this.lastBodySearchPct = searchPct;
      this.bodySearchEl.classList.toggle("visible", searchPct > 0);
      this.bodySearchFillEl.style.transform = `scaleX(${(searchPct / 100).toFixed(2)})`;
    }

    // Skateboard / Crouch Stance Badge
    const speedKmh = snapshot.ridingSkateboard ? Math.round(snapshot.playerSpeed * 3.6) : 0;
    if (
      this.stanceBadgeEl &&
      (snapshot.ridingSkateboard !== this.lastRidingSkateboard ||
        (!snapshot.ridingSkateboard && snapshot.isCrouching !== this.lastCrouching) ||
        (snapshot.ridingSkateboard && speedKmh !== this.lastStanceSpeedKmh))
    ) {
      this.lastRidingSkateboard = snapshot.ridingSkateboard;
      this.lastCrouching = snapshot.isCrouching;
      this.lastStanceSpeedKmh = speedKmh;
      if (snapshot.ridingSkateboard) {
        this.stanceBadgeEl.className = "s1-stance-badge visible";
        this.stanceBadgeEl.textContent = `🛹 SKATEBOARD • ${String(speedKmh)} KM/H`;
      } else if (snapshot.isCrouching) {
        this.stanceBadgeEl.className = "s1-stance-badge visible crouch";
        this.stanceBadgeEl.textContent = "STEALTH CROUCH";
      } else {
        this.stanceBadgeEl.className = "s1-stance-badge";
      }
    }

    // Pointer-lock hint on desktop
    const showLock =
      inputMode === "keyboard" && !isPointerLocked && snapshot.activeOverlay === "none";
    if (this.lockPromptBtn && showLock !== this.lastLockVisible) {
      this.lastLockVisible = showLock;
      this.lockPromptBtn.classList.toggle("visible", showLock);
    }

    // 4. Bottom 8-Slot Hotbar & Legend
    let hotbarDirty =
      !this.hotbarInitialized ||
      snapshot.selectedSlot !== this.lastHotbarSelectedSlot ||
      snapshot.strains.length !== this.lastHotbarStrainCount;
    if (!hotbarDirty) {
      for (let i = 0; i < HOTBAR_SIZE; i += 1) {
        const item = snapshot.hotbar[i] ?? null;
        const id = item ? item.id : null;
        const qty = item ? item.quantity : -1;
        if (id !== this.lastHotbarIds[i] || qty !== this.lastHotbarQtys[i]) {
          hotbarDirty = true;
          break;
        }
      }
    }
    if (hotbarDirty) {
      this.hotbarInitialized = true;
      this.lastHotbarSelectedSlot = snapshot.selectedSlot;
      this.lastHotbarStrainCount = snapshot.strains.length;
      for (let i = 0; i < HOTBAR_SIZE; i += 1) {
        const item = snapshot.hotbar[i] ?? null;
        this.lastHotbarIds[i] = item ? item.id : null;
        this.lastHotbarQtys[i] = item ? item.quantity : -1;
      }
      for (let i = 0; i < this.slotDoms.length; i += 1) {
        const dom = this.slotDoms[i];
        if (!dom) continue;
        const item = snapshot.hotbar[i] ?? null;
        dom.btn.classList.toggle("selected", i === snapshot.selectedSlot);
        if (!item) {
          dom.iconEl.textContent = "";
          dom.iconEl.style.background = "transparent";
          dom.labelEl.textContent = "";
          dom.qtyEl.textContent = "";
          dom.starEl.classList.remove("visible");
          continue;
        }
        dom.iconEl.textContent = getItemGlyph(item);
        dom.iconEl.style.background = item.colorHex;
        dom.iconEl.style.color = "#0b111b";
        dom.labelEl.textContent = item.shortLabel;
        dom.qtyEl.textContent =
          item.category === "tool" || item.category === "skateboard"
            ? ""
            : `${String(item.quantity)}x`;
        const starColor = getStrainStarColor(item, snapshot.strains);
        dom.starEl.classList.toggle("visible", starColor !== null);
        if (starColor) {
          dom.starEl.style.color = starColor;
        }
      }
    }

    if (this.unreadBadgeEl && snapshot.unreadMessages !== this.lastUnread) {
      this.lastUnread = snapshot.unreadMessages;
      this.unreadBadgeEl.classList.toggle("visible", snapshot.unreadMessages > 0);
      this.unreadBadgeEl.textContent = String(snapshot.unreadMessages);
    }

    if (inputMode !== this.lastHotbarMode) {
      this.lastHotbarMode = inputMode;
      const isGamepad = inputMode === "gamepad";
      if (this.bumperLeftEl) {
        this.bumperLeftEl.textContent = "";
        if (isGamepad) {
          this.bumperLeftEl.appendChild(createXboxGlyphElement(doc, "LB", { sizePx: 20 }));
        } else {
          this.bumperLeftEl.appendChild(createKeycap(doc, "Shift", true));
        }
      }
      if (this.bumperRightEl) {
        this.bumperRightEl.textContent = "";
        if (isGamepad) {
          this.bumperRightEl.appendChild(createXboxGlyphElement(doc, "RB", { sizePx: 20 }));
        } else {
          this.bumperRightEl.appendChild(createKeycap(doc, "F", true));
        }
      }
      if (this.legendStripEl) {
        this.legendStripEl.textContent = "";
        const items: readonly {
          readonly glyph: XboxGlyphId;
          readonly glyphSuffix?: string;
          readonly key: string;
          readonly label: string;
        }[] = [
          { glyph: "Y", key: "Q", label: "Phone" },
          { glyph: "A", key: "Space", label: "Jump/Ollie" },
          { glyph: "DPAD", glyphSuffix: "↓", key: "3", label: "Board" },
          { glyph: "B", key: "B", label: "Crouch" },
          { glyph: "MENU", key: "Esc", label: "Pause" },
        ];
        for (const entry of items) {
          const item = doc.createElement("span");
          item.className = "s1-legend-item";
          if (isGamepad) {
            appendInlineHintElements(
              doc,
              item,
              [{ glyph: entry.glyph }, `${entry.glyphSuffix ?? ""} ${entry.label}`],
              {
                sizePx: 16,
              },
            );
          } else {
            item.appendChild(createKeycap(doc, entry.key, true));
            const lbl = doc.createElement("span");
            lbl.textContent = entry.label;
            item.appendChild(lbl);
          }
          this.legendStripEl.appendChild(item);
        }
      }
    }
  }

  private syncTitleOverlay(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    if (!doc || !this.titleBtnList || !this.titleFooterEl) {
      return;
    }
    const sig = `${snapshot.hasSaveGame ? "1" : "0"}:${String(snapshot.titleSelectedIndex)}:${inputMode}`;
    if (sig === this.lastTitleSig) {
      return;
    }
    this.lastTitleSig = sig;

    const labels = snapshot.hasSaveGame
      ? (["Continue Empire", "New Empire", "Exit to Launcher"] as const)
      : (["Start Empire", "Exit to Launcher"] as const);

    this.titleBtnList.textContent = "";
    for (let i = 0; i < labels.length; i += 1) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = i === snapshot.titleSelectedIndex ? "s1-menu-btn selected" : "s1-menu-btn";
      btn.dataset["titleOption"] = String(i);
      btn.textContent = labels[i] ?? "";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onActivateTitleOption?.(i);
      });
      this.titleBtnList.appendChild(btn);
    }

    this.titleFooterEl.textContent = "";
    if (inputMode === "gamepad") {
      appendInlineHintElements(
        doc,
        this.titleFooterEl,
        [{ glyph: "DPAD" }, " Navigate   ", { glyph: "A" }, " Confirm"],
        { sizePx: 18 },
      );
    } else {
      this.titleFooterEl.appendChild(createKeycap(doc, "W/S"));
      const nav = doc.createElement("span");
      nav.textContent = "Navigate";
      this.titleFooterEl.appendChild(nav);
      this.titleFooterEl.appendChild(createKeycap(doc, "Enter"));
      const sel = doc.createElement("span");
      sel.textContent = "Select or Click";
      this.titleFooterEl.appendChild(sel);
    }
  }

  private syncPauseOverlay(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    if (!doc) {
      return;
    }
    if (snapshot.pauseSelectedIndex !== this.lastPauseSel) {
      this.lastPauseSel = snapshot.pauseSelectedIndex;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        this.pauseButtons[i]?.classList.toggle("selected", i === snapshot.pauseSelectedIndex);
      }
    }

    if (inputMode !== this.lastPauseMode && this.pauseCtrlList && this.pauseTipList) {
      this.lastPauseMode = inputMode;
      const isGamepad = inputMode === "gamepad";

      this.pauseCtrlList.textContent = "";
      for (const row of CONTROL_ROWS) {
        const line = doc.createElement("div");
        line.className = "s1-ctrl-row";
        const actionEl = doc.createElement("span");
        actionEl.textContent = row.action;
        const keysEl = doc.createElement("span");
        keysEl.className = "s1-ctrl-keys";
        if (isGamepad) {
          appendInlineHintElements(doc, keysEl, row.xbox, { sizePx: 18 });
        } else {
          for (const key of row.keys) {
            keysEl.appendChild(createKeycap(doc, key, true));
          }
        }
        line.appendChild(actionEl);
        line.appendChild(keysEl);
        this.pauseCtrlList.appendChild(line);
      }

      this.pauseTipList.textContent = "";
      for (const tip of PAUSE_TIPS) {
        const box = doc.createElement("div");
        const title = doc.createElement("div");
        title.className = "s1-tip-title";
        title.style.color = tip.color;
        title.textContent = tip.title;
        const body = doc.createElement("div");
        body.className = "s1-tip-body";
        if (isGamepad) {
          appendInlineHintElements(doc, body, tip.xbox, { sizePx: 16, inline: true });
        } else {
          for (const part of tip.keyboard) {
            if (typeof part === "string") {
              const span = doc.createElement("span");
              span.textContent = part;
              body.appendChild(span);
            } else {
              body.appendChild(createKeycap(doc, part.key, true));
            }
          }
        }
        box.appendChild(title);
        box.appendChild(body);
        this.pauseTipList.appendChild(box);
      }
    }
  }

  private syncDaySummary(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    const report = snapshot.daySummary;
    if (!doc || !this.summaryCardEl || !report) {
      return;
    }
    const sig = `${String(report.dayNumber)}:${String(report.cashEarned)}:${String(report.dealsCompleted)}:${String(report.xpEarned)}:${inputMode}`;
    if (sig === this.lastSummarySig) {
      return;
    }
    this.lastSummarySig = sig;
    this.summaryCardEl.textContent = "";

    const kicker = doc.createElement("div");
    kicker.className = "s1-kicker";
    kicker.textContent = `DAY ${String(report.dayNumber)} END-OF-DAY REPORT`;
    const title = doc.createElement("div");
    title.style.fontSize = "30px";
    title.style.fontWeight = "900";
    title.style.color = "#ffffff";
    title.textContent = report.headline;

    const grid = doc.createElement("div");
    grid.className = "s1-summary-grid";
    const stats: readonly {
      readonly val: string;
      readonly lbl: string;
      readonly cls?: string;
    }[] = [
      { val: String(report.dealsCompleted), lbl: "Deals Closed" },
      { val: `+$${report.cashEarned.toLocaleString()}`, lbl: "Cash Earned", cls: "green" },
      {
        val: `+$${report.curfewBonusEarned.toLocaleString()}`,
        lbl: "Curfew Bonus",
        cls: "amber",
      },
      { val: String(report.budsHarvested), lbl: "Buds Harvested" },
      { val: String(report.strainsDiscovered), lbl: "New Strains" },
      { val: `+${String(report.xpEarned)} XP`, lbl: report.rankTitle, cls: "green" },
    ];
    for (const st of stats) {
      const box = doc.createElement("div");
      box.className = "s1-stat-box";
      const val = doc.createElement("div");
      val.className = st.cls ? `s1-stat-val ${st.cls}` : "s1-stat-val";
      val.textContent = st.val;
      const lbl = doc.createElement("div");
      lbl.className = "s1-stat-lbl";
      lbl.textContent = st.lbl;
      box.appendChild(val);
      box.appendChild(lbl);
      grid.appendChild(box);
    }

    const footer = doc.createElement("div");
    footer.style.display = "flex";
    footer.style.alignItems = "center";
    footer.style.justifyContent = "space-between";
    footer.style.marginTop = "4px";

    const bustedNote = doc.createElement("div");
    bustedNote.style.fontSize = "13px";
    bustedNote.style.fontWeight = "800";
    bustedNote.style.color = report.bustedCount > 0 ? "#f87171" : "#94a3b8";
    bustedNote.textContent =
      report.bustedCount > 0
        ? `Police Busts Today: ${String(report.bustedCount)} — stay sneaky!`
        : "Clean Record — zero police busts today!";

    const contBtn = doc.createElement("button");
    contBtn.type = "button";
    contBtn.tabIndex = -1;
    contBtn.className = "s1-primary-btn";
    contBtn.dataset["summaryAction"] = "continue";
    contBtn.textContent = `Wake Up — Day ${String(report.dayNumber + 1)}`;
    contBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onDismissDaySummary?.();
    });

    footer.appendChild(bustedNote);
    footer.appendChild(contBtn);

    this.summaryCardEl.appendChild(kicker);
    this.summaryCardEl.appendChild(title);
    this.summaryCardEl.appendChild(grid);
    this.summaryCardEl.appendChild(footer);
  }

  private syncPhoneOverlay(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    if (!doc || !this.phoneBodyEl) {
      return;
    }

    // 1. Update status bar fields independently so clock/cash/bank ticks never rebuild phoneBodyEl
    if (snapshot.day !== this.lastPhoneDay || snapshot.clockText !== this.lastPhoneClockText) {
      this.lastPhoneDay = snapshot.day;
      this.lastPhoneClockText = snapshot.clockText;
      if (this.phoneClockEl) {
        this.phoneClockEl.textContent = `DAY ${String(snapshot.day)} • ${snapshot.clockText}`;
      }
    }
    if (snapshot.cash !== this.lastPhoneCash) {
      this.lastPhoneCash = snapshot.cash;
      if (this.phoneCashEl) {
        this.phoneCashEl.textContent = `Cash $${snapshot.cash.toLocaleString()}`;
      }
    }
    if (snapshot.bank !== this.lastPhoneBank) {
      this.lastPhoneBank = snapshot.bank;
      if (this.phoneBankEl) {
        this.phoneBankEl.textContent = `Bank $${snapshot.bank.toLocaleString()}`;
      }
    }

    const threads = getOrderedPhoneThreadIds(snapshot.messages, snapshot.deals);
    const clampedThreadIdx = Math.min(
      snapshot.phoneSelectedThreadIndex,
      Math.max(0, threads.length - 1),
    );
    const activeThreadId = threads[clampedThreadIdx] ?? "albert";
    this.currentPhoneThreads = threads;
    this.currentPhoneActiveThreadId = activeThreadId;

    let activeDeal: DealOffer | undefined;
    for (let i = 0; i < snapshot.deals.length; i += 1) {
      const d = snapshot.deals[i];
      if (
        d &&
        d.customerId === activeThreadId &&
        (d.status === "pending" || d.status === "accepted")
      ) {
        activeDeal = d;
        break;
      }
    }

    let dropSig = "";
    if (snapshot.phoneTab === "messages" && activeThreadId === "albert") {
      for (let i = 0; i < snapshot.deadDrops.length; i += 1) {
        const d = snapshot.deadDrops[i];
        if (!d) continue;
        dropSig += `${d.id}:${d.hasLoot ? "1" : "0"}:${String(Math.ceil(d.readyInSec))},`;
      }
    } else if (snapshot.phoneTab === "map") {
      let mask = 0;
      for (let i = 0; i < snapshot.deadDrops.length; i += 1) {
        if (snapshot.deadDrops[i]?.hasLoot) {
          mask |= 1 << i;
        }
      }
      dropSig = String(mask);
    }

    const mapSig =
      snapshot.phoneTab === "map"
        ? `${String(Math.round(snapshot.playerX))}:${String(Math.round(snapshot.playerZ))}:${String(Math.round(snapshot.playerYaw * 10))}:${String(snapshot.policeWantedLevel)}:${snapshot.isCurfew ? "1" : "0"}:${snapshot.sweatshopUnlocked ? "1" : "0"}`
        : "";

    let strainsSig = String(snapshot.strains.length);
    if (snapshot.phoneTab === "products") {
      strainsSig = "";
      for (let i = 0; i < snapshot.strains.length; i += 1) {
        const s = snapshot.strains[i];
        if (!s) continue;
        strainsSig += `${s.id}:${String(s.askingPrice)}:${s.listed ? "1" : "0"},`;
      }
    }

    const empireSig =
      snapshot.phoneTab === "empire"
        ? `${String(snapshot.xp)}:${snapshot.ownsSkateboard ? "1" : "0"}:${snapshot.sweatshopUnlocked ? "1" : "0"}`
        : "";

    const activeDealSig = activeDeal
      ? `${activeDeal.id}:${activeDeal.status}:${String(activeDeal.counterPrice)}:${String(activeDeal.counterQuantity)}`
      : "no-deal";

    const phoneBodySig = `${snapshot.phoneTab}|${snapshot.rankId}|${activeThreadId}|${String(snapshot.phoneSelectedThreadIndex)}|${String(snapshot.phoneSelectedActionIndex)}|${String(snapshot.phoneSelectedProductIndex)}|${String(snapshot.phoneSupplierSeedIndex)}|${String(snapshot.messages.length)}|${String(snapshot.unreadMessages)}|${activeDealSig}|${dropSig}|${strainsSig}|${mapSig}|${empireSig}|${inputMode}`;

    if (phoneBodySig === this.lastPhoneBodySig) {
      return;
    }
    this.lastPhoneBodySig = phoneBodySig;

    // Highlight & update unread count on the 5 persistent phone tab buttons
    const isSupplierActive = snapshot.phoneTab === "messages" && activeThreadId === "albert";
    for (const btn of this.phoneTabButtons) {
      const key = btn.dataset["phoneTab"];
      const isActive =
        (key === "supplier" && isSupplierActive) ||
        (key === "messages" && snapshot.phoneTab === "messages" && !isSupplierActive) ||
        (key !== "supplier" && key !== "messages" && key === snapshot.phoneTab);
      btn.classList.toggle("active", isActive);
      if (key === "messages") {
        btn.textContent =
          snapshot.unreadMessages > 0
            ? `💬 Messages (${String(snapshot.unreadMessages)})`
            : "💬 Messages";
      }
    }

    if (this.phoneHintEl) {
      this.phoneHintEl.textContent = "";
      const hasPendingDeal =
        snapshot.phoneTab === "messages" &&
        activeDeal !== undefined &&
        activeDeal.status === "pending";
      if (inputMode === "gamepad") {
        const tokens: InlineHintToken[] = [
          { glyph: "LB" },
          "/",
          { glyph: "RB" },
          " Tabs  ",
          { glyph: "DPAD" },
          " Nav  ",
          ...(hasPendingDeal
            ? ([{ glyph: "LT" }, "/", { glyph: "X" }, " -$5/+$5  "] as const)
            : []),
          { glyph: "A" },
          " Select  ",
          { glyph: "B" },
          " Close",
        ];
        appendInlineHintElements(doc, this.phoneHintEl, tokens, { sizePx: 16 });
      } else {
        this.phoneHintEl.appendChild(createKeycap(doc, "Shift/F", true));
        const t = doc.createElement("span");
        t.textContent = hasPendingDeal
          ? "Tabs • E/R -$5/+$5 • WASD/Enter • Esc Close"
          : "Tabs • Click or WASD/Enter • Esc Close";
        this.phoneHintEl.appendChild(t);
      }
    }

    this.phoneBodyEl.textContent = "";
    if (snapshot.phoneTab === "messages") {
      this.renderPhoneMessages(
        doc,
        this.phoneBodyEl,
        snapshot,
        threads,
        activeThreadId,
        activeDeal,
      );
    } else if (snapshot.phoneTab === "products") {
      this.renderPhoneProducts(doc, this.phoneBodyEl, snapshot);
    } else if (snapshot.phoneTab === "map") {
      this.renderPhoneMap(doc, this.phoneBodyEl, snapshot);
    } else {
      this.renderPhoneEmpire(doc, this.phoneBodyEl, snapshot);
    }
  }

  private renderPhoneMessages(
    doc: Document,
    body: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
    threads: readonly string[],
    activeThreadId: string,
    activeDeal: DealOffer | undefined,
  ): void {
    const sidebar = doc.createElement("div");
    sidebar.className = "s1-msg-sidebar";

    const clampedThreadIdx = Math.min(
      snapshot.phoneSelectedThreadIndex,
      Math.max(0, threads.length - 1),
    );
    let selectedThreadBtn: HTMLButtonElement | null = null;

    for (let i = 0; i < threads.length; i += 1) {
      const tid = threads[i];
      if (!tid) continue;
      const meta = getThreadDisplayName(tid, snapshot.customers);
      const threadDeal = snapshot.deals.find(
        (d) => d.customerId === tid && (d.status === "pending" || d.status === "accepted"),
      );
      const hasUnread = snapshot.messages.some((m) => m.threadId === tid && m.unread);

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      const isSelected = i === clampedThreadIdx;
      btn.className = isSelected ? "s1-thread-btn selected" : "s1-thread-btn";
      if (isSelected) {
        selectedThreadBtn = btn;
      }
      btn.dataset["phoneThread"] = tid;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectPhoneThread?.(i);
      });

      const avatar = doc.createElement("div");
      avatar.className = "s1-avatar";
      avatar.style.background = meta.color;
      avatar.textContent = meta.name.slice(0, 1).toUpperCase();

      const info = doc.createElement("div");
      info.className = "s1-thread-meta";
      const nameEl = doc.createElement("div");
      nameEl.className = "s1-thread-name";
      nameEl.textContent = hasUnread ? `● ${meta.name}` : meta.name;
      const subEl = doc.createElement("div");
      subEl.className = threadDeal ? "s1-thread-sub deal" : "s1-thread-sub";
      subEl.textContent = threadDeal
        ? threadDeal.status === "accepted"
          ? `Meetup • $${String(threadDeal.offeredPrice)}`
          : `Offer • $${String(threadDeal.offeredPrice)}`
        : tid === "albert"
          ? "Seed Supplier"
          : "Chat";
      info.appendChild(nameEl);
      info.appendChild(subEl);

      btn.appendChild(avatar);
      btn.appendChild(info);
      sidebar.appendChild(btn);
    }

    const main = doc.createElement("div");
    main.className = "s1-msg-main";

    const meta = getThreadDisplayName(activeThreadId, snapshot.customers);
    const header = doc.createElement("div");
    header.className = "s1-chat-header";
    const hLeft = doc.createElement("div");
    hLeft.className = "s1-chat-header-left";
    const hAvatar = doc.createElement("div");
    hAvatar.className = "s1-avatar";
    hAvatar.style.background = meta.color;
    hAvatar.textContent = meta.name.slice(0, 1).toUpperCase();
    const hText = doc.createElement("div");
    const hName = doc.createElement("div");
    hName.className = "s1-chat-contact";
    hName.textContent = meta.name;
    const hSub = doc.createElement("div");
    hSub.className = "s1-chat-sub";
    hSub.textContent = meta.subtitle;
    hText.appendChild(hName);
    hText.appendChild(hSub);
    hLeft.appendChild(hAvatar);
    hLeft.appendChild(hText);
    header.appendChild(hLeft);

    const scroll = doc.createElement("div");
    scroll.className = "s1-chat-scroll";
    const threadMsgs: readonly PhoneMessage[] = snapshot.messages.filter(
      (m) => m.threadId === activeThreadId,
    );
    for (const msg of threadMsgs.slice(-8)) {
      const bubble = doc.createElement("div");
      bubble.className = msg.senderName === "You" ? "s1-bubble outgoing" : "s1-bubble";
      const textDiv = doc.createElement("div");
      if (msg.senderName === "You") {
        textDiv.textContent = msg.text;
      } else {
        appendMoneyHighlightedText(doc, textDiv, msg.text);
      }
      const timeDiv = doc.createElement("div");
      timeDiv.className = "s1-bubble-time";
      timeDiv.textContent = msg.timestampLabel;
      bubble.appendChild(textDiv);
      bubble.appendChild(timeDiv);
      scroll.appendChild(bubble);
    }

    const actionsBox = doc.createElement("div");
    actionsBox.className = "s1-chat-actions";

    if (activeThreadId === "albert") {
      // Supplier Seed Catalog + Dead Drop Status
      const activeDrop = snapshot.deadDrops.find((d) => d.hasLoot || d.readyInSec > 0);
      const dropBanner = doc.createElement("div");
      dropBanner.className = "s1-counter-bar";
      dropBanner.textContent = activeDrop
        ? activeDrop.hasLoot
          ? `✅ DEAD DROP READY: Collect seeds at ${activeDrop.name}!`
          : `🚚 Delivery arriving at ${activeDrop.name} in ${String(Math.ceil(activeDrop.readyInSec))}s...`
        : "Select a strain below to order 2× seeds (paid via Bank first → Alley Dead Drop)";
      actionsBox.appendChild(dropBanner);

      const grid = doc.createElement("div");
      grid.className = "s1-supplier-grid";
      for (let i = 0; i < BASE_STRAINS.length; i += 1) {
        const def = BASE_STRAINS[i];
        if (!def) continue;
        const unlocked = isRankUnlocked(snapshot.rankId, def.unlockRank);
        const cost = def.seedPrice * 2;
        const card = doc.createElement("button");
        card.type = "button";
        card.tabIndex = -1;
        card.className =
          i === snapshot.phoneSupplierSeedIndex
            ? unlocked
              ? "s1-seed-card focused"
              : "s1-seed-card focused locked"
            : unlocked
              ? "s1-seed-card"
              : "s1-seed-card locked";
        card.dataset["supplierSeed"] = def.id;
        card.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onOrderSupplierSeed?.(def.id, 2);
        });
        const top = doc.createElement("div");
        top.style.display = "flex";
        top.style.justifyContent = "space-between";
        top.style.fontWeight = "900";
        top.style.fontSize = "13px";
        const nm = doc.createElement("span");
        nm.textContent = def.name;
        const pr = doc.createElement("span");
        pr.style.color = "#16a34a";
        pr.textContent = unlocked ? `2× $${String(cost)}` : "LOCKED";
        top.appendChild(nm);
        top.appendChild(pr);
        const sub = doc.createElement("div");
        sub.style.fontSize = "11px";
        sub.style.color = "#475569";
        sub.textContent = unlocked
          ? `Fair Bud Value: $${String(def.fairPrice)} • ${formatEffectBadge(def.baseEffect).label}`
          : `Requires higher rank`;
        card.appendChild(top);
        card.appendChild(sub);
        grid.appendChild(card);
      }
      actionsBox.appendChild(grid);
    } else if (activeThreadId === "uncle-nelson") {
      const tipBtn = doc.createElement("button");
      tipBtn.type = "button";
      tipBtn.tabIndex = -1;
      tipBtn.className = "s1-sms-pill focused";
      tipBtn.textContent = "Ask Uncle Nelson for a Hustle Tip";
      tipBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onExecutePhoneAction?.(0);
      });
      actionsBox.appendChild(tipBtn);
    } else if (activeDeal && activeDeal.status === "pending") {
      // Counter-offer stepper + Window info + 3 iconic SMS pills
      const counterBar = doc.createElement("div");
      counterBar.className = "s1-counter-bar";
      const spotName = getCustomerSpotById(activeDeal.meetupSpotId).name;
      const winSpan = doc.createElement("span");
      winSpan.textContent = `📍 ${spotName} • ${activeDeal.windowId.toUpperCase()}`;

      const steppers = doc.createElement("div");
      steppers.className = "s1-stepper-group";

      const pMinus = doc.createElement("button");
      pMinus.type = "button";
      pMinus.tabIndex = -1;
      pMinus.className = "s1-mini-btn";
      pMinus.textContent = "-$5";
      pMinus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustCounterOffer?.(-5, 0);
      });
      const pLbl = doc.createElement("span");
      pLbl.style.color = "#16a34a";
      pLbl.textContent = `$${String(activeDeal.counterPrice)}`;
      const pPlus = doc.createElement("button");
      pPlus.type = "button";
      pPlus.tabIndex = -1;
      pPlus.className = "s1-mini-btn";
      pPlus.textContent = "+$5";
      pPlus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustCounterOffer?.(5, 0);
      });
      const qMinus = doc.createElement("button");
      qMinus.type = "button";
      qMinus.tabIndex = -1;
      qMinus.className = "s1-mini-btn";
      qMinus.textContent = "-1×";
      qMinus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustCounterOffer?.(0, -1);
      });
      const qLbl = doc.createElement("span");
      qLbl.textContent = `${String(activeDeal.counterQuantity)}×`;
      const qPlus = doc.createElement("button");
      qPlus.type = "button";
      qPlus.tabIndex = -1;
      qPlus.className = "s1-mini-btn";
      qPlus.textContent = "+1×";
      qPlus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustCounterOffer?.(0, 1);
      });

      steppers.appendChild(pMinus);
      steppers.appendChild(pLbl);
      steppers.appendChild(pPlus);
      steppers.appendChild(qMinus);
      steppers.appendChild(qLbl);
      steppers.appendChild(qPlus);
      counterBar.appendChild(winSpan);
      counterBar.appendChild(steppers);
      actionsBox.appendChild(counterBar);

      const pillRow = doc.createElement("div");
      pillRow.className = "s1-pill-row";
      const counterLabel =
        activeDeal.counterQuantity !== activeDeal.quantity
          ? `Counter (${String(activeDeal.counterQuantity)}× $${String(activeDeal.counterPrice)})`
          : `Counter ($${String(activeDeal.counterPrice)})`;
      const pills: readonly { readonly label: string; readonly cls: string }[] = [
        { label: `You got it ($${String(activeDeal.offeredPrice)})`, cls: "" },
        {
          label: counterLabel,
          cls: "counter",
        },
        { label: "Not right now", cls: "decline" },
      ];
      for (let i = 0; i < pills.length; i += 1) {
        const spec = pills[i];
        if (!spec) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        const focused = i === snapshot.phoneSelectedActionIndex;
        btn.className = `s1-sms-pill ${spec.cls}${focused ? " focused" : ""}`;
        btn.dataset["phoneDealAction"] = String(i);
        btn.textContent = spec.label;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onExecutePhoneAction?.(i);
        });
        pillRow.appendChild(btn);
      }
      actionsBox.appendChild(pillRow);
    } else if (activeDeal && activeDeal.status === "accepted") {
      const spotName = getCustomerSpotById(activeDeal.meetupSpotId).name;
      const bar = doc.createElement("div");
      bar.className = "s1-counter-bar";
      bar.style.borderColor = "#22c55e";
      bar.style.background = "#f0fdf4";
      bar.textContent = `✅ ACTIVE MEETUP: Bring ${String(activeDeal.quantity)}× ${activeDeal.strainName} to ${spotName} for $${String(activeDeal.offeredPrice)}!`;
      actionsBox.appendChild(bar);
    }

    main.appendChild(header);
    main.appendChild(scroll);
    main.appendChild(actionsBox);
    body.appendChild(sidebar);
    body.appendChild(main);

    if (clampedThreadIdx !== this.lastScrolledPhoneThreadIdx) {
      this.lastScrolledPhoneThreadIdx = clampedThreadIdx;
      if (selectedThreadBtn && typeof selectedThreadBtn.scrollIntoView === "function") {
        selectedThreadBtn.scrollIntoView({ block: "nearest" });
      }
    }
    if (
      activeThreadId !== this.lastScrolledChatThreadId ||
      threadMsgs.length !== this.lastScrolledChatMsgCount
    ) {
      this.lastScrolledChatThreadId = activeThreadId;
      this.lastScrolledChatMsgCount = threadMsgs.length;
      scroll.scrollTop = scroll.scrollHeight;
    }
  }

  private renderPhoneProducts(
    doc: Document,
    body: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
  ): void {
    const page = doc.createElement("div");
    page.className = "s1-phone-page";

    let selectedProductRow: HTMLDivElement | null = null;
    for (let i = 0; i < snapshot.strains.length; i += 1) {
      const strain = snapshot.strains[i];
      if (!strain) continue;

      const row = doc.createElement("div");
      const isSelected = i === snapshot.phoneSelectedProductIndex;
      row.className = isSelected ? "s1-product-row selected" : "s1-product-row";
      if (isSelected) {
        selectedProductRow = row;
      }

      const left = doc.createElement("div");
      const titleRow = doc.createElement("div");
      titleRow.style.display = "flex";
      titleRow.style.alignItems = "center";
      titleRow.style.gap = "8px";
      const dot = doc.createElement("span");
      dot.className = "s1-dot";
      dot.style.background = strain.colorHex;
      const name = doc.createElement("span");
      name.style.fontSize = "15px";
      name.style.fontWeight = "900";
      name.textContent = strain.name;
      const fair = doc.createElement("span");
      fair.style.fontSize = "12px";
      fair.style.fontWeight = "700";
      fair.style.color = "#64748b";
      fair.textContent = `Fair: $${String(strain.fairPrice)}`;
      titleRow.appendChild(dot);
      titleRow.appendChild(name);
      titleRow.appendChild(fair);

      const badges = doc.createElement("div");
      badges.className = "s1-badge-row";
      for (const eff of strain.effects) {
        const b = formatEffectBadge(eff);
        const pill = doc.createElement("span");
        pill.className = "s1-effect-badge";
        pill.style.borderLeft = `4px solid ${b.colorHex}`;
        pill.textContent = `${b.icon} ${b.label}`;
        badges.appendChild(pill);
      }
      left.appendChild(titleRow);
      left.appendChild(badges);

      const right = doc.createElement("div");
      right.className = "s1-stepper-group";
      const minus = doc.createElement("button");
      minus.type = "button";
      minus.tabIndex = -1;
      minus.className = "s1-mini-btn";
      minus.textContent = "-$5";
      minus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustProductPrice?.(-5, i);
      });
      const ask = doc.createElement("span");
      ask.style.minWidth = "44px";
      ask.style.textAlign = "center";
      ask.style.fontWeight = "900";
      ask.style.color = "#16a34a";
      ask.textContent = `$${String(strain.askingPrice)}`;
      const plus = doc.createElement("button");
      plus.type = "button";
      plus.tabIndex = -1;
      plus.className = "s1-mini-btn";
      plus.textContent = "+$5";
      plus.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onAdjustProductPrice?.(5, i);
      });
      const toggle = doc.createElement("button");
      toggle.type = "button";
      toggle.tabIndex = -1;
      toggle.className = strain.listed ? "s1-list-toggle listed" : "s1-list-toggle";
      toggle.textContent = strain.listed ? "LISTED" : "UNLISTED";
      toggle.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onToggleProductListed?.(i);
      });
      right.appendChild(minus);
      right.appendChild(ask);
      right.appendChild(plus);
      right.appendChild(toggle);

      row.appendChild(left);
      row.appendChild(right);
      page.appendChild(row);
    }

    body.appendChild(page);
    if (snapshot.phoneSelectedProductIndex !== this.lastScrolledPhoneProductIdx) {
      this.lastScrolledPhoneProductIdx = snapshot.phoneSelectedProductIndex;
      if (selectedProductRow && typeof selectedProductRow.scrollIntoView === "function") {
        selectedProductRow.scrollIntoView({ block: "nearest" });
      }
    }
  }

  private renderPhoneMap(doc: Document, body: HTMLDivElement, snapshot: ScheduleOneSnapshot): void {
    const page = doc.createElement("div");
    page.className = "s1-phone-page";
    const wrap = doc.createElement("div");
    wrap.className = "s1-map-wrap";

    const mapCanvas = doc.createElement("div");
    mapCanvas.className = "s1-map-canvas";

    // Road Loop & Overpass schematics
    const roads: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly h: number;
    }[] = [
      { x: -20, z: -12, w: 38, h: 4 },
      { x: -20, z: 16, w: 38, h: 4 },
      { x: -20, z: -12, w: 4, h: 32 },
      { x: 14, z: -12, w: 4, h: 32 },
      { x: -58, z: 48, w: 116, h: 6 },
    ];
    for (const r of roads) {
      const roadEl = doc.createElement("div");
      roadEl.className = "s1-map-road";
      roadEl.style.left = `${String(worldToMapPct(r.x))}%`;
      roadEl.style.top = `${String(worldToMapPct(r.z + r.h, true))}%`;
      roadEl.style.width = `${String((r.w / (WORLD_HALF_SIZE * 2)) * 100)}%`;
      roadEl.style.height = `${String((r.h / (WORLD_HALF_SIZE * 2)) * 100)}%`;
      mapCanvas.appendChild(roadEl);
    }

    // Landmark Buildings
    const bldgs: readonly {
      readonly label: string;
      readonly minX: number;
      readonly maxX: number;
      readonly minZ: number;
      readonly maxZ: number;
      readonly bg: string;
    }[] = [
      { label: "MOTEL #1", minX: -42, maxX: -27, minZ: -24, maxZ: 3, bg: "#991b1b" },
      { label: "SKATE PARK", minX: -14, maxX: 6, minZ: -4, maxZ: 14, bg: "#475569" },
      { label: "TACO TICKLERS", minX: -10, maxX: 12, minZ: 22, maxZ: 36, bg: "#ca8a04" },
      { label: "GAS-MART", minX: 21, maxX: 44, minZ: -34, maxZ: -14, bg: "#c2410c" },
      {
        label: snapshot.sweatshopUnlocked ? "SWEATSHOP" : "LOCKED",
        minX: 24,
        maxX: 44,
        minZ: 12,
        maxZ: 30,
        bg: snapshot.sweatshopUnlocked ? "#15803d" : "#334155",
      },
    ];
    for (const b of bldgs) {
      const el = doc.createElement("div");
      el.className = "s1-map-bldg";
      el.style.left = `${String(worldToMapPct(b.minX))}%`;
      el.style.top = `${String(worldToMapPct(b.maxZ, true))}%`;
      el.style.width = `${String(((b.maxX - b.minX) / (WORLD_HALF_SIZE * 2)) * 100)}%`;
      el.style.height = `${String(((b.maxZ - b.minZ) / (WORLD_HALF_SIZE * 2)) * 100)}%`;
      el.style.background = b.bg;
      el.textContent = b.label;
      mapCanvas.appendChild(el);
    }

    const addPin = (x: number, z: number, color: string, size: number, title: string): void => {
      const pin = doc.createElement("div");
      pin.className = "s1-map-pin";
      pin.title = title;
      pin.style.left = `${String(worldToMapPct(x))}%`;
      pin.style.top = `${String(worldToMapPct(z, true))}%`;
      pin.style.width = `${String(size)}px`;
      pin.style.height = `${String(size)}px`;
      pin.style.background = color;
      mapCanvas.appendChild(pin);
    };

    // ATM, Shop, Sweatshop Door
    addPin(ATM_KIOSK_SPOT.x, ATM_KIOSK_SPOT.z, "#38bdf8", 10, "ATM Kiosk");
    addPin(SHOP_COUNTER_SPOT.x, SHOP_COUNTER_SPOT.z, "#f97316", 10, "Gas-Mart Counter");
    if (!snapshot.sweatshopUnlocked) {
      addPin(SWEATSHOP_DOOR_SPOT.x, SWEATSHOP_DOOR_SPOT.z, "#94a3b8", 9, "Sweatshop Entrance");
    }

    // Dead drops
    for (const drop of snapshot.deadDrops) {
      addPin(
        drop.x,
        drop.z,
        drop.hasLoot ? "#22c55e" : "#a855f7",
        drop.hasLoot ? 13 : 9,
        drop.name,
      );
    }

    // Customers
    for (const c of snapshot.customers) {
      if (!c.unlocked) continue;
      const hasAccepted = Boolean(c.activeDealId);
      const hasPending = snapshot.deals.some(
        (d) => d.customerId === c.id && d.status === "pending",
      );
      addPin(
        c.x,
        c.z,
        hasAccepted ? "#4ade80" : hasPending ? "#facc15" : "#cbd5e1",
        hasAccepted ? 13 : 8,
        c.name,
      );
    }

    // Police (visible at night or when wanted)
    if (snapshot.isCurfew || snapshot.policeWantedLevel > 0) {
      for (const cop of snapshot.policeOfficers) {
        addPin(cop.x, cop.z, "#ef4444", 10, "Police Officer");
      }
      addPin(snapshot.policeCruiser.x, snapshot.policeCruiser.z, "#3b82f6", 11, "Police Cruiser");
    }

    // Player Marker
    const playerEl = doc.createElement("div");
    playerEl.className = "s1-map-player";
    playerEl.style.left = `${String(worldToMapPct(snapshot.playerX))}%`;
    playerEl.style.top = `${String(worldToMapPct(snapshot.playerZ, true))}%`;
    const deg = Math.round((snapshot.playerYaw * 180) / Math.PI);
    playerEl.style.transform = `rotate(${String(deg)}deg)`;
    playerEl.textContent = "▲";
    mapCanvas.appendChild(playerEl);

    const legend = doc.createElement("div");
    legend.className = "s1-map-legend";
    const entries: readonly { readonly color: string; readonly text: string }[] = [
      { color: "#4ade80", text: "You (Arrow) / Active Deal" },
      { color: "#facc15", text: "Pending Customer Offer" },
      { color: "#38bdf8", text: "ATM (Deposit / Withdraw)" },
      { color: "#f97316", text: "Gas-Mart & Hardware Shop" },
      { color: "#a855f7", text: "Alley Dead Drops (Green = Loot!)" },
      { color: "#ef4444", text: "Curfew Police Patrols" },
    ];
    for (const entry of entries) {
      const item = doc.createElement("div");
      item.className = "s1-map-legend-item";
      const dot = doc.createElement("span");
      dot.className = "s1-dot";
      dot.style.background = entry.color;
      const lbl = doc.createElement("span");
      lbl.textContent = entry.text;
      item.appendChild(dot);
      item.appendChild(lbl);
      legend.appendChild(item);
    }

    wrap.appendChild(mapCanvas);
    wrap.appendChild(legend);
    page.appendChild(wrap);
    body.appendChild(page);
  }

  private renderPhoneEmpire(
    doc: Document,
    body: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
  ): void {
    const page = doc.createElement("div");
    page.className = "s1-phone-page";

    const headerBox = doc.createElement("div");
    headerBox.className = "s1-product-row";
    const left = doc.createElement("div");
    const rTitle = doc.createElement("div");
    rTitle.style.fontSize = "18px";
    rTitle.style.fontWeight = "900";
    rTitle.textContent = `${snapshot.rankTitle} • ${String(snapshot.xp)} XP`;
    const rSub = doc.createElement("div");
    rSub.style.fontSize = "12px";
    rSub.style.color = "#475569";
    rSub.textContent = `Strains: ${String(snapshot.strains.length)} • Skateboard: ${snapshot.ownsSkateboard ? "Owned" : "Locked"} • Sweatshop: ${snapshot.sweatshopUnlocked ? "Open (6 Pots)" : "Locked (2 Pots)"}`;
    left.appendChild(rTitle);
    left.appendChild(rSub);
    headerBox.appendChild(left);
    page.appendChild(headerBox);

    for (const rank of RANKS) {
      const unlocked = isRankUnlocked(snapshot.rankId, rank.id);
      const isCurrent = rank.id === snapshot.rankId;
      const row = doc.createElement("div");
      row.className = isCurrent ? "s1-product-row selected" : "s1-product-row";
      row.style.opacity = unlocked ? "1" : "0.62";
      const l = doc.createElement("div");
      const n = doc.createElement("div");
      n.style.fontWeight = "900";
      n.style.fontSize = "14px";
      n.textContent = `${unlocked ? "✓ " : "🔒 "}${rank.title} (${String(rank.minXp)} XP)`;
      const s = doc.createElement("div");
      s.style.fontSize = "12px";
      s.style.color = "#475569";
      s.textContent = rank.unlockSummary;
      l.appendChild(n);
      l.appendChild(s);
      row.appendChild(l);
      page.appendChild(row);
    }

    body.appendChild(page);
  }

  private syncStationOverlay(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    if (!doc || !this.stationModalEl) {
      return;
    }

    let stationDirty =
      snapshot.activeOverlay !== this.lastStationOverlay ||
      snapshot.cash !== this.lastStationCash ||
      snapshot.bank !== this.lastStationBank ||
      snapshot.rankId !== this.lastStationRankId ||
      snapshot.ownsSkateboard !== this.lastStationOwnsSkateboard ||
      snapshot.sweatshopUnlocked !== this.lastStationSweatshopUnlocked ||
      snapshot.shopSelectedIndex !== this.lastStationShopIdx ||
      snapshot.mixingColumn !== this.lastStationMixCol ||
      snapshot.mixingSelectedBudIndex !== this.lastStationMixBudIdx ||
      snapshot.mixingSelectedIngredientIndex !== this.lastStationMixIngIdx ||
      snapshot.packagingSelectedBudIndex !== this.lastStationPackBudIdx ||
      snapshot.packagingMode !== this.lastStationPackMode ||
      snapshot.atmSelectedIndex !== this.lastStationAtmIdx ||
      snapshot.strains.length !== this.lastStationStrainCount ||
      inputMode !== this.lastStationInputMode ||
      snapshot.backpack.length !== this.lastStationBackpackIds.length;

    if (!stationDirty) {
      for (let i = 0; i < HOTBAR_SIZE; i += 1) {
        const item = snapshot.hotbar[i] ?? null;
        const id = item ? item.id : null;
        const qty = item ? item.quantity : -1;
        if (id !== this.lastStationHotbarIds[i] || qty !== this.lastStationHotbarQtys[i]) {
          stationDirty = true;
          break;
        }
      }
    }

    if (!stationDirty) {
      for (let i = 0; i < snapshot.backpack.length; i += 1) {
        const item = snapshot.backpack[i];
        if (
          !item ||
          item.id !== this.lastStationBackpackIds[i] ||
          item.quantity !== this.lastStationBackpackQtys[i]
        ) {
          stationDirty = true;
          break;
        }
      }
    }

    if (!stationDirty) {
      return;
    }

    this.lastStationOverlay = snapshot.activeOverlay;
    this.lastStationCash = snapshot.cash;
    this.lastStationBank = snapshot.bank;
    this.lastStationRankId = snapshot.rankId;
    this.lastStationOwnsSkateboard = snapshot.ownsSkateboard;
    this.lastStationSweatshopUnlocked = snapshot.sweatshopUnlocked;
    this.lastStationShopIdx = snapshot.shopSelectedIndex;
    this.lastStationMixCol = snapshot.mixingColumn;
    this.lastStationMixBudIdx = snapshot.mixingSelectedBudIndex;
    this.lastStationMixIngIdx = snapshot.mixingSelectedIngredientIndex;
    this.lastStationPackBudIdx = snapshot.packagingSelectedBudIndex;
    this.lastStationPackMode = snapshot.packagingMode;
    this.lastStationAtmIdx = snapshot.atmSelectedIndex;
    this.lastStationStrainCount = snapshot.strains.length;
    this.lastStationInputMode = inputMode;
    for (let i = 0; i < HOTBAR_SIZE; i += 1) {
      const item = snapshot.hotbar[i] ?? null;
      this.lastStationHotbarIds[i] = item ? item.id : null;
      this.lastStationHotbarQtys[i] = item ? item.quantity : -1;
    }
    this.lastStationBackpackIds.length = snapshot.backpack.length;
    this.lastStationBackpackQtys.length = snapshot.backpack.length;
    for (let i = 0; i < snapshot.backpack.length; i += 1) {
      const item = snapshot.backpack[i];
      this.lastStationBackpackIds[i] = item ? item.id : "";
      this.lastStationBackpackQtys[i] = item ? item.quantity : -1;
    }

    this.stationModalEl.className =
      snapshot.activeOverlay === "atm" ? "s1-modal narrow" : "s1-modal";
    this.stationModalEl.textContent = "";

    if (snapshot.activeOverlay === "shop") {
      this.renderShopModal(doc, this.stationModalEl, snapshot, inputMode);
    } else if (snapshot.activeOverlay === "mixing") {
      this.renderMixingModal(doc, this.stationModalEl, snapshot, inputMode);
    } else if (snapshot.activeOverlay === "packaging") {
      this.renderPackagingModal(doc, this.stationModalEl, snapshot, inputMode);
    } else if (snapshot.activeOverlay === "atm") {
      this.renderAtmModal(doc, this.stationModalEl, snapshot, inputMode);
    }
  }

  private buildModalFrame(
    doc: Document,
    modal: HTMLDivElement,
    titleText: string,
    subText: string,
    inputMode: InputMode,
    footerRightEl?: HTMLElement,
  ): HTMLDivElement {
    const header = doc.createElement("div");
    header.className = "s1-modal-header";
    const left = doc.createElement("div");
    const t = doc.createElement("div");
    t.className = "s1-modal-title";
    t.textContent = titleText;
    const s = doc.createElement("div");
    s.className = "s1-modal-sub";
    s.textContent = subText;
    left.appendChild(t);
    left.appendChild(s);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "s1-close-btn";
    closeBtn.dataset["modalAction"] = "close";
    closeBtn.textContent = "CLOSE";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseOverlay?.();
    });
    header.appendChild(left);
    header.appendChild(closeBtn);

    const body = doc.createElement("div");
    body.className = "s1-modal-body";

    const footer = doc.createElement("div");
    footer.className = "s1-modal-footer";
    const hint = doc.createElement("div");
    hint.className = "s1-phone-hint";
    if (inputMode === "gamepad") {
      appendInlineHintElements(
        doc,
        hint,
        [{ glyph: "DPAD" }, " Navigate  ", { glyph: "A" }, " Confirm  ", { glyph: "B" }, " Close"],
        { sizePx: 17 },
      );
    } else {
      hint.appendChild(createKeycap(doc, "WASD", true));
      const sp = doc.createElement("span");
      sp.textContent = "or Click • Enter Confirm • Esc Close";
      hint.appendChild(sp);
    }
    footer.appendChild(hint);
    if (footerRightEl) {
      footer.appendChild(footerRightEl);
    }

    modal.appendChild(header);
    modal.appendChild(body);
    modal.appendChild(footer);
    return body;
  }

  private renderShopModal(
    doc: Document,
    modal: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
    inputMode: InputMode,
  ): void {
    const body = this.buildModalFrame(
      doc,
      modal,
      "GAS-MART & DAN'S HARDWARE",
      `Cash on hand: $${snapshot.cash.toLocaleString()} • Supplies, Grocery Mixers & Empire Upgrades`,
      inputMode,
    );

    let selectedShopRow: HTMLButtonElement | null = null;
    for (let i = 0; i < SHOP_ITEMS.length; i += 1) {
      const item = SHOP_ITEMS[i];
      if (!item) continue;
      const unlocked = isRankUnlocked(snapshot.rankId, item.unlockRank);
      const owned =
        (item.oneTimeUpgrade === "skateboard" && snapshot.ownsSkateboard) ||
        (item.oneTimeUpgrade === "sweatshop" && snapshot.sweatshopUnlocked);
      const canAfford = snapshot.cash >= item.price;

      const row = doc.createElement("button");
      row.type = "button";
      row.tabIndex = -1;
      const isSelected = i === snapshot.shopSelectedIndex;
      row.className = isSelected
        ? unlocked
          ? "s1-list-row selected"
          : "s1-list-row selected locked"
        : unlocked
          ? "s1-list-row"
          : "s1-list-row locked";
      if (isSelected) {
        selectedShopRow = row;
      }
      row.dataset["shopItem"] = item.id;
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onBuyShopItem?.(i);
      });

      const left = doc.createElement("div");
      const nameRow = doc.createElement("div");
      nameRow.style.display = "flex";
      nameRow.style.alignItems = "center";
      nameRow.style.gap = "8px";
      const badge = doc.createElement("span");
      badge.className = "s1-effect-badge";
      badge.style.background =
        item.category === "upgrade"
          ? "#7e22ce"
          : item.category === "gas-mart"
            ? "#c2410c"
            : "#0369a1";
      badge.textContent = item.category.toUpperCase();
      const nm = doc.createElement("span");
      nm.style.fontWeight = "900";
      nm.style.fontSize = "15px";
      nm.textContent = item.name;
      nameRow.appendChild(badge);
      nameRow.appendChild(nm);

      const desc = doc.createElement("div");
      desc.style.fontSize = "12px";
      desc.style.color = "#94a3b8";
      desc.style.marginTop = "2px";
      desc.textContent = item.description;
      left.appendChild(nameRow);
      left.appendChild(desc);

      const price = doc.createElement("div");
      price.style.fontSize = "16px";
      price.style.fontWeight = "900";
      price.style.whiteSpace = "nowrap";
      if (owned) {
        price.style.color = "#38bdf8";
        price.textContent = "OWNED ✓";
      } else if (!unlocked) {
        price.style.color = "#94a3b8";
        price.textContent = `LOCKED (${item.unlockRank})`;
      } else {
        price.style.color = canAfford ? "#4ade80" : "#f87171";
        price.textContent = `$${String(item.price)}`;
      }

      row.appendChild(left);
      row.appendChild(price);
      body.appendChild(row);
    }
    if (snapshot.shopSelectedIndex !== this.lastScrolledShopIdx) {
      this.lastScrolledShopIdx = snapshot.shopSelectedIndex;
      if (selectedShopRow && typeof selectedShopRow.scrollIntoView === "function") {
        selectedShopRow.scrollIntoView({ block: "nearest" });
      }
    }
  }

  private renderMixingModal(
    doc: Document,
    modal: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
    inputMode: InputMode,
  ): void {
    const buds = getBudInventorySlots(snapshot.hotbar, snapshot.backpack);
    const ings = getIngredientInventorySlots(snapshot.hotbar, snapshot.backpack);
    const budIdx = Math.min(snapshot.mixingSelectedBudIndex, Math.max(0, buds.length - 1));
    const ingIdx = Math.min(snapshot.mixingSelectedIngredientIndex, Math.max(0, ings.length - 1));
    const selBud = buds[budIdx];
    const selIng = ings[ingIdx];

    const mixBtn = doc.createElement("button");
    mixBtn.type = "button";
    mixBtn.tabIndex = -1;
    mixBtn.className = "s1-primary-btn";
    mixBtn.dataset["stationAction"] = "mix";
    mixBtn.textContent = "MIX STRAIN!";
    mixBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onExecuteMix?.(budIdx, ingIdx);
    });

    const body = this.buildModalFrame(
      doc,
      modal,
      "MIXING STATION — STRAIN LAB",
      "Combine Harvested Buds with Grocery Additives to invent valuable comedic strains!",
      inputMode,
      mixBtn,
    );

    const grid = doc.createElement("div");
    grid.className = "s1-mix-grid";

    // Column 0: Buds
    const budCol = doc.createElement("div");
    budCol.className = snapshot.mixingColumn === 0 ? "s1-mix-col active-col" : "s1-mix-col";
    const budHdr = doc.createElement("div");
    budHdr.className = "s1-guide-title";
    budHdr.textContent = "1. SELECT BUD";
    budCol.appendChild(budHdr);
    if (buds.length === 0) {
      const empty = doc.createElement("div");
      empty.style.color = "#94a3b8";
      empty.style.fontSize = "13px";
      empty.textContent = "No unpackaged buds in inventory — harvest a mature plant first!";
      budCol.appendChild(empty);
    } else {
      for (let i = 0; i < buds.length; i += 1) {
        const entry = buds[i];
        if (!entry) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = i === budIdx ? "s1-list-row selected" : "s1-list-row";
        btn.dataset["mixBud"] = String(i);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onSelectMixingBud?.(i);
        });
        const l = doc.createElement("span");
        l.style.fontWeight = "800";
        l.textContent = entry.item.name;
        const r = doc.createElement("span");
        r.style.color = "#fbbf24";
        r.style.fontWeight = "900";
        r.textContent = `${String(entry.item.quantity)}×`;
        btn.appendChild(l);
        btn.appendChild(r);
        budCol.appendChild(btn);
      }
    }

    // Column 1: Ingredients
    const ingCol = doc.createElement("div");
    ingCol.className = snapshot.mixingColumn === 1 ? "s1-mix-col active-col" : "s1-mix-col";
    const ingHdr = doc.createElement("div");
    ingHdr.className = "s1-guide-title";
    ingHdr.style.color = "#c084fc";
    ingHdr.textContent = "2. SELECT ADDITIVE";
    ingCol.appendChild(ingHdr);
    if (ings.length === 0) {
      const empty = doc.createElement("div");
      empty.style.color = "#94a3b8";
      empty.style.fontSize = "13px";
      empty.textContent =
        "No grocery mixers — buy Cuke, Chili, Battery or Turbo Pills at Gas-Mart!";
      ingCol.appendChild(empty);
    } else {
      for (let i = 0; i < ings.length; i += 1) {
        const entry = ings[i];
        if (!entry) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = i === ingIdx ? "s1-list-row selected" : "s1-list-row";
        btn.dataset["mixIngredient"] = String(i);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onSelectMixingIngredient?.(i);
        });
        const l = doc.createElement("span");
        l.style.fontWeight = "800";
        l.textContent = entry.item.name;
        const r = doc.createElement("span");
        r.style.color = "#fbbf24";
        r.style.fontWeight = "900";
        r.textContent = `${String(entry.item.quantity)}×`;
        btn.appendChild(l);
        btn.appendChild(r);
        ingCol.appendChild(btn);
      }
    }

    grid.appendChild(budCol);
    grid.appendChild(ingCol);
    body.appendChild(grid);

    // Live Preview Card
    const preview = doc.createElement("div");
    preview.className = "s1-mix-preview";
    const baseStrain = selBud?.item.strainId
      ? snapshot.strains.find((s) => s.id === selBud.item.strainId)
      : undefined;
    if (baseStrain && selIng?.item.ingredientId) {
      const mixedCandidate = mixStrain(baseStrain, selIng.item.ingredientId, snapshot.day);
      const existingStrain = snapshot.strains.find((s) => s.id === mixedCandidate.id);
      const isNew = !existingStrain;
      const result = existingStrain ?? mixedCandidate;
      const pLeft = doc.createElement("div");
      const pTop = doc.createElement("div");
      pTop.style.fontSize = "18px";
      pTop.style.fontWeight = "900";
      pTop.style.color = "#ffffff";
      pTop.textContent = `${isNew ? "✨ NEW: " : ""}"${result.name}"`;
      const badges = doc.createElement("div");
      badges.className = "s1-badge-row";
      for (const eff of result.effects) {
        const b = formatEffectBadge(eff);
        const pill = doc.createElement("span");
        pill.className = "s1-effect-badge";
        pill.style.borderLeft = `4px solid ${b.colorHex}`;
        pill.textContent = `${b.icon} ${b.label}`;
        badges.appendChild(pill);
      }
      pLeft.appendChild(pTop);
      pLeft.appendChild(badges);

      const pRight = doc.createElement("div");
      pRight.style.textAlign = "right";
      const val = doc.createElement("div");
      val.style.fontSize = "22px";
      val.style.fontWeight = "900";
      val.style.color = "#4ade80";
      val.textContent = `$${String(result.fairPrice)}`;
      const lbl = doc.createElement("div");
      lbl.style.fontSize = "11px";
      lbl.style.color = "#94a3b8";
      lbl.textContent = `Fair Value (was $${String(baseStrain.fairPrice)})`;
      pRight.appendChild(val);
      pRight.appendChild(lbl);

      preview.appendChild(pLeft);
      preview.appendChild(pRight);
    } else {
      preview.style.borderColor = "#334155";
      preview.textContent = "Pick a Bud + Grocery Additive to preview the resulting custom strain.";
    }
    body.appendChild(preview);
  }

  private renderPackagingModal(
    doc: Document,
    modal: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
    inputMode: InputMode,
  ): void {
    const buds = getBudInventorySlots(snapshot.hotbar, snapshot.backpack);
    const budIdx = Math.min(snapshot.packagingSelectedBudIndex, Math.max(0, buds.length - 1));
    const baggieCount =
      snapshot.hotbar.reduce(
        (sum, item) => (item?.id === "pkg:baggie" ? sum + item.quantity : sum),
        0,
      ) +
      snapshot.backpack.reduce(
        (sum, item) => (item.id === "pkg:baggie" ? sum + item.quantity : sum),
        0,
      );
    const jarCount =
      snapshot.hotbar.reduce(
        (sum, item) => (item?.id === "pkg:jar" ? sum + item.quantity : sum),
        0,
      ) +
      snapshot.backpack.reduce(
        (sum, item) => (item.id === "pkg:jar" ? sum + item.quantity : sum),
        0,
      );

    const packBtn = doc.createElement("button");
    packBtn.type = "button";
    packBtn.tabIndex = -1;
    packBtn.className = "s1-primary-btn blue";
    packBtn.dataset["stationAction"] = "package";
    packBtn.textContent =
      snapshot.packagingMode === "jar" ? "PACK GLASS JAR (5×)" : "PACK BAGGIE (1×)";
    packBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onExecutePackage?.(budIdx, snapshot.packagingMode);
    });

    const body = this.buildModalFrame(
      doc,
      modal,
      "PACKAGING STATION",
      `Baggies Owned: ${String(baggieCount)} • Glass Jars Owned: ${String(jarCount)}`,
      inputMode,
      packBtn,
    );

    const grid = doc.createElement("div");
    grid.className = "s1-mix-grid";

    const budCol = doc.createElement("div");
    budCol.className = "s1-mix-col active-col";
    const hdr = doc.createElement("div");
    hdr.className = "s1-guide-title";
    hdr.textContent = "1. SELECT UNPACKAGED BUD";
    budCol.appendChild(hdr);
    if (buds.length === 0) {
      const empty = doc.createElement("div");
      empty.style.color = "#94a3b8";
      empty.style.fontSize = "13px";
      empty.textContent = "No buds in inventory. Harvest mature plants or mix strains first!";
      budCol.appendChild(empty);
    } else {
      for (let i = 0; i < buds.length; i += 1) {
        const entry = buds[i];
        if (!entry) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = i === budIdx ? "s1-list-row selected" : "s1-list-row";
        btn.dataset["packBud"] = String(i);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onSelectPackagingBud?.(i);
        });
        const l = doc.createElement("span");
        l.style.fontWeight = "800";
        l.textContent = entry.item.name;
        const r = doc.createElement("span");
        r.style.color = "#fbbf24";
        r.style.fontWeight = "900";
        r.textContent = `${String(entry.item.quantity)}×`;
        btn.appendChild(l);
        btn.appendChild(r);
        budCol.appendChild(btn);
      }
    }

    const modeCol = doc.createElement("div");
    modeCol.className = "s1-mix-col";
    const mHdr = doc.createElement("div");
    mHdr.className = "s1-guide-title";
    mHdr.style.color = "#38bdf8";
    mHdr.textContent = "2. CONTAINER TYPE";
    modeCol.appendChild(mHdr);

    const modes: readonly {
      readonly id: "baggie" | "jar";
      readonly title: string;
      readonly desc: string;
      readonly count: number;
    }[] = [
      {
        id: "baggie",
        title: "Plastic Baggie (1× Bud)",
        desc: "Best for street samples & standard deals.",
        count: baggieCount,
      },
      {
        id: "jar",
        title: "Glass Jar (5× Buds)",
        desc: "Compact bulk storage for big orders.",
        count: jarCount,
      },
    ];
    for (const m of modes) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = snapshot.packagingMode === m.id ? "s1-list-row selected" : "s1-list-row";
      btn.dataset["packMode"] = m.id;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectPackagingMode?.(m.id);
      });
      const l = doc.createElement("div");
      const t = doc.createElement("div");
      t.style.fontWeight = "900";
      t.textContent = m.title;
      const d = doc.createElement("div");
      d.style.fontSize = "12px";
      d.style.color = "#94a3b8";
      d.textContent = m.desc;
      l.appendChild(t);
      l.appendChild(d);
      const c = doc.createElement("span");
      c.style.fontWeight = "900";
      c.style.color = m.count > 0 ? "#4ade80" : "#f87171";
      c.textContent = `${String(m.count)} left`;
      btn.appendChild(l);
      btn.appendChild(c);
      modeCol.appendChild(btn);
    }

    grid.appendChild(budCol);
    grid.appendChild(modeCol);
    body.appendChild(grid);
  }

  private renderAtmModal(
    doc: Document,
    modal: HTMLDivElement,
    snapshot: ScheduleOneSnapshot,
    inputMode: InputMode,
  ): void {
    const body = this.buildModalFrame(
      doc,
      modal,
      "HYLAND POINT ATM",
      `Cash: $${snapshot.cash.toLocaleString()} • Bank: $${snapshot.bank.toLocaleString()} (Safe from Police Busts)`,
      inputMode,
    );

    const atmOptions: readonly {
      readonly label: string;
      readonly sub: string;
      readonly color: string;
    }[] = [
      { label: "Deposit $50 Cash → Bank", sub: "Move cash to safe bank balance", color: "#4ade80" },
      {
        label: "Deposit $200 Cash → Bank",
        sub: "Great for Albert Hoover seed orders",
        color: "#4ade80",
      },
      {
        label: `Deposit All Cash ($${snapshot.cash.toLocaleString()})`,
        sub: "Protect your street earnings",
        color: "#4ade80",
      },
      { label: "Withdraw $50 Bank → Cash", sub: "Cash for Gas-Mart & Hardware", color: "#38bdf8" },
      {
        label: "Withdraw $200 Bank → Cash",
        sub: "Cash for Skateboard or Sweatshop",
        color: "#38bdf8",
      },
    ];

    for (let i = 0; i < atmOptions.length; i += 1) {
      const opt = atmOptions[i];
      if (!opt) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = i === snapshot.atmSelectedIndex ? "s1-list-row selected" : "s1-list-row";
      btn.dataset["atmOption"] = String(i);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onExecuteAtmAction?.(i);
      });
      const l = doc.createElement("div");
      const t = doc.createElement("div");
      t.style.fontWeight = "900";
      t.style.color = opt.color;
      t.textContent = opt.label;
      const s = doc.createElement("div");
      s.style.fontSize = "12px";
      s.style.color = "#94a3b8";
      s.textContent = opt.sub;
      l.appendChild(t);
      l.appendChild(s);
      btn.appendChild(l);
      body.appendChild(btn);
    }
  }

  private syncDialogueOverlay(snapshot: ScheduleOneSnapshot, inputMode: InputMode): void {
    const doc = this.root?.ownerDocument;
    if (!doc || !this.dialogueWrapEl) {
      return;
    }
    const customer = snapshot.customers.find((c) => c.id === snapshot.dialogueCustomerId);
    const activeDeal = customer?.activeDealId
      ? snapshot.deals.find((d) => d.id === customer.activeDealId && d.status === "accepted")
      : null;

    // Resolve which packaged product will be offered for free sample / quick street pitch
    const selectedItem = snapshot.hotbar[snapshot.selectedSlot];
    const pitchItem =
      selectedItem?.category === "packaged"
        ? selectedItem
        : (snapshot.hotbar.find((i) => i?.category === "packaged") ??
          snapshot.backpack.find((i) => i.category === "packaged") ??
          null);
    const pitchStrain = pitchItem?.strainId
      ? (snapshot.strains.find((s) => s.id === pitchItem.strainId) ?? null)
      : null;

    const sig = `${snapshot.dialogueCustomerId ?? "none"}:${String(snapshot.dialogueSelectedOption)}:${activeDeal?.id ?? "free"}:${pitchStrain ? `${pitchStrain.id}:${String(pitchStrain.askingPrice)}` : "none"}:${snapshot.isCurfew ? "1" : "0"}:${inputMode}`;
    if (sig === this.lastDialogueSig) {
      return;
    }
    this.lastDialogueSig = sig;
    this.dialogueWrapEl.textContent = "";

    if (!customer) {
      return;
    }

    const fav = formatEffectBadge(customer.favoriteEffect);
    const speaker = doc.createElement("div");
    speaker.className = "s1-dialogue-speaker";
    speaker.textContent = `${customer.name} • Trust ${String(customer.relationship)}% • Likes ${fav.icon} ${fav.label}`;

    const line = doc.createElement("div");
    line.className = "s1-dialogue-line";
    line.textContent = activeDeal
      ? `Hey, you got the ${String(activeDeal.quantity)}× ${activeDeal.strainName}?`
      : "Yo, what's good? Got anything fresh on you?";

    const optsWrap = doc.createElement("div");
    optsWrap.className = "s1-dialogue-options";

    const options: readonly string[] = activeDeal
      ? [
          `Yeah — Hand over ${String(activeDeal.quantity)}× ${activeDeal.strainName} (+$${String(activeDeal.offeredPrice)}${snapshot.isCurfew ? " +20% Curfew!" : ""})`,
          "Not yet",
        ]
      : pitchStrain
        ? [
            `Offer Free Sample: ${pitchStrain.name} (Boosts Trust & Mutation)`,
            `Pitch 1× ${pitchStrain.name} for $${String(pitchStrain.askingPrice)}${snapshot.isCurfew ? " +20% Curfew!" : ""}`,
            "Not yet",
          ]
        : [
            "Offer Free Sample (Need Packaged Baggie/Jar)",
            "Pitch 1× Packaged Product (Need Packaged Baggie/Jar)",
            "Not yet",
          ];

    for (let i = 0; i < options.length; i += 1) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className =
        i === snapshot.dialogueSelectedOption ? "s1-dialogue-opt selected" : "s1-dialogue-opt";
      btn.dataset["dialogueOption"] = String(i);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onExecuteDialogueOption?.(i);
      });
      const idx = doc.createElement("span");
      idx.className = "s1-dialogue-idx";
      idx.textContent = `[${String(i + 1)}]`;
      const txt = doc.createElement("span");
      txt.textContent = options[i] ?? "";
      btn.appendChild(idx);
      btn.appendChild(txt);
      optsWrap.appendChild(btn);
    }

    this.dialogueWrapEl.appendChild(speaker);
    this.dialogueWrapEl.appendChild(line);
    this.dialogueWrapEl.appendChild(optsWrap);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.slotDoms.length = 0;
    this.pauseButtons.length = 0;
    this.phoneTabButtons.length = 0;
    this.currentPhoneThreads = [];
    this.root?.remove();
    this.styleEl?.remove();
  }
}
