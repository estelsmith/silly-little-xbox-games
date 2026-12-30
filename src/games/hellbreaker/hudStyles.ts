import { PALETTE } from "./constants.ts";
import type { MeleeWeaponId, ShieldRuneId, SlayerPortraitMood, WeaponId } from "./types.ts";

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";

export function createSvgElement(doc: Document, tag: string): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement(tag);
}

export function setAttrs(el: Element, attrs: Readonly<Record<string, string>>): void {
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
}

export function buildHellbreakerStyles(): string {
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

/* Vignettes */
.hb-vignette-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.hb-damage-vignette,
.hb-lowhp-vignette,
.hb-parry-vignette,
.hb-pickup-vignette {
  position: absolute;
  inset: 0;
  opacity: 0;
  pointer-events: none;
  transition: opacity 70ms linear;
}
.hb-lowhp-vignette {
  box-shadow: inset 0 0 96px 26px rgba(184, 18, 24, 0.74);
}
.hb-lowhp-vignette.is-active {
  opacity: 1;
}
.hb-parry-vignette {
  box-shadow: inset 0 0 72px 8px rgba(74, 255, 145, 0.14);
}
.hb-parry-vignette.is-active {
  opacity: 1;
}
.hb-pickup-vignette {
  transition: opacity 90ms ease-out;
}
.hb-pickup-vignette.is-health {
  box-shadow: inset 0 0 88px 14px rgba(46, 156, 255, 0.28);
}
.hb-pickup-vignette.is-armor {
  box-shadow: inset 0 0 88px 14px rgba(40, 224, 104, 0.28);
}
.hb-pickup-vignette.is-shells {
  box-shadow: inset 0 0 84px 12px rgba(255, 189, 69, 0.26);
}
.hb-pickup-vignette.is-ammo {
  box-shadow: inset 0 0 84px 12px rgba(126, 230, 242, 0.26);
}
.hb-pickup-vignette.is-gold {
  box-shadow: inset 0 0 84px 12px rgba(245, 185, 53, 0.26);
}
.hb-pickup-vignette.is-ruby {
  box-shadow: inset 0 0 92px 16px rgba(232, 66, 40, 0.28);
}
.hb-pickup-vignette.is-wraithstone {
  box-shadow: inset 0 0 92px 16px rgba(158, 107, 255, 0.28);
}
.hb-pickup-vignette.is-essence {
  box-shadow: inset 0 0 92px 16px rgba(255, 106, 36, 0.30);
}
.hb-pickup-vignette.is-sigil {
  box-shadow: inset 0 0 92px 16px rgba(88, 240, 120, 0.30);
}

/* Playing Combat HUD */
.hb-playing-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

/* Top-Left Objective Tracker (ref-03, strict 64px/36px TV safe zone) */
.hb-objective-box {
  position: absolute;
  left: 64px;
  top: 36px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  max-width: 344px;
  padding: 8px 14px 8px 10px;
  box-sizing: border-box;
  background: linear-gradient(90deg, rgba(7, 13, 14, 0.80), rgba(7, 13, 14, 0.48));
  border: 1px solid rgba(126, 230, 242, 0.24);
  border-left: 2px solid rgba(126, 230, 242, 0.58);
  border-radius: 3px;
}
.hb-objective-bang {
  width: 4px;
  height: 38px;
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
  min-width: 280px;
}
.hb-objective-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #C7F6FC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.92);
  line-height: 1.1;
}
.hb-objective-zone {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: ${PALETTE.waypointGold};
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
  line-height: 1.1;
}
.hb-objective-zone.is-warfront {
  color: ${PALETTE.hudCyan};
}
.hb-objective-zone.is-citadel {
  color: #FF9470;
}
.hb-objective-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: #DCEEF2;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-objective-diamond {
  color: ${PALETTE.hudCyan};
  font-size: 14px;
}
.hb-objective-rule {
  height: 2px;
  width: 260px;
  background: linear-gradient(90deg, rgba(126, 230, 242, 0.74) 0%, rgba(126, 230, 242, 0.16) 80%, transparent 100%);
}
.hb-objective-meta {
  display: flex;
  gap: 16px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.07em;
  color: #A8D0DA;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-objective-parries {
  color: ${PALETTE.parryGreenCore};
}

/* Top-Center 11-Dot Exploration Compass (ref-03) */
.hb-compass {
  position: absolute;
  left: 50%;
  top: 36px;
  transform: translateX(-50%);
  width: 288px;
  padding: 6px 14px 5px 14px;
  box-sizing: border-box;
  background: linear-gradient(90deg, rgba(7, 13, 14, 0.56) 0%, rgba(7, 13, 14, 0.80) 18%, rgba(7, 13, 14, 0.80) 82%, rgba(7, 13, 14, 0.56) 100%);
  border: 1px solid rgba(149, 198, 207, 0.28);
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.hb-compass-track {
  position: relative;
  width: 240px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.hb-compass-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(226, 244, 250, 0.86);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
}
.hb-compass-dot.is-center {
  width: 6px;
  height: 6px;
  background: #F4FBFF;
}
.hb-compass-blip {
  position: absolute;
  top: 1px;
  left: 50%;
  width: 12px;
  height: 12px;
  transform: translateX(-50%) rotate(45deg);
  background: ${PALETTE.waypointGold};
  border: 1.5px solid #FFF4D6;
  box-shadow: 0 0 8px rgba(232, 163, 56, 0.85);
}
.hb-compass-blip.is-leader {
  background: ${PALETTE.moraleGold};
}
.hb-compass-blip.is-boss,
.hb-compass-blip.is-titan {
  background: ${PALETTE.bossCrimson};
  border-color: #FFD2D4;
}
.hb-compass-rule {
  width: 268px;
  height: 1px;
  background: linear-gradient(90deg, transparent 0%, rgba(164, 200, 210, 0.65) 20%, rgba(210, 236, 244, 0.85) 50%, rgba(164, 200, 210, 0.65) 80%, transparent 100%);
}
.hb-compass-heading {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #D8EEF4;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}

/* Top-Center Crimson Angled Trapezoid Boss HP + Violet Stagger Bar (ref-04) */
.hb-boss-hud {
  position: absolute;
  left: 50%;
  top: 26px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.hb-boss-hp-frame {
  width: 440px;
  height: 14px;
  background: rgba(24, 9, 12, 0.94);
  clip-path: polygon(0 0, 100% 0, 428px 14px, 12px 14px);
  border-top: 1px solid rgba(255, 130, 136, 0.55);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.92);
  overflow: hidden;
  position: relative;
}
.hb-boss-hp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, ${PALETTE.bossCrimson} 0%, #FF5A60 65%, #FF8288 100%);
}
.hb-boss-stagger-frame {
  width: 416px;
  height: 5px;
  background: rgba(22, 12, 26, 0.94);
  clip-path: polygon(0 0, 100% 0, 410px 5px, 6px 5px);
  overflow: hidden;
}
.hb-boss-stagger-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #6D386E 0%, #9E52A0 70%, #D27AD6 100%);
}
.hb-boss-name-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 1px;
}
.hb-boss-name {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #F4EDE6;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.96);
}
.hb-boss-phase {
  padding: 1px 8px;
  background: rgba(34, 12, 16, 0.92);
  border: 1px solid rgba(230, 53, 59, 0.65);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #FFB4B8;
}

/* Wave 5 Atlan Finisher Meter (sleek single-row bar integrated below Boss HP, height <= 36px) */
.hb-atlan-meter {
  position: absolute;
  left: 50%;
  top: 84px;
  transform: translateX(-50%);
  width: 372px;
  height: 26px;
  padding: 0 12px;
  background: linear-gradient(90deg, rgba(10, 18, 22, 0.90) 0%, rgba(14, 24, 28, 0.94) 50%, rgba(10, 18, 22, 0.90) 100%);
  border: 1px solid rgba(126, 230, 242, 0.48);
  clip-path: polygon(8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%, 0 50%);
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
}
.hb-atlan-meter.is-ready {
  border-color: ${PALETTE.focusEmber};
  box-shadow: 0 0 12px rgba(232, 106, 36, 0.48);
}
.hb-atlan-meter-label {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #DDF7FB;
  white-space: nowrap;
  line-height: 1;
}
.hb-atlan-meter-track {
  flex: 1;
  height: 6px;
  background: rgba(24, 42, 48, 0.94);
}
.hb-atlan-meter-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, ${PALETTE.hudCyan} 0%, ${PALETTE.focusEmber} 100%);
}
.hb-atlan-meter-pct {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #FFE4C4;
  min-width: 36px;
  text-align: right;
  white-space: nowrap;
  line-height: 1;
}

/* Dedicated Atlan Mech Cockpit Visor Frame (zero blur) */
.hb-atlan-visor-frame {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.hb-atlan-visor-top {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 18px;
  background: linear-gradient(180deg, rgba(14, 20, 24, 0.96) 0%, rgba(28, 37, 43, 0.92) 78%, rgba(126, 230, 242, 0.45) 100%);
  clip-path: polygon(0 0, 100% 0, 100% 100%, 82% 100%, 78% 55%, 22% 55%, 18% 100%, 0 100%);
}
.hb-atlan-visor-bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 16px;
  background: linear-gradient(0deg, rgba(14, 20, 24, 0.96) 0%, rgba(28, 37, 43, 0.9) 78%, rgba(232, 106, 36, 0.42) 100%);
  clip-path: polygon(0 0, 18% 0, 22% 45%, 78% 45%, 82% 0, 100% 0, 100% 100%, 0 100%);
}
.hb-atlan-visor-rail {
  position: absolute;
  top: 18px;
  bottom: 16px;
  width: 14px;
  background: linear-gradient(90deg, rgba(14, 20, 24, 0.94) 0%, rgba(28, 37, 43, 0.72) 75%, rgba(126, 230, 242, 0.34) 100%);
}
.hb-atlan-visor-rail.is-left {
  left: 0;
}
.hb-atlan-visor-rail.is-right {
  right: 0;
  background: linear-gradient(270deg, rgba(14, 20, 24, 0.94) 0%, rgba(28, 37, 43, 0.72) 75%, rgba(126, 230, 242, 0.34) 100%);
}
.hb-atlan-bracket {
  position: absolute;
  width: 34px;
  height: 34px;
  box-sizing: border-box;
  border-color: rgba(126, 230, 242, 0.76);
  border-style: solid;
  border-width: 0;
}
.hb-atlan-bracket.is-tl {
  left: 44px;
  top: 24px;
  border-top-width: 2px;
  border-left-width: 2px;
}
.hb-atlan-bracket.is-tr {
  right: 44px;
  top: 24px;
  border-top-width: 2px;
  border-right-width: 2px;
}
.hb-atlan-bracket.is-bl {
  left: 44px;
  bottom: 24px;
  border-bottom-width: 2px;
  border-left-width: 2px;
  border-color: rgba(232, 106, 36, 0.72);
}
.hb-atlan-bracket.is-br {
  right: 44px;
  bottom: 24px;
  border-bottom-width: 2px;
  border-right-width: 2px;
  border-color: rgba(232, 106, 36, 0.72);
}

/* Dedicated Bottom-Left & Bottom-Right Atlan Mech Cockpit Control Strips (compact single-row at bottom: 24px) */
.hb-atlan-controls-left,
.hb-atlan-controls-right {
  position: absolute;
  bottom: 24px;
  max-width: 416px;
  height: 36px;
  padding: 0 11px;
  box-sizing: border-box;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
}
.hb-atlan-controls-left {
  left: 52px;
  background: linear-gradient(90deg, rgba(12, 20, 24, 0.94) 0%, rgba(7, 13, 14, 0.84) 100%);
  border: 1px solid rgba(126, 230, 242, 0.44);
  border-left: 3px solid ${PALETTE.hudCyan};
}
.hb-atlan-controls-right {
  right: 52px;
  justify-content: flex-end;
  background: linear-gradient(270deg, rgba(16, 18, 22, 0.94) 0%, rgba(7, 13, 14, 0.84) 100%);
  border: 1px solid rgba(232, 106, 36, 0.48);
  border-right: 3px solid ${PALETTE.focusEmber};
}
.hb-atlan-strip-divider {
  width: 1px;
  height: 18px;
  background: rgba(149, 198, 207, 0.34);
  flex-shrink: 0;
}
.hb-atlan-control-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #E3F6FA;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
  white-space: nowrap;
}
.hb-atlan-combo-pips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 4px;
}
.hb-atlan-combo-pip {
  width: 9px;
  height: 9px;
  transform: rotate(45deg);
  background: rgba(126, 230, 242, 0.22);
  border: 1px solid rgba(126, 230, 242, 0.56);
}
.hb-atlan-combo-pip.is-active {
  background: ${PALETTE.focusEmber};
  border-color: #FFE0B8;
  box-shadow: 0 0 6px rgba(232, 106, 36, 0.8);
}
.hb-atlan-state-pill {
  padding: 1px 7px;
  background: rgba(10, 22, 26, 0.96);
  border: 1px solid rgba(126, 230, 242, 0.52);
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #B4F4FF;
}
.hb-atlan-state-pill.is-ready {
  border-color: ${PALETTE.focusEmber};
  background: rgba(88, 34, 12, 0.92);
  color: #FFE6C4;
}
.hb-atlan-state-pill.is-evade {
  border-color: ${PALETTE.parryGreenCore};
  background: rgba(16, 62, 34, 0.92);
  color: ${PALETTE.parryGreenCore};
}
.hb-atlan-state-pill.is-cooldown {
  opacity: 0.55;
  border-color: rgba(140, 164, 172, 0.35);
  color: #A4BAC2;
}

/* Top-Right Currencies & Life Sigils (ref-03/04) */
.hb-currency-strip {
  position: absolute;
  right: 64px;
  top: 36px;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 6px 14px;
  background: rgba(7, 13, 14, 0.92);
  border: 1px solid rgba(149, 198, 207, 0.34);
}
.hb-currency-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 18px;
  font-weight: 700;
  text-shadow: 0 2px 5px rgba(0, 0, 0, 0.95);
  line-height: 1;
  transition: transform 90ms ease-out;
}
.hb-currency-item.is-pickup-pulse {
  transform: scale(1.14);
  text-shadow: 0 0 12px currentColor, 0 2px 5px rgba(0, 0, 0, 0.95);
}
.hb-currency-gold {
  color: ${PALETTE.currencyGold};
}
.hb-currency-ruby {
  color: #FF7862;
}
.hb-currency-wraith {
  color: #C3A1FF;
}
.hb-currency-sigil {
  color: ${PALETTE.sigilEmerald};
  padding-left: 10px;
  border-left: 1px solid rgba(149, 198, 207, 0.32);
}

/* Pointer-Lock Hint cleanly below currency strip (zero collision) */
.hb-pointer-hint {
  position: absolute;
  right: 64px;
  top: 88px;
  padding: 6px 14px;
  background: rgba(7, 13, 14, 0.94);
  border: 1px solid rgba(232, 106, 36, 0.65);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: #F2DFC8;
}

/* Wave Banner, Toast & Shrine Prompt */
.hb-wave-banner {
  position: absolute;
  left: 50%;
  top: 108px;
  transform: translateX(-50%);
  padding: 8px 34px;
  background: linear-gradient(90deg, rgba(7, 13, 14, 0) 0%, rgba(11, 20, 22, 0.96) 18%, rgba(11, 20, 22, 0.96) 82%, rgba(7, 13, 14, 0) 100%);
  border-top: 1px solid rgba(232, 106, 36, 0.88);
  border-bottom: 1px solid rgba(232, 106, 36, 0.88);
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #F6DFC2;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.95);
  white-space: nowrap;
}
.hb-toast-banner {
  position: absolute;
  left: 50%;
  top: 158px;
  transform: translateX(-50%);
  padding: 5px 18px;
  background: rgba(7, 13, 14, 0.94);
  border: 1px solid rgba(126, 230, 242, 0.55);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.07em;
  color: #E3FAFD;
  white-space: nowrap;
}
.hb-shrine-prompt {
  position: absolute;
  left: 50%;
  bottom: 132px;
  transform: translateX(-50%);
  padding: 8px 20px;
  background: rgba(7, 13, 14, 0.95);
  border: 1px solid ${PALETTE.focusEmber};
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #FFE8CC;
  box-shadow: 0 0 16px rgba(232, 106, 36, 0.35);
}
.hb-breach-prompt {
  position: absolute;
  left: 50%;
  bottom: 132px;
  transform: translateX(-50%);
  padding: 9px 22px;
  background: linear-gradient(90deg, rgba(24, 12, 8, 0.96) 0%, rgba(14, 9, 8, 0.96) 50%, rgba(24, 12, 8, 0.96) 100%);
  border: 1.5px solid ${PALETTE.focusEmber};
  border-left: 4px solid #FFB46E;
  border-right: 4px solid #FFB46E;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #FFE8CC;
  box-shadow: 0 0 18px rgba(232, 106, 36, 0.45);
  white-space: nowrap;
}

/* Center Reticle & 4 Weapon-Specific Crosshair Classes (U3) */
.hb-reticle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0;
  height: 0;
}
.hb-reticle-dot {
  position: absolute;
  left: -2.5px;
  top: -2.5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #F4FBFF;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.95);
}
.hb-reticle-arc {
  position: absolute;
  top: -16px;
  width: 10px;
  height: 32px;
  border: 2px solid rgba(226, 246, 250, 0.92);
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
.hb-reticle-arc.is-charged {
  border-color: ${PALETTE.parryGreenCore};
  box-shadow: 0 0 10px rgba(124, 255, 158, 0.75);
}
.hb-reticle-plasma {
  position: absolute;
  left: -22px;
  top: -22px;
  width: 44px;
  height: 44px;
}
.hb-reticle-chevron {
  position: absolute;
  left: -24px;
  top: -20px;
  width: 48px;
  height: 40px;
}
.hb-reticle-bfc {
  position: absolute;
  left: -30px;
  top: -30px;
  width: 60px;
  height: 60px;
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
  left: -28px;
  top: -28px;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 3px solid ${PALETTE.parryGreenCore};
  box-shadow: 0 0 14px rgba(34, 232, 94, 0.85);
  opacity: 0;
}
.hb-reticle-parry-ring.is-active {
  opacity: 1;
}
.hb-green-threat-arc {
  position: absolute;
  left: -60px;
  top: -60px;
  width: 120px;
  height: 120px;
  pointer-events: none;
  filter: drop-shadow(0 0 6px rgba(34, 232, 94, 0.85));
}
.hb-green-threat-arc.is-imminent {
  filter: drop-shadow(0 0 11px rgba(124, 255, 158, 0.96));
}
.hb-green-threat-svg {
  width: 120px;
  height: 120px;
  overflow: visible;
}
.hb-pickup-delta {
  position: absolute;
  left: 50%;
  bottom: 102px;
  transform: translate(-50%, 0px);
  padding: 2px 14px;
  background: linear-gradient(90deg, rgba(7, 13, 14, 0.92), rgba(11, 22, 26, 0.92));
  border: 1px solid rgba(126, 230, 242, 0.52);
  border-left: 3px solid ${PALETTE.hudCyan};
  font-family: Georgia, "Times New Roman", serif;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.15;
  color: #E8FAFF;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.96);
  white-space: nowrap;
  pointer-events: none;
}
.hb-pickup-delta.is-health {
  color: #8FD4FF;
  border-color: rgba(46, 156, 255, 0.62);
  border-left-color: ${PALETTE.healthBlue};
  box-shadow: 0 0 12px rgba(46, 156, 255, 0.28);
}
.hb-pickup-delta.is-armor {
  color: #8FFFB8;
  border-color: rgba(40, 224, 104, 0.62);
  border-left-color: ${PALETTE.armorGreen};
  box-shadow: 0 0 12px rgba(40, 224, 104, 0.28);
}
.hb-pickup-delta.is-shells {
  color: #FFD88A;
  border-color: rgba(255, 189, 69, 0.62);
  border-left-color: #FFBD45;
  box-shadow: 0 0 12px rgba(255, 189, 69, 0.26);
}
.hb-pickup-delta.is-ammo {
  color: #B4F4FF;
  border-color: rgba(126, 230, 242, 0.62);
  border-left-color: ${PALETTE.hudCyan};
  box-shadow: 0 0 12px rgba(126, 230, 242, 0.26);
}
.hb-pickup-delta.is-gold {
  color: #FFE494;
  border-color: rgba(245, 185, 53, 0.65);
  border-left-color: ${PALETTE.currencyGold};
  box-shadow: 0 0 12px rgba(245, 185, 53, 0.28);
}
.hb-pickup-delta.is-ruby {
  color: #FF9A86;
  border-color: rgba(232, 66, 40, 0.68);
  border-left-color: ${PALETTE.currencyRuby};
  box-shadow: 0 0 14px rgba(232, 66, 40, 0.34);
}
.hb-pickup-delta.is-wraithstone {
  color: #DFC8FF;
  border-color: rgba(158, 107, 255, 0.68);
  border-left-color: ${PALETTE.currencyWraithstone};
  box-shadow: 0 0 14px rgba(158, 107, 255, 0.34);
}
.hb-pickup-delta.is-essence {
  color: #FFC694;
  border-color: rgba(255, 106, 36, 0.7);
  border-left-color: ${PALETTE.focusEmber};
  box-shadow: 0 0 14px rgba(255, 106, 36, 0.36);
}
.hb-pickup-delta.is-sigil {
  color: #B4FFCC;
  border-color: rgba(88, 240, 120, 0.7);
  border-left-color: ${PALETTE.sigilEmerald};
  box-shadow: 0 0 14px rgba(88, 240, 120, 0.36);
}
.hb-reticle-pips {
  position: absolute;
  left: -26px;
  top: 28px;
  width: 52px;
  display: flex;
  justify-content: center;
  gap: 5px;
}
.hb-reticle-pip {
  width: 6px;
  height: 11px;
  border-radius: 50% 50% 42% 42% / 72% 72% 28% 28%;
  background: rgba(160, 188, 198, 0.28);
  border: 1px solid rgba(220, 240, 246, 0.5);
  transform: rotate(12deg);
}
.hb-reticle-pip.is-filled {
  background: #F6FCFF;
  border-color: #FFFFFF;
  box-shadow: 0 0 5px rgba(180, 242, 255, 0.65);
}

/* Purple Glory Strike Lock Prompt (U3) */
.hb-glory-lock {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.hb-glory-diamond {
  width: 64px;
  height: 64px;
  border: 3px solid ${PALETTE.dazeViolet};
  transform: rotate(45deg);
  box-shadow: 0 0 16px rgba(178, 92, 255, 0.85), inset 0 0 10px rgba(178, 92, 255, 0.35);
}
.hb-glory-badge {
  margin-top: 22px;
  padding: 4px 12px;
  background: rgba(24, 10, 36, 0.95);
  border: 1.5px solid ${PALETTE.dazeViolet};
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #F0DCFF;
  white-space: nowrap;
}

/* Bottom-Left Shield Saw Dial & Shield Rune Cluster (ref-03/04) */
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
  flex-shrink: 0;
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
  gap: 5px;
  padding-bottom: 2px;
}
.hb-shield-top-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hb-shield-status {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: ${PALETTE.shieldCyan};
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-shield-status.is-parry {
  color: ${PALETTE.parryGreenCore};
}
.hb-shield-status.is-charge {
  color: ${PALETTE.focusEmber};
}
.hb-shield-status.is-broken {
  color: #FF5252;
}
.hb-shield-charge-badge {
  padding: 1px 7px;
  background: rgba(10, 24, 28, 0.94);
  border: 1px solid rgba(117, 222, 238, 0.55);
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #B4F4FF;
}
.hb-shield-charge-badge.is-cooldown {
  opacity: 0.45;
  border-color: rgba(140, 164, 172, 0.35);
}
.hb-rune-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  background: rgba(7, 13, 14, 0.94);
  border: 1px solid rgba(126, 230, 242, 0.48);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #E3F8FC;
}
.hb-rune-badge.is-cooldown {
  opacity: 0.55;
  border-color: rgba(140, 170, 180, 0.35);
}
.hb-shield-prompts {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  font-weight: 700;
  color: #D2E8EE;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}

/* Bottom-Center Survival Cluster (ref-03/04, spans ~498px..782px, max 474px..806px) */
.hb-survival-cluster {
  position: absolute;
  left: 50%;
  bottom: 36px;
  transform: translateX(-50%);
  max-width: 332px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.hb-vital-num {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 26px;
  font-weight: 700;
  min-width: 48px;
  line-height: 1;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
  transition: transform 90ms ease-out;
}
.hb-vital-num.is-pickup-pulse {
  transform: scale(1.14);
  text-shadow: 0 0 14px currentColor, 0 2px 6px rgba(0, 0, 0, 0.95);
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
  width: 52px;
  height: 58px;
  flex-shrink: 0;
  transition: transform 90ms ease-out;
}
.hb-chevron-svg.is-pickup-pulse {
  transform: scale(1.1);
}
.hb-chevron-armor.is-pickup-pulse {
  filter: drop-shadow(0 0 8px rgba(40, 224, 104, 0.85));
}
.hb-chevron-health.is-pickup-pulse {
  filter: drop-shadow(0 0 8px rgba(46, 156, 255, 0.85));
}
.hb-slayer-portrait {
  width: 52px;
  height: 58px;
  flex-shrink: 0;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.92));
}

/* Bottom-Right Melee & Weapon Cluster (ref-03/04, anchored right:64px, spans ~921px..1216px, max 860px..1216px) */
.hb-weapon-cluster {
  position: absolute;
  right: 64px;
  bottom: 36px;
  max-width: 356px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  gap: 10px;
}
.hb-melee-box {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  max-width: 140px;
  flex-shrink: 0;
}
.hb-melee-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hb-melee-pips-col {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.hb-melee-pips {
  display: flex;
  gap: 4px;
}
.hb-melee-pip {
  width: 7px;
  height: 13px;
  border-radius: 50% 50% 42% 42% / 72% 72% 28% 28%;
  background: rgba(164, 194, 204, 0.24);
  border: 1px solid rgba(226, 245, 250, 0.48);
  transform: rotate(18deg);
}
.hb-melee-pip.is-filled {
  background: #F7FDFF;
  border-color: #FFFFFF;
}
.hb-melee-recharge-track {
  width: 38px;
  height: 3px;
  background: rgba(140, 174, 184, 0.28);
}
.hb-melee-recharge-fill {
  height: 100%;
  width: 0%;
  background: #D8F5FC;
}
.hb-melee-count {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 24px;
  font-weight: 700;
  color: #EFF9FC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
  line-height: 1;
}
.hb-melee-label {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #B4D4DE;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
  white-space: nowrap;
}
.hb-weapon-divider {
  width: 1px;
  height: 58px;
  flex-shrink: 0;
  background: linear-gradient(180deg, transparent 0%, rgba(180, 214, 224, 0.55) 50%, transparent 100%);
}
.hb-gun-box {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  max-width: 194px;
}
.hb-gun-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hb-ammo-count {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 28px;
  font-weight: 700;
  min-width: 38px;
  text-align: right;
  color: #F2FAFC;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
  line-height: 1;
  transition: transform 90ms ease-out;
}
.hb-ammo-count.is-pickup-pulse {
  transform: scale(1.14);
  text-shadow: 0 0 14px rgba(255, 206, 112, 0.92), 0 2px 6px rgba(0, 0, 0, 0.95);
}
.hb-ammo-count.is-low {
  color: #FFB84D;
}
.hb-ammo-count.is-empty {
  color: #FF4D4D;
}
.hb-gun-silhouette-wrap {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 78px;
  height: 24px;
}
.hb-gun-meta-row {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #C7E0E8;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
.hb-gun-prompts-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  white-space: nowrap;
}
.hb-gun-name {
  color: #EFF9FC;
  max-width: 194px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hb-prompt-inline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.hb-keycap {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(12, 22, 26, 0.96);
  border: 1px solid rgba(196, 224, 232, 0.78);
  color: #F2FAFC;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1.15;
}

/* Overlays & Forged-Ember Sword-Bar Menus (ref-01, zero blur) */
.hb-overlay {
  position: absolute;
  inset: 0;
  pointer-events: auto;
}
.hb-overlay-title {
  background: linear-gradient(90deg, rgba(7, 13, 14, 0.94) 0%, rgba(7, 13, 14, 0.78) 38%, rgba(7, 13, 14, 0.14) 68%, rgba(7, 13, 14, 0.0) 100%);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 40px 64px 36px 64px;
  box-sizing: border-box;
}
.hb-overlay-modal {
  background: rgba(7, 13, 14, 0.94);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 40px 64px 36px 64px;
  box-sizing: border-box;
}
/* Opaque Forged-Iron Gothic Loading Overlay (zero blur) */
.hb-overlay-loading {
  z-index: 90;
  background: radial-gradient(ellipse at 50% 34%, #1A1311 0%, #0D0B0C 56%, #060708 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 28px;
  padding: 48px 64px;
  box-sizing: border-box;
}
.hb-loading-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.hb-loading-card {
  width: 560px;
  padding: 20px 26px 22px 26px;
  background: rgba(14, 21, 24, 0.96);
  border: 1px solid rgba(196, 132, 74, 0.42);
  border-top: 3px solid ${PALETTE.focusEmber};
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
}
.hb-loading-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.hb-loading-stage {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: #F4E9D8;
}
.hb-loading-pct {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 16px;
  font-weight: 800;
  color: ${PALETTE.focusEmber};
}
.hb-loading-track {
  position: relative;
  width: 100%;
  height: 10px;
  background: rgba(6, 10, 12, 0.92);
  border: 1px solid rgba(182, 124, 72, 0.35);
  overflow: hidden;
}
.hb-loading-bar {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  transform: scaleX(0);
  background: linear-gradient(90deg, #A83416 0%, ${PALETTE.focusEmber} 65%, #FFD27D 100%);
  will-change: transform;
}
.hb-loading-detail {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: #9FB7C0;
}
.hb-loading-hints {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #8CA5AE;
}
.hb-brand-block {
  max-width: 500px;
}
.hb-brand-title {
  margin: 0;
  line-height: 0;
  display: block;
}
.hb-brand-crest-svg {
  width: 492px;
  height: 118px;
  display: block;
  overflow: visible;
  filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.94));
}
.hb-brand-sub-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 4px;
  width: 492px;
}
.hb-brand-rule {
  height: 2px;
  flex: 1;
  max-width: 68px;
  background: linear-gradient(90deg, transparent, ${PALETTE.focusEmber}, transparent);
}
.hb-brand-sub {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.2em;
  color: #E6A063;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.95);
}
.hb-records-strip {
  margin-top: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 14px 20px;
  padding: 10px 14px;
  background: rgba(13, 24, 28, 0.95);
  border-left: 3px solid ${PALETTE.focusEmber};
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #BED6DD;
}
.hb-records-strip strong {
  color: #F6F1E8;
}
.hb-menu-list {
  display: flex;
  flex-direction: column;
  width: 380px;
  margin-top: 22px;
}
.hb-sword-btn {
  position: relative;
  appearance: none;
  border: none;
  border-top: 1px solid rgba(148, 178, 188, 0.18);
  border-bottom: 1px solid rgba(148, 178, 188, 0.18);
  background: transparent;
  color: #9BB6BF;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-align: left;
  padding: 12px 22px 12px 26px;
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
  background: linear-gradient(90deg, rgba(168, 60, 16, 0.82) 0%, rgba(74, 29, 11, 0.68) 58%, rgba(18, 12, 10, 0.08) 100%);
  border-top: 1px solid ${PALETTE.focusEmber};
  border-bottom: 1px solid ${PALETTE.focusEmber};
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9);
}
.hb-sword-btn.is-focused::before {
  background: #FFB46E;
  border-color: ${PALETTE.focusEmber};
  box-shadow: 0 0 10px ${PALETTE.focusEmber};
}

/* Pause Layout + Side-by-Side Controls Guide & Live Difficulty Sliders */
.hb-pause-grid {
  display: flex;
  align-items: flex-start;
  gap: 36px;
  flex: 1;
  margin-top: 10px;
}
.hb-pause-col {
  width: 370px;
  flex-shrink: 0;
}
.hb-modal-heading {
  margin: 0;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 38px;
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
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #A6CCD6;
}
.hb-side-panel {
  flex: 1;
  background: linear-gradient(180deg, rgba(11, 21, 24, 0.96) 0%, rgba(7, 13, 14, 0.96) 100%);
  border: 1px solid rgba(232, 106, 36, 0.62);
  padding: 18px 22px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hb-panel-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #F4D2A7;
  border-bottom: 1px solid rgba(232, 106, 36, 0.45);
  padding-bottom: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.hb-controls-table {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px 16px;
}
.hb-control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  background: rgba(18, 32, 36, 0.92);
  border-left: 2px solid rgba(126, 230, 242, 0.6);
  font-size: 14px;
  color: #E2F2F6;
}
.hb-tips-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.hb-tip-card {
  padding: 7px 12px;
  background: rgba(15, 26, 30, 0.95);
  border-left: 3px solid ${PALETTE.focusEmber};
  font-size: 14px;
  line-height: 1.35;
  color: #D2E6EC;
}
.hb-tip-title {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.08em;
  margin-bottom: 2px;
}

/* Difficulty Sliders Sub-Panel */
.hb-preset-row {
  display: flex;
  gap: 8px;
  padding: 6px;
  background: rgba(16, 28, 32, 0.92);
  border: 1px solid rgba(149, 198, 207, 0.25);
}
.hb-preset-row.is-focused {
  border-color: ${PALETTE.focusEmber};
  background: rgba(58, 24, 12, 0.65);
}
.hb-preset-btn {
  flex: 1;
  appearance: none;
  border: 1px solid rgba(149, 198, 207, 0.35);
  background: rgba(11, 20, 24, 0.94);
  color: #B4CFD8;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.05em;
  padding: 7px 6px;
  cursor: pointer;
}
.hb-preset-btn.is-active {
  border-color: ${PALETTE.focusEmber};
  background: rgba(168, 60, 16, 0.75);
  color: #FFF6E8;
}
.hb-sliders-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hb-slider-row {
  display: grid;
  grid-template-columns: 205px 1fr 140px;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: rgba(16, 29, 34, 0.92);
  border: 1px solid rgba(149, 198, 207, 0.22);
}
.hb-slider-row.is-focused {
  border-color: ${PALETTE.focusEmber};
  background: linear-gradient(90deg, rgba(138, 48, 14, 0.55) 0%, rgba(28, 22, 20, 0.92) 100%);
}
.hb-slider-label {
  font-size: 15px;
  font-weight: 700;
  color: #E2F2F6;
}
.hb-slider-track-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hb-slider-step-btn {
  width: 28px;
  height: 28px;
  appearance: none;
  border: 1px solid rgba(149, 198, 207, 0.45);
  background: rgba(10, 19, 22, 0.95);
  color: #F4FAFC;
  font-size: 16px;
  font-weight: 800;
  cursor: pointer;
}
.hb-slider-bar {
  flex: 1;
  height: 10px;
  background: rgba(8, 15, 18, 0.96);
  border: 1px solid rgba(149, 198, 207, 0.35);
}
.hb-slider-fill {
  height: 100%;
  width: 50%;
  background: linear-gradient(90deg, ${PALETTE.hudCyan} 0%, ${PALETTE.focusEmber} 100%);
}
.hb-slider-value {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 15px;
  font-weight: 700;
  color: #FFE4C4;
  text-align: right;
}

/* Sentinel Shrine 3-Card Hero UI (ref-05, zero blur) */
.hb-shrine-overlay {
  background: radial-gradient(ellipse at 50% 42%, rgba(16, 26, 30, 0.96) 0%, rgba(6, 12, 14, 0.98) 70%, rgba(4, 7, 9, 0.99) 100%);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 24px 56px 22px 56px;
  box-sizing: border-box;
}
.hb-shrine-header {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hb-shrine-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.hb-shrine-title {
  margin: 0;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 30px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #CDE2E8;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92);
}
.hb-shrine-close-btn {
  appearance: none;
  border: 1px solid rgba(149, 198, 207, 0.45);
  background: rgba(12, 23, 27, 0.95);
  color: #E2F2F6;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.1em;
  padding: 6px 16px;
  cursor: pointer;
}
.hb-shrine-rule {
  height: 1px;
  width: 100%;
  background: linear-gradient(90deg, rgba(149, 198, 207, 0.72) 0%, rgba(149, 198, 207, 0.28) 70%, transparent 100%);
}
.hb-shrine-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  flex: 1;
  margin: 12px 0;
}
.hb-shrine-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: linear-gradient(180deg, rgba(14, 21, 24, 0.97) 0%, rgba(7, 11, 14, 0.98) 100%);
  border: 2px solid rgba(98, 122, 130, 0.44);
  box-sizing: border-box;
}
.hb-shrine-card::before,
.hb-shrine-card::after {
  content: "";
  position: absolute;
  left: -4px;
  right: -4px;
  height: 2px;
  background: linear-gradient(90deg, transparent 0%, rgba(149, 198, 207, 0.36) 20%, rgba(149, 198, 207, 0.36) 80%, transparent 100%);
  pointer-events: none;
}
.hb-shrine-card::before {
  top: -6px;
}
.hb-shrine-card::after {
  bottom: -6px;
}
.hb-shrine-card.is-secondary {
  border-color: ${PALETTE.shrineSecondary};
  box-shadow: inset 0 0 30px rgba(149, 198, 207, 0.22), 0 0 16px rgba(149, 198, 207, 0.14);
}
.hb-shrine-card.is-secondary::before,
.hb-shrine-card.is-secondary::after {
  background: linear-gradient(90deg, transparent 0%, ${PALETTE.shrineSecondary} 15%, #D8F5FC 50%, ${PALETTE.shrineSecondary} 85%, transparent 100%);
}
.hb-shrine-card.is-active {
  border-color: #E86320;
  background: linear-gradient(180deg, rgba(40, 19, 11, 0.97) 0%, rgba(12, 11, 13, 0.98) 100%);
  box-shadow: inset 0 0 38px rgba(232, 99, 32, 0.34), 0 0 24px rgba(232, 99, 32, 0.36);
}
.hb-shrine-card.is-active::before,
.hb-shrine-card.is-active::after {
  background: linear-gradient(90deg, transparent 0%, #E86320 12%, #FFB874 50%, #E86320 88%, transparent 100%);
}
.hb-shrine-hero {
  position: relative;
  height: 150px;
  width: 100%;
  overflow: hidden;
  background: #070A0C;
  border: 1px solid rgba(149, 198, 207, 0.34);
  box-shadow: inset 0 0 26px rgba(0, 0, 0, 0.72);
  box-sizing: border-box;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.hb-shrine-card.is-secondary .hb-shrine-hero {
  border-color: rgba(149, 198, 207, 0.62);
  box-shadow: inset 0 0 24px rgba(149, 198, 207, 0.24);
}
.hb-shrine-card.is-active .hb-shrine-hero {
  border-color: rgba(232, 99, 32, 0.84);
  box-shadow: inset 0 0 32px rgba(232, 99, 32, 0.36);
}
.hb-shrine-hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  pointer-events: none;
}
.hb-shrine-bracket {
  position: absolute;
  width: 14px;
  height: 14px;
  border-color: #9A8466;
  border-style: solid;
  border-width: 0;
  pointer-events: none;
  z-index: 2;
}
.hb-shrine-card.is-active .hb-shrine-bracket {
  border-color: #F4934A;
}
.hb-shrine-card.is-secondary .hb-shrine-bracket {
  border-color: #A8D4DE;
}
.hb-shrine-bracket.is-tl {
  left: 4px;
  top: 4px;
  border-top-width: 2px;
  border-left-width: 2px;
}
.hb-shrine-bracket.is-tr {
  right: 4px;
  top: 4px;
  border-top-width: 2px;
  border-right-width: 2px;
}
.hb-shrine-bracket.is-bl {
  left: 4px;
  bottom: 4px;
  border-bottom-width: 2px;
  border-left-width: 2px;
}
.hb-shrine-bracket.is-br {
  right: 4px;
  bottom: 4px;
  border-bottom-width: 2px;
  border-right-width: 2px;
}
.hb-shrine-card-head {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 5px 10px 8px 10px;
  background: linear-gradient(180deg, rgba(5, 9, 11, 0.86) 0%, rgba(5, 9, 11, 0.32) 72%, transparent 100%);
}
.hb-shrine-card-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 21px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #F6F1E8;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.96);
}
.hb-shrine-card-badge-bar {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px 5px 10px;
  background: linear-gradient(0deg, rgba(5, 9, 11, 0.92) 0%, rgba(5, 9, 11, 0.44) 72%, transparent 100%);
}
.hb-shrine-card-badge {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: ${PALETTE.currencyGold};
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.96);
}
.hb-shrine-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
}
.hb-shrine-row {
  appearance: none;
  width: 100%;
  text-align: left;
  padding: 6px 9px;
  background: rgba(11, 20, 24, 0.94);
  border: 1px solid rgba(149, 198, 207, 0.24);
  color: #DFEFF4;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hb-shrine-row.is-focused {
  border-color: #E86320;
  background: rgba(94, 36, 14, 0.80);
}
.hb-shrine-row.is-owned {
  border-color: rgba(88, 240, 120, 0.55);
  background: rgba(14, 36, 24, 0.9);
}
.hb-shrine-row.is-locked {
  opacity: 0.58;
}
.hb-shrine-row-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}
.hb-shrine-row-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 15px;
  font-weight: 700;
  color: #F7FBFC;
}
.hb-shrine-row-cost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 14px;
  font-weight: 800;
  color: ${PALETTE.currencyGold};
}
.hb-shrine-row-cost.is-owned {
  color: ${PALETTE.sigilEmerald};
}
.hb-shrine-row-cost.is-locked {
  color: #9FB2B8;
}
.hb-shrine-row-desc {
  font-size: 14px;
  line-height: 1.2;
  color: #BBD4DC;
}
.hb-shrine-loadout {
  border-top: 1px solid rgba(149, 198, 207, 0.26);
  padding-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.hb-shrine-loadout-title {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #9ED0DC;
}
.hb-shrine-loadout-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.hb-shrine-equip-btn {
  appearance: none;
  border: 1px solid rgba(149, 198, 207, 0.34);
  background: rgba(10, 20, 24, 0.94);
  color: #CBE3EA;
  font-size: 14px;
  font-weight: 700;
  padding: 4px 7px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}
.hb-shrine-equip-btn.is-equipped {
  border-color: ${PALETTE.sigilEmerald};
  color: #C8FFE0;
}
.hb-shrine-equip-btn.is-focused {
  border-color: #E86320;
  background: rgba(114, 44, 16, 0.84);
  color: #FFF7EC;
}
.hb-shrine-equip-btn.is-locked {
  opacity: 0.45;
}
.hb-shrine-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.hb-shrine-wallet {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 16px;
  font-weight: 700;
  color: #D4E8EE;
}

/* 0.15x Slow-Mo Radial Weapon Wheel (380px, zero blur) */
.hb-weapon-wheel-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(7, 13, 14, 0.56);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}
.hb-weapon-wheel {
  position: relative;
  width: 380px;
  height: 380px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(16, 29, 34, 0.96) 0%, rgba(7, 13, 14, 0.96) 72%);
  border: 2px solid rgba(232, 106, 36, 0.78);
  box-shadow: 0 0 36px rgba(0, 0, 0, 0.92), inset 0 0 24px rgba(126, 230, 242, 0.14);
}
.hb-wheel-hub {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 174px;
  height: 174px;
  border-radius: 50%;
  background: rgba(7, 13, 14, 0.96);
  border: 1.5px solid rgba(149, 198, 207, 0.5);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 12px;
  box-sizing: border-box;
  gap: 4px;
}
.hb-wheel-hub-name {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #FFF3E2;
}
.hb-wheel-hub-ammo {
  font-size: 14px;
  font-weight: 800;
  color: ${PALETTE.hudCyan};
}
.hb-wheel-hub-meta {
  font-size: 14px;
  font-weight: 600;
  color: #B4D2DC;
  line-height: 1.2;
}
.hb-wheel-node {
  position: absolute;
  width: 84px;
  height: 58px;
  transform: translate(-50%, -50%);
  appearance: none;
  border: 1.5px solid rgba(149, 198, 207, 0.44);
  background: rgba(11, 21, 25, 0.96);
  color: #DCF0F5;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 3px;
  cursor: pointer;
}
.hb-wheel-node.is-equipped {
  border-color: ${PALETTE.hudCyan};
}
.hb-wheel-node.is-hovered {
  border-color: ${PALETTE.focusEmber};
  background: rgba(148, 52, 16, 0.9);
  color: #FFF7EC;
  box-shadow: 0 0 14px rgba(232, 106, 36, 0.65);
}
.hb-wheel-node-label {
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.05em;
  line-height: 1;
}
.hb-wheel-node-ammo {
  font-size: 14px;
  font-weight: 700;
  color: #AEDCE6;
  line-height: 1;
}
.hb-wheel-quick-bar {
  position: absolute;
  left: 50%;
  bottom: -62px;
  transform: translateX(-50%);
  display: flex;
  gap: 10px;
  white-space: nowrap;
}
.hb-wheel-quick-btn {
  appearance: none;
  border: 1px solid rgba(149, 198, 207, 0.5);
  background: rgba(7, 13, 14, 0.95);
  color: #E2F4F8;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 6px 14px;
  cursor: pointer;
}

/* Victory / Defeat Summary Grid */
.hb-summary-card {
  max-width: 820px;
  margin-top: 20px;
  padding: 18px 22px;
  background: linear-gradient(180deg, rgba(13, 24, 28, 0.96) 0%, rgba(7, 13, 14, 0.96) 100%);
  border: 1px solid rgba(232, 106, 36, 0.58);
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
}
.hb-stat-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hb-stat-label {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.07em;
  color: #9CC0CA;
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
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.05em;
  color: #CEE3E9;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
}
`;
}

export function buildSlayerPortraitSvg(doc: Document): {
  readonly svg: Element;
  readonly moodLayers: ReadonlyMap<SlayerPortraitMood, Element>;
} {
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    class: "hb-slayer-portrait",
    viewBox: "0 0 56 62",
    "data-portrait-mood": "neutral",
  });

  const backdrop = createSvgElement(doc, "polygon");
  setAttrs(backdrop, {
    points: "28,2 50,14 48,46 28,60 8,46 6,14",
    fill: "rgba(9, 20, 24, 0.94)",
    stroke: "#5E98AA",
    "stroke-width": "1.6",
  });
  const helm = createSvgElement(doc, "path");
  setAttrs(helm, {
    d: "M12 24 C12 11 20 6 28 6 C36 6 44 11 44 24 L42 42 L34 52 H22 L14 42 Z",
    fill: "#2A4A56",
    stroke: "#C4E4EE",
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

  const moodLayers = new Map<SlayerPortraitMood, Element>();
  const addMoodLayer = (mood: SlayerPortraitMood, build: (g: Element) => void): void => {
    const g = createSvgElement(doc, "g");
    setAttrs(g, { "data-mood-layer": mood, display: mood === "neutral" ? "inline" : "none" });
    build(g);
    svg.appendChild(g);
    moodLayers.set(mood, g);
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

  addMoodLayer("bruised", (g) => {
    const eyes = createSvgElement(doc, "path");
    setAttrs(eyes, {
      d: "M19 31 L25 33 M31 33 L37 31",
      stroke: "#D6EFF6",
      "stroke-width": "2.2",
    });
    const scar = createSvgElement(doc, "path");
    setAttrs(scar, {
      d: "M33 21 L38 30 M20 38 L25 42",
      stroke: "#9E2A2B",
      "stroke-width": "1.8",
    });
    const mouth = createSvgElement(doc, "path");
    setAttrs(mouth, { d: "M22 40 L33 39", stroke: "#18303A", "stroke-width": "2.2" });
    g.appendChild(eyes);
    g.appendChild(scar);
    g.appendChild(mouth);
  });

  addMoodLayer("critical", (g) => {
    const glow = createSvgElement(doc, "polygon");
    setAttrs(glow, {
      points: "28,4 48,15 46,45 28,58 10,45 8,15",
      fill: "rgba(217, 36, 36, 0.34)",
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

  return { svg, moodLayers };
}

export function buildWeaponSilhouetteSvg(
  doc: Document,
  weaponId: WeaponId,
  options?: { readonly width?: number; readonly height?: number },
): Element {
  const width = options?.width ?? 88;
  const height = options?.height ?? 26;
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    width: String(width),
    height: String(height),
    viewBox: "0 0 96 28",
    "data-weapon-svg": weaponId,
  });

  const main = createSvgElement(doc, "path");
  const accent = createSvgElement(doc, "path");

  switch (weaponId) {
    case "combat-shotgun":
      setAttrs(main, {
        d: "M4 12 H68 L76 9 H90 V15 H68 L58 18 H38 L28 25 H18 L24 17 H4 Z",
        fill: "#CCE2E8",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, { d: "M30 8 H66 V11 H30 Z", fill: "#F2FBFE" });
      break;
    case "super-shotgun":
      setAttrs(main, {
        d: "M8 10 H86 V15 H56 L48 18 H32 L22 25 H12 L19 16 H8 Z",
        fill: "#D4E4E8",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, {
        d: "M44 6 H88 V10 H44 Z M56 16 L70 21 L66 23 L52 17 Z",
        fill: "#F5C28E",
      });
      break;
    case "shredder":
      setAttrs(main, {
        d: "M6 12 H44 L50 8 H88 V17 H50 L44 21 H26 L18 25 H10 L16 17 H6 Z",
        fill: "#C4DCE2",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, {
        d: "M54 5 L58 8 H50 Z M66 5 L70 8 H62 Z M78 5 L82 8 H74 Z",
        fill: "#FFE09E",
      });
      break;
    case "impaler":
      setAttrs(main, {
        d: "M4 13 H46 L52 10 H94 V14 H58 L46 19 H26 L18 25 H10 L16 18 H4 Z",
        fill: "#D6E8EE",
        stroke: "#070D0E",
        "stroke-width": "1.3",
      });
      setAttrs(accent, {
        d: "M34 6 H64 V9 H34 Z M82 9 L94 12 L82 15 Z",
        fill: PALETTE.hudCyan,
      });
      break;
    case "accelerator":
      setAttrs(main, {
        d: "M8 10 H78 L86 13 V19 H50 L40 22 H24 L18 25 H10 L16 18 H8 Z",
        fill: "#C0DAE2",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, {
        d: "M38 11 H76 V16 H38 Z",
        fill: PALETTE.plasmaBlue,
      });
      break;
    case "cycler":
      setAttrs(main, {
        d: "M8 9 H82 V14 H60 V16 H82 V21 H42 L26 25 H14 L20 17 H8 Z",
        fill: "#C9DCE6",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, {
        d: "M36 12 H78 V18 H36 Z",
        fill: PALETTE.currencyWraithstone,
      });
      break;
    case "chainshot":
      setAttrs(main, {
        d: "M8 12 H56 L62 8 H74 L84 14 L74 20 H56 L42 18 H26 L18 25 H10 L16 17 H8 Z",
        fill: "#D0D8DC",
        stroke: "#070D0E",
        "stroke-width": "1.4",
      });
      setAttrs(accent, {
        d: "M74 6 L82 9 L90 14 L82 19 L74 22 L70 14 Z",
        fill: PALETTE.focusEmber,
      });
      break;
    case "bfc":
      setAttrs(main, {
        d: "M6 12 H78 L92 14 L78 16 H44 L34 25 H24 L30 16 H6 Z M54 2 L70 14 L54 26 L48 24 L60 14 L48 4 Z",
        fill: "#D8EBF2",
        stroke: "#070D0E",
        "stroke-width": "1.3",
      });
      setAttrs(accent, {
        d: "M42 12.5 H90 V15.5 H42 Z",
        fill: PALETTE.parryGreenCore,
      });
      break;
  }

  svg.appendChild(main);
  svg.appendChild(accent);
  return svg;
}

export function buildMeleeSilhouetteSvg(
  doc: Document,
  meleeId: MeleeWeaponId,
  options?: { readonly size?: number },
): Element {
  const size = options?.size ?? 30;
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    width: String(size),
    height: String(size),
    viewBox: "0 0 32 32",
    "data-melee-svg": meleeId,
  });

  const shape = createSvgElement(doc, "path");
  switch (meleeId) {
    case "gauntlet":
      setAttrs(shape, {
        d: "M7 14 L11 8 H22 L26 14 L23 25 H10 Z M11 11 V17 M16 10 V17 M21 11 V17",
        fill: "#D4EAF0",
        stroke: "#070D0E",
        "stroke-width": "1.6",
      });
      break;
    case "flail":
      setAttrs(shape, {
        d: "M6 26 L15 17 M15 17 L19 13 M22 5 L25 9 L29 10 L26 14 L28 18 L23 17 L20 20 L18 15 L15 13 L19 10 Z",
        fill: "#E0C9A6",
        stroke: "#070D0E",
        "stroke-width": "1.6",
      });
      break;
    case "dreadmace":
      setAttrs(shape, {
        d: "M5 27 L16 16 M14 6 L20 4 L27 11 L25 18 L18 19 L12 13 Z M18 3 L21 8 M28 10 L23 13",
        fill: "#F0A868",
        stroke: "#070D0E",
        "stroke-width": "1.6",
      });
      break;
  }

  svg.appendChild(shape);
  return svg;
}

export function buildShieldRuneIconSvg(
  doc: Document,
  runeId: ShieldRuneId,
  options?: { readonly size?: number },
): Element {
  const size = options?.size ?? 20;
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    width: String(size),
    height: String(size),
    viewBox: "0 0 28 28",
    "data-rune-svg": runeId,
  });

  const ring = createSvgElement(doc, "circle");
  setAttrs(ring, {
    cx: "14",
    cy: "14",
    r: "12",
    fill: "rgba(9, 19, 23, 0.94)",
    stroke: "#7EE6F2",
    "stroke-width": "1.6",
  });
  svg.appendChild(ring);

  const glyph = createSvgElement(doc, "path");
  switch (runeId) {
    case "ground-fissure":
      setAttrs(glyph, {
        d: "M7 20 L12 14 L10 12 L16 6 L15 13 L21 19 L14 17 Z",
        fill: PALETTE.superheatAmber,
      });
      break;
    case "holy-swarm":
      setAttrs(glyph, {
        d: "M14 5 L16 15 L14 21 L12 15 Z M6 10 L11 16 L8 20 L5 14 Z M22 10 L23 14 L20 20 L17 16 Z",
        fill: PALETTE.parryGreenCore,
      });
      break;
    case "auto-turret":
      setAttrs(glyph, {
        d: "M8 10 H20 V17 H8 Z M11 6 H17 V10 H11 Z M14 17 V22 M9 22 H19",
        fill: PALETTE.hudCyan,
      });
      break;
    case "heaven-splitter":
      setAttrs(glyph, {
        d: "M16 4 L8 15 H14 L12 24 L20 13 H14 Z",
        fill: "#D4B8FF",
      });
      break;
  }

  svg.appendChild(glyph);
  return svg;
}

export function buildCurrencyIconSvg(
  doc: Document,
  kind: "gold" | "ruby" | "wraithstone" | "life-sigil",
  options?: { readonly size?: number },
): Element {
  const size = options?.size ?? 20;
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    width: String(size),
    height: String(size),
    viewBox: "0 0 24 24",
    "data-currency-svg": kind,
  });

  const shape = createSvgElement(doc, "path");
  switch (kind) {
    case "gold":
      setAttrs(shape, {
        d: "M12 3 L21 20 H3 Z",
        fill: PALETTE.currencyGold,
        stroke: "#4E3408",
        "stroke-width": "1.6",
      });
      break;
    case "ruby":
      setAttrs(shape, {
        d: "M12 2 L20 9 L16 21 H8 L4 9 Z",
        fill: PALETTE.currencyRuby,
        stroke: "#4A0E08",
        "stroke-width": "1.5",
      });
      break;
    case "wraithstone":
      setAttrs(shape, {
        d: "M12 2 L18 10 L14 22 L10 22 L6 10 Z",
        fill: PALETTE.currencyWraithstone,
        stroke: "#2C1258",
        "stroke-width": "1.5",
      });
      break;
    case "life-sigil":
      setAttrs(shape, {
        d: "M12 2 L19 7 L18 16 L12 22 L6 16 L5 7 Z",
        fill: PALETTE.sigilEmerald,
        stroke: "#0E3C1D",
        "stroke-width": "1.6",
      });
      break;
  }

  svg.appendChild(shape);
  return svg;
}

function appendSvgGradient(
  doc: Document,
  defs: Element,
  kind: "linearGradient" | "radialGradient",
  attrs: Readonly<Record<string, string>>,
  stops: readonly {
    readonly offset: string;
    readonly color: string;
    readonly opacity?: string;
  }[],
): void {
  const grad = createSvgElement(doc, kind);
  setAttrs(grad, attrs);
  for (const s of stops) {
    const stop = createSvgElement(doc, "stop");
    const stopAttrs: Record<string, string> = { offset: s.offset, "stop-color": s.color };
    if (s.opacity !== undefined) stopAttrs["stop-opacity"] = s.opacity;
    setAttrs(stop, stopAttrs);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);
}

function appendSvgChild(
  doc: Document,
  parent: Element,
  tag: string,
  attrs: Readonly<Record<string, string>>,
  text?: string,
): Element {
  const el = createSvgElement(doc, tag);
  setAttrs(el, attrs);
  if (text !== undefined) {
    el.textContent = text;
  }
  parent.appendChild(el);
  return el;
}

export function buildTitleCrestSvg(doc: Document, title: string): Element {
  const svg = createSvgElement(doc, "svg");
  setAttrs(svg, {
    class: "hb-brand-crest-svg",
    viewBox: "0 0 492 118",
    "data-title-crest": "true",
    role: "img",
    "aria-label": title,
  });

  const defs = createSvgElement(doc, "defs");
  // Heavy chiseled forged-bronze & weathered steel lettering gradient (#D4C3A3 -> #8F775A -> #3C2F24)
  appendSvgGradient(
    doc,
    defs,
    "linearGradient",
    { id: "hb-crest-metal", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
    [
      { offset: "0%", color: "#F1E5CE" },
      { offset: "22%", color: "#D4C3A3" },
      { offset: "48%", color: "#8F775A" },
      { offset: "56%", color: "#4C3B2D" },
      { offset: "78%", color: "#9A8060" },
      { offset: "100%", color: "#3C2F24" },
    ],
  );
  // Top specular bevel sheen
  appendSvgGradient(
    doc,
    defs,
    "linearGradient",
    { id: "hb-crest-bevel-hi", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
    [
      { offset: "0%", color: "#FFF6E5", opacity: "0.95" },
      { offset: "45%", color: "#D4C3A3", opacity: "0.42" },
      { offset: "100%", color: "#3C2F24", opacity: "0.08" },
    ],
  );
  // Dark forged iron crest escutcheon plate
  appendSvgGradient(
    doc,
    defs,
    "linearGradient",
    { id: "hb-crest-plate", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
    [
      { offset: "0%", color: "#212A2E", opacity: "0.94" },
      { offset: "50%", color: "#12181B", opacity: "0.96" },
      { offset: "100%", color: "#090C0E", opacity: "0.98" },
    ],
  );
  // Riveted metallic crest border
  appendSvgGradient(
    doc,
    defs,
    "linearGradient",
    { id: "hb-crest-rim", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
    [
      { offset: "0%", color: "#D4C3A3" },
      { offset: "32%", color: "#7D674E" },
      { offset: "58%", color: "#3C2F24" },
      { offset: "82%", color: "#A99070" },
      { offset: "100%", color: "#4D3C2D" },
    ],
  );
  // Forged crimson/ember underline sword-bar
  appendSvgGradient(
    doc,
    defs,
    "linearGradient",
    { id: "hb-crest-ember", x1: "0%", y1: "0%", x2: "100%", y2: "0%" },
    [
      { offset: "0%", color: "#58110A", opacity: "0.15" },
      { offset: "14%", color: "#C82D14" },
      { offset: "36%", color: "#E86320" },
      { offset: "50%", color: "#FFC278" },
      { offset: "64%", color: "#E86320" },
      { offset: "86%", color: "#C82D14" },
      { offset: "100%", color: "#58110A", opacity: "0.15" },
    ],
  );
  appendSvgGradient(
    doc,
    defs,
    "radialGradient",
    { id: "hb-crest-ember-halo", cx: "50%", cy: "82%", r: "52%" },
    [
      { offset: "0%", color: "#E8561A", opacity: "0.34" },
      { offset: "52%", color: "#A61E10", opacity: "0.14" },
      { offset: "100%", color: "#000000", opacity: "0" },
    ],
  );
  svg.appendChild(defs);

  // Warm furnace ember under-glow
  appendSvgChild(doc, svg, "ellipse", {
    cx: "246",
    cy: "86",
    rx: "230",
    ry: "32",
    fill: "url(#hb-crest-ember-halo)",
  });

  // Riveted chamfered metallic crest shield plate
  appendSvgChild(doc, svg, "path", {
    d: "M22 14 L50 6 H442 L470 14 L484 34 V70 L468 90 H24 L8 70 V34 Z",
    fill: "url(#hb-crest-plate)",
    stroke: "url(#hb-crest-rim)",
    "stroke-width": "2.6",
  });
  // Recessed inner metallic bevel groove
  appendSvgChild(doc, svg, "path", {
    d: "M28 19 L53 12 H439 L464 19 L476 36 V67 L463 84 H29 L16 67 V36 Z",
    fill: "none",
    stroke: "rgba(212, 195, 163, 0.34)",
    "stroke-width": "1",
  });

  // Twin side forged-steel crest fangs
  appendSvgChild(doc, svg, "path", {
    d: "M2 52 L14 36 V68 Z M490 52 L478 36 V68 Z",
    fill: "url(#hb-crest-rim)",
    stroke: "#1B140F",
    "stroke-width": "1.2",
  });

  // Distressed weathered steel scratch lines across backing plate
  appendSvgChild(doc, svg, "path", {
    d: "M68 18 L92 80 M158 14 L144 82 M334 15 L350 82 M412 18 L398 78 M38 48 H454",
    stroke: "rgba(212, 195, 163, 0.11)",
    "stroke-width": "1",
    fill: "none",
  });
  appendSvgChild(doc, svg, "path", {
    d: "M70 18 L94 80 M336 15 L352 82 M38 50 H454",
    stroke: "rgba(0, 0, 0, 0.55)",
    "stroke-width": "1.1",
    fill: "none",
  });

  // Top center notched sentinel crest crown
  appendSvgChild(doc, svg, "path", {
    d: "M212 6 L246 1 L280 6 L268 12 H224 Z",
    fill: "url(#hb-crest-rim)",
    stroke: "#1D1510",
    "stroke-width": "1.1",
  });

  // Four corner forged metallic rivets
  const rivets: readonly [number, number][] = [
    [32, 26],
    [460, 26],
    [32, 76],
    [460, 76],
  ];
  for (const [rx, ry] of rivets) {
    appendSvgChild(doc, svg, "circle", {
      cx: String(rx),
      cy: String(ry),
      r: "4.6",
      fill: "#1B1410",
      stroke: "#8F775A",
      "stroke-width": "1.1",
    });
    appendSvgChild(doc, svg, "circle", {
      cx: String(rx - 0.8),
      cy: String(ry - 0.8),
      r: "2.1",
      fill: "#D4C3A3",
    });
  }

  // Multi-layer chiseled metallic beveled HELLBREAKER wordmark
  const baseTextAttrs: Record<string, string> = {
    x: "246",
    "text-anchor": "middle",
    "font-family": 'Georgia, "Times New Roman", serif',
    "font-size": "46",
    "font-weight": "900",
    "letter-spacing": "4.2",
  };
  // 1. Deep forged cast drop shadow
  appendSvgChild(
    doc,
    svg,
    "text",
    {
      ...baseTextAttrs,
      y: "69",
      fill: "#040302",
      stroke: "#040302",
      "stroke-width": "8.5",
      "stroke-linejoin": "bevel",
      opacity: "0.94",
      "aria-hidden": "true",
    },
    title,
  );
  // 2. Subtle molten ember under-rim glow
  appendSvgChild(
    doc,
    svg,
    "text",
    {
      ...baseTextAttrs,
      y: "67",
      fill: "none",
      stroke: "#C93B16",
      "stroke-width": "4.2",
      "stroke-linejoin": "bevel",
      opacity: "0.52",
      "aria-hidden": "true",
    },
    title,
  );
  // 3. Heavy dark-iron chiseled bevel casing
  appendSvgChild(
    doc,
    svg,
    "text",
    {
      ...baseTextAttrs,
      y: "65",
      fill: "#261C15",
      stroke: "#241A13",
      "stroke-width": "6",
      "stroke-linejoin": "bevel",
      "aria-hidden": "true",
    },
    title,
  );
  // 4. Primary forged-bronze & weathered steel gradient face
  appendSvgChild(
    doc,
    svg,
    "text",
    {
      ...baseTextAttrs,
      y: "65",
      fill: "url(#hb-crest-metal)",
      stroke: "#E8D8BC",
      "stroke-width": "0.95",
      "data-title-text": "true",
    },
    title,
  );
  // 5. Crisp upper chiseled highlight sheen
  appendSvgChild(
    doc,
    svg,
    "text",
    {
      ...baseTextAttrs,
      y: "64",
      fill: "none",
      stroke: "url(#hb-crest-bevel-hi)",
      "stroke-width": "0.85",
      opacity: "0.78",
      "aria-hidden": "true",
    },
    title,
  );

  // Forged crimson/ember underline sword-bar + center ruby crossguard pommel
  appendSvgChild(doc, svg, "path", {
    d: "M16 101 L66 96 H426 L476 101 L426 106 H66 Z",
    fill: "url(#hb-crest-ember)",
    stroke: "#2C1008",
    "stroke-width": "1.2",
  });
  appendSvgChild(doc, svg, "line", {
    x1: "58",
    y1: "101",
    x2: "434",
    y2: "101",
    stroke: "#FFE3B0",
    "stroke-width": "1.1",
    opacity: "0.82",
  });
  appendSvgChild(doc, svg, "polygon", {
    points: "246,90 262,101 246,112 230,101",
    fill: "url(#hb-crest-rim)",
    stroke: "#1B120C",
    "stroke-width": "1.4",
  });
  appendSvgChild(doc, svg, "polygon", {
    points: "246,94 255,101 246,108 237,101",
    fill: "#E6352B",
    stroke: "#FFB470",
    "stroke-width": "0.8",
  });

  return svg;
}
