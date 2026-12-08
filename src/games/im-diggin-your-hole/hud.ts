import { DYNAMITE_MAX, GAME_TITLE, LAMP_MAX, VICTORY_VAULT_DEPTH } from "./config.ts";
import type {
  MainMenuOptionView,
  PauseOptionView,
  ShopItemId,
  VictoryOptionView,
} from "./menus.ts";
import type { DigSimulation, GameMode } from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

interface ModalButtonRefs {
  readonly id: string;
  readonly btn: HTMLButtonElement;
  readonly titleEl: HTMLElement;
  readonly subEl: HTMLElement | null;
  readonly badgeEl: HTMLElement | null;
}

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
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f3f6fb;
  user-select: none;
  box-sizing: border-box;
}
.dig-hud-root * {
  box-sizing: border-box;
}
.dig-panel {
  background: rgba(12, 16, 24, 0.78);
  border: 2px solid rgba(72, 92, 122, 0.55);
  border-radius: 14px;
  backdrop-filter: blur(6px);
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
  width: 356px;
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
  transition: width 80ms linear;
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
.dig-bottom-right {
  position: absolute;
  bottom: 24px;
  right: 26px;
  padding: 10px 16px;
  font-size: 14px;
  font-weight: 700;
  color: #cbd5e1;
  letter-spacing: 0.3px;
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
.dig-modal {
  width: 680px;
  max-height: 688px;
  padding: 20px 26px;
  background: linear-gradient(180deg, #161f2e 0%, #0f1520 100%);
  border: 2.5px solid #2ec24f;
  border-radius: 20px;
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.7);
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
.dig-hero-kicker {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #4ade80;
  margin-bottom: 6px;
}
.dig-hero-title {
  font-size: 40px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #ffffff;
  line-height: 1.08;
}
.dig-hero-desc {
  margin-top: 8px;
  margin-bottom: 18px;
  font-size: 15px;
  font-weight: 600;
  color: #cbd5e1;
  line-height: 1.4;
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
  private readonly controlsEl: HTMLElement | null = null;
  private readonly crosshairEl: HTMLElement | null = null;
  private readonly promptEl: HTMLElement | null = null;
  private readonly toastEl: HTMLElement | null = null;
  private readonly modalBackdropEl: HTMLElement | null = null;
  private readonly modalContentEl: HTMLElement | null = null;

  // Persistent modal DOM refs for zero-churn in-place reconciliation
  private renderedModalKey = "";
  private modalHeaderValueEl: HTMLElement | null = null;
  private modalFooterEl: HTMLElement | null = null;
  private modalButtons: ModalButtonRefs[] = [];
  private victoryStatEls: HTMLElement[] = [];

  // Cached values to guarantee zero per-frame DOM mutations when state is unchanged
  private lastDepthText = "";
  private lastStratumText = "";
  private lastDetectorText = "";
  private lastCashText = "";
  private lastPackText = "";
  private lastToolText = "";
  private lastBatteryText = "";
  private lastBatteryPct = -1;
  private lastBatteryColor = "";
  private lastLampText = "";
  private lastDynText = "";
  private lastControlsText = "";
  private lastCrosshairState = "";
  private lastPromptText = "";
  private lastToastSig = "";
  private lastModalSig = "";
  private lastMode: GameMode | null = null;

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
    const lampCountEl = this.makeEl(doc, "span", "", "LAMP: 2");
    lampChip.appendChild(lampCountEl);
    const dynChip = this.makeEl(doc, "div", "dig-chip");
    const dynCountEl = this.makeEl(doc, "span", "", "TNT: 1");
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

    // Bottom-right: Controls strip
    const controlsEl = this.makeEl(doc, "div", "dig-panel dig-bottom-right", "");
    gameplayHudEl.appendChild(controlsEl);
    this.controlsEl = controlsEl;

    // Center crosshair, prompt & toast
    const crosshairEl = this.makeEl(doc, "div", "dig-crosshair");
    gameplayHudEl.appendChild(crosshairEl);
    this.crosshairEl = crosshairEl;

    const promptEl = this.makeEl(doc, "div", "dig-prompt", "");
    gameplayHudEl.appendChild(promptEl);
    this.promptEl = promptEl;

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

    // Depth & Stratum
    const depth = this.sim.getPlayerDepth();
    const depthText = `${depth.toFixed(1)}m / ${String(Math.round(VICTORY_VAULT_DEPTH))}m`;
    if (depthText !== this.lastDepthText && this.depthValEl) {
      this.depthValEl.textContent = depthText;
      this.lastDepthText = depthText;
    }

    const stratum = this.sim.getCurrentStratum();
    const stratumText =
      depth < 0.4 ? "Backyard Surface" : `${stratum.name} (Tier ${String(stratum.hardness)})`;
    if (stratumText !== this.lastStratumText && this.stratumEl) {
      this.stratumEl.textContent = stratumText;
      this.lastStratumText = stratumText;
    }

    const detDist = this.sim.nearestHiddenLootDist;
    const detText =
      detDist !== null && depth > 0.3
        ? detDist < 2.2
          ? `SCANNER: TREASURE RIGHT HERE (${detDist.toFixed(1)}m)`
          : `SCANNER: SIGNAL ${detDist.toFixed(1)}m`
        : "";
    if (detText !== this.lastDetectorText && this.detectorEl) {
      this.detectorEl.textContent = detText;
      this.detectorEl.style.display = detText ? "block" : "none";
      this.lastDetectorText = detText;
    }

    // Cash, Backpack & Tool
    const cashText = `$${String(this.sim.cash)}`;
    if (cashText !== this.lastCashText && this.cashEl) {
      this.cashEl.textContent = cashText;
      this.lastCashText = cashText;
    }

    const packCap = this.sim.getBackpackTier().capacity;
    const packVal = this.sim.getBackpackValue();
    const packText =
      packVal > 0
        ? `PACK ${String(this.sim.backpack.length)} / ${String(packCap)}  (+$${String(packVal)})`
        : `PACK ${String(this.sim.backpack.length)} / ${String(packCap)}`;
    if (packText !== this.lastPackText && this.packEl) {
      this.packEl.textContent = packText;
      this.lastPackText = packText;
    }

    const shovel = this.sim.getShovelTier();
    const toolText = `${shovel.name} · Tier ${String(shovel.tier)}`;
    if (toolText !== this.lastToolText && this.toolEl) {
      this.toolEl.textContent = toolText;
      this.lastToolText = toolText;
    }

    // Battery bar
    const batCap = this.sim.getBatteryTier().capacity;
    const batPct = Math.max(0, Math.min(100, Math.round((this.sim.battery / batCap) * 100)));
    const batText = this.sim.onChargerPad
      ? `${String(batPct)}% · CHARGING`
      : batPct === 0
        ? "0% · PRESS Y / Q FOR WINCH"
        : `${String(batPct)}%`;
    if (batText !== this.lastBatteryText && this.batteryLabelEl) {
      this.batteryLabelEl.textContent = batText;
      this.lastBatteryText = batText;
    }
    if (batPct !== this.lastBatteryPct && this.batteryFillEl) {
      this.batteryFillEl.style.width = `${String(batPct)}%`;
      this.lastBatteryPct = batPct;
    }
    const batColor =
      batPct <= 18
        ? "linear-gradient(90deg, #dc2626, #f87171)"
        : batPct <= 45
          ? "linear-gradient(90deg, #d97706, #fbbf24)"
          : "linear-gradient(90deg, #16a34a, #4ade80)";
    if (batColor !== this.lastBatteryColor && this.batteryFillEl) {
      this.batteryFillEl.style.background = batColor;
      this.lastBatteryColor = batColor;
    }

    // Consumables
    const lampKey = gamepadConnected ? "LB" : "Shift";
    const dynKey = gamepadConnected ? "RB" : "F";
    const lampText = `[${lampKey}] Lamp ${String(this.sim.lamps)}/${String(LAMP_MAX)}`;
    if (lampText !== this.lastLampText && this.lampCountEl) {
      this.lampCountEl.textContent = lampText;
      this.lastLampText = lampText;
    }
    const dynText = `[${dynKey}] TNT ${String(this.sim.dynamite)}/${String(DYNAMITE_MAX)}`;
    if (dynText !== this.lastDynText && this.dynCountEl) {
      this.dynCountEl.textContent = dynText;
      this.lastDynText = dynText;
    }

    // Controls strip
    const controlsText = gamepadConnected
      ? "LS Move · RS Look · RT Dig · A Jump/Jetpack · X Shop · Y Headlamp · Menu Pause"
      : "WASD Move · Click/Mouse Look · LMB Dig · Space Jetpack · E Shop · Q Lamp · Esc Pause";
    if (controlsText !== this.lastControlsText && this.controlsEl) {
      this.controlsEl.textContent = controlsText;
      this.lastControlsText = controlsText;
    }

    // Crosshair state
    const target = this.sim.currentTarget;
    let crossState = "hidden";
    if (this.sim.mode === "playing") {
      if (!target) {
        crossState = "neutral";
      } else if (
        target.insideDigZone &&
        !target.isBedrock &&
        target.stratum.hardness <= shovel.maxHardness &&
        this.sim.battery > 0.01
      ) {
        crossState = "dig";
      } else {
        crossState = "blocked";
      }
    }
    if (crossState !== this.lastCrosshairState && this.crosshairEl) {
      this.crosshairEl.style.display = crossState === "hidden" ? "none" : "block";
      this.crosshairEl.style.borderColor =
        crossState === "dig"
          ? "#4ade80"
          : crossState === "blocked"
            ? "#f87171"
            : "rgba(255,255,255,0.8)";
      this.lastCrosshairState = crossState;
    }

    // Contextual center prompt
    let promptText = "";
    if (this.sim.mode === "playing") {
      if (this.sim.nearShop) {
        promptText = gamepadConnected
          ? "Press X — Open Backyard Shed Shop"
          : "Press E — Open Backyard Shed Shop";
      } else if (this.sim.onChargerPad && batPct < 100) {
        promptText = "Solar Charger Pad Active — Recharging Battery...";
      } else if (this.sim.battery <= 0.01 && depth > 2.0) {
        promptText = gamepadConnected
          ? "Battery Empty! Press Y for Surface Winch Rescue"
          : "Battery Empty! Press Q for Surface Winch Rescue";
      }
    }
    if (promptText !== this.lastPromptText && this.promptEl) {
      this.promptEl.textContent = promptText;
      this.promptEl.style.display = promptText ? "block" : "none";
      this.lastPromptText = promptText;
    }

    // Toast notification
    const toast = this.sim.toast;
    const toastSig = toast ? `${toast.tone}:${toast.text}` : "";
    if (toastSig !== this.lastToastSig && this.toastEl) {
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
      this.lastToastSig = toastSig;
    }

    // Modals (Main Menu / Shop / Pause / Victory)
    this.syncModal(gamepadConnected);
  }

  private syncModal(gamepadConnected: boolean): void {
    if (!this.modalBackdropEl || !this.modalContentEl) return;

    const mode = this.sim.mode;
    if (this.gameplayHudEl) {
      const expectedDisplay = mode === "menu" ? "none" : "block";
      if (this.gameplayHudEl.style.display !== expectedDisplay) {
        this.gameplayHudEl.style.display = expectedDisplay;
      }
    }

    if (mode === "playing") {
      if (this.lastMode !== "playing") {
        this.modalBackdropEl.style.display = "none";
        this.lastMode = "playing";
        this.lastModalSig = "";
      }
      return;
    }

    let sig = `${mode}:${String(gamepadConnected)}:`;
    if (mode === "menu") {
      const s = this.sim.saveSummary;
      sig += `${String(this.sim.menuSelectedIndex)}:${s ? `${s.depth.toFixed(1)}:${String(s.cash)}:${s.shovelName}` : "none"}`;
    } else if (mode === "shop") {
      sig += `${String(this.sim.shopSelectedIndex)}:${String(this.sim.cash)}:${String(this.sim.backpack.length)}:${String(this.sim.shovelTierIdx)}:${String(this.sim.batteryTierIdx)}:${String(this.sim.backpackTierIdx)}:${String(this.sim.jetpackTierIdx)}:${String(this.sim.dynamite)}:${String(this.sim.lamps)}`;
    } else if (mode === "paused") {
      sig += `${String(this.sim.pauseSelectedIndex)}:${String(this.sim.saveJustConfirmed)}:${this.sim.getPlayerDepth().toFixed(1)}`;
    } else {
      sig += `${String(this.sim.victorySelectedIndex)}:${String(this.sim.stats.treasuresCollected)}:${String(this.sim.stats.totalCashEarned)}`;
    }

    if (sig === this.lastModalSig && this.lastMode === mode) {
      return;
    }

    this.lastMode = mode;
    this.lastModalSig = sig;
    this.modalBackdropEl.style.display = "flex";
    const doc = this.container.ownerDocument;

    if (mode === "menu") {
      this.reconcileMainMenuModal(doc, gamepadConnected);
    } else if (mode === "shop") {
      this.reconcileShopModal(doc, gamepadConnected);
    } else if (mode === "paused") {
      this.reconcilePauseModal(doc, gamepadConnected);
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

  private reconcileMainMenuModal(doc: Document, gamepadConnected: boolean): void {
    if (!this.modalContentEl) return;
    const options = this.sim.getMainMenuOptions();
    const modalKey = `menu:${this.sim.saveSummary ? "save" : "nosave"}`;

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      this.modalContentEl.appendChild(
        this.makeEl(doc, "div", "dig-hero-kicker", "3D BACKYARD EXCAVATION"),
      );
      this.modalContentEl.appendChild(this.makeEl(doc, "div", "dig-hero-title", GAME_TITLE));
      this.modalContentEl.appendChild(
        this.makeEl(
          doc,
          "div",
          "dig-hero-desc",
          "Dig straight down through your suburban backyard, uncover buried treasure, and upgrade your gear to hit rock bottom.",
        ),
      );

      const list = this.makeEl(doc, "div", "dig-menu-list");
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "dig-menu-btn";
        btn.dataset["menuOption"] = opt.id;

        const left = this.makeEl(doc, "div", "");
        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        left.appendChild(titleEl);
        const subEl = opt.subtitle ? this.makeEl(doc, "div", "dig-btn-sub", opt.subtitle) : null;
        if (subEl) {
          left.appendChild(subEl);
        }
        btn.appendChild(left);

        const badgeEl =
          opt.id === "load" ? this.makeEl(doc, "div", "dig-btn-price", "CONTINUE") : null;
        if (badgeEl) {
          btn.appendChild(badgeEl);
        }

        const optId: MainMenuOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.menuSelectedIndex = idx;
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.menuSelectedIndex = idx;
          this.sim.activateMainMenuOption(optId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: opt.id, btn, titleEl, subEl, badgeEl });
      }
      this.modalContentEl.appendChild(list);

      const footer = this.makeEl(doc, "div", "dig-modal-footer", "");
      this.modalContentEl.appendChild(footer);
      this.modalFooterEl = footer;
    }

    // In-place reconciliation (zero DOM tear-down on focus/hover/save-summary updates)
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const ref = this.modalButtons[i];
      if (!opt || !ref) continue;
      const selected = i === this.sim.menuSelectedIndex;
      const cls = `dig-menu-btn${selected ? " selected" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
      if (ref.titleEl.textContent !== opt.label) ref.titleEl.textContent = opt.label;
      if (ref.subEl && ref.subEl.textContent !== opt.subtitle) {
        ref.subEl.textContent = opt.subtitle;
      }
    }

    const footerText = gamepadConnected
      ? "D-Pad / LS Navigate  ·  A Select  ·  B Return to Launcher"
      : "W/S or Arrows Navigate  ·  Enter or Click Select  ·  Esc Launcher";
    if (this.modalFooterEl && this.modalFooterEl.textContent !== footerText) {
      this.modalFooterEl.textContent = footerText;
    }
  }

  private reconcileShopModal(doc: Document, gamepadConnected: boolean): void {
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
          this.sim.shopSelectedIndex = idx;
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.shopSelectedIndex = idx;
          this.sim.activateShopItem(itemId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: item.id, btn, titleEl, subEl, badgeEl });
      }
      this.modalContentEl.appendChild(list);

      const footer = this.makeEl(doc, "div", "dig-modal-footer", "");
      this.modalContentEl.appendChild(footer);
      this.modalFooterEl = footer;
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

    const footerText = gamepadConnected
      ? "D-Pad / LS Navigate  ·  A Buy / Sell  ·  B Close Shop"
      : "W/S or Arrows Navigate  ·  Enter or Click Buy / Sell  ·  Esc Close Shop";
    if (this.modalFooterEl && this.modalFooterEl.textContent !== footerText) {
      this.modalFooterEl.textContent = footerText;
    }
  }

  private reconcilePauseModal(doc: Document, gamepadConnected: boolean): void {
    if (!this.modalContentEl) return;
    const options = this.sim.getPauseOptions();
    const modalKey = "paused";

    if (this.renderedModalKey !== modalKey) {
      this.resetModalContainer(modalKey);

      const header = this.makeEl(doc, "div", "dig-modal-header");
      header.appendChild(this.makeEl(doc, "div", "dig-modal-title", "PAUSED"));
      const depthEl = this.makeEl(doc, "div", "dig-modal-cash", "");
      header.appendChild(depthEl);
      this.modalContentEl.appendChild(header);
      this.modalHeaderValueEl = depthEl;

      const list = this.makeEl(doc, "div", "dig-menu-list");
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "dig-menu-btn";
        btn.dataset["pauseOption"] = opt.id;

        const left = this.makeEl(doc, "div", "");
        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        left.appendChild(titleEl);
        const subEl = opt.subtitle ? this.makeEl(doc, "div", "dig-btn-sub", opt.subtitle) : null;
        if (subEl) {
          left.appendChild(subEl);
        }
        btn.appendChild(left);

        const badgeEl =
          opt.id === "save" ? this.makeEl(doc, "div", "dig-btn-price", "SAVED") : null;
        if (badgeEl) {
          badgeEl.style.display = "none";
          btn.appendChild(badgeEl);
        }

        const optId: PauseOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.pauseSelectedIndex = idx;
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.pauseSelectedIndex = idx;
          this.sim.activatePauseOption(optId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: opt.id, btn, titleEl, subEl, badgeEl });
      }
      this.modalContentEl.appendChild(list);

      const footer = this.makeEl(doc, "div", "dig-modal-footer", "");
      this.modalContentEl.appendChild(footer);
      this.modalFooterEl = footer;
    }

    const headerDepth = `DEPTH ${this.sim.getPlayerDepth().toFixed(1)}m`;
    if (this.modalHeaderValueEl && this.modalHeaderValueEl.textContent !== headerDepth) {
      this.modalHeaderValueEl.textContent = headerDepth;
    }

    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const ref = this.modalButtons[i];
      if (!opt || !ref) continue;
      const selected = i === this.sim.pauseSelectedIndex;
      const cls = `dig-menu-btn${selected ? " selected" : ""}`;
      if (ref.btn.className !== cls) ref.btn.className = cls;
      if (ref.subEl && ref.subEl.textContent !== opt.subtitle) {
        ref.subEl.textContent = opt.subtitle;
      }
      if (ref.badgeEl && opt.id === "save") {
        const expectedDisplay = this.sim.saveJustConfirmed ? "" : "none";
        if (ref.badgeEl.style.display !== expectedDisplay) {
          ref.badgeEl.style.display = expectedDisplay;
        }
      }
    }

    const footerText = gamepadConnected
      ? "A Select  ·  B / Menu Resume"
      : "Enter or Click Select  ·  Esc Resume";
    if (this.modalFooterEl && this.modalFooterEl.textContent !== footerText) {
      this.modalFooterEl.textContent = footerText;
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
        btn.className = "dig-menu-btn";
        btn.dataset["victoryOption"] = opt.id;
        const titleEl = this.makeEl(doc, "div", "dig-btn-title", opt.label);
        btn.appendChild(titleEl);

        const optId: VictoryOptionView["id"] = opt.id;
        const idx = i;
        btn.addEventListener("mouseenter", () => {
          this.sim.victorySelectedIndex = idx;
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.sim.victorySelectedIndex = idx;
          this.sim.activateVictoryOption(optId);
        });

        list.appendChild(btn);
        this.modalButtons.push({ id: opt.id, btn, titleEl, subEl: null, badgeEl: null });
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
