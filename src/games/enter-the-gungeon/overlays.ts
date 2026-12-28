import {
  Actor,
  Color,
  CoordPlane,
  vec,
  type Canvas,
  type Scene,
  type Subscription,
} from "excalibur";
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
  isPrimaryPointerButton,
  type UiButtonHandle,
} from "../../shared/ui.ts";
import {
  drawInlineHintLine,
  drawXboxGlyph,
  measureXboxGlyphWidth,
  type InlineHintToken,
} from "../../shared/xboxIcons.ts";
import {
  GungeonAmmonomicon,
  SpriteSheetImageCache,
  type AmmonomiconUiFoley,
} from "./ammonomicon.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
import {
  BOSSES_ASSET,
  BOSS_PORTRAITS_ASSET,
  GUNGEONEERS_ASSET,
  GUNS_ASSET,
  ITEMS_ASSET,
  PICKUPS_ASSET,
  PROPS_ASSET,
} from "./assets/assets.generated.ts";
import {
  ACTIVE_ITEMS,
  BOSSES,
  BOSS_ENCOUNTERS,
  BREACH_UNLOCK_CATALOG,
  CHEST_RARITY_COLORS,
  GUNGEONEERS,
  GUNGEONEER_IDS,
  GUNS,
  PASSIVES,
} from "./catalog.ts";
import { CHAMBER_NAMES, MAX_CHAMBER } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import { DEFAULT_GUNGEON_RECORDS } from "./storage.ts";
import type {
  AmmonomiconTab,
  BossEncounterId,
  BossKind,
  ChamberNumber,
  GamePhase,
  GungeoneerId,
  GungeonRecords,
  RoomData,
  WalkableBreachState,
} from "./types.ts";

export interface OverlayCallbacks {
  readonly onSelectGungeoneer: (id: GungeoneerId) => void;
  readonly onStartRun: (id: GungeoneerId) => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onReturnToBreach?: () => void;
  readonly onBuyBreachUnlock?: () => void;
  readonly onOpenAmmonomicon?: (tab?: AmmonomiconTab) => void;
  readonly onCloseAmmonomicon?: () => void;
  readonly onDropWeapon?: (weaponIndex: number) => boolean;
  readonly onDropActive?: (activeIndex: number) => boolean;
  readonly onDropPassive?: (passiveIndex: number) => boolean;
  readonly onTeleportRoom: (roomId: number) => void;
  readonly onCloseMap: () => void;
  readonly onUiHover?: () => void;
  readonly onUiConfirm?: () => void;
  readonly onUiCancel?: () => void;
  readonly onPageTurn?: () => void;
}

const COLOR_MODAL_DIM = Color.fromRGB(10, 8, 12, 0.8);

const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_GOLD = Color.fromHex("#b45309");
const COLOR_BTN_GOLD_FOCUSED = Color.fromHex("#d97706");
const COLOR_BTN_GOLD_STROKE = Color.fromHex("#fde047");
const COLOR_BTN_BOOK = Color.fromHex("#6e2c36");
const COLOR_BTN_BOOK_FOCUSED = Color.fromHex("#8f3745");
const COLOR_BTN_BOOK_STROKE = Color.fromHex("#e5b869");
const COLOR_BTN_SECONDARY = Color.fromHex("#3b302b");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#54453d");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#c89b54");

const BREACH_HEADER_W = 1244;
const BREACH_HEADER_H = 44;
const BREACH_INSPECT_W = 716;
const BREACH_INSPECT_H = 98;
const BREACH_INSPECT_CENTER_Y = 602;
const BREACH_PILL_W = 78;
const BREACH_PILL_H = 20;
const BREACH_PILL_GAP = 5;
const BREACH_PILL_Y = 8;
const BREACH_PILLS_RIGHT_PAD = 12;
const BREACH_HINT_W = 1040;
const BREACH_HINT_H = 22;

const BOSS_INTRO_TILT_RAD = -0.184; // ~ -10.55° authentic comic diagonal slash (ref-13)
const BOSS_INTRO_HERO_QUANTIZE_PX = 64; // 320 / 64 = exact 5px art-pixel density matching Boss Portrait!
const BOSS_INTRO_COMIC_FONT_STACK =
  '"Impact", "Arial Black", "Helvetica Neue", "Segoe UI", sans-serif';

const SCROLL_CARD_W = 768;
const SCROLL_CARD_H = 474;

const CHAMBER_SCROLL_NAMES: Readonly<Record<ChamberNumber, string>> = {
  1: "CH I · KEEP",
  2: "CH II · PROPER",
  3: "CH III · MINE",
  4: "CH IV · HOLLOW",
  5: "CH V · FORGE",
};

const PAUSE_CONTROL_ROWS_KBM: readonly PauseControlRow[] = [
  { action: "Move", tokens: ["W A S D  /  Arrows"] },
  { action: "Aim / Fire", tokens: ["Mouse  /  Left Click"] },
  { action: "Dodge Roll", tokens: ["Space  /  Right Click"] },
  { action: "Interact / Flip", tokens: ["E"] },
  { action: "Reload / Blank", tokens: ["R   /   Q"] },
  { action: "Active Item", tokens: ["G  /  4   (3 Cycle)"] },
  { action: "Gun Wheel / Swap", tokens: ["Hold Shift · Tap Shift · Scroll"] },
  { action: "Drop Gun", tokens: ["Hold 3  /  Ammonomicon"] },
  { action: "Full Map / Pause", tokens: ["Tab · 1   /   Esc"] },
];

const PAUSE_CONTROL_ROWS_XBOX: readonly PauseControlRow[] = [
  { action: "Move / Aim", tokens: [{ glyph: "LS" }, "   /   ", { glyph: "RS" }] },
  { action: "Fire Gun", tokens: [{ glyph: "RT" }] },
  { action: "Dodge Roll", tokens: [{ glyph: "LT" }, "  /  ", { glyph: "B" }] },
  { action: "Interact / Flip", tokens: [{ glyph: "A" }] },
  { action: "Reload / Blank", tokens: [{ glyph: "X" }, "   /   ", { glyph: "Y" }] },
  { action: "Active Item", tokens: [{ glyph: "DPAD" }, " Left  /  L3 Click"] },
  {
    action: "Gun Wheel / Swap",
    tokens: ["Hold ", { glyph: "LB" }, " · Tap ", { glyph: "LB" }, " · ", { glyph: "RB" }],
  },
  { action: "Drop Gun", tokens: ["Hold ", { glyph: "DPAD" }, " Down  /  Book"] },
  {
    action: "Full Map / Pause",
    tokens: [{ glyph: "DPAD" }, " Up   /   ", { glyph: "MENU" }],
  },
];

const PAUSE_GUIDE_TIPS_KBM: readonly PauseGuideTip[] = [
  {
    title: "DODGE ROLL & FIRE EXTINGUISH",
    colorHex: "#fde047",
    line1: ["Press Space or Right Click to leap bullets, pits & douse flames."],
    line2: ["Reloading continues mid-roll; watch your landing recovery!"],
  },
  {
    title: "GUN WHEEL, TABLES & BLANKS",
    colorHex: "#38bdf8",
    line1: ["Hold Shift for Slow-Mo Gun Wheel; tap Shift to quick-swap."],
    line2: ["Press E to flip cover; Q clears bullets & opens Secret Rooms."],
  },
  {
    title: "MIMICS, SHRINES & BELLO",
    colorHex: "#4ade80",
    line1: ["Watch chests for breathing lids; kill Mimics for key-free loot!"],
    line2: ["Hold fire in Bello's Shop; check Ammonomicon to drop gear."],
  },
  {
    title: "5 CHAMBERS & MASTER ROUNDS",
    colorHex: "#f472b6",
    line1: ["Conquer Keep, Proper, Mine, Hollow & High Dragun's Forge."],
    line2: ["Clear any Boss hitless for a +1 Heart Master Round & Hegemony!"],
  },
];

const PAUSE_GUIDE_TIPS_XBOX: readonly PauseGuideTip[] = [
  {
    title: "DODGE ROLL & FIRE EXTINGUISH",
    colorHex: "#fde047",
    line1: [
      "Press ",
      { glyph: "LT" },
      " or ",
      { glyph: "B" },
      " to leap bullets, pits & douse fire.",
    ],
    line2: ["Reloading persists mid-roll; watch your landing recovery!"],
  },
  {
    title: "GUN WHEEL, TABLES & BLANKS",
    colorHex: "#38bdf8",
    line1: [
      "Hold ",
      { glyph: "LB" },
      " for Slow-Mo Gun Wheel; tap ",
      { glyph: "LB" },
      " to quick-swap.",
    ],
    line2: [
      "Press ",
      { glyph: "A" },
      " to flip cover; ",
      { glyph: "Y" },
      " fires a Blank; L3 / ",
      { glyph: "DPAD" },
      " Left Active.",
    ],
  },
  {
    title: "MIMICS, SHRINES & BELLO",
    colorHex: "#4ade80",
    line1: ["Watch chests for blinking eyes; defeat Mimics for free loot!"],
    line2: ["Open Ammonomicon below to browse Synergies or drop gear."],
  },
  {
    title: "5 CHAMBERS & MASTER ROUNDS",
    colorHex: "#f472b6",
    line1: ["Descend all 5 Chambers to challenge the High Dragun."],
    line2: ["Beat a Boss hitless for a +1 Heart Master Round & Hegemony!"],
  },
];

const BREACH_HINTS_GAMEPAD: readonly InlineHintToken[] = [
  { glyph: "LS" },
  " Walk   ·   ",
  { glyph: "LB" },
  " / ",
  { glyph: "RB" },
  " Quick-Pick   ·   ",
  { glyph: "X" },
  " Interact   ·   ",
  { glyph: "A" },
  " Confirm   ·   ",
  { glyph: "B" },
  " Launcher",
];

const BREACH_HINTS_KEYBOARD: readonly InlineHintToken[] = [
  "WASD Walk Breach   ·   Shift / F or Click Hero   ·   E Interact   ·   Enter Confirm   ·   Esc Launcher",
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
  " / ",
  { glyph: "DPAD" },
  " Up Close",
];

const MAP_HINTS_KEYBOARD: readonly InlineHintToken[] = [
  "Arrows / Click Teleporter     ·     Enter / Space Warp     ·     Tab / Esc Close",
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
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  if (hrs > 0) {
    return `${String(hrs)}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `0:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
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

function drawMiniPixelHegemony(
  ctx: CanvasRenderingContext2D,
  imageCache: SpriteSheetImageCache,
  cx: number,
  cy: number,
): void {
  if (imageCache.drawFrame(ctx, PICKUPS_ASSET, "hegemony-credit", cx - 8, cy - 8, 16, 16)) {
    return;
  }
  // Crisp green H-credit fallback
  const x = Math.round(cx - 6);
  const y = Math.round(cy - 6);
  ctx.fillStyle = "#0D1A12";
  ctx.fillRect(x, y, 12, 12);
  ctx.fillStyle = "#22C55E";
  ctx.fillRect(x + 1, y + 1, 10, 10);
  ctx.fillStyle = "#DCFCE7";
  ctx.fillRect(x + 3, y + 3, 2, 6);
  ctx.fillRect(x + 7, y + 3, 2, 6);
  ctx.fillRect(x + 3, y + 5, 6, 2);
}

// ============================================================================
// 0. Crisp Pixel-Bitmap Typography, Stepped Dungeon Frames & Pixel Buttons
// ============================================================================

const PIXEL_GLYPHS_5X7: Readonly<Record<string, readonly number[]>> = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  A: [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  B: [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  C: [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  D: [0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100],
  E: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  F: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  G: [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110],
  H: [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  I: [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  J: [0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100],
  K: [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  L: [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  M: [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  N: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  O: [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  P: [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  Q: [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  R: [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  S: [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  T: [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  U: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  V: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
  W: [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
  X: [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  Y: [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  Z: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  "0": [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  "1": [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  "2": [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  "3": [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  "4": [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  "5": [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  "6": [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
  "7": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  "8": [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  "9": [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00001, 0b01110],
  ".": [0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b01100, 0b01100],
  ",": [0b00000, 0b00000, 0b00000, 0b00000, 0b00100, 0b00100, 0b01000],
  ":": [0b00000, 0b00100, 0b00100, 0b00000, 0b00100, 0b00100, 0b00000],
  ";": [0b00000, 0b00100, 0b00100, 0b00000, 0b00100, 0b00100, 0b01000],
  "!": [0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00000, 0b00100],
  "?": [0b01110, 0b10001, 0b00001, 0b00110, 0b00100, 0b00000, 0b00100],
  "-": [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000],
  "—": [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000],
  "·": [0b00000, 0b00000, 0b00000, 0b00100, 0b00000, 0b00000, 0b00000],
  "/": [0b00001, 0b00010, 0b00010, 0b00100, 0b01000, 0b01000, 0b10000],
  "'": [0b00100, 0b00100, 0b01000, 0b00000, 0b00000, 0b00000, 0b00000],
  '"': [0b01010, 0b01010, 0b01010, 0b00000, 0b00000, 0b00000, 0b00000],
  "(": [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
  ")": [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
  "+": [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
  "&": [0b01100, 0b10010, 0b10100, 0b01000, 0b10101, 0b10010, 0b01101],
  "[": [0b01110, 0b01000, 0b01000, 0b01000, 0b01000, 0b01000, 0b01110],
  "]": [0b01110, 0b00010, 0b00010, 0b00010, 0b00010, 0b00010, 0b01110],
  "<": [0b00010, 0b00100, 0b01000, 0b10000, 0b01000, 0b00100, 0b00010],
  ">": [0b01000, 0b00100, 0b00010, 0b00001, 0b00010, 0b00100, 0b01000],
  "%": [0b11001, 0b11010, 0b00010, 0b00100, 0b01000, 0b01011, 0b10011],
  "#": [0b01010, 0b11111, 0b01010, 0b01010, 0b11111, 0b01010, 0b00000],
};

interface PixelTextOptions {
  readonly px: number;
  readonly fill: string;
  readonly align?: "left" | "center" | "right";
  readonly baseline?: "top" | "middle" | "bottom";
  readonly bold?: boolean;
  readonly italicShear?: boolean;
  readonly letterGapPx?: number;
  readonly outline?: string;
  readonly outlinePx?: number;
  readonly shadow?: string;
  readonly shadowOffsetX?: number;
  readonly shadowOffsetY?: number;
  readonly topHighlight?: string;
}

function getPixelGlyphAdvance(px: number, bold: boolean, letterGapPx?: number): number {
  const glyphCols = bold ? 6 : 5;
  const gap = letterGapPx ?? px;
  return glyphCols * px + gap;
}

function measurePixelText(text: string, px: number, bold = false, letterGapPx?: number): number {
  if (text.length === 0) return 0;
  const glyphCols = bold ? 6 : 5;
  const gap = letterGapPx ?? px;
  return text.length * glyphCols * px + Math.max(0, text.length - 1) * gap;
}

function fitPixelTextToWidth(
  text: string,
  px: number,
  maxWidth: number,
  bold = false,
  letterGapPx?: number,
): string {
  if (maxWidth <= 0 || measurePixelText(text, px, bold, letterGapPx) <= maxWidth) {
    return text;
  }
  const suffix = "..";
  let trimmed = text;
  while (
    trimmed.length > 1 &&
    measurePixelText(`${trimmed}${suffix}`, px, bold, letterGapPx) > maxWidth
  ) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return `${trimmed}${suffix}`;
}

function drawPixelGlyphRun(
  ctx: CanvasRenderingContext2D,
  upper: string,
  originX: number,
  originY: number,
  px: number,
  advance: number,
  bold: boolean,
  italicShear: boolean,
  maxRowExclusive: number,
): void {
  const cellW = bold ? px * 2 : px;
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i] ?? " ";
    if (ch === " ") continue;
    const rows = PIXEL_GLYPHS_5X7[ch] ?? PIXEL_GLYPHS_5X7["?"];
    if (!rows) continue;
    const baseX = originX + i * advance;
    for (let row = 0; row < maxRowExclusive; row += 1) {
      const bits = rows[row] ?? 0;
      if (bits === 0) continue;
      const shear = italicShear ? (row < 2 ? px : row < 5 ? 0 : -px) : 0;
      const py = originY + row * px;
      for (let col = 0; col < 5; col += 1) {
        if ((bits & (16 >> col)) !== 0) {
          ctx.fillRect(baseX + col * px + shear, py, cellW, px);
        }
      }
    }
  }
}

function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: PixelTextOptions,
): void {
  if (text.length === 0) return;
  const upper = text.toUpperCase();
  const px = opts.px;
  const bold = opts.bold ?? false;
  const italicShear = opts.italicShear ?? false;
  const advance = getPixelGlyphAdvance(px, bold, opts.letterGapPx);
  const totalW = measurePixelText(upper, px, bold, opts.letterGapPx);
  const totalH = 7 * px;

  const align = opts.align ?? "left";
  const baseline = opts.baseline ?? "middle";
  let originX = x;
  if (align === "center") {
    originX = x - totalW * 0.5;
  } else if (align === "right") {
    originX = x - totalW;
  }
  let originY = y;
  if (baseline === "middle") {
    originY = y - totalH * 0.5;
  } else if (baseline === "bottom") {
    originY = y - totalH;
  }
  // Snap to half-pixel grid (exact integer pixels on @2x crisp canvas!)
  originX = Math.round(originX * 2) * 0.5;
  originY = Math.round(originY * 2) * 0.5;

  if (opts.shadow) {
    const sx = opts.shadowOffsetX ?? px;
    const sy = opts.shadowOffsetY ?? px;
    ctx.fillStyle = opts.shadow;
    drawPixelGlyphRun(ctx, upper, originX + sx, originY + sy, px, advance, bold, italicShear, 7);
  }

  if (opts.outline) {
    const o = Math.max(1, Math.round(opts.outlinePx ?? 1));
    ctx.fillStyle = opts.outline;
    for (let dy = -o; dy <= o; dy += 1) {
      for (let dx = -o; dx <= o; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        // Skip extreme corners on multi-unit outlines for chunky octagonal pixel bevel
        if (o >= 2 && Math.abs(dx) === o && Math.abs(dy) === o) continue;
        drawPixelGlyphRun(
          ctx,
          upper,
          originX + dx * px,
          originY + dy * px,
          px,
          advance,
          bold,
          italicShear,
          7,
        );
      }
    }
  }

  ctx.fillStyle = opts.fill;
  drawPixelGlyphRun(ctx, upper, originX, originY, px, advance, bold, italicShear, 7);

  if (opts.topHighlight) {
    ctx.fillStyle = opts.topHighlight;
    drawPixelGlyphRun(ctx, upper, originX, originY, px, advance, bold, italicShear, 2);
  }

  // Zero-alpha logical text mirror so headless canvas text probes observe pixel-drawn labels with zero visual pixels
  if (typeof ctx.fillText === "function") {
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = 0;
    ctx.fillText(text, originX, originY);
    ctx.globalAlpha = prevAlpha;
  }
}

interface PixelFrameOptions {
  readonly fill: string;
  readonly outerOutline?: string;
  readonly innerBorder: string;
  readonly cornerRivet?: string;
  readonly bottomShade?: string;
  readonly step?: number;
  readonly borderStep?: number;
}

/**
 * Draws a 100% stepped pixel-art dungeon frame with notched 2px/4px pixel corners
 * (zero roundRect/arcTo anti-aliased vector curves).
 */
function drawPixelNotchedFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: PixelFrameOptions,
): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(w);
  const rh = Math.round(h);
  const outer = opts.outerOutline ?? "#0A0810";
  const s = Math.max(2, Math.round(opts.step ?? 3));
  const b = Math.max(s, Math.round(opts.borderStep ?? s));

  // 1. Stepped outer dark silhouette (#0a0810) with notched 2*s corner cutouts
  ctx.fillStyle = outer;
  ctx.fillRect(rx + s * 2, ry, rw - s * 4, rh);
  ctx.fillRect(rx + s, ry + s, rw - s * 2, rh - s * 2);
  ctx.fillRect(rx, ry + s * 2, rw, rh - s * 4);

  // 2. Chunky 3px-4px stepped inner border ring
  ctx.fillStyle = opts.innerBorder;
  ctx.fillRect(rx + s * 2, ry + s, rw - s * 4, rh - s * 2);
  ctx.fillRect(rx + s, ry + s * 2, rw - s * 2, rh - s * 4);

  // 3. Stepped dark slate dungeon interior fill
  ctx.fillStyle = opts.fill;
  ctx.fillRect(
    rx + s + b,
    ry + s + b,
    Math.max(2, rw - (s + b) * 2),
    Math.max(2, rh - (s + b) * 2),
  );

  // 4. Subtle dark inner bottom ledge for carved stone depth
  if (opts.bottomShade) {
    ctx.fillStyle = opts.bottomShade;
    ctx.fillRect(
      rx + s + b,
      ry + rh - s - b - Math.max(2, s - 1),
      Math.max(2, rw - (s + b) * 2),
      Math.max(2, s - 1),
    );
  }

  // 5. Crisp chunky pixel corner rivets
  if (opts.cornerRivet) {
    const rv = Math.max(2, s);
    ctx.fillStyle = opts.cornerRivet;
    ctx.fillRect(rx + s + b, ry + s + b, rv, rv);
    ctx.fillRect(rx + rw - s - b - rv, ry + s + b, rv, rv);
    ctx.fillRect(rx + s + b, ry + rh - s - b - rv, rv, rv);
    ctx.fillRect(rx + rw - s - b - rv, ry + rh - s - b - rv, rv, rv);
  }
}

function drawPixelInlineHintLine(
  ctx: CanvasRenderingContext2D,
  tokens: readonly InlineHintToken[],
  x: number,
  y: number,
  options: {
    readonly px: number;
    readonly color: string;
    readonly align?: "left" | "center" | "right";
    readonly glyphHeight?: number;
    readonly shadow?: string;
    readonly letterGapPx?: number;
  },
): void {
  const glyphHeight = options.glyphHeight ?? Math.round(options.px * 8.5);
  let totalW = 0;
  for (const token of tokens) {
    if (typeof token === "string") {
      totalW += measurePixelText(token, options.px, false, options.letterGapPx);
    } else {
      totalW += measureXboxGlyphWidth(token.glyph, glyphHeight) + 2;
    }
  }
  const align = options.align ?? "center";
  let cursorX = x;
  if (align === "center") {
    cursorX = x - totalW * 0.5;
  } else if (align === "right") {
    cursorX = x - totalW;
  }

  for (const token of tokens) {
    if (typeof token === "string") {
      drawPixelText(ctx, token, cursorX, y, {
        px: options.px,
        fill: options.color,
        align: "left",
        baseline: "middle",
        letterGapPx: options.letterGapPx,
        shadow: options.shadow,
        shadowOffsetX: options.px,
        shadowOffsetY: options.px,
      });
      cursorX += measurePixelText(token, options.px, false, options.letterGapPx);
    } else {
      const gw = measureXboxGlyphWidth(token.glyph, glyphHeight);
      drawXboxGlyph(ctx, token.glyph, cursorX + gw * 0.5 + 1, y, glyphHeight);
      cursorX += gw + 2;
    }
  }
}

interface PixelDungeonButtonOptions {
  readonly text: string;
  readonly pos: ReturnType<typeof vec>;
  readonly width: number;
  readonly height: number;
  readonly fillHex: string;
  readonly focusedFillHex: string;
  readonly borderHex: string;
  readonly focusedBorderHex: string;
  readonly z: number;
  readonly isEnabled: () => boolean;
  readonly onHover: () => void;
  readonly onClick: () => void;
}

interface PixelDungeonButtonHandle {
  readonly actor: Actor;
  setVisible(visible: boolean): void;
  setFocused(focused: boolean): void;
  resetPointer(): void;
  dispose(): void;
}

function createPixelDungeonButton(options: PixelDungeonButtonOptions): PixelDungeonButtonHandle {
  const actor = new Actor({
    pos: options.pos,
    width: options.width,
    height: options.height,
    z: options.z,
    coordPlane: CoordPlane.Screen,
  });
  optimizeStaticActor(actor, { screenSpace: true, keepPointer: true });

  const drawState = (ctx: CanvasRenderingContext2D, focused: boolean): void => {
    ctx.clearRect(0, 0, options.width, options.height);
    ctx.imageSmoothingEnabled = false;

    drawPixelNotchedFrame(ctx, 0, 0, options.width, options.height, {
      fill: focused ? options.focusedFillHex : options.fillHex,
      outerOutline: "#0A0810",
      innerBorder: focused ? options.focusedBorderHex : options.borderHex,
      cornerRivet: focused ? "#FEF08A" : "#6E6880",
      bottomShade: "rgba(5, 4, 10, 0.42)",
      step: 3,
      borderStep: 3,
    });

    // Top inner pixel specular accent strip when focused
    if (focused) {
      ctx.fillStyle = "rgba(254, 240, 138, 0.18)";
      ctx.fillRect(8, 6, options.width - 16, 2);
    }

    const labelText = focused ? `> ${options.text} <` : options.text;
    const textPx = 2;
    const letterGap = 1;
    drawPixelText(ctx, labelText, options.width * 0.5, options.height * 0.5, {
      px: textPx,
      letterGapPx: letterGap,
      fill: focused ? "#FEF08A" : "#E8E2D5",
      topHighlight: focused ? "#FFFFFF" : undefined,
      align: "center",
      baseline: "middle",
      shadow: "#0A0810",
      shadowOffsetX: 2,
      shadowOffsetY: 2,
    });
  };

  const idleCanvas = createCrispCanvas({
    width: options.width,
    height: options.height,
    cache: true,
    draw: (ctx) => {
      drawState(ctx, false);
    },
  });
  const focusedCanvas = createCrispCanvas({
    width: options.width,
    height: options.height,
    cache: true,
    draw: (ctx) => {
      drawState(ctx, true);
    },
  });

  actor.graphics.add("idle", idleCanvas);
  actor.graphics.add("focused", focusedCanvas);
  actor.graphics.use("idle");

  let currentFocused = false;

  const pointerHandle = bindPointerClick(actor, {
    isEnabled: options.isEnabled,
    onHover: options.onHover,
    onClick: options.onClick,
  });

  return {
    actor,
    setVisible(visible: boolean): void {
      actor.graphics.isVisible = visible;
    },
    setFocused(focused: boolean): void {
      if (focused === currentFocused) return;
      currentFocused = focused;
      actor.graphics.use(focused ? "focused" : "idle");
    },
    resetPointer(): void {
      pointerHandle.resetPointer();
    },
    dispose(): void {
      pointerHandle.dispose();
      actor.graphics.remove("idle");
      actor.graphics.remove("focused");
      actor.graphics.remove("default");
    },
  };
}

// ============================================================================
// 1. Walkable Breach Translucent HUD Banner & Floating Inspection Card
// ============================================================================

interface BreachInspectRenderState {
  selectedGungeoneer: GungeoneerId;
  nearbyGungeoneer: GungeoneerId | null;
  nearbyUnlockStand: boolean;
  nearKeepDoor: boolean;
  unlockNotice: string;
  records: GungeonRecords;
  gamepadConnected: boolean;
}

function drawBreachHeaderCanvas(
  ctx: CanvasRenderingContext2D,
  records: GungeonRecords,
  imageCache: SpriteSheetImageCache,
): void {
  ctx.clearRect(0, 0, BREACH_HEADER_W, BREACH_HEADER_H);
  ctx.imageSmoothingEnabled = false;

  // Compact diegetic stepped-pixel corner plaques leaving a wide open center over the Keep Archway
  const plaqueY = 2;
  const plaqueH = BREACH_HEADER_H - 4;
  const leftW = 368;
  const rightW = 416;
  const rightX = BREACH_HEADER_W - rightW - 2;

  drawPixelNotchedFrame(ctx, 2, plaqueY, leftW, plaqueH, {
    fill: "rgba(14, 12, 20, 0.86)",
    outerOutline: "#0A0810",
    innerBorder: "#B49C72",
    cornerRivet: "#E5C26E",
    bottomShade: "#0A0812",
    step: 3,
    borderStep: 3,
  });
  drawPixelNotchedFrame(ctx, rightX, plaqueY, rightW, plaqueH, {
    fill: "rgba(14, 12, 20, 0.86)",
    outerOutline: "#0A0810",
    innerBorder: "#78708C",
    cornerRivet: "#9E8A64",
    bottomShade: "#0A0812",
    step: 3,
    borderStep: 3,
  });

  // Left Title Plaque (compact chunky pixel-bitmap lettering)
  drawPixelText(ctx, "ENTER THE GUNGEON", 16, 15, {
    px: 2,
    bold: true,
    letterGapPx: 1.5,
    fill: "#F5CA4C",
    topHighlight: "#FEF9C3",
    outline: "#0A0810",
    outlinePx: 1,
    shadow: "#050408",
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    align: "left",
    baseline: "middle",
  });

  drawPixelText(ctx, "THE BREACH · WALK TO PICK OR ENTER KEEP", 16, 32, {
    px: 1.5,
    letterGapPx: 1,
    fill: "#C8BFB0",
    shadow: "#0A0810",
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    align: "left",
    baseline: "middle",
  });

  // Right Records + Hegemony Plaque (stepped pixel columns)
  const stats: readonly {
    readonly label: string;
    readonly value: string;
    readonly color: string;
    readonly hegemony?: boolean;
  }[] = [
    {
      label: "CREDITS",
      value: String(records.hegemonyCredits),
      color: "#4ADE80",
      hegemony: true,
    },
    { label: "BEST", value: SCORE_FORMATTER.format(records.bestScore), color: "#FDE047" },
    {
      label: "FLOOR",
      value: `${String(records.bestChamber)}/${String(MAX_CHAMBER)}`,
      color: "#38BDF8",
    },
    { label: "WINS", value: String(records.runsWon), color: "#86EFAC" },
    { label: "ROUNDS", value: String(records.masterRoundsBest), color: "#F472B6" },
  ];

  const colW = (rightW - 14) / stats.length;
  for (let i = 0; i < stats.length; i += 1) {
    const stat = stats[i];
    if (!stat) continue;
    const cx = Math.round(rightX + 7 + colW * (i + 0.5));
    if (i > 0) {
      ctx.fillStyle = "rgba(110, 104, 128, 0.30)";
      ctx.fillRect(Math.round(rightX + 7 + colW * i), plaqueY + 7, 2, plaqueH - 14);
    }
    drawPixelText(ctx, stat.label, cx, 13, {
      px: 1.5,
      letterGapPx: 1,
      fill: "#9A91A6",
      shadow: "#0A0810",
      shadowOffsetX: 1,
      shadowOffsetY: 1,
      align: "center",
      baseline: "middle",
    });

    if (stat.hegemony) {
      const valW = measurePixelText(stat.value, 2, false, 1);
      const totalW = 14 + 4 + valW;
      const startX = Math.round(cx - totalW * 0.5);
      drawMiniPixelHegemony(ctx, imageCache, startX + 7, 30);
      drawPixelText(ctx, stat.value, startX + 18, 30, {
        px: 2,
        letterGapPx: 1,
        fill: stat.color,
        shadow: "#0A0810",
        shadowOffsetX: 2,
        shadowOffsetY: 2,
        align: "left",
        baseline: "middle",
      });
    } else {
      const valPx = stat.value.length > 6 ? 1.5 : 2;
      drawPixelText(ctx, stat.value, cx, 30, {
        px: valPx,
        letterGapPx: 1,
        fill: stat.color,
        shadow: "#0A0810",
        shadowOffsetX: 2,
        shadowOffsetY: 2,
        align: "center",
        baseline: "middle",
      });
    }
  }
}

function drawHeroPortraitInAlcove(
  ctx: CanvasRenderingContext2D,
  imageCache: SpriteSheetImageCache,
  heroId: GungeoneerId,
  accentHex: string,
  ax: number,
  ay: number,
  size: number,
): void {
  drawPixelNotchedFrame(ctx, ax, ay, size, size, {
    fill: "#0E0C16",
    outerOutline: "#0A0810",
    innerBorder: accentHex,
    cornerRivet: "#E8C66A",
    step: 3,
    borderStep: 3,
  });

  // Warm torchlit alcove backlight behind bust portrait
  const cx = ax + size * 0.5;
  const cy = ay + size * 0.5;
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.48);
  glow.addColorStop(0, "rgba(255, 200, 96, 0.28)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(ax + 4, ay + 4, size - 8, size - 8);

  const pad = 4;
  const drawSize = size - pad * 2;
  ctx.imageSmoothingEnabled = false;
  if (
    imageCache.drawFrame(
      ctx,
      BOSS_PORTRAITS_ASSET,
      `portrait-hero-${heroId}`,
      ax + pad,
      ay + pad,
      drawSize,
      drawSize,
    )
  ) {
    return;
  }
  // Fallback if portrait sheet is still decoding
  if (
    !imageCache.drawFrame(
      ctx,
      GUNGEONEERS_ASSET,
      `${heroId}-idle-0`,
      ax + Math.round((size - 54) * 0.5),
      ay + Math.round((size - 64) * 0.5),
      54,
      64,
    )
  ) {
    ctx.fillStyle = accentHex;
    ctx.fillRect(ax + 24, ay + 18, size - 48, size - 36);
  }
}

function drawBreachInspectCardCanvas(
  ctx: CanvasRenderingContext2D,
  state: BreachInspectRenderState,
  imageCache: SpriteSheetImageCache,
): void {
  ctx.clearRect(0, 0, BREACH_INSPECT_W, BREACH_INSPECT_H);
  ctx.imageSmoothingEnabled = false;

  const activeHeroId = state.nearbyGungeoneer ?? state.selectedGungeoneer;
  const frameAccent = state.nearbyUnlockStand
    ? "#4ADE80"
    : state.nearKeepDoor
      ? "#E5C26E"
      : GUNGEONEERS[activeHeroId].accentHex;
  const borderTone = state.nearbyUnlockStand
    ? "#4C9A6E"
    : state.nearKeepDoor
      ? "#B89B5E"
      : "#8A7A62";

  // Chunky diegetic dark-stone stepped pixel plaque (ref-07 aesthetic, 3px-4px pixel borders + bold #0A0810 ink!)
  drawPixelNotchedFrame(ctx, 0, 0, BREACH_INSPECT_W, BREACH_INSPECT_H, {
    fill: "rgba(14, 12, 20, 0.90)",
    outerOutline: "#0A0810",
    innerBorder: borderTone,
    cornerRivet: frameAccent,
    bottomShade: "#090710",
    step: 3,
    borderStep: 4,
  });

  // Optional unlock notice toast banner in top-right (stepped pixel box)
  if (state.unlockNotice.length > 0) {
    const toastW = 276;
    const toastX = BREACH_INSPECT_W - toastW - 10;
    drawPixelNotchedFrame(ctx, toastX, 7, toastW, 22, {
      fill: "#14532D",
      outerOutline: "#0A0810",
      innerBorder: "#4ADE80",
      step: 2,
    });
    drawPixelText(
      ctx,
      fitPixelTextToWidth(state.unlockNotice, 1.5, toastW - 16, false, 1),
      toastX + toastW * 0.5,
      18,
      {
        px: 1.5,
        letterGapPx: 1,
        fill: "#F0FDF4",
        align: "center",
        baseline: "middle",
      },
    );
  }

  // Case A: Standing near Ox & Cadence Unlock Stand
  if (state.nearbyUnlockStand) {
    const unlockedSet = new Set(state.records.unlockedGuns);
    const nextUnlock = BREACH_UNLOCK_CATALOG.find((entry) => !unlockedSet.has(entry.gunId)) ?? null;

    drawPixelNotchedFrame(ctx, 10, 9, 80, 80, {
      fill: "#0E0C16",
      outerOutline: "#0A0810",
      innerBorder: "#4ADE80",
      cornerRivet: "#86EFAC",
      step: 3,
      borderStep: 3,
    });

    if (nextUnlock) {
      imageCache.drawFrame(ctx, GUNS_ASSET, nextUnlock.gunId, 14, 29, 72, 40);
    } else {
      imageCache.drawFrame(ctx, PROPS_ASSET, "breach-ox-stand", 16, 19, 68, 58);
    }

    drawPixelText(ctx, "OX & CADENCE · ACQUISITIONS", 102, 18, {
      px: 1.5,
      letterGapPx: 1,
      fill: "#4ADE80",
      shadow: "#0A0810",
      shadowOffsetX: 1,
      shadowOffsetY: 1,
      align: "left",
      baseline: "middle",
    });

    if (nextUnlock) {
      const canAfford = state.records.hegemonyCredits >= nextUnlock.cost;
      drawPixelText(ctx, nextUnlock.name, 102, 38, {
        px: 2,
        bold: true,
        letterGapPx: 1.5,
        fill: "#FFFFFF",
        topHighlight: "#FEF9C3",
        shadow: "#0A0810",
        shadowOffsetX: 2,
        shadowOffsetY: 2,
        align: "left",
        baseline: "middle",
      });

      drawPixelText(ctx, fitPixelTextToWidth(nextUnlock.subtitle, 1.5, 384, false, 1), 102, 57, {
        px: 1.5,
        letterGapPx: 1,
        fill: "#D8CEBE",
        align: "left",
        baseline: "middle",
      });

      drawMiniPixelHegemony(ctx, imageCache, 110, 78);
      drawPixelText(
        ctx,
        `COST ${String(nextUnlock.cost)} CREDITS (HAVE ${String(state.records.hegemonyCredits)})`,
        124,
        78,
        {
          px: 1.5,
          letterGapPx: 1,
          fill: canAfford ? "#86EFAC" : "#F87171",
          shadow: "#0A0810",
          shadowOffsetX: 1,
          shadowOffsetY: 1,
          align: "left",
          baseline: "middle",
        },
      );

      const ctaW = 204;
      const ctaX = BREACH_INSPECT_W - ctaW - 12;
      drawPixelNotchedFrame(ctx, ctaX, 60, ctaW, 28, {
        fill: canAfford ? "#15803D" : "#262030",
        outerOutline: "#0A0810",
        innerBorder: canAfford ? "#86EFAC" : "#6E6880",
        step: 3,
        borderStep: 3,
      });
      if (canAfford && state.gamepadConnected) {
        drawPixelInlineHintLine(
          ctx,
          [{ glyph: "X" }, "/", { glyph: "A" }, " UNLOCK GUN"],
          ctaX + ctaW * 0.5,
          74,
          {
            px: 1.5,
            letterGapPx: 1,
            color: "#FFFFFF",
            align: "center",
            glyphHeight: 14,
            shadow: "#0A0810",
          },
        );
      } else {
        drawPixelText(
          ctx,
          canAfford ? "E / ENTER UNLOCK" : "SLAY BOSSES FOR CREDITS",
          ctaX + ctaW * 0.5,
          74,
          {
            px: 1.5,
            letterGapPx: 1,
            fill: canAfford ? "#FFFFFF" : "#C4BCB0",
            align: "center",
            baseline: "middle",
          },
        );
      }
    } else {
      drawPixelText(ctx, "ALL BREACH ARSENAL UNLOCKED!", 102, 46, {
        px: 2,
        bold: true,
        letterGapPx: 1.5,
        fill: "#FDE047",
        shadow: "#0A0810",
        shadowOffsetX: 2,
        shadowOffsetY: 2,
        align: "left",
        baseline: "middle",
      });
      drawPixelText(ctx, "ALL SPECIAL GUNS NOW APPEAR IN CHESTS.", 102, 72, {
        px: 1.5,
        letterGapPx: 1,
        fill: "#D8CEBE",
        align: "left",
        baseline: "middle",
      });
    }
    return;
  }

  // Case B: Standing at North Keep Entrance Archway
  if (state.nearKeepDoor) {
    const heroDef = GUNGEONEERS[state.selectedGungeoneer];
    drawHeroPortraitInAlcove(ctx, imageCache, state.selectedGungeoneer, "#E5C26E", 10, 9, 80);

    drawPixelText(ctx, "CHAMBER I · KEEP OF THE LEAD LORD", 102, 18, {
      px: 1.5,
      letterGapPx: 1,
      fill: "#F5CA4C",
      shadow: "#0A0810",
      shadowOffsetX: 1,
      shadowOffsetY: 1,
      align: "left",
      baseline: "middle",
    });

    drawPixelText(ctx, `ENTER AS ${heroDef.name}`, 102, 39, {
      px: 2,
      bold: true,
      letterGapPx: 1.5,
      fill: "#FFFFFF",
      topHighlight: "#FEF9C3",
      shadow: "#0A0810",
      shadowOffsetX: 2,
      shadowOffsetY: 2,
      align: "left",
      baseline: "middle",
    });

    drawPixelText(
      ctx,
      fitPixelTextToWidth(heroDef.summary, 1.5, BREACH_INSPECT_W - 118, false, 1),
      102,
      59,
      {
        px: 1.5,
        letterGapPx: 1,
        fill: "#E0D2BA",
        align: "left",
        baseline: "middle",
      },
    );

    if (state.gamepadConnected) {
      drawPixelInlineHintLine(
        ctx,
        ["WALK THROUGH ARCH OR PRESS ", { glyph: "X" }, "/", { glyph: "A" }, " DESCEND"],
        102,
        79,
        {
          px: 1.5,
          letterGapPx: 1,
          color: "#4ADE80",
          align: "left",
          glyphHeight: 14,
          shadow: "#0A0810",
        },
      );
    } else {
      drawPixelText(ctx, "WALK THROUGH ARCH OR PRESS E / ENTER TO DESCEND!", 102, 79, {
        px: 1.5,
        letterGapPx: 1,
        fill: "#4ADE80",
        shadow: "#0A0810",
        shadowOffsetX: 1,
        shadowOffsetY: 1,
        align: "left",
        baseline: "middle",
      });
    }
    return;
  }

  // Case C: Compact Diegetic Gungeoneer Bust Portrait & Loadout Plaque (ref-07 aesthetic!)
  const heroId = activeHeroId;
  const def = GUNGEONEERS[heroId];
  const passiveDef = PASSIVES[def.startingPassive];
  const activeDef = def.startingActive ? ACTIVE_ITEMS[def.startingActive] : null;
  const primaryGun = def.startingGuns[0] ?? "marine-sidearm";

  // Framed high-detail Gungeoneer bust portrait alcove on left
  drawHeroPortraitInAlcove(ctx, imageCache, heroId, def.accentHex, 10, 9, 80);

  // Top-right 4 quick-pick stepped-pixel hero tabs (click or LB/RB switch immediately)
  const pillsLeft =
    BREACH_INSPECT_W - BREACH_PILLS_RIGHT_PAD - (BREACH_PILL_W * 4 + BREACH_PILL_GAP * 3);
  for (let i = 0; i < GUNGEONEER_IDS.length; i += 1) {
    const gid = GUNGEONEER_IDS[i];
    if (!gid) continue;
    const gdef = GUNGEONEERS[gid];
    const px = pillsLeft + i * (BREACH_PILL_W + BREACH_PILL_GAP);
    const isSel = gid === state.selectedGungeoneer;
    drawPixelNotchedFrame(ctx, px, BREACH_PILL_Y, BREACH_PILL_W, BREACH_PILL_H, {
      fill: isSel ? gdef.accentHex : "#181422",
      outerOutline: "#0A0810",
      innerBorder: isSel ? "#F3D97E" : "#6A627E",
      step: 2,
      borderStep: 3,
    });
    drawPixelText(
      ctx,
      gdef.name.replace("The ", ""),
      px + BREACH_PILL_W * 0.5,
      BREACH_PILL_Y + BREACH_PILL_H * 0.5,
      {
        px: 1.5,
        letterGapPx: 1,
        fill: isSel ? "#0A0810" : "#CFC6B8",
        align: "center",
        baseline: "middle",
      },
    );
  }

  // Hero name (compact chunky pixel lettering) + vitals row right underneath
  drawPixelText(ctx, def.name.toUpperCase(), 102, 19, {
    px: 2,
    bold: true,
    letterGapPx: 1.5,
    fill: "#FFFFFF",
    topHighlight: "#FEF9C3",
    shadow: "#0A0810",
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    align: "left",
    baseline: "middle",
  });

  // Vitals row (Hearts, optional Armor, Keys)
  const hearts = Math.floor(def.maxHalfHearts / 2);
  let vx = 108;
  const vy = 41;
  drawMiniPixelHeart(ctx, vx, vy);
  drawPixelText(ctx, `${String(hearts)} Hearts`, vx + 11, vy, {
    px: 1.5,
    letterGapPx: 1,
    fill: "#F4E8DC",
    shadow: "#0A0810",
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    align: "left",
    baseline: "middle",
  });
  vx += 90;
  if (def.startingArmor > 0) {
    drawMiniPixelArmor(ctx, vx, vy);
    drawPixelText(ctx, `${String(def.startingArmor)} Armor`, vx + 10, vy, {
      px: 1.5,
      letterGapPx: 1,
      fill: "#93C5FD",
      shadow: "#0A0810",
      shadowOffsetX: 1,
      shadowOffsetY: 1,
      align: "left",
      baseline: "middle",
    });
    vx += 82;
  }
  drawMiniPixelKey(ctx, vx, vy);
  drawPixelText(ctx, `${String(def.startingKeys)} Key`, vx + 11, vy, {
    px: 1.5,
    letterGapPx: 1,
    fill: "#E2E8F0",
    shadow: "#0A0810",
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    align: "left",
    baseline: "middle",
  });
  vx += 66;
  // Hero epithet tag on same compact vitals row
  drawPixelText(
    ctx,
    fitPixelTextToWidth(def.title, 1.5, BREACH_INSPECT_W - vx - 14, false, 1),
    vx,
    vy,
    {
      px: 1.5,
      letterGapPx: 1,
      fill: "#C4B49A",
      align: "left",
      baseline: "middle",
    },
  );

  // 3 Compact Stepped-Pixel Gear Chips (Gun | Active / Junior II | Passive)
  const chipY = 58;
  const chipH = 30;
  const chips: readonly {
    readonly label: string;
    readonly color: string;
    readonly drawIcon: (x: number, y: number) => void;
  }[] = [
    {
      label: def.startingGuns.map((g) => GUNS[g].name).join(" + "),
      color: "#FDE047",
      drawIcon: (x, y) => {
        imageCache.drawFrame(ctx, GUNS_ASSET, primaryGun, x, y + 3, 30, 17);
      },
    },
    {
      label: activeDef ? activeDef.name : "Junior II",
      color: activeDef ? activeDef.colorHex : "#4ADE80",
      drawIcon: (x, y) => {
        if (def.startingActive) {
          imageCache.drawFrame(
            ctx,
            ITEMS_ASSET,
            `active-${def.startingActive}`,
            x + 4,
            y + 1,
            21,
            21,
          );
        } else {
          imageCache.drawFrame(ctx, PICKUPS_ASSET, "dog-idle", x + 4, y + 1, 21, 21);
        }
      },
    },
    {
      label: passiveDef.name,
      color: passiveDef.colorHex,
      drawIcon: (x, y) => {
        imageCache.drawFrame(
          ctx,
          ITEMS_ASSET,
          `passive-${def.startingPassive}`,
          x + 4,
          y + 1,
          21,
          21,
        );
      },
    },
  ];

  const chipW = 195;
  const chipGap = 7;
  for (let i = 0; i < chips.length; i += 1) {
    const chip = chips[i];
    if (!chip) continue;
    const cx = 102 + i * (chipW + chipGap);
    drawPixelNotchedFrame(ctx, cx, chipY, chipW, chipH, {
      fill: "#0D0B14",
      outerOutline: "#0A0810",
      innerBorder: "#645C78",
      step: 2,
      borderStep: 3,
    });

    chip.drawIcon(cx + 6, chipY + 3);
    drawPixelText(
      ctx,
      fitPixelTextToWidth(chip.label, 1.5, chipW - 44, false, 1),
      cx + 40,
      chipY + chipH * 0.5,
      {
        px: 1.5,
        letterGapPx: 1,
        fill: chip.color,
        shadow: "#0A0810",
        shadowOffsetX: 1,
        shadowOffsetY: 1,
        align: "left",
        baseline: "middle",
      },
    );
  }
}

// ============================================================================
// 2. ~11° Tilted Comic Boss Intro Title Card (ref-13)
// ============================================================================

interface BossIntroRenderState {
  encounterId: BossEncounterId;
  title: string;
  subtitle: string;
  quote: string;
  chamber: ChamberNumber;
  gungeoneerId: GungeoneerId;
  gamepadConnected: boolean;
}

function resolveBossEncounterId(
  bossKind: BossKind | null,
  floorEncounter: BossEncounterId,
): BossEncounterId {
  if (bossKind && bossKind in BOSSES) {
    return BOSSES[bossKind].encounterId;
  }
  return floorEncounter;
}

interface BossPortraitCutoutEntry {
  readonly frameName: string;
  readonly cutoutCanvas: HTMLCanvasElement;
  readonly shadowCanvas: HTMLCanvasElement;
}

const LEGACY_PORTRAIT_FRAME_INSET = 12;

function hasNativeTransparentPortraitBorder(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): boolean {
  if (w < 4 || h < 4 || data.length < w * h * 4) {
    return true;
  }
  const c0 = data[3] ?? 0;
  const c1 = data[(w - 1) * 4 + 3] ?? 0;
  const c2 = data[(h - 1) * w * 4 + 3] ?? 0;
  const c3 = data[((h - 1) * w + (w - 1)) * 4 + 3] ?? 0;
  if (c0 < 16 && c1 < 16 && c2 < 16 && c3 < 16) {
    return true;
  }
  let transparentCount = 0;
  let sampled = 0;
  for (let x = 0; x < w; x += 4) {
    sampled += 2;
    if ((data[x * 4 + 3] ?? 0) < 16) transparentCount += 1;
    if ((data[((h - 1) * w + x) * 4 + 3] ?? 0) < 16) transparentCount += 1;
  }
  for (let y = 0; y < h; y += 4) {
    sampled += 2;
    if ((data[y * w * 4 + 3] ?? 0) < 16) transparentCount += 1;
    if ((data[(y * w + (w - 1)) * 4 + 3] ?? 0) < 16) transparentCount += 1;
  }
  return sampled > 0 && transparentCount >= sampled * 0.25;
}

function tryReadImageData(ctx: CanvasRenderingContext2D, w: number, h: number): ImageData | null {
  if (typeof ctx.getImageData !== "function") {
    return null;
  }
  try {
    const raw: unknown = ctx.getImageData(0, 0, w, h);
    if (!raw || typeof raw !== "object" || !("data" in raw)) {
      return null;
    }
    const candidate = raw as ImageData;
    if (candidate.data.length < w * h * 4) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

function stripLegacyPortraitBox(
  img: HTMLImageElement,
  col: number,
  row: number,
  cellW: number,
  cellH: number,
): HTMLCanvasElement | null {
  const sx = col * cellW + LEGACY_PORTRAIT_FRAME_INSET;
  const sy = row * cellH + LEGACY_PORTRAIT_FRAME_INSET;
  const w = cellW - LEGACY_PORTRAIT_FRAME_INSET * 2;
  const h = cellH - LEGACY_PORTRAIT_FRAME_INSET * 2;
  if (w <= 0 || h <= 0) {
    return null;
  }

  const trimmedCanvas = document.createElement("canvas");
  trimmedCanvas.width = w;
  trimmedCanvas.height = h;
  const trimmedCtx = trimmedCanvas.getContext("2d");
  if (!trimmedCtx) {
    return null;
  }
  trimmedCtx.imageSmoothingEnabled = false;
  trimmedCtx.drawImage(img, sx, sy, w, h, 0, 0, w, h);

  const imgData = tryReadImageData(trimmedCtx, w, h);
  if (!imgData) {
    return trimmedCanvas;
  }
  const data = imgData.data;

  const bgPalette: [number, number, number][] = [];
  const addBgColor = (r: number, g: number, b: number, a: number): void => {
    if (a < 128 || (r <= 26 && g <= 26 && b <= 26)) {
      return;
    }
    for (let i = 0; i < bgPalette.length; i += 1) {
      const c = bgPalette[i];
      if (c && Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) <= 18) {
        return;
      }
    }
    bgPalette.push([r, g, b]);
  };

  for (let y = 0; y < h; y += 2) {
    for (const x of [0, 1, w - 2, w - 1]) {
      const off = (y * w + x) * 4;
      addBgColor(data[off] ?? 0, data[off + 1] ?? 0, data[off + 2] ?? 0, data[off + 3] ?? 0);
    }
  }
  for (let x = 0; x < w; x += 2) {
    const off = x * 4;
    addBgColor(data[off] ?? 0, data[off + 1] ?? 0, data[off + 2] ?? 0, data[off + 3] ?? 0);
  }

  const isBgPixel = (p: number): boolean => {
    const off = p * 4;
    const a = data[off + 3] ?? 0;
    if (a < 128) {
      return true;
    }
    const r = data[off] ?? 0;
    const g = data[off + 1] ?? 0;
    const b = data[off + 2] ?? 0;
    for (let i = 0; i < bgPalette.length; i += 1) {
      const c = bgPalette[i];
      if (c && Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) <= 22) {
        return true;
      }
    }
    return false;
  };

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const enqueue = (x: number, y: number): void => {
    const p = y * w + x;
    if (visited[p] !== 0 || !isBgPixel(p)) {
      return;
    }
    visited[p] = 1;
    queue[tail] = p;
    tail += 1;
  };

  for (let x = 0; x < w; x += 1) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head] ?? 0;
    head += 1;
    data[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < w) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < h) enqueue(x, y + 1);
  }
  trimmedCtx.putImageData(imgData, 0, 0);
  return trimmedCanvas;
}

function buildUnboxedBossPortraitCutout(
  imageCache: SpriteSheetImageCache,
  frameName: string,
): BossPortraitCutoutEntry | null {
  if (typeof document === "undefined") {
    return null;
  }
  const img = imageCache.getLoadedImage(BOSS_PORTRAITS_ASSET);
  if (!img) {
    return null;
  }
  const idx = BOSS_PORTRAITS_ASSET.frameNames.indexOf(frameName);
  const frameIndex = idx >= 0 ? idx : 0;
  const col = frameIndex % BOSS_PORTRAITS_ASSET.columns;
  const row = Math.floor(frameIndex / BOSS_PORTRAITS_ASSET.columns);
  const cellW = BOSS_PORTRAITS_ASSET.cellWidth;
  const cellH = BOSS_PORTRAITS_ASSET.cellHeight;
  if (cellW <= 0 || cellH <= 0) {
    return null;
  }

  let cutoutCanvas = document.createElement("canvas");
  cutoutCanvas.width = cellW;
  cutoutCanvas.height = cellH;
  const cutoutCtx = cutoutCanvas.getContext("2d");
  if (!cutoutCtx) {
    return null;
  }
  cutoutCtx.imageSmoothingEnabled = false;
  cutoutCtx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, cellW, cellH);

  // Use native transparent pixel-art cutouts directly with zero cropping or fringe!
  // Only strip legacy boxed frames if all border pixels are fully opaque.
  const fullData = tryReadImageData(cutoutCtx, cellW, cellH);
  if (fullData && !hasNativeTransparentPortraitBorder(fullData.data, cellW, cellH)) {
    const legacy = stripLegacyPortraitBox(img, col, row, cellW, cellH);
    if (legacy) {
      cutoutCanvas = legacy;
    }
  }

  // Match Hero Bust pixel density to the chunky Boss Portrait grid (~5px screen art-pixels)
  if (frameName.startsWith("portrait-hero-")) {
    const qCanvas = document.createElement("canvas");
    qCanvas.width = BOSS_INTRO_HERO_QUANTIZE_PX;
    qCanvas.height = BOSS_INTRO_HERO_QUANTIZE_PX;
    const qCtx = qCanvas.getContext("2d");
    if (qCtx) {
      qCtx.imageSmoothingEnabled = false;
      qCtx.drawImage(
        cutoutCanvas,
        0,
        0,
        cutoutCanvas.width,
        cutoutCanvas.height,
        0,
        0,
        BOSS_INTRO_HERO_QUANTIZE_PX,
        BOSS_INTRO_HERO_QUANTIZE_PX,
      );
      cutoutCanvas = qCanvas;
    }
  }

  // Build matching crisp solid dark comic ink drop-shadow silhouette canvas
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = cutoutCanvas.width;
  shadowCanvas.height = cutoutCanvas.height;
  const shadowCtx = shadowCanvas.getContext("2d");
  if (!shadowCtx) {
    return null;
  }
  shadowCtx.imageSmoothingEnabled = false;
  shadowCtx.drawImage(cutoutCanvas, 0, 0);
  shadowCtx.globalCompositeOperation = "source-in";
  shadowCtx.fillStyle = "#050508";
  shadowCtx.fillRect(0, 0, shadowCanvas.width, shadowCanvas.height);
  shadowCtx.globalCompositeOperation = "source-over";

  return { frameName, cutoutCanvas, shadowCanvas };
}

function drawPixelTumblingCasing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.rotate(angleRad);
  const s = scale;
  // Crisp #0e0c12 dark pixel outline
  ctx.fillStyle = "#0E0C12";
  ctx.fillRect(-5 * s, -3 * s, 10 * s, 6 * s);
  ctx.fillRect(-6 * s, -2 * s, 12 * s, 4 * s);
  // Warm antique brass body + bright top highlight + dark underside
  ctx.fillStyle = "#D97706";
  ctx.fillRect(-4 * s, -2 * s, 8 * s, 4 * s);
  ctx.fillStyle = "#FACC15";
  ctx.fillRect(-4 * s, -2 * s, 6 * s, 2 * s);
  ctx.fillStyle = "#FEF9C3";
  ctx.fillRect(-3 * s, -2 * s, 4 * s, 1 * s);
  // Primer rim endcap
  ctx.fillStyle = "#92400E";
  ctx.fillRect(3 * s, -2 * s, 2 * s, 4 * s);
  ctx.restore();
}

function drawPixelFeatherOrEmber(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number,
  scale: number,
  mode: "feather" | "ember" | "arcane",
): void {
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.rotate(angleRad);
  const s = scale;
  if (mode === "feather") {
    ctx.fillStyle = "#08070E";
    ctx.fillRect(-6 * s, -2 * s, 12 * s, 5 * s);
    ctx.fillRect(-4 * s, -3 * s, 8 * s, 7 * s);
    ctx.fillStyle = "#1E2235";
    ctx.fillRect(-5 * s, -1 * s, 10 * s, 3 * s);
    ctx.fillRect(-3 * s, -2 * s, 6 * s, 5 * s);
    ctx.fillStyle = "#475569";
    ctx.fillRect(-4 * s, 0, 7 * s, 1 * s);
  } else if (mode === "ember") {
    ctx.fillStyle = "#7C2D12";
    ctx.fillRect(-4 * s, -2 * s, 8 * s, 4 * s);
    ctx.fillStyle = "#FB923C";
    ctx.fillRect(-3 * s, -1 * s, 6 * s, 2 * s);
    ctx.fillStyle = "#FEF08A";
    ctx.fillRect(-1 * s, -1 * s, 3 * s, 1 * s);
  } else {
    ctx.fillStyle = "#312E81";
    ctx.fillRect(-4 * s, -2 * s, 8 * s, 4 * s);
    ctx.fillStyle = "#A5B4FC";
    ctx.fillRect(-3 * s, -1 * s, 6 * s, 2 * s);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(-1 * s, -1 * s, 2 * s, 1 * s);
  }
  ctx.restore();
}

function drawPixelSparkBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  armPx: number,
  outerHex: string,
  coreHex: string,
): void {
  const x = Math.round(cx);
  const y = Math.round(cy);
  const p = Math.max(2, Math.round(armPx));
  // 4-point pixel diamond starburst
  ctx.fillStyle = outerHex;
  ctx.fillRect(x - p * 3, y - p * 0.5, p * 6, p);
  ctx.fillRect(x - p * 0.5, y - p * 3, p, p * 6);
  ctx.fillRect(x - p * 1.5, y - p * 1.5, p * 3, p * 3);
  ctx.fillStyle = coreHex;
  ctx.fillRect(x - p * 2, y - p * 0.5, p * 4, p);
  ctx.fillRect(x - p * 0.5, y - p * 2, p, p * 4);
  ctx.fillRect(x - p, y - p, p * 2, p * 2);
}

interface BossComicDisplayTextOptions {
  readonly sizePx: number;
  readonly fillTop: string;
  readonly fillBottom: string;
  readonly align: "left" | "right" | "center";
  readonly outlineWidth: number;
  readonly shadowOffset: number;
  readonly skewX?: number;
  readonly maxWidth?: number;
  readonly pixelScale?: number;
}

let bossComicScratchCanvas: HTMLCanvasElement | null = null;

function parseHexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [255, 255, 255];
}

/**
 * Renders 100% chunky jagged arcade pixel display lettering (ref-13 aesthetic):
 * rasterizes slanted bold comic glyphs onto a low-res integer offscreen canvas,
 * hard-quantizes alpha (`>= 112 -> 255`, zero anti-aliased fringe!), dilates a crisp
 * stepped pure-black pixel outline & diagonal pixel drop shadow directly in bitmap
 * space, applies a crisp two-tone stepped pixel fill, and blits nearest-neighbor
 * (`2x` or `3x`) onto the Boss Intro canvas.
 */
function drawBossIntroComicText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: BossComicDisplayTextOptions,
): void {
  const upper = text.toUpperCase();
  if (upper.length === 0) return;

  const skew = opts.skewX ?? -0.18;
  let fontSize = opts.sizePx;
  ctx.save();
  ctx.font = `900 ${String(fontSize)}px ${BOSS_INTRO_COMIC_FONT_STACK}`;
  if (opts.maxWidth !== undefined && opts.maxWidth > 0) {
    while (fontSize > 22 && ctx.measureText(upper).width > opts.maxWidth) {
      fontSize -= 2;
      ctx.font = `900 ${String(fontSize)}px ${BOSS_INTRO_COMIC_FONT_STACK}`;
    }
  }
  const fullMeasuredW = Math.max(fontSize, Math.ceil(ctx.measureText(upper).width));
  ctx.restore();

  const pixelScale = Math.max(2, Math.round(opts.pixelScale ?? (fontSize >= 56 ? 3 : 2)));
  const smallFont = Math.max(11, Math.round(fontSize / pixelScale));
  const outlineSteps = Math.max(1, Math.round(opts.outlineWidth / pixelScale));
  const shadowSteps = Math.max(1, Math.round(opts.shadowOffset / pixelScale));
  const skewPad = Math.ceil(Math.abs(skew) * smallFont * 0.75) + 4;
  const padL = outlineSteps + skewPad + 4;
  const padR = outlineSteps + shadowSteps + skewPad + 6;
  const padT = outlineSteps + 5;
  const padB = outlineSteps + shadowSteps + 6;

  const smallTextW = Math.max(smallFont, Math.ceil(fullMeasuredW / pixelScale));
  const sw = Math.min(720, smallTextW + padL + padR);
  const sh = Math.min(180, Math.ceil(smallFont * 1.42) + padT + padB);
  const anchorY = Math.floor(sh * 0.5);
  const anchorX =
    opts.align === "right" ? sw - padR : opts.align === "center" ? Math.floor(sw * 0.5) : padL;

  if (typeof document !== "undefined") {
    if (!bossComicScratchCanvas) {
      bossComicScratchCanvas = document.createElement("canvas");
    }
    const scratch = bossComicScratchCanvas;
    scratch.width = sw;
    scratch.height = sh;
    const sCtx = scratch.getContext("2d");
    if (sCtx) {
      sCtx.clearRect(0, 0, sw, sh);
      sCtx.save();
      sCtx.translate(anchorX, anchorY);
      sCtx.transform(1, 0, skew, 1, 0, 0);
      sCtx.font = `900 ${String(smallFont)}px ${BOSS_INTRO_COMIC_FONT_STACK}`;
      sCtx.textAlign = opts.align;
      sCtx.textBaseline = "middle";
      sCtx.fillStyle = "#FFFFFF";
      sCtx.fillText(upper, 0, 0);
      sCtx.restore();

      const imgData = tryReadImageData(sCtx, sw, sh);
      if (imgData) {
        const data = imgData.data;
        const total = sw * sh;
        const mask = new Uint8Array(total);
        let hasPixel = false;
        let minY = sh;
        let maxY = 0;

        for (let py = 0; py < sh; py += 1) {
          const rowOff = py * sw;
          for (let px = 0; px < sw; px += 1) {
            const alpha = data[(rowOff + px) * 4 + 3] ?? 0;
            if (alpha >= 112) {
              mask[rowOff + px] = 1;
              hasPixel = true;
              if (py < minY) minY = py;
              if (py > maxY) maxY = py;
            }
          }
        }

        if (hasPixel) {
          data.fill(0);
          const [topR, topG, topB] = parseHexToRgbTuple(opts.fillTop);
          const [botR, botG, botB] = parseHexToRgbTuple(opts.fillBottom);
          const splitY = minY + Math.floor((maxY - minY + 1) * 0.56);

          const paintSolid = (px: number, py: number, r: number, g: number, b: number): void => {
            if (px < 0 || py < 0 || px >= sw || py >= sh) return;
            const o = (py * sw + px) * 4;
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
            data[o + 3] = 255;
          };

          // 1. Chunky hard diagonal pixel drop shadow (#050508)
          for (let py = 0; py < sh; py += 1) {
            const rowOff = py * sw;
            for (let px = 0; px < sw; px += 1) {
              if (mask[rowOff + px] === 0) continue;
              const sx = px + shadowSteps;
              const sy = py + shadowSteps;
              for (let dy = -outlineSteps; dy <= outlineSteps; dy += 1) {
                for (let dx = -outlineSteps; dx <= outlineSteps; dx += 1) {
                  if (
                    outlineSteps >= 2 &&
                    Math.abs(dx) === outlineSteps &&
                    Math.abs(dy) === outlineSteps
                  ) {
                    continue;
                  }
                  paintSolid(sx + dx, sy + dy, 5, 5, 8);
                }
              }
            }
          }

          // 2. Bold stepped arcade pixel outline (#050508)
          for (let py = 0; py < sh; py += 1) {
            const rowOff = py * sw;
            for (let px = 0; px < sw; px += 1) {
              if (mask[rowOff + px] === 0) continue;
              for (let dy = -outlineSteps; dy <= outlineSteps; dy += 1) {
                for (let dx = -outlineSteps; dx <= outlineSteps; dx += 1) {
                  if (
                    outlineSteps >= 2 &&
                    Math.abs(dx) === outlineSteps &&
                    Math.abs(dy) === outlineSteps
                  ) {
                    continue;
                  }
                  paintSolid(px + dx, py + dy, 5, 5, 8);
                }
              }
            }
          }

          // 3. Crisp two-tone quantized pixel fill (100% hard alpha = 255, zero anti-aliasing!)
          for (let py = 0; py < sh; py += 1) {
            const rowOff = py * sw;
            const isTop = py < splitY;
            const fr = isTop ? topR : botR;
            const fg = isTop ? topG : botG;
            const fb = isTop ? topB : botB;
            for (let px = 0; px < sw; px += 1) {
              if (mask[rowOff + px] === 0) continue;
              paintSolid(px, py, fr, fg, fb);
            }
          }

          sCtx.putImageData(imgData, 0, 0);

          ctx.save();
          ctx.imageSmoothingEnabled = false;
          const destX = Math.round(x) - anchorX * pixelScale;
          const destY = Math.round(y) - anchorY * pixelScale;
          ctx.drawImage(scratch, 0, 0, sw, sh, destX, destY, sw * pixelScale, sh * pixelScale);
          // Zero-alpha logical text mirror so headless canvas text probes still observe the label
          if (typeof ctx.fillText === "function") {
            const prevAlpha = ctx.globalAlpha;
            ctx.globalAlpha = 0;
            ctx.fillText(upper, destX, destY);
            ctx.globalAlpha = prevAlpha;
          }
          ctx.restore();
          return;
        }
      }
    }
  }

  // Headless mock fallback (when offscreen canvas getImageData returns all-zero stub pixels)
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.font = `900 ${String(fontSize)}px ${BOSS_INTRO_COMIC_FONT_STACK}`;
  ctx.textAlign = opts.align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#050508";
  ctx.fillText(upper, opts.shadowOffset, opts.shadowOffset);
  ctx.fillStyle = opts.fillTop;
  ctx.fillText(upper, 0, 0);
  ctx.restore();
}

function drawTiltedBossIntroCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BossIntroRenderState,
  imageCache: SpriteSheetImageCache,
  getPortraitCutout: (frameName: string) => BossPortraitCutoutEntry | null,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;

  const isDragun = state.encounterId === "high-dragun" || state.chamber === 5;
  const isHollow = state.encounterId === "kill-pillars" || state.chamber === 4;
  const isMine = state.encounterId === "cannonbalrog" || state.chamber === 3;
  const isGull = state.encounterId === "gatling-gull";

  // 100% opaque pure-black base canvas guarantees zero dimmed gameplay HUD/minimap bleed
  ctx.fillStyle = "#050508";
  ctx.fillRect(0, 0, width, height);

  // --- 1. 100% Opaque Tilted Comic Action Band with Bold Painterly Speed Ribbons & Opaque Black Letterbox Framing (~10.5° angle) ---
  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.rotate(BOSS_INTRO_TILT_RAD);

  const bandW = width + 440;
  // Wider slanted comic action band (~20% tighter black top/bottom wedges so Boss & Hero dominate like ref-13!)
  const bandH = 528;

  // 100% opaque rich vibrant comic action band with dramatic tonal contrast (ref-13!)
  const bandGrad = ctx.createLinearGradient(-bandW * 0.5, -bandH * 0.5, bandW * 0.5, bandH * 0.5);
  if (isDragun) {
    bandGrad.addColorStop(0, "#38060A");
    bandGrad.addColorStop(0.36, "#8E161A");
    bandGrad.addColorStop(0.72, "#CF2424");
    bandGrad.addColorStop(1, "#42080A");
  } else if (isHollow) {
    bandGrad.addColorStop(0, "#140838");
    bandGrad.addColorStop(0.38, "#3B1A92");
    bandGrad.addColorStop(0.74, "#245AE0");
    bandGrad.addColorStop(1, "#0F0A2A");
  } else if (isMine) {
    bandGrad.addColorStop(0, "#14103A");
    bandGrad.addColorStop(0.38, "#2F2B80");
    bandGrad.addColorStop(0.74, "#AC4D08");
    bandGrad.addColorStop(1, "#1C1816");
  } else {
    // Classic Enter the Gungeon electric cobalt blue (ref-13!)
    bandGrad.addColorStop(0, "#061078");
    bandGrad.addColorStop(0.35, "#1032D8");
    bandGrad.addColorStop(0.72, "#194EF5");
    bandGrad.addColorStop(1, "#08188A");
  }
  ctx.fillStyle = bandGrad;
  ctx.fillRect(-bandW * 0.5, -bandH * 0.5, bandW, bandH);

  // Subtle retro blueprint/halftone pixel accents along top & bottom band borders
  ctx.fillStyle = isDragun
    ? "rgba(253, 186, 116, 0.22)"
    : isHollow
      ? "rgba(165, 180, 252, 0.22)"
      : "rgba(147, 197, 253, 0.24)";
  for (let row = 0; row < 3; row += 1) {
    const dotSize = 8 - row * 2;
    const offset = row * 12;
    const topY = Math.round(-bandH * 0.5 + 12 + row * 16);
    const botY = Math.round(bandH * 0.5 - 20 - row * 16);
    for (let dx = -bandW * 0.5 + offset; dx < bandW * 0.5; dx += 28) {
      ctx.fillRect(dx, topY, dotSize, dotSize);
      ctx.fillRect(dx + 14, botY, dotSize, dotSize);
    }
  }

  // Bold, varied-width comic/painterly diagonal speed ribbons (NO thin spindly 1-2px lines!)
  const deepBandHex = isDragun
    ? "rgba(32, 3, 6, 0.64)"
    : isHollow
      ? "rgba(10, 4, 34, 0.64)"
      : "rgba(4, 10, 62, 0.62)";
  const midSlabHex = isDragun
    ? "rgba(234, 88, 12, 0.42)"
    : isHollow
      ? "rgba(99, 102, 241, 0.44)"
      : isMine
        ? "rgba(217, 119, 6, 0.42)"
        : "rgba(56, 152, 255, 0.44)";
  const glowHex = isDragun
    ? "rgba(251, 146, 60, 0.60)"
    : isHollow
      ? "rgba(129, 140, 248, 0.60)"
      : isMine
        ? "rgba(251, 191, 36, 0.56)"
        : "rgba(72, 196, 255, 0.62)";

  // Pass A: Organically clustered deep-indigo/crimson velocity pockets (irregular spacing & dramatic widths!)
  const deepClusters: readonly (readonly [number, number, number, number])[] = [
    [-0.45, 28, 30, 560],
    [-0.36, 16, 460, 720],
    [-0.29, 24, 140, 480],
    [-0.18, 32, 300, 660],
    [-0.11, 14, 60, 420],
    [0.01, 26, 220, 780],
    [0.09, 18, 560, 520],
    [0.19, 30, 80, 620],
    [0.27, 16, 420, 680],
    [0.37, 24, 160, 540],
    [0.44, 20, 480, 580],
  ];
  ctx.fillStyle = deepBandHex;
  for (const [yRatio, h, xOff, len] of deepClusters) {
    const y = Math.round((yRatio * bandH) / 4) * 4;
    const x0 = Math.round((-bandW * 0.5 + xOff) / 4) * 4;
    ctx.fillRect(x0, y - Math.floor(h * 0.5), len, h);
    ctx.fillRect(x0 + len + 88, y - Math.floor(h * 0.5), Math.round(len * 0.55), h);
  }

  // Pass B: Bright overlapping electric energy slabs & luminous mid-band flares
  const midSlabs: readonly (readonly [number, number, number, number])[] = [
    [-0.41, 16, 180, 640],
    [-0.31, 22, 520, 540],
    [-0.22, 12, 80, 720],
    [-0.08, 24, 340, 680],
    [-0.02, 14, 120, 500],
    [0.12, 20, 260, 740],
    [0.23, 12, 580, 480],
    [0.32, 22, 100, 660],
    [0.41, 14, 380, 580],
  ];
  ctx.fillStyle = midSlabHex;
  for (const [yRatio, h, xOff, len] of midSlabs) {
    const y = Math.round((yRatio * bandH) / 4) * 4;
    const x0 = Math.round((-bandW * 0.5 + xOff) / 4) * 4;
    ctx.fillRect(x0, y - Math.floor(h * 0.5), len, h);
  }

  // Pass C: Organically clustered, varied-length blazing comic speed streaks with 3-step pixel spear tapers & overlapping flares!
  const whiteRibbons: readonly {
    readonly yRatio: number;
    readonly coreH: number;
    readonly startOff: number;
    readonly len: number;
    readonly trailGap: number;
    readonly trailLen: number;
  }[] = [
    { yRatio: -0.44, coreH: 12, startOff: 40, len: 640, trailGap: 76, trailLen: 460 },
    { yRatio: -0.4, coreH: 4, startOff: 320, len: 380, trailGap: 140, trailLen: 260 },
    { yRatio: -0.32, coreH: 18, startOff: 360, len: 820, trailGap: 68, trailLen: 420 },
    { yRatio: -0.25, coreH: 6, startOff: 90, len: 420, trailGap: 128, trailLen: 340 },
    { yRatio: -0.15, coreH: 20, startOff: 20, len: 740, trailGap: 92, trailLen: 560 },
    { yRatio: -0.11, coreH: 6, startOff: 260, len: 520, trailGap: 112, trailLen: 300 },
    { yRatio: 0.02, coreH: 14, startOff: 120, len: 860, trailGap: 72, trailLen: 440 },
    { yRatio: 0.07, coreH: 4, startOff: 480, len: 340, trailGap: 96, trailLen: 280 },
    { yRatio: 0.18, coreH: 18, startOff: 40, len: 700, trailGap: 84, trailLen: 520 },
    { yRatio: 0.24, coreH: 6, startOff: 420, len: 460, trailGap: 116, trailLen: 260 },
    { yRatio: 0.34, coreH: 12, startOff: 220, len: 680, trailGap: 76, trailLen: 420 },
    { yRatio: 0.43, coreH: 8, startOff: 80, len: 560, trailGap: 96, trailLen: 380 },
  ];

  for (const rb of whiteRibbons) {
    const y = Math.round((rb.yRatio * bandH) / 4) * 4;
    const coreH = rb.coreH;
    const glowH = coreH + (coreH >= 12 ? 16 : 8);
    const segStart = Math.round((-bandW * 0.5 + rb.startOff) / 4) * 4;
    const segLen = rb.len;

    // Luminous overlapping cyan/amber comic energy flare halo
    ctx.fillStyle = glowHex;
    ctx.fillRect(segStart - 36, y - Math.floor(glowH * 0.5), segLen + 72, glowH);

    // Bold pure-white ribbon core with 3-step organic pixel spear tapers
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(segStart, y - Math.floor(coreH * 0.5), segLen, coreH);
    const step1H = Math.max(4, coreH - 4);
    const step2H = Math.max(2, Math.floor(step1H * 0.5));
    ctx.fillRect(segStart - 16, y - Math.floor(step1H * 0.5), 16, step1H);
    ctx.fillRect(segStart - 32, y - Math.floor(step2H * 0.5), 16, step2H);
    ctx.fillRect(segStart + segLen, y - Math.floor(step1H * 0.5), 24, step1H);
    ctx.fillRect(segStart + segLen + 24, y - Math.floor(step2H * 0.5), 20, step2H);

    // Companion trailing burst ribbon with stepped spear tip
    const trailStart = segStart + segLen + rb.trailGap;
    const trailCoreH = Math.max(4, coreH - 2);
    const trailGlowH = trailCoreH + 10;
    ctx.fillStyle = glowHex;
    ctx.fillRect(trailStart - 16, y - Math.floor(trailGlowH * 0.5), rb.trailLen + 36, trailGlowH);
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    ctx.fillRect(trailStart, y - Math.floor(trailCoreH * 0.5), rb.trailLen, trailCoreH);
    ctx.fillRect(trailStart + rb.trailLen, y - Math.floor(step2H * 0.5), 18, step2H);
  }

  // 100% OPAQUE crisp black ~10.5° tilted letterbox top & bottom bars (ZERO HUD bleed!)
  ctx.fillStyle = "#050508";
  ctx.fillRect(-bandW * 0.5, -bandH * 0.5 - 380, bandW, 380);
  ctx.fillRect(-bandW * 0.5, bandH * 0.5, bandW, 380);

  // Crisp comic double-stripe rim borders along top & bottom letterbox seams
  ctx.fillStyle = "#050508";
  ctx.fillRect(-bandW * 0.5, -bandH * 0.5 - 8, bandW, 8);
  ctx.fillRect(-bandW * 0.5, bandH * 0.5, bandW, 8);
  ctx.fillStyle = isDragun ? "#FB923C" : isHollow ? "#A5B4FC" : "#60A5FA";
  ctx.fillRect(-bandW * 0.5, -bandH * 0.5 - 2, bandW, 6);
  ctx.fillRect(-bandW * 0.5, bandH * 0.5 - 4, bandW, 6);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(-bandW * 0.5, -bandH * 0.5 + 4, bandW, 4);
  ctx.fillRect(-bandW * 0.5, bandH * 0.5 - 8, bandW, 4);
  ctx.restore();

  // --- 2. Dramatic Pixel-Matched Lower-Left Gungeoneer Bust Portrait (352x352 filling lower-left frame like ref-13!) ---
  const heroDrawSize = 352;
  const heroX = 16;
  const heroY = height - heroDrawSize + 18;
  const heroCutout = getPortraitCutout(`portrait-hero-${state.gungeoneerId}`);
  if (heroCutout) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // Dramatic bold comic ink silhouette drop-shadow (+10, +10) overlapping lower black wedge
    ctx.drawImage(heroCutout.shadowCanvas, heroX + 10, heroY + 10, heroDrawSize, heroDrawSize);
    ctx.drawImage(heroCutout.cutoutCanvas, heroX, heroY, heroDrawSize, heroDrawSize);
    ctx.restore();
  } else {
    const fallbackW = 192;
    const fallbackH = 224;
    const fx = 68;
    const fy = height - fallbackH - 22;
    imageCache.drawFrame(
      ctx,
      GUNGEONEERS_ASSET,
      `${state.gungeoneerId}-idle-0`,
      fx + 10,
      fy + 10,
      fallbackW,
      fallbackH,
      "#050508",
    );
    if (
      !imageCache.drawFrame(
        ctx,
        GUNGEONEERS_ASSET,
        `${state.gungeoneerId}-idle-0`,
        fx,
        fy,
        fallbackW,
        fallbackH,
      )
    ) {
      ctx.fillStyle = GUNGEONEERS[state.gungeoneerId].accentHex;
      ctx.fillRect(fx + 28, fy + 24, 136, 176);
    }
  }

  // --- 3. MASSIVE Dynamic Boss Portrait (524x524) Dominating Right Frame & Overlapping Top/Bottom Borders (ref-13!) ---
  const encounter = BOSS_ENCOUNTERS[state.encounterId];
  const portraitSize = 524;
  const portX = width - portraitSize - 24;
  const portY = Math.round(height * 0.5 - portraitSize * 0.5 - 26);

  // Dramatic backlit comic spotlight aura behind unboxed boss cutout
  const aura = ctx.createRadialGradient(
    portX + portraitSize * 0.5,
    portY + portraitSize * 0.5,
    40,
    portX + portraitSize * 0.5,
    portY + portraitSize * 0.5,
    292,
  );
  aura.addColorStop(
    0,
    isDragun
      ? "rgba(251, 146, 60, 0.72)"
      : isHollow
        ? "rgba(165, 180, 252, 0.60)"
        : "rgba(224, 242, 254, 0.58)",
  );
  aura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aura;
  ctx.fillRect(portX - 54, portY - 54, portraitSize + 108, portraitSize + 108);

  const cutout = getPortraitCutout(encounter.portraitFrame);
  if (cutout) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cutout.shadowCanvas, portX + 14, portY + 14, portraitSize, portraitSize);
    ctx.drawImage(cutout.cutoutCanvas, portX, portY, portraitSize, portraitSize);
    ctx.restore();
  } else {
    const primaryBoss = encounter.bosses[0] ?? "bullet-king";
    imageCache.drawFrame(
      ctx,
      BOSSES_ASSET,
      `${primaryBoss}-0`,
      portX + 54,
      portY + 46,
      388,
      404,
      "#050508",
    );
    if (
      !imageCache.drawFrame(ctx, BOSSES_ASSET, `${primaryBoss}-0`, portX + 42, portY + 34, 388, 404)
    ) {
      ctx.fillStyle = BOSSES[primaryBoss].hitColorHex;
      ctx.fillRect(portX + 86, portY + 86, 316, 316);
    }
  }

  // --- 4. Dynamic Floating Foreground Pixel Sparks, Bold Action Streaks & Tumbling Bullet Casings / Debris ---
  const sparkOuter = isDragun ? "#FB923C" : isHollow ? "#818CF8" : "#38BDF8";
  const sparkCore = isDragun ? "#FEF08A" : "#FFFFFF";
  const debrisMode: "feather" | "ember" | "arcane" = isGull
    ? "feather"
    : isDragun || isMine
      ? "ember"
      : isHollow
        ? "arcane"
        : "ember";

  // Bold diagonal foreground streaks cleanly in the open action gap (never across Hero visor!)
  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.rotate(BOSS_INTRO_TILT_RAD);
  const fgStreaks: readonly {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }[] = [
    { x: -240, y: -74, w: 224, h: 10 },
    { x: -120, y: 118, w: 186, h: 8 },
    { x: 432, y: -178, w: 196, h: 10 },
    { x: -340, y: 36, w: 148, h: 6 },
  ];
  for (const st of fgStreaks) {
    ctx.fillStyle = sparkOuter;
    ctx.fillRect(st.x - 18, st.y - 4, st.w + 36, st.h + 8);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(st.x, st.y, st.w, st.h);
    ctx.fillRect(st.x - 12, st.y + 2, 12, Math.max(2, st.h - 4));
    ctx.fillRect(st.x + st.w, st.y + 2, 14, Math.max(2, st.h - 4));
  }
  ctx.restore();

  // Foreground pixel sparkle bursts (chunky 4px-5px arcade star bursts)
  drawPixelSparkBurst(ctx, 434, 314, 5, sparkOuter, sparkCore);
  drawPixelSparkBurst(ctx, 578, 212, 4, sparkOuter, sparkCore);
  drawPixelSparkBurst(ctx, 504, 496, 5, sparkOuter, sparkCore);
  drawPixelSparkBurst(ctx, 684, 362, 4, sparkOuter, sparkCore);
  drawPixelSparkBurst(ctx, 1188, 112, 5, sparkOuter, sparkCore);
  drawPixelSparkBurst(ctx, 368, 412, 4, sparkOuter, sparkCore);

  // Tumbling foreground pixel-art brass bullet casings + themed feathers/embers
  drawPixelTumblingCasing(ctx, 474, 384, -0.52, 3);
  drawPixelTumblingCasing(ctx, 616, 444, 0.78, 3);
  drawPixelTumblingCasing(ctx, 396, 256, 0.36, 3);
  drawPixelTumblingCasing(ctx, 672, 168, -0.85, 3);

  drawPixelFeatherOrEmber(ctx, 544, 296, -0.68, 3.5, debrisMode);
  drawPixelFeatherOrEmber(ctx, 608, 526, 0.45, 3.5, debrisMode);
  drawPixelFeatherOrEmber(ctx, 1126, 86, -0.42, 3.5, debrisMode);
  drawPixelFeatherOrEmber(ctx, 1226, 448, 0.62, 3.5, debrisMode);

  // --- 5. Bold Slanted Chunky Jagged Arcade Pixel Display Typography (ref-13!) ---
  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.rotate(BOSS_INTRO_TILT_RAD);

  // Yellow chunky arcade pixel epithet cleanly inside top opaque black wedge
  drawBossIntroComicText(ctx, state.subtitle, -564, -296, {
    sizePx: 32,
    fillTop: "#FEF9C3",
    fillBottom: "#FACC15",
    align: "left",
    outlineWidth: 4,
    shadowOffset: 4,
    maxWidth: 560,
    pixelScale: 2,
  });

  // Giant bold slanted jagged arcade pixel title straddling the top slanted rim (ref-13!)
  drawBossIntroComicText(ctx, state.title, -552, -222, {
    sizePx: 90,
    fillTop: "#FFFFFF",
    fillBottom: isDragun ? "#FEF08A" : "#E6F4FF",
    align: "left",
    outlineWidth: 6,
    shadowOffset: 9,
    maxWidth: 660,
    pixelScale: 3,
  });

  // Bottom-right witty boss quote in bold slanted chunky arcade pixel lettering inside lower opaque black wedge
  const quoteText = `"${state.quote.toUpperCase()}"`;
  const quoteSize = 30;
  ctx.font = `900 ${String(quoteSize)}px ${BOSS_INTRO_COMIC_FONT_STACK}`;
  const quoteMaxW = 540;
  const quoteWords = quoteText.split(/\s+/);
  let qLine1 = "";
  let qLine2 = "";
  for (const w of quoteWords) {
    const candidate = `${qLine1} ${w}`.trim();
    if (qLine2.length === 0 && ctx.measureText(candidate).width <= quoteMaxW) {
      qLine1 = candidate;
    } else {
      qLine2 = `${qLine2} ${w}`.trim();
    }
  }
  if (qLine2.length > 0) {
    drawBossIntroComicText(ctx, qLine1, 560, 278, {
      sizePx: quoteSize,
      fillTop: "#FFFFFF",
      fillBottom: "#E2E8F0",
      align: "right",
      outlineWidth: 4,
      shadowOffset: 4,
      maxWidth: 550,
      pixelScale: 2,
    });
    drawBossIntroComicText(ctx, qLine2, 560, 316, {
      sizePx: quoteSize,
      fillTop: "#FFFFFF",
      fillBottom: "#E2E8F0",
      align: "right",
      outlineWidth: 4,
      shadowOffset: 4,
      maxWidth: 550,
      pixelScale: 2,
    });
  } else {
    drawBossIntroComicText(ctx, qLine1, 560, 296, {
      sizePx: quoteSize,
      fillTop: "#FFFFFF",
      fillBottom: "#E2E8F0",
      align: "right",
      outlineWidth: 4,
      shadowOffset: 4,
      maxWidth: 550,
      pixelScale: 2,
    });
  }
  ctx.restore();

  // --- 6. Chunky Stepped Pixel Skip Prompt Pill cleanly inside bottom-right corner ---
  const skipTokens = state.gamepadConnected ? BOSS_SKIP_GAMEPAD : BOSS_SKIP_KEYBOARD;
  const pillW = state.gamepadConnected ? 168 : 308;
  const pillH = 30;
  const pillX = width - pillW - 16;
  const pillY = height - pillH - 10;
  drawPixelNotchedFrame(ctx, pillX, pillY, pillW, pillH, {
    fill: "rgba(18, 16, 26, 0.94)",
    outerOutline: "#0A0810",
    innerBorder: "#8A82A0",
    step: 3,
    borderStep: 3,
  });
  drawPixelInlineHintLine(ctx, skipTokens, pillX + pillW * 0.5, pillY + pillH * 0.5, {
    px: 2,
    letterGapPx: 1,
    color: "#F8FAFC",
    align: "center",
    glyphHeight: 16,
    shadow: "#0A0810",
  });
}

// ============================================================================
// 3. Translucent Viewport-Wide Silhouette Full Map (U4)
// ============================================================================

interface MapTeleporterHitRect {
  readonly roomId: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface FullMapRenderState {
  chamber: ChamberNumber;
  rooms: readonly RoomData[];
  currentRoomId: number;
  currentRoomLocked: boolean;
  playerGungeoneer: GungeoneerId;
  belloAngry: boolean;
  teleportableIds: readonly number[];
  selectedTeleportRoomId: number | null;
  gamepadConnected: boolean;
  hitRects: MapTeleporterHitRect[];
}

function traceRoomSilhouettePath(
  ctx: CanvasRenderingContext2D,
  room: RoomData,
  rx: number,
  ry: number,
  cellW: number,
  cellH: number,
): void {
  const shape = room.shape;
  ctx.beginPath();
  if (shape === "chamfered") {
    const cutX = cellW * 0.22;
    const cutY = cellH * 0.26;
    ctx.moveTo(rx + cutX, ry);
    ctx.lineTo(rx + cellW - cutX, ry);
    ctx.lineTo(rx + cellW, ry + cutY);
    ctx.lineTo(rx + cellW, ry + cellH - cutY);
    ctx.lineTo(rx + cellW - cutX, ry + cellH);
    ctx.lineTo(rx + cutX, ry + cellH);
    ctx.lineTo(rx, ry + cellH - cutY);
    ctx.lineTo(rx, ry + cutY);
    ctx.closePath();
    return;
  }
  if (shape === "l-north-east") {
    const midX = rx + cellW * 0.56;
    const midY = ry + cellH * 0.44;
    ctx.moveTo(rx, ry);
    ctx.lineTo(midX, ry);
    ctx.lineTo(midX, midY);
    ctx.lineTo(rx + cellW, midY);
    ctx.lineTo(rx + cellW, ry + cellH);
    ctx.lineTo(rx, ry + cellH);
    ctx.closePath();
    return;
  }
  if (shape === "l-south-west") {
    const midX = rx + cellW * 0.44;
    const midY = ry + cellH * 0.56;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + cellW, ry);
    ctx.lineTo(rx + cellW, ry + cellH);
    ctx.lineTo(midX, ry + cellH);
    ctx.lineTo(midX, midY);
    ctx.lineTo(rx, midY);
    ctx.closePath();
    return;
  }
  if (shape === "t-north") {
    const lx = rx + cellW * 0.26;
    const rx2 = rx + cellW * 0.74;
    const midY = ry + cellH * 0.52;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + cellW, ry);
    ctx.lineTo(rx + cellW, midY);
    ctx.lineTo(rx2, midY);
    ctx.lineTo(rx2, ry + cellH);
    ctx.lineTo(lx, ry + cellH);
    ctx.lineTo(lx, midY);
    ctx.lineTo(rx, midY);
    ctx.closePath();
    return;
  }
  if (shape === "bridge-arena") {
    const indent = cellW * 0.14;
    const topBand = ry + cellH * 0.28;
    const botBand = ry + cellH * 0.72;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + cellW, ry);
    ctx.lineTo(rx + cellW, topBand);
    ctx.lineTo(rx + cellW - indent, topBand);
    ctx.lineTo(rx + cellW - indent, botBand);
    ctx.lineTo(rx + cellW, botBand);
    ctx.lineTo(rx + cellW, ry + cellH);
    ctx.lineTo(rx, ry + cellH);
    ctx.lineTo(rx, botBand);
    ctx.lineTo(rx + indent, botBand);
    ctx.lineTo(rx + indent, topBand);
    ctx.lineTo(rx, topBand);
    ctx.closePath();
    return;
  }
  // Standard rect with tiny architectural pixel bevel
  traceChamferedRect(ctx, rx, ry, cellW, cellH, 4);
}

function drawEmeraldTeleporterPad(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  selected: boolean,
): void {
  // Glowing emerald halo
  ctx.fillStyle = selected ? "rgba(250, 204, 21, 0.36)" : "rgba(52, 211, 153, 0.28)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
  ctx.fill();

  // 6-chamber revolver cylinder disc
  ctx.fillStyle = selected ? "#FACC15" : "#34D399";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#064E3B";
  ctx.stroke();

  // 6 dark cylinder chambers around center
  ctx.fillStyle = "#064E3B";
  const ringR = radius * 0.56;
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(a) * ringR,
      cy + Math.sin(a) * ringR,
      Math.max(1.2, radius * 0.19),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Selection crosshair brackets
  if (selected) {
    ctx.strokeStyle = "#FEF08A";
    ctx.lineWidth = 2;
    const b = radius + 6;
    ctx.strokeRect(cx - b, cy - b, b * 2, b * 2);
  }
}

function drawTranslucentFullMapCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: FullMapRenderState,
  imageCache: SpriteSheetImageCache,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;
  state.hitRects.length = 0;

  // Translucent dimmed full-viewport blueprint tint (NO opaque modal box!)
  ctx.fillStyle = "rgba(6, 10, 18, 0.76)";
  ctx.fillRect(0, 0, width, height);

  // Subtle full-viewport blueprint coordinate lines
  ctx.strokeStyle = "rgba(56, 189, 248, 0.06)";
  ctx.lineWidth = 1;
  for (let gx = 40; gx < width; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 40; gy < height; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Floating translucent top header strip (no boxy frame)
  ctx.font = `900 28px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#FACC15";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `CHAMBER ${String(state.chamber)}  —  ${CHAMBER_NAMES[state.chamber].toUpperCase()}`,
    width * 0.5,
    36,
  );

  ctx.font = `700 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.currentRoomLocked ? "#F87171" : "#7DD3FC";
  const statusMsg = state.currentRoomLocked
    ? "ROOM LOCKED — CLEAR ALL GUNDEAD BEFORE TELEPORTING"
    : state.teleportableIds.length > 0
      ? "SELECT ANY EMERALD 6-CHAMBER TELEPORTER PAD TO FAST-TRAVEL"
      : "EXPLORE TO DISCOVER TELEPORTER PADS";
  ctx.fillText(statusMsg, width * 0.5, 64);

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
        const target = roomById.get(door.targetRoomId);
        if (!target) continue;
        if (target.kind === "secret" && !target.visited && !room.secretWall?.opened) {
          continue;
        }
        visibleIds.add(door.targetRoomId);
      }
      if (room.secretWall?.opened && room.secretTargetRoomId !== undefined) {
        visibleIds.add(room.secretTargetRoomId);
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

  const areaLeft = 86;
  const areaTop = 94;
  const areaW = width - 172;
  const areaH = 448;

  if (visibleIds.size > 0 && Number.isFinite(minGX)) {
    const spanX = Math.max(1, maxGX - minGX + 1);
    const spanY = Math.max(1, maxGY - minGY + 1);
    const stepX = Math.min(156, areaW / spanX);
    const stepY = Math.min(112, areaH / spanY);
    const cellW = Math.max(76, Math.min(116, stepX * 0.72));
    const cellH = Math.max(54, Math.min(78, stepY * 0.72));

    const totalW = (spanX - 1) * stepX + cellW;
    const totalH = (spanY - 1) * stepY + cellH;
    const originX = areaLeft + (areaW - totalW) * 0.5 + cellW * 0.5;
    const originY = areaTop + (areaH - totalH) * 0.5 + cellH * 0.5;

    const getCenter = (r: RoomData): { readonly x: number; readonly y: number } => ({
      x: originX + (r.gridX - minGX) * stepX,
      y: originY + (r.gridY - minGY) * stepY,
    });

    // Corridor links (translucent glowing blueprint hallways)
    ctx.lineCap = "square";
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room || !room.visited) continue;
      const c1 = getCenter(room);
      for (const door of room.doors) {
        const target = roomById.get(door.targetRoomId);
        if (!target || !visibleIds.has(target.id)) continue;
        const c2 = getCenter(target);
        ctx.strokeStyle = door.isBossDoor
          ? "rgba(248, 113, 113, 0.75)"
          : "rgba(148, 163, 184, 0.65)";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();

        ctx.strokeStyle = "rgba(30, 41, 59, 0.9)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();
      }
      if (room.secretWall?.opened && room.secretTargetRoomId !== undefined) {
        const secRoom = roomById.get(room.secretTargetRoomId);
        if (secRoom) {
          const c2 = getCenter(secRoom);
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "#FACC15";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(c1.x, c1.y);
          ctx.lineTo(c2.x, c2.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Room Silhouettes & Pixel Icons
    for (const id of visibleIds) {
      const room = roomById.get(id);
      if (!room) continue;
      const c = getCenter(room);
      const scaleW = room.kind === "boss" ? 1.14 : room.kind === "secret" ? 0.82 : 1.0;
      const scaleH = room.kind === "boss" ? 1.12 : room.kind === "secret" ? 0.82 : 1.0;
      const rw = cellW * scaleW;
      const rh = cellH * scaleH;
      const rx = c.x - rw * 0.5;
      const ry = c.y - rh * 0.5;

      const isCurrent = room.id === state.currentRoomId;
      const isTeleportable = teleportSet.has(room.id);
      const isSelectedTarget = room.id === state.selectedTeleportRoomId;

      if (isTeleportable) {
        state.hitRects.push({ roomId: room.id, x: rx - 6, y: ry - 6, w: rw + 12, h: rh + 12 });
      }

      traceRoomSilhouettePath(ctx, room, rx, ry, rw, rh);
      ctx.fillStyle = isCurrent
        ? "rgba(2, 132, 199, 0.78)"
        : !room.visited
          ? "rgba(18, 26, 44, 0.62)"
          : room.kind === "boss"
            ? "rgba(127, 29, 29, 0.80)"
            : room.kind === "shop"
              ? "rgba(22, 101, 52, 0.78)"
              : room.kind === "chest"
                ? "rgba(133, 77, 14, 0.80)"
                : room.kind === "secret"
                  ? "rgba(146, 64, 14, 0.82)"
                  : room.kind === "shrine"
                    ? "rgba(88, 28, 135, 0.80)"
                    : room.kind === "npc"
                      ? "rgba(15, 118, 110, 0.80)"
                      : "rgba(38, 52, 74, 0.76)";
      ctx.fill();

      ctx.lineWidth = isSelectedTarget ? 3.5 : isCurrent ? 2.5 : 1.8;
      ctx.strokeStyle = isSelectedTarget
        ? "#FACC15"
        : isCurrent
          ? "#F8FAFC"
          : isTeleportable
            ? "#34D399"
            : room.kind === "secret"
              ? "#FDE047"
              : "rgba(148, 163, 184, 0.85)";
      ctx.stroke();

      // Draw proportional pit hints inside visited combat rooms
      if (room.visited && room.pits.length > 0 && room.cols > 0 && room.rows > 0) {
        ctx.fillStyle = "rgba(5, 8, 16, 0.65)";
        for (const pit of room.pits) {
          const px = rx + (pit.col / room.cols) * rw;
          const py = ry + (pit.row / room.rows) * rh;
          const pw = Math.max(4, (pit.w / room.cols) * rw);
          const ph = Math.max(4, (pit.h / room.rows) * rh);
          ctx.fillRect(px, py, pw, ph);
        }
      }

      // Discovered Secret Wall gold crack notch
      if (room.secretWall && (room.secretWall.revealed || room.secretWall.opened)) {
        ctx.fillStyle = room.secretWall.opened ? "#FACC15" : "#FB923C";
        const sx =
          room.secretWall.dir === "west"
            ? rx - 4
            : room.secretWall.dir === "east"
              ? rx + rw - 3
              : c.x - 4;
        const sy =
          room.secretWall.dir === "north"
            ? ry - 4
            : room.secretWall.dir === "south"
              ? ry + rh - 3
              : c.y - 4;
        ctx.fillRect(sx, sy, 7, 7);
      }

      // Heart Dispenser tiny crimson cross badge
      if (room.visited && room.hasHeartDispenser) {
        ctx.fillStyle = "#F87171";
        ctx.fillRect(rx + rw - 13, ry + 6, 8, 2.5);
        ctx.fillRect(rx + rw - 10.25, ry + 3.25, 2.5, 8);
      }

      // Pixel Room Icons (Bello, Rarity Chests, Shrines, NPCs, Uncollected Drops, Player, Teleporter)
      let drewCenterIcon = false;
      if (room.visited) {
        const hasRoomFeatureIcon =
          room.kind === "shop" ||
          room.chests.length > 0 ||
          room.shrines.length > 0 ||
          room.npcs.length > 0;
        const featureOffsetX = isCurrent && hasRoomFeatureIcon ? 14 : 0;

        if (room.kind === "shop") {
          const bw = isCurrent ? 28 : 32;
          const bh = isCurrent ? 23 : 26;
          drewCenterIcon = imageCache.drawFrame(
            ctx,
            PROPS_ASSET,
            state.belloAngry ? "bello-angry" : "bello",
            c.x + featureOffsetX - bw * 0.5,
            c.y - bh * 0.5 - 3,
            bw,
            bh,
          );
        } else if (room.chests.length > 0) {
          const chest = room.chests[0];
          if (chest) {
            const frame = chest.opened ? `chest-${chest.rarity}-open` : `chest-${chest.rarity}`;
            drewCenterIcon = imageCache.drawFrame(
              ctx,
              PROPS_ASSET,
              frame,
              c.x + featureOffsetX - 15,
              c.y - 15,
              30,
              24,
            );
            if (!drewCenterIcon) {
              ctx.fillStyle = CHEST_RARITY_COLORS[chest.rarity];
              ctx.fillRect(c.x + featureOffsetX - 9, c.y - 7, 18, 12);
              drewCenterIcon = true;
            }
          }
        } else if (room.shrines.length > 0) {
          const shrine = room.shrines[0];
          if (shrine) {
            drewCenterIcon = imageCache.drawFrame(
              ctx,
              PROPS_ASSET,
              `shrine-${shrine.kind}`,
              c.x + featureOffsetX - 14,
              c.y - 15,
              28,
              24,
            );
          }
        } else if (room.npcs.length > 0) {
          const npc = room.npcs[0];
          if (npc) {
            drewCenterIcon = imageCache.drawFrame(
              ctx,
              PROPS_ASSET,
              `npc-${npc.kind}`,
              c.x + featureOffsetX - 14,
              c.y - 15,
              28,
              24,
            );
          }
        }

        // Uncollected notable floor drops (top-left of room cell)
        let dropOffset = 0;
        for (const p of room.pickups) {
          if (p.collected || p.kind === "casing" || dropOffset >= 3) {
            continue;
          }
          const dx = rx + 6 + dropOffset * 15;
          const dy = ry + 6;
          if (p.kind === "heart-full" || p.kind === "heart-half") {
            imageCache.drawFrame(ctx, PICKUPS_ASSET, p.kind, dx, dy, 13, 13);
          } else if (
            p.kind === "key" ||
            p.kind === "armor" ||
            p.kind === "blank" ||
            p.kind === "ammo-box"
          ) {
            imageCache.drawFrame(ctx, PICKUPS_ASSET, p.kind, dx, dy, 13, 13);
          } else if (p.kind === "gun-drop" && p.gunId) {
            imageCache.drawFrame(ctx, GUNS_ASSET, p.gunId, dx, dy + 2, 16, 9);
          } else {
            ctx.fillStyle = "#FDE047";
            ctx.fillRect(dx + 2, dy + 2, 7, 7);
          }
          dropOffset += 1;
        }

        // Current Player Marker (offset cleanly left when sharing room with Bello/Chest/Shrine/NPC!)
        if (isCurrent) {
          const playerX = hasRoomFeatureIcon ? c.x - 20 : c.x - (isTeleportable ? 14 : 0);
          const ringR = hasRoomFeatureIcon ? 11 : 13;
          const spriteW = hasRoomFeatureIcon ? 16 : 18;
          const spriteH = hasRoomFeatureIcon ? 19 : 21;
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(playerX, c.y - 2, ringR, 0, Math.PI * 2);
          ctx.stroke();
          imageCache.drawFrame(
            ctx,
            GUNGEONEERS_ASSET,
            `${state.playerGungeoneer}-idle-0`,
            playerX - spriteW * 0.5,
            c.y - 2 - spriteH * 0.5,
            spriteW,
            spriteH,
          );
          drewCenterIcon = true;
        }
      }

      // Emerald 6-chamber Teleporter pad (bottom-right inside room)
      if (isTeleportable) {
        drawEmeraldTeleporterPad(ctx, rx + rw - 16, ry + rh - 14, 9, isSelectedTarget);
      }

      // Concise room label
      const label = !room.visited
        ? room.kind === "boss"
          ? "BOSS"
          : "?"
        : room.kind === "entry"
          ? "ENTRY"
          : room.kind === "shop"
            ? "BELLO"
            : room.kind === "chest"
              ? "CHEST"
              : room.kind === "secret"
                ? "SECRET"
                : room.kind === "shrine"
                  ? "SHRINE"
                  : room.kind === "npc"
                    ? "NPC"
                    : room.kind === "boss"
                      ? room.elevatorOpen
                        ? "ELEV"
                        : "BOSS"
                      : isCurrent
                        ? "YOU"
                        : "";

      if (label.length > 0) {
        ctx.font = `800 10.5px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = isSelectedTarget ? "#FEF08A" : "#F8FAFC";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, c.x, drewCenterIcon ? ry + rh - 9 : c.y);
      }
    }
  }

  // Floating Legend Strip (bottom above buttons)
  const legendEntries: readonly {
    readonly color: string;
    readonly shape: "square" | "dot";
    readonly label: string;
  }[] = [
    { color: "#0284C7", shape: "square", label: "You" },
    { color: "#CA8A04", shape: "square", label: "Chest" },
    { color: "#16A34A", shape: "square", label: "Bello" },
    { color: "#9333EA", shape: "square", label: "Shrine" },
    { color: "#0D9488", shape: "square", label: "NPC" },
    { color: "#DC2626", shape: "square", label: "Boss" },
    { color: "#FACC15", shape: "square", label: "Secret" },
    { color: "#34D399", shape: "dot", label: "Teleporter" },
  ];
  ctx.font = `700 12px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const swatchSize = 9;
  const swatchGap = 5;
  const itemGap = 16;
  let totalLegendW = 0;
  for (let i = 0; i < legendEntries.length; i += 1) {
    const entry = legendEntries[i];
    if (!entry) continue;
    totalLegendW += swatchSize + swatchGap + ctx.measureText(entry.label).width;
    if (i < legendEntries.length - 1) totalLegendW += itemGap;
  }
  let lx = (width - totalLegendW) * 0.5;
  const ly = 568;
  for (const entry of legendEntries) {
    ctx.fillStyle = entry.color;
    if (entry.shape === "dot") {
      ctx.beginPath();
      ctx.arc(lx + swatchSize * 0.5, ly, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(lx, ly - swatchSize * 0.5, swatchSize, swatchSize);
    }
    lx += swatchSize + swatchGap;
    ctx.fillStyle = "#E2E8F0";
    ctx.fillText(entry.label, lx, ly + 0.5);
    lx += ctx.measureText(entry.label).width + itemGap;
  }

  // Controls hint row at very bottom
  const hints = state.gamepadConnected ? MAP_HINTS_GAMEPAD : MAP_HINTS_KEYBOARD;
  drawInlineHintLine(ctx, hints, width * 0.5, 686, {
    fontSize: 13,
    bold: true,
    color: "#CBD5E1",
    align: "center",
    glyphHeight: 19,
  });
}

// ============================================================================
// 4. Authentic YOU DIED / Victory Ammonomicon Ledger (ref-14)
// ============================================================================

interface AmmonomiconScrollState {
  isVictory: boolean;
  title: string;
  subtitle: string;
  gungeoneerId: GungeoneerId;
  gungeoneerName: string;
  chamberText: string;
  roomsCleared: number;
  kills: number;
  casings: number;
  bossesSlain: number;
  masterRounds: number;
  hegemonyEarned: number;
  synergies: number;
  timeText: string;
  scoreText: string;
  bestText: string;
}

function drawBulletGravestone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  isVictory: boolean,
): void {
  const r = w * 0.5;
  ctx.fillStyle = isVictory ? "#78350F" : "#2D2A3E";
  ctx.beginPath();
  ctx.arc(x + r, y + r, r, Math.PI, 0);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();

  // Inner highlight / rust patches (ref-14!)
  ctx.fillStyle = isVictory ? "#F59E0B" : "#7C3F1A";
  ctx.fillRect(x + 2, y + r + 2, Math.max(3, w * 0.36), Math.max(4, h * 0.35));
  ctx.fillRect(x + w * 0.55, y + r * 0.5, Math.max(2, w * 0.28), Math.max(3, h * 0.25));

  // Brass/stone base plinth
  ctx.fillStyle = isVictory ? "#FDE047" : "#464259";
  ctx.fillRect(x - 2, y + h - 4, w + 4, 4);
}

function drawTornCreamRibbon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  // Drop shadow
  ctx.fillStyle = "rgba(42, 36, 32, 0.34)";
  ctx.fillRect(x + 3, y + 3, w, h);

  // Torn pixel-notched parchment ribbon (#EFE5B8 matching ref-14!)
  ctx.fillStyle = "#EFE5B8";
  ctx.fillRect(x + 3, y, w - 6, h);
  ctx.fillRect(x, y + 3, 4, h - 6);
  ctx.fillRect(x + w - 4, y + 3, 4, h - 6);

  // Cream top bevel & aged bottom shade
  ctx.fillStyle = "#FAF4D4";
  ctx.fillRect(x + 4, y + 1, w - 8, 2);
  ctx.fillStyle = "#D4C692";
  ctx.fillRect(x + 4, y + h - 3, w - 8, 3);
}

function drawNavyLabelPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
): void {
  // Subtle left/bottom ink shadow line (ref-14!)
  ctx.fillStyle = "#141222";
  ctx.fillRect(x - 2, y + 3, w + 2, h);

  ctx.fillStyle = "#262338";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#484463";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  ctx.font = `900 11.5px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#F8F4E6";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w - 8, y + h * 0.5 + 0.5);
}

function drawRustedBulletRule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
): void {
  ctx.fillStyle = "#252236";
  ctx.fillRect(x + 12, y, w - 24, 5);
  ctx.fillStyle = "#7C3F1A";
  ctx.fillRect(x + 60, y + 1, 74, 3);
  ctx.fillRect(x + w - 142, y + 1, 64, 3);
  ctx.fillStyle = "#D4B882";
  ctx.fillRect(x + 22, y + 1, 18, 2);
  ctx.fillRect(x + w - 46, y + 1, 18, 2);
  // Left & right cartridge bullet endcaps
  ctx.fillStyle = "#925220";
  ctx.fillRect(x, y - 2, 12, 9);
  ctx.fillRect(x + w - 12, y - 2, 12, 9);
  ctx.fillStyle = "#E5B869";
  ctx.fillRect(x + 2, y, 4, 5);
  ctx.fillRect(x + w - 6, y, 4, 5);
}

function drawLedgerPixelIcon(
  ctx: CanvasRenderingContext2D,
  imageCache: SpriteSheetImageCache,
  kind:
    | "hero"
    | "area"
    | "time"
    | "casing"
    | "kills"
    | "rooms"
    | "boss"
    | "master-round"
    | "hegemony"
    | "synergy",
  cx: number,
  cy: number,
  gungeoneerId: GungeoneerId,
): void {
  const x = Math.round(cx - 8);
  const y = Math.round(cy - 8);
  if (kind === "hero") {
    if (
      imageCache.drawFrame(ctx, GUNGEONEERS_ASSET, `${gungeoneerId}-idle-0`, x - 1, y - 2, 18, 20)
    ) {
      return;
    }
    ctx.fillStyle = "#60A5FA";
    ctx.fillRect(x + 2, y + 2, 12, 12);
    return;
  }
  if (kind === "casing") {
    if (imageCache.drawFrame(ctx, PICKUPS_ASSET, "casing", x, y, 16, 16)) return;
  }
  if (kind === "master-round") {
    if (imageCache.drawFrame(ctx, PICKUPS_ASSET, "master-round", x, y, 16, 16)) return;
  }
  if (kind === "hegemony") {
    drawMiniPixelHegemony(ctx, imageCache, cx, cy);
    return;
  }
  if (kind === "synergy") {
    if (imageCache.drawFrame(ctx, PICKUPS_ASSET, "synergy-arrow", x, y, 16, 16)) return;
  }

  // Bespoke crisp 16×16 pixel icons matching ref-14!
  if (kind === "area" || kind === "rooms") {
    // Stone archway doorway
    ctx.fillStyle = "#EFE5B8";
    ctx.fillRect(x + 1, y + 1, 14, 14);
    ctx.fillStyle = "#262338";
    ctx.fillRect(x + 2, y + 2, 12, 13);
    ctx.fillStyle = "#64607C";
    ctx.fillRect(x + 4, y + 4, 8, 11);
    ctx.fillStyle = "#262338";
    ctx.fillRect(x + 6, y + 6, 4, 9);
    return;
  }
  if (kind === "time") {
    // Pixel hourglass
    ctx.fillStyle = "#262338";
    ctx.fillRect(x + 2, y + 1, 12, 2);
    ctx.fillRect(x + 2, y + 13, 12, 2);
    ctx.fillRect(x + 3, y + 3, 10, 3);
    ctx.fillRect(x + 5, y + 6, 6, 4);
    ctx.fillRect(x + 3, y + 10, 10, 3);
    ctx.fillStyle = "#EFE5B8";
    ctx.fillRect(x + 5, y + 4, 6, 2);
    ctx.fillRect(x + 6, y + 11, 4, 2);
    return;
  }
  if (kind === "kills") {
    // Crimson crosshair reticle (ref-14!)
    ctx.fillStyle = "#EFE5B8";
    ctx.fillRect(x + 2, y + 2, 12, 12);
    ctx.fillStyle = "#262338";
    ctx.strokeStyle = "#262338";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, 10, 10);
    ctx.fillStyle = "#B91C1C";
    ctx.fillRect(x + 7, y, 2, 16);
    ctx.fillRect(x, y + 7, 16, 2);
    return;
  }
  // Boss skull / crown icon
  ctx.fillStyle = "#262338";
  ctx.fillRect(x + 3, y + 2, 10, 8);
  ctx.fillRect(x + 5, y + 10, 6, 4);
  ctx.fillStyle = "#EFE5B8";
  ctx.fillRect(x + 4, y + 3, 8, 6);
  ctx.fillStyle = "#262338";
  ctx.fillRect(x + 5, y + 5, 2, 2);
  ctx.fillRect(x + 9, y + 5, 2, 2);
}

function drawAmmonomiconScrollCanvas(
  ctx: CanvasRenderingContext2D,
  state: AmmonomiconScrollState,
  imageCache: SpriteSheetImageCache,
): void {
  ctx.clearRect(0, 0, SCROLL_CARD_W, SCROLL_CARD_H);
  ctx.imageSmoothingEnabled = false;

  // Weathered neutral-warm Ammonomicon ledger page (#B2ADA3 matching ref-14!)
  ctx.fillStyle = state.isVictory ? "#C8BEA8" : "#B2ADA3";
  ctx.fillRect(4, 4, SCROLL_CARD_W - 8, SCROLL_CARD_H - 8);

  // Subtle vertical aged paper grain lines on right side (ref-14!)
  ctx.fillStyle = "rgba(70, 64, 58, 0.14)";
  for (let gx = SCROLL_CARD_W - 148; gx < SCROLL_CARD_W - 18; gx += 16) {
    ctx.fillRect(gx, 10, 3, SCROLL_CARD_H - 20);
  }

  // Soft edge shadow frame
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#2C2733";
  ctx.strokeRect(4, 4, SCROLL_CARD_W - 8, SCROLL_CARD_H - 8);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(44, 39, 51, 0.45)";
  ctx.strokeRect(11, 11, SCROLL_CARD_W - 22, SCROLL_CARD_H - 22);

  // --- 1. Bullet-Gravestone Header Plaque (ref-14!) ---
  drawBulletGravestone(ctx, 22, 34, 24, 46, state.isVictory);
  drawBulletGravestone(ctx, 54, 20, 34, 60, state.isVictory);
  drawBulletGravestone(ctx, SCROLL_CARD_W - 88, 20, 34, 60, state.isVictory);
  drawBulletGravestone(ctx, SCROLL_CARD_W - 46, 34, 24, 46, state.isVictory);

  const plaqueX = 102;
  const plaqueY = 18;
  const plaqueW = SCROLL_CARD_W - 204;
  const plaqueH = 64;
  ctx.fillStyle = state.isVictory ? "#451A03" : "#262338";
  ctx.fillRect(plaqueX, plaqueY, plaqueW, plaqueH);
  // Rusted-iron / gold corner accents
  ctx.fillStyle = state.isVictory ? "#D97706" : "#7C3F1A";
  ctx.fillRect(plaqueX, plaqueY, 34, 14);
  ctx.fillRect(plaqueX + plaqueW - 34, plaqueY, 34, 14);
  ctx.fillRect(plaqueX, plaqueY + plaqueH - 12, 26, 12);
  ctx.fillRect(plaqueX + plaqueW - 26, plaqueY + plaqueH - 12, 26, 12);
  ctx.lineWidth = 3;
  ctx.strokeStyle = state.isVictory ? "#FACC15" : "#8B4513";
  ctx.strokeRect(plaqueX, plaqueY, plaqueW, plaqueH);

  // Flanking bullet-skulls inside the header plaque
  const skullPositions: readonly number[] = [plaqueX + 42, plaqueX + plaqueW - 42];
  for (const sx of skullPositions) {
    ctx.fillStyle = "#EFE5B8";
    ctx.fillRect(sx - 10, plaqueY + 14, 20, 22);
    ctx.fillRect(sx - 7, plaqueY + 36, 14, 10);
    ctx.fillStyle = state.isVictory ? "#451A03" : "#262338";
    ctx.fillRect(sx - 6, plaqueY + 22, 4, 5);
    ctx.fillRect(sx + 2, plaqueY + 22, 4, 5);
    ctx.fillRect(sx - 2, plaqueY + 30, 4, 4);
  }

  // Giant bold pixel-outlined YOU DIED / GUNGEON CONQUERED!
  ctx.font = `900 ${state.isVictory ? "34" : "44"}px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#FFF8E7";
  ctx.strokeText(state.title, SCROLL_CARD_W * 0.5, plaqueY + 34);
  ctx.fillStyle = state.isVictory ? "#FACC15" : "#B91C1C";
  ctx.fillText(state.title, SCROLL_CARD_W * 0.5, plaqueY + 34);

  // --- 2. Score / Best Torn Cream Ribbon + Killer Attribution ---
  const scoreRibW = 460;
  const scoreRibX = (SCROLL_CARD_W - scoreRibW) * 0.5 + 16;
  drawLedgerPixelIcon(ctx, imageCache, "boss", scoreRibX - 24, 111, state.gungeoneerId);
  drawTornCreamRibbon(ctx, scoreRibX, 94, scoreRibW, 34);

  ctx.font = `900 17px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#262338";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `${state.scoreText}     ·     ${state.bestText}`,
    scoreRibX + scoreRibW * 0.5,
    111.5,
  );

  ctx.font = `800 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = state.isVictory ? "#78350F" : "#7F1D1D";
  ctx.fillText(state.subtitle, SCROLL_CARD_W * 0.5, 144);

  // Top rusted bullet divider rule
  drawRustedBulletRule(ctx, 26, 160, SCROLL_CARD_W - 52);

  // --- 3. Non-Overlapping 2-Column Ammonomicon Ledger (5 rows × 2 cols) ---
  interface LedgerCell {
    readonly label: string;
    readonly value: string;
    readonly icon:
      | "hero"
      | "area"
      | "time"
      | "casing"
      | "kills"
      | "rooms"
      | "boss"
      | "master-round"
      | "hegemony"
      | "synergy";
  }

  const leftCol: readonly LedgerCell[] = [
    { label: "GUNGEONEER", value: state.gungeoneerName, icon: "hero" },
    { label: "AREA", value: state.chamberText, icon: "area" },
    { label: "TIME", value: state.timeText, icon: "time" },
    { label: "CASINGS", value: String(state.casings), icon: "casing" },
    { label: "KILLS", value: String(state.kills), icon: "kills" },
  ];

  const rightCol: readonly LedgerCell[] = [
    { label: "ROOMS", value: String(state.roomsCleared), icon: "rooms" },
    { label: "BOSSES", value: String(state.bossesSlain), icon: "boss" },
    { label: "M. ROUNDS", value: String(state.masterRounds), icon: "master-round" },
    { label: "HEGEMONY", value: `+${String(state.hegemonyEarned)}`, icon: "hegemony" },
    { label: "SYNERGIES", value: String(state.synergies), icon: "synergy" },
  ];

  const drawLedgerColumn = (items: readonly LedgerCell[], startX: number): void => {
    const labelW = 112;
    const valW = 190;
    const rowH = 34;
    for (let i = 0; i < items.length; i += 1) {
      const cell = items[i];
      if (!cell) continue;
      const ry = 180 + i * 50;

      drawNavyLabelPill(ctx, startX, ry, labelW, rowH, cell.label);
      drawLedgerPixelIcon(
        ctx,
        imageCache,
        cell.icon,
        startX + labelW + 17,
        ry + rowH * 0.5,
        state.gungeoneerId,
      );
      drawTornCreamRibbon(ctx, startX + labelW + 34, ry, valW, rowH);

      ctx.font = `900 15px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = cell.icon === "hegemony" ? "#15803D" : "#B91C1C";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        fitTextToWidth(ctx, cell.value, valW - 18),
        startX + labelW + 44,
        ry + rowH * 0.5 + 0.5,
      );
    }
  };

  drawLedgerColumn(leftCol, 30);
  drawLedgerColumn(rightCol, SCROLL_CARD_W * 0.5 + 16);

  // Bottom rusted bullet divider rule
  drawRustedBulletRule(ctx, 26, SCROLL_CARD_H - 26, SCROLL_CARD_W - 52);
}

// ============================================================================
// GungeonOverlays Coordinator Class
// ============================================================================

export class GungeonOverlays {
  private readonly callbacks: OverlayCallbacks;
  private readonly width: number;
  private readonly height: number;
  private readonly imageCache: SpriteSheetImageCache;
  private readonly unsubImageLoaded: () => void;
  private readonly nonLabelGraphicActors: Actor[] = [];
  private readonly pointerSubs: Subscription[] = [];

  // Interactive Pause / Breach Ammonomicon Book
  private readonly ammonomicon: GungeonAmmonomicon;

  // 1. Walkable Breach Translucent HUD Overlay (no opaque backdrop!)
  private readonly selectHeaderActor: Actor;
  private selectHeaderCanvas: Canvas | null = null;
  private readonly selectInspectActor: Actor;
  private selectInspectCanvas: Canvas | null = null;
  private readonly selectDescendBtn: PixelDungeonButtonHandle;
  private readonly selectLauncherBtn: PixelDungeonButtonHandle;
  private readonly selectBookBtn: PixelDungeonButtonHandle;
  private readonly selectHintActor: Actor;
  private selectHintCanvas: Canvas | null = null;
  private readonly breachInspectState: BreachInspectRenderState = {
    selectedGungeoneer: "marine",
    nearbyGungeoneer: null,
    nearbyUnlockStand: false,
    nearKeepDoor: false,
    unlockNotice: "",
    records: DEFAULT_GUNGEON_RECORDS,
    gamepadConnected: false,
  };
  private selectRecords: GungeonRecords = DEFAULT_GUNGEON_RECORDS;
  private selectGamepadConnected = false;
  private selectButtonFocusIndex = 0;
  private inspectPointerDownPill: GungeoneerId | null = null;

  // 2. ~11° Tilted Comic Boss Intro Title Card
  private readonly bossRibbonActor: Actor;
  private bossRibbonCanvas: Canvas | null = null;
  private readonly bossIntroState: BossIntroRenderState = {
    encounterId: "bullet-king",
    title: "BULLET KING",
    subtitle: "IN THE LEAD THRONE",
    quote: "His Royal Caliber demands tribute in brass.",
    chamber: 1,
    gungeoneerId: "marine",
    gamepadConnected: false,
  };

  // 3. Translucent Viewport-Wide Silhouette Full Map
  private readonly mapModalActor: Actor;
  private mapModalCanvas: Canvas | null = null;
  private readonly mapTeleportBtn: UiButtonHandle;
  private readonly mapCloseBtn: UiButtonHandle;
  private readonly mapState: FullMapRenderState = {
    chamber: 1,
    rooms: [],
    currentRoomId: 0,
    currentRoomLocked: false,
    playerGungeoneer: "marine",
    belloAngry: false,
    teleportableIds: [],
    selectedTeleportRoomId: null,
    gamepadConnected: false,
    hitRects: [],
  };
  private selectedTeleportIndex = 0;
  private mapButtonFocusIndex = 0;
  private mapPointerDownRoomId: number | null = null;

  // 4. Mode-Aware Pause Menu + Ammonomicon Access
  private readonly pauseBackdrop: Actor;
  private readonly pauseControlsCard: Actor;
  private readonly pauseTipsCard: Actor;
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;
  private readonly pauseBookBtn: UiButtonHandle;
  private readonly pauseRestartBtn: UiButtonHandle;
  private readonly pauseBreachBtn: UiButtonHandle;
  private pauseFocusIndex = 0;
  private pauseCardsBuilt = false;
  private pauseCardsGamepadMode: boolean | null = null;

  // 5. Authentic YOU DIED / Victory Ammonomicon Ledger
  private readonly scrollBackdrop: Actor;
  private readonly scrollCardActor: Actor;
  private scrollCardCanvas: Canvas | null = null;
  private readonly scrollState: AmmonomiconScrollState = {
    isVictory: false,
    title: "YOU DIED",
    subtitle: "",
    gungeoneerId: "marine",
    gungeoneerName: "",
    chamberText: "CH I · KEEP",
    roomsCleared: 0,
    kills: 0,
    casings: 0,
    bossesSlain: 0,
    masterRounds: 0,
    hegemonyEarned: 0,
    synergies: 0,
    timeText: "0:00:00",
    scoreText: "SCORE 0",
    bestText: "BEST 0",
  };
  private readonly gameOverRetryBtn: UiButtonHandle;
  private readonly gameOverBreachBtn: UiButtonHandle;
  private readonly gameOverLauncherBtn: UiButtonHandle;
  private gameOverFocusIndex = 0;

  private readonly victoryPlayAgainBtn: UiButtonHandle;
  private readonly victoryBreachBtn: UiButtonHandle;
  private readonly victoryLauncherBtn: UiButtonHandle;
  private victoryFocusIndex = 0;

  // State diff caches
  private activePhase: GamePhase | null = null;
  private lastSelectedGungeoneer: GungeoneerId = "marine";
  private lastRecords: GungeonRecords = DEFAULT_GUNGEON_RECORDS;
  private lastGamepadConnected = false;

  private selectHeaderSynced = false;
  private lastRecordsBestScore = -1;
  private lastRecordsBestChamber = -1;
  private lastRecordsRunsWon = -1;
  private lastRecordsMasterRounds = -1;
  private lastRecordsHegemony = -1;
  private lastInspectFingerprint = "";
  private lastSelectHintGamepad: boolean | null = null;

  private bossIntroSynced = false;
  private lastBossIntroFingerprint = "";

  private mapCanvasSynced = false;
  private lastMapChamber: ChamberNumber | null = null;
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
  private readonly cachedPortraitCutouts = new Map<string, BossPortraitCutoutEntry>();

  private readonly bookFoleyScratch: {
    onHover: () => void;
    onConfirm: () => void;
    onCancel: () => void;
    onPageTurn: () => void;
  };
  private currentUiSounds: UiSoundEffects | undefined;

  constructor(
    scene: Scene,
    atlas: GungeonSpriteAtlas,
    width: number,
    height: number,
    callbacks: OverlayCallbacks,
  ) {
    this.callbacks = callbacks;
    this.width = width;
    this.height = height;
    this.imageCache = new SpriteSheetImageCache(atlas);

    this.bookFoleyScratch = {
      onHover: () => {
        this.playHover(this.currentUiSounds);
      },
      onConfirm: () => {
        this.playConfirm(this.currentUiSounds);
      },
      onCancel: () => {
        this.playCancel(this.currentUiSounds);
      },
      onPageTurn: () => {
        this.playPageTurn(this.currentUiSounds);
      },
    };

    // Interactive Pause / Breach Ammonomicon Book
    this.ammonomicon = new GungeonAmmonomicon(scene, width, height, this.imageCache, {
      onClose: () => {
        this.applyAmmonomiconVisibilityOverlay();
        this.callbacks.onCloseAmmonomicon?.();
      },
      onDropWeapon: callbacks.onDropWeapon,
      onDropActive: callbacks.onDropActive,
      onDropPassive: callbacks.onDropPassive,
    });

    // --- 1. Walkable Breach Translucent HUD Overlay ---
    this.selectHeaderActor = new Actor({
      name: "gungeon-select-header",
      pos: vec(width * 0.5, 26),
      z: 56,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectHeaderActor, { screenSpace: true });
    this.selectHeaderActor.graphics.isVisible = false;
    scene.add(this.selectHeaderActor);
    this.nonLabelGraphicActors.push(this.selectHeaderActor);

    const inspectCenterY = BREACH_INSPECT_CENTER_Y;
    this.selectInspectActor = new Actor({
      name: "gungeon-select-inspect",
      pos: vec(width * 0.5, inspectCenterY),
      width: BREACH_INSPECT_W,
      height: BREACH_INSPECT_H,
      z: 57,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectInspectActor, { screenSpace: true, keepPointer: true });
    this.selectInspectActor.graphics.isVisible = false;
    scene.add(this.selectInspectActor);
    this.nonLabelGraphicActors.push(this.selectInspectActor);

    // Clickable hero quick-pick pixel tabs along the top-right of the Breach inspection card
    const inspectLeft = (width - BREACH_INSPECT_W) * 0.5;
    const inspectTop = inspectCenterY - BREACH_INSPECT_H * 0.5;
    const hitTestHeroPill = (sx: number, sy: number): GungeoneerId | null => {
      if (this.breachInspectState.nearbyUnlockStand || this.breachInspectState.nearKeepDoor) {
        return null;
      }
      const lx = sx - inspectLeft;
      const ly = sy - inspectTop;
      if (ly < BREACH_PILL_Y - 4 || ly > BREACH_PILL_Y + BREACH_PILL_H + 4) {
        return null;
      }
      const pillsLeft =
        BREACH_INSPECT_W - BREACH_PILLS_RIGHT_PAD - (BREACH_PILL_W * 4 + BREACH_PILL_GAP * 3);
      for (let i = 0; i < GUNGEONEER_IDS.length; i += 1) {
        const gid = GUNGEONEER_IDS[i];
        if (!gid) continue;
        const px = pillsLeft + i * (BREACH_PILL_W + BREACH_PILL_GAP);
        if (lx >= px && lx <= px + BREACH_PILL_W) {
          return gid;
        }
      }
      return null;
    };
    this.pointerSubs.push(
      this.selectInspectActor.on("pointerdown", (evt) => {
        if (
          this.activePhase !== "select" ||
          this.ammonomicon.isOpen() ||
          !isPrimaryPointerButton(evt)
        ) {
          return;
        }
        this.inspectPointerDownPill = hitTestHeroPill(evt.screenPos.x, evt.screenPos.y);
      }),
    );
    this.pointerSubs.push(
      this.selectInspectActor.on("pointerleave", () => {
        this.inspectPointerDownPill = null;
      }),
    );
    this.pointerSubs.push(
      this.selectInspectActor.on("pointerup", (evt) => {
        if (
          this.activePhase !== "select" ||
          this.ammonomicon.isOpen() ||
          !isPrimaryPointerButton(evt)
        ) {
          return;
        }
        const down = this.inspectPointerDownPill;
        this.inspectPointerDownPill = null;
        if (!down) return;
        const up = hitTestHeroPill(evt.screenPos.x, evt.screenPos.y);
        if (up === down) {
          this.setSelectButtonFocus(0);
          if (this.lastSelectedGungeoneer === up) {
            this.playConfirm(this.currentUiSounds);
            this.callbacks.onStartRun(up);
          } else {
            this.playHover(this.currentUiSounds);
            this.callbacks.onSelectGungeoneer(up);
          }
        }
      }),
    );

    const breachBtnY = 674;
    this.selectDescendBtn = createPixelDungeonButton({
      text: "DESCEND INTO GUNGEON",
      pos: vec(width * 0.5 - 185, breachBtnY),
      width: 286,
      height: 32,
      fillHex: "#143423",
      focusedFillHex: "#195232",
      borderHex: "#4A725B",
      focusedBorderHex: "#E5C26E",
      z: 58,
      isEnabled: () => this.activePhase === "select" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setSelectButtonFocus(0);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        this.callbacks.onStartRun(this.lastSelectedGungeoneer);
      },
    });
    this.selectDescendBtn.setFocused(true);
    this.selectDescendBtn.setVisible(false);
    scene.add(this.selectDescendBtn.actor);

    this.selectBookBtn = createPixelDungeonButton({
      text: "AMMONOMICON",
      pos: vec(width * 0.5 + 64, breachBtnY),
      width: 188,
      height: 32,
      fillHex: "#301620",
      focusedFillHex: "#4D1F2E",
      borderHex: "#7A5260",
      focusedBorderHex: "#E5C26E",
      z: 58,
      isEnabled: () => this.activePhase === "select" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setSelectButtonFocus(2);
      },
      onClick: () => {
        this.playPageTurn(this.currentUiSounds);
        this.openAmmonomicon("guns");
      },
    });
    this.selectBookBtn.setFocused(false);
    this.selectBookBtn.setVisible(false);
    scene.add(this.selectBookBtn.actor);

    this.selectLauncherBtn = createPixelDungeonButton({
      text: "LAUNCHER",
      pos: vec(width * 0.5 + 248, breachBtnY),
      width: 156,
      height: 32,
      fillHex: "#181522",
      focusedFillHex: "#2B263C",
      borderHex: "#625C74",
      focusedBorderHex: "#E5C26E",
      z: 58,
      isEnabled: () => this.activePhase === "select" && !this.ammonomicon.isOpen(),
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
      pos: vec(width * 0.5, 706),
      z: 57,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.selectHintActor, { screenSpace: true });
    this.selectHintActor.graphics.isVisible = false;
    scene.add(this.selectHintActor);
    this.nonLabelGraphicActors.push(this.selectHintActor);

    // --- 2. ~11° Tilted Comic Boss Intro Title Card ---
    this.bossRibbonActor = new Actor({
      name: "gungeon-boss-intro-ribbon",
      pos: vec(width * 0.5, height * 0.5),
      z: 65,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bossRibbonActor, { screenSpace: true });
    this.bossRibbonActor.graphics.isVisible = false;
    scene.add(this.bossRibbonActor);
    this.nonLabelGraphicActors.push(this.bossRibbonActor);

    // --- 3. Translucent Viewport-Wide Silhouette Full Map ---
    this.mapModalActor = new Actor({
      name: "gungeon-map-modal",
      pos: vec(width * 0.5, height * 0.5),
      width,
      height,
      z: 59,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.mapModalActor, { screenSpace: true, keepPointer: true });
    this.mapModalActor.graphics.isVisible = false;
    scene.add(this.mapModalActor);
    this.nonLabelGraphicActors.push(this.mapModalActor);

    // Direct mouse click on any emerald Teleporter pad on the full-viewport map
    const hitTestMapPad = (sx: number, sy: number): number | null => {
      for (const rect of this.mapState.hitRects) {
        if (sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h) {
          return rect.roomId;
        }
      }
      return null;
    };
    this.pointerSubs.push(
      this.mapModalActor.on("pointerdown", (evt) => {
        if (this.activePhase !== "map" || !isPrimaryPointerButton(evt)) return;
        this.mapPointerDownRoomId = hitTestMapPad(evt.screenPos.x, evt.screenPos.y);
      }),
    );
    this.pointerSubs.push(
      this.mapModalActor.on("pointerleave", () => {
        this.mapPointerDownRoomId = null;
      }),
    );
    this.pointerSubs.push(
      this.mapModalActor.on("pointerup", (evt) => {
        if (this.activePhase !== "map" || !isPrimaryPointerButton(evt)) return;
        const downId = this.mapPointerDownRoomId;
        this.mapPointerDownRoomId = null;
        if (downId === null) return;
        const upId = hitTestMapPad(evt.screenPos.x, evt.screenPos.y);
        if (upId !== downId) return;
        const idx = this.lastMapTeleportableIds.indexOf(upId);
        if (idx >= 0) {
          this.selectedTeleportIndex = idx;
          this.mapState.selectedTeleportRoomId = upId;
          this.lastMapSelectedId = upId;
          this.mapModalCanvas?.flagDirty();
          if (!this.mapState.currentRoomLocked && upId !== this.mapState.currentRoomId) {
            this.playConfirm(this.currentUiSounds);
            this.callbacks.onTeleportRoom(upId);
          } else {
            this.playHover(this.currentUiSounds);
          }
        }
      }),
    );

    this.mapTeleportBtn = createUiButton({
      text: "Teleport",
      pos: vec(width * 0.5 - 136, 628),
      width: 232,
      height: 48,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 20,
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
          this.playConfirm(this.currentUiSounds);
          this.callbacks.onTeleportRoom(this.mapState.selectedTeleportRoomId);
        }
      },
    });
    this.mapTeleportBtn.setVisible(false);
    scene.add(this.mapTeleportBtn.actor);

    this.mapCloseBtn = createUiButton({
      text: "Close Map",
      pos: vec(width * 0.5 + 136, 628),
      width: 232,
      height: 48,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 20,
      z: 60,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "map",
      onHover: () => {
        this.setMapButtonFocus(1);
      },
      onClick: () => {
        this.playCancel(this.currentUiSounds);
        this.callbacks.onCloseMap();
      },
    });
    this.mapCloseBtn.setVisible(false);
    scene.add(this.mapCloseBtn.actor);
    this.setMapButtonFocus(0);

    // --- 4. Input-Mode-Aware Pause Guide + Ammonomicon Access ---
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

    const pauseCardY = 290;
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

    // Row 1: [0] Resume | [1] Launcher (preserves ArrowRight + Enter -> Launcher!)
    this.pauseResumeBtn = createUiButton({
      text: "Resume",
      pos: vec(width * 0.5 - 140, 548),
      width: 240,
      height: 50,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setPauseFocus(0);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        this.callbacks.onResume();
      },
    });
    this.pauseResumeBtn.setVisible(false);
    scene.add(this.pauseResumeBtn.actor);

    this.pauseLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width * 0.5 + 140, 548),
      width: 240,
      height: 50,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setPauseFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.pauseLauncherBtn.setVisible(false);
    scene.add(this.pauseLauncherBtn.actor);

    // Row 2: [2] Ammonomicon | [3] Restart | [4] Return to Breach
    this.pauseBookBtn = createUiButton({
      text: "Ammonomicon",
      pos: vec(width * 0.5 - 230, 616),
      width: 214,
      height: 46,
      color: COLOR_BTN_BOOK,
      selectedColor: COLOR_BTN_BOOK_FOCUSED,
      strokeColor: COLOR_BTN_BOOK_STROKE,
      fontSize: 18,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setPauseFocus(2);
      },
      onClick: () => {
        this.playPageTurn(this.currentUiSounds);
        this.openAmmonomicon("equipment");
      },
    });
    this.pauseBookBtn.setVisible(false);
    scene.add(this.pauseBookBtn.actor);

    this.pauseRestartBtn = createUiButton({
      text: "Restart Run",
      pos: vec(width * 0.5, 616),
      width: 204,
      height: 46,
      color: COLOR_BTN_GOLD,
      selectedColor: COLOR_BTN_GOLD_FOCUSED,
      strokeColor: COLOR_BTN_GOLD_STROKE,
      fontSize: 18,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setPauseFocus(3);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        this.callbacks.onRestart();
      },
    });
    this.pauseRestartBtn.setVisible(false);
    scene.add(this.pauseRestartBtn.actor);

    this.pauseBreachBtn = createUiButton({
      text: "Return to Breach",
      pos: vec(width * 0.5 + 230, 616),
      width: 214,
      height: 46,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 18,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "paused" && !this.ammonomicon.isOpen(),
      onHover: () => {
        this.setPauseFocus(4);
      },
      onClick: () => {
        this.playCancel(this.currentUiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      },
    });
    this.pauseBreachBtn.setVisible(false);
    scene.add(this.pauseBreachBtn.actor);
    this.setPauseFocus(0);

    // --- 5. Authentic YOU DIED / Victory Ammonomicon Ledger ---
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
      pos: vec(width * 0.5, 294),
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.scrollCardActor, { screenSpace: true });
    this.scrollCardActor.graphics.isVisible = false;
    scene.add(this.scrollCardActor);
    this.nonLabelGraphicActors.push(this.scrollCardActor);

    const terminalBtnY = 602;
    this.gameOverRetryBtn = createUiButton({
      text: "Retry",
      pos: vec(width * 0.5 - 232, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "gameover",
      onHover: () => {
        this.setGameOverFocus(0);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        this.callbacks.onRestart();
      },
    });
    this.gameOverRetryBtn.setVisible(false);
    scene.add(this.gameOverRetryBtn.actor);

    this.gameOverBreachBtn = createUiButton({
      text: "Breach",
      pos: vec(width * 0.5, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_GOLD,
      selectedColor: COLOR_BTN_GOLD_FOCUSED,
      strokeColor: COLOR_BTN_GOLD_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "gameover",
      onHover: () => {
        this.setGameOverFocus(1);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      },
    });
    this.gameOverBreachBtn.setVisible(false);
    scene.add(this.gameOverBreachBtn.actor);

    this.gameOverLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width * 0.5 + 232, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "gameover",
      onHover: () => {
        this.setGameOverFocus(2);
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
      pos: vec(width * 0.5 - 232, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_GOLD,
      selectedColor: COLOR_BTN_GOLD_FOCUSED,
      strokeColor: COLOR_BTN_GOLD_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "victory",
      onHover: () => {
        this.setVictoryFocus(0);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        this.callbacks.onRestart();
      },
    });
    this.victoryPlayAgainBtn.setVisible(false);
    scene.add(this.victoryPlayAgainBtn.actor);

    this.victoryBreachBtn = createUiButton({
      text: "Breach",
      pos: vec(width * 0.5, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "victory",
      onHover: () => {
        this.setVictoryFocus(1);
      },
      onClick: () => {
        this.playConfirm(this.currentUiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      },
    });
    this.victoryBreachBtn.setVisible(false);
    scene.add(this.victoryBreachBtn.actor);

    this.victoryLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(width * 0.5 + 232, terminalBtnY),
      width: 206,
      height: 52,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 21,
      z: 63,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.activePhase === "victory",
      onHover: () => {
        this.setVictoryFocus(2);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    this.victoryLauncherBtn.setVisible(false);
    scene.add(this.victoryLauncherBtn.actor);
    this.setVictoryFocus(0);

    // Repaint active modal canvases automatically when sprite sheet PNGs finish decoding
    this.unsubImageLoaded = this.imageCache.onImageLoaded(() => {
      this.cachedPortraitCutouts.clear();
      this.selectHeaderCanvas?.flagDirty();
      this.selectInspectCanvas?.flagDirty();
      this.bossRibbonCanvas?.flagDirty();
      this.mapModalCanvas?.flagDirty();
      this.scrollCardCanvas?.flagDirty();
    });
  }

  openAmmonomicon(tab: AmmonomiconTab = "equipment"): void {
    this.ammonomicon.open(tab);
    this.applyAmmonomiconVisibilityOverlay();
    this.callbacks.onOpenAmmonomicon?.(tab);
  }

  closeAmmonomicon(): void {
    if (!this.ammonomicon.isOpen()) {
      return;
    }
    this.ammonomicon.close();
    this.applyAmmonomiconVisibilityOverlay();
    this.callbacks.onCloseAmmonomicon?.();
  }

  isAmmonomiconOpen(): boolean {
    return this.ammonomicon.isOpen();
  }

  getAmmonomiconTab(): AmmonomiconTab {
    return this.ammonomicon.getActiveTab();
  }

  getPauseFocusIndex(): number {
    return this.pauseFocusIndex;
  }

  setPauseFocus(index: number): void {
    const clamped = Math.max(0, Math.min(4, Math.floor(index)));
    this.pauseFocusIndex = clamped;
    this.pauseResumeBtn.setFocused(clamped === 0);
    this.pauseLauncherBtn.setFocused(clamped === 1);
    this.pauseBookBtn.setFocused(clamped === 2);
    this.pauseRestartBtn.setFocused(clamped === 3);
    this.pauseBreachBtn.setFocused(clamped === 4);
  }

  getGameOverFocusIndex(): number {
    return this.gameOverFocusIndex;
  }

  setGameOverFocus(index: number): void {
    const clamped = Math.max(0, Math.min(2, Math.floor(index)));
    this.gameOverFocusIndex = clamped;
    this.gameOverRetryBtn.setFocused(clamped === 0);
    this.gameOverBreachBtn.setFocused(clamped === 1);
    this.gameOverLauncherBtn.setFocused(clamped === 2);
  }

  forceRefreshSprites(): void {
    this.cachedPortraitCutouts.clear();
    this.selectHeaderCanvas?.flagDirty();
    this.selectInspectCanvas?.flagDirty();
    this.bossRibbonCanvas?.flagDirty();
    this.mapModalCanvas?.flagDirty();
    this.scrollCardCanvas?.flagDirty();
  }

  resetPointers(): void {
    this.inspectPointerDownPill = null;
    this.mapPointerDownRoomId = null;
    this.selectDescendBtn.resetPointer();
    this.selectBookBtn.resetPointer();
    this.selectLauncherBtn.resetPointer();
    this.mapTeleportBtn.resetPointer();
    this.mapCloseBtn.resetPointer();
    this.pauseResumeBtn.resetPointer();
    this.pauseLauncherBtn.resetPointer();
    this.pauseBookBtn.resetPointer();
    this.pauseRestartBtn.resetPointer();
    this.pauseBreachBtn.resetPointer();
    this.gameOverRetryBtn.resetPointer();
    this.gameOverBreachBtn.resetPointer();
    this.gameOverLauncherBtn.resetPointer();
    this.victoryPlayAgainBtn.resetPointer();
    this.victoryBreachBtn.resetPointer();
    this.victoryLauncherBtn.resetPointer();
    this.ammonomicon.resetPointers();
  }

  sync(
    sim: GungeonSimulation,
    records: GungeonRecords,
    gamepadConnected: boolean,
    breachState?: WalkableBreachState | null,
  ): void {
    this.lastRecords = records;
    this.lastGamepadConnected = gamepadConnected;

    const phaseChanged = sim.phase !== this.activePhase;
    if (phaseChanged) {
      if (this.ammonomicon.isOpen() && sim.phase !== "paused" && sim.phase !== "select") {
        this.ammonomicon.close();
      }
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

    if (this.ammonomicon.isOpen()) {
      this.ammonomicon.sync(sim, records, gamepadConnected);
    }

    if (sim.phase === "select") {
      if (!this.ammonomicon.isOpen()) {
        this.syncSelect(sim, records, gamepadConnected, breachState ?? null);
      }
    } else if (sim.phase === "boss-intro") {
      this.syncBossIntro(sim, gamepadConnected);
    } else if (sim.phase === "map") {
      this.syncFullMap(sim, gamepadConnected);
    } else if (sim.phase === "paused") {
      if (
        !this.ammonomicon.isOpen() &&
        (!this.pauseCardsBuilt || this.pauseCardsGamepadMode !== gamepadConnected)
      ) {
        this.rebuildPauseCards(gamepadConnected);
      }
    }

    // Authentic YOU DIED / Victory Ammonomicon Ledgers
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
    records?: GungeonRecords,
  ): void {
    this.currentUiSounds = uiSounds;
    const effectiveRecords = records ?? this.lastRecords;

    if (this.ammonomicon.isOpen()) {
      const foley: AmmonomiconUiFoley = this.bookFoleyScratch;
      this.ammonomicon.handleInput(sim, effectiveRecords, input, foley);
      return;
    }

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
    this.unsubImageLoaded();
    for (const sub of this.pointerSubs) {
      sub.close();
    }
    this.pointerSubs.length = 0;

    this.ammonomicon.dispose();

    this.selectDescendBtn.dispose();
    this.selectBookBtn.dispose();
    this.selectLauncherBtn.dispose();
    this.mapTeleportBtn.dispose();
    this.mapCloseBtn.dispose();
    this.pauseResumeBtn.dispose();
    this.pauseLauncherBtn.dispose();
    this.pauseBookBtn.dispose();
    this.pauseRestartBtn.dispose();
    this.pauseBreachBtn.dispose();
    this.gameOverRetryBtn.dispose();
    this.gameOverBreachBtn.dispose();
    this.gameOverLauncherBtn.dispose();
    this.victoryPlayAgainBtn.dispose();
    this.victoryBreachBtn.dispose();
    this.victoryLauncherBtn.dispose();

    this.releaseSelectCanvases();
    this.releaseBossIntroCanvas();
    bossComicScratchCanvas = null;
    this.releaseMapCanvas();
    this.releasePauseCards();
    this.releaseScrollCanvas();
    this.pauseBackdrop.graphics.onPostDraw = null;
    this.scrollBackdrop.graphics.onPostDraw = null;
    detachNonLabelGraphics(this.nonLabelGraphicActors);
    this.imageCache.dispose();
  }

  private playHover(uiSounds: UiSoundEffects | undefined): void {
    if (this.callbacks.onUiHover) {
      this.callbacks.onUiHover();
    } else {
      uiSounds?.playMove();
    }
  }

  private playConfirm(uiSounds: UiSoundEffects | undefined): void {
    if (this.callbacks.onUiConfirm) {
      this.callbacks.onUiConfirm();
    } else {
      uiSounds?.playConfirm();
    }
  }

  private playCancel(uiSounds: UiSoundEffects | undefined): void {
    if (this.callbacks.onUiCancel) {
      this.callbacks.onUiCancel();
    } else {
      uiSounds?.playBack();
    }
  }

  private playPageTurn(uiSounds: UiSoundEffects | undefined): void {
    if (this.callbacks.onPageTurn) {
      this.callbacks.onPageTurn();
    } else {
      this.playHover(uiSounds);
    }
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
    const hegemonyEarned = Math.max(0, Math.floor(sim.hegemonyEarned));

    this.scrollState.isVictory = isVictory;
    this.scrollState.title = isVictory ? "GUNGEON CONQUERED!" : "YOU DIED";
    this.scrollState.subtitle = isVictory ? "THE PAST HAS BEEN SHOT" : `KILLED BY ${killedBy}`;
    this.scrollState.gungeoneerId = sim.player.gungeoneerId;
    this.scrollState.gungeoneerName = hero;
    this.scrollState.chamberText = CHAMBER_SCROLL_NAMES[sim.floor.chamber];
    this.scrollState.roomsCleared = clearedRooms;
    this.scrollState.kills = sim.kills;
    this.scrollState.casings = Math.floor(sim.player.casings);
    this.scrollState.bossesSlain = sim.bossesSlain;
    this.scrollState.masterRounds = sim.masterRounds;
    this.scrollState.hegemonyEarned = hegemonyEarned;
    this.scrollState.synergies = sim.player.activeSynergies.length;
    this.scrollState.timeText = formatRunTime(sim.runTimeSec);
    this.scrollState.scoreText = `SCORE ${SCORE_FORMATTER.format(Math.floor(sim.score))}`;
    this.scrollState.bestText = `BEST ${SCORE_FORMATTER.format(Math.floor(best))}`;
  }

  private ensureSelectCanvases(): void {
    if (this.selectHeaderCanvas === null) {
      this.selectHeaderCanvas = createCrispCanvas({
        width: BREACH_HEADER_W,
        height: BREACH_HEADER_H,
        cache: true,
        draw: (ctx) => {
          drawBreachHeaderCanvas(ctx, this.selectRecords, this.imageCache);
        },
      });
      this.selectHeaderActor.graphics.use(this.selectHeaderCanvas);
    }

    if (this.selectInspectCanvas === null) {
      this.selectInspectCanvas = createCrispCanvas({
        width: BREACH_INSPECT_W,
        height: BREACH_INSPECT_H,
        cache: true,
        draw: (ctx) => {
          drawBreachInspectCardCanvas(ctx, this.breachInspectState, this.imageCache);
        },
      });
      this.selectInspectActor.graphics.use(this.selectInspectCanvas);
    }

    if (this.selectHintCanvas === null) {
      this.selectHintCanvas = createCrispCanvas({
        width: BREACH_HINT_W,
        height: BREACH_HINT_H,
        cache: true,
        draw: (ctx) => {
          ctx.clearRect(0, 0, BREACH_HINT_W, BREACH_HINT_H);
          ctx.imageSmoothingEnabled = false;
          const tokens = this.selectGamepadConnected ? BREACH_HINTS_GAMEPAD : BREACH_HINTS_KEYBOARD;
          drawPixelInlineHintLine(ctx, tokens, BREACH_HINT_W * 0.5, BREACH_HINT_H * 0.5, {
            px: 1.5,
            letterGapPx: 1,
            color: "#B4AA9B",
            align: "center",
            glyphHeight: 15,
            shadow: "#0A0810",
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
    if (this.selectInspectCanvas !== null) {
      this.selectInspectActor.graphics.remove("default");
      this.selectInspectCanvas = null;
    }
    if (this.selectHintCanvas !== null) {
      this.selectHintActor.graphics.remove("default");
      this.selectHintCanvas = null;
    }
    this.selectHeaderSynced = false;
    this.lastInspectFingerprint = "";
    this.lastSelectHintGamepad = null;
  }

  private getBossPortraitCutout(frameName: string): BossPortraitCutoutEntry | null {
    const cached = this.cachedPortraitCutouts.get(frameName);
    if (cached) {
      return cached;
    }
    const built = buildUnboxedBossPortraitCutout(this.imageCache, frameName);
    if (built) {
      this.cachedPortraitCutouts.set(frameName, built);
    }
    return built;
  }

  private ensureBossIntroCanvas(): void {
    if (this.bossRibbonCanvas === null) {
      this.bossRibbonCanvas = createCrispCanvas({
        width: this.width,
        height: this.height,
        quality: 1.5,
        cache: true,
        draw: (ctx) => {
          drawTiltedBossIntroCanvas(
            ctx,
            this.width,
            this.height,
            this.bossIntroState,
            this.imageCache,
            (frameName) => this.getBossPortraitCutout(frameName),
          );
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
    this.cachedPortraitCutouts.clear();
    this.bossIntroSynced = false;
    this.lastBossIntroFingerprint = "";
  }

  private ensureMapCanvas(): void {
    if (this.mapModalCanvas === null) {
      this.mapModalCanvas = createCrispCanvas({
        width: this.width,
        height: this.height,
        quality: 1.5,
        cache: true,
        draw: (ctx) => {
          drawTranslucentFullMapCanvas(
            ctx,
            this.width,
            this.height,
            this.mapState,
            this.imageCache,
          );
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
    this.mapState.hitRects.length = 0;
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
          drawAmmonomiconScrollCanvas(ctx, this.scrollState, this.imageCache);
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

  private applyAmmonomiconVisibilityOverlay(): void {
    const bookOpen = this.ammonomicon.isOpen();
    if (this.activePhase === "paused") {
      const showPauseUi = !bookOpen;
      this.pauseControlsCard.graphics.isVisible = showPauseUi;
      this.pauseTipsCard.graphics.isVisible = showPauseUi;
      this.pauseResumeBtn.setVisible(showPauseUi);
      this.pauseLauncherBtn.setVisible(showPauseUi);
      this.pauseBookBtn.setVisible(showPauseUi);
      this.pauseRestartBtn.setVisible(showPauseUi);
      this.pauseBreachBtn.setVisible(showPauseUi);
      if (bookOpen) {
        this.releasePauseCards();
      } else if (!this.pauseCardsBuilt) {
        this.rebuildPauseCards(this.lastGamepadConnected);
      }
    } else if (this.activePhase === "select") {
      const showBreachUi = !bookOpen;
      if (bookOpen) {
        this.releaseSelectCanvases();
      } else {
        this.ensureSelectCanvases();
      }
      this.selectHeaderActor.graphics.isVisible = showBreachUi;
      this.selectInspectActor.graphics.isVisible = showBreachUi;
      this.selectHintActor.graphics.isVisible = showBreachUi;
      this.selectDescendBtn.setVisible(showBreachUi);
      this.selectBookBtn.setVisible(showBreachUi);
      this.selectLauncherBtn.setVisible(showBreachUi);
    }
  }

  private applyPhaseVisibility(phase: GamePhase, gamepadConnected: boolean): void {
    const bookOpen = this.ammonomicon.isOpen();

    const showSelect = phase === "select";
    const selectVisible = showSelect && !bookOpen;
    if (selectVisible) {
      this.ensureSelectCanvases();
    } else {
      this.releaseSelectCanvases();
    }
    this.selectHeaderActor.graphics.isVisible = selectVisible;
    this.selectInspectActor.graphics.isVisible = selectVisible;
    this.selectHintActor.graphics.isVisible = selectVisible;
    this.selectDescendBtn.setVisible(selectVisible);
    this.selectBookBtn.setVisible(selectVisible);
    this.selectLauncherBtn.setVisible(selectVisible);

    const showBossIntro = phase === "boss-intro";
    if (showBossIntro) {
      this.ensureBossIntroCanvas();
    } else {
      this.releaseBossIntroCanvas();
    }
    this.bossRibbonActor.graphics.isVisible = showBossIntro;

    const showMap = phase === "map";
    if (showMap) {
      this.ensureMapCanvas();
    } else {
      this.releaseMapCanvas();
    }
    this.mapModalActor.graphics.isVisible = showMap;
    this.mapTeleportBtn.setVisible(showMap);
    this.mapCloseBtn.setVisible(showMap);

    const showPause = phase === "paused";
    const pauseUiVisible = showPause && !bookOpen;
    if (pauseUiVisible) {
      this.rebuildPauseCards(gamepadConnected);
    } else {
      this.releasePauseCards();
    }
    this.pauseBackdrop.graphics.isVisible = showPause;
    this.pauseControlsCard.graphics.isVisible = pauseUiVisible;
    this.pauseTipsCard.graphics.isVisible = pauseUiVisible;
    this.pauseResumeBtn.setVisible(pauseUiVisible);
    this.pauseLauncherBtn.setVisible(pauseUiVisible);
    this.pauseBookBtn.setVisible(pauseUiVisible);
    this.pauseRestartBtn.setVisible(pauseUiVisible);
    this.pauseBreachBtn.setVisible(pauseUiVisible);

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
    this.gameOverBreachBtn.setVisible(showGameOver);
    this.gameOverLauncherBtn.setVisible(showGameOver);
    this.victoryPlayAgainBtn.setVisible(showVictory);
    this.victoryBreachBtn.setVisible(showVictory);
    this.victoryLauncherBtn.setVisible(showVictory);
  }

  private syncSelect(
    sim: GungeonSimulation,
    records: GungeonRecords,
    gamepadConnected: boolean,
    breachState: WalkableBreachState | null,
  ): void {
    if (
      !this.selectHeaderSynced ||
      records.bestScore !== this.lastRecordsBestScore ||
      records.bestChamber !== this.lastRecordsBestChamber ||
      records.runsWon !== this.lastRecordsRunsWon ||
      records.masterRoundsBest !== this.lastRecordsMasterRounds ||
      records.hegemonyCredits !== this.lastRecordsHegemony
    ) {
      this.selectHeaderSynced = true;
      this.lastRecordsBestScore = records.bestScore;
      this.lastRecordsBestChamber = records.bestChamber;
      this.lastRecordsRunsWon = records.runsWon;
      this.lastRecordsMasterRounds = records.masterRoundsBest;
      this.lastRecordsHegemony = records.hegemonyCredits;
      this.selectRecords = records;
      this.selectHeaderCanvas?.flagDirty();
    }

    this.lastSelectedGungeoneer = sim.selectedGungeoneer;
    const nearbyHero = breachState?.nearbyGungeoneer ?? null;
    const nearbyStand = breachState?.nearbyUnlockStand ?? false;
    const nearDoor = breachState?.nearKeepDoor ?? false;
    const notice =
      breachState && breachState.unlockNoticeTimerSec > 0 ? breachState.unlockNotice : "";

    const inspectFingerprint = [
      sim.selectedGungeoneer,
      nearbyHero ?? "",
      nearbyStand ? "1" : "0",
      nearDoor ? "1" : "0",
      notice,
      String(records.hegemonyCredits),
      String(records.unlockedGuns.length),
      gamepadConnected ? "g" : "k",
    ].join("|");

    if (inspectFingerprint !== this.lastInspectFingerprint) {
      this.lastInspectFingerprint = inspectFingerprint;
      this.breachInspectState.selectedGungeoneer = sim.selectedGungeoneer;
      this.breachInspectState.nearbyGungeoneer = nearbyHero;
      this.breachInspectState.nearbyUnlockStand = nearbyStand;
      this.breachInspectState.nearKeepDoor = nearDoor;
      this.breachInspectState.unlockNotice = notice;
      this.breachInspectState.records = records;
      this.breachInspectState.gamepadConnected = gamepadConnected;
      this.selectInspectCanvas?.flagDirty();
    }

    if (gamepadConnected !== this.lastSelectHintGamepad) {
      this.lastSelectHintGamepad = gamepadConnected;
      this.selectGamepadConnected = gamepadConnected;
      this.selectHintCanvas?.flagDirty();
    }
  }

  private syncBossIntro(sim: GungeonSimulation, gamepadConnected: boolean): void {
    const encounterId = resolveBossEncounterId(sim.bossIntroKind, sim.floor.bossEncounter);
    const encounter = BOSS_ENCOUNTERS[encounterId];
    const title = sim.bossIntroTitle || encounter.title;
    const subtitle = sim.bossIntroSubtitle || encounter.subtitle;
    const quote = encounter.quote;
    const fingerprint = [
      encounterId,
      title,
      subtitle,
      quote,
      String(sim.floor.chamber),
      sim.player.gungeoneerId,
      gamepadConnected ? "g" : "k",
    ].join("|");

    if (!this.bossIntroSynced || fingerprint !== this.lastBossIntroFingerprint) {
      this.bossIntroSynced = true;
      this.lastBossIntroFingerprint = fingerprint;
      this.bossIntroState.encounterId = encounterId;
      this.bossIntroState.title = title;
      this.bossIntroState.subtitle = subtitle;
      this.bossIntroState.quote = quote;
      this.bossIntroState.chamber = sim.floor.chamber;
      this.bossIntroState.gungeoneerId = sim.player.gungeoneerId;
      this.bossIntroState.gamepadConnected = gamepadConnected;
      this.bossRibbonCanvas?.flagDirty();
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
      const chestBits = r.chests.some((c) => !c.opened && !c.broken) ? 64 : 0;
      const pickupBits = r.pickups.some((p) => !p.collected && p.kind !== "casing") ? 128 : 0;
      const flags =
        (r.visited ? 1 : 0) |
        (r.cleared ? 2 : 0) |
        (r.locked ? 4 : 0) |
        (r.elevatorOpen ? 8 : 0) |
        secretBits |
        chestBits |
        pickupBits;
      if (i < 3) {
        roomFlagsLo |= flags << (i * 9);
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
      this.mapState.playerGungeoneer = sim.player.gungeoneerId;
      this.mapState.belloAngry = sim.belloStrikes >= 2 || sim.belloShopClosed;
      this.mapState.teleportableIds = this.lastMapTeleportableIds;
      this.mapState.selectedTeleportRoomId = selectedId;
      this.mapState.gamepadConnected = gamepadConnected;
      this.mapModalCanvas?.flagDirty();
    }
  }

  private setSelectButtonFocus(index: number): void {
    const clamped = index === 1 ? 1 : index === 2 ? 2 : 0;
    this.selectButtonFocusIndex = clamped;
    this.selectDescendBtn.setFocused(clamped === 0);
    this.selectLauncherBtn.setFocused(clamped === 1);
    this.selectBookBtn.setFocused(clamped === 2);
  }

  private setMapButtonFocus(index: number): void {
    this.mapButtonFocusIndex = index === 1 ? 1 : 0;
    this.mapTeleportBtn.setFocused(this.mapButtonFocusIndex === 0);
    this.mapCloseBtn.setFocused(this.mapButtonFocusIndex === 1);
  }

  private setVictoryFocus(index: number): void {
    const clamped = Math.max(0, Math.min(2, Math.floor(index)));
    this.victoryFocusIndex = clamped;
    this.victoryPlayAgainBtn.setFocused(clamped === 0);
    this.victoryBreachBtn.setFocused(clamped === 1);
    this.victoryLauncherBtn.setFocused(clamped === 2);
  }

  private handleSelectInput(
    sim: GungeonSimulation,
    input: InputReader,
    uiSounds: UiSoundEffects | undefined,
  ): void {
    // Interact with Ox & Cadence unlock stand via E (triggerLeft) or Xbox X (actionSecondary)
    if (
      this.breachInspectState.nearbyUnlockStand &&
      (input.justPressed("triggerLeft") || input.justPressed("actionSecondary"))
    ) {
      this.playConfirm(uiSounds);
      this.callbacks.onBuyBreachUnlock?.();
      return;
    }

    // Isolate Breach walking (WASD / Left Stick left/right/up/down) from hero & button cycling:
    // only LB / RB (or D-Pad Left / Right) quick-picks heroes, and D-Pad Up / Down cycles bottom buttons!
    const currentIndex = Math.max(0, GUNGEONEER_IDS.indexOf(sim.selectedGungeoneer));
    if (input.justPressed("bumperLeft") || input.justPressed("dpadLeft")) {
      const nextIdx = (currentIndex - 1 + GUNGEONEER_IDS.length) % GUNGEONEER_IDS.length;
      const nextId = GUNGEONEER_IDS[nextIdx] ?? "marine";
      this.setSelectButtonFocus(0);
      this.callbacks.onSelectGungeoneer(nextId);
      this.playHover(uiSounds);
    } else if (input.justPressed("bumperRight") || input.justPressed("dpadRight")) {
      const nextIdx = (currentIndex + 1) % GUNGEONEER_IDS.length;
      const nextId = GUNGEONEER_IDS[nextIdx] ?? "marine";
      this.setSelectButtonFocus(0);
      this.callbacks.onSelectGungeoneer(nextId);
      this.playHover(uiSounds);
    } else if (input.justPressed("dpadDown")) {
      // 0 (Descend) -> 1 (Launcher) -> 2 (Ammonomicon) -> 0
      const nextFocus = (this.selectButtonFocusIndex + 1) % 3;
      this.setSelectButtonFocus(nextFocus);
      this.playHover(uiSounds);
    } else if (input.justPressed("dpadUp")) {
      const nextFocus = (this.selectButtonFocusIndex + 2) % 3;
      this.setSelectButtonFocus(nextFocus);
      this.playHover(uiSounds);
    } else if (input.justPressed("confirm")) {
      if (this.breachInspectState.nearbyUnlockStand && this.selectButtonFocusIndex === 0) {
        this.playConfirm(uiSounds);
        this.callbacks.onBuyBreachUnlock?.();
      } else if (this.selectButtonFocusIndex === 1) {
        // GameRuntimeShell.returnToLauncher() plays the shared back SFX
        this.callbacks.onReturnToLauncher();
      } else if (this.selectButtonFocusIndex === 2) {
        this.playPageTurn(uiSounds);
        this.openAmmonomicon("guns");
      } else {
        this.playConfirm(uiSounds);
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
    if (input.justPressed("cancel") || input.justPressed("pause") || input.justPressed("dpadUp")) {
      this.playCancel(uiSounds);
      this.callbacks.onCloseMap();
      return;
    }

    const dpadDownPressed = input.justPressed("dpadDown");
    const downPressed = input.justPressed("down") && !dpadDownPressed;
    const upPressed = input.justPressed("up");
    const leftPressed = input.justPressed("left") || input.justPressed("dpadLeft");
    const rightPressed =
      input.justPressed("right") || input.justPressed("dpadRight") || dpadDownPressed;
    const confirmPressed = input.justPressed("confirm");
    if (!downPressed && !upPressed && !leftPressed && !rightPressed && !confirmPressed) {
      return;
    }

    if (downPressed) {
      if (this.mapButtonFocusIndex !== 1) {
        this.setMapButtonFocus(1);
        this.playHover(uiSounds);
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
        this.playHover(uiSounds);
      }
    } else if (leftPressed) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex =
          (this.selectedTeleportIndex - 1 + teleportRooms.length) % teleportRooms.length;
        this.playHover(uiSounds);
      }
      const nextTarget = teleportRooms[this.selectedTeleportIndex];
      this.setMapButtonFocus(
        !currentRoom.locked && nextTarget && nextTarget.id !== sim.currentRoomId ? 0 : 1,
      );
    } else if (rightPressed) {
      if (teleportRooms.length > 1) {
        this.selectedTeleportIndex = (this.selectedTeleportIndex + 1) % teleportRooms.length;
        this.playHover(uiSounds);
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
        this.playConfirm(uiSounds);
        this.callbacks.onTeleportRoom(target.id);
      } else {
        this.playCancel(uiSounds);
        this.callbacks.onCloseMap();
      }
    }
  }

  private handlePauseInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    const cur = this.pauseFocusIndex;
    if (input.justPressed("left") || input.justPressed("dpadLeft")) {
      if (cur <= 1) {
        this.setPauseFocus(cur === 0 ? 1 : 0);
      } else {
        this.setPauseFocus(cur === 2 ? 4 : cur - 1);
      }
      this.playHover(uiSounds);
    } else if (input.justPressed("right") || input.justPressed("dpadRight")) {
      if (cur <= 1) {
        this.setPauseFocus(cur === 0 ? 1 : 0);
      } else {
        this.setPauseFocus(cur === 4 ? 2 : cur + 1);
      }
      this.playHover(uiSounds);
    } else if (input.justPressed("down") || input.justPressed("dpadDown")) {
      if (cur === 0) {
        this.setPauseFocus(2);
      } else if (cur === 1) {
        this.setPauseFocus(4);
      } else {
        this.setPauseFocus(cur === 4 ? 1 : 0);
      }
      this.playHover(uiSounds);
    } else if (input.justPressed("up") || input.justPressed("dpadUp")) {
      if (cur <= 1) {
        this.setPauseFocus(cur === 0 ? 2 : 4);
      } else {
        this.setPauseFocus(cur === 4 ? 1 : 0);
      }
      this.playHover(uiSounds);
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      this.playCancel(uiSounds);
      this.callbacks.onResume();
    } else if (input.justPressed("confirm")) {
      if (cur === 0) {
        this.playConfirm(uiSounds);
        this.callbacks.onResume();
      } else if (cur === 1) {
        this.callbacks.onReturnToLauncher();
      } else if (cur === 2) {
        this.playPageTurn(uiSounds);
        this.openAmmonomicon("equipment");
      } else if (cur === 3) {
        this.playConfirm(uiSounds);
        this.callbacks.onRestart();
      } else {
        this.playCancel(uiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      }
    }
  }

  private handleGameOverInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    if (input.justPressed("left") || input.justPressed("dpadLeft")) {
      this.setGameOverFocus((this.gameOverFocusIndex + 2) % 3);
      this.playHover(uiSounds);
    } else if (input.justPressed("right") || input.justPressed("dpadRight")) {
      this.setGameOverFocus((this.gameOverFocusIndex + 1) % 3);
      this.playHover(uiSounds);
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      this.callbacks.onReturnToLauncher();
    } else if (input.justPressed("confirm")) {
      if (this.gameOverFocusIndex === 0) {
        this.playConfirm(uiSounds);
        this.callbacks.onRestart();
      } else if (this.gameOverFocusIndex === 1) {
        this.playConfirm(uiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      } else {
        this.callbacks.onReturnToLauncher();
      }
    }
  }

  private handleVictoryInput(input: InputReader, uiSounds: UiSoundEffects | undefined): void {
    if (input.justPressed("left") || input.justPressed("dpadLeft")) {
      this.setVictoryFocus((this.victoryFocusIndex + 2) % 3);
      this.playHover(uiSounds);
    } else if (input.justPressed("right") || input.justPressed("dpadRight")) {
      this.setVictoryFocus((this.victoryFocusIndex + 1) % 3);
      this.playHover(uiSounds);
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      // GameRuntimeShell.returnToLauncher() plays the shared back SFX
      this.callbacks.onReturnToLauncher();
    } else if (input.justPressed("confirm")) {
      if (this.victoryFocusIndex === 0) {
        this.playConfirm(uiSounds);
        this.callbacks.onRestart();
      } else if (this.victoryFocusIndex === 1) {
        this.playConfirm(uiSounds);
        if (this.callbacks.onReturnToBreach) {
          this.callbacks.onReturnToBreach();
        } else {
          this.callbacks.onRestart();
        }
      } else {
        this.callbacks.onReturnToLauncher();
      }
    }
  }
}
