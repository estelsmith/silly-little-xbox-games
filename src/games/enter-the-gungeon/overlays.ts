import { Actor, Color, CoordPlane, vec, type Canvas, type Scene } from "excalibur";
import type { InputReader } from "../../shared/input.ts";
import {
  PAUSE_GUIDE_CARD_HEIGHT,
  PAUSE_GUIDE_CARD_WIDTH,
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
  type PauseControlRow,
  type PauseGuideTip,
} from "../../shared/pauseGuide.ts";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import type { UiSoundEffects } from "../../shared/types.ts";
import {
  SCORE_FORMATTER,
  UI_FONT_FAMILY,
  bindPointerClick,
  createCrispCanvas,
  createDimBackdropActor,
  createUiButton,
  traceRoundedRect,
  type PointerClickHandle,
  type UiButtonHandle,
} from "../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import { ACTIVE_ITEMS, GUNGEONEERS, GUNGEONEER_IDS, GUNS, PASSIVES } from "./catalog.ts";
import { CHAMBER_NAMES } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { BossKind, GamePhase, GungeoneerId, GungeonRecords, RoomData } from "./types.ts";

export interface OverlayCallbacks {
  readonly onSelectGungeoneer: (id: GungeoneerId) => void;
  readonly onStartRun: (id: GungeoneerId) => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onTeleportRoom: (roomId: number) => void;
  readonly onCloseMap: () => void;
}

const COLOR_MODAL_DIM = Color.fromRGB(10, 8, 12, 0.82);
const COLOR_BOSS_INTRO_DIM = Color.fromRGB(8, 5, 10, 0.56);

const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_GOLD = Color.fromHex("#b45309");
const COLOR_BTN_GOLD_FOCUSED = Color.fromHex("#d97706");
const COLOR_BTN_GOLD_STROKE = Color.fromHex("#fde047");
const COLOR_BTN_SECONDARY = Color.fromHex("#3b302b");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#54453d");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#c89b54");

const SELECT_HEADER_W = 1152;
const SELECT_HEADER_H = 104;
const SELECT_CARD_W = 274;
const SELECT_CARD_H = 402;
const SELECT_CARD_GAP = 18;
const SELECT_HINT_W = 900;
const SELECT_HINT_H = 38;

const BOSS_RIBBON_W = 1280;
const BOSS_RIBBON_H = 336;

const FULL_MAP_W = 804;
const FULL_MAP_H = 478;

const CHAMBER_SCROLL_NAMES: Readonly<Record<1 | 2 | 3, string>> = {
  1: "CH I · KEEP",
  2: "CH II · PROPER",
  3: "CH III · FORGE",
};

const SCROLL_CARD_W = 696;
const SCROLL_CARD_H = 408;

const PAUSE_CONTROL_ROWS_KBM: readonly PauseControlRow[] = [
  { action: "Move", tokens: ["W A S D  /  Arrows"] },
  { action: "Aim", tokens: ["Mouse Cursor"] },
  { action: "Fire Gun", tokens: ["Left Click"] },
  { action: "Dodge Roll", tokens: ["Right Click  /  E"] },
  { action: "Interact / Flip", tokens: ["Space  /  Enter"] },
  { action: "Reload", tokens: ["R  /  X"] },
  { action: "Trigger Blank", tokens: ["Q"] },
  { action: "Active Item", tokens: ["G  /  4"] },
  { action: "Swap Gun / Map", tokens: ["Shift · F · 2   /   1 · 3"] },
];

const PAUSE_CONTROL_ROWS_XBOX: readonly PauseControlRow[] = [
  { action: "Move", tokens: [{ glyph: "LS" }] },
  { action: "Aim", tokens: [{ glyph: "RS" }] },
  { action: "Fire Gun", tokens: [{ glyph: "RT" }] },
  { action: "Dodge Roll", tokens: [{ glyph: "LT" }, "  /  ", { glyph: "B" }] },
  { action: "Interact / Flip", tokens: [{ glyph: "A" }] },
  { action: "Reload", tokens: [{ glyph: "X" }] },
  { action: "Trigger Blank", tokens: [{ glyph: "Y" }] },
  { action: "Active Item", tokens: [{ glyph: "DPAD" }, " Left  /  ", { glyph: "LS" }] },
  {
    action: "Swap Gun / Map",
    tokens: [{ glyph: "LB" }, " ", { glyph: "RB" }, "   /   ", { glyph: "DPAD" }, " Up"],
  },
];

const PAUSE_GUIDE_TIPS_KBM: readonly PauseGuideTip[] = [
  {
    title: "DODGE ROLL I-FRAMES",
    colorHex: "#fde047",
    line1: ["Press Right Click or E to leap through bullets & over pits."],
    line2: ["Reloading continues mid-roll; watch your landing recovery!"],
  },
  {
    title: "TABLES, BLANKS & ACTIVES",
    colorHex: "#38bdf8",
    line1: ["Press Space near tables for one-way cover; Q clears all bullets."],
    line2: ["Press G to fire your Active Item — recharge by dealing damage!"],
  },
  {
    title: "CHESTS, SECRETS & BELLO",
    colorHex: "#4ade80",
    line1: ["Unlock Chests with Keys & reveal Secret Walls with Blanks."],
    line2: ["Don't shoot in Bello's Shop — 3 strikes and he closes up!"],
  },
  {
    title: "BOSSES & MASTER ROUNDS",
    colorHex: "#f472b6",
    line1: ["Defeat each Chamber Boss to unlock the Elevator down."],
    line2: ["Take 0 hits in a Boss fight for a +1 Heart Master Round!"],
  },
];

const PAUSE_GUIDE_TIPS_XBOX: readonly PauseGuideTip[] = [
  {
    title: "DODGE ROLL I-FRAMES",
    colorHex: "#fde047",
    line1: ["Press ", { glyph: "LT" }, " or ", { glyph: "B" }, " to leap through bullets & pits."],
    line2: ["Reloading persists mid-roll; watch your landing recovery!"],
  },
  {
    title: "TABLES, BLANKS & ACTIVES",
    colorHex: "#38bdf8",
    line1: [
      "Press ",
      { glyph: "A" },
      " to flip cover; ",
      { glyph: "Y" },
      " fires a room-wide Blank.",
    ],
    line2: [
      "Press ",
      { glyph: "DPAD" },
      " Left / ",
      { glyph: "LS" },
      " to trigger your Active Item.",
    ],
  },
  {
    title: "CHESTS, SECRETS & BELLO",
    colorHex: "#4ade80",
    line1: ["Spend Keys on Chests & open cracked Secret Walls with Blanks."],
    line2: ["Hold your fire in Bello's Shop — 3 strikes and he retaliates!"],
  },
  {
    title: "BOSSES & MASTER ROUNDS",
    colorHex: "#f472b6",
    line1: ["Defeat each Chamber Boss to unlock the Elevator down."],
    line2: ["Clear a Boss hitless to earn a +1 Heart Master Round!"],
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

const BOSS_SKIP_GAMEPAD: readonly InlineHintToken[] = [
  { glyph: "A" },
  " / ",
  { glyph: "B" },
  " Skip",
];
const BOSS_SKIP_KEYBOARD: readonly InlineHintToken[] = ["Space / Enter / Esc  Skip"];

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

function createGungeonPauseControlsCanvas(gamepadMode: boolean): Canvas {
  return createPauseControlsCardCanvas({
    rows: gamepadMode ? PAUSE_CONTROL_ROWS_XBOX : PAUSE_CONTROL_ROWS_KBM,
    rowStartY: 66,
    rowStepY: 35,
  });
}

function createGungeonPauseTipsCanvas(gamepadMode: boolean): Canvas {
  return createPauseTipsCardCanvas({
    tips: gamepadMode ? PAUSE_GUIDE_TIPS_XBOX : PAUSE_GUIDE_TIPS_KBM,
    titleColorHex: "#facc15",
  });
}

function formatRunTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins)}:${String(rem).padStart(2, "0")}`;
}

function fitTextToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = "…";
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}${ellipsis}`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return `${trimmed}${ellipsis}`;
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

/**
 * Draws crisp miniature pixel-art icons directly on Breach select cards — zero raw OS Unicode emojis!
 */
function drawMiniPixelHeart(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = Math.round(cx - 6);
  const y = Math.round(cy - 5);
  ctx.fillStyle = "#0E0C12";
  ctx.fillRect(x + 1, y, 4, 2);
  ctx.fillRect(x + 7, y, 4, 2);
  ctx.fillRect(x, y + 1, 12, 5);
  ctx.fillRect(x + 1, y + 6, 10, 2);
  ctx.fillRect(x + 3, y + 8, 6, 2);
  ctx.fillRect(x + 5, y + 10, 2, 1);

  ctx.fillStyle = "#E81E2B";
  ctx.fillRect(x + 1, y + 1, 4, 4);
  ctx.fillRect(x + 7, y + 1, 4, 4);
  ctx.fillRect(x + 2, y + 3, 8, 4);
  ctx.fillRect(x + 4, y + 7, 4, 2);
  ctx.fillStyle = "#FF8B94";
  ctx.fillRect(x + 2, y + 2, 2, 2);
}

function drawMiniPixelArmor(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = Math.round(cx - 5);
  const y = Math.round(cy - 6);
  ctx.fillStyle = "#0E0C12";
  ctx.fillRect(x, y, 10, 9);
  ctx.fillRect(x + 2, y + 9, 6, 2);
  ctx.fillRect(x + 4, y + 11, 2, 1);

  ctx.fillStyle = "#5DA8FF";
  ctx.fillRect(x + 1, y + 1, 8, 7);
  ctx.fillRect(x + 3, y + 8, 4, 2);
  ctx.fillStyle = "#F5C242";
  ctx.fillRect(x + 4, y + 3, 2, 4);
}

function drawMiniPixelKey(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = Math.round(cx - 6);
  const y = Math.round(cy - 5);
  ctx.fillStyle = "#0E0C12";
  ctx.fillRect(x, y + 1, 6, 6);
  ctx.fillRect(x + 5, y + 3, 7, 3);
  ctx.fillRect(x + 8, y + 6, 2, 2);
  ctx.fillRect(x + 10, y + 6, 2, 2);

  ctx.fillStyle = "#CBD5E1";
  ctx.fillRect(x + 1, y + 2, 4, 4);
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(x + 2, y + 3, 2, 2);
  ctx.fillStyle = "#E2E8F0";
  ctx.fillRect(x + 5, y + 4, 6, 1.5);
  ctx.fillRect(x + 8, y + 5, 1.5, 2);
  ctx.fillRect(x + 10, y + 5, 1.5, 2);
}

function drawBreachBackdropCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  // Warm plum-umber Breach stone courtyard floor (inspired by ref-07)
  ctx.fillStyle = "#1B1316";
  ctx.fillRect(0, 0, width, height);

  // Subtle multi-tone stone cobble grid
  const tile = 48;
  for (let row = 0; row < Math.ceil(height / tile); row += 1) {
    for (let col = 0; col < Math.ceil(width / tile); col += 1) {
      const hash = ((row * 31 + col * 17) ^ (row * 7)) & 7;
      ctx.fillStyle =
        hash === 0 ? "#24191C" : hash === 1 ? "#201619" : hash === 2 ? "#181014" : "#1D1418";
      ctx.fillRect(col * tile + 1, row * tile + 1, tile - 2, tile - 2);
    }
  }

  // Heavy upper & lower Breach stone wall courses
  ctx.fillStyle = "#2E2224";
  ctx.fillRect(0, 0, width, 42);
  ctx.fillStyle = "#3D3030";
  for (let x = 0; x < width; x += 64) {
    ctx.fillRect(x + 2, 4, 60, 16);
    ctx.fillRect(x + 18, 22, 44, 14);
  }
  ctx.fillStyle = "#120C0F";
  ctx.fillRect(0, 42, width, 6);

  ctx.fillStyle = "#2A2022";
  ctx.fillRect(0, height - 28, width, 28);
  ctx.fillStyle = "#3C3032";
  for (let x = 0; x < width; x += 56) {
    ctx.fillRect(x + 2, height - 24, 52, 20);
  }

  // Central woven burgundy & antique-gold Breach rug
  const rugX = 88;
  const rugY = 124;
  const rugW = width - 176;
  const rugH = height - 180;
  ctx.fillStyle = "rgba(74, 22, 30, 0.52)";
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.strokeStyle = "rgba(200, 155, 84, 0.42)";
  ctx.lineWidth = 3;
  ctx.strokeRect(rugX + 6, rugY + 6, rugW - 12, rugH - 12);
  ctx.lineWidth = 1;
  ctx.strokeRect(rugX + 14, rugY + 14, rugW - 28, rugH - 28);

  // Warm torchlight radial pools at the 4 corners of the Breach
  const torches: readonly [number, number][] = [
    [92, 86],
    [width - 92, 86],
    [92, height - 86],
    [width - 92, height - 86],
  ];
  for (const [tx, ty] of torches) {
    const glow = ctx.createRadialGradient(tx, ty, 8, tx, ty, 220);
    glow.addColorStop(0, "rgba(255, 148, 36, 0.34)");
    glow.addColorStop(0.45, "rgba(220, 92, 24, 0.14)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(tx - 220, ty - 220, 440, 440);

    // Wall sconce flame
    ctx.fillStyle = "#4A3A32";
    ctx.fillRect(tx - 5, ty + 2, 10, 12);
    ctx.fillStyle = "#FF7A1A";
    ctx.beginPath();
    ctx.arc(tx, ty - 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFF3A8";
    ctx.beginPath();
    ctx.arc(tx, ty - 3, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Warm vignette around edges for card readability
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    height * 0.28,
    width / 2,
    height / 2,
    width * 0.65,
  );
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(6, 4, 8, 0.56)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);
}

function drawSelectHeaderCanvas(ctx: CanvasRenderingContext2D, records: GungeonRecords): void {
  traceChamferedRect(ctx, 2, 2, SELECT_HEADER_W - 4, SELECT_HEADER_H - 4, 10);
  const grad = ctx.createLinearGradient(0, 0, 0, SELECT_HEADER_H);
  grad.addColorStop(0, "rgba(34, 24, 28, 0.94)");
  grad.addColorStop(1, "rgba(20, 15, 19, 0.95)");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#C89B54";
  ctx.stroke();

  // Inner brass trim
  traceChamferedRect(ctx, 7, 7, SELECT_HEADER_W - 14, SELECT_HEADER_H - 14, 7);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(250, 204, 21, 0.24)";
  ctx.stroke();

  // Gold title with ink shadow
  ctx.font = `900 34px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#0E0A0C";
  ctx.fillText("ENTER THE GUNGEON", 30, 39);
  ctx.fillStyle = "#FACC15";
  ctx.fillText("ENTER THE GUNGEON", 28, 37);

  ctx.font = `700 14px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#E6D5B8";
  ctx.fillText("THE BREACH  —  CHOOSE YOUR GUNGEONEER", 30, 72);

  // Right-side Records Plaque
  const recX = SELECT_HEADER_W - 392;
  traceChamferedRect(ctx, recX, 15, 368, 74, 7);
  ctx.fillStyle = "rgba(12, 9, 13, 0.82)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(200, 155, 84, 0.5)";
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

  const colW = 368 / stats.length;
  for (let i = 0; i < stats.length; i += 1) {
    const stat = stats[i];
    if (!stat) continue;
    const cx = recX + colW * (i + 0.5);
    ctx.font = `700 10px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#B8A99A";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stat.label, cx, 34);

    ctx.font = `800 19px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = stat.color;
    ctx.fillText(stat.value, cx, 62);
  }
}

function drawGungeoneerCardCanvas(
  ctx: CanvasRenderingContext2D,
  id: GungeoneerId,
  selected: boolean,
): void {
  const def = GUNGEONEERS[id];
  const passiveDef = PASSIVES[def.startingPassive];
  const activeDef = def.startingActive ? ACTIVE_ITEMS[def.startingActive] : null;

  // Warm stone-and-parchment Breach plaque
  traceChamferedRect(ctx, 2, 2, SELECT_CARD_W - 4, SELECT_CARD_H - 4, 10);
  const bgGrad = ctx.createLinearGradient(0, 0, 0, SELECT_CARD_H);
  if (selected) {
    bgGrad.addColorStop(0, "#2E2125");
    bgGrad.addColorStop(1, "#1D1519");
  } else {
    bgGrad.addColorStop(0, "#1E161B");
    bgGrad.addColorStop(1, "#140F14");
  }
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.lineWidth = selected ? 3 : 1.75;
  ctx.strokeStyle = selected ? "#FACC15" : "#5A463B";
  ctx.stroke();

  // Top class accent stripe
  ctx.fillStyle = def.accentHex;
  ctx.fillRect(14, 10, SELECT_CARD_W - 28, 5);

  // Name & Title
  ctx.font = `900 21px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = selected ? "#FFFFFF" : "#EAE0D0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(def.name.toUpperCase(), SELECT_CARD_W / 2, 34);

  ctx.font = `600 12px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#BFA98E";
  ctx.fillText(def.title, SELECT_CARD_W / 2, 53);

  // Torchlit stone portrait alcove
  traceChamferedRect(ctx, 22, 68, SELECT_CARD_W - 44, 108, 8);
  ctx.fillStyle = "#120D12";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = selected ? "#E7C178" : "#3E302B";
  ctx.stroke();

  const glow = ctx.createRadialGradient(SELECT_CARD_W / 2, 124, 6, SELECT_CARD_W / 2, 124, 58);
  glow.addColorStop(0, selected ? "rgba(255, 184, 72, 0.30)" : "rgba(200, 155, 84, 0.12)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(24, 70, SELECT_CARD_W - 48, 104);

  // Crisp pixel-art stats row (Hearts, optional Armor, Keys — ZERO raw Unicode emojis!)
  const hearts = Math.floor(def.maxHalfHearts / 2);
  const statY = 194;
  ctx.font = `800 12px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#F5ECE0";

  if (def.startingArmor > 0) {
    drawMiniPixelHeart(ctx, 36, statY);
    ctx.fillText(`${String(hearts)} HP`, 48, statY + 0.5);
    drawMiniPixelArmor(ctx, 114, statY);
    ctx.fillText(`${String(def.startingArmor)} ARM`, 125, statY + 0.5);
    drawMiniPixelKey(ctx, 196, statY);
    ctx.fillText(`${String(def.startingKeys)} KEY`, 208, statY + 0.5);
  } else {
    drawMiniPixelHeart(ctx, 64, statY);
    ctx.fillText(`${String(hearts)} Hearts`, 76, statY + 0.5);
    drawMiniPixelKey(ctx, 166, statY);
    ctx.fillText(`${String(def.startingKeys)} Key`, 178, statY + 0.5);
  }

  // 3-Slot Pixel Gear Showcase Tray (Gun | Active / Companion | Passive — sprites layered above)
  const slotY = 212;
  const slotH = 44;
  const slotW = 74;
  const slotGap = 8;
  const trayStartX = (SELECT_CARD_W - (slotW * 3 + slotGap * 2)) / 2;
  const slotLabels: readonly string[] = ["GUN", activeDef ? "ACTIVE" : "COMPANION", "PASSIVE"];

  for (let s = 0; s < 3; s += 1) {
    const sx = trayStartX + s * (slotW + slotGap);
    traceChamferedRect(ctx, sx, slotY, slotW, slotH, 5);
    ctx.fillStyle = "rgba(10, 8, 12, 0.72)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = selected ? "rgba(231, 193, 120, 0.65)" : "rgba(120, 102, 92, 0.55)";
    ctx.stroke();

    ctx.font = `700 8px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#A39384";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(slotLabels[s] ?? "", sx + slotW / 2, slotY + slotH - 6);
  }

  // Gear Text Readout
  const gunNames = def.startingGuns.map((gid) => GUNS[gid].name).join(" + ");
  ctx.font = `700 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FDE047";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(gunNames, SELECT_CARD_W / 2, 274);

  const activeText = activeDef ? activeDef.name : "Junior II Corgi";
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = activeDef ? activeDef.colorHex : "#4ADE80";
  ctx.fillText(`${activeDef ? "Active" : "Buddy"}: ${activeText}`, SELECT_CARD_W / 2, 294);

  const passiveTitle =
    !activeDef && def.startingPassive === "dog-sense" ? "Dog Sense" : passiveDef.name;
  ctx.font = `700 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = passiveDef.colorHex;
  ctx.fillText(passiveTitle, SELECT_CARD_W / 2, 316);

  ctx.font = `500 11px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#D6CBBF";
  drawWrappedText(ctx, passiveDef.subtitle, SELECT_CARD_W / 2, 336, SELECT_CARD_W - 34, 15);

  // Selected footer brass ribbon
  if (selected) {
    traceChamferedRect(ctx, 56, SELECT_CARD_H - 34, SELECT_CARD_W - 112, 24, 6);
    ctx.fillStyle = "#FACC15";
    ctx.fill();
    ctx.font = `900 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#16100C";
    ctx.fillText("SELECTED", SELECT_CARD_W / 2, SELECT_CARD_H - 21.5);
  }
}

interface BossRibbonState {
  title: string;
  subtitle: string;
  gamepadConnected: boolean;
}

function drawBossRibbonCanvas(ctx: CanvasRenderingContext2D, state: BossRibbonState): void {
  // Dramatic Enter the Gungeon comic/manga diagonal split banner
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(BOSS_RIBBON_W, 14);
  ctx.lineTo(BOSS_RIBBON_W, BOSS_RIBBON_H - 44);
  ctx.lineTo(0, BOSS_RIBBON_H - 14);
  ctx.closePath();
  const baseGrad = ctx.createLinearGradient(0, 0, BOSS_RIBBON_W, 0);
  baseGrad.addColorStop(0, "rgba(22, 14, 24, 0.97)");
  baseGrad.addColorStop(0.35, "rgba(92, 18, 30, 0.97)");
  baseGrad.addColorStop(0.75, "rgba(44, 12, 22, 0.97)");
  baseGrad.addColorStop(1, "rgba(18, 12, 20, 0.97)");
  ctx.fillStyle = baseGrad;
  ctx.fill();
  ctx.clip();

  // Diagonal crimson comic slash wedge behind boss portrait
  ctx.beginPath();
  ctx.moveTo(110, 0);
  ctx.lineTo(485, 0);
  ctx.lineTo(405, BOSS_RIBBON_H);
  ctx.lineTo(30, BOSS_RIBBON_H);
  ctx.closePath();
  ctx.fillStyle = "rgba(153, 27, 42, 0.72)";
  ctx.fill();

  // Radial comic speed lines & subtle halftone ink dots behind portrait
  const burstX = 278;
  const burstY = BOSS_RIBBON_H / 2;
  ctx.strokeStyle = "rgba(250, 204, 21, 0.22)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(burstX + Math.cos(a) * 44, burstY + Math.sin(a) * 44);
    ctx.lineTo(burstX + Math.cos(a) * 240, burstY + Math.sin(a) * 240);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(12, 8, 16, 0.34)";
  for (let dx = 460; dx < BOSS_RIBBON_W; dx += 18) {
    for (let dy = 24; dy < BOSS_RIBBON_H - 24; dy += 18) {
      const r = (dx + dy) % 36 === 0 ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Diagonal gold accent pinstripe slash
  ctx.strokeStyle = "#FACC15";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(485, 0);
  ctx.lineTo(405, BOSS_RIBBON_H);
  ctx.stroke();
  ctx.restore();

  // Outer angled gold & crimson filigree border rails
  ctx.strokeStyle = "#FACC15";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(BOSS_RIBBON_W, 14);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, BOSS_RIBBON_H - 14);
  ctx.lineTo(BOSS_RIBBON_W, BOSS_RIBBON_H - 44);
  ctx.stroke();

  ctx.strokeStyle = "#B45309";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 52);
  ctx.lineTo(BOSS_RIBBON_W, 22);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, BOSS_RIBBON_H - 22);
  ctx.lineTo(BOSS_RIBBON_W, BOSS_RIBBON_H - 52);
  ctx.stroke();

  // Giant Stylized Boss Name with Comic Ink Drop Shadow
  ctx.font = `900 62px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#0B060A";
  ctx.fillText(state.title.toUpperCase(), 492, 134);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(state.title.toUpperCase(), 488, 130);

  // Authentic EtG Subtitle Ribbon
  const subText = state.subtitle.toUpperCase();
  ctx.font = `800 24px ${UI_FONT_FAMILY}`;
  const subW = Math.min(680, Math.max(240, ctx.measureText(subText).width + 44));
  traceChamferedRect(ctx, 488, 178, subW, 42, 7);
  ctx.fillStyle = "rgba(18, 10, 14, 0.88)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#FACC15";
  ctx.stroke();

  ctx.fillStyle = "#FDE047";
  ctx.fillText(subText, 508, 200);

  // Skip hint bottom-right
  const skipTokens = state.gamepadConnected ? BOSS_SKIP_GAMEPAD : BOSS_SKIP_KEYBOARD;
  drawInlineHintLine(ctx, skipTokens, BOSS_RIBBON_W - 44, BOSS_RIBBON_H - 72, {
    fontSize: 15,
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
  // Blueprint/parchment dungeon chart aesthetic
  traceChamferedRect(ctx, 2, 2, FULL_MAP_W - 4, FULL_MAP_H - 4, 12);
  ctx.fillStyle = "rgba(14, 18, 28, 0.96)";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#C89B54";
  ctx.stroke();

  // Inner subtle blueprint frame
  traceChamferedRect(ctx, 8, 8, FULL_MAP_W - 16, FULL_MAP_H - 16, 8);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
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
  ctx.font = `700 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.currentRoomLocked ? "#F87171" : "#7DD3FC";
  const statusMsg = state.currentRoomLocked
    ? "ROOM LOCKED — CLEAR ALL ENEMIES BEFORE TELEPORTING"
    : state.teleportableIds.length > 0
      ? "SELECT ANY UNLOCKED TELEPORTER PAD TO FAST-TRAVEL"
      : "NO TELEPORTERS DISCOVERED YET";
  ctx.fillText(statusMsg, FULL_MAP_W / 2, 60);

  // Collect visible rooms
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
  const areaTop = 86;
  const areaW = FULL_MAP_W - 96;
  const areaH = 304;

  traceChamferedRect(ctx, areaLeft - 12, areaTop - 8, areaW + 24, areaH + 16, 8);
  ctx.fillStyle = "#0B1120";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.32)";
  ctx.stroke();

  // Blueprint coordinate gridlines
  ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
  ctx.lineWidth = 1;
  for (let gx = areaLeft; gx <= areaLeft + areaW; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, areaTop - 6);
    ctx.lineTo(gx, areaTop + areaH + 6);
    ctx.stroke();
  }
  for (let gy = areaTop; gy <= areaTop + areaH; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(areaLeft - 10, gy);
    ctx.lineTo(areaLeft + areaW + 10, gy);
    ctx.stroke();
  }

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(112, areaW / spanX);
    const stepY = Math.min(82, areaH / spanY);
    const cellW = Math.max(50, Math.min(84, stepX * 0.72));
    const cellH = Math.max(36, Math.min(54, stepY * 0.72));

    const totalW = (spanX - 1) * stepX + cellW;
    const totalH = (spanY - 1) * stepY + cellH;
    const originX = areaLeft + (areaW - totalW) / 2 + cellW / 2;
    const originY = areaTop + (areaH - totalH) / 2 + cellH / 2;

    const getCenter = (r: RoomData): { readonly x: number; readonly y: number } => ({
      x: originX + (r.gridX - minGX) * stepX,
      y: originY + (r.gridY - minGY) * stepY,
    });

    // Corridors (including loop shortcuts)
    ctx.strokeStyle = "rgba(148, 163, 184, 0.68)";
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

    // Rooms
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const rx = c.x - cellW / 2;
      const ry = c.y - cellH / 2;
      const isCurrent = room.id === state.currentRoomId;
      const isTeleportable = teleportSet.has(room.id);
      const isSelectedTarget = room.id === state.selectedTeleportRoomId;

      traceChamferedRect(ctx, rx, ry, cellW, cellH, 5);
      ctx.fillStyle = isCurrent
        ? "#0284C7"
        : !room.visited
          ? "#151F33"
          : room.kind === "boss"
            ? "#7F1D1D"
            : room.kind === "shop"
              ? "#166534"
              : room.kind === "chest"
                ? "#854D0E"
                : "#2A364B";
      ctx.fill();

      ctx.lineWidth = isSelectedTarget ? 3.5 : isCurrent ? 2.5 : 1.6;
      ctx.strokeStyle = isSelectedTarget
        ? "#FACC15"
        : isCurrent
          ? "#FFFFFF"
          : isTeleportable
            ? "#6BFF9C"
            : "#64748B";
      ctx.stroke();

      // Discovered Secret Wall gold crack notch
      if (room.secretWall && (room.secretWall.revealed || room.secretWall.opened)) {
        ctx.fillStyle = room.secretWall.opened ? "#FACC15" : "#FB923C";
        const sx =
          room.secretWall.dir === "west"
            ? rx - 4
            : room.secretWall.dir === "east"
              ? rx + cellW - 2
              : c.x - 3;
        const sy =
          room.secretWall.dir === "north"
            ? ry - 4
            : room.secretWall.dir === "south"
              ? ry + cellH - 2
              : c.y - 3;
        ctx.fillRect(sx, sy, 6, 6);
      }

      // Heart Dispenser tiny crimson cross badge in top-right corner of room cell
      if (room.visited && room.hasHeartDispenser) {
        ctx.fillStyle = "#F87171";
        ctx.fillRect(rx + cellW - 10, ry + 5, 6, 2);
        ctx.fillRect(rx + cellW - 8, ry + 3, 2, 6);
      }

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
        ctx.fillStyle = isSelectedTarget ? "#FDE047" : "#6BFF9C";
        ctx.fillText(isSelectedTarget ? "WARP" : "PAD", c.x, c.y + 10);
      }
    }
  }

  // Legend row
  const legendEntries: readonly {
    readonly color: string;
    readonly shape: "square" | "dot";
    readonly label: string;
  }[] = [
    { color: "#0284C7", shape: "square", label: "Current" },
    { color: "#CA8A04", shape: "square", label: "Chest" },
    { color: "#16A34A", shape: "square", label: "Bello's Shop" },
    { color: "#DC2626", shape: "square", label: "Boss" },
    { color: "#6BFF9C", shape: "dot", label: "Teleporter" },
    { color: "#FACC15", shape: "square", label: "Secret" },
  ];
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const swatchSize = 9;
  const swatchGap = 6;
  const itemGap = 18;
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
  const ly = 420;
  for (const entry of legendEntries) {
    ctx.fillStyle = entry.color;
    if (entry.shape === "dot") {
      ctx.beginPath();
      ctx.arc(lx + swatchSize / 2, ly, 4.5, 0, Math.PI * 2);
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
  drawInlineHintLine(ctx, hints, FULL_MAP_W / 2, 448, {
    fontSize: 13,
    bold: true,
    color: "#94A3B8",
    align: "center",
    glyphHeight: 19,
  });
}

interface AmmonomiconScrollState {
  isVictory: boolean;
  title: string;
  subtitle: string;
  gungeoneerName: string;
  chamberText: string;
  roomsCleared: number;
  kills: number;
  casings: number;
  bossesSlain: number;
  masterRounds: number;
  synergies: number;
  timeText: string;
  scoreText: string;
  bestText: string;
}

function drawAmmonomiconScrollCanvas(
  ctx: CanvasRenderingContext2D,
  state: AmmonomiconScrollState,
): void {
  // Warm aged Ammonomicon parchment scroll
  traceRoundedRect(ctx, 4, 4, SCROLL_CARD_W - 8, SCROLL_CARD_H - 8, 16);
  const paperGrad = ctx.createLinearGradient(0, 0, 0, SCROLL_CARD_H);
  paperGrad.addColorStop(0, "#F1DFB6");
  paperGrad.addColorStop(0.5, "#E7CFA0");
  paperGrad.addColorStop(1, "#D8BA85");
  ctx.fillStyle = paperGrad;
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = "#4A321F";
  ctx.stroke();

  // Inner ink border & brass corner pins
  traceRoundedRect(ctx, 14, 14, SCROLL_CARD_W - 28, SCROLL_CARD_H - 28, 10);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(74, 50, 31, 0.55)";
  ctx.stroke();

  const pins: readonly [number, number][] = [
    [24, 24],
    [SCROLL_CARD_W - 24, 24],
    [24, SCROLL_CARD_H - 24],
    [SCROLL_CARD_W - 24, SCROLL_CARD_H - 24],
  ];
  for (const [px, py] of pins) {
    ctx.fillStyle = "#8C6239";
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#F5D28B";
    ctx.beginPath();
    ctx.arc(px - 1, py - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wax seal emblem at top-right (crimson skull seal on Death, golden crown seal on Victory)
  const sealX = SCROLL_CARD_W - 68;
  const sealY = 64;
  ctx.fillStyle = state.isVictory ? "#B45309" : "#991B1B";
  ctx.beginPath();
  ctx.arc(sealX, sealY, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = state.isVictory ? "#FDE047" : "#FCA5A5";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = state.isVictory ? "#FEF08A" : "#FEE2E2";
  if (state.isVictory) {
    // Tiny golden crown inside wax seal
    ctx.beginPath();
    ctx.moveTo(sealX - 11, sealY + 8);
    ctx.lineTo(sealX - 11, sealY - 4);
    ctx.lineTo(sealX - 5, sealY + 1);
    ctx.lineTo(sealX, sealY - 9);
    ctx.lineTo(sealX + 5, sealY + 1);
    ctx.lineTo(sealX + 11, sealY - 4);
    ctx.lineTo(sealX + 11, sealY + 8);
    ctx.closePath();
    ctx.fill();
  } else {
    // Tiny bullet-skull inside crimson wax seal
    ctx.beginPath();
    ctx.arc(sealX, sealY - 2, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(sealX - 5, sealY + 5, 10, 5);
    ctx.fillStyle = "#7F1D1D";
    ctx.fillRect(sealX - 5, sealY - 4, 3, 3);
    ctx.fillRect(sealX + 2, sealY - 4, 3, 3);
  }

  // Header
  ctx.font = `700 11px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#785334";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("AMMONOMICON  ·  RUN CHRONICLE", SCROLL_CARD_W / 2, 34);

  ctx.font = `900 42px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.isVictory ? "#7C2D12" : "#881317";
  ctx.fillText(state.title, SCROLL_CARD_W / 2, 72);

  ctx.font = `700 15px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#4A321F";
  ctx.fillText(state.subtitle, SCROLL_CARD_W / 2, 108);

  // Horizontal ink divider
  ctx.strokeStyle = "rgba(74, 50, 31, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(46, 128);
  ctx.lineTo(SCROLL_CARD_W - 46, 128);
  ctx.stroke();

  // Score & Best highlight strip
  traceRoundedRect(ctx, 48, 140, SCROLL_CARD_W - 96, 48, 8);
  ctx.fillStyle = "rgba(74, 50, 31, 0.12)";
  ctx.fill();
  ctx.strokeStyle = "rgba(74, 50, 31, 0.3)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = `900 22px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#2B1A0E";
  ctx.textAlign = "left";
  ctx.fillText(state.scoreText, 72, 164);

  ctx.font = `800 18px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#7C4A18";
  ctx.textAlign = "right";
  ctx.fillText(state.bestText, SCROLL_CARD_W - 72, 164);

  // 2-Column Ammonomicon Ledger
  const rows: readonly {
    readonly leftLabel: string;
    readonly leftVal: string;
    readonly rightLabel: string;
    readonly rightVal: string;
  }[] = [
    {
      leftLabel: "GUNGEONEER",
      leftVal: state.gungeoneerName,
      rightLabel: "CHAMBER",
      rightVal: state.chamberText,
    },
    {
      leftLabel: "ROOMS CLEARED",
      leftVal: String(state.roomsCleared),
      rightLabel: "GUNDEAD SLAIN",
      rightVal: String(state.kills),
    },
    {
      leftLabel: "CASINGS HELD",
      leftVal: String(state.casings),
      rightLabel: "BOSSES SLAIN",
      rightVal: String(state.bossesSlain),
    },
    {
      leftLabel: "MASTER ROUNDS",
      leftVal: String(state.masterRounds),
      rightLabel: "SYNERGIES · TIME",
      rightVal: `${String(state.synergies)}  ·  ${state.timeText}`,
    },
  ];

  const col1Left = 48;
  const col1Right = SCROLL_CARD_W / 2 - 18;
  const col2Left = SCROLL_CARD_W / 2 + 18;
  const col2Right = SCROLL_CARD_W - 48;
  const minColumnGap = 28;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const ry = 218 + i * 42;

    ctx.strokeStyle = "rgba(74, 50, 31, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(col1Left, ry + 18);
    ctx.lineTo(col1Right, ry + 18);
    ctx.moveTo(col2Left, ry + 18);
    ctx.lineTo(col2Right, ry + 18);
    ctx.stroke();

    ctx.font = `700 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#6E4D30";
    ctx.textAlign = "left";
    ctx.fillText(row.leftLabel, col1Left, ry);
    ctx.fillText(row.rightLabel, col2Left, ry);
    const leftLabelW = ctx.measureText(row.leftLabel).width;
    const rightLabelW = ctx.measureText(row.rightLabel).width;

    ctx.font = `800 15px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#26160C";
    ctx.textAlign = "right";
    const leftMaxValW = Math.max(40, col1Right - col1Left - leftLabelW - minColumnGap);
    const rightMaxValW = Math.max(40, col2Right - col2Left - rightLabelW - minColumnGap);
    ctx.fillText(fitTextToWidth(ctx, row.leftVal, leftMaxValW), col1Right, ry);
    ctx.fillText(fitTextToWidth(ctx, row.rightVal, rightMaxValW), col2Right, ry);
  }
}

interface SelectCardSlot {
  readonly id: GungeoneerId;
  readonly root: Actor;
  canvas: Canvas | null;
  readonly portrait: Actor;
  readonly gunSprite: Actor;
  readonly activeSprite: Actor;
  readonly passiveSprite: Actor;
  readonly pointer: PointerClickHandle;
  selected: boolean;
}

export class GungeonOverlays {
  private readonly atlas: GungeonSpriteAtlas;
  private readonly callbacks: OverlayCallbacks;
  private readonly width: number;
  private readonly height: number;
  private readonly nonLabelGraphicActors: Actor[] = [];

  // 1. Breach / Character Select Overlay
  private readonly selectBackdropActor: Actor;
  private selectBackdropCanvas: Canvas | null = null;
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

  // 2. Boss Intro Comic Title Card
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

  // 4. Mode-Aware Pause Guide Overlay (lazy KBM vs Xbox cards)
  private readonly pauseBackdrop: Actor;
  private readonly pauseControlsCard: Actor;
  private readonly pauseTipsCard: Actor;
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;
  private pauseFocusIndex = 0;
  private pauseCardsBuilt = false;
  private pauseCardsGamepadMode: boolean | null = null;

  // 5. Ammonomicon Death & Victory Parchment Scrolls (shared lazy scroll modal)
  private readonly scrollBackdrop: Actor;
  private readonly scrollCardActor: Actor;
  private scrollCardCanvas: Canvas | null = null;
  private readonly scrollState: AmmonomiconScrollState = {
    isVictory: false,
    title: "YOU DIED",
    subtitle: "",
    gungeoneerName: "",
    chamberText: "",
    roomsCleared: 0,
    kills: 0,
    casings: 0,
    bossesSlain: 0,
    masterRounds: 0,
    synergies: 0,
    timeText: "0:00",
    scoreText: "SCORE 0",
    bestText: "BEST 0",
  };
  private readonly gameOverRetryBtn: UiButtonHandle;
  private readonly gameOverLauncherBtn: UiButtonHandle;
  private gameOverFocusIndex = 0;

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
  private lastBossIntroKind: BossKind | null = null;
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
  private readonly scratchTeleportRooms: RoomData[] = [];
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
    this.width = width;
    this.height = height;

    // --- 1. Breach Character Select (Torchlit Stone Courtyard) ---
    this.selectBackdropActor = new Actor({
      name: "gungeon-select-backdrop",
      pos: vec(width / 2, height / 2),
      z: 55,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectBackdropActor, { screenSpace: true });
    this.selectBackdropActor.graphics.isVisible = false;
    scene.add(this.selectBackdropActor);
    this.nonLabelGraphicActors.push(this.selectBackdropActor);

    this.selectHeaderActor = new Actor({
      name: "gungeon-select-header",
      pos: vec(width / 2, 70),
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
    const cardY = 342;

    const slotW = 74;
    const slotGap = 8;
    const trayLocalLeft = (SELECT_CARD_W - (slotW * 3 + slotGap * 2)) / 2;
    const traySpriteLocalY = 212 + 16;

    for (let i = 0; i < GUNGEONEER_IDS.length; i += 1) {
      const id = GUNGEONEER_IDS[i];
      if (!id) continue;
      const def = GUNGEONEERS[id];
      const cx = startX + i * (SELECT_CARD_W + SELECT_CARD_GAP);
      const cardLeft = cx - SELECT_CARD_W / 2;
      const cardTop = cardY - SELECT_CARD_H / 2;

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
        pos: vec(cx, cardTop + 124),
        z: 58,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(portrait, { screenSpace: true });
      portrait.scale.setTo(2.15, 2.15);
      portrait.graphics.use(this.atlas.getGungeoneerGraphic(id, false, 0));
      portrait.graphics.isVisible = false;
      scene.add(portrait);
      this.nonLabelGraphicActors.push(portrait);

      const primaryGun = def.startingGuns[0] ?? "marine-sidearm";
      const gunSprite = new Actor({
        name: `gungeon-select-gun-${id}`,
        pos: vec(cardLeft + trayLocalLeft + slotW * 0.5, cardTop + traySpriteLocalY),
        z: 58,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(gunSprite, { screenSpace: true });
      gunSprite.scale.setTo(1.25, 1.25);
      gunSprite.graphics.use(this.atlas.getGunGraphic(primaryGun));
      gunSprite.graphics.isVisible = false;
      scene.add(gunSprite);
      this.nonLabelGraphicActors.push(gunSprite);

      const activeSprite = new Actor({
        name: `gungeon-select-active-${id}`,
        pos: vec(cardLeft + trayLocalLeft + slotW * 1.5 + slotGap, cardTop + traySpriteLocalY),
        z: 58,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(activeSprite, { screenSpace: true });
      activeSprite.scale.setTo(1.12, 1.12);
      activeSprite.graphics.use(
        def.startingActive
          ? this.atlas.getActiveItemGraphic(def.startingActive)
          : this.atlas.getCompanionGraphic(false, 0),
      );
      activeSprite.graphics.isVisible = false;
      scene.add(activeSprite);
      this.nonLabelGraphicActors.push(activeSprite);

      const passiveSprite = new Actor({
        name: `gungeon-select-passive-${id}`,
        pos: vec(cardLeft + trayLocalLeft + slotW * 2.5 + slotGap * 2, cardTop + traySpriteLocalY),
        z: 58,
        coordPlane: CoordPlane.Screen,
      });
      optimizeStaticActor(passiveSprite, { screenSpace: true });
      passiveSprite.scale.setTo(1.12, 1.12);
      passiveSprite.graphics.use(this.atlas.getPassiveItemGraphic(def.startingPassive));
      passiveSprite.graphics.isVisible = false;
      scene.add(passiveSprite);
      this.nonLabelGraphicActors.push(passiveSprite);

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
        gunSprite,
        activeSprite,
        passiveSprite,
        pointer,
        selected: id === "marine",
      });
    }

    this.selectDescendBtn = createUiButton({
      text: "Descend Into Gungeon",
      pos: vec(width / 2 - 156, 604),
      width: 280,
      height: 52,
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
      pos: vec(width / 2 + 156, 604),
      width: 240,
      height: 52,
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
      pos: vec(width / 2, 672),
      z: 57,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectHintActor, { screenSpace: true });
    this.selectHintActor.graphics.isVisible = false;
    scene.add(this.selectHintActor);
    this.nonLabelGraphicActors.push(this.selectHintActor);

    // --- 2. Dramatic Comic Boss Intro Title Card ---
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
      pos: vec(278, height / 2),
      z: 66,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossPortraitPrimary, { screenSpace: true });
    this.bossPortraitPrimary.scale.setTo(2.4, 2.4);
    this.bossPortraitPrimary.graphics.isVisible = false;
    scene.add(this.bossPortraitPrimary);
    this.nonLabelGraphicActors.push(this.bossPortraitPrimary);

    this.bossPortraitSecondary = new Actor({
      name: "gungeon-boss-portrait-secondary",
      pos: vec(344, height / 2 + 12),
      z: 66,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossPortraitSecondary, { screenSpace: true });
    this.bossPortraitSecondary.scale.setTo(2.0, 2.0);
    this.bossPortraitSecondary.graphics.isVisible = false;
    scene.add(this.bossPortraitSecondary);
    this.nonLabelGraphicActors.push(this.bossPortraitSecondary);

    // --- 3. Blueprint Full Dungeon Map ---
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
      pos: vec(width / 2, 322),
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

    // --- 4. Input-Mode-Aware Pause Guide ---
    this.pauseBackdrop = createDimBackdropActor({
      name: "gungeon-pause-backdrop",
      width,
      height,
      color: COLOR_MODAL_DIM,
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    this.pauseBackdrop.graphics.isVisible = false;
    scene.add(this.pauseBackdrop);

    const pauseCardY = 304;
    this.pauseControlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, pauseCardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.pauseControlsCard, { screenSpace: true });
    this.pauseControlsCard.graphics.isVisible = false;
    scene.add(this.pauseControlsCard);
    this.nonLabelGraphicActors.push(this.pauseControlsCard);

    this.pauseTipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, pauseCardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.pauseTipsCard, { screenSpace: true });
    this.pauseTipsCard.graphics.isVisible = false;
    scene.add(this.pauseTipsCard);
    this.nonLabelGraphicActors.push(this.pauseTipsCard);

    this.pauseResumeBtn = createUiButton({
      text: "Resume",
      pos: vec(width / 2 - 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused",
      onHover: () => {
        this.setPauseFocus(0);
      },
      onClick: () => {
        this.callbacks.onResume();
      },
    });
    this.pauseResumeBtn.setVisible(false);
    scene.add(this.pauseResumeBtn.actor);

    this.pauseLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width / 2 + 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused",
      onHover: () => {
        this.setPauseFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.pauseLauncherBtn.setVisible(false);
    scene.add(this.pauseLauncherBtn.actor);
    this.setPauseFocus(0);

    // --- 5. Ammonomicon Parchment Scroll (Game Over & Victory) ---
    this.scrollBackdrop = createDimBackdropActor({
      name: "gungeon-scroll-backdrop",
      width,
      height,
      color: COLOR_MODAL_DIM,
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    this.scrollBackdrop.graphics.isVisible = false;
    scene.add(this.scrollBackdrop);

    this.scrollCardActor = new Actor({
      name: "gungeon-ammonomicon-scroll",
      pos: vec(width / 2, 316),
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.scrollCardActor, { screenSpace: true });
    this.scrollCardActor.graphics.isVisible = false;
    scene.add(this.scrollCardActor);
    this.nonLabelGraphicActors.push(this.scrollCardActor);

    this.gameOverRetryBtn = createUiButton({
      text: "Retry",
      pos: vec(width / 2 - 140, 588),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "gameover",
      onHover: () => {
        this.setGameOverFocus(0);
      },
      onClick: () => {
        this.callbacks.onRestart();
      },
    });
    this.gameOverRetryBtn.setVisible(false);
    scene.add(this.gameOverRetryBtn.actor);

    this.gameOverLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width / 2 + 140, 588),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "gameover",
      onHover: () => {
        this.setGameOverFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.gameOverLauncherBtn.setVisible(false);
    scene.add(this.gameOverLauncherBtn.actor);
    this.setGameOverFocus(0);

    this.victoryPlayAgainBtn = createUiButton({
      text: "Play Again",
      pos: vec(width / 2 - 140, 588),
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
      pos: vec(width / 2 + 140, 588),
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
    return this.pauseFocusIndex;
  }

  setPauseFocus(index: number): void {
    this.pauseFocusIndex = index === 1 ? 1 : 0;
    this.pauseResumeBtn.setFocused(this.pauseFocusIndex === 0);
    this.pauseLauncherBtn.setFocused(this.pauseFocusIndex === 1);
  }

  getGameOverFocusIndex(): number {
    return this.gameOverFocusIndex;
  }

  setGameOverFocus(index: number): void {
    this.gameOverFocusIndex = index === 1 ? 1 : 0;
    this.gameOverRetryBtn.setFocused(this.gameOverFocusIndex === 0);
    this.gameOverLauncherBtn.setFocused(this.gameOverFocusIndex === 1);
  }

  forceRefreshSprites(): void {
    for (const card of this.selectCards) {
      const def = GUNGEONEERS[card.id];
      const primaryGun = def.startingGuns[0] ?? "marine-sidearm";
      card.portrait.graphics.use(this.atlas.getGungeoneerGraphic(card.id, false, 0));
      card.gunSprite.graphics.use(this.atlas.getGunGraphic(primaryGun));
      card.activeSprite.graphics.use(
        def.startingActive
          ? this.atlas.getActiveItemGraphic(def.startingActive)
          : this.atlas.getCompanionGraphic(false, 0),
      );
      card.passiveSprite.graphics.use(this.atlas.getPassiveItemGraphic(def.startingPassive));
    }
    if (this.activePhase === "boss-intro") {
      this.refreshBossIntroPortraits(this.lastBossIntroKind, this.lastBossIntroChamber);
    }
  }

  resetPointers(): void {
    for (const card of this.selectCards) {
      card.pointer.resetPointer();
    }
    this.selectDescendBtn.resetPointer();
    this.selectLauncherBtn.resetPointer();
    this.mapTeleportBtn.resetPointer();
    this.mapCloseBtn.resetPointer();
    this.pauseResumeBtn.resetPointer();
    this.pauseLauncherBtn.resetPointer();
    this.gameOverRetryBtn.resetPointer();
    this.gameOverLauncherBtn.resetPointer();
    this.victoryPlayAgainBtn.resetPointer();
    this.victoryLauncherBtn.resetPointer();
  }

  sync(sim: GungeonSimulation, records: GungeonRecords, gamepadConnected: boolean): void {
    const phaseChanged = sim.phase !== this.activePhase;
    if (phaseChanged) {
      this.activePhase = sim.phase;
      this.applyPhaseVisibility(sim.phase, gamepadConnected);
      if (sim.phase === "select") {
        this.setSelectButtonFocus(0);
      } else if (sim.phase === "map") {
        const teleportRooms = this.populateTeleportRooms(sim);
        let otherIdx = -1;
        for (let i = 0; i < teleportRooms.length; i += 1) {
          const room = teleportRooms[i];
          if (room && room.id !== sim.currentRoomId) {
            otherIdx = i;
            break;
          }
        }
        this.selectedTeleportIndex = otherIdx >= 0 ? otherIdx : 0;
        const canWarp = !sim.getCurrentRoom().locked && otherIdx >= 0;
        this.setMapButtonFocus(canWarp ? 0 : 1);
      } else if (sim.phase === "victory") {
        this.setVictoryFocus(0);
      } else if (sim.phase === "paused") {
        this.setPauseFocus(0);
      } else if (sim.phase === "gameover") {
        this.setGameOverFocus(0);
      }
    }

    if (sim.phase === "select") {
      this.syncSelect(sim, records, gamepadConnected);
    } else if (sim.phase === "boss-intro") {
      this.syncBossIntro(sim, gamepadConnected);
    } else if (sim.phase === "map") {
      this.syncFullMap(sim, gamepadConnected);
    } else if (sim.phase === "paused") {
      if (!this.pauseCardsBuilt || this.pauseCardsGamepadMode !== gamepadConnected) {
        this.rebuildPauseCards(gamepadConnected);
      }
    }

    // Ammonomicon Game Over & Victory Parchment Scrolls
    const showGameOver = sim.phase === "gameover";
    const showVictory = sim.phase === "victory";
    if (showGameOver && !this.lastGameOverOverlayShown) {
      this.lastGameOverOverlayShown = true;
      this.lastVictoryOverlayShown = false;
      this.populateScrollState(sim, records, false);
      this.scrollCardCanvas?.flagDirty();
    } else if (showVictory && !this.lastVictoryOverlayShown) {
      this.lastVictoryOverlayShown = true;
      this.lastGameOverOverlayShown = false;
      this.populateScrollState(sim, records, true);
      this.scrollCardCanvas?.flagDirty();
    } else if (!showGameOver && !showVictory) {
      this.lastGameOverOverlayShown = false;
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
      this.handlePauseInput(input, uiSounds);
      return;
    }

    if (sim.phase === "gameover") {
      this.handleGameOverInput(input, uiSounds);
      return;
    }

    if (sim.phase === "victory") {
      this.handleVictoryInput(input, uiSounds);
    }
  }

  dispose(): void {
    for (const card of this.selectCards) {
      card.pointer.dispose();
    }
    this.selectDescendBtn.dispose();
    this.selectLauncherBtn.dispose();
    this.mapTeleportBtn.dispose();
    this.mapCloseBtn.dispose();
    this.pauseResumeBtn.dispose();
    this.pauseLauncherBtn.dispose();
    this.gameOverRetryBtn.dispose();
    this.gameOverLauncherBtn.dispose();
    this.victoryPlayAgainBtn.dispose();
    this.victoryLauncherBtn.dispose();

    this.releaseSelectCanvases();
    this.releaseBossIntroCanvas();
    this.releaseMapCanvas();
    this.releasePauseCards();
    this.releaseScrollCanvas();
    this.bossIntroBackdrop.graphics.onPostDraw = null;
    this.mapBackdrop.graphics.onPostDraw = null;
    this.pauseBackdrop.graphics.onPostDraw = null;
    this.scrollBackdrop.graphics.onPostDraw = null;
    detachNonLabelGraphics(this.nonLabelGraphicActors);
  }

  private populateScrollState(
    sim: GungeonSimulation,
    records: GungeonRecords,
    isVictory: boolean,
  ): void {
    const best = Math.max(records.bestScore, sim.score);
    const hero = GUNGEONEERS[sim.player.gungeoneerId].name.toUpperCase();
    const killedBy = sim.killedBy.length > 0 ? sim.killedBy.toUpperCase() : "THE GUNGEON";
    let clearedRooms = 0;
    for (const room of sim.floor.rooms) {
      if (room.cleared && room.visited) {
        clearedRooms += 1;
      }
    }

    this.scrollState.isVictory = isVictory;
    this.scrollState.title = isVictory ? "GUNGEON CONQUERED!" : "YOU DIED";
    this.scrollState.subtitle = isVictory ? "THE PAST HAS BEEN SHOT" : `KILLED BY ${killedBy}`;
    this.scrollState.gungeoneerName = hero;
    this.scrollState.chamberText = CHAMBER_SCROLL_NAMES[sim.floor.chamber];
    this.scrollState.roomsCleared = clearedRooms;
    this.scrollState.kills = sim.kills;
    this.scrollState.casings = Math.floor(sim.player.casings);
    this.scrollState.bossesSlain = sim.bossesSlain;
    this.scrollState.masterRounds = sim.masterRounds;
    this.scrollState.synergies = sim.player.activeSynergies.length;
    this.scrollState.timeText = formatRunTime(sim.runTimeSec);
    this.scrollState.scoreText = `SCORE  ${SCORE_FORMATTER.format(Math.floor(sim.score))}`;
    this.scrollState.bestText = `BEST  ${SCORE_FORMATTER.format(Math.floor(best))}`;
  }

  private ensureSelectCanvases(): void {
    if (this.selectBackdropCanvas === null) {
      this.selectBackdropCanvas = createCrispCanvas({
        width: this.width,
        height: this.height,
        quality: 1,
        cache: true,
        draw: (ctx) => {
          drawBreachBackdropCanvas(ctx, this.width, this.height);
        },
      });
      this.selectBackdropActor.graphics.use(this.selectBackdropCanvas);
    }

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
            color: "#E6D5B8",
            align: "center",
            glyphHeight: 22,
          });
        },
      });
      this.selectHintActor.graphics.use(this.selectHintCanvas);
    }
  }

  private releaseSelectCanvases(): void {
    if (this.selectBackdropCanvas !== null) {
      this.selectBackdropActor.graphics.remove("default");
      this.selectBackdropCanvas = null;
    }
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
    this.lastBossIntroKind = null;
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
    this.scratchTeleportRooms.length = 0;
  }

  private rebuildPauseCards(gamepadConnected: boolean): void {
    this.pauseControlsCard.graphics.remove("default");
    this.pauseTipsCard.graphics.remove("default");
    this.pauseControlsCard.graphics.use(createGungeonPauseControlsCanvas(gamepadConnected));
    this.pauseTipsCard.graphics.use(createGungeonPauseTipsCanvas(gamepadConnected));
    this.pauseCardsBuilt = true;
    this.pauseCardsGamepadMode = gamepadConnected;
  }

  private releasePauseCards(): void {
    if (this.pauseCardsBuilt) {
      this.pauseControlsCard.graphics.remove("default");
      this.pauseTipsCard.graphics.remove("default");
      this.pauseCardsBuilt = false;
      this.pauseCardsGamepadMode = null;
    }
  }

  private ensureScrollCanvas(): void {
    if (this.scrollCardCanvas === null) {
      this.scrollCardCanvas = createCrispCanvas({
        width: SCROLL_CARD_W,
        height: SCROLL_CARD_H,
        cache: true,
        draw: (ctx) => {
          drawAmmonomiconScrollCanvas(ctx, this.scrollState);
        },
      });
      this.scrollCardActor.graphics.use(this.scrollCardCanvas);
    }
  }

  private releaseScrollCanvas(): void {
    if (this.scrollCardCanvas !== null) {
      this.scrollCardActor.graphics.remove("default");
      this.scrollCardCanvas = null;
    }
  }

  private applyPhaseVisibility(phase: GamePhase, gamepadConnected: boolean): void {
    const showSelect = phase === "select";
    if (showSelect) {
      this.ensureSelectCanvases();
    } else {
      this.releaseSelectCanvases();
    }
    this.selectBackdropActor.graphics.isVisible = showSelect;
    this.selectHeaderActor.graphics.isVisible = showSelect;
    this.selectHintActor.graphics.isVisible = showSelect;
    this.selectDescendBtn.setVisible(showSelect);
    this.selectLauncherBtn.setVisible(showSelect);
    for (const card of this.selectCards) {
      card.root.graphics.isVisible = showSelect;
      card.portrait.graphics.isVisible = showSelect;
      card.gunSprite.graphics.isVisible = showSelect;
      card.activeSprite.graphics.isVisible = showSelect;
      card.passiveSprite.graphics.isVisible = showSelect;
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

    const showPause = phase === "paused";
    if (showPause) {
      this.rebuildPauseCards(gamepadConnected);
    } else {
      this.releasePauseCards();
    }
    this.pauseBackdrop.graphics.isVisible = showPause;
    this.pauseControlsCard.graphics.isVisible = showPause;
    this.pauseTipsCard.graphics.isVisible = showPause;
    this.pauseResumeBtn.setVisible(showPause);
    this.pauseLauncherBtn.setVisible(showPause);

    const showGameOver = phase === "gameover";
    const showVictory = phase === "victory";
    const showScroll = showGameOver || showVictory;
    if (showScroll) {
      this.ensureScrollCanvas();
    } else {
      this.releaseScrollCanvas();
    }
    this.scrollBackdrop.graphics.isVisible = showScroll;
    this.scrollCardActor.graphics.isVisible = showScroll;
    this.gameOverRetryBtn.setVisible(showGameOver);
    this.gameOverLauncherBtn.setVisible(showGameOver);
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
    const subtitle = sim.bossIntroSubtitle || "IN THE LEAD THRONE";
    const bossKind = sim.bossIntroKind;
    if (
      !this.bossIntroSynced ||
      sim.floor.chamber !== this.lastBossIntroChamber ||
      bossKind !== this.lastBossIntroKind ||
      title !== this.lastBossIntroTitle ||
      subtitle !== this.lastBossIntroSubtitle ||
      gamepadConnected !== this.lastBossIntroGamepad
    ) {
      this.bossIntroSynced = true;
      this.lastBossIntroChamber = sim.floor.chamber;
      this.lastBossIntroKind = bossKind;
      this.lastBossIntroTitle = title;
      this.lastBossIntroSubtitle = subtitle;
      this.lastBossIntroGamepad = gamepadConnected;
      this.bossRibbonState.title = title;
      this.bossRibbonState.subtitle = subtitle;
      this.bossRibbonState.gamepadConnected = gamepadConnected;
      this.bossRibbonCanvas?.flagDirty();
      this.refreshBossIntroPortraits(bossKind, sim.floor.chamber);
    }

    const isTwins =
      bossKind === "trigger-smiley" ||
      bossKind === "trigger-shades" ||
      (bossKind === null && sim.floor.chamber === 2);
    this.bossPortraitPrimary.graphics.isVisible = true;
    this.bossPortraitSecondary.graphics.isVisible = isTwins;
  }

  private refreshBossIntroPortraits(kind: BossKind | null, chamber: 1 | 2 | 3): void {
    const effectiveKind: BossKind =
      kind ?? (chamber === 1 ? "bullet-king" : chamber === 2 ? "trigger-smiley" : "gatling-gull");
    if (effectiveKind === "trigger-smiley" || effectiveKind === "trigger-shades") {
      this.bossPortraitPrimary.pos.x = 226;
      this.bossPortraitPrimary.scale.setTo(2.05, 2.05);
      this.bossPortraitPrimary.graphics.use(this.atlas.getBossGraphic("trigger-smiley"));
      this.bossPortraitSecondary.pos.x = 342;
      this.bossPortraitSecondary.scale.setTo(2.05, 2.05);
      this.bossPortraitSecondary.graphics.use(this.atlas.getBossGraphic("trigger-shades"));
    } else {
      this.bossPortraitPrimary.pos.x = 278;
      this.bossPortraitPrimary.scale.setTo(2.45, 2.45);
      this.bossPortraitPrimary.graphics.use(this.atlas.getBossGraphic(effectiveKind));
    }
  }

  private populateTeleportRooms(sim: GungeonSimulation): readonly RoomData[] {
    const out = this.scratchTeleportRooms;
    out.length = 0;
    const rooms = sim.floor.rooms;
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      if (room && room.visited && room.hasTeleporter && room.cleared) {
        out.push(room);
      }
    }
    return out;
  }

  private syncFullMap(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const currentRoom = sim.getCurrentRoom();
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

    const roomsOrFlagsChanged =
      !this.mapCanvasSynced ||
      rooms !== this.lastMapRooms ||
      roomFlagsLo !== this.lastMapFlagsLo ||
      roomFlagsHi !== this.lastMapFlagsHi;

    const teleportRooms = roomsOrFlagsChanged
      ? this.populateTeleportRooms(sim)
      : this.scratchTeleportRooms;

    if (teleportRooms.length > 0) {
      this.selectedTeleportIndex =
        ((this.selectedTeleportIndex % teleportRooms.length) + teleportRooms.length) %
        teleportRooms.length;
    } else {
      this.selectedTeleportIndex = 0;
    }
    const selectedTarget = teleportRooms[this.selectedTeleportIndex] ?? null;
    const selectedId = selectedTarget ? selectedTarget.id : null;

    let teleportListChanged = false;
    if (roomsOrFlagsChanged) {
      teleportListChanged = teleportRooms.length !== this.lastMapTeleportableIds.length;
      if (!teleportListChanged) {
        for (let i = 0; i < teleportRooms.length; i += 1) {
          if (teleportRooms[i]?.id !== this.lastMapTeleportableIds[i]) {
            teleportListChanged = true;
            break;
          }
        }
      }
    }

    if (
      roomsOrFlagsChanged ||
      sim.floor.chamber !== this.lastMapChamber ||
      sim.currentRoomId !== this.lastMapRoomId ||
      currentRoom.locked !== this.lastMapCurrentRoomLocked ||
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

    const downPressed = input.justPressed("down");
    const upPressed = input.justPressed("up");
    const leftPressed = input.justPressed("left") || input.justPressed("dpadLeft");
    const rightPressed = input.justPressed("right") || input.justPressed("dpadRight");
    const confirmPressed = input.justPressed("confirm");
    if (!downPressed && !upPressed && !leftPressed && !rightPressed && !confirmPressed) {
      return;
    }

    if (downPressed) {
      if (this.mapButtonFocusIndex !== 1) {
        this.setMapButtonFocus(1);
        uiSounds?.playMove();
      }
      return;
    }

    const currentRoom = sim.getCurrentRoom();
    const teleportRooms = this.populateTeleportRooms(sim);

    if (upPressed) {
      let canWarpAny = false;
      if (!currentRoom.locked) {
        for (let i = 0; i < teleportRooms.length; i += 1) {
          const r = teleportRooms[i];
          if (r && r.id !== sim.currentRoomId) {
            canWarpAny = true;
            break;
          }
        }
      }
      if (canWarpAny && this.mapButtonFocusIndex !== 0) {
        this.setMapButtonFocus(0);
        uiSounds?.playMove();
      }
    } else if (leftPressed) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex =
          (this.selectedTeleportIndex - 1 + teleportRooms.length) % teleportRooms.length;
        uiSounds?.playMove();
      }
      const nextTarget = teleportRooms[this.selectedTeleportIndex];
      this.setMapButtonFocus(
        !currentRoom.locked && nextTarget && nextTarget.id !== sim.currentRoomId ? 0 : 1,
      );
    } else if (rightPressed) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex = (this.selectedTeleportIndex + 1) % teleportRooms.length;
        uiSounds?.playMove();
      }
      const nextTarget = teleportRooms[this.selectedTeleportIndex];
      this.setMapButtonFocus(
        !currentRoom.locked && nextTarget && nextTarget.id !== sim.currentRoomId ? 0 : 1,
      );
    } else if (confirmPressed) {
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

  private handlePauseInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    if (input.justPressed("left") || input.justPressed("right")) {
      this.setPauseFocus(this.pauseFocusIndex === 0 ? 1 : 0);
      uiSounds?.playMove();
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      uiSounds?.playBack();
      this.callbacks.onResume();
    } else if (input.justPressed("confirm")) {
      if (this.pauseFocusIndex === 0) {
        uiSounds?.playConfirm();
        this.callbacks.onResume();
      } else {
        this.callbacks.onReturnToLauncher();
      }
    }
  }

  private handleGameOverInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    if (input.justPressed("left") || input.justPressed("right")) {
      this.setGameOverFocus(this.gameOverFocusIndex === 0 ? 1 : 0);
      uiSounds?.playMove();
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      this.callbacks.onReturnToLauncher();
    } else if (input.justPressed("confirm")) {
      if (this.gameOverFocusIndex === 0) {
        uiSounds?.playConfirm();
        this.callbacks.onRestart();
      } else {
        this.callbacks.onReturnToLauncher();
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
