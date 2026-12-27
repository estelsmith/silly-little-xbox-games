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
import type { GungeonSpriteAtlas, PickupArtKey } from "./art.ts";
import { ACTIVE_ITEMS, BOSSES, GUNS } from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { ActiveItemId, BossKind, GunId, PassiveId, RoomData } from "./types.ts";

const SAFE_X = 16;
const SAFE_Y = 14;

const MAX_HEART_SLOTS = 8;
const MAX_ARMOR_SLOTS = 6;
const MAX_BLANK_SLOTS = 6;
const MAX_PASSIVE_SLOTS = 6;

const TOP_LEFT_COUNTS_W = 164;
const TOP_LEFT_COUNTS_H = 30;

const MINIMAP_W = 142;
const MINIMAP_H = 120;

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
const BOTTOM_LEFT_STRIP_W = 336;
const BOTTOM_LEFT_STRIP_H = 92;

// Bottom-right chamfered Gun Showcase card + stacked inventory tabs + vertical bullet clip pips
const BOTTOM_RIGHT_W = 192;
const BOTTOM_RIGHT_H = 142;
const GUN_CARD_LOCAL_X = 28;
const GUN_CARD_LOCAL_Y = 76;
const GUN_CARD_W = 114;
const GUN_CARD_H = 62;
const RELOAD_BAR_W = 98;
const RELOAD_BAR_H = 5;

const BANNER_W = 480;
const BANNER_H = 66;

const CHAMBER_SHORT: Readonly<Record<1 | 2 | 3, string>> = {
  1: "CH I · KEEP",
  2: "CH II · PROPER",
  3: "CH III · FORGE",
};

const COLOR_TEXT_SUB = Color.fromHex("#D5DCE6");
const COLOR_BOSS_FILL = Color.fromHex("#D9262E");
const COLOR_BOSS_RAGE_FILL = Color.fromHex("#F97316");
const COLOR_BOSS_LAG = Color.fromHex("#F5C242");
const COLOR_RELOAD_TRACK = Color.fromHex("#171A24");
const COLOR_RELOAD_FILL = Color.fromHex("#38BDF8");
const COLOR_ACTIVE_WIPE = Color.fromRGB(6, 7, 12, 0.72);
const COLOR_BLANK_OVERFLOW = Color.fromHex("#A8EEFF");

const GAMEPAD_MAP_HINT: readonly InlineHintToken[] = [{ glyph: "DPAD" }, " Map"];
const KEYBOARD_MAP_HINT: readonly InlineHintToken[] = ["[1] Map"];

const GAMEPAD_ACTIVE_HINT: readonly InlineHintToken[] = [{ glyph: "DPAD" }, "L"];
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

interface BossNameRenderState {
  text: string;
  enraged: boolean;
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
    state.enraged ? "#FDE047" : "#F8FAFC",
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
    default:
      return "#2B374B";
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
}

function drawTopLeftCountsCanvas(ctx: CanvasRenderingContext2D, state: TopLeftCountsState): void {
  ctx.font = `800 18px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  drawOutlinedText(ctx, String(state.keys), 2, TOP_LEFT_COUNTS_H / 2, "#FFFFFF", 4);
  drawOutlinedText(ctx, String(state.casings), 56, TOP_LEFT_COUNTS_H / 2, "#FFD24C", 4);
}

interface MinimapRenderState {
  chamber: 1 | 2 | 3;
  currentRoomId: number;
  rooms: readonly RoomData[];
  gamepadConnected: boolean;
}

function drawMinimapCanvas(ctx: CanvasRenderingContext2D, state: MinimapRenderState): void {
  traceChamferedRect(ctx, 1, 1, MINIMAP_W - 2, MINIMAP_H - 2, 7);
  ctx.fillStyle = "rgba(10, 14, 24, 0.78)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(168, 173, 184, 0.85)";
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

  const areaLeft = 12;
  const areaTop = 26;
  const areaW = MINIMAP_W - 24;
  const areaH = MINIMAP_H - 48;

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(28, areaW / spanX);
    const stepY = Math.min(22, areaH / spanY);
    const cellW = Math.max(13, Math.min(21, stepX * 0.72));
    const cellH = Math.max(10, Math.min(15, stepY * 0.72));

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
    }

    // Rooms
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const rx = c.x - cellW / 2;
      const ry = c.y - cellH / 2;
      const isCurrent = room.id === state.currentRoomId;

      traceRoundedRect(ctx, rx, ry, cellW, cellH, 2.5);
      ctx.fillStyle = getRoomFillColor(room, isCurrent);
      ctx.fill();

      ctx.lineWidth = isCurrent ? 1.8 : 1.1;
      ctx.strokeStyle = isCurrent
        ? "#FFFFFF"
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
          // Tiny skull marker
          ctx.fillStyle = "#F87171";
          ctx.beginPath();
          ctx.arc(c.x, c.y - 0.5, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#0B0A10";
          ctx.fillRect(c.x - 1.8, c.y - 1.2, 1.2, 1.2);
          ctx.fillRect(c.x + 0.6, c.y - 1.2, 1.2, 1.2);
        }
      } else if (room.kind === "chest") {
        ctx.fillStyle = "#FACC15";
        ctx.fillRect(c.x - 3.5, c.y - 2.5, 7, 5);
        ctx.fillStyle = "#78350F";
        ctx.fillRect(c.x - 3.5, c.y - 0.5, 7, 1);
      } else if (room.kind === "shop") {
        ctx.fillStyle = "#4ADE80";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (room.visited && room.hasTeleporter && room.cleared && !isCurrent) {
        // Active emerald teleporter pad dot cluster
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
  junkCount: number;
  rageActive: boolean;
  leadSkinActive: boolean;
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

  // Input prompt badge tucked in bottom-left inside active frame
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
    traceChamferedRect(ctx, sx, slotY, PASSIVE_SLOT_SIZE, PASSIVE_SLOT_SIZE, 4);
    ctx.fillStyle = "rgba(8, 8, 14, 0.56)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(168, 173, 184, 0.78)";
    ctx.stroke();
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

  if (state.rageActive) {
    traceRoundedRect(ctx, statusX, statusY - 9, 60, 18, 4);
    ctx.fillStyle = "rgba(185, 28, 28, 0.92)";
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "#FCA5A5";
    ctx.stroke();
    ctx.font = `800 10px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RAGE 2×", statusX + 30, statusY + 0.5);
    statusX += 66;
  }

  if (state.leadSkinActive) {
    traceRoundedRect(ctx, statusX, statusY - 9, 66, 18, 4);
    ctx.fillStyle = "rgba(30, 58, 138, 0.92)";
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "#7DD3FC";
    ctx.stroke();
    ctx.font = `800 10px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#E0F2FE";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("LEAD SKIN", statusX + 33, statusY + 0.5);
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
}

function drawBottomRightCanvas(ctx: CanvasRenderingContext2D, state: BottomRightRenderState): void {
  // --- 1. Far-Right Vertical Column of Golden Bullet-Shaped Clip Pips (EtG ref-09) ---
  const pipColX = BOTTOM_RIGHT_W - 20;
  const pipTop = 8;
  const pipBottom = BOTTOM_RIGHT_H - 8;
  const pipInnerTop = pipTop + 8;
  const pipInnerBottom = pipBottom - 8;
  const pipInnerH = pipInnerBottom - pipInnerTop;

  // Crisp white EtG top & bottom horizontal bracket caps
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(pipColX + 1, pipTop, 16, 2);
  ctx.fillRect(pipColX + 7, pipTop - 2, 4, 2);
  ctx.fillRect(pipColX + 1, pipBottom - 2, 16, 2);
  ctx.fillRect(pipColX + 7, pipBottom, 4, 2);

  // Subtle dark spine behind bullet pips
  ctx.fillStyle = "rgba(8, 8, 14, 0.52)";
  ctx.fillRect(pipColX + 2, pipInnerTop - 2, 14, pipInnerH + 4);

  const totalSlots = Math.max(1, Math.min(24, state.clipSize));
  const ratio = state.clipSize > 0 ? Math.max(0, Math.min(1, state.clip / state.clipSize)) : 0;
  const loadedSlots = state.clip <= 0 ? 0 : Math.max(1, Math.round(ratio * totalSlots));
  const slotStep = pipInnerH / totalSlots;
  const pipH = Math.max(2.5, Math.min(9, slotStep - 1.4));

  for (let i = 0; i < totalSlots; i += 1) {
    // Bottom-to-top fill: drains downward as player shoots
    const py = pipInnerBottom - (i + 1) * slotStep + (slotStep - pipH) / 2;
    const isLoaded = i < loadedSlots;
    const bx = pipColX + 3;
    const bw = 12;

    if (isLoaded) {
      // Bullet-shaped brass cartridge (casing body + pointed nose tip on right)
      const bodyColor = i === 0 ? "#F04E23" : "#F5B82E";
      const noseColor = i === 0 ? "#FCA5A5" : "#FFE88A";
      ctx.fillStyle = bodyColor;
      ctx.fillRect(bx, py, bw - 3, pipH);
      ctx.fillStyle = noseColor;
      ctx.fillRect(bx + bw - 3, py + (pipH > 4 ? 0.8 : 0), 3, Math.max(1.5, pipH - 1.6));
      ctx.fillStyle = "#FFF7CC";
      ctx.fillRect(bx + 1, py, 2, Math.max(1.5, pipH * 0.45));
    } else {
      ctx.fillStyle = "rgba(74, 82, 98, 0.55)";
      ctx.fillRect(bx + 1, py, bw - 2, pipH);
    }
  }

  // --- 2. Stacked Inventory Card Edge Tabs (peeking off right edge of Gun Card, ref-09/ref-10) ---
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

  // --- 3. Chamfered 1px Wireframe Gun Showcase Card with Soft Internal Spotlight ---
  traceChamferedRect(ctx, GUN_CARD_LOCAL_X, GUN_CARD_LOCAL_Y, GUN_CARD_W, GUN_CARD_H, 6);
  ctx.fillStyle = "rgba(8, 8, 14, 0.62)";
  ctx.fill();

  const spotX = GUN_CARD_LOCAL_X + GUN_CARD_W / 2;
  const spotY = GUN_CARD_LOCAL_Y + GUN_CARD_H / 2 - 2;
  const spot = ctx.createRadialGradient(spotX, spotY, 6, spotX, spotY, 58);
  spot.addColorStop(0, "rgba(190, 206, 228, 0.28)");
  spot.addColorStop(0.6, "rgba(100, 116, 139, 0.12)");
  spot.addColorStop(1, "rgba(8, 8, 14, 0)");
  ctx.fillStyle = spot;
  ctx.fillRect(GUN_CARD_LOCAL_X + 3, GUN_CARD_LOCAL_Y + 3, GUN_CARD_W - 6, GUN_CARD_H - 6);

  ctx.lineWidth = state.isReloading ? 1.8 : 1.3;
  ctx.strokeStyle = state.isReloading ? "#38BDF8" : "#C4CAD6";
  ctx.stroke();

  // --- 4. Right-Aligned Ammo Readout Floating Directly Above Gun Showcase Card ---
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

  // Gun Name Ribbon cleanly above ammo readout (brighter during recent weapon swap)
  const nameText = state.gunName.toUpperCase();
  ctx.font = `700 11px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  drawOutlinedText(
    ctx,
    nameText,
    cardRight,
    GUN_CARD_LOCAL_Y - 34,
    state.showSwapRibbon ? "#FDE047" : "#CBD5E1",
    3,
  );
}

interface BannerRenderState {
  accentHex: string;
}

function drawBannerCanvas(ctx: CanvasRenderingContext2D, state: BannerRenderState): void {
  traceChamferedRect(ctx, 2, 2, BANNER_W - 4, BANNER_H - 4, 10);
  const grad = ctx.createLinearGradient(0, 0, BANNER_W, 0);
  grad.addColorStop(0, "rgba(16, 12, 18, 0.90)");
  grad.addColorStop(0.5, "rgba(26, 20, 28, 0.95)");
  grad.addColorStop(1, "rgba(16, 12, 18, 0.90)");
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = state.accentHex;
  ctx.stroke();

  // Inner brass/accent filigree hairline
  traceChamferedRect(ctx, 7, 7, BANNER_W - 14, BANNER_H - 14, 6);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.stroke();

  // Decorative side diamonds
  ctx.fillStyle = state.accentHex;
  const cy = BANNER_H / 2;
  for (const dx of [18, BANNER_W - 18]) {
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
  private readonly heartKinds: (PickupArtKey | "none")[] = [];
  private readonly armorActors: Actor[] = [];
  private readonly blankActors: Actor[] = [];
  private readonly blankOverflowLabel: Label;
  private readonly keyIconActor: Actor;
  private readonly casingIconActor: Actor;
  private readonly topLeftCountsActor: Actor;
  private readonly topLeftCountsCanvas: Canvas;
  private readonly topLeftCountsState: TopLeftCountsState = { keys: 1, casings: 0 };

  // Bottom-Center Ornate Crimson Boss Health Bar + Trailing Gold Damage Lag
  private readonly bossNameActor: Actor;
  private bossNameCanvas: Canvas | null = null;
  private readonly bossNameState: BossNameRenderState = { text: "", enraged: false };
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
    junkCount: 0,
    rageActive: false,
    leadSkinActive: false,
    gamepadConnected: false,
  };

  // Bottom-Right Gun Showcase Card + Vertical Bullet Clip Pips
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
    showSwapRibbon: false,
  };

  // Top-Center Chamfered Contextual Banner (never collides with Bottom-Center Boss Bar)
  private readonly bannerBgActor: Actor;
  private bannerCanvas: Canvas | null = null;
  private readonly bannerState: BannerRenderState = { accentHex: "#F59E0B" };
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
  private lastMinimapRooms: readonly RoomData[] | null = null;
  private lastMinimapFlagsLo = -1;
  private lastMinimapFlagsHi = -1;
  private lastMinimapGamepad: boolean | null = null;

  private readonly lastPassivesSnapshot: PassiveId[] = [];
  private lastPassivesSynced = false;
  private lastActiveItemId: ActiveItemId | null = null;
  private lastActiveReady: boolean | null = null;
  private lastActiveSlotCount = -1;
  private lastActiveSlotIndex = -1;
  private lastActiveWipeBucket = -1;
  private lastJunkCount = -1;
  private lastRageActive: boolean | null = null;
  private lastLeadSkinActive: boolean | null = null;
  private lastBottomLeftGamepad: boolean | null = null;

  private lastBrGunId: GunId | null = null;
  private lastBrClip = -1;
  private lastBrClipSize = -1;
  private lastBrReserve = -1;
  private lastBrInfiniteReserve: boolean | null = null;
  private lastBrIsReloading: boolean | null = null;
  private lastBrWeaponIndex = -1;
  private lastBrWeaponCount = -1;
  private lastBrSwapRibbon: boolean | null = null;
  private lastGunSpriteId: GunId | null = null;
  private lastReloadVisible: boolean | null = null;
  private lastReloadBucket = -1;

  private lastBossVisible: boolean | null = null;
  private lastBossTitleKind: BossKind | null = null;
  private lastBossTitleTwin: boolean | null = null;
  private lastBossTitleEnraged: boolean | null = null;
  private lastBossBarBucket = -1;
  private lastBossLagRatio = 1;
  private lastBossLagBucket = -1;
  private lastBossColorTier = -1;

  private lastBannerVisible: boolean | null = null;
  private lastBannerTitle = "";
  private lastBannerSubtitle = "";
  private lastBannerAccentHex = "";
  private lastBannerOpacityBucket = -1;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas, width: number, height: number) {
    this.atlas = atlas;

    // --- 1. Top-Left Unboxed Floating Hearts, Inline Armor, Cyan Blanks, Silver Key & Casing ---
    const row1Y = SAFE_Y + 14;
    const row2Y = SAFE_Y + 42;
    const row3Y = SAFE_Y + 70;

    for (let i = 0; i < MAX_HEART_SLOTS; i += 1) {
      const heart = new Actor({
        name: `gungeon-hud-heart-${String(i)}`,
        pos: vec(SAFE_X + 14 + i * 28, row1Y),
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
        pos: vec(SAFE_X + 14 + i * 26, row1Y),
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
        pos: vec(SAFE_X + 14 + i * 24, row2Y),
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
      pos: vec(SAFE_X + 14 + MAX_BLANK_SLOTS * 24 + 4, row2Y),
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
      pos: vec(SAFE_X + 12, row3Y),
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
      pos: vec(SAFE_X + 68, row3Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.casingIconActor, { screenSpace: true });
    this.casingIconActor.scale.setTo(1.02, 1.02);
    this.casingIconActor.graphics.use(this.atlas.getPickupGraphic("casing"));
    scene.add(this.casingIconActor);
    this.allStaticActors.push(this.casingIconActor);
    this.nonLabelGraphicActors.push(this.casingIconActor);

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
      pos: vec(SAFE_X + 26 + TOP_LEFT_COUNTS_W / 2, row3Y),
      z: 42,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.topLeftCountsActor, { screenSpace: true });
    this.topLeftCountsActor.graphics.use(this.topLeftCountsCanvas);
    scene.add(this.topLeftCountsActor);
    this.allStaticActors.push(this.topLeftCountsActor);
    this.nonLabelGraphicActors.push(this.topLeftCountsActor);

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

    // --- 5. Bottom-Right Gun Showcase Card, Ammo Readout & Vertical Bullet Clip Pips ---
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

    // --- 6. Top-Center Chamfered Contextual Banner ---
    this.bannerBgActor = new Actor({
      name: "gungeon-hud-banner",
      pos: vec(width / 2, 74),
      z: 46,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bannerBgActor, { screenSpace: true });
    this.bannerBgActor.graphics.isVisible = false;

    this.bannerTitleLabel = createUiLabel({
      text: "",
      pos: vec(0, -12),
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
      this.activeItemSpriteActor.graphics.isVisible = false;
      this.activeItemWipeActor.graphics.isVisible = false;
      for (const p of this.passiveActors) {
        p.graphics.isVisible = false;
      }
      this.reloadTrackActor.graphics.isVisible = false;
      this.reloadFillActor.graphics.isVisible = false;
      this.bossNameActor.graphics.isVisible = false;
      this.bossFrameActor.graphics.isVisible = false;
      this.bossLagActor.graphics.isVisible = false;
      this.bossFillActor.graphics.isVisible = false;
      this.releaseBossCanvases();
      this.bannerBgActor.graphics.isVisible = false;
      this.bannerTitleLabel.graphics.isVisible = false;
      this.bannerSubLabel.graphics.isVisible = false;
      this.releaseBannerCanvas();
      this.lastHalfHearts = -1;
      this.lastPassivesSynced = false;
      this.lastActiveItemId = null;
      this.lastActiveReady = null;
      this.lastActiveWipeBucket = -1;
      this.lastReloadVisible = false;
      this.lastBossVisible = false;
      this.lastBannerVisible = false;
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
  }

  sync(sim: GungeonSimulation, gamepadConnected: boolean, dtSec = 0): void {
    if (!this.hudVisible) {
      return;
    }

    this.syncTopLeft(sim);
    this.syncMinimap(sim, gamepadConnected);
    this.syncBottomLeft(sim, gamepadConnected);
    this.syncBottomRight(sim);
    this.syncBossBar(sim, dtSec);
    this.syncBanner(sim);
  }

  dispose(): void {
    this.releaseBossCanvases();
    this.releaseBannerCanvas();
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
    this.lastBossTitleTwin = null;
    this.lastBossTitleEnraged = null;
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
        const kind: PickupArtKey =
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

    const keys = Math.max(0, Math.floor(p.keys));
    const casings = Math.max(0, Math.floor(p.casings));
    if (keys !== this.lastKeys || casings !== this.lastCasings) {
      this.lastKeys = keys;
      this.lastCasings = casings;
      this.topLeftCountsState.keys = keys;
      this.topLeftCountsState.casings = casings;
      this.topLeftCountsCanvas.flagDirty();
    }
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
      const flags =
        (r.visited ? 1 : 0) |
        (r.cleared ? 2 : 0) |
        (r.locked ? 4 : 0) |
        (r.elevatorOpen ? 8 : 0) |
        secretBits;
      if (i < 5) {
        roomFlagsLo |= flags << (i * 6);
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

    const rageActive = p.rageSec > 0;
    const leadSkinActive = p.leadSkinSec > 0;
    const passives = p.passives;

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
      activeItemId !== this.bottomLeftState.activeItemId ||
      activeReady !== this.lastActiveReady ||
      liveActiveSlots !== this.lastActiveSlotCount ||
      liveActiveDisplayIdx !== this.lastActiveSlotIndex ||
      p.junkCount !== this.lastJunkCount ||
      rageActive !== this.lastRageActive ||
      leadSkinActive !== this.lastLeadSkinActive ||
      gamepadConnected !== this.lastBottomLeftGamepad
    ) {
      this.lastActiveReady = activeReady;
      this.lastActiveSlotCount = liveActiveSlots;
      this.lastActiveSlotIndex = liveActiveDisplayIdx;
      this.lastJunkCount = p.junkCount;
      this.lastRageActive = rageActive;
      this.lastLeadSkinActive = leadSkinActive;
      this.lastBottomLeftGamepad = gamepadConnected;

      this.bottomLeftState.activeItemId = activeItemId;
      this.bottomLeftState.activeReady = activeReady;
      this.bottomLeftState.activeSlotCount = liveActiveSlots;
      this.bottomLeftState.activeSlotIndex = liveActiveDisplayIdx;
      this.bottomLeftState.passiveCount = passives.length;
      this.bottomLeftState.junkCount = p.junkCount;
      this.bottomLeftState.rageActive = rageActive;
      this.bottomLeftState.leadSkinActive = leadSkinActive;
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

    if (
      slot.gunId !== this.lastBrGunId ||
      slot.clip !== this.lastBrClip ||
      gunDef.clipSize !== this.lastBrClipSize ||
      flooredReserve !== this.lastBrReserve ||
      gunDef.infiniteReserve !== this.lastBrInfiniteReserve ||
      p.isReloading !== this.lastBrIsReloading ||
      p.activeWeaponIndex !== this.lastBrWeaponIndex ||
      p.weapons.length !== this.lastBrWeaponCount ||
      showSwapRibbon !== this.lastBrSwapRibbon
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

  private syncBossBar(sim: GungeonSimulation, dtSec: number): void {
    // Hide Boss HP bar & Boss Name completely during boss-intro so nothing bleeds behind the comic Title Card
    const canShowPhase = sim.phase === "playing";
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
      if (showBoss) {
        this.ensureBossCanvases();
        const initRatio = Math.max(0, Math.min(1, totalHp / totalMaxHp));
        this.lastBossLagRatio = initRatio;
      } else {
        this.releaseBossCanvases();
        this.lastBossBarBucket = -1;
        this.lastBossLagBucket = -1;
        this.lastBossLagRatio = 1;
      }
      this.bossNameActor.graphics.isVisible = showBoss;
      this.bossFrameActor.graphics.isVisible = showBoss;
      this.bossLagActor.graphics.isVisible = showBoss;
      this.bossFillActor.graphics.isVisible = showBoss;
    }

    if (!showBoss || firstBossKind === null) {
      return;
    }

    const isTwinTitle = aliveCount >= 2;
    let bossNameDirty = false;
    if (
      firstBossKind !== this.lastBossTitleKind ||
      isTwinTitle !== this.lastBossTitleTwin ||
      anyEnraged !== this.lastBossTitleEnraged
    ) {
      this.lastBossTitleKind = firstBossKind;
      this.lastBossTitleTwin = isTwinTitle;
      this.lastBossTitleEnraged = anyEnraged;
      const bossDef = BOSSES[firstBossKind];
      this.bossNameState.text = isTwinTitle
        ? "TRIGGER TWINS · DOUBLE TAP"
        : anyEnraged
          ? `${bossDef.name} · ENRAGED`
          : `${bossDef.name} · ${bossDef.subtitle}`;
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

    const colorTier = anyEnraged ? 1 : 0;
    if (colorTier !== this.lastBossColorTier) {
      this.lastBossColorTier = colorTier;
      this.bossFillRect.color = colorTier === 1 ? COLOR_BOSS_RAGE_FILL : COLOR_BOSS_FILL;
      this.bossNameState.enraged = colorTier === 1;
      bossNameDirty = true;
    }

    if (bossNameDirty) {
      this.bossNameCanvas?.flagDirty();
    }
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
      }
      this.bannerBgActor.graphics.isVisible = show;
      this.bannerTitleLabel.graphics.isVisible = show;
      this.bannerSubLabel.graphics.isVisible = show;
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
      this.bannerState.accentHex = banner.accentHex;
      this.bannerCanvas?.flagDirty();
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
