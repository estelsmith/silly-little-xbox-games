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
import { createHudIconCanvas, type GungeonSpriteAtlas, type HudIconArtKind } from "./art.ts";
import { BOSSES, GUNS, PASSIVES } from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { BossKind, GunId, PassiveId, RoomData } from "./types.ts";

const SAFE_X = 24;
const SAFE_Y = 20;

const MAX_HEART_SLOTS = 8;
const MAX_ARMOR_SLOTS = 6;
const MAX_BLANK_SLOTS = 6;

const TOP_LEFT_BACKING_W = 340;
const TOP_LEFT_BACKING_H = 100;

const MINIMAP_W = 186;
const MINIMAP_H = 148;

const BOSS_BAR_FRAME_W = 492;
const BOSS_BAR_FRAME_H = 24;
const BOSS_BAR_FILL_W = 478;
const BOSS_BAR_FILL_H = 14;

const BOTTOM_LEFT_W = 348;
const BOTTOM_LEFT_H = 78;

const BOTTOM_RIGHT_W = 196;
const BOTTOM_RIGHT_H = 146;
const GUN_FRAME_LOCAL_X = 8;
const GUN_FRAME_LOCAL_Y = 66;
const GUN_FRAME_W = 144;
const GUN_FRAME_H = 72;
const RELOAD_BAR_W = 124;
const RELOAD_BAR_H = 6;

const BANNER_W = 468;
const BANNER_H = 66;

const CHAMBER_SHORT: Readonly<Record<1 | 2 | 3, string>> = {
  1: "CH I · KEEP",
  2: "CH II · PROPER",
  3: "CH III · FORGE",
};

const COLOR_TEXT_LIGHT = Color.fromHex("#F8FAFC");
const COLOR_TEXT_SUB = Color.fromHex("#CBD5E1");
const COLOR_CASING_GOLD = Color.fromHex("#F4B41B");
const COLOR_BOSS_FILL = Color.fromHex("#DC2626");
const COLOR_BOSS_RAGE_FILL = Color.fromHex("#F97316");
const COLOR_BOSS_NAME = Color.fromHex("#F8FAFC");
const COLOR_BOSS_NAME_RAGE = Color.fromHex("#FDE047");
const COLOR_RELOAD_TRACK = Color.fromHex("#1E293B");
const COLOR_RELOAD_FILL = Color.fromHex("#38BDF8");
const COLOR_BANNER_BG = Color.fromRGB(14, 17, 24, 0.94);

const GAMEPAD_QUICK_HINTS: readonly InlineHintToken[] = [
  { glyph: "LT" },
  " Roll  ",
  { glyph: "Y" },
  " Blank  ",
  { glyph: "X" },
  " Reload  ",
  { glyph: "LB" },
  { glyph: "RB" },
  " Gun",
];

const KEYBOARD_QUICK_HINTS: readonly InlineHintToken[] = [
  "RMB Roll  ·  Q Blank  ·  R Reload  ·  Shift/F Gun",
];

const GAMEPAD_MAP_HINT: readonly InlineHintToken[] = [{ glyph: "DPAD" }, " Full Map"];
const KEYBOARD_MAP_HINT: readonly InlineHintToken[] = ["[1] Full Map"];

function formatPassiveMonogram(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "P";
  const second = parts[1]?.[0] ?? parts[0]?.[1] ?? "";
  return `${first}${second}`.toUpperCase();
}

function getRoomFillColor(room: RoomData, isCurrent: boolean): string {
  if (isCurrent) {
    return "#0EA5E9";
  }
  if (!room.visited) {
    return "#1B2435";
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
    default:
      return "#334155";
  }
}

function createTopLeftBackingCanvas(): Canvas {
  return createCrispCanvas({
    width: TOP_LEFT_BACKING_W,
    height: TOP_LEFT_BACKING_H,
    cache: true,
    draw(ctx) {
      const grad = ctx.createLinearGradient(0, 0, TOP_LEFT_BACKING_W, 0);
      grad.addColorStop(0, "rgba(10, 13, 20, 0.80)");
      grad.addColorStop(0.74, "rgba(10, 13, 20, 0.56)");
      grad.addColorStop(1, "rgba(10, 13, 20, 0)");
      traceRoundedRect(ctx, 0, 0, TOP_LEFT_BACKING_W, TOP_LEFT_BACKING_H, 10);
      ctx.fillStyle = grad;
      ctx.fill();
    },
  });
}

function createBossBarFrameCanvas(): Canvas {
  return createCrispCanvas({
    width: BOSS_BAR_FRAME_W,
    height: BOSS_BAR_FRAME_H,
    cache: true,
    draw(ctx) {
      traceRoundedRect(ctx, 1.5, 1.5, BOSS_BAR_FRAME_W - 3, BOSS_BAR_FRAME_H - 3, 5);
      ctx.fillStyle = "rgba(14, 17, 24, 0.92)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#E0E6F0";
      ctx.stroke();

      ctx.fillStyle = "#1E2430";
      ctx.fillRect(6, 5, BOSS_BAR_FILL_W + 2, BOSS_BAR_FILL_H);
    },
  });
}

interface MinimapRenderState {
  chamber: 1 | 2 | 3;
  currentRoomId: number;
  rooms: readonly RoomData[];
  gamepadConnected: boolean;
}

interface BottomLeftRenderState {
  passives: readonly PassiveId[];
  rageActive: boolean;
  gamepadConnected: boolean;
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
}

function drawMinimapCanvas(ctx: CanvasRenderingContext2D, state: MinimapRenderState): void {
  traceRoundedRect(ctx, 1.5, 1.5, MINIMAP_W - 3, MINIMAP_H - 3, 8);
  ctx.fillStyle = "rgba(14, 17, 24, 0.84)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(224, 230, 240, 0.72)";
  ctx.stroke();

  // Header
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#E2E8F0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(CHAMBER_SHORT[state.chamber], MINIMAP_W / 2, 15);

  ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(10, 25);
  ctx.lineTo(MINIMAP_W - 10, 25);
  ctx.stroke();

  // Collect visible rooms: visited OR adjacent to a visited room
  const roomById = new Map<number, RoomData>();
  for (const room of state.rooms) {
    roomById.set(room.id, room);
  }
  const visibleIds = new Set<number>();
  for (const room of state.rooms) {
    if (room.visited) {
      visibleIds.add(room.id);
      for (const door of room.doors) {
        visibleIds.add(door.targetRoomId);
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

  const areaLeft = 14;
  const areaTop = 30;
  const areaW = MINIMAP_W - 28;
  const areaH = MINIMAP_H - 56;

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(30, areaW / spanX);
    const stepY = Math.min(24, areaH / spanY);
    const cellW = Math.max(14, Math.min(22, stepX * 0.72));
    const cellH = Math.max(11, Math.min(16, stepY * 0.72));

    const totalW = (spanX - 1) * stepX + cellW;
    const totalH = (spanY - 1) * stepY + cellH;
    const originX = areaLeft + (areaW - totalW) / 2 + cellW / 2;
    const originY = areaTop + (areaH - totalH) / 2 + cellH / 2;

    const getCenter = (r: RoomData): { readonly x: number; readonly y: number } => ({
      x: originX + (r.gridX - minGX) * stepX,
      y: originY + (r.gridY - minGY) * stepY,
    });

    // Draw corridor connectors first
    ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
    ctx.lineWidth = 2.5;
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
    }

    // Draw rooms
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const rx = c.x - cellW / 2;
      const ry = c.y - cellH / 2;
      const isCurrent = room.id === state.currentRoomId;

      traceRoundedRect(ctx, rx, ry, cellW, cellH, 3);
      ctx.fillStyle = getRoomFillColor(room, isCurrent);
      ctx.fill();

      ctx.lineWidth = isCurrent ? 2 : 1.25;
      ctx.strokeStyle = isCurrent
        ? "#FFFFFF"
        : room.visited
          ? "#94A3B8"
          : "rgba(148, 163, 184, 0.45)";
      ctx.stroke();

      // Room icon marker
      if (room.kind === "boss") {
        if (room.elevatorOpen) {
          ctx.fillStyle = "#C084FC";
          ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
        } else {
          ctx.fillStyle = "#EF4444";
          ctx.beginPath();
          ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (room.kind === "chest") {
        ctx.fillStyle = "#FACC15";
        ctx.fillRect(c.x - 3.5, c.y - 2.5, 7, 5);
      } else if (room.kind === "shop") {
        ctx.fillStyle = "#4ADE80";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (room.visited && room.hasTeleporter && room.cleared && !isCurrent) {
        ctx.fillStyle = "#38BDF8";
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - 3.5);
        ctx.lineTo(c.x + 3.5, c.y);
        ctx.lineTo(c.x, c.y + 3.5);
        ctx.lineTo(c.x - 3.5, c.y);
        ctx.closePath();
        ctx.fill();
      } else if (isCurrent) {
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Footer Map Hint
  const footerTokens = state.gamepadConnected ? GAMEPAD_MAP_HINT : KEYBOARD_MAP_HINT;
  drawInlineHintLine(ctx, footerTokens, MINIMAP_W / 2, MINIMAP_H - 13, {
    fontSize: 12,
    bold: true,
    color: "#94A3B8",
    align: "center",
    glyphHeight: 16,
  });
}

function drawBottomLeftCanvas(ctx: CanvasRenderingContext2D, state: BottomLeftRenderState): void {
  // Top Row: Framed Passive Badges Strip
  const maxVisibleBadges = 6;
  const shownCount = Math.min(state.passives.length, maxVisibleBadges);
  const badgeSize = 34;
  const badgeGap = 6;
  const overflowCount = Math.max(0, state.passives.length - maxVisibleBadges);

  for (let i = 0; i < shownCount; i += 1) {
    const pid = state.passives[i];
    if (!pid) continue;
    const def = PASSIVES[pid];
    const bx = i * (badgeSize + badgeGap);
    const by = 4;

    traceRoundedRect(ctx, bx + 1, by + 1, badgeSize - 2, badgeSize - 2, 5);
    ctx.fillStyle = "#0E1118";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#E0E6F0";
    ctx.stroke();

    // Accent dot + monogram
    ctx.fillStyle = def.colorHex;
    ctx.beginPath();
    ctx.arc(bx + badgeSize / 2, by + badgeSize / 2, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `800 11px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#090D16";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(formatPassiveMonogram(def.name), bx + badgeSize / 2, by + badgeSize / 2 + 0.5);
  }

  let rightEdgeX = shownCount * (badgeSize + badgeGap);
  if (overflowCount > 0) {
    traceRoundedRect(ctx, rightEdgeX + 1, 8, 34, 26, 5);
    ctx.fillStyle = "rgba(14, 17, 24, 0.9)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#94A3B8";
    ctx.stroke();
    ctx.font = `700 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#E2E8F0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`+${String(overflowCount)}`, rightEdgeX + 18, 21);
    rightEdgeX += 40;
  }

  if (state.rageActive) {
    traceRoundedRect(ctx, rightEdgeX + 2, 7, 74, 28, 6);
    ctx.fillStyle = "rgba(185, 28, 28, 0.92)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#FCA5A5";
    ctx.stroke();
    ctx.font = `800 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RAGE 2x", rightEdgeX + 39, 21.5);
  }

  // Bottom Row: Compact Control Hints Strip
  traceRoundedRect(ctx, 1, 46, BOTTOM_LEFT_W - 2, 30, 7);
  ctx.fillStyle = "rgba(14, 17, 24, 0.82)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(224, 230, 240, 0.45)";
  ctx.stroke();

  const tokens = state.gamepadConnected ? GAMEPAD_QUICK_HINTS : KEYBOARD_QUICK_HINTS;
  drawInlineHintLine(ctx, tokens, 12, 61, {
    fontSize: 13,
    bold: true,
    color: "#E2E8F0",
    align: "left",
    glyphHeight: 19,
  });
}

function drawBottomRightCanvas(ctx: CanvasRenderingContext2D, state: BottomRightRenderState): void {
  // --- Far-Right Vertical Brass Magazine Pip Strip (Iconic Gungeon HUD) ---
  const stripX = 162;
  const stripY = 6;
  const stripW = 28;
  const stripH = 132;

  traceRoundedRect(ctx, stripX, stripY, stripW, stripH, 4);
  ctx.fillStyle = "rgba(14, 17, 24, 0.92)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#E0E6F0";
  ctx.stroke();

  // Top & Bottom Metallic Magazine Caps
  ctx.fillStyle = "#64748B";
  ctx.fillRect(stripX + 4, stripY + 3, stripW - 8, 4);
  ctx.fillRect(stripX + 4, stripY + stripH - 7, stripW - 8, 4);

  const innerTop = stripY + 11;
  const innerH = stripH - 22;
  const totalSlots = Math.max(1, Math.min(30, state.clipSize));
  const ratio = state.clipSize > 0 ? Math.max(0, Math.min(1, state.clip / state.clipSize)) : 0;
  const loadedSlots = state.clip <= 0 ? 0 : Math.max(1, Math.round(ratio * totalSlots));

  const slotStep = innerH / totalSlots;
  const pipH = Math.max(2, Math.min(12, slotStep - 1.5));
  const pipW = stripW - 10;
  const pipX = stripX + 5;

  for (let i = 0; i < totalSlots; i += 1) {
    // Bottom-to-top fill so firing drains from the top of the magazine downward
    const py = innerTop + innerH - (i + 1) * slotStep + (slotStep - pipH) / 2;
    const isLoaded = i < loadedSlots;
    if (isLoaded) {
      ctx.fillStyle = i === 0 ? "#F04E23" : "#FFD24C";
      ctx.fillRect(pipX, py, pipW, pipH);
      ctx.fillStyle = "#FFF7CC";
      ctx.fillRect(pipX, py, Math.max(3, pipW * 0.28), pipH);
    } else {
      ctx.fillStyle = "#3A4150";
      ctx.fillRect(pipX, py, pipW, pipH);
    }
  }

  // --- Gun Name & Slot Counter Above Gun Frame ---
  const frameRight = GUN_FRAME_LOCAL_X + GUN_FRAME_W;
  const nameText = state.gunName.toUpperCase();
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#CBD5E1";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(nameText, frameRight, 24);

  if (state.weaponCount > 1) {
    const slotText = `${String(state.weaponIndex + 1)}/${String(state.weaponCount)}`;
    traceRoundedRect(ctx, GUN_FRAME_LOCAL_X, 14, 34, 18, 4);
    ctx.fillStyle = "rgba(14, 17, 24, 0.88)";
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "#94A3B8";
    ctx.stroke();
    ctx.font = `700 11px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#FACC15";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(slotText, GUN_FRAME_LOCAL_X + 17, 23.5);
  }

  // --- Crisp Ammo Readout (`clip/reserve` or `clip/∞`) Directly Above Gun Frame ---
  const reserveStr = state.infiniteReserve ? "∞" : String(Math.max(0, Math.floor(state.reserve)));
  const ammoText = state.isReloading
    ? "RELOADING..."
    : `${String(Math.max(0, state.clip))}/${reserveStr}`;
  ctx.font = state.isReloading ? `800 15px ${UI_FONT_FAMILY}` : `800 20px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.isReloading ? "#38BDF8" : state.clip === 0 ? "#F87171" : "#FFFFFF";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(ammoText, frameRight, 48);

  // --- Dark #0E1118 Equipped Gun Frame (+ 2px #E0E6F0 Border) ---
  traceRoundedRect(ctx, GUN_FRAME_LOCAL_X, GUN_FRAME_LOCAL_Y, GUN_FRAME_W, GUN_FRAME_H, 6);
  ctx.fillStyle = "#0E1118";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = state.isReloading ? "#38BDF8" : "#E0E6F0";
  ctx.stroke();

  // Subtle inner frame accent
  ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
  ctx.lineWidth = 1;
  ctx.strokeRect(GUN_FRAME_LOCAL_X + 4, GUN_FRAME_LOCAL_Y + 4, GUN_FRAME_W - 8, GUN_FRAME_H - 8);
}

export class GungeonHud {
  private readonly atlas: GungeonSpriteAtlas;
  private readonly allStaticActors: Actor[] = [];
  private readonly nonLabelGraphicActors: Actor[] = [];

  // Top-Left Status Elements
  private readonly topLeftBacking: Actor;
  private readonly heartActors: Actor[] = [];
  private readonly heartKinds: (HudIconArtKind | "none")[] = [];
  private readonly armorActors: Actor[] = [];
  private readonly blankActors: Actor[] = [];
  private readonly blankOverflowLabel: Label;
  private readonly keyIconActor: Actor;
  private readonly keyCountLabel: Label;
  private readonly casingIconActor: Actor;
  private readonly casingCountLabel: Label;

  // Top-Center Boss Health Bar
  private readonly bossNameLabel: Label;
  private readonly bossFrameActor: Actor;
  private readonly bossFillActor: Actor;
  private readonly bossFillRect: Rectangle;

  // Top-Right Minimap
  private readonly minimapActor: Actor;
  private readonly minimapCanvas: Canvas;
  private readonly minimapState: MinimapRenderState = {
    chamber: 1,
    currentRoomId: 0,
    rooms: [],
    gamepadConnected: false,
  };

  // Bottom-Left Passives + Hints
  private readonly bottomLeftActor: Actor;
  private readonly bottomLeftCanvas: Canvas;
  private readonly bottomLeftState: BottomLeftRenderState = {
    passives: [],
    rageActive: false,
    gamepadConnected: false,
  };

  // Bottom-Right Gun Frame + Magazine Strip
  private readonly bottomRightActor: Actor;
  private readonly bottomRightCanvas: Canvas;
  private readonly gunSpriteActor: Actor;
  private readonly reloadTrackActor: Actor;
  private readonly reloadFillActor: Actor;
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
  };

  // Bottom-Center Contextual Banner
  private readonly bannerBgActor: Actor;
  private readonly bannerBgRect: Rectangle;
  private readonly bannerTitleLabel: Label;
  private readonly bannerSubLabel: Label;

  // Zero-churn diff caches
  private hudVisible = true;
  private lastHalfHearts = -1;
  private lastMaxContainers = -1;
  private lastArmor = -1;
  private lastBlanks = -1;
  private lastKeys = -1;
  private lastCasings = -1;

  private lastMinimapChamber: 1 | 2 | 3 | null = null;
  private lastMinimapRoomId = -1;
  private lastMinimapRoomRevision = -1;
  private lastMinimapRooms: readonly RoomData[] | null = null;
  private lastMinimapFlagsLo = -1;
  private lastMinimapFlagsHi = -1;
  private lastMinimapGamepad: boolean | null = null;

  private readonly lastPassivesSnapshot: PassiveId[] = [];
  private lastPassivesSynced = false;
  private lastRageActive: boolean | null = null;
  private lastBottomLeftGamepad: boolean | null = null;

  private lastBrGunId: GunId | null = null;
  private lastBrClip = -1;
  private lastBrClipSize = -1;
  private lastBrReserve = -1;
  private lastBrInfiniteReserve: boolean | null = null;
  private lastBrIsReloading: boolean | null = null;
  private lastBrWeaponIndex = -1;
  private lastBrWeaponCount = -1;
  private lastGunSpriteId: GunId | null = null;
  private lastReloadVisible: boolean | null = null;
  private lastReloadBucket = -1;

  private lastBossVisible: boolean | null = null;
  private lastBossTitleKind: BossKind | null = null;
  private lastBossTitleTwin: boolean | null = null;
  private lastBossTitleEnraged: boolean | null = null;
  private lastBossBarBucket = -1;
  private lastBossColorTier = -1;

  private lastBannerVisible: boolean | null = null;
  private lastBannerTitle = "";
  private lastBannerSubtitle = "";
  private lastBannerAccentHex = "";
  private lastBannerOpacityBucket = -1;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas, width: number, height: number) {
    this.atlas = atlas;

    // --- 1. Top-Left Hearts, Armor, Blanks, Keys & Casings ---
    this.topLeftBacking = new Actor({
      name: "gungeon-hud-tl-bg",
      pos: vec(SAFE_X + TOP_LEFT_BACKING_W / 2 - 6, SAFE_Y + TOP_LEFT_BACKING_H / 2 - 4),
      z: 40,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.topLeftBacking, { screenSpace: true });
    this.topLeftBacking.graphics.use(createTopLeftBackingCanvas());
    scene.add(this.topLeftBacking);
    this.allStaticActors.push(this.topLeftBacking);
    this.nonLabelGraphicActors.push(this.topLeftBacking);

    const row1Y = SAFE_Y + 16;
    const row2Y = SAFE_Y + 46;
    const row3Y = SAFE_Y + 76;

    for (let i = 0; i < MAX_HEART_SLOTS; i += 1) {
      const heart = new Actor({
        name: `gungeon-hud-heart-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 28, row1Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(heart, { screenSpace: true });
      heart.graphics.isVisible = false;
      scene.add(heart);
      this.heartActors.push(heart);
      this.heartKinds.push("none");
      this.nonLabelGraphicActors.push(heart);
    }

    const armorGraphic = createHudIconCanvas("armor");
    for (let i = 0; i < MAX_ARMOR_SLOTS; i += 1) {
      const armor = new Actor({
        name: `gungeon-hud-armor-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 26, row1Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(armor, { screenSpace: true });
      armor.graphics.use(armorGraphic);
      armor.graphics.isVisible = false;
      scene.add(armor);
      this.armorActors.push(armor);
      this.nonLabelGraphicActors.push(armor);
    }

    const blankGraphic = createHudIconCanvas("blank");
    for (let i = 0; i < MAX_BLANK_SLOTS; i += 1) {
      const blank = new Actor({
        name: `gungeon-hud-blank-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 24, row2Y),
        z: 42,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(blank, { screenSpace: true });
      blank.graphics.use(blankGraphic);
      blank.graphics.isVisible = false;
      scene.add(blank);
      this.blankActors.push(blank);
      this.nonLabelGraphicActors.push(blank);
    }

    this.blankOverflowLabel = createUiLabel({
      text: "",
      pos: vec(SAFE_X + 14 + MAX_BLANK_SLOTS * 24 + 4, row2Y),
      size: 16,
      bold: true,
      color: getCachedColor("#A8EEFF"),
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
      pos: vec(SAFE_X + 14, row3Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.keyIconActor, { screenSpace: true });
    this.keyIconActor.graphics.use(createHudIconCanvas("key"));
    scene.add(this.keyIconActor);
    this.allStaticActors.push(this.keyIconActor);
    this.nonLabelGraphicActors.push(this.keyIconActor);

    this.keyCountLabel = createUiLabel({
      text: "1",
      pos: vec(SAFE_X + 32, row3Y),
      size: 19,
      bold: true,
      color: COLOR_TEXT_LIGHT,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.keyCountLabel, { screenSpace: true });
    scene.add(this.keyCountLabel);
    this.allStaticActors.push(this.keyCountLabel);

    this.casingIconActor = new Actor({
      name: "gungeon-hud-casing-icon",
      pos: vec(SAFE_X + 86, row3Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.casingIconActor, { screenSpace: true });
    this.casingIconActor.graphics.use(createHudIconCanvas("casing"));
    scene.add(this.casingIconActor);
    this.allStaticActors.push(this.casingIconActor);
    this.nonLabelGraphicActors.push(this.casingIconActor);

    this.casingCountLabel = createUiLabel({
      text: "0",
      pos: vec(SAFE_X + 104, row3Y),
      size: 19,
      bold: true,
      color: COLOR_CASING_GOLD,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.casingCountLabel, { screenSpace: true });
    scene.add(this.casingCountLabel);
    this.allStaticActors.push(this.casingCountLabel);

    // --- 2. Top-Center Boss Health Bar ---
    this.bossNameLabel = createUiLabel({
      text: "",
      pos: vec(width / 2, 26),
      size: 18,
      bold: true,
      color: COLOR_BOSS_NAME,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 45,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossNameLabel, { screenSpace: true });
    this.bossNameLabel.graphics.isVisible = false;
    scene.add(this.bossNameLabel);

    this.bossFrameActor = new Actor({
      name: "gungeon-hud-boss-frame",
      pos: vec(width / 2, 50),
      z: 43,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossFrameActor, { screenSpace: true });
    this.bossFrameActor.graphics.use(createBossBarFrameCanvas());
    this.bossFrameActor.graphics.isVisible = false;
    scene.add(this.bossFrameActor);
    this.nonLabelGraphicActors.push(this.bossFrameActor);

    this.bossFillRect = new Rectangle({
      width: BOSS_BAR_FILL_W,
      height: BOSS_BAR_FILL_H,
      color: COLOR_BOSS_FILL,
    });
    this.bossFillActor = new Actor({
      name: "gungeon-hud-boss-fill",
      pos: vec(width / 2 - BOSS_BAR_FILL_W / 2, 50),
      anchor: vec(0, 0.5),
      z: 44,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossFillActor, { screenSpace: true });
    this.bossFillActor.graphics.use(this.bossFillRect);
    this.bossFillActor.graphics.isVisible = false;
    scene.add(this.bossFillActor);
    this.nonLabelGraphicActors.push(this.bossFillActor);

    // --- 3. Top-Right Live Minimap ---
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

    // --- 4. Bottom-Left Passives & Quick Hints ---
    this.bottomLeftCanvas = createCrispCanvas({
      width: BOTTOM_LEFT_W,
      height: BOTTOM_LEFT_H,
      cache: true,
      draw: (ctx) => {
        drawBottomLeftCanvas(ctx, this.bottomLeftState);
      },
    });
    this.bottomLeftActor = new Actor({
      name: "gungeon-hud-bottom-left",
      pos: vec(SAFE_X + BOTTOM_LEFT_W / 2, height - SAFE_Y - BOTTOM_LEFT_H / 2),
      z: 41,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bottomLeftActor, { screenSpace: true });
    this.bottomLeftActor.graphics.use(this.bottomLeftCanvas);
    scene.add(this.bottomLeftActor);
    this.allStaticActors.push(this.bottomLeftActor);
    this.nonLabelGraphicActors.push(this.bottomLeftActor);

    // --- 5. Bottom-Right Gun Frame, Ammo Readout & Magazine Pip Strip ---
    const brLeft = width - SAFE_X - BOTTOM_RIGHT_W;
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
        brLeft + GUN_FRAME_LOCAL_X + GUN_FRAME_W / 2,
        brTop + GUN_FRAME_LOCAL_Y + GUN_FRAME_H / 2 - 2,
      ),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gunSpriteActor, { screenSpace: true });
    this.gunSpriteActor.scale.setTo(2.1, 2.1);
    scene.add(this.gunSpriteActor);
    this.allStaticActors.push(this.gunSpriteActor);
    this.nonLabelGraphicActors.push(this.gunSpriteActor);

    const reloadLeftX = brLeft + GUN_FRAME_LOCAL_X + (GUN_FRAME_W - RELOAD_BAR_W) / 2;
    const reloadY = brTop + GUN_FRAME_LOCAL_Y + GUN_FRAME_H - 9;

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

    this.reloadFillActor = new Actor({
      name: "gungeon-hud-reload-fill",
      pos: vec(reloadLeftX, reloadY),
      anchor: vec(0, 0.5),
      z: 43,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.reloadFillActor, { screenSpace: true });
    this.reloadFillActor.graphics.use(
      new Rectangle({ width: RELOAD_BAR_W, height: RELOAD_BAR_H, color: COLOR_RELOAD_FILL }),
    );
    this.reloadFillActor.graphics.isVisible = false;
    scene.add(this.reloadFillActor);
    this.nonLabelGraphicActors.push(this.reloadFillActor);

    // --- 6. Bottom-Center Contextual Banner ---
    this.bannerBgRect = new Rectangle({
      width: BANNER_W,
      height: BANNER_H,
      color: COLOR_BANNER_BG,
      strokeColor: getCachedColor("#F59E0B"),
      lineWidth: 2,
    });
    this.bannerBgActor = new Actor({
      name: "gungeon-hud-banner",
      pos: vec(width / 2, height - 68),
      z: 46,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bannerBgActor, { screenSpace: true });
    this.bannerBgActor.graphics.use(this.bannerBgRect);
    this.bannerBgActor.graphics.isVisible = false;

    this.bannerTitleLabel = createUiLabel({
      text: "",
      pos: vec(0, -12),
      size: 21,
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
      size: 15,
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
      this.reloadTrackActor.graphics.isVisible = false;
      this.reloadFillActor.graphics.isVisible = false;
      this.bossNameLabel.graphics.isVisible = false;
      this.bossFrameActor.graphics.isVisible = false;
      this.bossFillActor.graphics.isVisible = false;
      this.bannerBgActor.graphics.isVisible = false;
      this.bannerTitleLabel.graphics.isVisible = false;
      this.bannerSubLabel.graphics.isVisible = false;
      this.lastHalfHearts = -1;
      this.lastReloadVisible = false;
      this.lastBossVisible = false;
      this.lastBannerVisible = false;
    }
  }

  forceRefreshSprites(): void {
    if (this.lastGunSpriteId !== null) {
      this.gunSpriteActor.graphics.use(this.atlas.getGunGraphic(this.lastGunSpriteId));
    }
  }

  sync(sim: GungeonSimulation, gamepadConnected: boolean): void {
    if (!this.hudVisible) {
      return;
    }

    this.syncTopLeft(sim);
    this.syncMinimap(sim, gamepadConnected);
    this.syncBottomLeft(sim, gamepadConnected);
    this.syncBottomRight(sim);
    this.syncBossBar(sim);
    this.syncBanner(sim);
  }

  dispose(): void {
    detachNonLabelGraphics(this.nonLabelGraphicActors);
    this.minimapState.rooms = [];
    this.bottomLeftState.passives = [];
    this.lastMinimapRooms = null;
    this.lastPassivesSnapshot.length = 0;
  }

  private syncTopLeft(sim: GungeonSimulation): void {
    const p = sim.player;
    const maxContainers = Math.min(MAX_HEART_SLOTS, Math.max(1, Math.ceil(p.maxHalfHearts / 2)));
    const clampedArmor = Math.min(MAX_ARMOR_SLOTS, Math.max(0, Math.floor(p.armor)));
    const clampedBlanks = Math.max(0, Math.floor(p.blanks));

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
        const kind: HudIconArtKind =
          remaining >= 2 ? "heart-full" : remaining === 1 ? "heart-half" : "heart-empty";
        if (this.heartKinds[i] !== kind) {
          this.heartKinds[i] = kind;
          actor.graphics.use(createHudIconCanvas(kind));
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

    const keys = Math.max(0, Math.floor(p.keys));
    if (keys !== this.lastKeys) {
      this.lastKeys = keys;
      this.keyCountLabel.text = String(keys);
    }

    const casings = Math.max(0, Math.floor(p.casings));
    if (casings !== this.lastCasings) {
      this.lastCasings = casings;
      this.casingCountLabel.text = String(casings);
    }
  }

  private syncMinimap(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const rooms = sim.floor.rooms;
    let roomFlagsLo = 0;
    let roomFlagsHi = 0;
    for (let i = 0; i < rooms.length; i += 1) {
      const r = rooms[i];
      if (!r) continue;
      const flags =
        (r.visited ? 1 : 0) | (r.cleared ? 2 : 0) | (r.locked ? 4 : 0) | (r.elevatorOpen ? 8 : 0);
      if (i < 8) {
        roomFlagsLo |= flags << (i * 4);
      } else if (i < 16) {
        roomFlagsHi |= flags << ((i - 8) * 4);
      } else {
        roomFlagsHi = Math.imul(roomFlagsHi ^ (flags + i), 16777619) >>> 0;
      }
    }

    if (
      sim.floor.chamber !== this.lastMinimapChamber ||
      sim.currentRoomId !== this.lastMinimapRoomId ||
      sim.roomRevision !== this.lastMinimapRoomRevision ||
      rooms !== this.lastMinimapRooms ||
      roomFlagsLo !== this.lastMinimapFlagsLo ||
      roomFlagsHi !== this.lastMinimapFlagsHi ||
      gamepadConnected !== this.lastMinimapGamepad
    ) {
      this.lastMinimapChamber = sim.floor.chamber;
      this.lastMinimapRoomId = sim.currentRoomId;
      this.lastMinimapRoomRevision = sim.roomRevision;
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
    const rageActive = sim.player.rageSec > 0;
    const passives = sim.player.passives;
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

    if (
      passivesChanged ||
      rageActive !== this.lastRageActive ||
      gamepadConnected !== this.lastBottomLeftGamepad
    ) {
      this.lastPassivesSynced = true;
      this.lastPassivesSnapshot.length = passives.length;
      for (let i = 0; i < passives.length; i += 1) {
        const pid = passives[i];
        if (pid !== undefined) {
          this.lastPassivesSnapshot[i] = pid;
        }
      }
      this.lastRageActive = rageActive;
      this.lastBottomLeftGamepad = gamepadConnected;
      this.bottomLeftState.passives = passives;
      this.bottomLeftState.rageActive = rageActive;
      this.bottomLeftState.gamepadConnected = gamepadConnected;
      this.bottomLeftCanvas.flagDirty();
    }
  }

  private syncBottomRight(sim: GungeonSimulation): void {
    const p = sim.player;
    const slot = sim.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    const flooredReserve = gunDef.infiniteReserve ? -1 : Math.floor(slot.reserve);

    if (
      slot.gunId !== this.lastBrGunId ||
      slot.clip !== this.lastBrClip ||
      gunDef.clipSize !== this.lastBrClipSize ||
      flooredReserve !== this.lastBrReserve ||
      gunDef.infiniteReserve !== this.lastBrInfiniteReserve ||
      p.isReloading !== this.lastBrIsReloading ||
      p.activeWeaponIndex !== this.lastBrWeaponIndex ||
      p.weapons.length !== this.lastBrWeaponCount
    ) {
      this.lastBrGunId = slot.gunId;
      this.lastBrClip = slot.clip;
      this.lastBrClipSize = gunDef.clipSize;
      this.lastBrReserve = flooredReserve;
      this.lastBrInfiniteReserve = gunDef.infiniteReserve;
      this.lastBrIsReloading = p.isReloading;
      this.lastBrWeaponIndex = p.activeWeaponIndex;
      this.lastBrWeaponCount = p.weapons.length;
      this.bottomRightState.gunId = slot.gunId;
      this.bottomRightState.gunName = gunDef.name;
      this.bottomRightState.clip = slot.clip;
      this.bottomRightState.clipSize = gunDef.clipSize;
      this.bottomRightState.reserve = slot.reserve;
      this.bottomRightState.infiniteReserve = gunDef.infiniteReserve;
      this.bottomRightState.isReloading = p.isReloading;
      this.bottomRightState.weaponIndex = p.activeWeaponIndex;
      this.bottomRightState.weaponCount = p.weapons.length;
      this.bottomRightCanvas.flagDirty();
    }

    if (slot.gunId !== this.lastGunSpriteId) {
      this.lastGunSpriteId = slot.gunId;
      this.gunSpriteActor.graphics.use(this.atlas.getGunGraphic(slot.gunId));
    }

    const showReload = p.isReloading && p.reloadDurationSec > 0;
    if (showReload !== this.lastReloadVisible) {
      this.lastReloadVisible = showReload;
      this.reloadTrackActor.graphics.isVisible = showReload;
      this.reloadFillActor.graphics.isVisible = showReload;
      if (!showReload) {
        this.lastReloadBucket = -1;
      }
    }
    if (showReload) {
      const ratio = Math.max(0.02, Math.min(1, p.reloadElapsedSec / p.reloadDurationSec));
      const bucket = Math.round(ratio * RELOAD_BAR_W);
      if (bucket !== this.lastReloadBucket) {
        this.lastReloadBucket = bucket;
        this.reloadFillActor.scale.setTo(bucket / RELOAD_BAR_W, 1);
      }
    }
  }

  private syncBossBar(sim: GungeonSimulation): void {
    const canShowPhase = sim.phase === "playing" || sim.phase === "boss-intro";
    let totalHp = 0;
    let totalMaxHp = 0;
    let aliveCount = 0;
    let anyEnraged = false;
    let firstBossKind: BossKind | null = null;

    if (canShowPhase) {
      for (const enemy of sim.enemies) {
        if (enemy.alive && enemy.isBoss) {
          totalHp += Math.max(0, enemy.hp);
          totalMaxHp += Math.max(1, enemy.maxHp);
          aliveCount += 1;
          if (enemy.enraged) {
            anyEnraged = true;
          }
          if (firstBossKind === null) {
            firstBossKind = enemy.kind as BossKind;
          }
        }
      }
    }

    const showBoss = aliveCount > 0 && totalMaxHp > 0;
    if (showBoss !== this.lastBossVisible) {
      this.lastBossVisible = showBoss;
      this.bossNameLabel.graphics.isVisible = showBoss;
      this.bossFrameActor.graphics.isVisible = showBoss;
      this.bossFillActor.graphics.isVisible = showBoss;
      if (!showBoss) {
        this.lastBossBarBucket = -1;
      }
    }

    if (!showBoss || firstBossKind === null) {
      return;
    }

    const isTwinTitle = aliveCount >= 2;
    if (
      firstBossKind !== this.lastBossTitleKind ||
      isTwinTitle !== this.lastBossTitleTwin ||
      anyEnraged !== this.lastBossTitleEnraged
    ) {
      this.lastBossTitleKind = firstBossKind;
      this.lastBossTitleTwin = isTwinTitle;
      this.lastBossTitleEnraged = anyEnraged;
      const bossDef = BOSSES[firstBossKind];
      this.bossNameLabel.text = isTwinTitle
        ? "TRIGGER TWINS · SMILEY & SHADES"
        : anyEnraged
          ? `${bossDef.name} · ENRAGED`
          : `${bossDef.name} · ${bossDef.subtitle.toUpperCase()}`;
    }

    const ratio = Math.max(0, Math.min(1, totalHp / totalMaxHp));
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

    const colorTier = anyEnraged ? 1 : 0;
    if (colorTier !== this.lastBossColorTier) {
      this.lastBossColorTier = colorTier;
      this.bossFillRect.color = colorTier === 1 ? COLOR_BOSS_RAGE_FILL : COLOR_BOSS_FILL;
      this.bossNameLabel.font.color = colorTier === 1 ? COLOR_BOSS_NAME_RAGE : COLOR_BOSS_NAME;
    }
  }

  private syncBanner(sim: GungeonSimulation): void {
    const banner = sim.banner;
    const show =
      banner !== null &&
      banner.remainingSec > 0 &&
      (sim.phase === "playing" || sim.phase === "victory");

    if (show !== this.lastBannerVisible) {
      this.lastBannerVisible = show;
      this.bannerBgActor.graphics.isVisible = show;
      this.bannerTitleLabel.graphics.isVisible = show;
      this.bannerSubLabel.graphics.isVisible = show;
      if (!show) {
        this.lastBannerOpacityBucket = -1;
      }
    }

    if (!show) {
      return;
    }

    if (banner.title !== this.lastBannerTitle) {
      this.lastBannerTitle = banner.title;
      this.bannerTitleLabel.text = banner.title.toUpperCase();
    }
    if (banner.subtitle !== this.lastBannerSubtitle) {
      this.lastBannerSubtitle = banner.subtitle;
      this.bannerSubLabel.text = banner.subtitle;
    }
    if (banner.accentHex !== this.lastBannerAccentHex) {
      this.lastBannerAccentHex = banner.accentHex;
      const accent = getCachedColor(banner.accentHex);
      this.bannerBgRect.strokeColor = accent;
      this.bannerTitleLabel.font.color = accent;
    }

    const fadeWindow = 0.35;
    const opacity =
      banner.remainingSec < fadeWindow ? Math.max(0.05, banner.remainingSec / fadeWindow) : 1;
    const opacityBucket = Math.round(opacity * 20);
    if (opacityBucket !== this.lastBannerOpacityBucket) {
      this.lastBannerOpacityBucket = opacityBucket;
      const clamped = opacityBucket / 20;
      this.bannerBgActor.graphics.opacity = clamped;
      this.bannerTitleLabel.graphics.opacity = clamped;
      this.bannerSubLabel.graphics.opacity = clamped;
    }
  }
}
