import {
  Actor,
  CollisionType,
  Color,
  CoordPlane,
  Rectangle,
  vec,
  type Canvas,
  type Graphic,
  type Scene,
} from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas } from "../../shared/ui.ts";
import { drawXboxGlyph, measureXboxGlyphWidth, type XboxGlyphId } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import { BREACH_CHAR_SPOTS, BREACH_KEEP_DOOR_POS, BREACH_UNLOCK_STAND_POS } from "./breach.ts";
import { ACTIVE_ITEMS, BOSSES, CHEST_RARITY_COLORS, GUNS, PASSIVES, SYNERGIES } from "./catalog.ts";
import { EMPTY_THROW_CHARGE_SEC, TILE_SIZE } from "./constants.ts";
import {
  drawPixelFrame,
  drawPixelPriceTag,
  drawPixelSpeechBubble,
  drawPixelText,
  measurePixelText,
} from "./pixelFont.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  BannerState,
  BossKind,
  ChamberNumber,
  GunAmmoBarStyle,
  GunFireMode,
  GunId,
  GungeoneerId,
  InteractPrompt,
  PassiveId,
  RoomData,
  RoomShape,
  SynergyId,
  WalkableBreachState,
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

const TOP_LEFT_COUNTS_W = 256;
const TOP_LEFT_COUNTS_H = 30;
const BLANK_OVERFLOW_W = 56;
const BLANK_OVERFLOW_H = 24;
const HEGEMONY_BADGE_W = 112;
const HEGEMONY_BADGE_H = 26;

const MINIMAP_W = 156;
const MINIMAP_H = 128;

// Bottom-center ornate Boss Health Bar (sits cleanly in lower dark margin below south Boss Door)
const BOSS_BAR_FRAME_W = 560;
const BOSS_BAR_FRAME_H = 26;
const BOSS_BAR_FILL_W = 544;
const BOSS_BAR_FILL_H = 12;
const BOSS_BAR_Y_OFFSET = 38;
const BOSS_NAME_W = 620;
const BOSS_NAME_H = 28;
const BOSS_NAME_Y_OFFSET = 68;
const BOSS_LAG_DECAY_PER_SEC = 0.55;

// Bottom-left stepped pixel Active Item slot + Passive strip
const ACTIVE_BOX_W = 110;
const ACTIVE_BOX_H = 66;
const ACTIVE_WIPE_W = 100;
const ACTIVE_WIPE_H = 56;
const PASSIVE_SLOT_SIZE = 32;
const PASSIVE_SLOT_GAP = 5;
const BOTTOM_LEFT_STRIP_W = 412;
const BOTTOM_LEFT_STRIP_H = 96;

// Bottom-right stepped pixel Gun Showcase card + stacked inventory tabs (left of tall edge ammo gauge)
const AMMO_GAUGE_W = 28;
const AMMO_GAUGE_TOP = 316;
const AMMO_GAUGE_H = 384; // Active bracket span: y = 320..694 (matches EtG ref-09!)
const BOTTOM_RIGHT_W = 212;
const BOTTOM_RIGHT_H = 152;
const GUN_CARD_W = 114;
const GUN_CARD_H = 62;
const GUN_CARD_LOCAL_X = BOTTOM_RIGHT_W - GUN_CARD_W - 26;
const GUN_CARD_LOCAL_Y = BOTTOM_RIGHT_H - GUN_CARD_H - 4;
const RELOAD_BAR_W = 98;
const RELOAD_BAR_H = 5;

const BANNER_W = 560;
const BANNER_H = 86;
const BANNER_ICON_CENTER_OFFSET_X = -222;
const BANNER_TEXT_OFFSET_WITH_ICON_X = 32;

// World-space unified pixel-art prompts, shop prices & Bello speech bubble
const Z_WORLD_SHOP_PRICES = 11.2;
const Z_WORLD_INTERACT_PROMPT = 36.2;
const Z_WORLD_BELLO_SPEECH = 37.2;

const WORLD_INTERACT_W = 340;
const WORLD_INTERACT_H = 30;
const WORLD_INTERACT_DUNGEON_SCALE = 0.72;
const WORLD_INTERACT_BREACH_SCALE = 0.78;
const WORLD_SHOP_PRICES_W = 580;
const WORLD_SHOP_PRICES_H = 34;
const WORLD_BELLO_SPEECH_W = 380;
const WORLD_BELLO_SPEECH_H = 64;

const BREACH_AMMONOMICON_POS = { x: 775, y: 145 } as const;
const BREACH_CHAR_LABELS: Readonly<Record<GungeoneerId, string>> = {
  marine: "MARINE",
  hunter: "HUNTER",
  convict: "CONVICT",
  pilot: "PILOT",
};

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

const COLOR_BOSS_FILL = Color.fromHex("#D9262E");
const COLOR_BOSS_RAGE_FILL = Color.fromHex("#F97316");
const COLOR_BOSS_HEART_FILL = Color.fromHex("#EC4899");
const COLOR_BOSS_LAG = Color.fromHex("#F5C242");
const COLOR_RELOAD_TRACK = Color.fromHex("#171A24");
const COLOR_RELOAD_FILL = Color.fromHex("#38BDF8");
const COLOR_CHARGE_FULL_FILL = Color.fromHex("#FACC15");
const COLOR_THROW_FILL = Color.fromHex("#FB923C");
const COLOR_ACTIVE_WIPE = Color.fromRGB(6, 7, 12, 0.72);

interface ChunkyHudFrameOptions {
  readonly fill: string;
  readonly border: string;
  readonly innerBevel?: string;
  readonly outerInk?: string;
  readonly outerThickness?: number;
  readonly borderWidth?: number;
  readonly notch?: number;
}

/**
 * Renders an authentic 16-bit chunky pixel-art HUD frame: bold `#0A0810` stepped outer
 * ink outline surrounding a thick 3px-4px integer pixel border with stepped pixel corners
 * (zero thin vector outlines!).
 */
function drawChunkyPixelHudFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: ChunkyHudFrameOptions,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.max(8, Math.round(w));
  const ih = Math.max(8, Math.round(h));
  const outer = Math.max(2, Math.round(opts.outerThickness ?? 2));
  const bw = Math.max(3, Math.round(opts.borderWidth ?? 3));
  const notch = Math.max(2, Math.round(opts.notch ?? 4));
  const ink = opts.outerInk ?? "#0A0810";

  ctx.imageSmoothingEnabled = false;
  // 1. Bold #0A0810 stepped outer ink silhouette wrapping all 4 sides
  drawPixelFrame(ctx, ix, iy, iw, ih, {
    fill: ink,
    border: ink,
    notch: notch + outer,
    borderWidth: outer,
  });

  // 2. Chunky 3px-4px integer pixel border + interior fill
  drawPixelFrame(ctx, ix + outer, iy + outer, iw - outer * 2, ih - outer * 2, {
    fill: opts.fill,
    border: opts.border,
    innerBevel: opts.innerBevel,
    notch,
    borderWidth: bw,
  });
}

function drawPixelSynergyArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  ctx.imageSmoothingEnabled = false;
  // Crisp pixel-art blue upward synergy arrow with dark 1px outline
  ctx.fillStyle = "#09111E";
  ctx.fillRect(ix - 1, iy - 6, 2, 2);
  ctx.fillRect(ix - 3, iy - 4, 6, 2);
  ctx.fillRect(ix - 5, iy - 2, 10, 4);
  ctx.fillRect(ix - 3, iy + 2, 6, 4);

  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(ix - 1, iy - 4, 2, 2);
  ctx.fillRect(ix - 3, iy - 2, 6, 2);
  ctx.fillRect(ix - 1, iy, 2, 4);

  ctx.fillStyle = "#BAE6FD";
  ctx.fillRect(ix - 1, iy - 3, 2, 3);
}

function drawPixelDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  outlineColor?: string,
): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  const r = Math.max(2, Math.round(radius / 2) * 2);
  ctx.imageSmoothingEnabled = false;
  if (outlineColor) {
    const or = r + 2;
    ctx.fillStyle = outlineColor;
    for (let dy = -or; dy <= or; dy += 2) {
      const span = Math.max(2, (or - Math.abs(dy)) * 2 + 2);
      ctx.fillRect(ix - Math.floor(span * 0.5), iy + dy - 1, span, 2);
    }
  }
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 2) {
    const span = Math.max(2, (r - Math.abs(dy)) * 2);
    ctx.fillRect(ix - Math.floor(span * 0.5), iy + dy - 1, span, 2);
  }
}

function drawPixelHintWithGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: XboxGlyphId,
  text: string,
  x: number,
  y: number,
  opts: {
    readonly scale: number;
    readonly color: string;
    readonly outlineColor?: string;
    readonly glyphHeight: number;
    readonly align: "left" | "center";
  },
): void {
  const glyphW = Math.round(measureXboxGlyphWidth(glyph, opts.glyphHeight));
  const gap = 4;
  const textMetrics = measurePixelText(text, opts.scale);
  const totalW = glyphW + (text.length > 0 ? gap + textMetrics.width : 0);
  const startX = opts.align === "center" ? Math.round(x - totalW * 0.5) : Math.round(x);
  drawXboxGlyph(ctx, glyph, startX, Math.round(y - opts.glyphHeight * 0.5), opts.glyphHeight);
  if (text.length > 0) {
    drawPixelText(ctx, text, startX + glyphW + gap, Math.round(y), {
      scale: opts.scale,
      color: opts.color,
      outlineColor: opts.outlineColor,
      align: "left",
      baseline: "middle",
    });
  }
}

function formatCurseCount(curse: number): string {
  const rounded = Math.round(curse * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function computeCurseOffsetX(casings: number): number {
  const digits = casings >= 1000 ? 4 : casings >= 100 ? 3 : casings >= 10 ? 2 : 1;
  return 68 + 14 + digits * 12 + 18;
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
  const upper = state.text.toUpperCase();
  const fitsScale2 = measurePixelText(upper, 2).width <= BOSS_NAME_W - 12;
  drawPixelText(ctx, upper, BOSS_NAME_W * 0.5, BOSS_NAME_H * 0.5, {
    scale: fitsScale2 ? 2 : 1,
    color: state.heartExposed ? "#F9A8D4" : state.enraged ? "#FDE047" : "#F8FAFC",
    outlineColor: "#0E0C12",
    align: "center",
    baseline: "middle",
  });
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

function drawMinimapRoomShape(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  w: number,
  h: number,
  shape: RoomShape,
  fill: string,
  border: string,
  thickBorder: boolean,
): void {
  const ix = Math.round(rx);
  const iy = Math.round(ry);
  const iw = Math.max(8, Math.round(w));
  const ih = Math.max(8, Math.round(h));
  const bw = thickBorder ? 2 : 1;

  ctx.imageSmoothingEnabled = false;

  if (shape === "rect") {
    drawPixelFrame(ctx, ix, iy, iw, ih, { fill, border, notch: 0, borderWidth: bw });
    return;
  }
  if (shape === "chamfered") {
    drawPixelFrame(ctx, ix, iy, iw, ih, { fill, border, notch: 2, borderWidth: bw });
    return;
  }

  // Non-rectangular silhouettes rendered with crisp pixel-snapped polygon edges
  const cutX = Math.round(iw * 0.36);
  const cutY = Math.round(ih * 0.42);
  ctx.beginPath();
  if (shape === "l-north-east") {
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + iw - cutX, iy);
    ctx.lineTo(ix + iw - cutX, iy + cutY);
    ctx.lineTo(ix + iw, iy + cutY);
    ctx.lineTo(ix + iw, iy + ih);
    ctx.lineTo(ix, iy + ih);
  } else if (shape === "l-south-west") {
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + iw, iy);
    ctx.lineTo(ix + iw, iy + ih);
    ctx.lineTo(ix + cutX, iy + ih);
    ctx.lineTo(ix + cutX, iy + ih - cutY);
    ctx.lineTo(ix, iy + ih - cutY);
  } else if (shape === "t-north") {
    const stemInset = Math.round(iw * 0.22);
    const barH = Math.round(ih * 0.52);
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + iw, iy);
    ctx.lineTo(ix + iw, iy + barH);
    ctx.lineTo(ix + iw - stemInset, iy + barH);
    ctx.lineTo(ix + iw - stemInset, iy + ih);
    ctx.lineTo(ix + stemInset, iy + ih);
    ctx.lineTo(ix + stemInset, iy + barH);
    ctx.lineTo(ix, iy + barH);
  } else {
    const pinchY = Math.round(ih * 0.22);
    const sideW = Math.round(iw * 0.3);
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + sideW, iy);
    ctx.lineTo(ix + sideW, iy + pinchY);
    ctx.lineTo(ix + iw - sideW, iy + pinchY);
    ctx.lineTo(ix + iw - sideW, iy);
    ctx.lineTo(ix + iw, iy);
    ctx.lineTo(ix + iw, iy + ih);
    ctx.lineTo(ix + iw - sideW, iy + ih);
    ctx.lineTo(ix + iw - sideW, iy + ih - pinchY);
    ctx.lineTo(ix + sideW, iy + ih - pinchY);
    ctx.lineTo(ix + sideW, iy + ih);
    ctx.lineTo(ix, iy + ih);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = bw;
  ctx.strokeStyle = border;
  ctx.stroke();
}

function createBossBarFrameCanvas(): Canvas {
  return createCrispCanvas({
    width: BOSS_BAR_FRAME_W,
    height: BOSS_BAR_FRAME_H,
    cache: true,
    draw(ctx) {
      ctx.imageSmoothingEnabled = false;
      // Chunky stepped pixel-art tarnished-brass riveted boss health bar frame with bold #0A0810 ink
      drawChunkyPixelHudFrame(ctx, 0, 0, BOSS_BAR_FRAME_W, BOSS_BAR_FRAME_H, {
        fill: "#221A16",
        border: "#C89B54",
        innerBevel: "#5C472C",
        outerThickness: 2,
        borderWidth: 3,
        notch: 4,
      });

      // Inner dark pixel trough (fits 544x12 fill bar cleanly with chunky 2px rim)
      ctx.fillStyle = "#0A0810";
      ctx.fillRect(6, 5, BOSS_BAR_FILL_W + 4, BOSS_BAR_FILL_H + 6);
      ctx.fillStyle = "#5C472C";
      ctx.fillRect(6, 5, BOSS_BAR_FILL_W + 4, 2);
      ctx.fillRect(6, BOSS_BAR_FRAME_H - 7, BOSS_BAR_FILL_W + 4, 2);

      // Chunky 3x3 stepped brass end rivets
      ctx.fillStyle = "#E7C178";
      ctx.fillRect(4, 6, 3, 3);
      ctx.fillRect(4, BOSS_BAR_FRAME_H - 9, 3, 3);
      ctx.fillRect(BOSS_BAR_FRAME_W - 7, 6, 3, 3);
      ctx.fillRect(BOSS_BAR_FRAME_W - 7, BOSS_BAR_FRAME_H - 9, 3, 3);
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
  drawPixelText(ctx, String(state.keys), 4, TOP_LEFT_COUNTS_H * 0.5, {
    scale: 2,
    color: "#FFFFFF",
    outlineColor: "#0E0C12",
    align: "left",
    baseline: "middle",
  });
  drawPixelText(ctx, String(state.casings), 58, TOP_LEFT_COUNTS_H * 0.5, {
    scale: 2,
    color: "#FFE24C",
    outlineColor: "#0E0C12",
    align: "left",
    baseline: "middle",
  });

  if (state.curse > 0) {
    drawPixelText(ctx, formatCurseCount(state.curse), state.curseTextX, TOP_LEFT_COUNTS_H * 0.5, {
      scale: 2,
      color: "#D8B4FE",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
  }
}

interface BlankOverflowState {
  text: string;
}

function drawBlankOverflowCanvas(ctx: CanvasRenderingContext2D, state: BlankOverflowState): void {
  if (state.text.length === 0) {
    return;
  }
  drawPixelText(ctx, state.text, 2, BLANK_OVERFLOW_H * 0.5, {
    scale: 2,
    color: "#A8EEFF",
    outlineColor: "#0E0C12",
    align: "left",
    baseline: "middle",
  });
}

interface HegemonyBadgeState {
  credits: number;
}

function drawHegemonyBadgeCanvas(ctx: CanvasRenderingContext2D, state: HegemonyBadgeState): void {
  drawPixelText(ctx, String(state.credits), 4, HEGEMONY_BADGE_H * 0.5, {
    scale: 2,
    color: "#6EE7B7",
    outlineColor: "#0E0C12",
    align: "left",
    baseline: "middle",
  });
}

interface MinimapRenderState {
  chamber: ChamberNumber;
  currentRoomId: number;
  rooms: readonly RoomData[];
  gamepadConnected: boolean;
}

function drawMinimapCanvas(ctx: CanvasRenderingContext2D, state: MinimapRenderState): void {
  ctx.imageSmoothingEnabled = false;
  drawChunkyPixelHudFrame(ctx, 0, 0, MINIMAP_W, MINIMAP_H, {
    fill: "rgba(10, 14, 24, 0.84)",
    border: "#D2DAE6",
    innerBevel: "rgba(255, 255, 255, 0.18)",
    outerThickness: 2,
    borderWidth: 3,
    notch: 4,
  });

  // Subtle pixel blueprint grid inside map area (2px integer step, zero 1px vector hairlines)
  ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
  for (let gx = 18; gx < MINIMAP_W - 14; gx += 18) {
    ctx.fillRect(gx, 26, 2, MINIMAP_H - 50);
  }
  for (let gy = 34; gy < MINIMAP_H - 24; gy += 18) {
    ctx.fillRect(10, gy, MINIMAP_W - 20, 2);
  }

  // Pixel header
  const headerText = CHAMBER_SHORT[state.chamber];
  const headerScale = measurePixelText(headerText, 2).width <= MINIMAP_W - 18 ? 2 : 1;
  drawPixelText(ctx, headerText, MINIMAP_W * 0.5, 14, {
    scale: headerScale,
    color: "#F1F5F9",
    outlineColor: "#0A0810",
    align: "center",
    baseline: "middle",
  });

  // Chunky pixel divider bar
  ctx.fillStyle = "#0A0810";
  ctx.fillRect(6, 22, MINIMAP_W - 12, 4);
  ctx.fillStyle = "rgba(186, 194, 208, 0.52)";
  ctx.fillRect(8, 23, MINIMAP_W - 16, 2);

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
  const areaTop = 28;
  const areaW = MINIMAP_W - 26;
  const areaH = MINIMAP_H - 52;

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
      x: Math.round(originX + (r.gridX - minGX) * stepX),
      y: Math.round(originY + (r.gridY - minGY) * stepY),
    });

    // Crisp axis-aligned pixel corridors
    ctx.fillStyle = "rgba(168, 173, 184, 0.65)";
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room || !room.visited) continue;
      const c1 = getCenter(room);
      for (const door of room.doors) {
        const target = roomById.get(door.targetRoomId);
        if (!target || !visibleIds.has(target.id)) continue;
        const c2 = getCenter(target);
        if (Math.abs(c1.x - c2.x) >= Math.abs(c1.y - c2.y)) {
          ctx.fillRect(Math.min(c1.x, c2.x), c1.y - 1, Math.abs(c2.x - c1.x), 2);
        } else {
          ctx.fillRect(c1.x - 1, Math.min(c1.y, c2.y), 2, Math.abs(c2.y - c1.y));
        }
      }
      if (room.secretTargetRoomId !== undefined && room.secretWall?.opened) {
        const secretTarget = roomById.get(room.secretTargetRoomId);
        if (secretTarget && visibleIds.has(secretTarget.id)) {
          const c2 = getCenter(secretTarget);
          ctx.fillStyle = "#FACC15";
          const steps = 6;
          for (let s = 0; s < steps; s += 2) {
            const t = (s + 0.5) / steps;
            ctx.fillRect(
              Math.round(c1.x + (c2.x - c1.x) * t) - 1,
              Math.round(c1.y + (c2.y - c1.y) * t) - 1,
              2,
              2,
            );
          }
          ctx.fillStyle = "rgba(168, 173, 184, 0.65)";
        }
      }
    }

    // Rooms with authentic stepped pixel silhouettes
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const rx = Math.round(c.x - cellW / 2);
      const ry = Math.round(c.y - cellH / 2);
      const isCurrent = room.id === state.currentRoomId;

      const borderCol = isCurrent
        ? "#FFFFFF"
        : room.kind === "secret"
          ? "#FACC15"
          : room.visited
            ? "#A8ADB8"
            : "rgba(148, 163, 184, 0.45)";
      drawMinimapRoomShape(
        ctx,
        rx,
        ry,
        cellW,
        cellH,
        room.shape,
        getRoomFillColor(room, isCurrent),
        borderCol,
        isCurrent,
      );

      // Discovered secret wall notch
      if (room.secretWall && (room.secretWall.revealed || room.secretWall.opened)) {
        ctx.fillStyle = room.secretWall.opened ? "#FACC15" : "#FB923C";
        const sx =
          room.secretWall.dir === "west"
            ? rx - 2
            : room.secretWall.dir === "east"
              ? rx + Math.round(cellW) - 1
              : c.x - 1;
        const sy =
          room.secretWall.dir === "north"
            ? ry - 2
            : room.secretWall.dir === "south"
              ? ry + Math.round(cellH) - 1
              : c.y - 1;
        ctx.fillRect(sx, sy, 3, 3);
      }

      // Crisp pixel room markers
      if (room.kind === "boss") {
        if (room.elevatorOpen) {
          ctx.fillStyle = "#C084FC";
          ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
        } else {
          // Mini pixel skull
          ctx.fillStyle = "#F87171";
          ctx.fillRect(c.x - 3, c.y - 3, 6, 5);
          ctx.fillRect(c.x - 2, c.y + 2, 4, 1);
          ctx.fillStyle = "#0B0A10";
          ctx.fillRect(c.x - 2, c.y - 1, 1, 1);
          ctx.fillRect(c.x + 1, c.y - 1, 1, 1);
        }
      } else if (room.kind === "chest") {
        const unopenedChest = room.chests.find((ch) => !ch.opened && !ch.broken);
        ctx.fillStyle = unopenedChest ? CHEST_RARITY_COLORS[unopenedChest.rarity] : "#94A3B8";
        ctx.fillRect(c.x - 3, c.y - 2, 6, 5);
        ctx.fillStyle = "#1E1410";
        ctx.fillRect(c.x - 3, c.y, 6, 1);
      } else if (room.kind === "shop") {
        ctx.fillStyle = "#4ADE80";
        ctx.fillRect(c.x - 3, c.y - 2, 6, 4);
        ctx.fillRect(c.x - 2, c.y - 3, 4, 6);
        ctx.fillStyle = "#FEF08A";
        ctx.fillRect(c.x - 1, c.y - 1, 2, 2);
      } else if (room.kind === "secret") {
        drawPixelDiamond(ctx, c.x, c.y, 3, "#FDE047");
      } else if (room.kind === "shrine") {
        const unused = room.shrines.some((s) => !s.used);
        ctx.fillStyle = unused ? "#38BDF8" : "#64748B";
        ctx.fillRect(c.x - 1, c.y - 3, 2, 2);
        ctx.fillRect(c.x - 2, c.y - 1, 4, 2);
        ctx.fillRect(c.x - 3, c.y + 1, 6, 2);
      } else if (room.kind === "npc") {
        const hasCursula = room.npcs.some((n) => n.kind === "cursula");
        ctx.fillStyle = hasCursula ? "#C084FC" : "#4ADE80";
        ctx.fillRect(c.x - 2, c.y - 2, 4, 4);
        ctx.fillStyle = "#0F172A";
        ctx.fillRect(c.x - 1, c.y - 1, 2, 2);
      } else if (room.visited && room.hasTeleporter && room.cleared && !isCurrent) {
        ctx.fillStyle = "#6BFF9C";
        ctx.fillRect(c.x - 2, c.y - 2, 4, 4);
      } else if (isCurrent) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(c.x - 2, c.y - 2, 4, 4);
      }
    }
  }

  // Pixel Footer Map Hint
  const footerY = MINIMAP_H - 13;
  if (state.gamepadConnected) {
    drawPixelHintWithGlyph(ctx, "DPAD", "↑ MAP", (MINIMAP_W - 2) * 0.5, footerY, {
      scale: 1,
      color: "#CBD5E1",
      outlineColor: "#0E0C12",
      glyphHeight: 14,
      align: "center",
    });
  } else {
    drawPixelText(ctx, "[TAB] MAP", (MINIMAP_W - 2) * 0.5, footerY, {
      scale: 1,
      color: "#CBD5E1",
      shadowColor: "#0E0C12",
      align: "center",
      baseline: "middle",
    });
  }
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
  ctx.imageSmoothingEnabled = false;
  const boxX = 0;
  const boxY = BOTTOM_LEFT_STRIP_H - ACTIVE_BOX_H - 2;

  // Pilot 2-slot stacked card tab peeking behind active box when holding 2 active items
  if (state.activeSlotCount > 1) {
    drawChunkyPixelHudFrame(ctx, boxX + 6, boxY - 6, ACTIVE_BOX_W, ACTIVE_BOX_H, {
      fill: "rgba(8, 8, 14, 0.58)",
      border: "#8E96A8",
      outerThickness: 2,
      borderWidth: 3,
      notch: 4,
    });
  }

  // Chunky EtG stepped pixel-art Active Item showcase box (matches ref-09!)
  const boxBorder = state.leadSkinActive
    ? "#38BDF8"
    : state.activeItemId !== null && state.activeReady
      ? "#EEF2F7"
      : "#9AA3B5";
  drawChunkyPixelHudFrame(ctx, boxX, boxY, ACTIVE_BOX_W, ACTIVE_BOX_H, {
    fill: "rgba(10, 10, 16, 0.78)",
    border: boxBorder,
    innerBevel: "rgba(255, 255, 255, 0.18)",
    outerThickness: 2,
    borderWidth: 3,
    notch: 4,
  });

  // Chunky 2px pixel corner notch accents inside active box (zero 1px hairlines)
  ctx.fillStyle = "rgba(210, 218, 232, 0.24)";
  ctx.fillRect(boxX + 7, boxY + 7, 4, 2);
  ctx.fillRect(boxX + ACTIVE_BOX_W - 11, boxY + 7, 4, 2);
  ctx.fillRect(boxX + 7, boxY + ACTIVE_BOX_H - 9, 4, 2);
  ctx.fillRect(boxX + ACTIVE_BOX_W - 11, boxY + ACTIVE_BOX_H - 9, 4, 2);

  // Active item name cleanly above the frame when equipped
  if (state.activeItemId !== null) {
    const def = ACTIVE_ITEMS[state.activeItemId];
    const upperName = def.name.toUpperCase();
    const nameScale = measurePixelText(upperName, 2).width <= ACTIVE_BOX_W + 42 ? 2 : 1;
    drawPixelText(ctx, upperName, boxX + 2, boxY - 12, {
      scale: nameScale,
      color: state.activeReady ? "#F1F5F9" : "#94A3B8",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
  }

  // Unambiguous pixel input prompt tucked in bottom-left inside active frame
  if (state.gamepadConnected) {
    drawPixelHintWithGlyph(ctx, "DPAD", "←", boxX + 8, boxY + ACTIVE_BOX_H - 12, {
      scale: 1,
      color: "#E2E8F0",
      glyphHeight: 14,
      align: "left",
    });
  } else {
    drawPixelText(ctx, "[G]", boxX + 8, boxY + ACTIVE_BOX_H - 12, {
      scale: 1,
      color: "#E2E8F0",
      shadowColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
  }

  // Pilot 2-slot indicator tag top-right inside active frame
  if (state.activeSlotCount > 1) {
    const badgeText = `${String(state.activeSlotIndex + 1)}/${String(state.activeSlotCount)}`;
    drawPixelFrame(ctx, boxX + ACTIVE_BOX_W - 32, boxY + 6, 26, 15, {
      fill: "rgba(14, 17, 24, 0.94)",
      border: "#FACC15",
      notch: 2,
      borderWidth: 2,
    });
    drawPixelText(ctx, badgeText, boxX + ACTIVE_BOX_W - 19, boxY + 14, {
      scale: 1,
      color: "#FACC15",
      align: "center",
      baseline: "middle",
    });
  }

  // Passive stepped pixel-art slot frames to the right of Active Box (chunky #0A0810 ink + 3px border)
  const stripStartX = boxX + ACTIVE_BOX_W + 8;
  const shownPassives = Math.min(MAX_PASSIVE_SLOTS, state.passiveCount);
  const slotY = BOTTOM_LEFT_STRIP_H - PASSIVE_SLOT_SIZE - 2;
  for (let i = 0; i < shownPassives; i += 1) {
    const sx = stripStartX + i * (PASSIVE_SLOT_SIZE + PASSIVE_SLOT_GAP);
    const hasSynergy = (state.passiveSynergyMask & (1 << i)) !== 0;

    drawChunkyPixelHudFrame(ctx, sx, slotY, PASSIVE_SLOT_SIZE, PASSIVE_SLOT_SIZE, {
      fill: hasSynergy ? "rgba(12, 32, 54, 0.84)" : "rgba(10, 10, 16, 0.78)",
      border: hasSynergy ? "#38BDF8" : "#C4CCD8",
      outerThickness: 2,
      borderWidth: 3,
      notch: 2,
    });

    if (hasSynergy) {
      drawPixelSynergyArrow(ctx, sx + PASSIVE_SLOT_SIZE - 6, slotY + 7);
    }
  }

  let statusX = stripStartX;
  const statusY = slotY - 12;

  const overflow = Math.max(0, state.passiveCount - MAX_PASSIVE_SLOTS);
  if (overflow > 0) {
    const label = `+${String(overflow)} PASSIVES`;
    drawPixelText(ctx, label, statusX, statusY, {
      scale: 1,
      color: "#CBD5E1",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
    statusX += measurePixelText(label, 1).width + 10;
  }

  if (state.junkCount > 0) {
    const label = `JUNK ×${String(state.junkCount)}`;
    drawPixelText(ctx, label, statusX, statusY, {
      scale: 1,
      color: "#D6B78D",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
    statusX += measurePixelText(label, 1).width + 10;
  }

  const drawBuffTag = (label: string, bg: string, border: string, ink: string): void => {
    const w = measurePixelText(label, 1).width + 12;
    if (statusX + w > BOTTOM_LEFT_STRIP_W - 2) {
      return;
    }
    drawPixelFrame(ctx, statusX, statusY - 9, w, 17, {
      fill: bg,
      border,
      notch: 2,
      borderWidth: 2,
    });
    drawPixelText(ctx, label, statusX + w * 0.5, statusY, {
      scale: 1,
      color: ink,
      align: "center",
      baseline: "middle",
    });
    statusX += w + 5;
  };

  if (state.rageActive) {
    drawBuffTag("RAGE 2×", "rgba(185, 28, 28, 0.92)", "#FCA5A5", "#FFFFFF");
  }
  if (state.leadSkinActive) {
    drawBuffTag("LEAD SKIN", "rgba(30, 58, 138, 0.92)", "#7DD3FC", "#E0F2FE");
  }
  if (state.doubleVisionActive) {
    drawBuffTag("DOUBLE ×2", "rgba(146, 64, 14, 0.92)", "#FCD34D", "#FEF3C7");
  }
  if (state.tableSightActive) {
    drawBuffTag("SIGHT ×3", "rgba(12, 74, 110, 0.92)", "#7DD3FC", "#E0F2FE");
  }
  if (state.chaffStealReady) {
    drawBuffTag("STEAL", "rgba(71, 85, 105, 0.92)", "#CBD5E1", "#F8FAFC");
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
  ctx.imageSmoothingEnabled = false;
  // Active bracket span: local y = 4..378 -> screen y = 320..694 (matches ref-09!)
  const colCenterX = Math.round(AMMO_GAUGE_W / 2);
  const topY = 4;
  const bottomY = AMMO_GAUGE_H - 6;
  const innerTop = topY + 8;
  const innerBottom = bottomY - 8;
  const innerH = innerBottom - innerTop;

  // Chunky white EtG top & bottom horizontal pixel bracket caps (ref-09)
  ctx.fillStyle = "#0A0810";
  ctx.fillRect(colCenterX - 11, topY - 2, 22, 7);
  ctx.fillRect(colCenterX - 11, bottomY - 5, 22, 7);
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(colCenterX - 9, topY, 18, 3);
  ctx.fillRect(colCenterX - 3, topY - 2, 6, 3);
  ctx.fillRect(colCenterX - 9, bottomY - 3, 18, 3);
  ctx.fillRect(colCenterX - 3, bottomY, 6, 2);

  // Thin dark translucent spine
  ctx.fillStyle = "rgba(8, 8, 14, 0.62)";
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
      ctx.fillStyle = outerColor;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(barX - 2, fillTop, barW + 4, fillH);
      ctx.globalAlpha = 1;

      ctx.fillStyle = outerColor;
      ctx.fillRect(barX, fillTop, barW, fillH);

      ctx.fillStyle = innerColor;
      ctx.fillRect(colCenterX - 2, fillTop, 4, fillH);

      // Crisp white 4-point pixel star cursor riding the meniscus (ref-09!)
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
    // Stepped pixel blade tip at top
    ctx.fillStyle = bladeColor;
    ctx.fillRect(colCenterX - 1, innerTop + 2, 2, 2);
    ctx.fillRect(colCenterX - 2, innerTop + 4, 4, 3);
    ctx.fillRect(colCenterX - 3, innerTop + 7, 6, 3);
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
  const pipH = Math.max(3, Math.round(Math.min(maxPipH, slotStep - 2)));
  const bx = colCenterX - 6;
  const bw = 12;

  const isArcaneBolt = state.gunId === "hexagun" || state.gunId === "scrambler";
  const chargePulse = state.chargeMode !== "none" && state.chargeRatio > 0;

  for (let i = 0; i < totalSlots; i += 1) {
    // Bottom-to-top fill: drains downward as player fires
    const py = Math.round(innerBottom - (i + 1) * slotStep + (slotStep - pipH) / 2);
    const isLoaded = i < loadedSlots;

    if (!isLoaded) {
      ctx.fillStyle = "rgba(68, 76, 92, 0.5)";
      ctx.fillRect(bx + 1, py, bw - 2, pipH);
      continue;
    }

    if (state.ammoBarStyle === "shell") {
      ctx.fillStyle = "#F5C242";
      ctx.fillRect(bx, py, 3, pipH);
      ctx.fillStyle = i === 0 ? "#EF4444" : "#DC2626";
      ctx.fillRect(bx + 3, py, bw - 3, pipH);
      ctx.fillStyle = "#FCA5A5";
      ctx.fillRect(bx + 4, py + 1, bw - 5, Math.max(1, Math.round(pipH * 0.32)));
    } else if (state.ammoBarStyle === "rocket") {
      ctx.fillStyle = "#4D7C0F";
      ctx.fillRect(bx, py + 1, 5, Math.max(2, pipH - 2));
      ctx.fillStyle = "#FDE047";
      ctx.fillRect(bx + 5, py + 1, 2, Math.max(2, pipH - 2));
      ctx.fillStyle = "#DC2626";
      ctx.fillRect(bx + 7, py + 1, 3, Math.max(2, pipH - 2));
      ctx.fillStyle = "#FCA5A5";
      ctx.fillRect(
        bx + 10,
        py + Math.max(1, Math.round(pipH * 0.25)),
        2,
        Math.max(2, Math.round(pipH * 0.5)),
      );
    } else if (state.ammoBarStyle === "bolt") {
      const shaft = isArcaneBolt ? "#A855F7" : "#94A3B8";
      const tip = isArcaneBolt ? "#F0ABFC" : "#F8FAFC";
      ctx.fillStyle = shaft;
      ctx.fillRect(
        bx,
        py + Math.max(1, Math.round(pipH * 0.2)),
        bw - 3,
        Math.max(2, Math.round(pipH * 0.6)),
      );
      ctx.fillStyle = tip;
      ctx.fillRect(
        bx + bw - 3,
        py + Math.max(1, Math.round(pipH * 0.1)),
        3,
        Math.max(2, Math.round(pipH * 0.8)),
      );
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(bx, py, 2, Math.max(1, Math.round(pipH * 0.35)));
    } else if (state.ammoBarStyle === "beam-cyan" || state.ammoBarStyle === "beam-gold") {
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
      ctx.fillRect(
        bx + 2,
        py + Math.max(1, Math.round(pipH * 0.22)),
        bw - 4,
        Math.max(1, Math.round(pipH * 0.52)),
      );
    } else {
      const bodyColor = i === 0 ? "#F04E23" : "#F5B82E";
      const noseColor = i === 0 ? "#FCA5A5" : "#FFE88A";
      ctx.fillStyle = bodyColor;
      ctx.fillRect(bx, py, bw - 3, pipH);
      ctx.fillStyle = noseColor;
      ctx.fillRect(bx + bw - 3, py + (pipH > 4 ? 1 : 0), 3, Math.max(2, pipH - (pipH > 4 ? 2 : 0)));
      ctx.fillStyle = "#FFF7CC";
      ctx.fillRect(bx + 1, py, 2, Math.max(1, Math.round(pipH * 0.45)));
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
  ctx.imageSmoothingEnabled = false;

  // --- 1. Stacked Pixel Inventory Card Edge Tabs (peeking off right edge of Gun Card, ref-09) ---
  const extraGuns = Math.min(4, Math.max(0, state.weaponCount - 1));
  for (let t = extraGuns; t >= 1; t -= 1) {
    const offset = t * 5;
    drawChunkyPixelHudFrame(
      ctx,
      GUN_CARD_LOCAL_X + offset,
      GUN_CARD_LOCAL_Y,
      GUN_CARD_W,
      GUN_CARD_H,
      {
        fill: "rgba(10, 11, 18, 0.78)",
        border: "#9AA3B5",
        outerThickness: 2,
        borderWidth: 3,
        notch: 4,
      },
    );
  }

  // --- 2. Authentic EtG Chunky Stepped Pixel-Art White/Silver-Trimmed Dark Gun Box (ref-01, ref-09) ---
  const borderColor =
    state.chargeMode === "throw"
      ? "#FB923C"
      : state.chargeMode === "weapon"
        ? state.chargeRatio >= 0.98
          ? "#FACC15"
          : "#38BDF8"
        : state.isReloading || state.hasSynergy
          ? "#38BDF8"
          : "#EEF2F7";
  const innerHighlight =
    state.chargeMode === "throw"
      ? "rgba(251, 146, 60, 0.28)"
      : state.hasSynergy || state.isReloading
        ? "rgba(56, 189, 248, 0.28)"
        : "rgba(255, 255, 255, 0.18)";

  drawChunkyPixelHudFrame(ctx, GUN_CARD_LOCAL_X, GUN_CARD_LOCAL_Y, GUN_CARD_W, GUN_CARD_H, {
    fill: "rgba(10, 10, 16, 0.84)",
    border: borderColor,
    innerBevel: innerHighlight,
    outerThickness: 2,
    borderWidth: 3,
    notch: 4,
  });

  // Chunky 2px pixel corner ticks inside gun box (zero 1px hairlines)
  ctx.fillStyle = "rgba(210, 218, 232, 0.24)";
  ctx.fillRect(GUN_CARD_LOCAL_X + 7, GUN_CARD_LOCAL_Y + 7, 4, 2);
  ctx.fillRect(GUN_CARD_LOCAL_X + GUN_CARD_W - 11, GUN_CARD_LOCAL_Y + 7, 4, 2);

  // Persistent Synergy badge backing square at top-left inside Gun Showcase Card
  if (state.hasSynergy) {
    drawPixelFrame(ctx, GUN_CARD_LOCAL_X + 6, GUN_CARD_LOCAL_Y + 6, 20, 20, {
      fill: "rgba(8, 28, 48, 0.94)",
      border: "#38BDF8",
      notch: 2,
      borderWidth: 2,
    });
  }

  // --- 3. Right-Aligned Chunky Pixel Ammo Readout Floating Directly Above Gun Box (ref-09) ---
  const cardRight = GUN_CARD_LOCAL_X + GUN_CARD_W + extraGuns * 5;
  const ammoText = state.isReloading
    ? "RELOADING..."
    : state.infiniteReserve
      ? `${String(Math.max(0, state.clip))}/∞`
      : `${String(Math.max(0, state.clip))}/${String(Math.max(0, Math.floor(state.reserve)))}`;
  const ammoScale = state.isReloading
    ? 2
    : measurePixelText(ammoText, 3).width <= BOTTOM_RIGHT_W - 8
      ? 3
      : 2;
  drawPixelText(ctx, ammoText, cardRight, GUN_CARD_LOCAL_Y - 16, {
    scale: ammoScale,
    color: state.isReloading ? "#38BDF8" : state.clip === 0 ? "#F87171" : "#FFFFFF",
    outlineColor: "#0E0C12",
    align: "right",
    baseline: "middle",
  });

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
  const ribbonScale = measurePixelText(ribbonText, 2).width <= BOTTOM_RIGHT_W - 8 ? 2 : 1;
  drawPixelText(ctx, ribbonText, cardRight, GUN_CARD_LOCAL_Y - 40, {
    scale: ribbonScale,
    color: ribbonColor,
    outlineColor: "#0E0C12",
    align: "right",
    baseline: "middle",
  });
}

interface BannerRenderState {
  accentHex: string;
  mode: BannerKindMode;
  hasIcon: boolean;
  title: string;
  subtitle: string;
}

function drawBannerCanvas(ctx: CanvasRenderingContext2D, state: BannerRenderState): void {
  ctx.imageSmoothingEnabled = false;
  const cx = Math.round(BANNER_W * 0.5);
  const textCenterX = state.hasIcon ? cx + BANNER_TEXT_OFFSET_WITH_ICON_X : cx;
  const maxTextW = state.hasIcon ? BANNER_W - 144 : BANNER_W - 156;

  if (state.mode === "chamber") {
    // 100% Chunky 16-Bit Pixel-Art Stepped Stone Chamber Title Plaque (zero sleek vector styling!)
    const frameW = 456;
    const frameH = 72;
    const fx = Math.round((BANNER_W - frameW) * 0.5);
    const fy = Math.round((BANNER_H - frameH) * 0.5);

    // Outer bold #0A0810 stepped ink silhouette + chunky 4px stepped stone dungeon plaque
    drawChunkyPixelHudFrame(ctx, fx - 3, fy - 3, frameW + 6, frameH + 6, {
      fill: "#18131E",
      border: "#9B8A70",
      innerBevel: "#D0BC9C",
      outerThickness: 3,
      borderWidth: 4,
      notch: 6,
    });

    // Recessed darker stone well inside plaque + subtle lower stone shadow band
    ctx.fillStyle = "#110D16";
    ctx.fillRect(fx + 6, fy + 6, frameW - 12, frameH - 12);
    ctx.fillStyle = "#1D1724";
    ctx.fillRect(fx + 6, fy + 6, frameW - 12, 2);
    ctx.fillStyle = "#0B0810";
    ctx.fillRect(fx + 6, fy + frameH - 10, frameW - 12, 4);

    // Chunky 4x4 dark-outlined iron/gold corner rivets
    const rivetPositions: readonly [number, number][] = [
      [fx + 10, fy + 10],
      [fx + frameW - 16, fy + 10],
      [fx + 10, fy + frameH - 16],
      [fx + frameW - 16, fy + frameH - 16],
    ];
    for (const [rx, ry] of rivetPositions) {
      ctx.fillStyle = "#0A0810";
      ctx.fillRect(rx, ry, 6, 6);
      ctx.fillStyle = state.accentHex;
      ctx.fillRect(rx + 1, ry + 1, 4, 4);
      ctx.fillStyle = "#FEF3C7";
      ctx.fillRect(rx + 1, ry + 1, 2, 2);
    }

    // Stepped pixel divider bar with outlined center pixel diamond jewel
    const divY = fy + 40;
    const divHalfW = 148;
    ctx.fillStyle = "#0A0810";
    ctx.fillRect(cx - divHalfW - 2, divY - 2, divHalfW * 2 + 4, 6);
    ctx.fillStyle = "#6E614E";
    ctx.fillRect(cx - divHalfW, divY, divHalfW * 2, 2);
    ctx.fillStyle = state.accentHex;
    ctx.fillRect(cx - 72, divY, 144, 2);
    drawPixelDiamond(ctx, cx, divY + 1, 4, state.accentHex, "#0A0810");
    ctx.fillStyle = "#FEF3C7";
    ctx.fillRect(cx - 1, divY, 2, 2);

    // Top & bottom center filigree stepped pixel crests
    for (const dy of [fy + 1, fy + frameH - 1]) {
      drawPixelDiamond(ctx, cx, dy, 4, state.accentHex, "#0A0810");
      ctx.fillStyle = "#FEF3C7";
      ctx.fillRect(cx - 1, dy - 1, 2, 2);
    }

    // Symmetrical left & right chunky stepped pixel side-brackets + diamond pips
    const cy = Math.round(BANNER_H * 0.5);
    for (const side of [-1, 1] as const) {
      const dx = cx + side * (Math.round(frameW * 0.5) - 28);
      drawPixelDiamond(ctx, dx, cy, 4, state.accentHex, "#0A0810");
      ctx.fillStyle = "#FEF3C7";
      ctx.fillRect(dx - 1, cy - 1, 2, 2);
    }

    const titleUpper = state.title.toUpperCase();
    const titleScale = measurePixelText(titleUpper, 3).width <= maxTextW ? 3 : 2;
    drawPixelText(ctx, titleUpper, cx, fy + 22, {
      scale: titleScale,
      color: state.accentHex,
      outlineColor: "#0A0810",
      shadowColor: "#0A0810",
      align: "center",
      baseline: "middle",
    });

    if (state.subtitle.length > 0) {
      const subUpper = state.subtitle.toUpperCase();
      const subScale = measurePixelText(subUpper, 2).width <= maxTextW ? 2 : 1;
      drawPixelText(ctx, subUpper, cx, fy + 54, {
        scale: subScale,
        color: "#F0E6D2",
        outlineColor: "#0A0810",
        align: "center",
        baseline: "middle",
      });
    }
    return;
  }

  // Stepped pixel Pickup / Synergy Banner with bold #0A0810 ink silhouette & chunky 4px border
  drawChunkyPixelHudFrame(ctx, 1, 1, BANNER_W - 2, BANNER_H - 2, {
    fill: state.mode === "synergy" ? "#0D1E34" : "#18131E",
    border: state.accentHex,
    innerBevel: "rgba(255, 255, 255, 0.24)",
    outerThickness: 3,
    borderWidth: 4,
    notch: 6,
  });

  // Inner subtle recessed pixel border strips
  ctx.fillStyle = "#0D0A12";
  ctx.fillRect(10, 10, BANNER_W - 20, 2);
  ctx.fillRect(10, BANNER_H - 12, BANNER_W - 20, 2);

  if (state.hasIcon) {
    // Stepped pixel sprite pedestal well on left side
    drawChunkyPixelHudFrame(ctx, 22, 13, 72, BANNER_H - 26, {
      fill: "#0B0D14",
      border: state.accentHex,
      outerThickness: 2,
      borderWidth: 3,
      notch: 4,
    });
  }

  // Decorative side stepped pixel diamond(s)
  const cy = Math.round(BANNER_H * 0.5);
  const diamonds = state.hasIcon ? [BANNER_W - 24] : [24, BANNER_W - 24];
  for (const dx of diamonds) {
    drawPixelDiamond(ctx, dx, cy, 4, state.accentHex, "#0A0810");
  }

  const titleUpper = state.title.toUpperCase();
  const titleScale = measurePixelText(titleUpper, 3).width <= maxTextW ? 3 : 2;
  drawPixelText(ctx, titleUpper, textCenterX, 30, {
    scale: titleScale,
    color: state.accentHex,
    outlineColor: "#0A0810",
    align: "center",
    baseline: "middle",
  });

  if (state.subtitle.length > 0) {
    const subUpper = state.subtitle.toUpperCase();
    const subScale = measurePixelText(subUpper, 2).width <= maxTextW ? 2 : 1;
    drawPixelText(ctx, subUpper, textCenterX, 58, {
      scale: subScale,
      color: "#E8E0D0",
      outlineColor: "#0A0810",
      align: "center",
      baseline: "middle",
    });
  }
}

interface WorldInteractState {
  label: string;
  affordable: boolean;
  gamepadConnected: boolean;
  glyph: XboxGlyphId;
}

function drawWorldInteractPromptCanvas(
  ctx: CanvasRenderingContext2D,
  state: WorldInteractState,
): void {
  if (state.label.length === 0) {
    return;
  }
  ctx.imageSmoothingEnabled = false;
  const cx = Math.round(WORLD_INTERACT_W * 0.5);
  const cy = Math.round(WORLD_INTERACT_H * 0.5);
  const upperLabel = state.label.toUpperCase();
  const keyPrefix = "[E] ";
  const fullKbText = `${keyPrefix}${upperLabel}`;
  const measureStr = state.gamepadConnected ? upperLabel : fullKbText;
  const scale = measurePixelText(measureStr, 2).width <= WORLD_INTERACT_W - 32 ? 2 : 1;
  const glyphH = scale === 2 ? 15 : 11;
  const glyphW = state.gamepadConnected
    ? Math.round(measureXboxGlyphWidth(state.glyph, glyphH)) + 4
    : 0;
  const textW = measurePixelText(measureStr, scale).width;
  const boxW = Math.min(WORLD_INTERACT_W - 6, Math.max(82, textW + glyphW + 18));
  const boxH = scale === 2 ? 26 : 20;
  const bx = Math.round(cx - boxW * 0.5);
  const by = Math.round(cy - boxH * 0.5);

  drawChunkyPixelHudFrame(ctx, bx, by, boxW, boxH, {
    fill: "rgba(17, 14, 24, 0.90)",
    border: state.affordable ? "#AE9E86" : "#D66565",
    innerBevel: state.affordable ? "rgba(232, 218, 192, 0.18)" : "rgba(248, 113, 113, 0.24)",
    outerThickness: 2,
    borderWidth: 3,
    notch: 2,
  });

  if (state.gamepadConnected) {
    drawPixelHintWithGlyph(ctx, state.glyph, upperLabel, cx, cy, {
      scale,
      color: state.affordable ? "#EDE6D6" : "#FCA5A5",
      outlineColor: "#0E0C12",
      glyphHeight: glyphH,
      align: "center",
    });
  } else {
    const startX = Math.round(cx - textW * 0.5);
    const prefixW = measurePixelText(keyPrefix, scale).width;
    drawPixelText(ctx, keyPrefix, startX, cy, {
      scale,
      color: state.affordable ? "#E5C26E" : "#FCA5A5",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
    drawPixelText(ctx, upperLabel, startX + prefixW, cy, {
      scale,
      color: state.affordable ? "#EDE6D6" : "#FCA5A5",
      outlineColor: "#0E0C12",
      align: "left",
      baseline: "middle",
    });
  }
}

interface WorldShopPriceEntry {
  x: number;
  price: number;
  affordable: boolean;
}

interface WorldBelloSpeechState {
  text: string;
  angry: boolean;
}

function drawWorldBelloSpeechCanvas(
  ctx: CanvasRenderingContext2D,
  state: WorldBelloSpeechState,
): void {
  if (state.text.length === 0) {
    return;
  }
  ctx.imageSmoothingEnabled = false;
  const cx = Math.round(WORLD_BELLO_SPEECH_W * 0.5);
  const scale = measurePixelText(state.text, 2).width <= WORLD_BELLO_SPEECH_W - 36 ? 2 : 1;
  const textW = measurePixelText(state.text, scale).width;
  const boxW = Math.min(WORLD_BELLO_SPEECH_W - 12, Math.max(150, textW + 28));
  const boxH = scale === 2 ? 36 : 28;
  const bx = Math.round(cx - boxW * 0.5);
  const by = 4;

  drawPixelSpeechBubble(ctx, bx, by, boxW, boxH, cx, {
    fill: state.angry ? "#F7DDD8" : "#E6E0C6",
    border: "#120E18",
    innerBorder: state.angry ? "#D89A92" : "#B8B094",
    highlight: state.angry ? "#FFF0EC" : "#F7F3E0",
    tailHeight: 10,
  });

  drawPixelText(ctx, state.text, cx, by + Math.round(boxH * 0.5), {
    scale,
    color: state.angry ? "#7F1D1D" : "#141010",
    align: "center",
    baseline: "middle",
  });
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
  private readonly blankOverflowActor: Actor;
  private blankOverflowCanvas: Canvas | null = null;
  private readonly blankOverflowState: BlankOverflowState = { text: "" };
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

  // Bottom-Left Stepped Pixel Active Item Slot + Pixel Passive Strip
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

  // Bottom-Right Stepped Pixel Gun Showcase Card + Persistent Synergy Badge + Tall Vertical Ammo Gauge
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

  // Top-Center Stepped Pixel Contextual Banner (Sprite + Tagline OR Chamber Filigree Card)
  private readonly bannerBgActor: Actor;
  private bannerCanvas: Canvas | null = null;
  private readonly bannerState: BannerRenderState = {
    accentHex: "#F59E0B",
    mode: "standard",
    hasIcon: false,
    title: "",
    subtitle: "",
  };
  private readonly bannerIconActor: Actor;

  // World-Space Unified Pixel-Art UI (Interact Prompts, Diegetic Shop Prices, Bello Speech, Breach Tags)
  private readonly worldInteractActor: Actor;
  private worldInteractCanvas: Canvas | null = null;
  private readonly worldInteractState: WorldInteractState = {
    label: "",
    affordable: true,
    gamepadConnected: false,
    glyph: "A",
  };

  private readonly worldShopPriceActor: Actor;
  private worldShopPriceCanvas: Canvas | null = null;
  private readonly worldShopPriceEntries: WorldShopPriceEntry[] = Array.from({ length: 8 }, () => ({
    x: 0,
    price: 0,
    affordable: false,
  }));
  private worldShopPriceCount = 0;
  private worldShopPriceRoomId = -1;
  private worldShopPriceChamber = -1;
  private worldShopPriceCenterX = 12 * TILE_SIZE;
  private worldShopPriceBaseY = 8.4 * TILE_SIZE + 26;

  private readonly worldBelloSpeechActor: Actor;
  private worldBelloSpeechCanvas: Canvas | null = null;
  private readonly worldBelloSpeechState: WorldBelloSpeechState = {
    text: "",
    angry: false,
  };
  private breachAnimTimeSec = 0;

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

    this.blankOverflowActor = new Actor({
      name: "gungeon-hud-blank-overflow",
      pos: vec(SAFE_X + 14 + MAX_BLANK_SLOTS * 24 + BLANK_OVERFLOW_W / 2, ROW2_Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.blankOverflowActor, { screenSpace: true });
    this.blankOverflowActor.graphics.isVisible = false;
    scene.add(this.blankOverflowActor);
    this.nonLabelGraphicActors.push(this.blankOverflowActor);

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

    // --- 3. Top-Right Stepped Pixel Blueprint Minimap ---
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

    // --- 4. Bottom-Left Stepped Pixel Active Item Frame + Pixel Passive Icons ---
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

    const activeCenterX = blLeft + ACTIVE_BOX_W / 2;
    const activeBoxTopY = blTop + BOTTOM_LEFT_STRIP_H - ACTIVE_BOX_H - 2;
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

    const passiveStartX = blLeft + ACTIVE_BOX_W + 8 + PASSIVE_SLOT_SIZE / 2;
    const passiveCenterY = blTop + BOTTOM_LEFT_STRIP_H - PASSIVE_SLOT_SIZE / 2 - 2;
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

    // --- 5. Far-Right Tall Gun-Typed Ammo Gauge (y = 320..694) + Stepped Pixel Gun Box ---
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

    // --- 6. Top-Center Contextual Pixel Banner (Title & Subtitle drawn on bannerCanvas) ---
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

    scene.add(this.bannerBgActor);
    this.nonLabelGraphicActors.push(this.bannerBgActor);

    // --- 7. Unified Pixel-Art World Prompts, Diegetic Shop Prices, Bello Speech & Breach Tags ---
    this.worldInteractActor = new Actor({
      name: "gungeon-hud-interact-prompt",
      pos: vec(-4000, -4000),
      z: Z_WORLD_INTERACT_PROMPT,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.worldInteractActor, { forceOnScreen: true });
    this.worldInteractActor.graphics.isVisible = false;
    scene.add(this.worldInteractActor);
    this.nonLabelGraphicActors.push(this.worldInteractActor);

    this.worldShopPriceActor = new Actor({
      name: "gungeon-hud-shop-prices",
      pos: vec(this.worldShopPriceCenterX, this.worldShopPriceBaseY),
      z: Z_WORLD_SHOP_PRICES,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.worldShopPriceActor, { forceOnScreen: true });
    this.worldShopPriceActor.graphics.isVisible = false;
    scene.add(this.worldShopPriceActor);
    this.nonLabelGraphicActors.push(this.worldShopPriceActor);

    this.worldBelloSpeechActor = new Actor({
      name: "gungeon-hud-bello-speech",
      pos: vec(-4000, -4000),
      z: Z_WORLD_BELLO_SPEECH,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.worldBelloSpeechActor, { forceOnScreen: true });
    this.worldBelloSpeechActor.graphics.isVisible = false;
    scene.add(this.worldBelloSpeechActor);
    this.nonLabelGraphicActors.push(this.worldBelloSpeechActor);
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
      this.releaseBlankOverflowCanvas();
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
    nearestPrompt?: InteractPrompt | null,
    breachState?: WalkableBreachState | null,
  ): void {
    if (hegemonyCredits !== undefined) {
      this.breachHegemonyCredits = Math.max(0, Math.floor(hegemonyCredits));
    }

    const safeDt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;

    if (sim.phase === "select") {
      this.breachAnimTimeSec += safeDt;
      if (this.hudVisible) {
        this.setVisible(false);
      }
      this.setHegemonyBadgeDisplay(false, this.breachHegemonyCredits, ROW1_Y);
      this.releaseWorldShopPriceCanvas();
      this.releaseWorldBelloSpeechCanvas();
      const activeBreach = breachState !== undefined ? breachState : sim.breach;
      this.syncWorldBreachInteract(activeBreach, gamepadConnected, nearestPrompt);
      return;
    }

    // Sync unified pixel-art world overlays (world prompts, shop price tags, Bello speech bubble)
    this.syncWorldInteractPrompt(sim, gamepadConnected, nearestPrompt);
    this.syncWorldShopPrices(sim);
    this.syncWorldBelloSpeech(sim);

    if (!this.hudVisible) {
      return;
    }

    // Hide corner minimap while Full Map overlay is open so two maps never stack
    const showMinimap = sim.phase !== "map";
    if (showMinimap !== this.minimapVisible) {
      this.minimapVisible = showMinimap;
      this.minimapActor.graphics.isVisible = showMinimap;
    }

    const hasAliveBoss = this.syncBossBar(sim, safeDt);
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
    this.releaseBlankOverflowCanvas();
    this.releaseWorldInteractCanvas();
    this.releaseWorldShopPriceCanvas();
    this.releaseWorldBelloSpeechCanvas();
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

  private ensureBlankOverflowCanvas(): void {
    if (this.blankOverflowCanvas === null) {
      this.blankOverflowCanvas = createCrispCanvas({
        width: BLANK_OVERFLOW_W,
        height: BLANK_OVERFLOW_H,
        cache: true,
        draw: (ctx) => {
          drawBlankOverflowCanvas(ctx, this.blankOverflowState);
        },
      });
      this.blankOverflowActor.graphics.use(this.blankOverflowCanvas);
    }
  }

  private releaseBlankOverflowCanvas(): void {
    this.blankOverflowActor.graphics.isVisible = false;
    if (this.blankOverflowCanvas !== null) {
      this.blankOverflowActor.graphics.remove("default");
      this.blankOverflowCanvas = null;
    }
    this.blankOverflowState.text = "";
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
    this.lastBannerTitle = "";
    this.lastBannerSubtitle = "";
  }

  private ensureWorldInteractCanvas(): Canvas {
    if (this.worldInteractCanvas === null) {
      this.worldInteractCanvas = createCrispCanvas({
        width: WORLD_INTERACT_W,
        height: WORLD_INTERACT_H,
        cache: true,
        draw: (ctx) => {
          drawWorldInteractPromptCanvas(ctx, this.worldInteractState);
        },
      });
      this.worldInteractActor.graphics.use(this.worldInteractCanvas);
    }
    return this.worldInteractCanvas;
  }

  private releaseWorldInteractCanvas(): void {
    this.worldInteractActor.graphics.isVisible = false;
    if (this.worldInteractCanvas !== null) {
      this.worldInteractActor.graphics.remove("default");
      this.worldInteractCanvas = null;
    }
    this.worldInteractState.label = "";
  }

  private syncWorldInteractPrompt(
    sim: GungeonSimulation,
    gamepadConnected: boolean,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    if (sim.phase !== "playing" || sim.gunWheel.open) {
      this.worldInteractActor.graphics.isVisible = false;
      return;
    }
    const prompt: InteractPrompt | null =
      nearestPrompt !== undefined ? nearestPrompt : sim.getNearestInteractPrompt();
    if (!prompt) {
      this.worldInteractActor.graphics.isVisible = false;
      return;
    }

    const bob = Math.sin(sim.runTimeSec * 4.5) * 1.4;
    this.worldInteractActor.pos.setTo(prompt.x, prompt.y - 11 + bob);
    if (
      this.worldInteractActor.scale.x !== WORLD_INTERACT_DUNGEON_SCALE ||
      this.worldInteractActor.scale.y !== WORLD_INTERACT_DUNGEON_SCALE
    ) {
      this.worldInteractActor.scale.setTo(
        WORLD_INTERACT_DUNGEON_SCALE,
        WORLD_INTERACT_DUNGEON_SCALE,
      );
    }
    const glyph: XboxGlyphId = "A";
    const created = this.worldInteractCanvas === null;
    const canvas = this.ensureWorldInteractCanvas();
    this.worldInteractActor.graphics.isVisible = true;

    if (
      created ||
      prompt.label !== this.worldInteractState.label ||
      prompt.affordable !== this.worldInteractState.affordable ||
      gamepadConnected !== this.worldInteractState.gamepadConnected ||
      glyph !== this.worldInteractState.glyph
    ) {
      this.worldInteractState.label = prompt.label;
      this.worldInteractState.affordable = prompt.affordable;
      this.worldInteractState.gamepadConnected = gamepadConnected;
      this.worldInteractState.glyph = glyph;
      if (!created) {
        canvas.flagDirty();
      }
    }
  }

  private syncWorldBreachInteract(
    breach: WalkableBreachState | null,
    gamepadConnected: boolean,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    let px = 0;
    let py = 0;
    let label = "";
    let affordable = true;

    if (nearestPrompt) {
      px = nearestPrompt.x;
      py = nearestPrompt.y;
      label = nearestPrompt.label;
      affordable = nearestPrompt.affordable;
    } else if (breach) {
      if (breach.nearKeepDoor) {
        px = BREACH_KEEP_DOOR_POS.x;
        py = BREACH_KEEP_DOOR_POS.y + 40;
        label = "ENTER THE KEEP";
      } else if (breach.nearbyUnlockStand) {
        px = BREACH_UNLOCK_STAND_POS.x;
        py = BREACH_UNLOCK_STAND_POS.y - 34;
        label = "OX & CADENCE";
      } else if (breach.nearbyGungeoneer) {
        const spot = BREACH_CHAR_SPOTS.find((s) => s.id === breach.nearbyGungeoneer);
        if (spot) {
          px = spot.x;
          py = spot.y - 36;
          label = `SELECT ${BREACH_CHAR_LABELS[spot.id]}`;
        }
      } else if (
        Math.hypot(breach.x - BREACH_AMMONOMICON_POS.x, breach.y - BREACH_AMMONOMICON_POS.y) <= 78
      ) {
        px = BREACH_AMMONOMICON_POS.x;
        py = BREACH_AMMONOMICON_POS.y - 34;
        label = "AMMONOMICON";
      }
    }

    if (label.length === 0) {
      this.worldInteractActor.graphics.isVisible = false;
      return;
    }

    const bob = Math.sin(this.breachAnimTimeSec * 4.2) * 1.4;
    this.worldInteractActor.pos.setTo(px, py - 8 + bob);
    if (
      this.worldInteractActor.scale.x !== WORLD_INTERACT_BREACH_SCALE ||
      this.worldInteractActor.scale.y !== WORLD_INTERACT_BREACH_SCALE
    ) {
      this.worldInteractActor.scale.setTo(WORLD_INTERACT_BREACH_SCALE, WORLD_INTERACT_BREACH_SCALE);
    }
    const glyph: XboxGlyphId = "X";
    const created = this.worldInteractCanvas === null;
    const canvas = this.ensureWorldInteractCanvas();
    this.worldInteractActor.graphics.isVisible = true;

    if (
      created ||
      label !== this.worldInteractState.label ||
      affordable !== this.worldInteractState.affordable ||
      gamepadConnected !== this.worldInteractState.gamepadConnected ||
      glyph !== this.worldInteractState.glyph
    ) {
      this.worldInteractState.label = label;
      this.worldInteractState.affordable = affordable;
      this.worldInteractState.gamepadConnected = gamepadConnected;
      this.worldInteractState.glyph = glyph;
      if (!created) {
        canvas.flagDirty();
      }
    }
  }

  private ensureWorldShopPriceCanvas(): Canvas {
    if (this.worldShopPriceCanvas === null) {
      this.worldShopPriceCanvas = createCrispCanvas({
        width: WORLD_SHOP_PRICES_W,
        height: WORLD_SHOP_PRICES_H,
        cache: true,
        draw: (ctx) => {
          this.drawWorldShopPrices(ctx);
        },
      });
      this.worldShopPriceActor.graphics.use(this.worldShopPriceCanvas);
    }
    return this.worldShopPriceCanvas;
  }

  private releaseWorldShopPriceCanvas(): void {
    this.worldShopPriceActor.graphics.isVisible = false;
    if (this.worldShopPriceCanvas !== null) {
      this.worldShopPriceActor.graphics.remove("default");
      this.worldShopPriceCanvas = null;
    }
    this.worldShopPriceCount = 0;
    this.worldShopPriceRoomId = -1;
    this.worldShopPriceChamber = -1;
  }

  private syncWorldShopPrices(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (room.kind !== "shop" || sim.belloShopClosed) {
      this.releaseWorldShopPriceCanvas();
      return;
    }

    let visibleCount = 0;
    let sumY = 0;
    let dirty =
      room.id !== this.worldShopPriceRoomId || sim.floor.chamber !== this.worldShopPriceChamber;

    for (const item of room.shopItems) {
      if (item.purchased) {
        continue;
      }
      const price = sim.getEffectiveShopPrice(item);
      const affordable = sim.player.casings >= price;
      sumY += item.y;
      let entry = this.worldShopPriceEntries[visibleCount];
      if (!entry) {
        entry = { x: item.x, price, affordable };
        this.worldShopPriceEntries.push(entry);
        dirty = true;
      } else if (entry.x !== item.x || entry.price !== price || entry.affordable !== affordable) {
        entry.x = item.x;
        entry.price = price;
        entry.affordable = affordable;
        dirty = true;
      }
      visibleCount += 1;
    }

    if (visibleCount === 0) {
      this.releaseWorldShopPriceCanvas();
      this.worldShopPriceRoomId = room.id;
      this.worldShopPriceChamber = sim.floor.chamber;
      return;
    }

    const nextCenterX = room.width * 0.5;
    const nextBaseY = sumY / visibleCount + 25;
    if (nextCenterX !== this.worldShopPriceCenterX || nextBaseY !== this.worldShopPriceBaseY) {
      this.worldShopPriceCenterX = nextCenterX;
      this.worldShopPriceBaseY = nextBaseY;
      this.worldShopPriceActor.pos.setTo(nextCenterX, nextBaseY);
      dirty = true;
    }

    if (visibleCount !== this.worldShopPriceCount) {
      dirty = true;
    }

    this.worldShopPriceCount = visibleCount;
    this.worldShopPriceRoomId = room.id;
    this.worldShopPriceChamber = sim.floor.chamber;
    const created = this.worldShopPriceCanvas === null;
    const canvas = this.ensureWorldShopPriceCanvas();
    this.worldShopPriceActor.graphics.isVisible = true;
    if (dirty && !created) {
      canvas.flagDirty();
    }
  }

  private drawWorldShopPrices(ctx: CanvasRenderingContext2D): void {
    const originX = this.worldShopPriceCenterX - WORLD_SHOP_PRICES_W * 0.5;
    const cy = Math.round(WORLD_SHOP_PRICES_H * 0.5);

    for (let i = 0; i < this.worldShopPriceCount; i += 1) {
      const entry = this.worldShopPriceEntries[i];
      if (!entry) {
        continue;
      }
      const lx = Math.round(entry.x - originX);
      drawPixelPriceTag(ctx, entry.price, lx, cy, entry.affordable, 2);
    }
  }

  private ensureWorldBelloSpeechCanvas(): Canvas {
    if (this.worldBelloSpeechCanvas === null) {
      this.worldBelloSpeechCanvas = createCrispCanvas({
        width: WORLD_BELLO_SPEECH_W,
        height: WORLD_BELLO_SPEECH_H,
        cache: true,
        draw: (ctx) => {
          drawWorldBelloSpeechCanvas(ctx, this.worldBelloSpeechState);
        },
      });
      this.worldBelloSpeechActor.graphics.use(this.worldBelloSpeechCanvas);
    }
    return this.worldBelloSpeechCanvas;
  }

  private releaseWorldBelloSpeechCanvas(): void {
    this.worldBelloSpeechActor.graphics.isVisible = false;
    if (this.worldBelloSpeechCanvas !== null) {
      this.worldBelloSpeechActor.graphics.remove("default");
      this.worldBelloSpeechCanvas = null;
    }
    this.worldBelloSpeechState.text = "";
    this.worldBelloSpeechState.angry = false;
  }

  private syncWorldBelloSpeech(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (room.kind !== "shop") {
      this.releaseWorldBelloSpeechCanvas();
      return;
    }
    if (
      sim.phase !== "playing" ||
      sim.belloSpeechTimerSec <= 0 ||
      sim.belloSpeechText.length === 0
    ) {
      this.worldBelloSpeechActor.graphics.isVisible = false;
      return;
    }

    const angry = sim.belloStrikes >= 1 || sim.belloShopClosed;
    const created = this.worldBelloSpeechCanvas === null;
    const canvas = this.ensureWorldBelloSpeechCanvas();
    if (
      created ||
      sim.belloSpeechText !== this.worldBelloSpeechState.text ||
      angry !== this.worldBelloSpeechState.angry
    ) {
      this.worldBelloSpeechState.text = sim.belloSpeechText;
      this.worldBelloSpeechState.angry = angry;
      if (!created) {
        canvas.flagDirty();
      }
    }

    this.worldBelloSpeechActor.pos.setTo(room.width * 0.5, TILE_SIZE * 1.9);
    this.worldBelloSpeechActor.graphics.opacity =
      sim.belloSpeechTimerSec < 0.3 ? Math.max(0, sim.belloSpeechTimerSec / 0.3) : 1;
    this.worldBelloSpeechActor.graphics.isVisible = true;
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
        const nextText = `+${String(clampedBlanks - MAX_BLANK_SLOTS)}`;
        const created = this.blankOverflowCanvas === null;
        this.ensureBlankOverflowCanvas();
        if (created || nextText !== this.blankOverflowState.text) {
          this.blankOverflowState.text = nextText;
          if (!created) {
            this.blankOverflowCanvas?.flagDirty();
          }
        }
        this.blankOverflowActor.graphics.isVisible = true;
      } else {
        this.releaseBlankOverflowCanvas();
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

    // 2. Stepped Pixel Gun Showcase Card + Synergy Badge + Ammo Readout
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

      if (this.bannerState.hasIcon !== hasIcon) {
        this.bannerState.hasIcon = hasIcon;
        canvasDirty = true;
      }
    }

    if (mode !== this.lastBannerMode) {
      this.lastBannerMode = mode;
      this.bannerState.mode = mode;
      canvasDirty = true;
    }

    if (banner.title !== this.lastBannerTitle) {
      this.lastBannerTitle = banner.title;
      this.bannerState.title = banner.title;
      canvasDirty = true;
    }

    const resolvedSub = resolveBannerSubtitle(banner);
    if (resolvedSub !== this.lastBannerSubtitle) {
      this.lastBannerSubtitle = resolvedSub;
      this.bannerState.subtitle = resolvedSub;
      canvasDirty = true;
    }

    if (banner.accentHex !== this.lastBannerAccentHex) {
      this.lastBannerAccentHex = banner.accentHex;
      this.bannerState.accentHex = banner.accentHex;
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
    }
  }
}
