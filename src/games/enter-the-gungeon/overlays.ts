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
import type { InputReader } from "../../shared/input.ts";
import {
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
  type PauseControlRow,
  type PauseGuideTip,
} from "../../shared/pauseGuide.ts";
import {
  PauseGameOverOverlay,
  handleGameOverOverlayInput,
  handlePauseOverlayInput,
} from "../../shared/pauseOverlay.ts";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import type { UiSoundEffects } from "../../shared/types.ts";
import {
  SCORE_FORMATTER,
  UI_FONT_FAMILY,
  bindPointerClick,
  createCrispCanvas,
  createDimBackdropActor,
  createUiButton,
  createUiLabel,
  traceRoundedRect,
  type PointerClickHandle,
  type UiButtonHandle,
} from "../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import { GUNGEONEERS, GUNGEONEER_IDS, GUNS, PASSIVES } from "./catalog.ts";
import { CHAMBER_NAMES } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { GamePhase, GungeoneerId, GungeonRecords, RoomData } from "./types.ts";

export interface OverlayCallbacks {
  readonly onSelectGungeoneer: (id: GungeoneerId) => void;
  readonly onStartRun: (id: GungeoneerId) => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onTeleportRoom: (roomId: number) => void;
  readonly onCloseMap: () => void;
}

const COLOR_BREACH_DIM = Color.fromRGB(9, 10, 15, 0.94);
const COLOR_MODAL_DIM = Color.fromRGB(8, 11, 18, 0.82);
const COLOR_BOSS_INTRO_DIM = Color.fromRGB(10, 6, 10, 0.56);

const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_GOLD = Color.fromHex("#b45309");
const COLOR_BTN_GOLD_FOCUSED = Color.fromHex("#d97706");
const COLOR_BTN_GOLD_STROKE = Color.fromHex("#fde047");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#475569");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");
const COLOR_LINE3_ACCENT = Color.fromHex("#38bdf8");
const COLOR_VICTORY_TITLE = Color.fromHex("#facc15");
const COLOR_VICTORY_SUB = Color.fromHex("#fde68a");
const COLOR_CARD_BG = Color.fromRGB(15, 23, 42, 0.96);
const COLOR_VICTORY_STROKE = Color.fromHex("#eab308");
const COLOR_SCORE_GOLD = Color.fromHex("#fde047");
const COLOR_SUBTEXT = Color.fromHex("#cbd5e1");

const SELECT_HEADER_W = 1148;
const SELECT_HEADER_H = 110;
const SELECT_CARD_W = 272;
const SELECT_CARD_H = 382;
const SELECT_CARD_GAP = 20;
const SELECT_HINT_W = 860;
const SELECT_HINT_H = 38;

const BOSS_RIBBON_W = 1280;
const BOSS_RIBBON_H = 206;

const FULL_MAP_W = 796;
const FULL_MAP_H = 472;

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Move", tokens: [{ glyph: "LS" }, " / WASD"] },
  { action: "Aim", tokens: [{ glyph: "RS" }, " / Mouse"] },
  { action: "Fire Gun", tokens: [{ glyph: "RT" }, " / LMB"] },
  { action: "Dodge Roll", tokens: [{ glyph: "LT" }, " ", { glyph: "B" }, " / RMB · E"] },
  { action: "Interact / Flip", tokens: [{ glyph: "A" }, " / Space · Enter"] },
  { action: "Reload", tokens: [{ glyph: "X" }, " / R"] },
  { action: "Trigger Blank", tokens: [{ glyph: "Y" }, " / Q"] },
  {
    action: "Swap Gun / Map",
    tokens: [{ glyph: "LB" }, " ", { glyph: "RB" }, " · ", { glyph: "DPAD" }, " / 1-4"],
  },
];

const PAUSE_GUIDE_TIPS: readonly PauseGuideTip[] = [
  {
    title: "DODGE ROLL I-FRAMES",
    colorHex: "#fde047",
    line1: [
      "Press ",
      { glyph: "LT" },
      " or ",
      { glyph: "B" },
      " to leap through bullets & over pits.",
    ],
    line2: ["First half is invincible — watch your landing recovery!"],
  },
  {
    title: "TABLES & BLANKS",
    colorHex: "#38bdf8",
    line1: ["Press ", { glyph: "A" }, " near wooden tables to flip bullet-proof cover."],
    line2: ["Press ", { glyph: "Y" }, " to fire a Blank clearing all enemy bullets."],
  },
  {
    title: "CHESTS & BELLO'S SHOP",
    colorHex: "#4ade80",
    line1: ["Spend Keys on Chests for Guns & Passives (or shoot them!)."],
    line2: ["Collect Shell Casings to buy Hearts, Keys & Gear at Bello's."],
  },
  {
    title: "BOSSES & MASTER ROUNDS",
    colorHex: "#f472b6",
    line1: ["Defeat each Chamber Boss to unlock the Elevator down."],
    line2: ["Clear a Boss with 0 hits taken for a +1 Heart Master Round!"],
  },
];

const SELECT_HINTS_GAMEPAD: readonly InlineHintToken[] = [
  { glyph: "LS" },
  " / ",
  { glyph: "DPAD" },
  " Choose Gungeoneer     ",
  { glyph: "A" },
  " Descend     ",
  { glyph: "B" },
  " Launcher",
];

const SELECT_HINTS_KEYBOARD: readonly InlineHintToken[] = [
  "A / D or Arrows  Choose Gungeoneer     ·     Enter / Space  Descend     ·     Esc  Launcher",
];

const BOSS_SKIP_GAMEPAD: readonly InlineHintToken[] = [{ glyph: "A" }, " Skip"];
const BOSS_SKIP_KEYBOARD: readonly InlineHintToken[] = ["Space / Enter Skip"];

const MAP_HINTS_GAMEPAD: readonly InlineHintToken[] = [
  { glyph: "DPAD" },
  " Select Teleporter     ",
  { glyph: "A" },
  " Warp     ",
  { glyph: "B" },
  " Close",
];

const MAP_HINTS_KEYBOARD: readonly InlineHintToken[] = [
  "Arrows Select Teleporter     ·     Enter / Space Warp     ·     Esc / 1 Close",
];

function createGungeonPauseControlsCanvas(): Canvas {
  return createPauseControlsCardCanvas({
    rows: PAUSE_CONTROL_ROWS,
    rowStartY: 74,
    rowStepY: 38,
  });
}

function createGungeonPauseTipsCanvas(): Canvas {
  return createPauseTipsCardCanvas({
    tips: PAUSE_GUIDE_TIPS,
    titleColorHex: "#facc15",
  });
}

function formatRunTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins)}:${String(rem).padStart(2, "0")}`;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(/\s+/);
  let line = "";
  let y = startY;
  for (const word of words) {
    const candidate = line.length > 0 ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line.length > 0) {
      ctx.fillText(line, cx, y);
      line = word;
      y += lineHeight;
    } else {
      line = candidate;
    }
  }
  if (line.length > 0) {
    ctx.fillText(line, cx, y);
  }
}

function drawSelectHeaderCanvas(ctx: CanvasRenderingContext2D, records: GungeonRecords): void {
  traceRoundedRect(ctx, 1.5, 1.5, SELECT_HEADER_W - 3, SELECT_HEADER_H - 3, 12);
  ctx.fillStyle = "rgba(18, 21, 30, 0.94)";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#B88A4C";
  ctx.stroke();

  // Gold title
  ctx.font = `900 34px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FACC15";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("ENTER THE GUNGEON", 28, 38);

  ctx.font = `700 15px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#CBD5E1";
  ctx.fillText("THE BREACH  —  CHOOSE YOUR GUNGEONEER", 30, 74);

  // Right-side Records Panel
  const recX = SELECT_HEADER_W - 390;
  traceRoundedRect(ctx, recX, 16, 366, 78, 8);
  ctx.fillStyle = "rgba(10, 13, 20, 0.78)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
  ctx.stroke();

  const stats: readonly {
    readonly label: string;
    readonly value: string;
    readonly color: string;
  }[] = [
    { label: "BEST SCORE", value: SCORE_FORMATTER.format(records.bestScore), color: "#FDE047" },
    { label: "CHAMBER", value: `${String(records.bestChamber)}/3`, color: "#38BDF8" },
    { label: "WINS", value: String(records.runsWon), color: "#4ADE80" },
    { label: "ROUNDS", value: String(records.masterRoundsBest), color: "#F472B6" },
  ];

  const colW = 366 / stats.length;
  for (let i = 0; i < stats.length; i += 1) {
    const stat = stats[i];
    if (!stat) continue;
    const cx = recX + colW * (i + 0.5);
    ctx.font = `700 11px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#94A3B8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stat.label, cx, 36);

    ctx.font = `800 20px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = stat.color;
    ctx.fillText(stat.value, cx, 66);
  }
}

function drawGungeoneerCardCanvas(
  ctx: CanvasRenderingContext2D,
  id: GungeoneerId,
  selected: boolean,
): void {
  const def = GUNGEONEERS[id];
  const passiveDef = PASSIVES[def.startingPassive];

  traceRoundedRect(ctx, 2, 2, SELECT_CARD_W - 4, SELECT_CARD_H - 4, 12);
  ctx.fillStyle = selected ? "#161B29" : "#0F121B";
  ctx.fill();
  ctx.lineWidth = selected ? 3.5 : 2;
  ctx.strokeStyle = selected ? "#FACC15" : "#334155";
  ctx.stroke();

  // Top accent bar
  traceRoundedRect(ctx, 10, 10, SELECT_CARD_W - 20, 6, 3);
  ctx.fillStyle = def.accentHex;
  ctx.fill();

  // Name & title
  ctx.font = `900 22px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = selected ? "#FFFFFF" : "#E2E8F0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(def.name.toUpperCase(), SELECT_CARD_W / 2, 38);

  ctx.font = `600 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#94A3B8";
  ctx.fillText(def.title, SELECT_CARD_W / 2, 60);

  // Portrait stage
  traceRoundedRect(ctx, 24, 78, SELECT_CARD_W - 48, 118, 10);
  ctx.fillStyle = "#090B12";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = selected ? def.accentHex : "#283244";
  ctx.stroke();

  // Spotlight glow behind portrait
  const glow = ctx.createRadialGradient(SELECT_CARD_W / 2, 138, 8, SELECT_CARD_W / 2, 138, 56);
  glow.addColorStop(0, selected ? "rgba(250, 204, 21, 0.24)" : "rgba(148, 163, 184, 0.12)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(26, 80, SELECT_CARD_W - 52, 114);

  // Stats pill row (Hearts, Armor, Keys)
  const hearts = Math.floor(def.maxHalfHearts / 2);
  const statsParts: string[] = [`♥ ${String(hearts)} Hearts`];
  if (def.startingArmor > 0) {
    statsParts.push(`🛡 ${String(def.startingArmor)} Armor`);
  }
  statsParts.push(`🔑 ${String(def.startingKeys)} ${def.startingKeys === 1 ? "Key" : "Keys"}`);

  ctx.font = `700 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#E2E8F0";
  ctx.fillText(statsParts.join("  ·  "), SELECT_CARD_W / 2, 216);

  // Starting Weapons
  const gunNames = def.startingGuns.map((gid) => GUNS[gid].name).join(" + ");
  ctx.font = `700 11px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("LOADOUT", SELECT_CARD_W / 2, 242);

  ctx.font = `700 14px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FDE047";
  ctx.fillText(gunNames, SELECT_CARD_W / 2, 260);

  // Passive badge
  ctx.font = `700 11px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("PASSIVE", SELECT_CARD_W / 2, 286);

  ctx.font = `700 14px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = passiveDef.colorHex;
  ctx.fillText(passiveDef.name, SELECT_CARD_W / 2, 304);

  ctx.font = `500 12px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#CBD5E1";
  drawWrappedText(ctx, passiveDef.subtitle, SELECT_CARD_W / 2, 326, SELECT_CARD_W - 36, 16);

  // Selected footer pill
  if (selected) {
    traceRoundedRect(ctx, 56, SELECT_CARD_H - 34, SELECT_CARD_W - 112, 24, 12);
    ctx.fillStyle = "#FACC15";
    ctx.fill();
    ctx.font = `900 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#090D16";
    ctx.fillText("SELECTED", SELECT_CARD_W / 2, SELECT_CARD_H - 21.5);
  }
}

interface BossRibbonState {
  title: string;
  subtitle: string;
  gamepadConnected: boolean;
}

function drawBossRibbonCanvas(ctx: CanvasRenderingContext2D, state: BossRibbonState): void {
  // Deep crimson/obsidian horizontal banner
  const grad = ctx.createLinearGradient(0, 0, BOSS_RIBBON_W, 0);
  grad.addColorStop(0, "rgba(28, 8, 14, 0.96)");
  grad.addColorStop(0.32, "rgba(88, 16, 26, 0.96)");
  grad.addColorStop(0.75, "rgba(42, 10, 18, 0.96)");
  grad.addColorStop(1, "rgba(18, 8, 12, 0.96)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 10, BOSS_RIBBON_W, BOSS_RIBBON_H - 20);

  // Gold top & bottom filigree borders
  ctx.fillStyle = "#FACC15";
  ctx.fillRect(0, 8, BOSS_RIBBON_W, 4);
  ctx.fillRect(0, BOSS_RIBBON_H - 12, BOSS_RIBBON_W, 4);

  ctx.fillStyle = "#B45309";
  ctx.fillRect(0, 14, BOSS_RIBBON_W, 2);
  ctx.fillRect(0, BOSS_RIBBON_H - 16, BOSS_RIBBON_W, 2);

  // Diagonal spotlight slash behind boss portrait
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(190, 12);
  ctx.lineTo(440, 12);
  ctx.lineTo(390, BOSS_RIBBON_H - 12);
  ctx.lineTo(140, BOSS_RIBBON_H - 12);
  ctx.closePath();
  ctx.fillStyle = "rgba(250, 204, 21, 0.14)";
  ctx.fill();
  ctx.restore();

  // Boss Title & Subtitle
  ctx.font = `900 54px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(state.title.toUpperCase(), 468, 84);

  ctx.font = `700 24px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FDE047";
  ctx.fillText(`"${state.subtitle}"`, 472, 136);

  // Skip hint bottom-right
  const skipTokens = state.gamepadConnected ? BOSS_SKIP_GAMEPAD : BOSS_SKIP_KEYBOARD;
  drawInlineHintLine(ctx, skipTokens, BOSS_RIBBON_W - 36, BOSS_RIBBON_H - 30, {
    fontSize: 14,
    bold: true,
    color: "#E2E8F0",
    align: "right",
    glyphHeight: 20,
  });
}

interface FullMapRenderState {
  chamber: 1 | 2 | 3;
  rooms: readonly RoomData[];
  currentRoomId: number;
  currentRoomLocked: boolean;
  teleportableIds: readonly number[];
  selectedTeleportRoomId: number | null;
  gamepadConnected: boolean;
}

function drawFullMapCanvas(ctx: CanvasRenderingContext2D, state: FullMapRenderState): void {
  traceRoundedRect(ctx, 2, 2, FULL_MAP_W - 4, FULL_MAP_H - 4, 14);
  ctx.fillStyle = "rgba(12, 16, 26, 0.96)";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#64748B";
  ctx.stroke();

  // Title
  ctx.font = `900 24px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FACC15";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `CHAMBER ${String(state.chamber)} — ${CHAMBER_NAMES[state.chamber].toUpperCase()}`,
    FULL_MAP_W / 2,
    34,
  );

  // Status subtitle
  ctx.font = `700 14px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.currentRoomLocked ? "#F87171" : "#38BDF8";
  const statusMsg = state.currentRoomLocked
    ? "ROOM LOCKED — CLEAR ALL ENEMIES BEFORE TELEPORTING"
    : state.teleportableIds.length > 0
      ? "SELECT ANY UNLOCKED TELEPORTER PAD TO FAST-TRAVEL"
      : "NO TELEPORTERS DISCOVERED YET";
  ctx.fillText(statusMsg, FULL_MAP_W / 2, 62);

  // Map Area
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
  const teleportSet = new Set<number>(state.teleportableIds);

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

  const areaLeft = 48;
  const areaTop = 88;
  const areaW = FULL_MAP_W - 96;
  const areaH = 304;

  traceRoundedRect(ctx, areaLeft - 12, areaTop - 8, areaW + 24, areaH + 16, 10);
  ctx.fillStyle = "rgba(7, 10, 16, 0.85)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  ctx.stroke();

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(112, areaW / spanX);
    const stepY = Math.min(82, areaH / spanY);
    const cellW = Math.max(46, Math.min(82, stepX * 0.72));
    const cellH = Math.max(34, Math.min(54, stepY * 0.72));

    const totalW = (spanX - 1) * stepX + cellW;
    const totalH = (spanY - 1) * stepY + cellH;
    const originX = areaLeft + (areaW - totalW) / 2 + cellW / 2;
    const originY = areaTop + (areaH - totalH) / 2 + cellH / 2;

    const getCenter = (r: RoomData): { readonly x: number; readonly y: number } => ({
      x: originX + (r.gridX - minGX) * stepX,
      y: originY + (r.gridY - minGY) * stepY,
    });

    // Draw corridors
    ctx.strokeStyle = "rgba(148, 163, 184, 0.65)";
    ctx.lineWidth = 5;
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
      const isTeleportable = teleportSet.has(room.id);
      const isSelectedTarget = room.id === state.selectedTeleportRoomId;

      traceRoundedRect(ctx, rx, ry, cellW, cellH, 7);
      ctx.fillStyle = isCurrent
        ? "#0284C7"
        : !room.visited
          ? "#172033"
          : room.kind === "boss"
            ? "#7F1D1D"
            : room.kind === "shop"
              ? "#166534"
              : room.kind === "chest"
                ? "#854D0E"
                : "#334155";
      ctx.fill();

      ctx.lineWidth = isSelectedTarget ? 3.5 : isCurrent ? 2.5 : 1.75;
      ctx.strokeStyle = isSelectedTarget
        ? "#FACC15"
        : isCurrent
          ? "#FFFFFF"
          : isTeleportable
            ? "#38BDF8"
            : "#64748B";
      ctx.stroke();

      // Label inside room
      const label = !room.visited
        ? room.kind === "boss"
          ? "BOSS"
          : "?"
        : room.kind === "entry"
          ? "ENTRY"
          : room.kind === "shop"
            ? "SHOP"
            : room.kind === "chest"
              ? "CHEST"
              : room.kind === "boss"
                ? room.elevatorOpen
                  ? "ELEV"
                  : "BOSS"
                : isCurrent
                  ? "YOU"
                  : "ROOM";

      ctx.font = `800 12px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#F8FAFC";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, c.x, c.y - (isTeleportable ? 6 : 0));

      if (isTeleportable) {
        ctx.font = `700 10px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = isSelectedTarget ? "#FDE047" : "#7DD3FC";
        ctx.fillText(isSelectedTarget ? "◆ WARP" : "◆ PAD", c.x, c.y + 10);
      }
    }
  }

  // Color-coded legend row
  const legendEntries: readonly {
    readonly color: string;
    readonly shape: "square" | "diamond";
    readonly label: string;
  }[] = [
    { color: "#0284C7", shape: "square", label: "Current" },
    { color: "#CA8A04", shape: "square", label: "Chest" },
    { color: "#16A34A", shape: "square", label: "Bello's Shop" },
    { color: "#DC2626", shape: "square", label: "Boss" },
    { color: "#38BDF8", shape: "diamond", label: "Teleporter" },
  ];
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const swatchSize = 9;
  const swatchGap = 6;
  const itemGap = 20;
  let totalLegendW = 0;
  for (let i = 0; i < legendEntries.length; i += 1) {
    const entry = legendEntries[i];
    if (!entry) continue;
    totalLegendW += swatchSize + swatchGap + ctx.measureText(entry.label).width;
    if (i < legendEntries.length - 1) {
      totalLegendW += itemGap;
    }
  }
  let lx = (FULL_MAP_W - totalLegendW) / 2;
  const ly = 418;
  for (const entry of legendEntries) {
    ctx.fillStyle = entry.color;
    if (entry.shape === "diamond") {
      const cx = lx + swatchSize / 2;
      ctx.beginPath();
      ctx.moveTo(cx, ly - 5);
      ctx.lineTo(cx + 5, ly);
      ctx.lineTo(cx, ly + 5);
      ctx.lineTo(cx - 5, ly);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(lx, ly - swatchSize / 2, swatchSize, swatchSize);
    }
    lx += swatchSize + swatchGap;
    ctx.fillStyle = "#CBD5E1";
    ctx.fillText(entry.label, lx, ly + 0.5);
    lx += ctx.measureText(entry.label).width + itemGap;
  }

  // Controls hint row
  const hints = state.gamepadConnected ? MAP_HINTS_GAMEPAD : MAP_HINTS_KEYBOARD;
  drawInlineHintLine(ctx, hints, FULL_MAP_W / 2, 446, {
    fontSize: 13,
    bold: true,
    color: "#94A3B8",
    align: "center",
    glyphHeight: 19,
  });
}

interface SelectCardSlot {
  readonly id: GungeoneerId;
  readonly root: Actor;
  canvas: Canvas | null;
  readonly portrait: Actor;
  readonly pointer: PointerClickHandle;
  selected: boolean;
}

export class GungeonOverlays {
  private readonly atlas: GungeonSpriteAtlas;
  private readonly callbacks: OverlayCallbacks;
  private readonly nonLabelGraphicActors: Actor[] = [];

  // Shared Pause + Game Over Overlay
  private readonly pauseGameOver: PauseGameOverOverlay;

  // 1. Breach / Character Select Overlay
  private readonly selectBackdrop: Actor;
  private readonly selectHeaderActor: Actor;
  private selectHeaderCanvas: Canvas | null = null;
  private readonly selectCards: SelectCardSlot[] = [];
  private readonly selectDescendBtn: UiButtonHandle;
  private readonly selectLauncherBtn: UiButtonHandle;
  private readonly selectHintActor: Actor;
  private selectHintCanvas: Canvas | null = null;
  private selectRecords: GungeonRecords = {
    bestScore: 0,
    bestChamber: 1,
    totalKills: 0,
    runsWon: 0,
    masterRoundsBest: 0,
  };
  private selectGamepadConnected = false;
  private selectButtonFocusIndex = 0;

  // 2. Boss Intro Splash Banner
  private readonly bossIntroBackdrop: Actor;
  private readonly bossRibbonActor: Actor;
  private bossRibbonCanvas: Canvas | null = null;
  private readonly bossPortraitPrimary: Actor;
  private readonly bossPortraitSecondary: Actor;
  private readonly bossRibbonState: BossRibbonState = {
    title: "",
    subtitle: "",
    gamepadConnected: false,
  };

  // 3. Full Map / Teleporter Fast-Travel Overlay
  private readonly mapBackdrop: Actor;
  private readonly mapModalActor: Actor;
  private mapModalCanvas: Canvas | null = null;
  private readonly mapTeleportBtn: UiButtonHandle;
  private readonly mapCloseBtn: UiButtonHandle;
  private readonly mapState: FullMapRenderState = {
    chamber: 1,
    rooms: [],
    currentRoomId: 0,
    currentRoomLocked: false,
    teleportableIds: [],
    selectedTeleportRoomId: null,
    gamepadConnected: false,
  };
  private selectedTeleportIndex = 0;
  private mapButtonFocusIndex = 0;

  // 4. Victory Overlay
  private readonly victoryBackdrop: Actor;
  private readonly victoryActors: Actor[] = [];
  private readonly victoryScoreLabel: Label;
  private readonly victoryBestLabel: Label;
  private readonly victoryLine3Label: Label;
  private readonly victoryLine4Label: Label;
  private readonly victoryPlayAgainBtn: UiButtonHandle;
  private readonly victoryLauncherBtn: UiButtonHandle;
  private victoryFocusIndex = 0;

  // State diff caches
  private activePhase: GamePhase | null = null;
  private lastSelectedGungeoneer: GungeoneerId = "marine";
  private selectHeaderSynced = false;
  private lastRecordsBestScore = -1;
  private lastRecordsBestChamber = -1;
  private lastRecordsRunsWon = -1;
  private lastRecordsMasterRounds = -1;
  private selectCardsSynced = false;
  private lastSelectHintGamepad: boolean | null = null;

  private bossIntroSynced = false;
  private lastBossIntroChamber: 1 | 2 | 3 = 1;
  private lastBossIntroTitle = "";
  private lastBossIntroSubtitle = "";
  private lastBossIntroGamepad: boolean | null = null;

  private mapCanvasSynced = false;
  private lastMapChamber: 1 | 2 | 3 | null = null;
  private lastMapRoomId = -1;
  private lastMapCurrentRoomLocked: boolean | null = null;
  private lastMapRooms: readonly RoomData[] | null = null;
  private lastMapFlagsLo = -1;
  private lastMapFlagsHi = -1;
  private readonly lastMapTeleportableIds: number[] = [];
  private lastMapSelectedId: number | null = null;
  private lastMapGamepad: boolean | null = null;

  private lastGameOverOverlayShown = false;
  private lastVictoryOverlayShown = false;

  constructor(
    scene: Scene,
    atlas: GungeonSpriteAtlas,
    width: number,
    height: number,
    callbacks: OverlayCallbacks,
  ) {
    this.atlas = atlas;
    this.callbacks = callbacks;

    // --- 1. Breach Character Select ---
    this.selectBackdrop = createDimBackdropActor({
      name: "gungeon-select-backdrop",
      width,
      height,
      color: COLOR_BREACH_DIM,
      z: 55,
      coordPlane: CoordPlane.Screen,
    });
    this.selectBackdrop.graphics.isVisible = false;
    scene.add(this.selectBackdrop);

    this.selectHeaderActor = new Actor({
      name: "gungeon-select-header",
      pos: vec(width / 2, 76),
      z: 56,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectHeaderActor, { screenSpace: true });
    this.selectHeaderActor.graphics.isVisible = false;
    scene.add(this.selectHeaderActor);
    this.nonLabelGraphicActors.push(this.selectHeaderActor);

    const totalCardsW =
      GUNGEONEER_IDS.length * SELECT_CARD_W + (GUNGEONEER_IDS.length - 1) * SELECT_CARD_GAP;
    const startX = (width - totalCardsW) / 2 + SELECT_CARD_W / 2;
    const cardY = 344;

    for (let i = 0; i < GUNGEONEER_IDS.length; i += 1) {
      const id = GUNGEONEER_IDS[i];
      if (!id) continue;
      const cx = startX + i * (SELECT_CARD_W + SELECT_CARD_GAP);

      const root = new Actor({
        name: `gungeon-select-card-${id}`,
        pos: vec(cx, cardY),
        width: SELECT_CARD_W,
        height: SELECT_CARD_H,
        z: 57,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(root, { screenSpace: true, keepPointer: true });
      root.graphics.isVisible = false;
      scene.add(root);
      this.nonLabelGraphicActors.push(root);

      const portrait = new Actor({
        name: `gungeon-select-portrait-${id}`,
        pos: vec(cx, cardY - SELECT_CARD_H / 2 + 138),
        z: 58,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(portrait, { screenSpace: true });
      portrait.scale.setTo(2.15, 2.15);
      portrait.graphics.use(this.atlas.getGungeoneerGraphic(id, false, 0));
      portrait.graphics.isVisible = false;
      scene.add(portrait);
      this.nonLabelGraphicActors.push(portrait);

      const pointer = bindPointerClick(root, {
        isEnabled: () => this.activePhase === "select",
        onHover: () => {
          this.setSelectButtonFocus(0);
          if (this.lastSelectedGungeoneer !== id) {
            this.callbacks.onSelectGungeoneer(id);
          }
        },
        onClick: () => {
          this.setSelectButtonFocus(0);
          if (this.lastSelectedGungeoneer === id) {
            this.callbacks.onStartRun(id);
          } else {
            this.callbacks.onSelectGungeoneer(id);
          }
        },
      });

      this.selectCards.push({
        id,
        root,
        canvas: null,
        portrait,
        pointer,
        selected: id === "marine",
      });
    }

    this.selectDescendBtn = createUiButton({
      text: "Descend Into Gungeon",
      pos: vec(width / 2 - 156, 594),
      width: 280,
      height: 54,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 21,
      z: 58,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "select",
      onHover: () => {
        this.setSelectButtonFocus(0);
      },
      onClick: () => {
        this.callbacks.onStartRun(this.lastSelectedGungeoneer);
      },
    });
    this.selectDescendBtn.setFocused(true);
    this.selectDescendBtn.setVisible(false);
    scene.add(this.selectDescendBtn.actor);

    this.selectLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width / 2 + 156, 594),
      width: 240,
      height: 54,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 21,
      z: 58,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "select",
      onHover: () => {
        this.setSelectButtonFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.selectLauncherBtn.setFocused(false);
    this.selectLauncherBtn.setVisible(false);
    scene.add(this.selectLauncherBtn.actor);

    this.selectHintActor = new Actor({
      name: "gungeon-select-hints",
      pos: vec(width / 2, 668),
      z: 57,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectHintActor, { screenSpace: true });
    this.selectHintActor.graphics.isVisible = false;
    scene.add(this.selectHintActor);
    this.nonLabelGraphicActors.push(this.selectHintActor);

    // --- 2. Boss Intro Splash Banner ---
    this.bossIntroBackdrop = createDimBackdropActor({
      name: "gungeon-boss-intro-backdrop",
      width,
      height,
      color: COLOR_BOSS_INTRO_DIM,
      z: 64,
      coordPlane: CoordPlane.Screen,
    });
    this.bossIntroBackdrop.graphics.isVisible = false;
    scene.add(this.bossIntroBackdrop);

    this.bossRibbonActor = new Actor({
      name: "gungeon-boss-intro-ribbon",
      pos: vec(width / 2, height / 2),
      z: 65,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossRibbonActor, { screenSpace: true });
    this.bossRibbonActor.graphics.isVisible = false;
    scene.add(this.bossRibbonActor);
    this.nonLabelGraphicActors.push(this.bossRibbonActor);

    this.bossPortraitPrimary = new Actor({
      name: "gungeon-boss-portrait-primary",
      pos: vec(290, height / 2),
      z: 66,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossPortraitPrimary, { screenSpace: true });
    this.bossPortraitPrimary.scale.setTo(1.75, 1.75);
    this.bossPortraitPrimary.graphics.isVisible = false;
    scene.add(this.bossPortraitPrimary);
    this.nonLabelGraphicActors.push(this.bossPortraitPrimary);

    this.bossPortraitSecondary = new Actor({
      name: "gungeon-boss-portrait-secondary",
      pos: vec(355, height / 2 + 8),
      z: 66,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossPortraitSecondary, { screenSpace: true });
    this.bossPortraitSecondary.scale.setTo(1.5, 1.5);
    this.bossPortraitSecondary.graphics.isVisible = false;
    scene.add(this.bossPortraitSecondary);
    this.nonLabelGraphicActors.push(this.bossPortraitSecondary);

    // --- 3. Full Map / Teleporter Fast-Travel Overlay ---
    this.mapBackdrop = createDimBackdropActor({
      name: "gungeon-map-backdrop",
      width,
      height,
      color: COLOR_MODAL_DIM,
      z: 58,
      coordPlane: CoordPlane.Screen,
    });
    this.mapBackdrop.graphics.isVisible = false;
    scene.add(this.mapBackdrop);

    this.mapModalActor = new Actor({
      name: "gungeon-map-modal",
      pos: vec(width / 2, 324),
      z: 59,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.mapModalActor, { screenSpace: true });
    this.mapModalActor.graphics.isVisible = false;
    scene.add(this.mapModalActor);
    this.nonLabelGraphicActors.push(this.mapModalActor);

    this.mapTeleportBtn = createUiButton({
      text: "Teleport",
      pos: vec(width / 2 - 140, 616),
      width: 240,
      height: 54,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 21,
      z: 60,
      coordPlane: CoordPlane.Screen,
      isEnabled: () =>
        this.activePhase === "map" &&
        !this.mapState.currentRoomLocked &&
        this.mapState.selectedTeleportRoomId !== null &&
        this.mapState.selectedTeleportRoomId !== this.mapState.currentRoomId,
      onHover: () => {
        this.setMapButtonFocus(0);
      },
      onClick: () => {
        if (
          !this.mapState.currentRoomLocked &&
          this.mapState.selectedTeleportRoomId !== null &&
          this.mapState.selectedTeleportRoomId !== this.mapState.currentRoomId
        ) {
          this.callbacks.onTeleportRoom(this.mapState.selectedTeleportRoomId);
        }
      },
    });
    this.mapTeleportBtn.setVisible(false);
    scene.add(this.mapTeleportBtn.actor);

    this.mapCloseBtn = createUiButton({
      text: "Close Map",
      pos: vec(width / 2 + 140, 616),
      width: 240,
      height: 54,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 21,
      z: 60,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "map",
      onHover: () => {
        this.setMapButtonFocus(1);
      },
      onClick: () => {
        this.callbacks.onCloseMap();
      },
    });
    this.mapCloseBtn.setVisible(false);
    scene.add(this.mapCloseBtn.actor);
    this.setMapButtonFocus(0);

    // --- 4. Shared Pause & Game Over Overlay ---
    this.pauseGameOver = new PauseGameOverOverlay({
      scene,
      width,
      height,
      gameOverTitle: "YOU DIED",
      line3Color: COLOR_LINE3_ACCENT,
      createControlsCard: createGungeonPauseControlsCanvas,
      createTipsCard: createGungeonPauseTipsCanvas,
      callbacks: {
        onResume: callbacks.onResume,
        onRestart: callbacks.onRestart,
        onReturnToLauncher: callbacks.onReturnToLauncher,
      },
    });

    // --- 5. Dedicated Victory Overlay ---
    this.victoryBackdrop = createDimBackdropActor({
      name: "gungeon-victory-backdrop",
      width,
      height,
      color: COLOR_MODAL_DIM,
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    this.victoryBackdrop.graphics.isVisible = false;
    scene.add(this.victoryBackdrop);

    const victoryTitle = createUiLabel({
      text: "GUNGEON CONQUERED!",
      pos: vec(width / 2, 154),
      size: 52,
      bold: true,
      color: COLOR_VICTORY_TITLE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(victoryTitle, { screenSpace: true });
    victoryTitle.graphics.isVisible = false;
    scene.add(victoryTitle);
    this.victoryActors.push(victoryTitle);

    const victorySub = createUiLabel({
      text: "THE PAST HAS BEEN SHOT",
      pos: vec(width / 2, 206),
      size: 20,
      bold: true,
      color: COLOR_VICTORY_SUB,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(victorySub, { screenSpace: true });
    victorySub.graphics.isVisible = false;
    scene.add(victorySub);
    this.victoryActors.push(victorySub);

    const victoryCard = new Actor({
      name: "gungeon-victory-card",
      pos: vec(width / 2, 354),
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(victoryCard, { screenSpace: true });
    victoryCard.graphics.use(
      new Rectangle({
        width: 620,
        height: 206,
        color: COLOR_CARD_BG,
        strokeColor: COLOR_VICTORY_STROKE,
        lineWidth: 2.5,
      }),
    );
    victoryCard.graphics.isVisible = false;
    scene.add(victoryCard);
    this.victoryActors.push(victoryCard);
    this.nonLabelGraphicActors.push(victoryCard);

    this.victoryScoreLabel = createUiLabel({
      text: "",
      pos: vec(width / 2, 294),
      size: 30,
      bold: true,
      color: COLOR_SCORE_GOLD,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.victoryScoreLabel, { screenSpace: true });
    this.victoryScoreLabel.graphics.isVisible = false;
    scene.add(this.victoryScoreLabel);
    this.victoryActors.push(this.victoryScoreLabel);

    this.victoryBestLabel = createUiLabel({
      text: "",
      pos: vec(width / 2, 336),
      size: 20,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.victoryBestLabel, { screenSpace: true });
    this.victoryBestLabel.graphics.isVisible = false;
    scene.add(this.victoryBestLabel);
    this.victoryActors.push(this.victoryBestLabel);

    this.victoryLine3Label = createUiLabel({
      text: "",
      pos: vec(width / 2, 376),
      size: 20,
      bold: true,
      color: COLOR_LINE3_ACCENT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.victoryLine3Label, { screenSpace: true });
    this.victoryLine3Label.graphics.isVisible = false;
    scene.add(this.victoryLine3Label);
    this.victoryActors.push(this.victoryLine3Label);

    this.victoryLine4Label = createUiLabel({
      text: "",
      pos: vec(width / 2, 416),
      size: 19,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.victoryLine4Label, { screenSpace: true });
    this.victoryLine4Label.graphics.isVisible = false;
    scene.add(this.victoryLine4Label);
    this.victoryActors.push(this.victoryLine4Label);

    this.victoryPlayAgainBtn = createUiButton({
      text: "Play Again",
      pos: vec(width / 2 - 140, 534),
      width: 240,
      height: 56,
      color: COLOR_BTN_GOLD,
      selectedColor: COLOR_BTN_GOLD_FOCUSED,
      strokeColor: COLOR_BTN_GOLD_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "victory",
      onHover: () => {
        this.setVictoryFocus(0);
      },
      onClick: () => {
        this.callbacks.onRestart();
      },
    });
    this.victoryPlayAgainBtn.setVisible(false);
    scene.add(this.victoryPlayAgainBtn.actor);

    this.victoryLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width / 2 + 140, 534),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "victory",
      onHover: () => {
        this.setVictoryFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.victoryLauncherBtn.setVisible(false);
    scene.add(this.victoryLauncherBtn.actor);
    this.setVictoryFocus(0);
  }

  getPauseFocusIndex(): number {
    return this.pauseGameOver.getPauseFocusIndex();
  }

  setPauseFocus(index: number): void {
    this.pauseGameOver.setPauseFocus(index);
  }

  getGameOverFocusIndex(): number {
    return this.pauseGameOver.getGameOverFocusIndex();
  }

  setGameOverFocus(index: number): void {
    this.pauseGameOver.setGameOverFocus(index);
  }

  forceRefreshSprites(): void {
    for (const card of this.selectCards) {
      card.portrait.graphics.use(this.atlas.getGungeoneerGraphic(card.id, false, 0));
    }
    if (this.activePhase === "boss-intro") {
      this.refreshBossIntroPortraits(this.lastBossIntroChamber);
    }
  }

  resetPointers(): void {
    this.pauseGameOver.resetPointers();
    for (const card of this.selectCards) {
      card.pointer.resetPointer();
    }
    this.selectDescendBtn.resetPointer();
    this.selectLauncherBtn.resetPointer();
    this.mapTeleportBtn.resetPointer();
    this.mapCloseBtn.resetPointer();
    this.victoryPlayAgainBtn.resetPointer();
    this.victoryLauncherBtn.resetPointer();
  }

  sync(sim: GungeonSimulation, records: GungeonRecords, gamepadConnected: boolean): void {
    const phaseChanged = sim.phase !== this.activePhase;
    if (phaseChanged) {
      this.activePhase = sim.phase;
      this.applyPhaseVisibility(sim.phase);
      if (sim.phase === "select") {
        this.setSelectButtonFocus(0);
      } else if (sim.phase === "map") {
        const teleportRooms = sim.getTeleportableRooms();
        const otherIdx = teleportRooms.findIndex((r) => r.id !== sim.currentRoomId);
        this.selectedTeleportIndex = otherIdx >= 0 ? otherIdx : 0;
        const canWarp = !sim.getCurrentRoom().locked && otherIdx >= 0;
        this.setMapButtonFocus(canWarp ? 0 : 1);
      } else if (sim.phase === "victory") {
        this.setVictoryFocus(0);
      } else if (sim.phase === "paused") {
        this.pauseGameOver.setPauseFocus(0);
      } else if (sim.phase === "gameover") {
        this.pauseGameOver.setGameOverFocus(0);
      }
    }

    if (sim.phase === "select") {
      this.syncSelect(sim, records, gamepadConnected);
    } else if (sim.phase === "boss-intro") {
      this.syncBossIntro(sim, gamepadConnected);
    } else if (sim.phase === "map") {
      this.syncFullMap(sim, gamepadConnected);
    }

    // Shared Pause & Game Over Overlay sync
    const showPause = sim.phase === "paused";
    const showGameOver = sim.phase === "gameover";
    if (showGameOver && !this.lastGameOverOverlayShown) {
      this.lastGameOverOverlayShown = true;
      const best = Math.max(records.bestScore, sim.score);
      const killedBy = sim.killedBy.length > 0 ? sim.killedBy.toUpperCase() : "THE GUNGEON";
      this.pauseGameOver.sync({
        showPause: false,
        showGameOver: true,
        scoreText: `SCORE  ${SCORE_FORMATTER.format(Math.floor(sim.score))}`,
        bestText: `BEST  ${SCORE_FORMATTER.format(Math.floor(best))}`,
        line3Text: `CH ${String(sim.floor.chamber)} · ${CHAMBER_NAMES[sim.floor.chamber].toUpperCase()}  ·  ROUNDS ${String(sim.masterRounds)}`,
        line4Text: `KILLED BY ${killedBy}  ·  KILLS ${String(sim.kills)}  ·  TIME ${formatRunTime(sim.runTimeSec)}`,
      });
    } else if (!showGameOver) {
      this.lastGameOverOverlayShown = false;
      this.pauseGameOver.sync({
        showPause,
        showGameOver: false,
      });
    }

    // Victory Overlay sync
    const showVictory = sim.phase === "victory";
    if (showVictory && !this.lastVictoryOverlayShown) {
      this.lastVictoryOverlayShown = true;
      const best = Math.max(records.bestScore, sim.score);
      const hero = GUNGEONEERS[sim.player.gungeoneerId].name.toUpperCase();
      this.victoryScoreLabel.text = `SCORE  ${SCORE_FORMATTER.format(Math.floor(sim.score))}`;
      this.victoryBestLabel.text = `BEST  ${SCORE_FORMATTER.format(Math.floor(best))}`;
      this.victoryLine3Label.text = `${hero}  ·  BOSSES ${String(sim.bossesSlain)}  ·  MASTER ROUNDS ${String(sim.masterRounds)}`;
      this.victoryLine4Label.text = `KILLS ${String(sim.kills)}  ·  CLEAR TIME ${formatRunTime(sim.runTimeSec)}`;
    } else if (!showVictory) {
      this.lastVictoryOverlayShown = false;
    }
  }

  handleInput(
    sim: GungeonSimulation,
    input: InputReader,
    uiSounds: UiSoundEffects | undefined,
  ): void {
    if (sim.phase === "select") {
      this.handleSelectInput(sim, input, uiSounds);
      return;
    }

    if (sim.phase === "map") {
      this.handleMapInput(sim, input, uiSounds);
      return;
    }

    if (sim.phase === "paused") {
      // On Xbox Gamepad, Menu/Start sets `pause` (not `cancel`), so allow Menu to resume cleanly
      if (input.justPressed("pause") && !input.justPressed("cancel")) {
        uiSounds?.playBack();
        this.callbacks.onResume();
        return;
      }
      handlePauseOverlayInput(
        input,
        this.pauseGameOver,
        uiSounds,
        this.callbacks.onResume,
        this.callbacks.onReturnToLauncher,
      );
      return;
    }

    if (sim.phase === "gameover") {
      handleGameOverOverlayInput(
        input,
        this.pauseGameOver,
        uiSounds,
        this.callbacks.onRestart,
        this.callbacks.onReturnToLauncher,
      );
      return;
    }

    if (sim.phase === "victory") {
      this.handleVictoryInput(input, uiSounds);
    }
  }

  dispose(): void {
    this.pauseGameOver.dispose();
    for (const card of this.selectCards) {
      card.pointer.dispose();
    }
    this.selectDescendBtn.dispose();
    this.selectLauncherBtn.dispose();
    this.mapTeleportBtn.dispose();
    this.mapCloseBtn.dispose();
    this.victoryPlayAgainBtn.dispose();
    this.victoryLauncherBtn.dispose();

    this.releaseSelectCanvases();
    this.releaseBossIntroCanvas();
    this.releaseMapCanvas();
    detachNonLabelGraphics(this.nonLabelGraphicActors);
  }

  private ensureSelectCanvases(): void {
    if (this.selectHeaderCanvas === null) {
      this.selectHeaderCanvas = createCrispCanvas({
        width: SELECT_HEADER_W,
        height: SELECT_HEADER_H,
        cache: true,
        draw: (ctx) => {
          drawSelectHeaderCanvas(ctx, this.selectRecords);
        },
      });
      this.selectHeaderActor.graphics.use(this.selectHeaderCanvas);
    }

    for (const card of this.selectCards) {
      if (card.canvas === null) {
        card.canvas = createCrispCanvas({
          width: SELECT_CARD_W,
          height: SELECT_CARD_H,
          cache: true,
          draw: (ctx) => {
            drawGungeoneerCardCanvas(ctx, card.id, card.selected);
          },
        });
        card.root.graphics.use(card.canvas);
      }
    }

    if (this.selectHintCanvas === null) {
      this.selectHintCanvas = createCrispCanvas({
        width: SELECT_HINT_W,
        height: SELECT_HINT_H,
        cache: true,
        draw: (ctx) => {
          const tokens = this.selectGamepadConnected ? SELECT_HINTS_GAMEPAD : SELECT_HINTS_KEYBOARD;
          drawInlineHintLine(ctx, tokens, SELECT_HINT_W / 2, SELECT_HINT_H / 2, {
            fontSize: 15,
            bold: true,
            color: "#CBD5E1",
            align: "center",
            glyphHeight: 22,
          });
        },
      });
      this.selectHintActor.graphics.use(this.selectHintCanvas);
    }
  }

  private releaseSelectCanvases(): void {
    if (this.selectHeaderCanvas !== null) {
      this.selectHeaderActor.graphics.remove("default");
      this.selectHeaderCanvas = null;
    }
    for (const card of this.selectCards) {
      if (card.canvas !== null) {
        card.root.graphics.remove("default");
        card.canvas = null;
      }
    }
    if (this.selectHintCanvas !== null) {
      this.selectHintActor.graphics.remove("default");
      this.selectHintCanvas = null;
    }
    this.selectHeaderSynced = false;
    this.selectCardsSynced = false;
    this.lastSelectHintGamepad = null;
  }

  private ensureBossIntroCanvas(): void {
    if (this.bossRibbonCanvas === null) {
      this.bossRibbonCanvas = createCrispCanvas({
        width: BOSS_RIBBON_W,
        height: BOSS_RIBBON_H,
        cache: true,
        draw: (ctx) => {
          drawBossRibbonCanvas(ctx, this.bossRibbonState);
        },
      });
      this.bossRibbonActor.graphics.use(this.bossRibbonCanvas);
    }
  }

  private releaseBossIntroCanvas(): void {
    if (this.bossRibbonCanvas !== null) {
      this.bossRibbonActor.graphics.remove("default");
      this.bossRibbonCanvas = null;
    }
    this.bossIntroSynced = false;
    this.lastBossIntroGamepad = null;
  }

  private ensureMapCanvas(): void {
    if (this.mapModalCanvas === null) {
      this.mapModalCanvas = createCrispCanvas({
        width: FULL_MAP_W,
        height: FULL_MAP_H,
        cache: true,
        draw: (ctx) => {
          drawFullMapCanvas(ctx, this.mapState);
        },
      });
      this.mapModalActor.graphics.use(this.mapModalCanvas);
    }
  }

  private releaseMapCanvas(): void {
    if (this.mapModalCanvas !== null) {
      this.mapModalActor.graphics.remove("default");
      this.mapModalCanvas = null;
    }
    this.mapCanvasSynced = false;
    this.mapState.rooms = [];
    this.mapState.teleportableIds = [];
    this.lastMapRooms = null;
    this.lastMapTeleportableIds.length = 0;
  }

  private applyPhaseVisibility(phase: GamePhase): void {
    const showSelect = phase === "select";
    if (showSelect) {
      this.ensureSelectCanvases();
    } else {
      this.releaseSelectCanvases();
    }
    this.selectBackdrop.graphics.isVisible = showSelect;
    this.selectHeaderActor.graphics.isVisible = showSelect;
    this.selectHintActor.graphics.isVisible = showSelect;
    this.selectDescendBtn.setVisible(showSelect);
    this.selectLauncherBtn.setVisible(showSelect);
    for (const card of this.selectCards) {
      card.root.graphics.isVisible = showSelect;
      card.portrait.graphics.isVisible = showSelect;
      if (!showSelect) {
        card.pointer.resetPointer();
      }
    }

    const showBossIntro = phase === "boss-intro";
    if (showBossIntro) {
      this.ensureBossIntroCanvas();
    } else {
      this.releaseBossIntroCanvas();
    }
    this.bossIntroBackdrop.graphics.isVisible = showBossIntro;
    this.bossRibbonActor.graphics.isVisible = showBossIntro;
    if (!showBossIntro) {
      this.bossPortraitPrimary.graphics.isVisible = false;
      this.bossPortraitSecondary.graphics.isVisible = false;
    }

    const showMap = phase === "map";
    if (showMap) {
      this.ensureMapCanvas();
    } else {
      this.releaseMapCanvas();
    }
    this.mapBackdrop.graphics.isVisible = showMap;
    this.mapModalActor.graphics.isVisible = showMap;
    this.mapTeleportBtn.setVisible(showMap);
    this.mapCloseBtn.setVisible(showMap);

    const showVictory = phase === "victory";
    this.victoryBackdrop.graphics.isVisible = showVictory;
    for (const actor of this.victoryActors) {
      actor.graphics.isVisible = showVictory;
    }
    this.victoryPlayAgainBtn.setVisible(showVictory);
    this.victoryLauncherBtn.setVisible(showVictory);
  }

  private syncSelect(
    sim: GungeonSimulation,
    records: GungeonRecords,
    gamepadConnected: boolean,
  ): void {
    if (
      !this.selectHeaderSynced ||
      records.bestScore !== this.lastRecordsBestScore ||
      records.bestChamber !== this.lastRecordsBestChamber ||
      records.runsWon !== this.lastRecordsRunsWon ||
      records.masterRoundsBest !== this.lastRecordsMasterRounds
    ) {
      this.selectHeaderSynced = true;
      this.lastRecordsBestScore = records.bestScore;
      this.lastRecordsBestChamber = records.bestChamber;
      this.lastRecordsRunsWon = records.runsWon;
      this.lastRecordsMasterRounds = records.masterRoundsBest;
      this.selectRecords = records;
      this.selectHeaderCanvas?.flagDirty();
    }

    if (!this.selectCardsSynced || sim.selectedGungeoneer !== this.lastSelectedGungeoneer) {
      const forceAll = !this.selectCardsSynced;
      this.selectCardsSynced = true;
      this.lastSelectedGungeoneer = sim.selectedGungeoneer;
      for (const card of this.selectCards) {
        const nextSelected = card.id === sim.selectedGungeoneer;
        if (forceAll || card.selected !== nextSelected) {
          card.selected = nextSelected;
          card.canvas?.flagDirty();
        }
      }
    }

    if (gamepadConnected !== this.lastSelectHintGamepad) {
      this.lastSelectHintGamepad = gamepadConnected;
      this.selectGamepadConnected = gamepadConnected;
      this.selectHintCanvas?.flagDirty();
    }
  }

  private syncBossIntro(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const title = sim.bossIntroTitle || "CHAMBER BOSS";
    const subtitle = sim.bossIntroSubtitle || "Prepare to Fight";
    if (
      !this.bossIntroSynced ||
      sim.floor.chamber !== this.lastBossIntroChamber ||
      title !== this.lastBossIntroTitle ||
      subtitle !== this.lastBossIntroSubtitle ||
      gamepadConnected !== this.lastBossIntroGamepad
    ) {
      this.bossIntroSynced = true;
      this.lastBossIntroChamber = sim.floor.chamber;
      this.lastBossIntroTitle = title;
      this.lastBossIntroSubtitle = subtitle;
      this.lastBossIntroGamepad = gamepadConnected;
      this.bossRibbonState.title = title;
      this.bossRibbonState.subtitle = subtitle;
      this.bossRibbonState.gamepadConnected = gamepadConnected;
      this.bossRibbonCanvas?.flagDirty();
      this.refreshBossIntroPortraits(sim.floor.chamber);
    }

    this.bossPortraitPrimary.graphics.isVisible = true;
    this.bossPortraitSecondary.graphics.isVisible = sim.floor.chamber === 2;
  }

  private refreshBossIntroPortraits(chamber: 1 | 2 | 3): void {
    if (chamber === 1) {
      this.bossPortraitPrimary.pos.x = 290;
      this.bossPortraitPrimary.graphics.use(this.atlas.getBossGraphic("bullet-king"));
    } else if (chamber === 2) {
      this.bossPortraitPrimary.pos.x = 248;
      this.bossPortraitPrimary.graphics.use(this.atlas.getBossGraphic("trigger-smiley"));
      this.bossPortraitSecondary.pos.x = 342;
      this.bossPortraitSecondary.graphics.use(this.atlas.getBossGraphic("trigger-shades"));
    } else {
      this.bossPortraitPrimary.pos.x = 290;
      this.bossPortraitPrimary.graphics.use(this.atlas.getBossGraphic("gatling-gull"));
    }
  }

  private syncFullMap(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const teleportRooms = sim.getTeleportableRooms();
    const currentRoom = sim.getCurrentRoom();
    if (teleportRooms.length > 0) {
      this.selectedTeleportIndex =
        ((this.selectedTeleportIndex % teleportRooms.length) + teleportRooms.length) %
        teleportRooms.length;
    } else {
      this.selectedTeleportIndex = 0;
    }
    const selectedTarget = teleportRooms[this.selectedTeleportIndex] ?? null;
    const selectedId = selectedTarget ? selectedTarget.id : null;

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

    let teleportListChanged = teleportRooms.length !== this.lastMapTeleportableIds.length;
    if (!teleportListChanged) {
      for (let i = 0; i < teleportRooms.length; i += 1) {
        if (teleportRooms[i]?.id !== this.lastMapTeleportableIds[i]) {
          teleportListChanged = true;
          break;
        }
      }
    }

    if (
      !this.mapCanvasSynced ||
      sim.floor.chamber !== this.lastMapChamber ||
      sim.currentRoomId !== this.lastMapRoomId ||
      currentRoom.locked !== this.lastMapCurrentRoomLocked ||
      rooms !== this.lastMapRooms ||
      roomFlagsLo !== this.lastMapFlagsLo ||
      roomFlagsHi !== this.lastMapFlagsHi ||
      teleportListChanged ||
      selectedId !== this.lastMapSelectedId ||
      gamepadConnected !== this.lastMapGamepad
    ) {
      this.mapCanvasSynced = true;
      this.lastMapChamber = sim.floor.chamber;
      this.lastMapRoomId = sim.currentRoomId;
      this.lastMapCurrentRoomLocked = currentRoom.locked;
      this.lastMapRooms = rooms;
      this.lastMapFlagsLo = roomFlagsLo;
      this.lastMapFlagsHi = roomFlagsHi;
      this.lastMapTeleportableIds.length = teleportRooms.length;
      for (let i = 0; i < teleportRooms.length; i += 1) {
        const tr = teleportRooms[i];
        if (tr) {
          this.lastMapTeleportableIds[i] = tr.id;
        }
      }
      this.lastMapSelectedId = selectedId;
      this.lastMapGamepad = gamepadConnected;

      this.mapState.chamber = sim.floor.chamber;
      this.mapState.rooms = rooms;
      this.mapState.currentRoomId = sim.currentRoomId;
      this.mapState.currentRoomLocked = currentRoom.locked;
      this.mapState.teleportableIds = this.lastMapTeleportableIds;
      this.mapState.selectedTeleportRoomId = selectedId;
      this.mapState.gamepadConnected = gamepadConnected;
      this.mapModalCanvas?.flagDirty();
    }
  }

  private setSelectButtonFocus(index: number): void {
    this.selectButtonFocusIndex = index === 1 ? 1 : 0;
    this.selectDescendBtn.setFocused(this.selectButtonFocusIndex === 0);
    this.selectLauncherBtn.setFocused(this.selectButtonFocusIndex === 1);
  }

  private setMapButtonFocus(index: number): void {
    this.mapButtonFocusIndex = index === 1 ? 1 : 0;
    this.mapTeleportBtn.setFocused(this.mapButtonFocusIndex === 0);
    this.mapCloseBtn.setFocused(this.mapButtonFocusIndex === 1);
  }

  private setVictoryFocus(index: number): void {
    this.victoryFocusIndex = index === 1 ? 1 : 0;
    this.victoryPlayAgainBtn.setFocused(this.victoryFocusIndex === 0);
    this.victoryLauncherBtn.setFocused(this.victoryFocusIndex === 1);
  }

  private handleSelectInput(
    sim: GungeonSimulation,
    input: InputReader,
    uiSounds: UiSoundEffects | undefined,
  ): void {
    const currentIndex = Math.max(0, GUNGEONEER_IDS.indexOf(sim.selectedGungeoneer));
    if (
      input.justPressed("left") ||
      input.justPressed("dpadLeft") ||
      input.justPressed("bumperLeft")
    ) {
      const nextIdx = (currentIndex - 1 + GUNGEONEER_IDS.length) % GUNGEONEER_IDS.length;
      const nextId = GUNGEONEER_IDS[nextIdx] ?? "marine";
      this.setSelectButtonFocus(0);
      this.callbacks.onSelectGungeoneer(nextId);
      uiSounds?.playMove();
    } else if (
      input.justPressed("right") ||
      input.justPressed("dpadRight") ||
      input.justPressed("bumperRight")
    ) {
      const nextIdx = (currentIndex + 1) % GUNGEONEER_IDS.length;
      const nextId = GUNGEONEER_IDS[nextIdx] ?? "marine";
      this.setSelectButtonFocus(0);
      this.callbacks.onSelectGungeoneer(nextId);
      uiSounds?.playMove();
    } else if (input.justPressed("down") || input.justPressed("up")) {
      this.setSelectButtonFocus(this.selectButtonFocusIndex === 0 ? 1 : 0);
      uiSounds?.playMove();
    } else if (input.justPressed("confirm")) {
      if (this.selectButtonFocusIndex === 1) {
        this.callbacks.onReturnToLauncher();
      } else {
        uiSounds?.playConfirm();
        this.callbacks.onStartRun(sim.selectedGungeoneer);
      }
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      // GameRuntimeShell.returnToLauncher() plays the shared back SFX
      this.callbacks.onReturnToLauncher();
    }
  }

  private handleMapInput(
    sim: GungeonSimulation,
    input: InputReader,
    uiSounds: UiSoundEffects | undefined,
  ): void {
    if (
      input.justPressed("cancel") ||
      input.justPressed("pause") ||
      input.justPressed("dpadUp") ||
      input.justPressed("dpadDown")
    ) {
      uiSounds?.playBack();
      this.callbacks.onCloseMap();
      return;
    }

    const currentRoom = sim.getCurrentRoom();
    const teleportRooms = sim.getTeleportableRooms();
    const canWarpAny = !currentRoom.locked && teleportRooms.some((r) => r.id !== sim.currentRoomId);

    if (input.justPressed("down")) {
      if (this.mapButtonFocusIndex !== 1) {
        this.setMapButtonFocus(1);
        uiSounds?.playMove();
      }
    } else if (input.justPressed("up")) {
      if (canWarpAny && this.mapButtonFocusIndex !== 0) {
        this.setMapButtonFocus(0);
        uiSounds?.playMove();
      }
    } else if (input.justPressed("left") || input.justPressed("dpadLeft")) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex =
          (this.selectedTeleportIndex - 1 + teleportRooms.length) % teleportRooms.length;
        uiSounds?.playMove();
      }
      const nextTarget = teleportRooms[this.selectedTeleportIndex];
      this.setMapButtonFocus(
        !currentRoom.locked && nextTarget && nextTarget.id !== sim.currentRoomId ? 0 : 1,
      );
    } else if (input.justPressed("right") || input.justPressed("dpadRight")) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex = (this.selectedTeleportIndex + 1) % teleportRooms.length;
        uiSounds?.playMove();
      }
      const nextTarget = teleportRooms[this.selectedTeleportIndex];
      this.setMapButtonFocus(
        !currentRoom.locked && nextTarget && nextTarget.id !== sim.currentRoomId ? 0 : 1,
      );
    } else if (input.justPressed("confirm")) {
      const target = teleportRooms[this.selectedTeleportIndex];
      if (
        this.mapButtonFocusIndex === 0 &&
        target &&
        target.id !== sim.currentRoomId &&
        !currentRoom.locked
      ) {
        uiSounds?.playConfirm();
        this.callbacks.onTeleportRoom(target.id);
      } else {
        uiSounds?.playBack();
        this.callbacks.onCloseMap();
      }
    }
  }

  private handleVictoryInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    if (input.justPressed("left") || input.justPressed("right")) {
      this.setVictoryFocus(this.victoryFocusIndex === 0 ? 1 : 0);
      uiSounds?.playMove();
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      // GameRuntimeShell.returnToLauncher() plays the shared back SFX
      this.callbacks.onReturnToLauncher();
    } else if (input.justPressed("confirm")) {
      if (this.victoryFocusIndex === 0) {
        uiSounds?.playConfirm();
        this.callbacks.onRestart();
      } else {
        this.callbacks.onReturnToLauncher();
      }
    }
  }
}
