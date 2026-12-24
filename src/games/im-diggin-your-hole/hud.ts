import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import { DYNAMITE_MAX, GAME_TITLE, LAMP_MAX, VICTORY_VAULT_DEPTH } from "./config.ts";
import type {
  MainMenuOptionView,
  PauseOptionView,
  ShopItemId,
  VictoryOptionView,
} from "./menus.ts";
import type { DigSimulation, GameMode, SimToast } from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

interface ModalButtonRefs {
  readonly id: string;
  readonly btn: HTMLButtonElement;
  readonly titleEl: HTMLElement;
  readonly subEl: HTMLElement | null;
  readonly badgeEl: HTMLElement | null;
  readonly metaEl: HTMLElement | null;
}

const PAUSE_CONTROL_ROWS: readonly {
  readonly action: string;
  readonly tokens: readonly InlineHintToken[];
}[] = [
  { action: "Move", tokens: [{ glyph: "LS" }] },
  { action: "Look", tokens: [{ glyph: "RS" }] },
  { action: "Dig", tokens: [{ glyph: "RT" }] },
  { action: "Jetpack", tokens: [{ glyph: "LT" }] },
  { action: "Jump", tokens: [{ glyph: "A" }] },
  { action: "Open Shed Shop", tokens: [{ glyph: "X" }] },
  { action: "Toggle Headlamp", tokens: [{ glyph: "Y" }] },
  { action: "Surface Winch (Hold)", tokens: [{ glyph: "B" }] },
  { action: "Place Glow Lamp", tokens: [{ glyph: "LB" }] },
  { action: "Throw Dynamite", tokens: [{ glyph: "RB" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
];

const PAUSE_HOW_TO_PLAY_TIPS: readonly {
  readonly title: string;
  readonly colorHex: string;
  readonly tokens: readonly InlineHintToken[];
}[] = [
  {
    title: "DIG & DESCEND",
    colorHex: "#fde047",
    tokens: [
      "Hold ",
      { glyph: "RT" },
      " inside the yard to carve through 5 soil & rock layers down to the 30m 811 Vault.",
    ],
  },
  {
    title: "SELL LOOT & UPGRADE",
    colorHex: "#4ade80",
    tokens: [
      "Press ",
      { glyph: "X" },
      " at the Backyard Shed to cash in treasure and upgrade Shovel, Battery, Pack & Jetpack.",
    ],
  },
  {
    title: "JETPACK, CHARGE & RESCUE",
    colorHex: "#c084fc",
    tokens: [
      "Hold ",
      { glyph: "LT" },
      " to fly up shafts. Recharge on the Solar Pad, or hold ",
      { glyph: "B" },
      " for 1s for Surface Winch Rescue.",
    ],
  },
  {
    title: "LAMPS, TNT & 811 PIPES",
    colorHex: "#fb923c",
    tokens: [
      "Stick Glow Lamps ",
      { glyph: "LB" },
      " in dark tunnels and blast hard rock with TNT ",
      { glyph: "RB" },
      ". Watch for buried pipes!",
    ],
  },
];

const HUD_STYLES = `
.dig-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 2;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
  color: #f3f6fb;
  user-select: none;
  box-sizing: border-box;
}
.dig-hud-root * {
  box-sizing: border-box;
}
.dig-panel {
  background: rgba(12, 16, 24, 0.88);
  border: 2px solid rgba(72, 92, 122, 0.55);
  border-radius: 14px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42);
}
.dig-top-left {
  position: absolute;
  top: 22px;
  left: 26px;
  padding: 12px 18px;
  min-width: 248px;
}
.dig-depth-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
}
.dig-label {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #9aa7bd;
}
.dig-depth-val {
  font-size: 28px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.dig-stratum {
  margin-top: 4px;
  font-size: 14px;
  font-weight: 700;
  color: #5ae077;
}
.dig-detector {
  margin-top: 6px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.6px;
  color: #facc15;
  display: none;
}
.dig-top-right {
  position: absolute;
  top: 22px;
  right: 26px;
  padding: 12px 18px;
  min-width: 260px;
  text-align: right;
}
.dig-cash {
  font-size: 30px;
  font-weight: 900;
  color: #4ade80;
  font-variant-numeric: tabular-nums;
}
.dig-substat {
  margin-top: 4px;
  font-size: 15px;
  font-weight: 700;
  color: #dce4f0;
}
.dig-tool-tag {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 700;
  color: #93c5fd;
}
.dig-bottom-left {
  position: absolute;
  bottom: 24px;
  left: 26px;
  padding: 12px 18px;
  width: 310px;
}
.dig-bar-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.dig-bar-track {
  width: 100%;
  height: 14px;
  background: rgba(255, 255, 255, 0.12);
  border-radius: 7px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.dig-bar-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #16a34a, #4ade80);
  border-radius: 6px;
  transform-origin: left center;
  transform: scaleX(1);
  transition: transform 80ms linear;
}
.dig-consumables {
  display: flex;
  gap: 12px;
  margin-top: 10px;
}
.dig-chip {
  flex: 1;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 9px;
  padding: 6px 10px;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  display: flex;
  justify-content: center;
  align-items: center;
}
.dig-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 18px;
  height: 18px;
  margin-left: -9px;
  margin-top: -9px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.7);
}
.dig-crosshair::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 4px;
  height: 4px;
  margin-left: -2px;
  margin-top: -2px;
  border-radius: 50%;
  background: #ffffff;
}
.dig-prompt {
  position: absolute;
  left: 50%;
  bottom: 112px;
  transform: translateX(-50%);
  padding: 10px 22px;
  font-size: 18px;
  font-weight: 800;
  color: #ffffff;
  background: rgba(14, 24, 18, 0.9);
  border: 2px solid #2ec24f;
  border-radius: 999px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
  display: none;
}
.dig-winch-overlay {
  position: absolute;
  left: 50%;
  top: 56%;
  transform: translate(-50%, -50%);
  min-width: 288px;
  padding: 12px 18px;
  background: rgba(12, 16, 24, 0.94);
  border: 2px solid #f59e0b;
  border-radius: 14px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
  display: none;
}
.dig-winch-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  margin-bottom: 8px;
}
.dig-winch-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #fbbf24;
}
.dig-winch-fee {
  font-size: 13px;
  font-weight: 900;
  color: #f8fafc;
  font-variant-numeric: tabular-nums;
}
.dig-winch-track {
  width: 100%;
  height: 10px;
  background: rgba(255, 255, 255, 0.14);
  border-radius: 5px;
  overflow: hidden;
}
.dig-winch-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(0);
  background: linear-gradient(90deg, #f59e0b, #facc15);
  border-radius: 5px;
}
.dig-toast {
  position: absolute;
  left: 50%;
  top: 26px;
  transform: translateX(-50%);
  padding: 10px 22px;
  max-width: 620px;
  text-align: center;
  font-size: 16px;
  font-weight: 800;
  border-radius: 12px;
  background: rgba(12, 16, 24, 0.88);
  border: 2px solid #38bdf8;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  display: none;
}
.dig-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(6, 9, 14, 0.72);
  display: none;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}
.dig-modal-backdrop.dig-sidebar-backdrop {
  background: linear-gradient(
    90deg,
    rgba(8, 12, 20, 0.74) 0%,
    rgba(8, 12, 20, 0.34) 36%,
    rgba(8, 12, 20, 0) 68%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.dig-modal-backdrop.dig-pause-backdrop {
  background: linear-gradient(
    90deg,
    rgba(8, 12, 20, 0.8) 0%,
    rgba(8, 12, 20, 0.56) 45%,
    rgba(8, 12, 20, 0.44) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.dig-modal {
  width: 680px;
  max-height: 688px;
  padding: 20px 26px;
  background: linear-gradient(180deg, #161f2e 0%, #0f1520 100%);
  border: 2.5px solid #2ec24f;
  border-radius: 20px;
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.7);
}
.dig-modal.dig-sidebar-modal {
  width: 100%;
  height: 100%;
  max-height: none;
  padding: 48px 56px 52px;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.dig-modal.dig-pause-modal {
  width: 100%;
  height: 100%;
  max-height: none;
  padding: 48px 48px 52px 56px;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 36px;
}
.dig-pause-left {
  width: 310px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.dig-pause-guide {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  align-self: center;
}
.dig-guide-card {
  background: rgba(15, 23, 42, 0.94);
  border: 1.5px solid rgba(71, 85, 105, 0.9);
  border-radius: 14px;
  padding: 22px 24px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
}
.dig-guide-heading {
  text-align: center;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 1px;
  margin-bottom: 18px;
}
.dig-guide-heading.controls {
  color: #fde047;
}
.dig-guide-heading.howto {
  color: #38bdf8;
}
.dig-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dig-ctrl-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dig-ctrl-action {
  font-size: 16px;
  font-weight: 700;
  color: #f1f5f9;
  white-space: nowrap;
}
.dig-ctrl-dots {
  flex: 1;
  border-bottom: 2px dotted rgba(148, 163, 184, 0.25);
  transform: translateY(2px);
}
.dig-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #94a3b8;
  font-size: 14px;
  font-weight: 700;
}
.dig-tip-list {
  display: flex;
  flex-direction: column;
  gap: 15px;
}
.dig-tip-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.7px;
  margin-bottom: 4px;
}
.dig-tip-body {
  font-size: 14.5px;
  font-weight: 600;
  color: #cbd5e1;
  line-height: 1.48;
}
.dig-sidebar-title {
  font-size: 52px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #ffffff;
  line-height: 1.06;
  text-shadow: 0 4px 20px rgba(0, 0, 0, 0.75);
}
.dig-sidebar-menu {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.dig-sidebar-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.dig-sidebar-btn {
  width: 310px;
  min-height: 54px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  border-radius: 12px;
  background: rgba(12, 18, 28, 0.92);
  border: 2px solid rgba(148, 163, 184, 0.35);
  color: #f1f5f9;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.38);
}
.dig-sidebar-btn .dig-btn-price {
  font-size: 13px;
  padding: 3px 10px;
  min-width: 66px;
}
.dig-sidebar-btn.selected {
  background: rgba(20, 62, 34, 0.92);
  border-color: #2ec24f;
  box-shadow: 0 0 22px rgba(46, 194, 79, 0.34);
}
.dig-save-meta {
  padding: 10px 16px;
  border-radius: 10px;
  background: rgba(12, 18, 28, 0.9);
  border: 1.5px solid rgba(148, 163, 184, 0.32);
  color: #dce4f0;
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
}
.dig-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
}
.dig-modal-title {
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #ffffff;
}
.dig-modal-cash {
  font-size: 24px;
  font-weight: 900;
  color: #4ade80;
}
.dig-menu-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dig-menu-btn {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 9px 15px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.045);
  border: 2px solid rgba(100, 116, 139, 0.35);
  color: #f1f5f9;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.dig-menu-btn.selected {
  background: rgba(46, 194, 79, 0.18);
  border-color: #2ec24f;
  box-shadow: 0 0 18px rgba(46, 194, 79, 0.28);
}
.dig-menu-btn.disabled {
  opacity: 0.58;
}
.dig-btn-title {
  font-size: 18px;
  font-weight: 800;
}
.dig-btn-sub {
  font-size: 13px;
  font-weight: 600;
  color: #9aa7bd;
  margin-top: 2px;
}
.dig-btn-price {
  font-size: 17px;
  font-weight: 900;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(46, 194, 79, 0.2);
  color: #5ae077;
  min-width: 84px;
  text-align: center;
}
.dig-btn-price.muted {
  background: rgba(148, 163, 184, 0.16);
  color: #94a3b8;
}
.dig-modal-footer {
  margin-top: 16px;
  font-size: 14px;
  font-weight: 700;
  color: #9aa7bd;
  text-align: center;
}
.dig-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-bottom: 18px;
}
.dig-stat-card {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 11px;
  padding: 10px 14px;
}
.dig-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #facc15;
  margin-top: 2px;
}
.dig-gameplay-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
`;

export class DigHud {
  private readonly root: HTMLElement | null = null;
  private readonly styleEl: HTMLElement | null = null;
  private readonly gameplayHudEl: HTMLElement | null = null;

  private readonly depthValEl: HTMLElement | null = null;
  private readonly stratumEl: HTMLElement | null = null;
  private readonly detectorEl: HTMLElement | null = null;
  private readonly cashEl: HTMLElement | null = null;
  private readonly packEl: HTMLElement | null = null;
  private readonly toolEl: HTMLElement | null = null;
  private readonly batteryLabelEl: HTMLElement | null = null;
  private readonly batteryFillEl: HTMLElement | null = null;
  private readonly lampCountEl: HTMLElement | null = null;
  private readonly dynCountEl: HTMLElement | null = null;
  private readonly crosshairEl: HTMLElement | null = null;
  private readonly promptEl: HTMLElement | null = null;
  private readonly winchOverlayEl: HTMLElement | null = null;
  private readonly winchFeeEl: HTMLElement | null = null;
  private readonly winchFillEl: HTMLElement | null = null;
  private readonly toastEl: HTMLElement | null = null;
  private readonly modalBackdropEl: HTMLElement | null = null;
  private readonly modalContentEl: HTMLElement | null = null;

  // Persistent modal DOM refs for zero-churn in-place reconciliation
  private renderedModalKey = "";
  private modalHeaderValueEl: HTMLElement | null = null;
  private modalFooterEl: HTMLElement | null = null;
  private modalButtons: ModalButtonRefs[] = [];
  private victoryStatEls: HTMLElement[] = [];

  // Cached raw primitive values to guarantee zero per-frame DOM mutations or string churn
  private lastDepthTenths = -1;
  private lastStratumKey = "";
  private lastDetTenths = -2;
  private lastDetClose = false;
  private lastCash = -1;
  private lastPackCount = -1;
  private lastPackCap = -1;
  private lastPackVal = -1;
  private lastShovelTierIdx = -1;
  private lastBatPct = -1;
  private lastOnCharger = false;
  private lastBatTone = -1;
  private lastLamps = -1;
  private lastDynamite = -1;
  private lastCrosshairState = -1;
  private lastPromptKind = -1;
  private lastWinchVisible = false;
  private lastWinchPct = -1;
  private lastWinchFee = -1;
  private lastToastRef: SimToast | null = null;
  private lastToastVisible = false;
  private lastMode: GameMode | null = null;
  private lastModalGamepad = false;
  private lastMenuSelected = -1;
  private lastMenuSaveRef: DigSimulation["saveSummary"] = null;
  private lastMenuHasSave = false;
  private lastShopSelected = -1;
  private lastShopCash = -1;
  private lastShopPackLen = -1;
  private lastShopPackVal = -1;
  private lastShopShovel = -1;
  private lastShopBattery = -1;
  private lastShopBackpack = -1;
  private lastShopJetpack = -1;
  private lastShopHeadlamp = false;
  private lastShopDynamite = -1;
  private lastShopLamps = -1;
  private lastPauseSelected = -1;
  private lastPauseSaved = false;
  private lastVictorySelected = -1;
  private lastVictoryDepthTenths = -1;
  private lastVictoryTreasures = -1;
  private lastVictoryEarned = -1;
  private lastVictoryPipes = -1;

  constructor(
    private readonly container: HTMLElement,
    private readonly sim: DigSimulation,
  ) {
    const doc = container.ownerDocument;
    const probe = doc.createElement("div");
    // Gracefully skip DOM HUD inside minimal Node/Vitest stub containers
    if (typeof probe.appendChild !== "function" || typeof probe.addEventListener !== "function") {
      return;
    }

    const styleEl = doc.createElement("style");
    styleEl.textContent = HUD_STYLES;
    container.appendChild(styleEl);
    this.styleEl = styleEl;

    const root = doc.createElement("div");
    root.className = "dig-hud-root";
    root.dataset["hud"] = "im-diggin-your-hole";
    this.root = root;

    const gameplayHudEl = this.makeEl(doc, "div", "dig-gameplay-hud");
    root.appendChild(gameplayHudEl);
    this.gameplayHudEl = gameplayHudEl;

    // Top-left: Depth & Stratum
    const topLeft = this.makeEl(doc, "div", "dig-panel dig-top-left");
    const depthRow = this.makeEl(doc, "div", "dig-depth-row");
    const depthLabel = this.makeEl(doc, "span", "dig-label", "DEPTH");
    const depthVal = this.makeEl(doc, "span", "dig-depth-val", "0.0m");
    depthRow.appendChild(depthLabel);
    depthRow.appendChild(depthVal);
    const stratumEl = this.makeEl(doc, "div", "dig-stratum", "Backyard Topsoil");
    const detectorEl = this.makeEl(doc, "div", "dig-detector", "");
    topLeft.appendChild(depthRow);
    topLeft.appendChild(stratumEl);
    topLeft.appendChild(detectorEl);
    gameplayHudEl.appendChild(topLeft);
    this.depthValEl = depthVal;
    this.stratumEl = stratumEl;
    this.detectorEl = detectorEl;

    // Top-right: Cash, Backpack, Tool
    const topRight = this.makeEl(doc, "div", "dig-panel dig-top-right");
    const cashEl = this.makeEl(doc, "div", "dig-cash", "$0");
    const packEl = this.makeEl(doc, "div", "dig-substat", "PACK 0 / 6");
    const toolEl = this.makeEl(doc, "div", "dig-tool-tag", "Rusty Shovel (Tier 1)");
    topRight.appendChild(cashEl);
    topRight.appendChild(packEl);
    topRight.appendChild(toolEl);
    gameplayHudEl.appendChild(topRight);
    this.cashEl = cashEl;
    this.packEl = packEl;
    this.toolEl = toolEl;

    // Bottom-left: Battery & Consumables
    const bottomLeft = this.makeEl(doc, "div", "dig-panel dig-bottom-left");
    const barHeader = this.makeEl(doc, "div", "dig-bar-header");
    const barTitle = this.makeEl(doc, "span", "dig-label", "BATTERY");
    const batteryLabelEl = this.makeEl(doc, "span", "dig-label", "100%");
    barHeader.appendChild(barTitle);
    barHeader.appendChild(batteryLabelEl);
    const barTrack = this.makeEl(doc, "div", "dig-bar-track");
    const batteryFillEl = this.makeEl(doc, "div", "dig-bar-fill");
    barTrack.appendChild(batteryFillEl);
    const consumables = this.makeEl(doc, "div", "dig-consumables");
    const lampChip = this.makeEl(doc, "div", "dig-chip");
    const lampCountEl = this.makeEl(doc, "span", "", "Lamp 2/12");
    lampChip.appendChild(lampCountEl);
    const dynChip = this.makeEl(doc, "div", "dig-chip");
    const dynCountEl = this.makeEl(doc, "span", "", "TNT 1/9");
    dynChip.appendChild(dynCountEl);
    consumables.appendChild(lampChip);
    consumables.appendChild(dynChip);
    bottomLeft.appendChild(barHeader);
    bottomLeft.appendChild(barTrack);
    bottomLeft.appendChild(consumables);
    gameplayHudEl.appendChild(bottomLeft);
    this.batteryLabelEl = batteryLabelEl;
    this.batteryFillEl = batteryFillEl;
    this.lampCountEl = lampCountEl;
    this.dynCountEl = dynCountEl;

    // Center crosshair, prompt & toast
    const crosshairEl = this.makeEl(doc, "div", "dig-crosshair");
    gameplayHudEl.appendChild(crosshairEl);
    this.crosshairEl = crosshairEl;

    const promptEl = this.makeEl(doc, "div", "dig-prompt", "");
    gameplayHudEl.appendChild(promptEl);
    this.promptEl = promptEl;

    const winchOverlayEl = this.makeEl(doc, "div", "dig-winch-overlay");
    winchOverlayEl.dataset["winchProgress"] = "true";
    const winchHeader = this.makeEl(doc, "div", "dig-winch-header");
    winchHeader.appendChild(this.makeEl(doc, "span", "dig-winch-title", "SURFACE WINCH RESCUE"));
    const winchFeeEl = this.makeEl(doc, "span", "dig-winch-fee", "FREE");
    winchHeader.appendChild(winchFeeEl);
    const winchTrack = this.makeEl(doc, "div", "dig-winch-track");
    const winchFillEl = this.makeEl(doc, "div", "dig-winch-fill");
    winchTrack.appendChild(winchFillEl);
    winchOverlayEl.appendChild(winchHeader);
    winchOverlayEl.appendChild(winchTrack);
    gameplayHudEl.appendChild(winchOverlayEl);
    this.winchOverlayEl = winchOverlayEl;
    this.winchFeeEl = winchFeeEl;
    this.winchFillEl = winchFillEl;

    const toastEl = this.makeEl(doc, "div", "dig-toast", "");
    root.appendChild(toastEl);
    this.toastEl = toastEl;

    // Modal backdrop & container
    const modalBackdropEl = this.makeEl(doc, "div", "dig-modal-backdrop");
    const modalContentEl = this.makeEl(doc, "div", "dig-modal");
    modalBackdropEl.appendChild(modalContentEl);
    root.appendChild(modalBackdropEl);
    this.modalBackdropEl = modalBackdropEl;
    this.modalContentEl = modalContentEl;

    container.appendChild(root);
    this.resize(container.clientWidth || LOGICAL_W, container.clientHeight || LOGICAL_H);
  }

  private makeEl(doc: Document, tag: string, className: string, text?: string): HTMLElement {
    const el = doc.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (text !== undefined) {
      el.textContent = text;
    }
    return el;
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (!this.root) return;
    const scale = Math.min(fittedWidth / LOGICAL_W, fittedHeight / LOGICAL_H);
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  update(gamepadConnected: boolean): void {
    if (!this.root) return;

    const mode = this.sim.mode;
    const isSidebar = mode === "menu" || mode === "paused";

    // Toast notification (shown across gameplay and menu/pause modals, e.g. Save feedback)
    const toast = this.sim.toast;
    const toastVisible = toast !== null;
    if ((toast !== this.lastToastRef || toastVisible !== this.lastToastVisible) && this.toastEl) {
      if (toast) {
        this.toastEl.textContent = toast.text;
        this.toastEl.style.display = "block";
        this.toastEl.style.borderColor =
          toast.tone === "success"
            ? "#2ec24f"
            : toast.tone === "warn"
              ? "#f59e0b"
              : toast.tone === "comic"
                ? "#facc15"
                : "#38bdf8";
      } else {
        this.toastEl.style.display = "none";
      }
      this.lastToastRef = toast;
      this.lastToastVisible = toastVisible;
    }

    // Skip gameplay HUD reconciliation while hidden behind full-screen Menu / Pause sidebars
    if (!isSidebar) {
      this.updateGameplayHud(mode);
    }

    // Modals (Main Menu / Shop / Pause / Victory)
    this.syncModal(gamepadConnected);
  }

  private updateGameplayHud(mode: GameMode): void {
    // Depth & Stratum
    const depth = this.sim.getPlayerDepth();
    const depthTenths = Math.round(depth * 10);
    if (depthTenths !== this.lastDepthTenths && this.depthValEl) {
      this.depthValEl.textContent = `${(depthTenths / 10).toFixed(1)}m / ${String(Math.round(VICTORY_VAULT_DEPTH))}m`;
      this.lastDepthTenths = depthTenths;
    }

    const isSurface = depth < 0.4;
    const stratum = isSurface ? null : this.sim.getCurrentStratum();
    const stratumKey = stratum ? stratum.id : "surface";
    if (stratumKey !== this.lastStratumKey && this.stratumEl) {
      this.stratumEl.textContent = stratum
        ? `${stratum.name} (Tier ${String(stratum.hardness)})`
        : "Backyard Surface";
      this.lastStratumKey = stratumKey;
    }

    const detDist = this.sim.nearestHiddenLootDist;
    const detActive = detDist !== null && depth > 0.3;
    const detTenths = detActive ? Math.round(detDist * 10) : -1;
    const detClose = detActive && detDist < 2.2;
    if ((detTenths !== this.lastDetTenths || detClose !== this.lastDetClose) && this.detectorEl) {
      if (detTenths >= 0) {
        const distStr = (detTenths / 10).toFixed(1);
        this.detectorEl.textContent = detClose
          ? `SCANNER: TREASURE RIGHT HERE (${distStr}m)`
          : `SCANNER: SIGNAL ${distStr}m`;
        this.detectorEl.style.display = "block";
      } else {
        this.detectorEl.textContent = "";
        this.detectorEl.style.display = "none";
      }
      this.lastDetTenths = detTenths;
      this.lastDetClose = detClose;
    }

    // Cash, Backpack & Tool
    const cash = this.sim.cash;
    if (cash !== this.lastCash && this.cashEl) {
      this.cashEl.textContent = `$${String(cash)}`;
      this.lastCash = cash;
    }

    const packCount = this.sim.backpack.length;
    const packCap = this.sim.getBackpackTier().capacity;
    const packVal = this.sim.getBackpackValue();
    if (
      (packCount !== this.lastPackCount ||
        packCap !== this.lastPackCap ||
        packVal !== this.lastPackVal) &&
      this.packEl
    ) {
      this.packEl.textContent =
        packVal > 0
          ? `PACK ${String(packCount)} / ${String(packCap)}  (+$${String(packVal)})`
          : `PACK ${String(packCount)} / ${String(packCap)}`;
      this.lastPackCount = packCount;
      this.lastPackCap = packCap;
      this.lastPackVal = packVal;
    }

    const shovel = this.sim.getShovelTier();
    const shovelTierIdx = this.sim.shovelTierIdx;
    if (shovelTierIdx !== this.lastShovelTierIdx && this.toolEl) {
      this.toolEl.textContent = `${shovel.name} · Tier ${String(shovel.tier)}`;
      this.lastShovelTierIdx = shovelTierIdx;
    }

    // Battery bar
    const batCap = this.sim.getBatteryTier().capacity;
    const batPct = Math.max(0, Math.min(100, Math.round((this.sim.battery / batCap) * 100)));
    const onCharger = this.sim.onChargerPad;
    const charging = onCharger && batPct < 100;
    if ((batPct !== this.lastBatPct || charging !== this.lastOnCharger) && this.batteryLabelEl) {
      this.batteryLabelEl.textContent = charging
        ? `${String(batPct)}% · CHARGING`
        : `${String(batPct)}%`;
      this.lastOnCharger = charging;
    }
    if (batPct !== this.lastBatPct && this.batteryFillEl) {
      this.batteryFillEl.style.transform = `scaleX(${String(batPct / 100)})`;
      this.lastBatPct = batPct;
    }
    const batTone = batPct <= 18 ? 0 : batPct <= 45 ? 1 : 2;
    if (batTone !== this.lastBatTone && this.batteryFillEl) {
      this.batteryFillEl.style.background =
        batTone === 0
          ? "linear-gradient(90deg, #dc2626, #f87171)"
          : batTone === 1
            ? "linear-gradient(90deg, #d97706, #fbbf24)"
            : "linear-gradient(90deg, #16a34a, #4ade80)";
      this.lastBatTone = batTone;
    }

    // Consumables (counts only — no keybind clutter)
    const lamps = this.sim.lamps;
    if (lamps !== this.lastLamps && this.lampCountEl) {
      this.lampCountEl.textContent = `Lamp ${String(lamps)}/${String(LAMP_MAX)}`;
      this.lastLamps = lamps;
    }
    const dynamite = this.sim.dynamite;
    if (dynamite !== this.lastDynamite && this.dynCountEl) {
      this.dynCountEl.textContent = `TNT ${String(dynamite)}/${String(DYNAMITE_MAX)}`;
      this.lastDynamite = dynamite;
    }

    // Crosshair state (0 = hidden, 1 = neutral, 2 = dig, 3 = blocked)
    const target = this.sim.currentTarget;
    let crossState = 0;
    if (mode === "playing") {
      if (!target) {
        crossState = 1;
      } else if (
        target.insideDigZone &&
        !target.isBedrock &&
        target.stratum.hardness <= shovel.maxHardness &&
        this.sim.battery > 0.01
      ) {
        crossState = 2;
      } else {
        crossState = 3;
      }
    }
    if (crossState !== this.lastCrosshairState && this.crosshairEl) {
      this.crosshairEl.style.display = crossState === 0 ? "none" : "block";
      this.crosshairEl.style.borderColor =
        crossState === 2 ? "#4ade80" : crossState === 3 ? "#f87171" : "rgba(255,255,255,0.8)";
      this.lastCrosshairState = crossState;
    }

    // Contextual center prompt (0 = none, 1 = shop, 2 = charger)
    let promptKind = 0;
    if (mode === "playing") {
      if (this.sim.nearShop) {
        promptKind = 1;
      } else if (onCharger && batPct < 100) {
        promptKind = 2;
      }
    }
    if (promptKind !== this.lastPromptKind && this.promptEl) {
      if (promptKind === 1) {
        this.promptEl.textContent = "Press X — Open Backyard Shed Shop";
        this.promptEl.style.display = "block";
      } else if (promptKind === 2) {
        this.promptEl.textContent = "Solar Charger Pad Active — Recharging Battery...";
        this.promptEl.style.display = "block";
      } else {
        this.promptEl.textContent = "";
        this.promptEl.style.display = "none";
      }
      this.lastPromptKind = promptKind;
    }

    // Center-screen hold-B Surface Winch Rescue progress bar
    const winchProgress = mode === "playing" ? this.sim.getWinchHoldProgress() : 0;
    const winchVisible = winchProgress > 0;
    if (winchVisible !== this.lastWinchVisible && this.winchOverlayEl) {
      this.winchOverlayEl.style.display = winchVisible ? "block" : "none";
      this.lastWinchVisible = winchVisible;
    }
    if (winchVisible) {
      const pct = Math.round(winchProgress * 100);
      if (pct !== this.lastWinchPct && this.winchFillEl) {
        this.winchFillEl.style.transform = `scaleX(${String(pct / 100)})`;
        this.lastWinchPct = pct;
      }
      const fee = this.sim.getWinchFee();
      if (fee !== this.lastWinchFee && this.winchFeeEl) {
        this.winchFeeEl.textContent = fee > 0 ? `-$${String(fee)}` : "FREE";
        this.lastWinchFee = fee;
      }
    }
  }

  private syncModal(gamepadConnected: boolean): void {
    if (!this.modalBackdropEl || !this.modalContentEl) return;

    const mode = this.sim.mode;
    const isSidebar = mode === "menu" || mode === "paused";
    if (this.gameplayHudEl) {
      const expectedDisplay = isSidebar ? "none" : "block";
      if (this.gameplayHudEl.style.display !== expectedDisplay) {
        this.gameplayHudEl.style.display = expectedDisplay;
      }
    }

    if (mode === "playing") {
      if (this.lastMode !== "playing") {
        this.modalBackdropEl.style.display = "none";
        this.lastMode = "playing";
      }
      return;
    }

    const backdropClass =
      mode === "menu"
        ? "dig-modal-backdrop dig-sidebar-backdrop"
        : mode === "paused"
          ? "dig-modal-backdrop dig-pause-backdrop"
          : "dig-modal-backdrop";
    if (this.modalBackdropEl.className !== backdropClass) {
      this.modalBackdropEl.className = backdropClass;
    }
    const modalClass =
      mode === "menu"
        ? "dig-modal dig-sidebar-modal"
        : mode === "paused"
          ? "dig-modal dig-pause-modal"
          : "dig-modal";
    if (this.modalContentEl.className !== modalClass) {
      this.modalContentEl.className = modalClass;
    }

    const modeChanged = this.lastMode !== mode;
    let changed = modeChanged;

    if (mode === "menu") {
      const hasSave = this.sim.saveSummary !== null;
      if (
        this.sim.menuSelectedIndex !== this.lastMenuSelected ||
        this.sim.saveSummary !== this.lastMenuSaveRef ||
        hasSave !== this.lastMenuHasSave
      ) {
        changed = true;
        this.lastMenuSelected = this.sim.menuSelectedIndex;
        this.lastMenuSaveRef = this.sim.saveSummary;
        this.lastMenuHasSave = hasSave;
      }
    } else if (mode === "shop") {
      const packVal = this.sim.getBackpackValue();
      if (
        this.sim.shopSelectedIndex !== this.lastShopSelected ||
        this.sim.cash !== this.lastShopCash ||
        this.sim.backpack.length !== this.lastShopPackLen ||
        packVal !== this.lastShopPackVal ||
        this.sim.shovelTierIdx !== this.lastShopShovel ||
        this.sim.batteryTierIdx !== this.lastShopBattery ||
        this.sim.backpackTierIdx !== this.lastShopBackpack ||
        this.sim.jetpackTierIdx !== this.lastShopJetpack ||
        this.sim.headlampOwned !== this.lastShopHeadlamp ||
        this.sim.dynamite !== this.lastShopDynamite ||
        this.sim.lamps !== this.lastShopLamps
      ) {
        changed = true;
        this.lastShopSelected = this.sim.shopSelectedIndex;
        this.lastShopCash = this.sim.cash;
        this.lastShopPackLen = this.sim.backpack.length;
        this.lastShopPackVal = packVal;
        this.lastShopShovel = this.sim.shovelTierIdx;
        this.lastShopBattery = this.sim.batteryTierIdx;
        this.lastShopBackpack = this.sim.backpackTierIdx;
        this.lastShopJetpack = this.sim.jetpackTierIdx;
        this.lastShopHeadlamp = this.sim.headlampOwned;
        this.lastShopDynamite = this.sim.dynamite;
        this.lastShopLamps = this.sim.lamps;
      }
    } else if (mode === "paused") {
      if (
        this.sim.pauseSelectedIndex !== this.lastPauseSelected ||
        this.sim.saveJustConfirmed !== this.lastPauseSaved
      ) {
        changed = true;
        this.lastPauseSelected = this.sim.pauseSelectedIndex;
        this.lastPauseSaved = this.sim.saveJustConfirmed;
      }
    } else {
      const maxDepthTenths = Math.round(this.sim.stats.maxDepth * 10);
      if (
        gamepadConnected !== this.lastModalGamepad ||
        this.sim.victorySelectedIndex !== this.lastVictorySelected ||
        maxDepthTenths !== this.lastVictoryDepthTenths ||
        this.sim.stats.treasuresCollected !== this.lastVictoryTreasures ||
        this.sim.stats.totalCashEarned !== this.lastVictoryEarned ||
        this.sim.stats.pipesNicked !== this.lastVictoryPipes
      ) {
        changed = true;
        this.lastModalGamepad = gamepadConnected;
        this.lastVictorySelected = this.sim.victorySelectedIndex;
        this.lastVictoryDepthTenths = maxDepthTenths;
        this.lastVictoryTreasures = this.sim.stats.treasuresCollected;
        this.lastVictoryEarned = this.sim.stats.totalCashEarned;
        this.lastVictoryPipes = this.sim.stats.pipesNicked;
      }
    }

    if (!changed) {
      return;
    }

    this.lastMode = mode;
    this.modalBackdropEl.style.display = "flex";
    const doc = this.container.ownerDocument;

    if (mode === "menu") {
      this.reconcileMainMenuModal(doc);
    } else if (mode === "shop") {
      this.reconcileShopModal(doc);
    } else if (mode === "paused") {
      this.reconcilePauseModal(doc);
    } else {
      this.reconcileVictoryModal(doc, gamepadConnected);
    }
  }

  private resetModalContainer(key: string): void {
    this.renderedModalKey = key;
    this.modalHeaderValueEl = null;
    this.modalFooterEl = null;
    this.modalButtons = [];
    this.victoryStatEls = [];
    this.modalContentEl?.replaceChildren();
  }

  private reconcileMainMenuModal(doc: Document): void {
    if (!this.modalContentEl) return;
    const options = this.sim.getMainMenuOptions();
    const modalKey = `menu:${this.sim.saveSummary ? "save" : "nosave"}`;

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      this.modalContentEl.appendChild(
        this.makeEl(doc, "div", "dig-sidebar-title", `${GAME_TITLE} 🥴`),
      );

      const list = this.makeEl(doc, "div", "dig-sidebar-menu");
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const row = this.makeEl(doc, "div", "dig-sidebar-row");
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "dig-sidebar-btn";
        btn.dataset["menuOption"] = opt.id;

        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        btn.appendChild(titleEl);
        row.appendChild(btn);

        const metaEl =
          opt.id === "load" ? this.makeEl(doc, "div", "dig-save-meta", opt.saveMeta) : null;
        if (metaEl) {
          row.appendChild(metaEl);
        }

        const optId: MainMenuOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.setMenuSelectedIndex(idx);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.menuSelectedIndex = idx;
          this.sim.activateMainMenuOption(optId);
        });

        list.appendChild(row);
        this.modalButtons.push({ id: opt.id, btn, titleEl, subEl: null, badgeEl: null, metaEl });
      }
      this.modalContentEl.appendChild(list);
    }

    // In-place reconciliation (zero DOM tear-down on focus/hover/save-summary updates)
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const ref = this.modalButtons[i];
      if (!opt || !ref) continue;
      const selected = i === this.sim.menuSelectedIndex;
      const cls = `dig-sidebar-btn${selected ? " selected" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
      if (ref.titleEl.textContent !== opt.label) ref.titleEl.textContent = opt.label;
      if (ref.metaEl && ref.metaEl.textContent !== opt.saveMeta) {
        ref.metaEl.textContent = opt.saveMeta;
      }
    }
  }

  private reconcileShopModal(doc: Document): void {
    if (!this.modalContentEl) return;
    const items = this.sim.getShopItems();
    const modalKey = "shop";

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      const header = this.makeEl(doc, "div", "dig-modal-header");
      header.appendChild(this.makeEl(doc, "div", "dig-modal-title", "BACKYARD SHED SHOP"));
      const cashEl = this.makeEl(doc, "div", "dig-modal-cash", "");
      header.appendChild(cashEl);
      this.modalContentEl.appendChild(header);
      this.modalHeaderValueEl = cashEl;

      const list = this.makeEl(doc, "div", "dig-menu-list");
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (!item) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "dig-menu-btn";
        btn.dataset["shopItem"] = item.id;

        const left = this.makeEl(doc, "div", "");
        const titleEl = this.makeEl(doc, "div", "dig-btn-title", item.title);
        const subEl = this.makeEl(doc, "div", "dig-btn-sub", item.subtitle);
        left.appendChild(titleEl);
        left.appendChild(subEl);

        const badgeEl = this.makeEl(doc, "div", "dig-btn-price", item.priceLabel);
        btn.appendChild(left);
        btn.appendChild(badgeEl);

        const itemId: ShopItemId = item.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.setShopSelectedIndex(idx);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.shopSelectedIndex = idx;
          this.sim.activateShopItem(itemId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: item.id, btn, titleEl, subEl, badgeEl, metaEl: null });
      }
      this.modalContentEl.appendChild(list);
    }

    const headerCash = `$${String(this.sim.cash)}`;
    if (this.modalHeaderValueEl && this.modalHeaderValueEl.textContent !== headerCash) {
      this.modalHeaderValueEl.textContent = headerCash;
    }

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const ref = this.modalButtons[i];
      if (!item || !ref) continue;
      const selected = i === this.sim.shopSelectedIndex;
      const cls = `dig-menu-btn${selected ? " selected" : ""}${!item.canAfford ? " disabled" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
      if (ref.titleEl.textContent !== item.title) ref.titleEl.textContent = item.title;
      if (ref.subEl && ref.subEl.textContent !== item.subtitle) {
        ref.subEl.textContent = item.subtitle;
      }
      if (ref.badgeEl) {
        const priceCls = `dig-btn-price${item.canAfford ? "" : " muted"}`;
        if (ref.badgeEl.className !== priceCls) ref.badgeEl.className = priceCls;
        if (ref.badgeEl.textContent !== item.priceLabel) {
          ref.badgeEl.textContent = item.priceLabel;
        }
      }
    }
  }

  private buildPauseGuide(doc: Document): HTMLElement {
    const guide = this.makeEl(doc, "div", "dig-pause-guide");
    guide.dataset["pauseGuide"] = "true";

    // Left card: Xbox Controls Map (uses shared flat SVG icons from src/shared/assets/xbox-icons/)
    const ctrlCard = this.makeEl(doc, "div", "dig-guide-card");
    ctrlCard.appendChild(this.makeEl(doc, "div", "dig-guide-heading controls", "CONTROLS"));
    const ctrlList = this.makeEl(doc, "div", "dig-ctrl-list");
    for (const row of PAUSE_CONTROL_ROWS) {
      const rowEl = this.makeEl(doc, "div", "dig-ctrl-row");
      rowEl.appendChild(this.makeEl(doc, "span", "dig-ctrl-action", row.action));
      rowEl.appendChild(this.makeEl(doc, "span", "dig-ctrl-dots"));
      const keysEl = this.makeEl(doc, "span", "dig-ctrl-keys");
      appendInlineHintElements(doc, keysEl, row.tokens, { sizePx: 25 });
      rowEl.appendChild(keysEl);
      ctrlList.appendChild(rowEl);
    }
    ctrlCard.appendChild(ctrlList);
    guide.appendChild(ctrlCard);

    // Right card: How To Play
    const howCard = this.makeEl(doc, "div", "dig-guide-card");
    howCard.appendChild(this.makeEl(doc, "div", "dig-guide-heading howto", "HOW TO PLAY"));
    const tipList = this.makeEl(doc, "div", "dig-tip-list");
    for (const tip of PAUSE_HOW_TO_PLAY_TIPS) {
      const tipEl = this.makeEl(doc, "div", "");
      const titleEl = this.makeEl(doc, "div", "dig-tip-title", tip.title);
      titleEl.style.color = tip.colorHex;
      const bodyEl = this.makeEl(doc, "div", "dig-tip-body");
      appendInlineHintElements(doc, bodyEl, tip.tokens, { sizePx: 20, inline: true });
      tipEl.appendChild(titleEl);
      tipEl.appendChild(bodyEl);
      tipList.appendChild(tipEl);
    }
    howCard.appendChild(tipList);
    guide.appendChild(howCard);

    return guide;
  }

  private reconcilePauseModal(doc: Document): void {
    if (!this.modalContentEl) return;
    const options = this.sim.getPauseOptions();
    const modalKey = "paused";

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      const leftCol = this.makeEl(doc, "div", "dig-pause-left");
      leftCol.appendChild(this.makeEl(doc, "div", "dig-sidebar-title", "PAUSED"));

      const list = this.makeEl(doc, "div", "dig-sidebar-menu");
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "dig-sidebar-btn";
        btn.dataset["pauseOption"] = opt.id;

        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        btn.appendChild(titleEl);

        const badgeEl =
          opt.id === "save" ? this.makeEl(doc, "div", "dig-btn-price", "SAVED") : null;
        if (badgeEl) {
          badgeEl.style.display = "none";
          btn.appendChild(badgeEl);
        }

        const optId: PauseOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.setPauseSelectedIndex(idx);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.pauseSelectedIndex = idx;
          this.sim.activatePauseOption(optId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: opt.id, btn, titleEl, subEl: null, badgeEl, metaEl: null });
      }
      leftCol.appendChild(list);
      this.modalContentEl.appendChild(leftCol);
      this.modalContentEl.appendChild(this.buildPauseGuide(doc));
    }

    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const ref = this.modalButtons[i];
      if (!opt || !ref) continue;
      const selected = i === this.sim.pauseSelectedIndex;
      const cls = `dig-sidebar-btn${selected ? " selected" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
      if (ref.badgeEl && opt.id === "save") {
        const expectedDisplay = this.sim.saveJustConfirmed ? "" : "none";
        if (ref.badgeEl.style.display !== expectedDisplay) {
          ref.badgeEl.style.display = expectedDisplay;
        }
      }
    }
  }

  private reconcileVictoryModal(doc: Document, gamepadConnected: boolean): void {
    if (!this.modalContentEl) return;
    const options = this.sim.getVictoryOptions();
    const modalKey = "victory";

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      const header = this.makeEl(doc, "div", "dig-modal-header");
      header.appendChild(this.makeEl(doc, "div", "dig-modal-title", "YOU HIT ROCK BOTTOM!"));
      header.appendChild(this.makeEl(doc, "div", "dig-modal-cash", "811 VAULT"));
      this.modalContentEl.appendChild(header);

      const grid = this.makeEl(doc, "div", "dig-stats-grid");
      const statLabels = [
        "MAX DEPTH",
        "TOTAL CASH EARNED",
        "TREASURES FOUND",
        "UTILITY PIPES NICKED",
      ];
      for (const label of statLabels) {
        const card = this.makeEl(doc, "div", "dig-stat-card");
        card.appendChild(this.makeEl(doc, "div", "dig-label", label));
        const valEl = this.makeEl(doc, "div", "dig-stat-val", "");
        card.appendChild(valEl);
        grid.appendChild(card);
        this.victoryStatEls.push(valEl);
      }
      this.modalContentEl.appendChild(grid);

      const list = this.makeEl(doc, "div", "dig-menu-list");
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "dig-menu-btn";
        btn.dataset["victoryOption"] = opt.id;
        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        btn.appendChild(titleEl);

        const optId: VictoryOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.setVictorySelectedIndex(idx);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.victorySelectedIndex = idx;
          this.sim.activateVictoryOption(optId);
        });

        list.appendChild(btn);
        this.modalButtons.push({
          id: opt.id,
          btn,
          titleEl,
          subEl: null,
          badgeEl: null,
          metaEl: null,
        });
      }
      this.modalContentEl.appendChild(list);

      const footer = this.makeEl(doc, "div", "dig-modal-footer", "");
      this.modalContentEl.appendChild(footer);
      this.modalFooterEl = footer;
    }

    const statValues = [
      `${this.sim.stats.maxDepth.toFixed(1)}m`,
      `$${String(this.sim.stats.totalCashEarned)}`,
      String(this.sim.stats.treasuresCollected),
      String(this.sim.stats.pipesNicked),
    ];
    for (let i = 0; i < statValues.length; i += 1) {
      const val = statValues[i];
      const el = this.victoryStatEls[i];
      if (val !== undefined && el && el.textContent !== val) {
        el.textContent = val;
      }
    }

    for (let i = 0; i < options.length; i += 1) {
      const ref = this.modalButtons[i];
      if (!ref) continue;
      const selected = i === this.sim.victorySelectedIndex;
      const cls = `dig-menu-btn${selected ? " selected" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
    }

    const footerText = gamepadConnected
      ? "A Select  ·  B Keep Digging"
      : "Enter or Click Select  ·  Esc Keep Digging";
    if (this.modalFooterEl && this.modalFooterEl.textContent !== footerText) {
      this.modalFooterEl.textContent = footerText;
    }
  }

  dispose(): void {
    this.root?.remove();
    this.styleEl?.remove();
  }
}
