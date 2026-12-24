import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect } from "../../../shared/ui.ts";
import { WEAPON_STATS, type WeaponId } from "../config.ts";

export type WeaponHudVisualState = "normal" | "amped" | "reloading" | "jammed";

export interface MagazineRenderState {
  weaponId: WeaponId;
  currentAmmo: number;
  maxAmmo: number;
  visualState: WeaponHudVisualState;
}

export const WEAPON_ICON_WIDTH = 72;
export const WEAPON_ICON_HEIGHT = 56;
export const MAGAZINE_ICON_WIDTH = 44;
export const MAGAZINE_ICON_HEIGHT = 56;
export const GRENADE_HUD_ICON_SIZE = 28;

const ICON_BG = "rgba(15, 23, 42, 0.92)";
const ICON_BG_EMPTY = "rgba(15, 23, 42, 0.56)";
const COLOR_AMPED_GOLD = "#fde047";
const COLOR_AMPED_TIP = "#fb7185";
const COLOR_RELOAD_CYAN = "#38bdf8";
const COLOR_JAM_RED = "#ef4444";

const weaponIconCache = new Map<string, Canvas>();
const grenadeHudIconCache = new Map<boolean, Canvas>();

export function clearWeaponHudIconCache(): void {
  weaponIconCache.clear();
  grenadeHudIconCache.clear();
}

function resolveBorderColor(weaponId: WeaponId, visualState: WeaponHudVisualState): string {
  if (visualState === "jammed") return COLOR_JAM_RED;
  if (visualState === "reloading") return COLOR_RELOAD_CYAN;
  if (visualState === "amped") return COLOR_AMPED_GOLD;
  return WEAPON_STATS[weaponId].colorHex;
}

function drawWeaponSilhouette(
  ctx: CanvasRenderingContext2D,
  weaponId: WeaponId,
  accentHex: string,
  visualState: WeaponHudVisualState,
): void {
  const cx = WEAPON_ICON_WIDTH / 2;
  const cy = WEAPON_ICON_HEIGHT / 2;
  const bodyColor = visualState === "reloading" ? "#94a3b8" : "#e2e8f0";
  const darkMetal = "#475569";
  const accent = visualState === "amped" ? COLOR_AMPED_GOLD : accentHex;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (weaponId) {
    case "pistol": {
      // Heavy Pistol: chunky top slide, front sight, trigger guard, angled grip
      // Grip
      ctx.fillStyle = darkMetal;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy + 1);
      ctx.lineTo(cx - 4, cy + 1);
      ctx.lineTo(cx - 8, cy + 16);
      ctx.lineTo(cx - 18, cy + 16);
      ctx.closePath();
      ctx.fill();

      // Grip accent inlay
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy + 4);
      ctx.lineTo(cx - 8, cy + 4);
      ctx.lineTo(cx - 10.5, cy + 13);
      ctx.lineTo(cx - 15.5, cy + 13);
      ctx.closePath();
      ctx.fill();

      // Trigger guard
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 3);
      ctx.lineTo(cx + 5, cy + 3);
      ctx.lineTo(cx + 3, cy + 9);
      ctx.lineTo(cx - 5, cy + 9);
      ctx.stroke();

      // Lower frame + rail
      ctx.fillStyle = darkMetal;
      traceRoundedRect(ctx, cx - 15, cy - 3, 33, 6, 1.5);
      ctx.fill();

      // Heavy top slide
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx - 18, cy - 11, 37, 9, 2);
      ctx.fill();

      // Accent stripe & ejection port on slide
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 14, cy - 9, 10, 2.5);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(cx + 2, cy - 10, 7, 3.2);

      // Front sight & barrel tip
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 15, cy - 13.5, 3, 2.8);
      ctx.fillStyle = bodyColor;
      ctx.fillRect(cx + 19, cy - 9, 3.5, 5);
      break;
    }

    case "shotgun": {
      // Sawed-Off Shotgun: chunky twin barrels, breech block, curved wooden grip
      // Curved wooden grip stock
      ctx.fillStyle = "#b45309";
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 2);
      ctx.quadraticCurveTo(cx - 21, cy - 1, cx - 26, cy + 11);
      ctx.lineTo(cx - 18, cy + 14);
      ctx.quadraticCurveTo(cx - 14, cy + 6, cx - 8, cy + 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Breech receiver
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx - 12, cy - 7, 15, 11, 2);
      ctx.fill();

      // Fore-end wood handguard
      ctx.fillStyle = "#d97706";
      traceRoundedRect(ctx, cx + 3, cy - 1, 13, 6, 1.8);
      ctx.fill();

      // Double-stacked barrels
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx + 1, cy - 9, 24, 5, 1.2);
      ctx.fill();
      ctx.fillStyle = "#94a3b8";
      traceRoundedRect(ctx, cx + 1, cy - 4, 24, 4.2, 1.2);
      ctx.fill();

      // Glowing muzzle accent band & bead sight
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 21.5, cy - 9, 2.5, 9);
      ctx.fillRect(cx + 22, cy - 11.5, 2.5, 2.5);
      break;
    }

    case "smg": {
      // Auto-Riff SMG: compact boxy receiver, shrouded stub barrel, long vertical stick mag, wire stock
      // Folded wire rear stock
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy - 6);
      ctx.lineTo(cx - 24, cy - 6);
      ctx.lineTo(cx - 24, cy + 4);
      ctx.lineTo(cx - 14, cy + 1);
      ctx.stroke();

      // Rear pistol grip
      ctx.fillStyle = darkMetal;
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy + 2);
      ctx.lineTo(cx - 6, cy + 2);
      ctx.lineTo(cx - 9, cy + 14);
      ctx.lineTo(cx - 16, cy + 14);
      ctx.closePath();
      ctx.fill();

      // Long forward stick magazine (signature SMG silhouette)
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(cx + 1, cy + 2);
      ctx.lineTo(cx + 7.5, cy + 2);
      ctx.lineTo(cx + 10.5, cy + 17);
      ctx.lineTo(cx + 4, cy + 17);
      ctx.closePath();
      ctx.fill();

      // Compact boxy receiver
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx - 15, cy - 9, 28, 12, 2);
      ctx.fill();

      // Top rail + iron sights
      ctx.fillStyle = darkMetal;
      ctx.fillRect(cx - 13, cy - 11.5, 23, 2.5);
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 11, cy - 5, 16, 2.5);

      // Barrel shroud + perforated muzzle
      ctx.fillStyle = "#94a3b8";
      traceRoundedRect(ctx, cx + 13, cy - 6.5, 12, 5.5, 1.5);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 22.5, cy - 7, 3, 6.5);
      break;
    }

    case "assault_rifle": {
      // Tactical Assault Rifle: full stock, curved rifle mag, optic rail, long barrel + flash hider
      // Shoulder stock
      ctx.fillStyle = darkMetal;
      ctx.beginPath();
      ctx.moveTo(cx - 26, cy - 6);
      ctx.lineTo(cx - 12, cy - 6);
      ctx.lineTo(cx - 12, cy + 2);
      ctx.lineTo(cx - 26, cy + 7);
      ctx.closePath();
      ctx.fill();

      // Pistol grip
      ctx.fillStyle = darkMetal;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy + 2);
      ctx.lineTo(cx - 5, cy + 2);
      ctx.lineTo(cx - 8, cy + 14);
      ctx.lineTo(cx - 14, cy + 14);
      ctx.closePath();
      ctx.fill();

      // Curved rifle magazine
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(cx - 1, cy + 2);
      ctx.lineTo(cx + 5.5, cy + 2);
      ctx.quadraticCurveTo(cx + 8, cy + 10, cx + 11, cy + 15);
      ctx.lineTo(cx + 4.5, cy + 16);
      ctx.quadraticCurveTo(cx + 1.5, cy + 10, cx - 1, cy + 2);
      ctx.closePath();
      ctx.fill();

      // Main receiver + handguard
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx - 13, cy - 7, 29, 9.5, 2);
      ctx.fill();

      // Top red-dot optic / carry rail
      ctx.fillStyle = darkMetal;
      traceRoundedRect(ctx, cx - 9, cy - 12.5, 13, 5, 1.2);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 6, cy - 11, 7, 2);

      // Handguard cooling slots
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(cx + 5, cy - 4.5, 3, 2);
      ctx.fillRect(cx + 10, cy - 4.5, 3, 2);

      // Long precision barrel + muzzle brake
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(cx + 16, cy - 5, 11, 3.6);
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 25, cy - 6, 3.2, 5.6);
      break;
    }

    case "railgun": {
      // Amp Railgun: heavy rear capacitor stock, glowing energy core, split parallel twin rails
      // Heavy rear stock
      ctx.fillStyle = darkMetal;
      traceRoundedRect(ctx, cx - 26, cy - 5, 16, 11, 2);
      ctx.fill();

      // Pistol grip
      ctx.fillStyle = darkMetal;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy + 5);
      ctx.lineTo(cx - 8, cy + 5);
      ctx.lineTo(cx - 10, cy + 15);
      ctx.lineTo(cx - 16, cy + 15);
      ctx.closePath();
      ctx.fill();

      // Central power cell core
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx - 12, cy - 9, 18, 15, 2.2);
      ctx.fill();

      // Glowing plasma channel running through the split rails
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 8, cy - 3.5, 34, 4);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(cx - 4, cy - 2.3, 28, 1.6);

      // Upper and lower parallel electromagnetic rails
      ctx.fillStyle = bodyColor;
      traceRoundedRect(ctx, cx + 4, cy - 9.5, 23, 4.5, 1.2);
      ctx.fill();
      traceRoundedRect(ctx, cx + 4, cy + 2, 23, 4.5, 1.2);
      ctx.fill();

      // Glowing coil rings along the rails
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 9, cy - 10.5, 2.5, 18);
      ctx.fillRect(cx + 17, cy - 10.5, 2.5, 18);
      break;
    }
  }

  ctx.restore();
}

export function getWeaponIconGraphic(
  weaponId: WeaponId,
  visualState: WeaponHudVisualState = "normal",
): Canvas {
  const key = `${weaponId}:${visualState}`;
  const cached = weaponIconCache.get(key);
  if (cached) {
    return cached;
  }

  const borderColor = resolveBorderColor(weaponId, visualState);
  const graphic = createCrispCanvas({
    width: WEAPON_ICON_WIDTH,
    height: WEAPON_ICON_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const pad = 1.5;
      traceRoundedRect(ctx, pad, pad, WEAPON_ICON_WIDTH - pad * 2, WEAPON_ICON_HEIGHT - pad * 2, 8);
      ctx.fillStyle = ICON_BG;
      ctx.fill();
      ctx.lineWidth = visualState === "amped" ? 2.4 : 1.9;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      drawWeaponSilhouette(ctx, weaponId, WEAPON_STATS[weaponId].colorHex, visualState);
    },
  });

  weaponIconCache.set(key, graphic);
  return graphic;
}

export function getGrenadeHudIconGraphic(filled: boolean): Canvas {
  const cached = grenadeHudIconCache.get(filled);
  if (cached) {
    return cached;
  }

  const size = GRENADE_HUD_ICON_SIZE;
  const graphic = createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const pad = 1.5;
      const boxSize = size - pad * 2;
      const radius = 6;

      traceRoundedRect(ctx, pad, pad, boxSize, boxSize, radius);
      ctx.fillStyle = filled ? ICON_BG : ICON_BG_EMPTY;
      ctx.fill();
      ctx.lineWidth = filled ? 1.8 : 1.4;
      ctx.strokeStyle = filled ? "#f59e0b" : "#334155";
      ctx.stroke();

      const bodyFill = filled ? "#fbbf24" : "#334155";
      const bodyStroke = filled ? "#78350f" : "#1e293b";
      const metalColor = filled ? "#e2e8f0" : "#475569";
      const ringColor = filled ? "#ffffff" : "#475569";

      ctx.save();
      ctx.lineCap = "round";

      // Safety spoon lever curving over the right shoulder
      ctx.strokeStyle = metalColor;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(15.2, 8.2);
      ctx.quadraticCurveTo(19.8, 8.6, 19.6, 14.8);
      ctx.stroke();

      // Segmented frag grenade body
      ctx.beginPath();
      ctx.ellipse(13.4, 16.8, 5.2, 6.0, 0, 0, Math.PI * 2);
      ctx.fillStyle = bodyFill;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = bodyStroke;
      ctx.stroke();

      // Pineapple segmentation lines
      ctx.strokeStyle = bodyStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8.8, 15.4);
      ctx.lineTo(18.0, 15.4);
      ctx.moveTo(9.1, 18.4);
      ctx.lineTo(17.7, 18.4);
      ctx.moveTo(13.4, 11.4);
      ctx.lineTo(13.4, 22.2);
      ctx.stroke();

      // Metallic fuse collar
      ctx.fillStyle = metalColor;
      ctx.fillRect(11.1, 7.8, 4.6, 2.8);

      // Pull-pin ring
      ctx.beginPath();
      ctx.arc(9.0, 8.6, 2.0, 0, Math.PI * 2);
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.restore();
    },
  });

  grenadeHudIconCache.set(filled, graphic);
  return graphic;
}

function drawBulletCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  filled: boolean,
  weaponId: WeaponId,
  visualState: WeaponHudVisualState,
): void {
  const safeH = Math.max(1.2, h);
  if (!filled) {
    ctx.fillStyle = "rgba(71, 85, 105, 0.34)";
    ctx.fillRect(x, y, w, safeH);
    return;
  }

  if (visualState === "amped") {
    ctx.fillStyle = COLOR_AMPED_GOLD;
    ctx.fillRect(x, y, w * 0.72, safeH);
    ctx.fillStyle = COLOR_AMPED_TIP;
    ctx.fillRect(x + w * 0.72, y, w * 0.28, safeH);
    return;
  }

  if (weaponId === "shotgun") {
    // Brass rim cap on left + orange/red shell hull on right
    const brassW = Math.max(3, w * 0.28);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(x, y, brassW, safeH);
    ctx.fillStyle = "#fb923c";
    ctx.fillRect(x + brassW, y, w - brassW, safeH);
    return;
  }

  if (weaponId === "railgun") {
    // Glowing crimson plasma slug with bright white core
    ctx.fillStyle = "#f43f5e";
    ctx.fillRect(x, y, w, safeH);
    if (safeH >= 3) {
      ctx.fillStyle = "#ffe4e6";
      ctx.fillRect(x + 2, y + safeH * 0.32, Math.max(2, w - 4), Math.max(1, safeH * 0.36));
    }
    return;
  }

  // Standard metallic cartridge: brass casing + weapon-accented bullet nose tip
  const casingW = w * 0.68;
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(x, y, casingW, safeH);
  ctx.fillStyle = WEAPON_STATS[weaponId].colorHex;
  ctx.beginPath();
  ctx.moveTo(x + casingW, y);
  ctx.lineTo(x + w - Math.min(2.5, safeH * 0.5), y);
  ctx.quadraticCurveTo(x + w, y + safeH * 0.5, x + w - Math.min(2.5, safeH * 0.5), y + safeH);
  ctx.lineTo(x + casingW, y + safeH);
  ctx.closePath();
  ctx.fill();
}

function drawMagazineGraphic(ctx: CanvasRenderingContext2D, state: MagazineRenderState): void {
  const w = MAGAZINE_ICON_WIDTH;
  const h = MAGAZINE_ICON_HEIGHT;
  const borderColor = resolveBorderColor(state.weaponId, state.visualState);

  // Outer magazine silhouette with tapered feed-lip top and solid baseplate
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(7, 2);
  ctx.lineTo(w - 7, 2);
  ctx.lineTo(w - 4, 7);
  ctx.lineTo(w - 4, h - 6);
  ctx.lineTo(w - 2, h - 6);
  ctx.lineTo(w - 2, h - 2);
  ctx.lineTo(2, h - 2);
  ctx.lineTo(2, h - 6);
  ctx.lineTo(4, h - 6);
  ctx.lineTo(4, 7);
  ctx.closePath();

  ctx.fillStyle = ICON_BG;
  ctx.fill();
  ctx.lineWidth = state.visualState === "amped" ? 2.2 : 1.7;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  // Baseplate accent bar
  ctx.fillStyle = borderColor;
  ctx.fillRect(4, h - 5.5, w - 8, 2.5);

  // Stacked bullet chamber interior (empties cleanly from top to bottom as you fire)
  const safeMax = Math.max(1, state.maxAmmo);
  const safeCurrent = Math.max(0, Math.min(safeMax, state.currentAmmo));
  const innerLeft = 7.5;
  const innerRight = w - 7.5;
  const innerTop = 7.5;
  const innerBottom = h - 8.5;
  const innerWidth = innerRight - innerLeft;
  const innerHeight = innerBottom - innerTop;

  const columns = safeMax > 14 ? 2 : 1;
  const rows = Math.ceil(safeMax / columns);
  const colGap = columns === 2 ? 3 : 0;
  const cellWidth = (innerWidth - colGap * (columns - 1)) / columns;
  const rowPitch = innerHeight / rows;
  const rowGap = rows > 12 ? 0.85 : rows > 6 ? 1.2 : 2.2;
  const bulletH = Math.max(1.2, rowPitch - rowGap);

  for (let i = 0; i < safeMax; i += 1) {
    // Fill bottom-to-top so firing empties bullets from the top of the magazine
    const rowFromBottom = Math.floor(i / columns);
    const col = i % columns;
    const cellX = innerLeft + col * (cellWidth + colGap);
    const cellBottom = innerBottom - rowFromBottom * rowPitch;
    const cellY = cellBottom - bulletH;
    const isFilled = i < safeCurrent;

    drawBulletCell(
      ctx,
      cellX,
      cellY,
      cellWidth,
      bulletH,
      isFilled,
      state.weaponId,
      state.visualState,
    );
  }

  ctx.restore();
}

export interface MutableMagazineGraphic {
  readonly canvas: Canvas;
  update(
    weaponId: WeaponId,
    currentAmmo: number,
    maxAmmo: number,
    visualState: WeaponHudVisualState,
  ): void;
}

/**
 * Creates a single persistent mutable `@2x` magazine Canvas that redraws in-place
 * via `flagDirty()` only when weapon, ammo, or visual state changes.
 */
export function createMutableMagazineGraphic(
  initialState: Readonly<MagazineRenderState>,
): MutableMagazineGraphic {
  const safeInitialMax = Math.max(1, initialState.maxAmmo);
  const state: MagazineRenderState = {
    weaponId: initialState.weaponId,
    maxAmmo: safeInitialMax,
    currentAmmo: Math.max(0, Math.min(safeInitialMax, initialState.currentAmmo)),
    visualState: initialState.visualState,
  };
  const canvas = createCrispCanvas({
    width: MAGAZINE_ICON_WIDTH,
    height: MAGAZINE_ICON_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawMagazineGraphic(ctx, state);
    },
  });

  return {
    canvas,
    update(
      weaponId: WeaponId,
      currentAmmo: number,
      maxAmmo: number,
      visualState: WeaponHudVisualState,
    ): void {
      const safeMax = Math.max(1, maxAmmo);
      const safeCurrent = Math.max(0, Math.min(safeMax, currentAmmo));
      if (
        state.weaponId === weaponId &&
        state.maxAmmo === safeMax &&
        state.currentAmmo === safeCurrent &&
        state.visualState === visualState
      ) {
        return;
      }
      state.weaponId = weaponId;
      state.maxAmmo = safeMax;
      state.currentAmmo = safeCurrent;
      state.visualState = visualState;
      canvas.flagDirty();
    },
  };
}
