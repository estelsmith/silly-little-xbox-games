import {
  Actor,
  BaseAlign,
  Color,
  CoordPlane,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Canvas,
  type Graphic,
  type Scene,
} from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import {
  UI_FONT_FAMILY,
  createCrispCanvas,
  createUiLabel,
  getCachedColor,
  traceRoundedRect,
} from "../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import { ACTIVE_ITEMS, BOSSES, CHEST_RARITY_COLORS, GUNS, PASSIVES, SYNERGIES } from "./catalog.ts";
import { EMPTY_THROW_CHARGE_SEC } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  BannerState,
  BossKind,
  ChamberNumber,
  GunAmmoBarStyle,
  GunFireMode,
  GunId,
  PassiveId,
  RoomData,
  RoomShape,
  SynergyId,
} from "./types.ts";

const SAFE_X = 16;
const SAFE_Y = 14;

const MAX_HEART_SLOTS = 8;
const MAX_ARMOR_SLOTS = 6;
const MAX_BLANK_SLOTS = 6;
const MAX_PASSIVE_SLOTS = 6;

const ROW1_Y = SAFE_Y + 14;
const ROW2_Y = SAFE_Y + 42;
const ROW3_NORMAL_Y = SAFE_Y + 70;
const ROW3_TUCKED_Y = 50;

const TOP_LEFT_COUNTS_W = 248;
const TOP_LEFT_COUNTS_H = 30;
const HEGEMONY_BADGE_W = 112;
const HEGEMONY_BADGE_H = 26;

const MINIMAP_W = 148;
const MINIMAP_H = 124;

// Bottom-center ornate Boss Health Bar (sits cleanly in lower dark margin below south Boss Door)
const BOSS_BAR_FRAME_W = 560;
const BOSS_BAR_FRAME_H = 22;
const BOSS_BAR_FILL_W = 544;
const BOSS_BAR_FILL_H = 12;
const BOSS_BAR_Y_OFFSET = 38;
const BOSS_NAME_W = 580;
const BOSS_NAME_H = 28;
const BOSS_NAME_Y_OFFSET = 68;
const BOSS_LAG_DECAY_PER_SEC = 0.55;

// Bottom-left chamfered Active Item slot + Passive strip
const ACTIVE_BOX_W = 110;
const ACTIVE_BOX_H = 66;
const ACTIVE_WIPE_W = 100;
const ACTIVE_WIPE_H = 56;
const PASSIVE_SLOT_SIZE = 32;
const PASSIVE_SLOT_GAP = 5;
const BOTTOM_LEFT_STRIP_W = 392;
const BOTTOM_LEFT_STRIP_H = 92;

// Bottom-right chamfered Gun Showcase card + stacked inventory tabs (left of tall edge ammo gauge)
const AMMO_GAUGE_W = 28;
const AMMO_GAUGE_TOP = 316;
const AMMO_GAUGE_H = 384; // Active bracket span: y = 320..694 (matches EtG ref-09!)
const BOTTOM_RIGHT_W = 176;
const BOTTOM_RIGHT_H = 142;
const GUN_CARD_LOCAL_X = 24;
const GUN_CARD_LOCAL_Y = 76;
const GUN_CARD_W = 114;
const GUN_CARD_H = 62;
const RELOAD_BAR_W = 98;
const RELOAD_BAR_H = 5;

const BANNER_W = 540;
const BANNER_H = 84;
const BANNER_ICON_CENTER_OFFSET_X = -212;
const BANNER_TEXT_OFFSET_WITH_ICON_X = 28;

type HeartPickupKey = "heart-full" | "heart-half" | "heart-empty";
type BannerKindMode = "standard" | "synergy" | "chamber";
type ChargeMode = "none" | "weapon" | "throw";

const CHAMBER_SHORT: Readonly<Record<ChamberNumber, string>> = {
  1: "CH I · KEEP",
  2: "CH II · PROPER",
  3: "CH III · MINE",
  4: "CH IV · HOLLOW",
  5: "CH V · FORGE",
};

const COLOR_TEXT_SUB = Color.fromHex("#D5DCE6");
const COLOR_BOSS_FILL = Color.fromHex("#D9262E");
const COLOR_BOSS_RAGE_FILL = Color.fromHex("#F97316");
const COLOR_BOSS_HEART_FILL = Color.fromHex("#EC4899");
const COLOR_BOSS_LAG = Color.fromHex("#F5C242");
const COLOR_RELOAD_TRACK = Color.fromHex("#171A24");
const COLOR_RELOAD_FILL = Color.fromHex("#38BDF8");
const COLOR_CHARGE_FULL_FILL = Color.fromHex("#FACC15");
const COLOR_THROW_FILL = Color.fromHex("#FB923C");
const COLOR_ACTIVE_WIPE = Color.fromRGB(6, 7, 12, 0.72);
const COLOR_BLANK_OVERFLOW = Color.fromHex("#A8EEFF");

// Unambiguous Xbox directional D-Pad hints & authentic PC EtG KBM hints (U7)
const GAMEPAD_MAP_HINT: readonly InlineHintToken[] = [{ glyph: "DPAD" }, " ↑ Map"];
const KEYBOARD_MAP_HINT: readonly InlineHintToken[] = ["[Tab] Map"];

const GAMEPAD_ACTIVE_HINT: readonly InlineHintToken[] = [{ glyph: "DPAD" }, " ←"];
const KEYBOARD_ACTIVE_HINT: readonly InlineHintToken[] = ["[G]"];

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

function drawPixelSynergyArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  const half = size * 0.5;
  const shaftW = Math.max(2.5, size * 0.34);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - half);
  ctx.lineTo(cx + half, cy);
  ctx.lineTo(cx + shaftW * 0.55, cy);
  ctx.lineTo(cx + shaftW * 0.55, cy + half);
  ctx.lineTo(cx - shaftW * 0.55, cy + half);
  ctx.lineTo(cx - shaftW * 0.55, cy);
  ctx.lineTo(cx - half, cy);
  ctx.closePath();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#09111E";
  ctx.stroke();
  ctx.fillStyle = "#38BDF8";
  ctx.fill();
  ctx.fillStyle = "#BAE6FD";
  ctx.fillRect(cx - 1.2, cy - half + 2, 2.4, Math.max(2, size * 0.42));
  ctx.restore();
}

function formatCurseCount(curse: number): string {
  const rounded = Math.round(curse * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function computeCurseOffsetX(casings: number): number {
  const digits = casings >= 1000 ? 4 : casings >= 100 ? 3 : casings >= 10 ? 2 : 1;
  return 68 + 14 + digits * 12 + 16;
}

function isGunInActiveSynergy(gunId: GunId, activeSynergies: readonly SynergyId[]): boolean {
  if (activeSynergies.length === 0) {
    return false;
  }
  for (let i = 0; i < activeSynergies.length; i += 1) {
    const activeId = activeSynergies[i];
    for (let j = 0; j < SYNERGIES.length; j += 1) {
      const def = SYNERGIES[j];
      if (def && def.id === activeId && def.requiredGun === gunId) {
        return true;
      }
    }
  }
  return false;
}

function computePassiveSynergyMask(
  passives: readonly PassiveId[],
  activeSynergies: readonly SynergyId[],
): number {
  if (activeSynergies.length === 0 || passives.length === 0) {
    return 0;
  }
  let mask = 0;
  const shown = Math.min(MAX_PASSIVE_SLOTS, passives.length);
  for (let i = 0; i < shown; i += 1) {
    const pid = passives[i];
    if (!pid) continue;
    let matched = false;
    for (let s = 0; s < activeSynergies.length && !matched; s += 1) {
      const activeId = activeSynergies[s];
      for (let d = 0; d < SYNERGIES.length; d += 1) {
        const def = SYNERGIES[d];
        if (def && def.id === activeId && def.requiredPassives.includes(pid)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      mask |= 1 << i;
    }
  }
  return mask;
}

function isValidGunId(id: string): id is GunId {
  return Object.prototype.hasOwnProperty.call(GUNS, id);
}

function isValidPassiveId(id: string): id is PassiveId {
  return Object.prototype.hasOwnProperty.call(PASSIVES, id);
}

function isValidActiveItemId(id: string): id is ActiveItemId {
  return Object.prototype.hasOwnProperty.call(ACTIVE_ITEMS, id);
}

function resolveBannerMode(banner: BannerState): BannerKindMode {
  if (banner.iconKind === "chamber" || banner.title.toUpperCase().startsWith("CHAMBER ")) {
    return "chamber";
  }
  if (banner.iconKind === "synergy") {
    return "synergy";
  }
  return "standard";
}

function resolveBannerSubtitle(banner: BannerState): string {
  if (banner.subtitle.trim().length > 0) {
    return banner.subtitle;
  }
  const id = banner.iconId;
  if (!id) {
    return "";
  }
  if (banner.iconKind === "gun" && isValidGunId(id)) {
    return GUNS[id].subtitle;
  }
  if (banner.iconKind === "passive" && isValidPassiveId(id)) {
    return PASSIVES[id].subtitle;
  }
  if (banner.iconKind === "active" && isValidActiveItemId(id)) {
    return ACTIVE_ITEMS[id].subtitle;
  }
  return "";
}

interface BossNameRenderState {
  text: string;
  enraged: boolean;
  heartExposed: boolean;
}

function drawBossNameCanvas(ctx: CanvasRenderingContext2D, state: BossNameRenderState): void {
  if (state.text.length === 0) {
    return;
  }
  ctx.font = `800 16px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawOutlinedText(
    ctx,
    state.text,
    BOSS_NAME_W / 2,
    BOSS_NAME_H / 2,
    state.heartExposed ? "#F9A8D4" : state.enraged ? "#FDE047" : "#F8FAFC",
    4,
  );
}

function getRoomFillColor(room: RoomData, isCurrent: boolean): string {
  if (isCurrent) {
    return "#0EA5E9";
  }
  if (!room.visited) {
    return "#161E2E";
  }
  if (room.locked) {
    return "#7F1D1D";
  }
  switch (room.kind) {
    case "boss":
      return "#581C24";
    case "shop":
      return "#14532D";
    case "chest":
      return "#713F12";
    case "secret":
      return "#4C1D95";
    case "shrine":
      return "#1E3A5F";
    case "npc":
      return "#3B1E54";
    default:
      return "#2B374B";
  }
}

function traceMinimapRoomShape(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  w: number,
  h: number,
  shape: RoomShape,
): void {
  const cutX = w * 0.36;
  const cutY = h * 0.42;
  switch (shape) {
    case "chamfered":
      traceChamferedRect(ctx, rx, ry, w, h, Math.min(4.5, w * 0.24, h * 0.28));
      return;
    case "l-north-east":
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + w - cutX, ry);
      ctx.lineTo(rx + w - cutX, ry + cutY);
      ctx.lineTo(rx + w, ry + cutY);
      ctx.lineTo(rx + w, ry + h);
      ctx.lineTo(rx, ry + h);
      ctx.closePath();
      return;
    case "l-south-west":
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + w, ry);
      ctx.lineTo(rx + w, ry + h);
      ctx.lineTo(rx + cutX, ry + h);
      ctx.lineTo(rx + cutX, ry + h - cutY);
      ctx.lineTo(rx, ry + h - cutY);
      ctx.closePath();
      return;
    case "t-north": {
      const stemInset = w * 0.22;
      const barH = h * 0.52;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + w, ry);
      ctx.lineTo(rx + w, ry + barH);
      ctx.lineTo(rx + w - stemInset, ry + barH);
      ctx.lineTo(rx + w - stemInset, ry + h);
      ctx.lineTo(rx + stemInset, ry + h);
      ctx.lineTo(rx + stemInset, ry + barH);
      ctx.lineTo(rx, ry + barH);
      ctx.closePath();
      return;
    }
    case "bridge-arena": {
      const pinchY = h * 0.22;
      const sideW = w * 0.3;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + sideW, ry);
      ctx.lineTo(rx + sideW, ry + pinchY);
      ctx.lineTo(rx + w - sideW, ry + pinchY);
      ctx.lineTo(rx + w - sideW, ry);
      ctx.lineTo(rx + w, ry);
      ctx.lineTo(rx + w, ry + h);
      ctx.lineTo(rx + w - sideW, ry + h);
      ctx.lineTo(rx + w - sideW, ry + h - pinchY);
      ctx.lineTo(rx + sideW, ry + h - pinchY);
      ctx.lineTo(rx + sideW, ry + h);
      ctx.lineTo(rx, ry + h);
      ctx.closePath();
      return;
    }
    case "rect":
      traceRoundedRect(ctx, rx, ry, w, h, 2.5);
  }
}

function createBossBarFrameCanvas(): Canvas {
  return createCrispCanvas({
    width: BOSS_BAR_FRAME_W,
    height: BOSS_BAR_FRAME_H,
    cache: true,
    draw(ctx) {
      // Ornate tarnished-brass riveted boss health bar frame
      traceChamferedRect(ctx, 1, 1, BOSS_BAR_FRAME_W - 2, BOSS_BAR_FRAME_H - 2, 5);
      const frameGrad = ctx.createLinearGradient(0, 0, 0, BOSS_BAR_FRAME_H);
      frameGrad.addColorStop(0, "#3D3124");
      frameGrad.addColorStop(0.5, "#1E1816");
      frameGrad.addColorStop(1, "#2A2018");
      ctx.fillStyle = frameGrad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#C89B54";
      ctx.stroke();

      // Inner dark trough
      ctx.fillStyle = "#120C10";
      ctx.fillRect(7, 4, BOSS_BAR_FILL_W + 2, BOSS_BAR_FILL_H + 2);
      ctx.strokeStyle = "rgba(250, 204, 21, 0.25)";
      ctx.lineWidth = 1;
      ctx.strokeRect(7.5, 4.5, BOSS_BAR_FILL_W + 1, BOSS_BAR_FILL_H + 1);

      // Decorative brass end rivets
      ctx.fillStyle = "#E7C178";
      ctx.fillRect(3, 5, 2, 2);
      ctx.fillRect(3, BOSS_BAR_FRAME_H - 7, 2, 2);
      ctx.fillRect(BOSS_BAR_FRAME_W - 5, 5, 2, 2);
      ctx.fillRect(BOSS_BAR_FRAME_W - 5, BOSS_BAR_FRAME_H - 7, 2, 2);
    },
  });
}

interface TopLeftCountsState {
  keys: number;
  casings: number;
  curse: number;
  curseTextX: number;
}

function drawTopLeftCountsCanvas(ctx: CanvasRenderingContext2D, state: TopLeftCountsState): void {
  ctx.font = `800 18px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  drawOutlinedText(ctx, String(state.keys), 2, TOP_LEFT_COUNTS_H / 2, "#FFFFFF", 4);
  drawOutlinedText(ctx, String(state.casings), 56, TOP_LEFT_COUNTS_H / 2, "#FFD24C", 4);

  if (state.curse > 0) {
    ctx.font = `800 16px ${UI_FONT_FAMILY}`;
    drawOutlinedText(
      ctx,
      formatCurseCount(state.curse),
      state.curseTextX,
      TOP_LEFT_COUNTS_H / 2,
      "#D8B4FE",
      4,
    );
  }
}

interface HegemonyBadgeState {
  credits: number;
}

function drawHegemonyBadgeCanvas(ctx: CanvasRenderingContext2D, state: HegemonyBadgeState): void {
  ctx.font = `800 16px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  drawOutlinedText(ctx, String(state.credits), 2, HEGEMONY_BADGE_H / 2, "#6EE7B7", 4);
}

interface MinimapRenderState {
  chamber: ChamberNumber;
  currentRoomId: number;
  rooms: readonly RoomData[];
  gamepadConnected: boolean;
}

function drawMinimapCanvas(ctx: CanvasRenderingContext2D, state: MinimapRenderState): void {
  traceChamferedRect(ctx, 1, 1, MINIMAP_W - 2, MINIMAP_H - 2, 7);
  ctx.fillStyle = "rgba(10, 14, 24, 0.72)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(168, 173, 184, 0.82)";
  ctx.stroke();

  // Subtle blueprint grid hairlines inside map area
  ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
  ctx.lineWidth = 1;
  for (let gx = 16; gx < MINIMAP_W - 10; gx += 16) {
    ctx.beginPath();
    ctx.moveTo(gx, 24);
    ctx.lineTo(gx, MINIMAP_H - 22);
    ctx.stroke();
  }
  for (let gy = 32; gy < MINIMAP_H - 22; gy += 16) {
    ctx.beginPath();
    ctx.moveTo(8, gy);
    ctx.lineTo(MINIMAP_W - 8, gy);
    ctx.stroke();
  }

  // Header
  ctx.font = `800 11px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#E2E8F0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(CHAMBER_SHORT[state.chamber], MINIMAP_W / 2, 13);

  ctx.strokeStyle = "rgba(168, 173, 184, 0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, 22);
  ctx.lineTo(MINIMAP_W - 8, 22);
  ctx.stroke();

  // Collect visible rooms: visited OR adjacent to a visited room (secret rooms stay hidden until opened/visited!)
  const roomById = new Map<number, RoomData>();
  for (const room of state.rooms) {
    roomById.set(room.id, room);
  }
  const visibleIds = new Set<number>();
  for (const room of state.rooms) {
    if (room.visited) {
      visibleIds.add(room.id);
      for (const door of room.doors) {
        const target = roomById.get(door.targetRoomId);
        if (!target) continue;
        if (target.kind === "secret" && !target.visited && !room.secretWall?.opened) {
          continue;
        }
        visibleIds.add(door.targetRoomId);
      }
      if (room.secretTargetRoomId !== undefined && room.secretWall?.opened) {
        visibleIds.add(room.secretTargetRoomId);
      }
    }
  }

  let minGX = Number.POSITIVE_INFINITY;
  let maxGX = Number.NEGATIVE_INFINITY;
  let minGY = Number.POSITIVE_INFINITY;
  let maxGY = Number.NEGATIVE_INFINITY;
  for (const id of visibleIds) {
    const r = roomById.get(id);
    if (!r) continue;
    if (r.gridX < minGX) minGX = r.gridX;
    if (r.gridX > maxGX) maxGX = r.gridX;
    if (r.gridY < minGY) minGY = r.gridY;
    if (r.gridY > maxGY) maxGY = r.gridY;
  }

  const areaLeft = 12;
  const areaTop = 26;
  const areaW = MINIMAP_W - 24;
  const areaH = MINIMAP_H - 48;

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(28, areaW / spanX);
    const stepY = Math.min(22, areaH / spanY);
    const cellW = Math.max(13, Math.min(21, stepX * 0.74));
    const cellH = Math.max(10, Math.min(15, stepY * 0.74));

    const totalW = (spanX - 1) * stepX + cellW;
    const totalH = (spanY - 1) * stepY + cellH;
    const originX = areaLeft + (areaW - totalW) / 2 + cellW / 2;
    const originY = areaTop + (areaH - totalH) / 2 + cellH / 2;

    const getCenter = (r: RoomData): { readonly x: number; readonly y: number } => ({
      x: originX + (r.gridX - minGX) * stepX,
      y: originY + (r.gridY - minGY) * stepY,
    });

    // Corridors
    ctx.strokeStyle = "rgba(168, 173, 184, 0.58)";
    ctx.lineWidth = 2;
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room || !room.visited) continue;
      const c1 = getCenter(room);
      for (const door of room.doors) {
        const target = roomById.get(door.targetRoomId);
        if (!target || !visibleIds.has(target.id)) continue;
        const c2 = getCenter(target);
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();
      }
      if (room.secretTargetRoomId !== undefined && room.secretWall?.opened) {
        const secretTarget = roomById.get(room.secretTargetRoomId);
        if (secretTarget && visibleIds.has(secretTarget.id)) {
          const c2 = getCenter(secretTarget);
          ctx.save();
          ctx.strokeStyle = "#FACC15";
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(c1.x, c1.y);
          ctx.lineTo(c2.x, c2.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Rooms with authentic shape silhouettes (U4)
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const rx = c.x - cellW / 2;
      const ry = c.y - cellH / 2;
      const isCurrent = room.id === state.currentRoomId;

      traceMinimapRoomShape(ctx, rx, ry, cellW, cellH, room.shape);
      ctx.fillStyle = getRoomFillColor(room, isCurrent);
      ctx.fill();

      ctx.lineWidth = isCurrent ? 1.8 : 1.1;
      ctx.strokeStyle = isCurrent
        ? "#FFFFFF"
        : room.kind === "secret"
          ? "#FACC15"
          : room.visited
            ? "#A8ADB8"
            : "rgba(148, 163, 184, 0.42)";
      ctx.stroke();

      // Discovered secret wall notch
      if (room.secretWall && (room.secretWall.revealed || room.secretWall.opened)) {
        ctx.fillStyle = room.secretWall.opened ? "#FACC15" : "#FB923C";
        const sx =
          room.secretWall.dir === "west"
            ? rx - 2
            : room.secretWall.dir === "east"
              ? rx + cellW - 1
              : c.x - 1.5;
        const sy =
          room.secretWall.dir === "north"
            ? ry - 2
            : room.secretWall.dir === "south"
              ? ry + cellH - 1
              : c.y - 1.5;
        ctx.fillRect(sx, sy, 3, 3);
      }

      // Room icon marker
      if (room.kind === "boss") {
        if (room.elevatorOpen) {
          ctx.fillStyle = "#C084FC";
          ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
        } else {
          ctx.fillStyle = "#F87171";
          ctx.beginPath();
          ctx.arc(c.x, c.y - 0.5, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#0B0A10";
          ctx.fillRect(c.x - 1.8, c.y - 1.2, 1.2, 1.2);
          ctx.fillRect(c.x + 0.6, c.y - 1.2, 1.2, 1.2);
        }
      } else if (room.kind === "chest") {
        const unopenedChest = room.chests.find((ch) => !ch.opened && !ch.broken);
        ctx.fillStyle = unopenedChest ? CHEST_RARITY_COLORS[unopenedChest.rarity] : "#94A3B8";
        ctx.fillRect(c.x - 3.5, c.y - 2.5, 7, 5);
        ctx.fillStyle = "#1E1410";
        ctx.fillRect(c.x - 3.5, c.y - 0.5, 7, 1);
      } else if (room.kind === "shop") {
        ctx.fillStyle = "#4ADE80";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#FEF08A";
        ctx.fillRect(c.x - 1, c.y - 1.5, 2, 3);
      } else if (room.kind === "secret") {
        // Golden question/star cue for discovered secret room
        ctx.fillStyle = "#FDE047";
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - 3.5);
        ctx.lineTo(c.x + 3.2, c.y);
        ctx.lineTo(c.x, c.y + 3.5);
        ctx.lineTo(c.x - 3.2, c.y);
        ctx.closePath();
        ctx.fill();
      } else if (room.kind === "shrine") {
        // Cyan altar chalice / triangle marker
        const unused = room.shrines.some((s) => !s.used);
        ctx.fillStyle = unused ? "#38BDF8" : "#64748B";
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - 3.4);
        ctx.lineTo(c.x + 3.2, c.y + 2.6);
        ctx.lineTo(c.x - 3.2, c.y + 2.6);
        ctx.closePath();
        ctx.fill();
      } else if (room.kind === "npc") {
        // Purple/emerald merchant diamond
        const hasCursula = room.npcs.some((n) => n.kind === "cursula");
        ctx.fillStyle = hasCursula ? "#C084FC" : "#4ADE80";
        ctx.fillRect(c.x - 2.5, c.y - 2.5, 5, 5);
        ctx.fillStyle = "#0F172A";
        ctx.fillRect(c.x - 1, c.y - 1, 2, 2);
      } else if (room.visited && room.hasTeleporter && room.cleared && !isCurrent) {
        // Active emerald 6-chamber teleporter pad dot
        ctx.fillStyle = "#6BFF9C";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (isCurrent) {
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Footer Map Hint
  const footerTokens = state.gamepadConnected ? GAMEPAD_MAP_HINT : KEYBOARD_MAP_HINT;
  drawInlineHintLine(ctx, footerTokens, MINIMAP_W / 2, MINIMAP_H - 11, {
    fontSize: 11,
    bold: true,
    color: "#94A3B8",
    align: "center",
    glyphHeight: 15,
  });
}

interface BottomLeftRenderState {
  activeItemId: ActiveItemId | null;
  activeReady: boolean;
  activeSlotCount: number;
  activeSlotIndex: number;
  passiveCount: number;
  passiveSynergyMask: number;
  junkCount: number;
  rageActive: boolean;
  leadSkinActive: boolean;
  doubleVisionActive: boolean;
  tableSightActive: boolean;
  chaffStealReady: boolean;
  gamepadConnected: boolean;
}

function drawBottomLeftCanvas(ctx: CanvasRenderingContext2D, state: BottomLeftRenderState): void {
  const boxX = 1;
  const boxY = BOTTOM_LEFT_STRIP_H - ACTIVE_BOX_H - 1;

  // Pilot 2-slot stacked card tab peeking behind active box when holding 2 active items
  if (state.activeSlotCount > 1) {
    traceChamferedRect(ctx, boxX + 5, boxY - 5, ACTIVE_BOX_W, ACTIVE_BOX_H, 6);
    ctx.fillStyle = "rgba(8, 8, 14, 0.45)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(168, 173, 184, 0.65)";
    ctx.stroke();
  }

  // Chamfered 1px wireframe Active Item showcase frame (authentic EtG ref-09/ref-10)
  traceChamferedRect(ctx, boxX, boxY, ACTIVE_BOX_W, ACTIVE_BOX_H, 6);
  ctx.fillStyle = "rgba(8, 8, 14, 0.56)";
  ctx.fill();

  // Soft internal radial highlight when an active item is equipped
  if (state.activeItemId !== null) {
    const glow = ctx.createRadialGradient(
      boxX + ACTIVE_BOX_W / 2,
      boxY + ACTIVE_BOX_H / 2,
      4,
      boxX + ACTIVE_BOX_W / 2,
      boxY + ACTIVE_BOX_H / 2,
      44,
    );
    glow.addColorStop(
      0,
      state.activeReady ? "rgba(250, 204, 21, 0.16)" : "rgba(148, 163, 184, 0.10)",
    );
    glow.addColorStop(1, "rgba(8, 8, 14, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(boxX + 3, boxY + 3, ACTIVE_BOX_W - 6, ACTIVE_BOX_H - 6);
  }

  ctx.lineWidth = state.leadSkinActive ? 1.8 : 1.2;
  ctx.strokeStyle = state.leadSkinActive
    ? "#38BDF8"
    : state.activeItemId !== null && state.activeReady
      ? "#E2E8F0"
      : "#7A8292";
  ctx.stroke();

  // Inner corner ticks
  ctx.strokeStyle = "rgba(168, 173, 184, 0.22)";
  ctx.lineWidth = 1;
  ctx.strokeRect(boxX + 4, boxY + 4, ACTIVE_BOX_W - 8, ACTIVE_BOX_H - 8);

  // Active item name cleanly above the frame when equipped
  if (state.activeItemId !== null) {
    const def = ACTIVE_ITEMS[state.activeItemId];
    ctx.font = `700 10px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    drawOutlinedText(
      ctx,
      def.name.toUpperCase(),
      boxX + 2,
      boxY - 9,
      state.activeReady ? "#E2E8F0" : "#94A3B8",
      2.5,
    );
  }

  // Unambiguous input prompt badge tucked in bottom-left inside active frame
  const activeTokens = state.gamepadConnected ? GAMEPAD_ACTIVE_HINT : KEYBOARD_ACTIVE_HINT;
  drawInlineHintLine(ctx, activeTokens, boxX + 7, boxY + ACTIVE_BOX_H - 11, {
    fontSize: 10,
    bold: true,
    color: "#CBD5E1",
    align: "left",
    glyphHeight: 14,
  });

  // Pilot 2-slot indicator pill top-right inside active frame
  if (state.activeSlotCount > 1) {
    const badgeText = `${String(state.activeSlotIndex + 1)}/${String(state.activeSlotCount)}`;
    traceRoundedRect(ctx, boxX + ACTIVE_BOX_W - 28, boxY + 4, 24, 14, 3);
    ctx.fillStyle = "rgba(14, 17, 24, 0.86)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#FACC15";
    ctx.stroke();
    ctx.font = `800 9px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#FACC15";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, boxX + ACTIVE_BOX_W - 16, boxY + 11.5);
  }

  // Passive pixel-art slot frames to the right of Active Box (sprites rendered by actors above)
  const stripStartX = boxX + ACTIVE_BOX_W + 8;
  const shownPassives = Math.min(MAX_PASSIVE_SLOTS, state.passiveCount);
  const slotY = BOTTOM_LEFT_STRIP_H - PASSIVE_SLOT_SIZE - 1;
  for (let i = 0; i < shownPassives; i += 1) {
    const sx = stripStartX + i * (PASSIVE_SLOT_SIZE + PASSIVE_SLOT_GAP);
    const hasSynergy = (state.passiveSynergyMask & (1 << i)) !== 0;

    traceChamferedRect(ctx, sx, slotY, PASSIVE_SLOT_SIZE, PASSIVE_SLOT_SIZE, 4);
    ctx.fillStyle = hasSynergy ? "rgba(12, 32, 54, 0.72)" : "rgba(8, 8, 14, 0.56)";
    ctx.fill();
    ctx.lineWidth = hasSynergy ? 1.6 : 1;
    ctx.strokeStyle = hasSynergy ? "#38BDF8" : "rgba(168, 173, 184, 0.78)";
    ctx.stroke();

    if (hasSynergy) {
      drawPixelSynergyArrow(ctx, sx + PASSIVE_SLOT_SIZE - 5, slotY + 5, 9);
    }
  }

  let statusX = stripStartX;
  const statusY = slotY - 12;

  const overflow = Math.max(0, state.passiveCount - MAX_PASSIVE_SLOTS);
  if (overflow > 0) {
    ctx.font = `800 11px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    drawOutlinedText(ctx, `+${String(overflow)} PASSIVES`, statusX, statusY, "#CBD5E1", 2.5);
    statusX += 78;
  }

  if (state.junkCount > 0) {
    ctx.font = `800 11px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    drawOutlinedText(ctx, `JUNK ×${String(state.junkCount)}`, statusX, statusY, "#D6B78D", 2.5);
    statusX += 62;
  }

  const drawBuffPill = (
    label: string,
    w: number,
    bg: string,
    border: string,
    ink: string,
  ): void => {
    if (statusX + w > BOTTOM_LEFT_STRIP_W - 2) {
      return;
    }
    traceRoundedRect(ctx, statusX, statusY - 9, w, 18, 4);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.font = `800 10px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, statusX + w / 2, statusY + 0.5);
    statusX += w + 5;
  };

  if (state.rageActive) {
    drawBuffPill("RAGE 2×", 58, "rgba(185, 28, 28, 0.92)", "#FCA5A5", "#FFFFFF");
  }
  if (state.leadSkinActive) {
    drawBuffPill("LEAD SKIN", 64, "rgba(30, 58, 138, 0.92)", "#7DD3FC", "#E0F2FE");
  }
  if (state.doubleVisionActive) {
    drawBuffPill("DOUBLE ×2", 66, "rgba(146, 64, 14, 0.92)", "#FCD34D", "#FEF3C7");
  }
  if (state.tableSightActive) {
    drawBuffPill("SIGHT ×3", 58, "rgba(12, 74, 110, 0.92)", "#7DD3FC", "#E0F2FE");
  }
  if (state.chaffStealReady) {
    drawBuffPill("STEAL", 46, "rgba(71, 85, 105, 0.92)", "#CBD5E1", "#F8FAFC");
  }
}

interface AmmoGaugeRenderState {
  gunId: GunId;
  clip: number;
  clipSize: number;
  ammoBarStyle: GunAmmoBarStyle;
  fireMode: GunFireMode;
  beamColorHex: string;
  chargeMode: ChargeMode;
  chargeRatio: number;
  meleeFullHearts: boolean;
}

function drawTallAmmoGaugeCanvas(ctx: CanvasRenderingContext2D, state: AmmoGaugeRenderState): void {
  // Active bracket span: local y = 4..378 -> screen y = 320..694 (matches ref-09!)
  const colCenterX = AMMO_GAUGE_W / 2;
  const topY = 4;
  const bottomY = AMMO_GAUGE_H - 6;
  const innerTop = topY + 8;
  const innerBottom = bottomY - 8;
  const innerH = innerBottom - innerTop;

  // Crisp white EtG top & bottom horizontal bracket caps (ref-09)
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(colCenterX - 8, topY, 16, 2);
  ctx.fillRect(colCenterX - 2, topY - 2, 4, 2);
  ctx.fillRect(colCenterX - 8, bottomY - 2, 16, 2);
  ctx.fillRect(colCenterX - 2, bottomY, 4, 2);

  // Thin dark translucent spine
  ctx.fillStyle = "rgba(8, 8, 14, 0.56)";
  ctx.fillRect(colCenterX - 7, innerTop - 2, 14, innerH + 4);

  const ratio = state.clipSize > 0 ? Math.max(0, Math.min(1, state.clip / state.clipSize)) : 0;

  // 1. Continuous Beam Column with Glowing Star Cursor (ref-09!)
  if (state.fireMode === "beam") {
    const barW = 8;
    const barX = colCenterX - barW / 2;
    ctx.fillStyle = "rgba(42, 48, 62, 0.6)";
    ctx.fillRect(barX, innerTop, barW, innerH);

    const fillH = Math.max(0, Math.round(innerH * ratio));
    const fillTop = innerBottom - fillH;
    const outerColor =
      state.beamColorHex.length > 0
        ? state.beamColorHex
        : state.ammoBarStyle === "beam-cyan"
          ? "#38BDF8"
          : "#F5A623";
    const innerColor = state.ammoBarStyle === "beam-cyan" ? "#E0F2FE" : "#FFF3B0";

    if (fillH > 0) {
      // Soft outer glow halo
      ctx.fillStyle = outerColor;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(barX - 2, fillTop, barW + 4, fillH);
      ctx.globalAlpha = 1;

      // Primary glowing beam column
      ctx.fillStyle = outerColor;
      ctx.fillRect(barX, fillTop, barW, fillH);

      // White-hot core stripe
      ctx.fillStyle = innerColor;
      ctx.fillRect(colCenterX - 2, fillTop, 4, fillH);

      // Crisp white 4-point star cursor riding the meniscus (ref-09!)
      const sy = Math.max(innerTop + 2, Math.min(innerBottom - 2, fillTop));
      ctx.fillStyle = "#0E0C12";
      ctx.fillRect(colCenterX - 9, sy - 2, 18, 4);
      ctx.fillRect(colCenterX - 2, sy - 8, 4, 16);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(colCenterX - 8, sy - 1, 16, 2);
      ctx.fillRect(colCenterX - 1, sy - 7, 2, 14);
      ctx.fillRect(colCenterX - 3, sy - 3, 6, 6);
    }
    return;
  }

  // 2. Melee Weapon Meter (Blasphemy sword-beam / Casey charge swing)
  if (state.ammoBarStyle === "melee") {
    const bladeW = 8;
    const bladeX = colCenterX - bladeW / 2;
    ctx.fillStyle = "rgba(38, 46, 60, 0.72)";
    ctx.fillRect(bladeX, innerTop + 10, bladeW, innerH - 18);

    const isCharging = state.chargeMode !== "none" && state.chargeRatio > 0;
    const fillFrac = isCharging ? state.chargeRatio : state.meleeFullHearts ? 1 : 0.42;
    const fillH = Math.round((innerH - 18) * fillFrac);
    const fillTop = innerBottom - 8 - fillH;
    const bladeColor = isCharging
      ? state.chargeRatio >= 0.98
        ? "#FACC15"
        : "#38BDF8"
      : state.meleeFullHearts
        ? "#67E8F9"
        : "#94A3B8";
    ctx.fillStyle = bladeColor;
    ctx.fillRect(bladeX + 1, fillTop, bladeW - 2, fillH);
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(colCenterX - 1, fillTop, 2, fillH);

    // Crossguard tick near bottom
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(colCenterX - 7, innerBottom - 10, 14, 3);
    // Pointed blade tip at top
    ctx.fillStyle = bladeColor;
    ctx.beginPath();
    ctx.moveTo(colCenterX, innerTop + 2);
    ctx.lineTo(bladeX + bladeW - 1, innerTop + 10);
    ctx.lineTo(bladeX + 1, innerTop + 10);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // 3. Discrete Gun-Typed Cartridge / Shell / Rocket / Bolt / Energy Cell Pips
  const maxVisualSlots =
    state.ammoBarStyle === "rocket"
      ? 6
      : state.ammoBarStyle === "shell"
        ? 16
        : state.ammoBarStyle === "bolt"
          ? 18
          : 36;
  const totalSlots = Math.max(1, Math.min(maxVisualSlots, state.clipSize));
  const loadedSlots = state.clip <= 0 ? 0 : Math.max(1, Math.round(ratio * totalSlots));
  const slotStep = innerH / totalSlots;
  const maxPipH =
    state.ammoBarStyle === "rocket"
      ? 24
      : state.ammoBarStyle === "shell"
        ? 14
        : state.ammoBarStyle === "bolt"
          ? 12
          : 10;
  const pipH = Math.max(3, Math.min(maxPipH, slotStep - 2));
  const bx = colCenterX - 6;
  const bw = 12;

  const isArcaneBolt = state.gunId === "hexagun" || state.gunId === "scrambler";
  const chargePulse = state.chargeMode !== "none" && state.chargeRatio > 0;

  for (let i = 0; i < totalSlots; i += 1) {
    // Bottom-to-top fill: drains downward as player fires
    const py = innerBottom - (i + 1) * slotStep + (slotStep - pipH) / 2;
    const isLoaded = i < loadedSlots;

    if (!isLoaded) {
      ctx.fillStyle = "rgba(68, 76, 92, 0.5)";
      ctx.fillRect(bx + 1, py, bw - 2, pipH);
      continue;
    }

    if (state.ammoBarStyle === "shell") {
      // Red shotgun shell with golden brass rim on the left
      ctx.fillStyle = "#F5C242";
      ctx.fillRect(bx, py, 3, pipH);
      ctx.fillStyle = i === 0 ? "#EF4444" : "#DC2626";
      ctx.fillRect(bx + 3, py, bw - 3, pipH);
      ctx.fillStyle = "#FCA5A5";
      ctx.fillRect(bx + 4, py + 1, bw - 5, Math.max(1.5, pipH * 0.32));
    } else if (state.ammoBarStyle === "rocket") {
      // Olive rocket tail + crimson warhead nose
      ctx.fillStyle = "#4D7C0F";
      ctx.fillRect(bx, py + 1, 5, Math.max(2, pipH - 2));
      ctx.fillStyle = "#FDE047";
      ctx.fillRect(bx + 5, py + 1, 2, Math.max(2, pipH - 2));
      ctx.fillStyle = "#DC2626";
      ctx.fillRect(bx + 7, py + 1, 3, Math.max(2, pipH - 2));
      ctx.fillStyle = "#FCA5A5";
      ctx.fillRect(bx + 10, py + Math.max(1, pipH * 0.25), 2, Math.max(2, pipH * 0.5));
    } else if (state.ammoBarStyle === "bolt") {
      // Sleek silver or arcane violet bolt with pointed tip
      const shaft = isArcaneBolt ? "#A855F7" : "#94A3B8";
      const tip = isArcaneBolt ? "#F0ABFC" : "#F8FAFC";
      ctx.fillStyle = shaft;
      ctx.fillRect(bx, py + Math.max(0.5, pipH * 0.2), bw - 3, Math.max(2, pipH * 0.6));
      ctx.fillStyle = tip;
      ctx.fillRect(bx + bw - 3, py + Math.max(0.5, pipH * 0.1), 3, Math.max(2, pipH * 0.8));
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(bx, py, 2, Math.max(1.5, pipH * 0.35));
    } else if (state.ammoBarStyle === "beam-cyan" || state.ammoBarStyle === "beam-gold") {
      // Glowing energy cells (with charge tint when charging)
      const isCyan = state.ammoBarStyle === "beam-cyan";
      const cellBody = chargePulse
        ? state.chargeRatio >= 0.98
          ? "#FACC15"
          : "#38BDF8"
        : isCyan
          ? "#0EA5E9"
          : "#F59E0B";
      const cellCore = chargePulse ? "#FEF9C3" : isCyan ? "#BAE6FD" : "#FEF08A";
      ctx.fillStyle = cellBody;
      ctx.fillRect(bx, py, bw, pipH);
      ctx.fillStyle = cellCore;
      ctx.fillRect(bx + 2, py + Math.max(0.5, pipH * 0.22), bw - 4, Math.max(1.5, pipH * 0.52));
    } else {
      // Classic brass cartridge (golden casing + pointed nose tip on right)
      const bodyColor = i === 0 ? "#F04E23" : "#F5B82E";
      const noseColor = i === 0 ? "#FCA5A5" : "#FFE88A";
      ctx.fillStyle = bodyColor;
      ctx.fillRect(bx, py, bw - 3, pipH);
      ctx.fillStyle = noseColor;
      ctx.fillRect(bx + bw - 3, py + (pipH > 4 ? 0.8 : 0), 3, Math.max(1.5, pipH - 1.6));
      ctx.fillStyle = "#FFF7CC";
      ctx.fillRect(bx + 1, py, 2, Math.max(1.5, pipH * 0.45));
    }
  }
}

interface BottomRightRenderState {
  gunId: GunId;
  gunName: string;
  clip: number;
  clipSize: number;
  reserve: number;
  infiniteReserve: boolean;
  isReloading: boolean;
  weaponIndex: number;
  weaponCount: number;
  showSwapRibbon: boolean;
  hasSynergy: boolean;
  chargeMode: ChargeMode;
  chargeRatio: number;
}

function drawBottomRightCanvas(ctx: CanvasRenderingContext2D, state: BottomRightRenderState): void {
  // --- 1. Stacked Inventory Card Edge Tabs (peeking off right edge of Gun Card, ref-09/ref-10) ---
  const extraGuns = Math.min(4, Math.max(0, state.weaponCount - 1));
  for (let t = extraGuns; t >= 1; t -= 1) {
    const offset = t * 5;
    traceChamferedRect(ctx, GUN_CARD_LOCAL_X + offset, GUN_CARD_LOCAL_Y, GUN_CARD_W, GUN_CARD_H, 6);
    ctx.fillStyle = "rgba(10, 11, 18, 0.65)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(168, 173, 184, 0.62)";
    ctx.stroke();
  }

  // --- 2. Chamfered 1px Wireframe Gun Showcase Card with Soft Internal Spotlight ---
  traceChamferedRect(ctx, GUN_CARD_LOCAL_X, GUN_CARD_LOCAL_Y, GUN_CARD_W, GUN_CARD_H, 6);
  ctx.fillStyle = "rgba(8, 8, 14, 0.64)";
  ctx.fill();

  const spotX = GUN_CARD_LOCAL_X + GUN_CARD_W / 2;
  const spotY = GUN_CARD_LOCAL_Y + GUN_CARD_H / 2 - 2;
  const spot = ctx.createRadialGradient(spotX, spotY, 6, spotX, spotY, 58);
  if (state.chargeMode === "throw") {
    spot.addColorStop(0, "rgba(251, 146, 60, 0.34)");
    spot.addColorStop(0.6, "rgba(234, 88, 12, 0.14)");
  } else if (state.chargeMode === "weapon") {
    spot.addColorStop(
      0,
      state.chargeRatio >= 0.98 ? "rgba(250, 204, 21, 0.36)" : "rgba(56, 189, 248, 0.34)",
    );
    spot.addColorStop(0.6, "rgba(14, 165, 233, 0.14)");
  } else if (state.hasSynergy) {
    spot.addColorStop(0, "rgba(56, 189, 248, 0.32)");
    spot.addColorStop(0.6, "rgba(37, 99, 235, 0.14)");
  } else {
    spot.addColorStop(0, "rgba(190, 206, 228, 0.28)");
    spot.addColorStop(0.6, "rgba(100, 116, 139, 0.12)");
  }
  spot.addColorStop(1, "rgba(8, 8, 14, 0)");
  ctx.fillStyle = spot;
  ctx.fillRect(GUN_CARD_LOCAL_X + 3, GUN_CARD_LOCAL_Y + 3, GUN_CARD_W - 6, GUN_CARD_H - 6);

  const borderColor =
    state.chargeMode === "throw"
      ? "#FB923C"
      : state.chargeMode === "weapon"
        ? state.chargeRatio >= 0.98
          ? "#FACC15"
          : "#38BDF8"
        : state.isReloading || state.hasSynergy
          ? "#38BDF8"
          : "#C4CAD6";
  ctx.lineWidth = state.isReloading || state.hasSynergy || state.chargeMode !== "none" ? 1.8 : 1.3;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  // Persistent Synergy badge backing circle at top-left inside Gun Showcase Card (U2)
  if (state.hasSynergy) {
    traceRoundedRect(ctx, GUN_CARD_LOCAL_X + 4, GUN_CARD_LOCAL_Y + 4, 20, 20, 4);
    ctx.fillStyle = "rgba(8, 28, 48, 0.86)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#38BDF8";
    ctx.stroke();
  }

  // --- 3. Right-Aligned Ammo Readout Floating Directly Above Gun Showcase Card ---
  const cardRight = GUN_CARD_LOCAL_X + GUN_CARD_W + extraGuns * 5;
  const ammoText = state.isReloading
    ? "RELOADING..."
    : state.infiniteReserve
      ? `${String(Math.max(0, state.clip))}/∞`
      : `${String(Math.max(0, state.clip))}/${String(Math.max(0, Math.floor(state.reserve)))}`;
  ctx.font = state.isReloading ? `800 14px ${UI_FONT_FAMILY}` : `800 19px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  drawOutlinedText(
    ctx,
    ammoText,
    cardRight,
    GUN_CARD_LOCAL_Y - 14,
    state.isReloading ? "#38BDF8" : state.clip === 0 ? "#F87171" : "#FFFFFF",
    4,
  );

  // Gun Name / Charge Status Ribbon cleanly above ammo readout
  const ribbonText =
    state.chargeMode === "throw"
      ? state.chargeRatio >= 0.98
        ? "RELEASE TO THROW!"
        : "CHARGING THROW..."
      : state.chargeMode === "weapon" && state.chargeRatio >= 0.98
        ? `${state.gunName.toUpperCase()} · CHARGED!`
        : state.gunName.toUpperCase();
  const ribbonColor =
    state.chargeMode === "throw"
      ? "#FB923C"
      : state.chargeMode === "weapon" && state.chargeRatio >= 0.98
        ? "#FDE047"
        : state.hasSynergy
          ? "#7DD3FC"
          : state.showSwapRibbon
            ? "#FDE047"
            : "#CBD5E1";
  ctx.font = `700 11px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  drawOutlinedText(ctx, ribbonText, cardRight, GUN_CARD_LOCAL_Y - 34, ribbonColor, 3);
}

interface BannerRenderState {
  accentHex: string;
  mode: BannerKindMode;
  hasIcon: boolean;
}

function drawBannerCanvas(ctx: CanvasRenderingContext2D, state: BannerRenderState): void {
  if (state.mode === "chamber") {
    // Sleek Chamber Entry Filigree Title Card (U3)
    const grad = ctx.createLinearGradient(0, 0, BANNER_W, 0);
    grad.addColorStop(0, "rgba(10, 8, 14, 0)");
    grad.addColorStop(0.14, "rgba(14, 11, 18, 0.86)");
    grad.addColorStop(0.5, "rgba(22, 16, 26, 0.94)");
    grad.addColorStop(0.86, "rgba(14, 11, 18, 0.86)");
    grad.addColorStop(1, "rgba(10, 8, 14, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 8, BANNER_W, BANNER_H - 16);

    // Symmetrical top & bottom filigree rules
    const lineGrad = ctx.createLinearGradient(28, 0, BANNER_W - 28, 0);
    lineGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    lineGrad.addColorStop(0.22, state.accentHex);
    lineGrad.addColorStop(0.5, "#FEF3C7");
    lineGrad.addColorStop(0.78, state.accentHex);
    lineGrad.addColorStop(1, "rgba(255, 255, 255, 0)");

    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, 12);
    ctx.lineTo(BANNER_W - 28, 12);
    ctx.moveTo(28, BANNER_H - 12);
    ctx.lineTo(BANNER_W - 28, BANNER_H - 12);
    ctx.stroke();

    // Inner subtle hairline divider between Chamber numeral & name
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(116, 46);
    ctx.lineTo(BANNER_W - 116, 46);
    ctx.stroke();

    // Top & bottom center filigree diamond crests
    ctx.fillStyle = state.accentHex;
    const cx = BANNER_W / 2;
    for (const dy of [12, BANNER_H - 12]) {
      ctx.beginPath();
      ctx.moveTo(cx, dy - 6);
      ctx.lineTo(cx + 8, dy);
      ctx.lineTo(cx, dy + 6);
      ctx.lineTo(cx - 8, dy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#FEF3C7";
      ctx.fillRect(cx - 1.5, dy - 1.5, 3, 3);
      ctx.fillStyle = state.accentHex;
    }

    // Symmetrical side scroll diamonds
    const cy = BANNER_H / 2;
    for (const dx of [58, BANNER_W - 58]) {
      ctx.beginPath();
      ctx.moveTo(dx, cy - 5);
      ctx.lineTo(dx + 5, cy);
      ctx.lineTo(dx, cy + 5);
      ctx.lineTo(dx - 5, cy);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  // Chamfered Pickup / Synergy Banner with optional left sprite pedestal well (U2)
  traceChamferedRect(ctx, 2, 4, BANNER_W - 4, BANNER_H - 8, 10);
  const grad = ctx.createLinearGradient(0, 0, BANNER_W, 0);
  if (state.mode === "synergy") {
    grad.addColorStop(0, "rgba(10, 22, 40, 0.92)");
    grad.addColorStop(0.5, "rgba(14, 34, 58, 0.96)");
    grad.addColorStop(1, "rgba(10, 22, 40, 0.92)");
  } else {
    grad.addColorStop(0, "rgba(16, 12, 18, 0.90)");
    grad.addColorStop(0.5, "rgba(26, 20, 28, 0.95)");
    grad.addColorStop(1, "rgba(16, 12, 18, 0.90)");
  }
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = state.accentHex;
  ctx.stroke();

  // Inner brass/accent filigree hairline
  traceChamferedRect(ctx, 7, 9, BANNER_W - 14, BANNER_H - 18, 6);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.stroke();

  if (state.hasIcon) {
    // Framed pixel sprite pedestal well on left side
    const wellX = 24;
    const wellY = 15;
    const wellW = 68;
    const wellH = BANNER_H - 30;
    traceChamferedRect(ctx, wellX, wellY, wellW, wellH, 6);
    ctx.fillStyle = "rgba(8, 10, 16, 0.84)";
    ctx.fill();
    const spot = ctx.createRadialGradient(
      wellX + wellW / 2,
      wellY + wellH / 2,
      4,
      wellX + wellW / 2,
      wellY + wellH / 2,
      36,
    );
    spot.addColorStop(0, "rgba(255, 255, 255, 0.2)");
    spot.addColorStop(1, "rgba(8, 10, 16, 0)");
    ctx.fillStyle = spot;
    ctx.fillRect(wellX + 2, wellY + 2, wellW - 4, wellH - 4);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = state.accentHex;
    ctx.stroke();
  }

  // Decorative side diamond(s)
  ctx.fillStyle = state.accentHex;
  const cy = BANNER_H / 2;
  const diamonds = state.hasIcon ? [BANNER_W - 18] : [18, BANNER_W - 18];
  for (const dx of diamonds) {
    ctx.beginPath();
    ctx.moveTo(dx, cy - 5);
    ctx.lineTo(dx + 5, cy);
    ctx.lineTo(dx, cy + 5);
    ctx.lineTo(dx - 5, cy);
    ctx.closePath();
    ctx.fill();
  }
}

export class GungeonHud {
  private readonly atlas: GungeonSpriteAtlas;
  private readonly allStaticActors: Actor[] = [];
  private readonly nonLabelGraphicActors: Actor[] = [];

  // Top-Left Unboxed Floating Cluster
  private readonly heartActors: Actor[] = [];
  private readonly heartKinds: (HeartPickupKey | "none")[] = [];
  private readonly armorActors: Actor[] = [];
  private readonly blankActors: Actor[] = [];
  private readonly blankOverflowLabel: Label;
  private readonly keyIconActor: Actor;
  private readonly casingIconActor: Actor;
  private readonly curseIconActor: Actor;
  private readonly topLeftCountsActor: Actor;
  private readonly topLeftCountsCanvas: Canvas;
  private readonly topLeftCountsState: TopLeftCountsState = {
    keys: 1,
    casings: 0,
    curse: 0,
    curseTextX: 120,
  };

  // Compact Hegemony Credit Gem + Count (Breach & Post-Boss)
  private readonly hegemonyIconActor: Actor;
  private readonly hegemonyCountActor: Actor;
  private hegemonyCountCanvas: Canvas | null = null;
  private readonly hegemonyBadgeState: HegemonyBadgeState = { credits: 0 };

  // Bottom-Center Ornate Crimson Boss Health Bar + Trailing Gold Damage Lag
  private readonly bossNameActor: Actor;
  private bossNameCanvas: Canvas | null = null;
  private readonly bossNameState: BossNameRenderState = {
    text: "",
    enraged: false,
    heartExposed: false,
  };
  private readonly bossFrameActor: Actor;
  private bossFrameCanvas: Canvas | null = null;
  private readonly bossLagActor: Actor;
  private readonly bossFillActor: Actor;
  private readonly bossFillRect: Rectangle;

  // Top-Right Blueprint Minimap
  private readonly minimapActor: Actor;
  private readonly minimapCanvas: Canvas;
  private readonly minimapState: MinimapRenderState = {
    chamber: 1,
    currentRoomId: 0,
    rooms: [],
    gamepadConnected: false,
  };

  // Bottom-Left Chamfered Active Item Slot + Pixel Passive Strip
  private readonly bottomLeftActor: Actor;
  private readonly bottomLeftCanvas: Canvas;
  private readonly activeItemSpriteActor: Actor;
  private readonly activeItemWipeActor: Actor;
  private readonly passiveActors: Actor[] = [];
  private readonly passiveGraphicKeys: (PassiveId | null)[] = [];
  private readonly bottomLeftState: BottomLeftRenderState = {
    activeItemId: null,
    activeReady: false,
    activeSlotCount: 0,
    activeSlotIndex: 0,
    passiveCount: 0,
    passiveSynergyMask: 0,
    junkCount: 0,
    rageActive: false,
    leadSkinActive: false,
    doubleVisionActive: false,
    tableSightActive: false,
    chaffStealReady: false,
    gamepadConnected: false,
  };

  // Bottom-Right Gun Showcase Card + Persistent Synergy Badge + Tall Vertical Gun-Typed Ammo Gauge
  private readonly ammoGaugeActor: Actor;
  private readonly ammoGaugeCanvas: Canvas;
  private readonly ammoGaugeState: AmmoGaugeRenderState = {
    gunId: "marine-sidearm",
    clip: GUNS["marine-sidearm"].clipSize,
    clipSize: GUNS["marine-sidearm"].clipSize,
    ammoBarStyle: GUNS["marine-sidearm"].ammoBarStyle,
    fireMode: GUNS["marine-sidearm"].fireMode,
    beamColorHex: "",
    chargeMode: "none",
    chargeRatio: 0,
    meleeFullHearts: true,
  };
  private readonly bottomRightActor: Actor;
  private readonly bottomRightCanvas: Canvas;
  private readonly gunSpriteActor: Actor;
  private readonly gunSynergyBadgeActor: Actor;
  private readonly reloadTrackActor: Actor;
  private readonly reloadFillActor: Actor;
  private readonly reloadFillRect: Rectangle;
  private readonly bottomRightState: BottomRightRenderState = {
    gunId: "marine-sidearm",
    gunName: GUNS["marine-sidearm"].name,
    clip: GUNS["marine-sidearm"].clipSize,
    clipSize: GUNS["marine-sidearm"].clipSize,
    reserve: Number.POSITIVE_INFINITY,
    infiniteReserve: true,
    isReloading: false,
    weaponIndex: 0,
    weaponCount: 1,
    showSwapRibbon: false,
    hasSynergy: false,
    chargeMode: "none",
    chargeRatio: 0,
  };

  // Top-Center Chamfered Contextual Banner (Sprite + Tagline OR Chamber Filigree Card)
  private readonly bannerBgActor: Actor;
  private bannerCanvas: Canvas | null = null;
  private readonly bannerState: BannerRenderState = {
    accentHex: "#F59E0B",
    mode: "standard",
    hasIcon: false,
  };
  private readonly bannerIconActor: Actor;
  private readonly bannerTitleLabel: Label;
  private readonly bannerSubLabel: Label;

  // Zero-churn diff caches
  private hudVisible = true;
  private minimapVisible = true;
  private lastHalfHearts = -1;
  private lastMaxContainers = -1;
  private lastArmor = -1;
  private lastBlanks = -1;
  private lastRow3Tucked: boolean | null = null;
  private lastKeys = -1;
  private lastCasings = -1;
  private lastCurseTenths = -1;

  private lastHegemonyVisible: boolean | null = null;
  private lastHegemonyCredits = -1;
  private lastHegemonyY = -1;
  private breachHegemonyCredits = 0;

  private lastMinimapChamber: ChamberNumber | null = null;
  private lastMinimapRoomId = -1;
  private lastMinimapRooms: readonly RoomData[] | null = null;
  private lastMinimapFlagsLo = -1;
  private lastMinimapFlagsHi = -1;
  private lastMinimapGamepad: boolean | null = null;

  private readonly lastPassivesSnapshot: PassiveId[] = [];
  private lastPassivesSynced = false;
  private lastPassiveSynergyMask = -1;
  private lastActiveItemId: ActiveItemId | null = null;
  private lastActiveReady: boolean | null = null;
  private lastActiveSlotCount = -1;
  private lastActiveSlotIndex = -1;
  private lastActiveWipeBucket = -1;
  private lastJunkCount = -1;
  private lastRageActive: boolean | null = null;
  private lastLeadSkinActive: boolean | null = null;
  private lastDoubleVisionActive: boolean | null = null;
  private lastTableSightActive: boolean | null = null;
  private lastChaffStealReady: boolean | null = null;
  private lastBottomLeftGamepad: boolean | null = null;

  private lastGaugeGunId: GunId | null = null;
  private lastGaugeClip = -1;
  private lastGaugeClipSize = -1;
  private lastGaugeChargeMode: ChargeMode | null = null;
  private lastGaugeChargeBucket = -1;
  private lastGaugeMeleeFullHearts: boolean | null = null;

  private lastBrGunId: GunId | null = null;
  private lastBrClip = -1;
  private lastBrClipSize = -1;
  private lastBrReserve = -1;
  private lastBrInfiniteReserve: boolean | null = null;
  private lastBrIsReloading: boolean | null = null;
  private lastBrWeaponIndex = -1;
  private lastBrWeaponCount = -1;
  private lastBrSwapRibbon: boolean | null = null;
  private lastBrHasSynergy: boolean | null = null;
  private lastBrChargeMode: ChargeMode | null = null;
  private lastBrChargeFull: boolean | null = null;
  private lastGunSpriteId: GunId | null = null;
  private lastReloadVisible: boolean | null = null;
  private lastReloadBucket = -1;
  private lastReloadColorTier = -1;

  private lastBossVisible: boolean | null = null;
  private lastBossTitleKind: BossKind | null = null;
  private lastBossTitleCount = -1;
  private lastBossTitleEnraged: boolean | null = null;
  private lastBossHeartExposed: boolean | null = null;
  private lastBossBarBucket = -1;
  private lastBossLagRatio = 1;
  private lastBossLagBucket = -1;
  private lastBossColorTier = -1;

  private lastBannerVisible: boolean | null = null;
  private lastBannerTitle = "";
  private lastBannerSubtitle = "";
  private lastBannerAccentHex = "";
  private lastBannerMode: BannerKindMode | null = null;
  private lastBannerIconKey = "";
  private lastBannerOpacityBucket = -1;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas, width: number, height: number) {
    this.atlas = atlas;

    // --- 1. Top-Left Unboxed Floating Hearts, Inline Armor, Cyan Blanks, Silver Key, Casing & Curse ---
    for (let i = 0; i < MAX_HEART_SLOTS; i += 1) {
      const heart = new Actor({
        name: `gungeon-hud-heart-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 28, ROW1_Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(heart, { screenSpace: true });
      heart.scale.setTo(1.12, 1.12);
      heart.graphics.isVisible = false;
      scene.add(heart);
      this.heartActors.push(heart);
      this.heartKinds.push("none");
      this.nonLabelGraphicActors.push(heart);
    }

    const armorGraphic = this.atlas.getPickupGraphic("armor");
    for (let i = 0; i < MAX_ARMOR_SLOTS; i += 1) {
      const armor = new Actor({
        name: `gungeon-hud-armor-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 26, ROW1_Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(armor, { screenSpace: true });
      armor.scale.setTo(1.12, 1.12);
      armor.graphics.use(armorGraphic);
      armor.graphics.isVisible = false;
      scene.add(armor);
      this.armorActors.push(armor);
      this.nonLabelGraphicActors.push(armor);
    }

    const blankGraphic = this.atlas.getPickupGraphic("blank");
    for (let i = 0; i < MAX_BLANK_SLOTS; i += 1) {
      const blank = new Actor({
        name: `gungeon-hud-blank-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 24, ROW2_Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(blank, { screenSpace: true });
      blank.scale.setTo(1.04, 1.04);
      blank.graphics.use(blankGraphic);
      blank.graphics.isVisible = false;
      scene.add(blank);
      this.blankActors.push(blank);
      this.nonLabelGraphicActors.push(blank);
    }

    this.blankOverflowLabel = createUiLabel({
      text: "",
      pos: vec(SAFE_X + 14 + MAX_BLANK_SLOTS * 24 + 4, ROW2_Y),
      size: 15,
      bold: true,
      color: COLOR_BLANK_OVERFLOW,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.blankOverflowLabel, { screenSpace: true });
    this.blankOverflowLabel.graphics.isVisible = false;
    scene.add(this.blankOverflowLabel);

    this.keyIconActor = new Actor({
      name: "gungeon-hud-key-icon",
      pos: vec(SAFE_X + 12, ROW3_NORMAL_Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.keyIconActor, { screenSpace: true });
    this.keyIconActor.scale.setTo(1.05, 1.05);
    this.keyIconActor.graphics.use(this.atlas.getPickupGraphic("key"));
    scene.add(this.keyIconActor);
    this.allStaticActors.push(this.keyIconActor);
    this.nonLabelGraphicActors.push(this.keyIconActor);

    this.casingIconActor = new Actor({
      name: "gungeon-hud-casing-icon",
      pos: vec(SAFE_X + 68, ROW3_NORMAL_Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.casingIconActor, { screenSpace: true });
    this.casingIconActor.scale.setTo(1.02, 1.02);
    this.casingIconActor.graphics.use(this.atlas.getPickupGraphic("casing"));
    scene.add(this.casingIconActor);
    this.allStaticActors.push(this.casingIconActor);
    this.nonLabelGraphicActors.push(this.casingIconActor);

    this.curseIconActor = new Actor({
      name: "gungeon-hud-curse-icon",
      pos: vec(SAFE_X + 132, ROW3_NORMAL_Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.curseIconActor, { screenSpace: true });
    this.curseIconActor.scale.setTo(0.95, 0.95);
    this.curseIconActor.graphics.use(this.atlas.getPickupGraphic("curse-skull"));
    this.curseIconActor.graphics.isVisible = false;
    scene.add(this.curseIconActor);
    this.nonLabelGraphicActors.push(this.curseIconActor);

    this.topLeftCountsCanvas = createCrispCanvas({
      width: TOP_LEFT_COUNTS_W,
      height: TOP_LEFT_COUNTS_H,
      cache: true,
      draw: (ctx) => {
        drawTopLeftCountsCanvas(ctx, this.topLeftCountsState);
      },
    });
    this.topLeftCountsActor = new Actor({
      name: "gungeon-hud-tl-counts",
      pos: vec(SAFE_X + 26 + TOP_LEFT_COUNTS_W / 2, ROW3_NORMAL_Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.topLeftCountsActor, { screenSpace: true });
    this.topLeftCountsActor.graphics.use(this.topLeftCountsCanvas);
    scene.add(this.topLeftCountsActor);
    this.allStaticActors.push(this.topLeftCountsActor);
    this.nonLabelGraphicActors.push(this.topLeftCountsActor);

    // Compact Hegemony Credit Gem + Count (visible in Breach & Post-Boss)
    this.hegemonyIconActor = new Actor({
      name: "gungeon-hud-hegemony-icon",
      pos: vec(SAFE_X + 12, ROW3_NORMAL_Y + 28),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.hegemonyIconActor, { screenSpace: true });
    this.hegemonyIconActor.scale.setTo(1.0, 1.0);
    this.hegemonyIconActor.graphics.use(this.atlas.getPickupGraphic("hegemony-credit"));
    this.hegemonyIconActor.graphics.isVisible = false;
    scene.add(this.hegemonyIconActor);
    this.nonLabelGraphicActors.push(this.hegemonyIconActor);

    this.hegemonyCountActor = new Actor({
      name: "gungeon-hud-hegemony-count",
      pos: vec(SAFE_X + 26 + HEGEMONY_BADGE_W / 2, ROW3_NORMAL_Y + 28),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.hegemonyCountActor, { screenSpace: true });
    this.hegemonyCountActor.graphics.isVisible = false;
    scene.add(this.hegemonyCountActor);
    this.nonLabelGraphicActors.push(this.hegemonyCountActor);

    // --- 2. Bottom-Center Ornate Crimson Boss Health Bar + Trailing Gold Damage Lag ---
    const bossBarY = height - BOSS_BAR_Y_OFFSET;
    const bossNameY = height - BOSS_NAME_Y_OFFSET;

    this.bossNameActor = new Actor({
      name: "gungeon-hud-boss-name",
      pos: vec(width / 2, bossNameY),
      z: 46,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossNameActor, { screenSpace: true });
    this.bossNameActor.graphics.isVisible = false;
    scene.add(this.bossNameActor);
    this.nonLabelGraphicActors.push(this.bossNameActor);

    this.bossFrameActor = new Actor({
      name: "gungeon-hud-boss-frame",
      pos: vec(width / 2, bossBarY),
      z: 43,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossFrameActor, { screenSpace: true });
    this.bossFrameActor.graphics.isVisible = false;
    scene.add(this.bossFrameActor);
    this.nonLabelGraphicActors.push(this.bossFrameActor);

    this.bossLagActor = new Actor({
      name: "gungeon-hud-boss-lag",
      pos: vec(width / 2 - BOSS_BAR_FILL_W / 2, bossBarY),
      anchor: vec(0, 0.5),
      z: 44,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossLagActor, { screenSpace: true });
    this.bossLagActor.graphics.use(
      new Rectangle({
        width: BOSS_BAR_FILL_W,
        height: BOSS_BAR_FILL_H,
        color: COLOR_BOSS_LAG,
      }),
    );
    this.bossLagActor.graphics.isVisible = false;
    scene.add(this.bossLagActor);
    this.nonLabelGraphicActors.push(this.bossLagActor);

    this.bossFillRect = new Rectangle({
      width: BOSS_BAR_FILL_W,
      height: BOSS_BAR_FILL_H,
      color: COLOR_BOSS_FILL,
    });
    this.bossFillActor = new Actor({
      name: "gungeon-hud-boss-fill",
      pos: vec(width / 2 - BOSS_BAR_FILL_W / 2, bossBarY),
      anchor: vec(0, 0.5),
      z: 45,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossFillActor, { screenSpace: true });
    this.bossFillActor.graphics.use(this.bossFillRect);
    this.bossFillActor.graphics.isVisible = false;
    scene.add(this.bossFillActor);
    this.nonLabelGraphicActors.push(this.bossFillActor);

    // --- 3. Top-Right Translucent Blueprint Minimap ---
    this.minimapCanvas = createCrispCanvas({
      width: MINIMAP_W,
      height: MINIMAP_H,
      cache: true,
      draw: (ctx) => {
        drawMinimapCanvas(ctx, this.minimapState);
      },
    });
    this.minimapActor = new Actor({
      name: "gungeon-hud-minimap",
      pos: vec(width - SAFE_X - MINIMAP_W / 2, SAFE_Y + MINIMAP_H / 2),
      z: 41,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.minimapActor, { screenSpace: true });
    this.minimapActor.graphics.use(this.minimapCanvas);
    scene.add(this.minimapActor);
    this.allStaticActors.push(this.minimapActor);
    this.nonLabelGraphicActors.push(this.minimapActor);

    // --- 4. Bottom-Left Chamfered Active Item Frame + Pixel Passive Icons ---
    const blLeft = SAFE_X;
    const blTop = height - SAFE_Y - BOTTOM_LEFT_STRIP_H;
    this.bottomLeftCanvas = createCrispCanvas({
      width: BOTTOM_LEFT_STRIP_W,
      height: BOTTOM_LEFT_STRIP_H,
      cache: true,
      draw: (ctx) => {
        drawBottomLeftCanvas(ctx, this.bottomLeftState);
      },
    });
    this.bottomLeftActor = new Actor({
      name: "gungeon-hud-bottom-left",
      pos: vec(blLeft + BOTTOM_LEFT_STRIP_W / 2, blTop + BOTTOM_LEFT_STRIP_H / 2),
      z: 41,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bottomLeftActor, { screenSpace: true });
    this.bottomLeftActor.graphics.use(this.bottomLeftCanvas);
    scene.add(this.bottomLeftActor);
    this.allStaticActors.push(this.bottomLeftActor);
    this.nonLabelGraphicActors.push(this.bottomLeftActor);

    const activeCenterX = blLeft + 1 + ACTIVE_BOX_W / 2;
    const activeBoxTopY = blTop + BOTTOM_LEFT_STRIP_H - ACTIVE_BOX_H - 1;
    const activeCenterY = activeBoxTopY + ACTIVE_BOX_H / 2 - 2;

    this.activeItemSpriteActor = new Actor({
      name: "gungeon-hud-active-sprite",
      pos: vec(activeCenterX, activeCenterY),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.activeItemSpriteActor, { screenSpace: true });
    this.activeItemSpriteActor.scale.setTo(1.85, 1.85);
    this.activeItemSpriteActor.graphics.isVisible = false;
    scene.add(this.activeItemSpriteActor);
    this.nonLabelGraphicActors.push(this.activeItemSpriteActor);

    this.activeItemWipeActor = new Actor({
      name: "gungeon-hud-active-wipe",
      pos: vec(activeCenterX, activeBoxTopY + 5),
      anchor: vec(0.5, 0),
      z: 43,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.activeItemWipeActor, { screenSpace: true });
    this.activeItemWipeActor.graphics.use(
      new Rectangle({
        width: ACTIVE_WIPE_W,
        height: ACTIVE_WIPE_H,
        color: COLOR_ACTIVE_WIPE,
      }),
    );
    this.activeItemWipeActor.graphics.isVisible = false;
    scene.add(this.activeItemWipeActor);
    this.nonLabelGraphicActors.push(this.activeItemWipeActor);

    const passiveStartX = blLeft + 1 + ACTIVE_BOX_W + 8 + PASSIVE_SLOT_SIZE / 2;
    const passiveCenterY = blTop + BOTTOM_LEFT_STRIP_H - PASSIVE_SLOT_SIZE / 2 - 1;
    for (let i = 0; i < MAX_PASSIVE_SLOTS; i += 1) {
      const passiveActor = new Actor({
        name: `gungeon-hud-passive-${String(i)}`,
        pos: vec(passiveStartX + i * (PASSIVE_SLOT_SIZE + PASSIVE_SLOT_GAP), passiveCenterY),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(passiveActor, { screenSpace: true });
      passiveActor.scale.setTo(1.08, 1.08);
      passiveActor.graphics.isVisible = false;
      scene.add(passiveActor);
      this.passiveActors.push(passiveActor);
      this.passiveGraphicKeys.push(null);
      this.nonLabelGraphicActors.push(passiveActor);
    }

    // --- 5. Far-Right Tall Gun-Typed Ammo Gauge (y = 320..694) + Gun Showcase Card ---
    const gaugeCenterX = width - SAFE_X - AMMO_GAUGE_W / 2 + 2;
    const gaugeCenterY = AMMO_GAUGE_TOP + AMMO_GAUGE_H / 2;
    this.ammoGaugeCanvas = createCrispCanvas({
      width: AMMO_GAUGE_W,
      height: AMMO_GAUGE_H,
      cache: true,
      draw: (ctx) => {
        drawTallAmmoGaugeCanvas(ctx, this.ammoGaugeState);
      },
    });
    this.ammoGaugeActor = new Actor({
      name: "gungeon-hud-ammo-gauge",
      pos: vec(gaugeCenterX, gaugeCenterY),
      z: 41,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.ammoGaugeActor, { screenSpace: true });
    this.ammoGaugeActor.graphics.use(this.ammoGaugeCanvas);
    scene.add(this.ammoGaugeActor);
    this.allStaticActors.push(this.ammoGaugeActor);
    this.nonLabelGraphicActors.push(this.ammoGaugeActor);

    const brLeft = width - SAFE_X - AMMO_GAUGE_W - 6 - BOTTOM_RIGHT_W;
    const brTop = height - SAFE_Y - BOTTOM_RIGHT_H;
    this.bottomRightCanvas = createCrispCanvas({
      width: BOTTOM_RIGHT_W,
      height: BOTTOM_RIGHT_H,
      cache: true,
      draw: (ctx) => {
        drawBottomRightCanvas(ctx, this.bottomRightState);
      },
    });
    this.bottomRightActor = new Actor({
      name: "gungeon-hud-bottom-right",
      pos: vec(brLeft + BOTTOM_RIGHT_W / 2, brTop + BOTTOM_RIGHT_H / 2),
      z: 41,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bottomRightActor, { screenSpace: true });
    this.bottomRightActor.graphics.use(this.bottomRightCanvas);
    scene.add(this.bottomRightActor);
    this.allStaticActors.push(this.bottomRightActor);
    this.nonLabelGraphicActors.push(this.bottomRightActor);

    this.gunSpriteActor = new Actor({
      name: "gungeon-hud-gun-sprite",
      pos: vec(
        brLeft + GUN_CARD_LOCAL_X + GUN_CARD_W / 2,
        brTop + GUN_CARD_LOCAL_Y + GUN_CARD_H / 2 - 2,
      ),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gunSpriteActor, { screenSpace: true });
    this.gunSpriteActor.scale.setTo(2.05, 2.05);
    scene.add(this.gunSpriteActor);
    this.allStaticActors.push(this.gunSpriteActor);
    this.nonLabelGraphicActors.push(this.gunSpriteActor);

    this.gunSynergyBadgeActor = new Actor({
      name: "gungeon-hud-gun-synergy",
      pos: vec(brLeft + GUN_CARD_LOCAL_X + 14, brTop + GUN_CARD_LOCAL_Y + 14),
      z: 44,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gunSynergyBadgeActor, { screenSpace: true });
    this.gunSynergyBadgeActor.scale.setTo(0.74, 0.74);
    this.gunSynergyBadgeActor.graphics.use(this.atlas.getPickupGraphic("synergy-arrow"));
    this.gunSynergyBadgeActor.graphics.isVisible = false;
    scene.add(this.gunSynergyBadgeActor);
    this.nonLabelGraphicActors.push(this.gunSynergyBadgeActor);

    const reloadLeftX = brLeft + GUN_CARD_LOCAL_X + (GUN_CARD_W - RELOAD_BAR_W) / 2;
    const reloadY = brTop + GUN_CARD_LOCAL_Y + GUN_CARD_H - 8;

    this.reloadTrackActor = new Actor({
      name: "gungeon-hud-reload-track",
      pos: vec(reloadLeftX + RELOAD_BAR_W / 2, reloadY),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.reloadTrackActor, { screenSpace: true });
    this.reloadTrackActor.graphics.use(
      new Rectangle({ width: RELOAD_BAR_W, height: RELOAD_BAR_H, color: COLOR_RELOAD_TRACK }),
    );
    this.reloadTrackActor.graphics.isVisible = false;
    scene.add(this.reloadTrackActor);
    this.nonLabelGraphicActors.push(this.reloadTrackActor);

    this.reloadFillRect = new Rectangle({
      width: RELOAD_BAR_W,
      height: RELOAD_BAR_H,
      color: COLOR_RELOAD_FILL,
    });
    this.reloadFillActor = new Actor({
      name: "gungeon-hud-reload-fill",
      pos: vec(reloadLeftX, reloadY),
      anchor: vec(0, 0.5),
      z: 43,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.reloadFillActor, { screenSpace: true });
    this.reloadFillActor.graphics.use(this.reloadFillRect);
    this.reloadFillActor.graphics.isVisible = false;
    scene.add(this.reloadFillActor);
    this.nonLabelGraphicActors.push(this.reloadFillActor);

    // --- 6. Top-Center Contextual Banner (Sprite + Tagline / Chamber Entry Filigree) ---
    this.bannerBgActor = new Actor({
      name: "gungeon-hud-banner",
      pos: vec(width / 2, 82),
      z: 46,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bannerBgActor, { screenSpace: true });
    this.bannerBgActor.graphics.isVisible = false;

    this.bannerIconActor = new Actor({
      name: "gungeon-hud-banner-icon",
      pos: vec(BANNER_ICON_CENTER_OFFSET_X, 0),
      z: 2,
    });
    optimizeStaticActor(this.bannerIconActor);
    this.bannerIconActor.graphics.isVisible = false;
    this.bannerBgActor.addChild(this.bannerIconActor);
    this.nonLabelGraphicActors.push(this.bannerIconActor);

    this.bannerTitleLabel = createUiLabel({
      text: "",
      pos: vec(0, -14),
      size: 20,
      bold: true,
      color: getCachedColor("#F59E0B"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    optimizeStaticActor(this.bannerTitleLabel);
    this.bannerTitleLabel.graphics.isVisible = false;
    this.bannerBgActor.addChild(this.bannerTitleLabel);

    this.bannerSubLabel = createUiLabel({
      text: "",
      pos: vec(0, 14),
      size: 14,
      bold: false,
      color: COLOR_TEXT_SUB,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    optimizeStaticActor(this.bannerSubLabel);
    this.bannerSubLabel.graphics.isVisible = false;
    this.bannerBgActor.addChild(this.bannerSubLabel);

    scene.add(this.bannerBgActor);
    this.nonLabelGraphicActors.push(this.bannerBgActor);
  }

  setVisible(visible: boolean): void {
    if (visible === this.hudVisible) {
      return;
    }
    this.hudVisible = visible;
    this.minimapVisible = visible;
    for (const actor of this.allStaticActors) {
      actor.graphics.isVisible = visible;
    }
    if (!visible) {
      for (const h of this.heartActors) {
        h.graphics.isVisible = false;
      }
      for (const a of this.armorActors) {
        a.graphics.isVisible = false;
      }
      for (const b of this.blankActors) {
        b.graphics.isVisible = false;
      }
      this.blankOverflowLabel.graphics.isVisible = false;
      this.curseIconActor.graphics.isVisible = false;
      this.activeItemSpriteActor.graphics.isVisible = false;
      this.activeItemWipeActor.graphics.isVisible = false;
      for (const p of this.passiveActors) {
        p.graphics.isVisible = false;
      }
      this.gunSynergyBadgeActor.graphics.isVisible = false;
      this.reloadTrackActor.graphics.isVisible = false;
      this.reloadFillActor.graphics.isVisible = false;
      this.bossNameActor.graphics.isVisible = false;
      this.bossFrameActor.graphics.isVisible = false;
      this.bossLagActor.graphics.isVisible = false;
      this.bossFillActor.graphics.isVisible = false;
      this.releaseBossCanvases();
      this.bannerBgActor.graphics.isVisible = false;
      this.bannerIconActor.graphics.isVisible = false;
      this.bannerTitleLabel.graphics.isVisible = false;
      this.bannerSubLabel.graphics.isVisible = false;
      this.releaseBannerCanvas();
      this.setHegemonyBadgeDisplay(false, this.breachHegemonyCredits, ROW1_Y);
      this.lastHalfHearts = -1;
      this.lastCurseTenths = -1;
      this.lastPassivesSynced = false;
      this.lastPassiveSynergyMask = -1;
      this.lastActiveItemId = null;
      this.lastActiveReady = null;
      this.lastActiveWipeBucket = -1;
      this.lastBrHasSynergy = null;
      this.lastReloadVisible = false;
      this.lastBossVisible = false;
      this.lastBannerVisible = false;
      this.lastBannerIconKey = "";
    }
  }

  /**
   * Shows or hides the compact Hegemony Credit badge directly (used in Walkable Breach
   * while combat HUD elements remain hidden).
   */
  setHegemonyCredits(credits: number, visibleInBreach = false): void {
    const safeCredits = Math.max(0, Math.floor(credits));
    this.breachHegemonyCredits = safeCredits;
    if (!this.hudVisible) {
      this.setHegemonyBadgeDisplay(visibleInBreach, safeCredits, ROW1_Y);
    }
  }

  forceRefreshSprites(): void {
    for (let i = 0; i < this.heartActors.length; i += 1) {
      const kind = this.heartKinds[i];
      const actor = this.heartActors[i];
      if (actor && kind && kind !== "none") {
        actor.graphics.use(this.atlas.getPickupGraphic(kind));
      }
    }
    const armorGraphic = this.atlas.getPickupGraphic("armor");
    for (const actor of this.armorActors) {
      actor.graphics.use(armorGraphic);
    }
    const blankGraphic = this.atlas.getPickupGraphic("blank");
    for (const actor of this.blankActors) {
      actor.graphics.use(blankGraphic);
    }
    this.keyIconActor.graphics.use(this.atlas.getPickupGraphic("key"));
    this.casingIconActor.graphics.use(this.atlas.getPickupGraphic("casing"));
    this.curseIconActor.graphics.use(this.atlas.getPickupGraphic("curse-skull"));
    this.hegemonyIconActor.graphics.use(this.atlas.getPickupGraphic("hegemony-credit"));
    this.gunSynergyBadgeActor.graphics.use(this.atlas.getPickupGraphic("synergy-arrow"));

    if (this.lastActiveItemId !== null) {
      this.activeItemSpriteActor.graphics.use(
        this.atlas.getActiveItemGraphic(this.lastActiveItemId),
      );
    }
    for (let i = 0; i < this.passiveActors.length; i += 1) {
      const pid = this.passiveGraphicKeys[i];
      const actor = this.passiveActors[i];
      if (actor && pid !== null && pid !== undefined) {
        actor.graphics.use(this.atlas.getPassiveItemGraphic(pid));
      }
    }
    if (this.lastGunSpriteId !== null) {
      this.gunSpriteActor.graphics.use(this.atlas.getGunGraphic(this.lastGunSpriteId));
    }
    if (this.lastBannerIconKey.length > 0) {
      const [kind, ...rest] = this.lastBannerIconKey.split(":");
      const id = rest.join(":");
      const graphic = this.resolveBannerIconGraphic(
        kind as BannerState["iconKind"],
        id.length > 0 ? id : undefined,
      );
      if (graphic) {
        this.bannerIconActor.graphics.use(graphic);
      }
    }
  }

  sync(
    sim: GungeonSimulation,
    gamepadConnected: boolean,
    dtSec = 0,
    hegemonyCredits?: number,
  ): void {
    if (hegemonyCredits !== undefined) {
      this.breachHegemonyCredits = Math.max(0, Math.floor(hegemonyCredits));
    }

    if (sim.phase === "select") {
      if (this.hudVisible) {
        this.setVisible(false);
      }
      // Breach header already displays Hegemony credits; keep standalone HUD gem hidden
      this.setHegemonyBadgeDisplay(false, this.breachHegemonyCredits, ROW1_Y);
      return;
    }

    if (!this.hudVisible) {
      return;
    }

    // Hide corner minimap while Full Map overlay is open so two maps never stack
    const showMinimap = sim.phase !== "map";
    if (showMinimap !== this.minimapVisible) {
      this.minimapVisible = showMinimap;
      this.minimapActor.graphics.isVisible = showMinimap;
    }

    const hasAliveBoss = this.syncBossBar(sim, dtSec);
    this.syncTopLeft(sim, hasAliveBoss);
    if (showMinimap) {
      this.syncMinimap(sim, gamepadConnected);
    }
    this.syncBottomLeft(sim, gamepadConnected);
    this.syncBottomRight(sim);
    this.syncBanner(sim);
  }

  dispose(): void {
    this.releaseBossCanvases();
    this.releaseBannerCanvas();
    this.releaseHegemonyCanvas();
    detachNonLabelGraphics(this.nonLabelGraphicActors);
    this.minimapState.rooms = [];
    this.lastMinimapRooms = null;
    this.lastPassivesSnapshot.length = 0;
    this.allStaticActors.length = 0;
    this.nonLabelGraphicActors.length = 0;
    this.heartActors.length = 0;
    this.heartKinds.length = 0;
    this.armorActors.length = 0;
    this.blankActors.length = 0;
    this.passiveActors.length = 0;
    this.passiveGraphicKeys.length = 0;
  }

  private ensureHegemonyCanvas(): void {
    if (this.hegemonyCountCanvas === null) {
      this.hegemonyCountCanvas = createCrispCanvas({
        width: HEGEMONY_BADGE_W,
        height: HEGEMONY_BADGE_H,
        cache: true,
        draw: (ctx) => {
          drawHegemonyBadgeCanvas(ctx, this.hegemonyBadgeState);
        },
      });
      this.hegemonyCountActor.graphics.use(this.hegemonyCountCanvas);
    }
  }

  private releaseHegemonyCanvas(): void {
    if (this.hegemonyCountCanvas !== null) {
      this.hegemonyCountActor.graphics.remove("default");
      this.hegemonyCountCanvas = null;
    }
    this.lastHegemonyCredits = -1;
  }

  private setHegemonyBadgeDisplay(visible: boolean, credits: number, y: number): void {
    if (visible !== this.lastHegemonyVisible) {
      this.lastHegemonyVisible = visible;
      if (visible) {
        this.ensureHegemonyCanvas();
      } else {
        this.releaseHegemonyCanvas();
      }
      this.hegemonyIconActor.graphics.isVisible = visible;
      this.hegemonyCountActor.graphics.isVisible = visible;
    }
    if (!visible) {
      return;
    }
    if (y !== this.lastHegemonyY) {
      this.lastHegemonyY = y;
      this.hegemonyIconActor.pos.y = y;
      this.hegemonyCountActor.pos.y = y;
    }
    if (credits !== this.lastHegemonyCredits) {
      this.lastHegemonyCredits = credits;
      this.hegemonyBadgeState.credits = credits;
      this.hegemonyCountCanvas?.flagDirty();
    }
  }

  private ensureBossCanvases(): void {
    if (this.bossNameCanvas === null) {
      this.bossNameCanvas = createCrispCanvas({
        width: BOSS_NAME_W,
        height: BOSS_NAME_H,
        cache: true,
        draw: (ctx) => {
          drawBossNameCanvas(ctx, this.bossNameState);
        },
      });
      this.bossNameActor.graphics.use(this.bossNameCanvas);
    }
    if (this.bossFrameCanvas === null) {
      this.bossFrameCanvas = createBossBarFrameCanvas();
      this.bossFrameActor.graphics.use(this.bossFrameCanvas);
    }
  }

  private releaseBossCanvases(): void {
    if (this.bossNameCanvas !== null) {
      this.bossNameActor.graphics.remove("default");
      this.bossNameCanvas = null;
    }
    if (this.bossFrameCanvas !== null) {
      this.bossFrameActor.graphics.remove("default");
      this.bossFrameCanvas = null;
    }
    this.lastBossTitleKind = null;
    this.lastBossTitleCount = -1;
    this.lastBossTitleEnraged = null;
    this.lastBossHeartExposed = null;
  }

  private ensureBannerCanvas(): void {
    if (this.bannerCanvas === null) {
      this.bannerCanvas = createCrispCanvas({
        width: BANNER_W,
        height: BANNER_H,
        cache: true,
        draw: (ctx) => {
          drawBannerCanvas(ctx, this.bannerState);
        },
      });
      this.bannerBgActor.graphics.use(this.bannerCanvas);
    }
  }

  private releaseBannerCanvas(): void {
    if (this.bannerCanvas !== null) {
      this.bannerBgActor.graphics.remove("default");
      this.bannerCanvas = null;
    }
    this.lastBannerAccentHex = "";
    this.lastBannerMode = null;
  }

  private resolveBannerIconGraphic(
    kind: BannerState["iconKind"],
    iconId: string | undefined,
  ): Graphic | null {
    if (kind === "gun" && iconId && isValidGunId(iconId)) {
      return this.atlas.getGunGraphic(iconId);
    }
    if (kind === "passive" && iconId && isValidPassiveId(iconId)) {
      return this.atlas.getPassiveItemGraphic(iconId);
    }
    if (kind === "active" && iconId && isValidActiveItemId(iconId)) {
      return this.atlas.getActiveItemGraphic(iconId);
    }
    if (kind === "synergy") {
      return this.atlas.getPickupGraphic("synergy-arrow");
    }
    return null;
  }

  private syncTopLeft(sim: GungeonSimulation, hasAliveBoss: boolean): void {
    const p = sim.player;
    const maxContainers = Math.min(MAX_HEART_SLOTS, Math.max(1, Math.ceil(p.maxHalfHearts / 2)));
    const clampedArmor = Math.min(MAX_ARMOR_SLOTS, Math.max(0, Math.floor(p.armor)));
    const clampedBlanks = Math.max(0, Math.floor(p.blanks));
    const row3Tucked = clampedBlanks === 0;
    const row3Y = row3Tucked ? ROW3_TUCKED_Y : ROW3_NORMAL_Y;

    if (
      p.halfHearts !== this.lastHalfHearts ||
      maxContainers !== this.lastMaxContainers ||
      clampedArmor !== this.lastArmor ||
      clampedBlanks !== this.lastBlanks
    ) {
      this.lastHalfHearts = p.halfHearts;
      this.lastMaxContainers = maxContainers;
      this.lastArmor = clampedArmor;
      this.lastBlanks = clampedBlanks;

      for (let i = 0; i < MAX_HEART_SLOTS; i += 1) {
        const actor = this.heartActors[i];
        if (!actor) continue;
        if (i >= maxContainers) {
          actor.graphics.isVisible = false;
          continue;
        }
        const remaining = p.halfHearts - i * 2;
        const kind: HeartPickupKey =
          remaining >= 2 ? "heart-full" : remaining === 1 ? "heart-half" : "heart-empty";
        if (this.heartKinds[i] !== kind) {
          this.heartKinds[i] = kind;
          actor.graphics.use(this.atlas.getPickupGraphic(kind));
        }
        actor.graphics.isVisible = true;
      }

      const armorStartX = SAFE_X + 14 + maxContainers * 28 + 6;
      for (let i = 0; i < MAX_ARMOR_SLOTS; i += 1) {
        const actor = this.armorActors[i];
        if (!actor) continue;
        if (i < clampedArmor) {
          actor.pos.x = armorStartX + i * 26;
          actor.graphics.isVisible = true;
        } else {
          actor.graphics.isVisible = false;
        }
      }

      const shownBlanks = Math.min(MAX_BLANK_SLOTS, clampedBlanks);
      for (let i = 0; i < MAX_BLANK_SLOTS; i += 1) {
        const actor = this.blankActors[i];
        if (!actor) continue;
        actor.graphics.isVisible = i < shownBlanks;
      }

      if (clampedBlanks > MAX_BLANK_SLOTS) {
        this.blankOverflowLabel.text = `+${String(clampedBlanks - MAX_BLANK_SLOTS)}`;
        this.blankOverflowLabel.graphics.isVisible = true;
      } else {
        this.blankOverflowLabel.graphics.isVisible = false;
      }
    }

    // Tuck Row 3 cleanly upward to y = 50 when Blanks === 0 (EtG ref-10!)
    if (row3Tucked !== this.lastRow3Tucked) {
      this.lastRow3Tucked = row3Tucked;
      this.keyIconActor.pos.y = row3Y;
      this.casingIconActor.pos.y = row3Y;
      this.curseIconActor.pos.y = row3Y;
      this.topLeftCountsActor.pos.y = row3Y;
    }

    const keys = Math.max(0, Math.floor(p.keys));
    const casings = Math.max(0, Math.floor(p.casings));
    const safeCurse = Math.max(0, Number.isFinite(p.curse) ? p.curse : 0);
    const curseTenths = Math.round(safeCurse * 10);

    if (
      keys !== this.lastKeys ||
      casings !== this.lastCasings ||
      curseTenths !== this.lastCurseTenths
    ) {
      this.lastKeys = keys;
      this.lastCasings = casings;
      this.lastCurseTenths = curseTenths;

      const curseIconOffsetX = computeCurseOffsetX(casings);
      const showCurse = curseTenths > 0;
      this.curseIconActor.pos.x = SAFE_X + curseIconOffsetX;
      this.curseIconActor.graphics.isVisible = showCurse;

      this.topLeftCountsState.keys = keys;
      this.topLeftCountsState.casings = casings;
      this.topLeftCountsState.curse = curseTenths / 10;
      // Canvas left edge is SAFE_X + 26; place curse text 14px right of curseIconActor center
      this.topLeftCountsState.curseTextX = curseIconOffsetX - 26 + 14;
      this.topLeftCountsCanvas.flagDirty();
    }

    // Show compact Hegemony Credit gem in dungeon ONLY post-Boss when no boss is alive and credits were earned
    const room = sim.getCurrentRoom();
    const showPostBossHegemony =
      room.kind === "boss" &&
      !hasAliveBoss &&
      !room.locked &&
      sim.hegemonyEarned > 0 &&
      (room.elevatorOpen || (room.cleared && sim.bossesSlain > 0));
    this.setHegemonyBadgeDisplay(showPostBossHegemony, this.breachHegemonyCredits, row3Y + 28);
  }

  private syncMinimap(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const rooms = sim.floor.rooms;
    let roomFlagsLo = 0;
    let roomFlagsHi = 0;
    for (let i = 0; i < rooms.length; i += 1) {
      const r = rooms[i];
      if (!r) continue;
      const secretBits = r.secretWall
        ? (r.secretWall.revealed ? 16 : 0) | (r.secretWall.opened ? 32 : 0)
        : 0;
      let chestChanged = false;
      for (let cIdx = 0; cIdx < r.chests.length; cIdx += 1) {
        const ch = r.chests[cIdx];
        if (ch && (ch.opened || ch.broken)) {
          chestChanged = true;
          break;
        }
      }
      let shrineUsed = false;
      for (let sIdx = 0; sIdx < r.shrines.length; sIdx += 1) {
        const sh = r.shrines[sIdx];
        if (sh && sh.used) {
          shrineUsed = true;
          break;
        }
      }
      const extraBits = (chestChanged ? 64 : 0) | (shrineUsed ? 128 : 0);
      const flags =
        (r.visited ? 1 : 0) |
        (r.cleared ? 2 : 0) |
        (r.locked ? 4 : 0) |
        (r.elevatorOpen ? 8 : 0) |
        secretBits |
        extraBits;
      if (i < 4) {
        roomFlagsLo |= flags << (i * 8);
      } else {
        roomFlagsHi = Math.imul(roomFlagsHi ^ (flags + i * 37), 16777619) >>> 0;
      }
    }

    if (
      sim.floor.chamber !== this.lastMinimapChamber ||
      sim.currentRoomId !== this.lastMinimapRoomId ||
      rooms !== this.lastMinimapRooms ||
      roomFlagsLo !== this.lastMinimapFlagsLo ||
      roomFlagsHi !== this.lastMinimapFlagsHi ||
      gamepadConnected !== this.lastMinimapGamepad
    ) {
      this.lastMinimapChamber = sim.floor.chamber;
      this.lastMinimapRoomId = sim.currentRoomId;
      this.lastMinimapRooms = rooms;
      this.lastMinimapFlagsLo = roomFlagsLo;
      this.lastMinimapFlagsHi = roomFlagsHi;
      this.lastMinimapGamepad = gamepadConnected;
      this.minimapState.chamber = sim.floor.chamber;
      this.minimapState.currentRoomId = sim.currentRoomId;
      this.minimapState.rooms = rooms;
      this.minimapState.gamepadConnected = gamepadConnected;
      this.minimapCanvas.flagDirty();
    }
  }

  private syncBottomLeft(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const p = sim.player;
    const activeSlot = sim.getActiveItemSlot();
    const activeItemId: ActiveItemId | null = activeSlot ? activeSlot.itemId : null;
    const activeChargeRatio =
      activeSlot === null
        ? 0
        : activeSlot.singleUse || activeSlot.chargeMax <= 0
          ? 1
          : Math.max(0, Math.min(1, activeSlot.chargeCurrent / activeSlot.chargeMax));
    const activeReady = activeSlot !== null && activeChargeRatio >= 0.999;

    let liveActiveSlots = 0;
    let liveActiveDisplayIdx = 0;
    for (let i = 0; i < p.activeItems.length; i += 1) {
      const slot = p.activeItems[i];
      if (slot && !slot.consumed) {
        if (i === p.activeItemIndex) {
          liveActiveDisplayIdx = liveActiveSlots;
        }
        liveActiveSlots += 1;
      }
    }

    const rageActive = p.rageSec > 0 || p.tableRageSec > 0;
    const leadSkinActive = p.leadSkinSec > 0;
    const doubleVisionActive = p.doubleVisionSec > 0;
    const tableSightActive = p.tableSightSec > 0;
    const chaffStealReady = p.chaffStealReady;
    const passives = p.passives;
    const passiveSynergyMask = computePassiveSynergyMask(passives, p.activeSynergies);

    let passivesChanged =
      !this.lastPassivesSynced || passives.length !== this.lastPassivesSnapshot.length;
    if (!passivesChanged) {
      for (let i = 0; i < passives.length; i += 1) {
        if (passives[i] !== this.lastPassivesSnapshot[i]) {
          passivesChanged = true;
          break;
        }
      }
    }

    if (passivesChanged) {
      this.lastPassivesSynced = true;
      this.lastPassivesSnapshot.length = passives.length;
      for (let i = 0; i < passives.length; i += 1) {
        const pid = passives[i];
        if (pid !== undefined) {
          this.lastPassivesSnapshot[i] = pid;
        }
      }

      for (let i = 0; i < MAX_PASSIVE_SLOTS; i += 1) {
        const actor = this.passiveActors[i];
        if (!actor) continue;
        const pid = passives[i] ?? null;
        if (pid === null) {
          actor.graphics.isVisible = false;
          this.passiveGraphicKeys[i] = null;
        } else {
          if (this.passiveGraphicKeys[i] !== pid) {
            this.passiveGraphicKeys[i] = pid;
            actor.graphics.use(this.atlas.getPassiveItemGraphic(pid));
          }
          actor.graphics.isVisible = true;
        }
      }
    }

    if (activeItemId !== this.lastActiveItemId) {
      this.lastActiveItemId = activeItemId;
      if (activeItemId !== null) {
        this.activeItemSpriteActor.graphics.use(this.atlas.getActiveItemGraphic(activeItemId));
        this.activeItemSpriteActor.graphics.isVisible = true;
      } else {
        this.activeItemSpriteActor.graphics.isVisible = false;
      }
    }

    const wipeRatio = activeSlot === null ? 0 : Math.max(0, Math.min(1, 1 - activeChargeRatio));
    const wipeBucket = Math.round(wipeRatio * ACTIVE_WIPE_H);
    if (wipeBucket !== this.lastActiveWipeBucket) {
      this.lastActiveWipeBucket = wipeBucket;
      if (activeSlot === null || wipeBucket <= 0) {
        this.activeItemWipeActor.graphics.isVisible = false;
      } else {
        this.activeItemWipeActor.graphics.isVisible = true;
        this.activeItemWipeActor.scale.setTo(1, wipeBucket / ACTIVE_WIPE_H);
      }
    }

    if (
      passivesChanged ||
      passiveSynergyMask !== this.lastPassiveSynergyMask ||
      activeItemId !== this.bottomLeftState.activeItemId ||
      activeReady !== this.lastActiveReady ||
      liveActiveSlots !== this.lastActiveSlotCount ||
      liveActiveDisplayIdx !== this.lastActiveSlotIndex ||
      p.junkCount !== this.lastJunkCount ||
      rageActive !== this.lastRageActive ||
      leadSkinActive !== this.lastLeadSkinActive ||
      doubleVisionActive !== this.lastDoubleVisionActive ||
      tableSightActive !== this.lastTableSightActive ||
      chaffStealReady !== this.lastChaffStealReady ||
      gamepadConnected !== this.lastBottomLeftGamepad
    ) {
      this.lastPassiveSynergyMask = passiveSynergyMask;
      this.lastActiveReady = activeReady;
      this.lastActiveSlotCount = liveActiveSlots;
      this.lastActiveSlotIndex = liveActiveDisplayIdx;
      this.lastJunkCount = p.junkCount;
      this.lastRageActive = rageActive;
      this.lastLeadSkinActive = leadSkinActive;
      this.lastDoubleVisionActive = doubleVisionActive;
      this.lastTableSightActive = tableSightActive;
      this.lastChaffStealReady = chaffStealReady;
      this.lastBottomLeftGamepad = gamepadConnected;

      this.bottomLeftState.activeItemId = activeItemId;
      this.bottomLeftState.activeReady = activeReady;
      this.bottomLeftState.activeSlotCount = liveActiveSlots;
      this.bottomLeftState.activeSlotIndex = liveActiveDisplayIdx;
      this.bottomLeftState.passiveCount = passives.length;
      this.bottomLeftState.passiveSynergyMask = passiveSynergyMask;
      this.bottomLeftState.junkCount = p.junkCount;
      this.bottomLeftState.rageActive = rageActive;
      this.bottomLeftState.leadSkinActive = leadSkinActive;
      this.bottomLeftState.doubleVisionActive = doubleVisionActive;
      this.bottomLeftState.tableSightActive = tableSightActive;
      this.bottomLeftState.chaffStealReady = chaffStealReady;
      this.bottomLeftState.gamepadConnected = gamepadConnected;
      this.bottomLeftCanvas.flagDirty();
    }
  }

  private syncBottomRight(sim: GungeonSimulation): void {
    const p = sim.player;
    const slot = sim.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    const flooredReserve = gunDef.infiniteReserve ? -1 : Math.floor(slot.reserve);
    const showSwapRibbon = sim.lastWeaponSwapSec > 0;
    const hasSynergy = isGunInActiveSynergy(slot.gunId, p.activeSynergies);

    let chargeMode: ChargeMode = "none";
    let chargeRatio = 0;
    if (gunDef.chargeSec !== undefined && gunDef.chargeSec > 0 && p.chargeSec > 0) {
      chargeMode = "weapon";
      chargeRatio = Math.max(0, Math.min(1, p.chargeSec / gunDef.chargeSec));
    } else if (p.emptyThrowChargeSec > 0) {
      chargeMode = "throw";
      chargeRatio = Math.max(0, Math.min(1, p.emptyThrowChargeSec / EMPTY_THROW_CHARGE_SEC));
    }
    const chargeFull = chargeMode !== "none" && chargeRatio >= 0.98;
    const chargeBucket = chargeMode === "none" ? 0 : Math.round(chargeRatio * 20);
    const meleeFullHearts = p.halfHearts >= p.maxHalfHearts;

    // 1. Tall Screen-Edge Gun-Typed Ammo Gauge (ref-09!)
    if (
      slot.gunId !== this.lastGaugeGunId ||
      slot.clip !== this.lastGaugeClip ||
      gunDef.clipSize !== this.lastGaugeClipSize ||
      chargeMode !== this.lastGaugeChargeMode ||
      chargeBucket !== this.lastGaugeChargeBucket ||
      meleeFullHearts !== this.lastGaugeMeleeFullHearts
    ) {
      this.lastGaugeGunId = slot.gunId;
      this.lastGaugeClip = slot.clip;
      this.lastGaugeClipSize = gunDef.clipSize;
      this.lastGaugeChargeMode = chargeMode;
      this.lastGaugeChargeBucket = chargeBucket;
      this.lastGaugeMeleeFullHearts = meleeFullHearts;

      this.ammoGaugeState.gunId = slot.gunId;
      this.ammoGaugeState.clip = slot.clip;
      this.ammoGaugeState.clipSize = gunDef.clipSize;
      this.ammoGaugeState.ammoBarStyle = gunDef.ammoBarStyle;
      this.ammoGaugeState.fireMode = gunDef.fireMode;
      this.ammoGaugeState.beamColorHex = gunDef.beamColorHex ?? "";
      this.ammoGaugeState.chargeMode = chargeMode;
      this.ammoGaugeState.chargeRatio = chargeBucket / 20;
      this.ammoGaugeState.meleeFullHearts = meleeFullHearts;
      this.ammoGaugeCanvas.flagDirty();
    }

    // 2. Chamfered Gun Showcase Card + Synergy Badge + Ammo Readout
    if (
      slot.gunId !== this.lastBrGunId ||
      slot.clip !== this.lastBrClip ||
      gunDef.clipSize !== this.lastBrClipSize ||
      flooredReserve !== this.lastBrReserve ||
      gunDef.infiniteReserve !== this.lastBrInfiniteReserve ||
      p.isReloading !== this.lastBrIsReloading ||
      p.activeWeaponIndex !== this.lastBrWeaponIndex ||
      p.weapons.length !== this.lastBrWeaponCount ||
      showSwapRibbon !== this.lastBrSwapRibbon ||
      hasSynergy !== this.lastBrHasSynergy ||
      chargeMode !== this.lastBrChargeMode ||
      chargeFull !== this.lastBrChargeFull
    ) {
      this.lastBrGunId = slot.gunId;
      this.lastBrClip = slot.clip;
      this.lastBrClipSize = gunDef.clipSize;
      this.lastBrReserve = flooredReserve;
      this.lastBrInfiniteReserve = gunDef.infiniteReserve;
      this.lastBrIsReloading = p.isReloading;
      this.lastBrWeaponIndex = p.activeWeaponIndex;
      this.lastBrWeaponCount = p.weapons.length;
      this.lastBrSwapRibbon = showSwapRibbon;
      this.lastBrHasSynergy = hasSynergy;
      this.lastBrChargeMode = chargeMode;
      this.lastBrChargeFull = chargeFull;

      this.bottomRightState.gunId = slot.gunId;
      this.bottomRightState.gunName = gunDef.name;
      this.bottomRightState.clip = slot.clip;
      this.bottomRightState.clipSize = gunDef.clipSize;
      this.bottomRightState.reserve = slot.reserve;
      this.bottomRightState.infiniteReserve = gunDef.infiniteReserve;
      this.bottomRightState.isReloading = p.isReloading;
      this.bottomRightState.weaponIndex = p.activeWeaponIndex;
      this.bottomRightState.weaponCount = p.weapons.length;
      this.bottomRightState.showSwapRibbon = showSwapRibbon;
      this.bottomRightState.hasSynergy = hasSynergy;
      this.bottomRightState.chargeMode = chargeMode;
      this.bottomRightState.chargeRatio = chargeRatio;
      this.bottomRightCanvas.flagDirty();
      this.gunSynergyBadgeActor.graphics.isVisible = hasSynergy;
    }

    if (slot.gunId !== this.lastGunSpriteId) {
      this.lastGunSpriteId = slot.gunId;
      this.gunSpriteActor.graphics.use(this.atlas.getGunGraphic(slot.gunId));
    }

    // 3. Reload / Charge / Empty-Gun Throw Bar (zero-churn fixed-width scaled Rectangle)
    const showReload = p.isReloading && p.reloadDurationSec > 0;
    const showCharge = !showReload && chargeMode !== "none";
    const showBar = showReload || showCharge;

    if (showBar !== this.lastReloadVisible) {
      this.lastReloadVisible = showBar;
      this.reloadTrackActor.graphics.isVisible = showBar;
      this.reloadFillActor.graphics.isVisible = showBar;
      if (!showBar) {
        this.lastReloadBucket = -1;
      }
    }
    if (showBar) {
      const barRatio = showReload
        ? Math.max(0.02, Math.min(1, p.reloadElapsedSec / p.reloadDurationSec))
        : Math.max(0.02, Math.min(1, chargeRatio));
      const bucket = Math.round(barRatio * RELOAD_BAR_W);
      if (bucket !== this.lastReloadBucket) {
        this.lastReloadBucket = bucket;
        this.reloadFillActor.scale.setTo(bucket / RELOAD_BAR_W, 1);
      }

      const colorTier = showReload ? 0 : chargeMode === "throw" ? 2 : chargeFull ? 1 : 0;
      if (colorTier !== this.lastReloadColorTier) {
        this.lastReloadColorTier = colorTier;
        this.reloadFillRect.color =
          colorTier === 2
            ? COLOR_THROW_FILL
            : colorTier === 1
              ? COLOR_CHARGE_FULL_FILL
              : COLOR_RELOAD_FILL;
      }
    }
  }

  private syncBossBar(sim: GungeonSimulation, dtSec: number): boolean {
    // Hide Boss HP bar & Boss Name completely during boss-intro so nothing bleeds behind the comic Title Card
    const canShowPhase = sim.phase === "playing";
    const needBossScan = canShowPhase || sim.getCurrentRoom().kind === "boss";
    let totalHp = 0;
    let totalMaxHp = 0;
    let aliveCount = 0;
    let anyEnraged = false;
    let anyHeartExposed = false;
    let firstBossKind: BossKind | null = null;

    if (needBossScan) {
      const enemies = sim.enemies;
      for (let i = 0; i < enemies.length; i += 1) {
        const enemy = enemies[i];
        if (enemy && enemy.alive && enemy.isBoss) {
          totalHp += Math.max(0, enemy.hp);
          totalMaxHp += Math.max(1, enemy.maxHp);
          aliveCount += 1;
          if (enemy.enraged) {
            anyEnraged = true;
          }
          if (enemy.heartExposedSec > 0) {
            anyHeartExposed = true;
          }
          if (firstBossKind === null) {
            firstBossKind = enemy.kind as BossKind;
          }
        }
      }
    }

    const hasAliveBoss = aliveCount > 0;
    const showBoss = canShowPhase && hasAliveBoss && totalMaxHp > 0;
    if (showBoss !== this.lastBossVisible) {
      this.lastBossVisible = showBoss;
      if (showBoss) {
        this.ensureBossCanvases();
        const initRatio = Math.max(0, Math.min(1, totalHp / totalMaxHp));
        this.lastBossLagRatio = initRatio;
      } else {
        this.releaseBossCanvases();
        this.lastBossBarBucket = -1;
        this.lastBossLagBucket = -1;
        this.lastBossLagRatio = 1;
        this.lastBossColorTier = -1;
      }
      this.bossNameActor.graphics.isVisible = showBoss;
      this.bossFrameActor.graphics.isVisible = showBoss;
      this.bossLagActor.graphics.isVisible = showBoss;
      this.bossFillActor.graphics.isVisible = showBoss;
    }

    if (!showBoss || firstBossKind === null) {
      return hasAliveBoss;
    }

    let bossNameDirty = false;
    if (
      firstBossKind !== this.lastBossTitleKind ||
      aliveCount !== this.lastBossTitleCount ||
      anyEnraged !== this.lastBossTitleEnraged ||
      anyHeartExposed !== this.lastBossHeartExposed
    ) {
      this.lastBossTitleKind = firstBossKind;
      this.lastBossTitleCount = aliveCount;
      this.lastBossTitleEnraged = anyEnraged;
      this.lastBossHeartExposed = anyHeartExposed;
      const bossDef = BOSSES[firstBossKind];
      const isTriggerTwins =
        (firstBossKind === "trigger-smiley" || firstBossKind === "trigger-shades") &&
        aliveCount >= 2;
      if (isTriggerTwins) {
        this.bossNameState.text = "TRIGGER TWINS · DOUBLE TAP";
      } else if (firstBossKind === "kill-pillar" && aliveCount >= 2) {
        this.bossNameState.text = `KILL PILLARS · ${String(aliveCount)} REMAINING`;
      } else if (firstBossKind === "high-dragun" && anyHeartExposed) {
        this.bossNameState.text = "HIGH DRAGUN · HEART EXPOSED!";
      } else if (anyEnraged) {
        this.bossNameState.text = `${bossDef.name} · ENRAGED`;
      } else {
        this.bossNameState.text = `${bossDef.name} · ${bossDef.subtitle}`;
      }
      this.bossNameState.enraged = anyEnraged;
      this.bossNameState.heartExposed = anyHeartExposed;
      bossNameDirty = true;
    }

    const ratio = Math.max(0, Math.min(1, totalHp / totalMaxHp));
    if (ratio > this.lastBossLagRatio) {
      this.lastBossLagRatio = ratio;
    } else if (dtSec > 0 && this.lastBossLagRatio > ratio) {
      this.lastBossLagRatio = Math.max(
        ratio,
        this.lastBossLagRatio - dtSec * BOSS_LAG_DECAY_PER_SEC,
      );
    }

    const lagBucket = Math.round(this.lastBossLagRatio * BOSS_BAR_FILL_W);
    if (lagBucket !== this.lastBossLagBucket) {
      this.lastBossLagBucket = lagBucket;
      if (lagBucket <= 0) {
        this.bossLagActor.graphics.isVisible = false;
      } else {
        this.bossLagActor.graphics.isVisible = true;
        this.bossLagActor.scale.setTo(lagBucket / BOSS_BAR_FILL_W, 1);
      }
    }

    const bucket = Math.round(ratio * BOSS_BAR_FILL_W);
    if (bucket !== this.lastBossBarBucket) {
      this.lastBossBarBucket = bucket;
      if (bucket <= 0) {
        this.bossFillActor.graphics.isVisible = false;
      } else {
        this.bossFillActor.graphics.isVisible = true;
        this.bossFillActor.scale.setTo(bucket / BOSS_BAR_FILL_W, 1);
      }
    }

    const colorTier = anyHeartExposed ? 2 : anyEnraged ? 1 : 0;
    if (colorTier !== this.lastBossColorTier) {
      this.lastBossColorTier = colorTier;
      this.bossFillRect.color =
        colorTier === 2
          ? COLOR_BOSS_HEART_FILL
          : colorTier === 1
            ? COLOR_BOSS_RAGE_FILL
            : COLOR_BOSS_FILL;
      this.bossNameState.enraged = colorTier === 1;
      this.bossNameState.heartExposed = colorTier === 2;
      bossNameDirty = true;
    }

    if (bossNameDirty) {
      this.bossNameCanvas?.flagDirty();
    }
    return hasAliveBoss;
  }

  private syncBanner(sim: GungeonSimulation): void {
    const banner = sim.banner;
    const show = banner !== null && banner.remainingSec > 0 && sim.phase === "playing";

    if (show !== this.lastBannerVisible) {
      this.lastBannerVisible = show;
      if (show) {
        this.ensureBannerCanvas();
      } else {
        this.releaseBannerCanvas();
        this.lastBannerOpacityBucket = -1;
        this.lastBannerIconKey = "";
      }
      this.bannerBgActor.graphics.isVisible = show;
      this.bannerTitleLabel.graphics.isVisible = show;
      this.bannerSubLabel.graphics.isVisible = show;
      if (!show) {
        this.bannerIconActor.graphics.isVisible = false;
      }
    }

    if (!show) {
      return;
    }

    const mode = resolveBannerMode(banner);
    const iconKey =
      mode !== "chamber" && banner.iconKind ? `${banner.iconKind}:${banner.iconId ?? ""}` : "";
    let canvasDirty = false;

    if (iconKey !== this.lastBannerIconKey) {
      this.lastBannerIconKey = iconKey;
      const iconGraphic =
        mode !== "chamber" ? this.resolveBannerIconGraphic(banner.iconKind, banner.iconId) : null;
      const hasIcon = iconGraphic !== null;
      if (iconGraphic !== null) {
        this.bannerIconActor.graphics.use(iconGraphic);
        const iconScale = banner.iconKind === "gun" ? 1.5 : 1.75;
        this.bannerIconActor.scale.setTo(iconScale, iconScale);
        this.bannerIconActor.graphics.isVisible = true;
      } else {
        this.bannerIconActor.graphics.isVisible = false;
      }

      const textShiftX = hasIcon ? BANNER_TEXT_OFFSET_WITH_ICON_X : 0;
      this.bannerTitleLabel.pos.x = textShiftX;
      this.bannerSubLabel.pos.x = textShiftX;

      if (this.bannerState.hasIcon !== hasIcon) {
        this.bannerState.hasIcon = hasIcon;
        canvasDirty = true;
      }
    }

    if (mode !== this.lastBannerMode) {
      this.lastBannerMode = mode;
      this.bannerState.mode = mode;
      this.bannerTitleLabel.pos.y = mode === "chamber" ? -14 : -13;
      this.bannerSubLabel.pos.y = mode === "chamber" ? 16 : 15;
      canvasDirty = true;
    }

    if (banner.title !== this.lastBannerTitle) {
      this.lastBannerTitle = banner.title;
      this.bannerTitleLabel.text = banner.title.toUpperCase();
    }

    const resolvedSub = resolveBannerSubtitle(banner);
    if (resolvedSub !== this.lastBannerSubtitle) {
      this.lastBannerSubtitle = resolvedSub;
      this.bannerSubLabel.text = resolvedSub;
    }

    if (banner.accentHex !== this.lastBannerAccentHex) {
      this.lastBannerAccentHex = banner.accentHex;
      const accent = getCachedColor(banner.accentHex);
      this.bannerState.accentHex = banner.accentHex;
      this.bannerTitleLabel.font.color = accent;
      canvasDirty = true;
    }

    if (canvasDirty) {
      this.bannerCanvas?.flagDirty();
    }

    // Smooth fade-in on Chamber Entry + smooth fade-out at end
    const elapsedSec = Math.max(0, banner.durationSec - banner.remainingSec);
    const fadeInWindow = mode === "chamber" ? 0.25 : 0.12;
    const fadeOutWindow = mode === "chamber" ? 0.45 : 0.35;
    const fadeIn = fadeInWindow > 0 ? Math.min(1, elapsedSec / fadeInWindow) : 1;
    const fadeOut =
      banner.remainingSec < fadeOutWindow ? Math.max(0.05, banner.remainingSec / fadeOutWindow) : 1;
    const opacity = Math.max(0.05, Math.min(fadeIn, fadeOut));
    const opacityBucket = Math.round(opacity * 20);
    if (opacityBucket !== this.lastBannerOpacityBucket) {
      this.lastBannerOpacityBucket = opacityBucket;
      const clamped = opacityBucket / 20;
      this.bannerBgActor.graphics.opacity = clamped;
      this.bannerIconActor.graphics.opacity = clamped;
      this.bannerTitleLabel.graphics.opacity = clamped;
      this.bannerSubLabel.graphics.opacity = clamped;
    }
  }
}
