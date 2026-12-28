import { Actor, Color, CoordPlane, vec, type Canvas, type Scene } from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import {
  UI_FONT_FAMILY,
  createCrispCanvas,
  createDimBackdropActor,
  traceRoundedRect,
} from "../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import { GUNGEONEERS, GUNS, SYNERGIES } from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { GunId, GunWheelState, SynergyId } from "./types.ts";

const MAX_WHEEL_SLOTS = 10;

const WHEEL_CANVAS_W = 680;
const WHEEL_CANVAS_H = 440;
const WHEEL_HUB_X = WHEEL_CANVAS_W / 2;
const WHEEL_HUB_Y = 204;

const SLOT_CARD_W = 112;
const SLOT_CARD_H = 64;

const STICK_SELECT_THRESHOLD = 0.35;

const COLOR_SLOWMO_VIGNETTE = Color.fromRGB(6, 9, 18, 0.56);

const GAMEPAD_WHEEL_HINTS: readonly InlineHintToken[] = [
  { glyph: "DPAD" },
  " / Stick Select   ·   Release ",
  { glyph: "LB" },
  " Equip   ·   ",
  { glyph: "DPAD" },
  " ↓ Drop Gun",
];

const GAMEPAD_WHEEL_HINTS_NODROP: readonly InlineHintToken[] = [
  { glyph: "DPAD" },
  " / Stick Select   ·   Release ",
  { glyph: "LB" },
  " Equip   ·   Starter Gun",
];

const KEYBOARD_WHEEL_HINTS: readonly InlineHintToken[] = [
  "Mouse / A-D Select   ·   Release [Shift] / Click Equip   ·   [F] Drop Gun",
];

const KEYBOARD_WHEEL_HINTS_NODROP: readonly InlineHintToken[] = [
  "Mouse / A-D Select   ·   Release [Shift] / Click Equip   ·   Starter Gun",
];

export interface GunWheelInput {
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly leftJustPressed: boolean;
  readonly rightJustPressed: boolean;
  readonly upJustPressed: boolean;
  readonly downJustPressed: boolean;
  readonly dropJustPressed: boolean;
  readonly confirmJustPressed: boolean;
  readonly pointerScreenX?: number | null;
  readonly pointerScreenY?: number | null;
  readonly pointerClicked?: boolean;
}

export interface GunWheelInputResult {
  readonly selectionChanged: boolean;
  readonly confirmEquip: boolean;
  readonly dropSelected: boolean;
}

interface WheelSlotSnapshot {
  gunId: GunId;
  clip: number;
  reserve: number;
  infiniteReserve: boolean;
  hasSynergy: boolean;
}

interface WheelRenderState {
  slots: WheelSlotSnapshot[];
  activeWeaponIndex: number;
  selectedIndex: number;
  selectedSynergyName: string;
  timescalePercent: number;
  canDropSelected: boolean;
  gamepadConnected: boolean;
}

function traceChamferedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
): void {
  const c = Math.max(0, Math.min(cut, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  outlineWidth = 3,
): void {
  ctx.lineJoin = "round";
  ctx.lineWidth = outlineWidth;
  ctx.strokeStyle = "#0E0C12";
  ctx.strokeText(text, x, y + 1);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawSynergyBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  traceRoundedRect(ctx, cx - 7, cy - 7, 14, 14, 3);
  ctx.fillStyle = "rgba(8, 28, 48, 0.92)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#38BDF8";
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy - 4.5);
  ctx.lineTo(cx + 4, cy);
  ctx.lineTo(cx + 1.5, cy);
  ctx.lineTo(cx + 1.5, cy + 4.5);
  ctx.lineTo(cx - 1.5, cy + 4.5);
  ctx.lineTo(cx - 1.5, cy);
  ctx.lineTo(cx - 4, cy);
  ctx.closePath();
  ctx.fillStyle = "#38BDF8";
  ctx.fill();
  ctx.fillStyle = "#BAE6FD";
  ctx.fillRect(cx - 0.8, cy - 3, 1.6, 4);
  ctx.restore();
}

function findActiveSynergyNameForGun(gunId: GunId, activeSynergies: readonly SynergyId[]): string {
  for (let i = 0; i < activeSynergies.length; i += 1) {
    const activeId = activeSynergies[i];
    for (let j = 0; j < SYNERGIES.length; j += 1) {
      const def = SYNERGIES[j];
      if (def && def.id === activeId && def.requiredGun === gunId) {
        return def.name;
      }
    }
  }
  return "";
}

function computeSlotLocalCenter(
  index: number,
  count: number,
): { readonly x: number; readonly y: number } {
  if (count <= 1) {
    return { x: WHEEL_HUB_X, y: WHEEL_HUB_Y - 82 };
  }
  if (count === 2) {
    return {
      x: WHEEL_HUB_X + (index === 0 ? -170 : 170),
      y: WHEEL_HUB_Y,
    };
  }
  const rx = count <= 4 ? 196 : count <= 6 ? 228 : 252;
  const ry = count <= 4 ? 114 : count <= 6 ? 128 : 138;
  const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
  return {
    x: WHEEL_HUB_X + Math.cos(angle) * rx,
    y: WHEEL_HUB_Y + Math.sin(angle) * ry,
  };
}

function formatSlotAmmo(slot: WheelSlotSnapshot): string {
  if (slot.infiniteReserve) {
    return `${String(Math.max(0, slot.clip))}/∞`;
  }
  const total = Math.max(0, slot.clip) + Math.max(0, Math.floor(slot.reserve));
  if (total <= 0) {
    return "EMPTY";
  }
  return `${String(Math.max(0, slot.clip))}/${String(Math.max(0, Math.floor(slot.reserve)))}`;
}

function drawGunWheelCanvas(ctx: CanvasRenderingContext2D, state: WheelRenderState): void {
  const count = state.slots.length;
  if (count === 0) {
    return;
  }

  // Subtle dark radial halo behind wheel ring
  const ringHalo = ctx.createRadialGradient(
    WHEEL_HUB_X,
    WHEEL_HUB_Y,
    36,
    WHEEL_HUB_X,
    WHEEL_HUB_Y,
    315,
  );
  ringHalo.addColorStop(0, "rgba(12, 16, 28, 0.88)");
  ringHalo.addColorStop(0.75, "rgba(10, 12, 22, 0.72)");
  ringHalo.addColorStop(1, "rgba(10, 12, 22, 0)");
  ctx.fillStyle = ringHalo;
  ctx.fillRect(0, 0, WHEEL_CANVAS_W, WHEEL_CANVAS_H);

  // Subtle dashed orbital connector ring when 2+ guns are carried
  if (count >= 2) {
    const rx = count === 2 ? 170 : count <= 4 ? 196 : count <= 6 ? 228 : 252;
    const ry = count === 2 ? 1 : count <= 4 ? 114 : count <= 6 ? 128 : 138;
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    if (count === 2) {
      ctx.moveTo(WHEEL_HUB_X - rx, WHEEL_HUB_Y);
      ctx.lineTo(WHEEL_HUB_X + rx, WHEEL_HUB_Y);
    } else {
      ctx.ellipse(WHEEL_HUB_X, WHEEL_HUB_Y, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Connector beam from center hub to highlighted weapon slot
  const selectedSlot = state.slots[state.selectedIndex] ?? state.slots[0];
  if (selectedSlot) {
    const selPos = computeSlotLocalCenter(state.selectedIndex, count);
    ctx.save();
    ctx.strokeStyle = selectedSlot.hasSynergy
      ? "rgba(56, 189, 248, 0.55)"
      : "rgba(250, 204, 21, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(WHEEL_HUB_X, WHEEL_HUB_Y);
    ctx.lineTo(selPos.x, selPos.y);
    ctx.stroke();
    ctx.restore();
  }

  // --- Center Hub Medallion: Highlighted Gun Info + Slow-Mo Time-Dilation Indicator ---
  const hubW = 212;
  const hubH = 98;
  traceChamferedRect(ctx, WHEEL_HUB_X - hubW / 2, WHEEL_HUB_Y - hubH / 2, hubW, hubH, 10);
  ctx.fillStyle = "rgba(12, 14, 24, 0.94)";
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle =
    selectedSlot && selectedSlot.hasSynergy ? "#38BDF8" : "rgba(245, 194, 66, 0.85)";
  ctx.stroke();

  // Slow-mo pill at top edge of center hub
  traceRoundedRect(ctx, WHEEL_HUB_X - 54, WHEEL_HUB_Y - hubH / 2 - 10, 108, 18, 4);
  ctx.fillStyle = "#0F172A";
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "#38BDF8";
  ctx.stroke();
  ctx.font = `800 10px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#7DD3FC";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `SLOW-MO · ${String(state.timescalePercent)}%`,
    WHEEL_HUB_X,
    WHEEL_HUB_Y - hubH / 2 - 1,
  );

  if (selectedSlot) {
    const gunDef = GUNS[selectedSlot.gunId];
    ctx.font = `800 15px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawOutlinedText(ctx, gunDef.name.toUpperCase(), WHEEL_HUB_X, WHEEL_HUB_Y - 16, "#FDE047", 3);

    ctx.font = `600 11px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#CBD5E1";
    ctx.fillText(gunDef.subtitle, WHEEL_HUB_X, WHEEL_HUB_Y + 4);

    if (state.selectedSynergyName.length > 0) {
      ctx.font = `800 11px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#38BDF8";
      ctx.fillText(`▲ ${state.selectedSynergyName.toUpperCase()}`, WHEEL_HUB_X, WHEEL_HUB_Y + 24);
    } else {
      const modeTag =
        gunDef.fireMode === "beam"
          ? "CONTINUOUS BEAM"
          : gunDef.fireMode === "charge"
            ? "CHARGE WEAPON"
            : gunDef.fireMode === "melee"
              ? "MELEE DEFLECT"
              : `DMG ${String(gunDef.damage)} · CLIP ${String(gunDef.clipSize)}`;
      ctx.font = `700 10px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#94A3B8";
      ctx.fillText(modeTag, WHEEL_HUB_X, WHEEL_HUB_Y + 24);
    }
  }

  // --- Radial Gun Cards ---
  for (let i = 0; i < count; i += 1) {
    const slot = state.slots[i];
    if (!slot) continue;
    const pos = computeSlotLocalCenter(i, count);
    const rx = pos.x - SLOT_CARD_W / 2;
    const ry = pos.y - SLOT_CARD_H / 2;
    const isSelected = i === state.selectedIndex;
    const isEquipped = i === state.activeWeaponIndex;
    const ammoText = formatSlotAmmo(slot);
    const isEmpty = ammoText === "EMPTY";

    traceChamferedRect(ctx, rx, ry, SLOT_CARD_W, SLOT_CARD_H, 7);
    ctx.fillStyle = isSelected ? "rgba(24, 30, 48, 0.95)" : "rgba(10, 12, 20, 0.84)";
    ctx.fill();

    // Spotlight behind pixel gun sprite
    const spot = ctx.createRadialGradient(pos.x, pos.y - 4, 4, pos.x, pos.y - 4, 48);
    spot.addColorStop(
      0,
      isSelected
        ? slot.hasSynergy
          ? "rgba(56, 189, 248, 0.34)"
          : "rgba(250, 204, 21, 0.30)"
        : "rgba(148, 163, 184, 0.14)",
    );
    spot.addColorStop(1, "rgba(10, 12, 20, 0)");
    ctx.fillStyle = spot;
    ctx.fillRect(rx + 2, ry + 2, SLOT_CARD_W - 4, SLOT_CARD_H - 4);

    ctx.lineWidth = isSelected ? 2.4 : isEquipped ? 1.6 : 1.1;
    ctx.strokeStyle = isSelected
      ? "#FDE047"
      : slot.hasSynergy
        ? "#38BDF8"
        : isEquipped
          ? "#E2E8F0"
          : "rgba(148, 163, 184, 0.62)";
    ctx.stroke();

    // Active highlight inner chamfer frame
    if (isSelected) {
      traceChamferedRect(ctx, rx + 3, ry + 3, SLOT_CARD_W - 6, SLOT_CARD_H - 6, 5);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(254, 240, 138, 0.45)";
      ctx.stroke();
    }

    // Slot index numeral (top-right)
    ctx.font = `800 10px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = isSelected ? "#FDE047" : "#94A3B8";
    ctx.fillText(String(i + 1), rx + SLOT_CARD_W - 6, ry + 5);

    // Synergy blue arrow badge (top-left)
    if (slot.hasSynergy) {
      drawSynergyBadge(ctx, rx + 12, ry + 12);
    } else if (isEquipped) {
      ctx.font = `800 8px ${UI_FONT_FAMILY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#38BDF8";
      ctx.fillText("IN HAND", rx + 6, ry + 5);
    }

    // Ammo count (bottom-right)
    ctx.font = `800 12px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    drawOutlinedText(
      ctx,
      ammoText,
      rx + SLOT_CARD_W - 6,
      ry + SLOT_CARD_H - 4,
      isEmpty ? "#F87171" : "#FFFFFF",
      3,
    );
  }

  // --- Bottom Control Prompt Ribbon ---
  traceRoundedRect(ctx, 44, WHEEL_CANVAS_H - 36, WHEEL_CANVAS_W - 88, 28, 6);
  ctx.fillStyle = "rgba(10, 13, 22, 0.90)";
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
  ctx.stroke();

  const hintTokens = state.gamepadConnected
    ? state.canDropSelected
      ? GAMEPAD_WHEEL_HINTS
      : GAMEPAD_WHEEL_HINTS_NODROP
    : state.canDropSelected
      ? KEYBOARD_WHEEL_HINTS
      : KEYBOARD_WHEEL_HINTS_NODROP;
  drawInlineHintLine(ctx, hintTokens, WHEEL_HUB_X, WHEEL_CANVAS_H - 22, {
    fontSize: 12,
    bold: true,
    color: "#E2E8F0",
    align: "center",
    glyphHeight: 16,
  });
}

function canDropGunWheelSlot(sim: GungeonSimulation, slotIndex: number): boolean {
  if (sim.phase === "select") {
    return false;
  }
  const weapons = sim.player.weapons;
  if (weapons.length <= 1) {
    return false;
  }
  const slot = weapons[slotIndex];
  if (!slot) {
    return false;
  }
  const starterGun = GUNGEONEERS[sim.player.gungeoneerId].startingGuns[0];
  return slot.gunId !== starterGun;
}

export class GungeonGunWheel {
  private readonly scene: Scene;
  private readonly atlas: GungeonSpriteAtlas;
  private readonly screenCenterX: number;
  private readonly screenCenterY: number;
  private readonly nonLabelGraphicActors: Actor[] = [];

  private readonly vignetteActor: Actor;
  private readonly wheelPanelActor: Actor;
  private wheelCanvas: Canvas | null = null;
  private readonly slotSpriteActors: Actor[] = [];
  private readonly slotSpriteKeys: (GunId | null)[] = [];

  private readonly renderState: WheelRenderState = {
    slots: [],
    activeWeaponIndex: 0,
    selectedIndex: 0,
    selectedSynergyName: "",
    timescalePercent: 18,
    canDropSelected: false,
    gamepadConnected: false,
  };

  private openVisible = false;
  private lastSignature = "";
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas, width: number, height: number) {
    this.scene = scene;
    this.atlas = atlas;
    this.screenCenterX = width / 2;
    this.screenCenterY = height / 2;

    // True 0-VRAM onPostDraw dim backdrop (avoids 3.52 MB GPU + 3.52 MB CPU Rectangle raster)
    this.vignetteActor = createDimBackdropActor({
      name: "gungeon-gun-wheel-vignette",
      width,
      height,
      color: COLOR_SLOWMO_VIGNETTE,
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    this.vignetteActor.graphics.isVisible = false;
    scene.add(this.vignetteActor);

    // Lazily backed wheel panel canvas (allocated ONLY while wheel is open!)
    this.wheelPanelActor = new Actor({
      name: "gungeon-gun-wheel-panel",
      pos: vec(this.screenCenterX, this.screenCenterY),
      z: 61,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.wheelPanelActor, { screenSpace: true });
    this.wheelPanelActor.graphics.isVisible = false;
    scene.add(this.wheelPanelActor);
    this.nonLabelGraphicActors.push(this.wheelPanelActor);
  }

  isOpen(): boolean {
    return this.openVisible;
  }

  getSlotScreenCenter(index: number, count: number): { readonly x: number; readonly y: number } {
    const local = computeSlotLocalCenter(index, count);
    return {
      x: this.screenCenterX - WHEEL_CANVAS_W / 2 + local.x,
      y: this.screenCenterY - WHEEL_CANVAS_H / 2 + local.y,
    };
  }

  hitTestSlot(screenX: number, screenY: number, weaponCount: number): number {
    const count = Math.min(MAX_WHEEL_SLOTS, Math.max(0, weaponCount));
    const halfW = SLOT_CARD_W / 2 + 6;
    const halfH = SLOT_CARD_H / 2 + 6;
    for (let i = 0; i < count; i += 1) {
      const c = this.getSlotScreenCenter(i, count);
      if (Math.abs(screenX - c.x) <= halfW && Math.abs(screenY - c.y) <= halfH) {
        return i;
      }
    }
    return -1;
  }

  selectByStick(stickX: number, stickY: number, weaponCount: number): number {
    const count = Math.min(MAX_WHEEL_SLOTS, Math.max(0, weaponCount));
    if (count <= 1) {
      return count === 1 ? 0 : -1;
    }
    const mag = Math.hypot(stickX, stickY);
    if (mag < STICK_SELECT_THRESHOLD) {
      return -1;
    }
    if (count === 2) {
      return stickX >= 0 ? 1 : 0;
    }
    // Map stick angle (clockwise from top = -PI/2) to nearest radial sector
    const rawAngle = Math.atan2(stickY, stickX);
    let normalized = rawAngle + Math.PI / 2;
    while (normalized < 0) {
      normalized += Math.PI * 2;
    }
    while (normalized >= Math.PI * 2) {
      normalized -= Math.PI * 2;
    }
    const sector = Math.round((normalized / (Math.PI * 2)) * count) % count;
    return sector;
  }

  stepSelection(currentIndex: number, delta: -1 | 1, weaponCount: number): number {
    const count = Math.min(MAX_WHEEL_SLOTS, Math.max(0, weaponCount));
    if (count <= 0) {
      return 0;
    }
    return (currentIndex + delta + count) % count;
  }

  handleInput(
    sim: GungeonSimulation,
    wheelState: GunWheelState,
    input: GunWheelInput,
  ): GunWheelInputResult {
    const count = Math.min(MAX_WHEEL_SLOTS, sim.player.weapons.length);
    if (!wheelState.open || count <= 0) {
      this.lastPointerX = null;
      this.lastPointerY = null;
      return { selectionChanged: false, confirmEquip: false, dropSelected: false };
    }

    const prevIndex = Math.max(0, Math.min(count - 1, wheelState.selectedIndex));
    let nextIndex = prevIndex;
    let confirmEquip = input.confirmJustPressed;

    // 1. Mouse hover / click directly on a radial weapon card (gated on actual > 2px pointer
    // movement so a stationary cursor NEVER hijacks Xbox Stick / D-Pad / keyboard selection!)
    if (
      input.pointerScreenX !== null &&
      input.pointerScreenX !== undefined &&
      input.pointerScreenY !== null &&
      input.pointerScreenY !== undefined &&
      Number.isFinite(input.pointerScreenX) &&
      Number.isFinite(input.pointerScreenY)
    ) {
      const px = input.pointerScreenX;
      const py = input.pointerScreenY;
      let pointerMoved = false;
      if (this.lastPointerX === null || this.lastPointerY === null) {
        this.lastPointerX = px;
        this.lastPointerY = py;
      } else if (Math.hypot(px - this.lastPointerX, py - this.lastPointerY) > 2) {
        pointerMoved = true;
        this.lastPointerX = px;
        this.lastPointerY = py;
      }
      if (pointerMoved || input.pointerClicked) {
        this.lastPointerX = px;
        this.lastPointerY = py;
        const hovered = this.hitTestSlot(px, py, count);
        if (hovered >= 0) {
          nextIndex = hovered;
          if (input.pointerClicked) {
            confirmEquip = true;
          }
        }
      }
    }

    // 2. Xbox Right Stick or Left Stick radial aim selection
    const aimMag = Math.hypot(input.aimX, input.aimY);
    const moveMag = Math.hypot(input.moveX, input.moveY);
    if (aimMag >= STICK_SELECT_THRESHOLD) {
      const stickIdx = this.selectByStick(input.aimX, input.aimY, count);
      if (stickIdx >= 0) {
        nextIndex = stickIdx;
      }
    } else if (moveMag >= STICK_SELECT_THRESHOLD) {
      const stickIdx = this.selectByStick(input.moveX, input.moveY, count);
      if (stickIdx >= 0) {
        nextIndex = stickIdx;
      }
    }

    // 3. D-Pad / A-D discrete stepping (skip down step on drop frame because Xbox DPAD Down
    // sets both dpadDown and down simultaneously — prevents stepping backward before dropping!)
    if (input.rightJustPressed || input.upJustPressed) {
      nextIndex = this.stepSelection(nextIndex, 1, count);
    } else if (input.leftJustPressed || (input.downJustPressed && !input.dropJustPressed)) {
      nextIndex = this.stepSelection(nextIndex, -1, count);
    }

    wheelState.selectedIndex = nextIndex;
    const canDropSelected = canDropGunWheelSlot(sim, nextIndex);
    return {
      selectionChanged: nextIndex !== prevIndex,
      confirmEquip,
      dropSelected: input.dropJustPressed && canDropSelected,
    };
  }

  sync(sim: GungeonSimulation, wheelState: GunWheelState, gamepadConnected: boolean): void {
    const shouldOpen = wheelState.open && sim.player.weapons.length > 0;
    if (!shouldOpen) {
      if (this.openVisible) {
        this.hideAndReleaseCanvas();
      }
      return;
    }

    if (!this.openVisible) {
      this.openVisible = true;
      this.ensureWheelCanvas();
      this.vignetteActor.graphics.isVisible = true;
      this.wheelPanelActor.graphics.isVisible = true;
    }

    const p = sim.player;
    const count = Math.min(MAX_WHEEL_SLOTS, p.weapons.length);
    const clampedSelected = Math.max(0, Math.min(count - 1, wheelState.selectedIndex));
    if (wheelState.selectedIndex !== clampedSelected) {
      wheelState.selectedIndex = clampedSelected;
    }

    const timescalePct = Math.round(Math.max(0.05, Math.min(1, wheelState.timescale)) * 100);
    const canDropSelected = canDropGunWheelSlot(sim, clampedSelected);

    // Build compact diff signature (zero extra canvas redraws while idle!)
    let sig = `${String(count)}|${String(p.activeWeaponIndex)}|${String(clampedSelected)}|${String(timescalePct)}|${canDropSelected ? "d" : "n"}|${gamepadConnected ? "g" : "k"}|${p.activeSynergies.join(",")}`;
    for (let i = 0; i < count; i += 1) {
      const w = p.weapons[i];
      if (!w) continue;
      sig += `;${w.gunId}:${String(w.clip)}:${String(Math.floor(w.reserve))}`;
    }

    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      const slots = this.renderState.slots;
      slots.length = count;
      for (let i = 0; i < count; i += 1) {
        const w = p.weapons[i];
        if (!w) continue;
        const gunDef = GUNS[w.gunId];
        const synergyName = findActiveSynergyNameForGun(w.gunId, p.activeSynergies);
        const existing = slots[i];
        if (existing) {
          existing.gunId = w.gunId;
          existing.clip = w.clip;
          existing.reserve = w.reserve;
          existing.infiniteReserve = gunDef.infiniteReserve;
          existing.hasSynergy = synergyName.length > 0;
        } else {
          slots[i] = {
            gunId: w.gunId,
            clip: w.clip,
            reserve: w.reserve,
            infiniteReserve: gunDef.infiniteReserve,
            hasSynergy: synergyName.length > 0,
          };
        }
      }

      const selWeapon = p.weapons[clampedSelected];
      this.renderState.activeWeaponIndex = p.activeWeaponIndex;
      this.renderState.selectedIndex = clampedSelected;
      this.renderState.selectedSynergyName = selWeapon
        ? findActiveSynergyNameForGun(selWeapon.gunId, p.activeSynergies)
        : "";
      this.renderState.timescalePercent = timescalePct;
      this.renderState.canDropSelected = canDropSelected;
      this.renderState.gamepadConnected = gamepadConnected;

      // Lazily grow and sync gun sprite actors cleanly on each radial slot
      this.ensureSlotSpriteActors(count);
      for (let i = 0; i < this.slotSpriteActors.length; i += 1) {
        const actor = this.slotSpriteActors[i];
        if (!actor) continue;
        if (i >= count) {
          actor.graphics.isVisible = false;
          this.slotSpriteKeys[i] = null;
          continue;
        }
        const w = p.weapons[i];
        if (!w) {
          actor.graphics.isVisible = false;
          continue;
        }
        if (this.slotSpriteKeys[i] !== w.gunId) {
          this.slotSpriteKeys[i] = w.gunId;
          actor.graphics.use(this.atlas.getGunGraphic(w.gunId));
        }
        const screenCenter = this.getSlotScreenCenter(i, count);
        actor.pos.setTo(screenCenter.x, screenCenter.y - 4);
        const scale = i === clampedSelected ? 1.95 : 1.55;
        actor.scale.setTo(scale, scale);
        actor.graphics.isVisible = true;
      }

      this.render();
    }
  }

  render(): void {
    if (this.openVisible && this.wheelCanvas !== null) {
      this.wheelCanvas.flagDirty();
    }
  }

  forceRefreshSprites(): void {
    for (let i = 0; i < this.slotSpriteActors.length; i += 1) {
      const gunId = this.slotSpriteKeys[i];
      const actor = this.slotSpriteActors[i];
      if (actor && gunId !== null && gunId !== undefined) {
        actor.graphics.use(this.atlas.getGunGraphic(gunId));
      }
    }
  }

  dispose(): void {
    this.hideAndReleaseCanvas();
    this.vignetteActor.graphics.onPostDraw = null;
    detachNonLabelGraphics(this.nonLabelGraphicActors);
    this.nonLabelGraphicActors.length = 0;
    this.slotSpriteActors.length = 0;
    this.slotSpriteKeys.length = 0;
    this.renderState.slots.length = 0;
  }

  private ensureSlotSpriteActors(neededCount: number): void {
    const target = Math.min(MAX_WHEEL_SLOTS, Math.max(0, neededCount));
    while (this.slotSpriteActors.length < target) {
      const idx = this.slotSpriteActors.length;
      const spriteActor = new Actor({
        name: `gungeon-gun-wheel-sprite-${String(idx)}`,
        pos: vec(this.screenCenterX, this.screenCenterY),
        z: 62,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(spriteActor, { screenSpace: true });
      spriteActor.graphics.isVisible = false;
      this.scene.add(spriteActor);
      this.slotSpriteActors.push(spriteActor);
      this.slotSpriteKeys.push(null);
      this.nonLabelGraphicActors.push(spriteActor);
    }
  }

  private ensureWheelCanvas(): void {
    if (this.wheelCanvas === null) {
      this.wheelCanvas = createCrispCanvas({
        width: WHEEL_CANVAS_W,
        height: WHEEL_CANVAS_H,
        cache: true,
        draw: (ctx) => {
          drawGunWheelCanvas(ctx, this.renderState);
        },
      });
      this.wheelPanelActor.graphics.use(this.wheelCanvas);
    }
  }

  private hideAndReleaseCanvas(): void {
    this.openVisible = false;
    this.lastSignature = "";
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.vignetteActor.graphics.isVisible = false;
    this.wheelPanelActor.graphics.isVisible = false;
    if (this.wheelCanvas !== null) {
      this.wheelPanelActor.graphics.remove("default");
      this.wheelCanvas = null;
    }
    for (let i = 0; i < this.slotSpriteActors.length; i += 1) {
      const actor = this.slotSpriteActors[i];
      if (actor) {
        actor.graphics.isVisible = false;
      }
      this.slotSpriteKeys[i] = null;
    }
  }
}
