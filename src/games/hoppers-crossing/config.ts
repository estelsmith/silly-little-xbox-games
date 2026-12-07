export const CROSSING_WIDTH = 1280;
export const CROSSING_HEIGHT = 720;

// 15 columns x 13 rows centered inside 1280x720 with spacious 265px left/right HUD sidebars
export const GRID_COLS = 15;
export const GRID_ROWS = 13;
export const TILE_WIDTH = 50;
export const TILE_HEIGHT = 52;

export const BOARD_WIDTH = GRID_COLS * TILE_WIDTH; // 750
export const BOARD_HEIGHT = GRID_ROWS * TILE_HEIGHT; // 676
export const BOARD_LEFT_X = Math.floor((CROSSING_WIDTH - BOARD_WIDTH) / 2); // 265
export const BOARD_RIGHT_X = BOARD_LEFT_X + BOARD_WIDTH; // 1015
export const BOARD_TOP_Y = Math.floor((CROSSING_HEIGHT - BOARD_HEIGHT) / 2); // 22
export const BOARD_BOTTOM_Y = BOARD_TOP_Y + BOARD_HEIGHT; // 698

// Row indices (0 = top Goal Zone, 12 = bottom Start Bank)
export const ROW_HOME_BAYS = 0;
export const ROW_RIVER_TOP = 1;
export const ROW_RIVER_BOTTOM = 5;
export const ROW_MEDIAN = 6;
export const ROW_HIGHWAY_TOP = 7;
export const ROW_HIGHWAY_BOTTOM = 11;
export const ROW_START = 12;

export const START_COL = 7;
const HOME_BAY_COLS: readonly number[] = [1, 4, 7, 10, 13];
export const HOME_BAY_COUNT = HOME_BAY_COLS.length;
export const BAY_OPENING_HALF_WIDTH = 30;

// Gameplay timing & physics
export const MAX_FRAME_DT_SEC = 0.05;
export const HOP_DURATION_SEC = 0.11;
export const HOP_MIDPOINT_SEC = HOP_DURATION_SEC * 0.5;
export const DEATH_FREEZE_SEC = 0.85;
export const LEVEL_CLEAR_FREEZE_SEC = 1.65;
export const BASE_ROUND_TIME_SEC = 30;
const MIN_ROUND_TIME_SEC = 22;
export const LOW_TIME_THRESHOLD_SEC = 8;
export const CRITICAL_TIME_THRESHOLD_SEC = 5;

// Lane motion, diving turtle & predator timings
export const TURTLE_DIVE_SURFACE_RATIO = 0.56;
export const TURTLE_DIVE_WARNING_RATIO = 0.74;
export const TURTLE_DIVE_SUBMERGED_RATIO = 0.92;
export const CROC_JAW_CYCLE_SEC = 3.2;
export const CROC_JAW_OPEN_START_SEC = 1.8;
export const CROC_JAW_OPEN_END_SEC = 2.75;
export const WATER_SCROLL_SPEED_PX = 36;
export const WATER_SCROLL_CYCLE_PX = 240;

export const STARTING_LIVES = 3;
export const MAX_LIVES = 5;
export const EXTRA_LIFE_SCORE = 10_000;

// Classic arcade scoring
export const SCORE_FORWARD_STEP = 10;
export const SCORE_HOME_BAY = 50;
export const SCORE_TIME_PER_SEC = 10;
export const SCORE_BONUS_FLY = 200;
export const SCORE_LADY_FROG = 200;
export const SCORE_LEVEL_CLEAR = 1_000;

// Frog collision & board safety tolerances
export const FROG_HITBOX_HALF_W = 14;
export const RIVER_PLATFORM_GRACE_PX = 10;
export const BOARD_EDGE_MARGIN_PX = 12;
export const LADY_FROG_PICKUP_HALF_W = 28;
export const FLOATING_TEXT_SPEED_Y = -44;

// Bonus timers
export const FLY_SPAWN_MIN_SEC = 4.5;
export const FLY_SPAWN_MAX_SEC = 8.0;
export const FLY_DURATION_SEC = 6.5;
export const BAY_CROC_DURATION_SEC = 4.8;
export const LADY_FROG_RESPAWN_SEC = 7.5;

// Particle & VFX caps
export const MAX_PARTICLES = 160;
export const MAX_RIPPLES = 36;
export const MAX_FLOATING_TEXTS = 16;

export type FacingDirection = "up" | "down" | "left" | "right";
export type BayState = "empty" | "filled" | "fly" | "croc";
export type DeathReason = "vehicle" | "water" | "edge" | "bay_wall" | "predator" | "timeout";

export type VehicleKind = "compact" | "bulldozer" | "sedan" | "racecar" | "semi";
export type PlatformKind =
  "log_short" | "log_medium" | "log_long" | "turtles_2" | "turtles_3" | "croc";

export interface HighwayLaneSpec {
  readonly row: number;
  readonly direction: -1 | 1;
  readonly vehicleKind: VehicleKind;
  readonly width: number;
  readonly height: number;
  readonly baseSpeedPx: number;
  readonly baseCount: number;
}

export interface RiverLaneSpec {
  readonly row: number;
  readonly direction: -1 | 1;
  readonly platformKind: PlatformKind;
  readonly width: number;
  readonly height: number;
  readonly baseSpeedPx: number;
  readonly count: number;
  readonly baseDivingCount: number;
}

export const HIGHWAY_LANES: readonly HighwayLaneSpec[] = [
  {
    row: 7,
    direction: -1,
    vehicleKind: "semi",
    width: 112,
    height: 36,
    baseSpeedPx: 92,
    baseCount: 3,
  },
  {
    row: 8,
    direction: 1,
    vehicleKind: "racecar",
    width: 58,
    height: 32,
    baseSpeedPx: 192,
    baseCount: 2,
  },
  {
    row: 9,
    direction: -1,
    vehicleKind: "sedan",
    width: 56,
    height: 32,
    baseSpeedPx: 118,
    baseCount: 3,
  },
  {
    row: 10,
    direction: 1,
    vehicleKind: "bulldozer",
    width: 62,
    height: 34,
    baseSpeedPx: 78,
    baseCount: 3,
  },
  {
    row: 11,
    direction: -1,
    vehicleKind: "compact",
    width: 50,
    height: 32,
    baseSpeedPx: 104,
    baseCount: 3,
  },
];

export const RIVER_LANES: readonly RiverLaneSpec[] = [
  {
    row: 1,
    direction: 1,
    platformKind: "log_medium",
    width: 176,
    height: 36,
    baseSpeedPx: 94,
    count: 3,
    baseDivingCount: 0,
  },
  {
    row: 2,
    direction: -1,
    platformKind: "turtles_2",
    width: 96,
    height: 34,
    baseSpeedPx: 108,
    count: 4,
    baseDivingCount: 1,
  },
  {
    row: 3,
    direction: 1,
    platformKind: "log_long",
    width: 228,
    height: 36,
    baseSpeedPx: 112,
    count: 2,
    baseDivingCount: 0,
  },
  {
    row: 4,
    direction: 1,
    platformKind: "log_short",
    width: 132,
    height: 36,
    baseSpeedPx: 74,
    count: 3,
    baseDivingCount: 0,
  },
  {
    row: 5,
    direction: -1,
    platformKind: "turtles_3",
    width: 142,
    height: 34,
    baseSpeedPx: 86,
    count: 3,
    baseDivingCount: 1,
  },
];

export interface CrossingBiomeTheme {
  readonly level: number;
  readonly name: string;
  readonly waterDeepHex: string;
  readonly waterMidHex: string;
  readonly waterShimmerHex: string;
  readonly grassDarkHex: string;
  readonly grassMidHex: string;
  readonly hedgeHex: string;
  readonly medianHex: string;
  readonly roadHex: string;
  readonly accentHex: string;
}

const CROSSING_THEMES: readonly [CrossingBiomeTheme, ...CrossingBiomeTheme[]] = [
  {
    level: 1,
    name: "SUNLIT MARSH",
    waterDeepHex: "#0b4f82",
    waterMidHex: "#0e6ba8",
    waterShimmerHex: "#38bdf8",
    grassDarkHex: "#16532e",
    grassMidHex: "#1f7a3f",
    hedgeHex: "#14532d",
    medianHex: "#3b2f4a",
    roadHex: "#1e2433",
    accentHex: "#4ade80",
  },
  {
    level: 2,
    name: "GOLDEN BAYOU",
    waterDeepHex: "#0d4a66",
    waterMidHex: "#116982",
    waterShimmerHex: "#5eead4",
    grassDarkHex: "#3b521c",
    grassMidHex: "#4d6e24",
    hedgeHex: "#2d4016",
    medianHex: "#4c3526",
    roadHex: "#232533",
    accentHex: "#facc15",
  },
  {
    level: 3,
    name: "TWILIGHT CROSSING",
    waterDeepHex: "#172b5e",
    waterMidHex: "#1e3a7a",
    waterShimmerHex: "#60a5fa",
    grassDarkHex: "#1b3b3d",
    grassMidHex: "#225254",
    hedgeHex: "#142f33",
    medianHex: "#3a284f",
    roadHex: "#1b1f2e",
    accentHex: "#c084fc",
  },
  {
    level: 4,
    name: "NEON WETLANDS",
    waterDeepHex: "#111c44",
    waterMidHex: "#1a2d66",
    waterShimmerHex: "#22d3ee",
    grassDarkHex: "#173d2c",
    grassMidHex: "#1b593c",
    hedgeHex: "#0f2c22",
    medianHex: "#40233a",
    roadHex: "#171a26",
    accentHex: "#fb7185",
  },
];

export function getBiomeTheme(level: number): CrossingBiomeTheme {
  const idx = Math.max(0, Math.floor(level) - 1) % CROSSING_THEMES.length;
  return CROSSING_THEMES[idx] ?? CROSSING_THEMES[0];
}

export function getColCenterX(col: number): number {
  return BOARD_LEFT_X + (col + 0.5) * TILE_WIDTH;
}

export function getRowCenterY(row: number): number {
  return BOARD_TOP_Y + (row + 0.5) * TILE_HEIGHT;
}

export function getNearestCol(x: number): number {
  const raw = Math.floor((x - BOARD_LEFT_X) / TILE_WIDTH);
  return Math.max(0, Math.min(GRID_COLS - 1, raw));
}

export function getHomeBayCenterX(bayIndex: number): number {
  const col = HOME_BAY_COLS[bayIndex] ?? HOME_BAY_COLS[0] ?? 1;
  return getColCenterX(col);
}

export function isRiverRow(row: number): boolean {
  return row >= ROW_RIVER_TOP && row <= ROW_RIVER_BOTTOM;
}

export function isHighwayRow(row: number): boolean {
  return row >= ROW_HIGHWAY_TOP && row <= ROW_HIGHWAY_BOTTOM;
}

export function getLevelSpeedMultiplier(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.min(2.1, 1 + (lv - 1) * 0.14);
}

export function getRiverSpeedMultiplier(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.min(1.75, 1 + (lv - 1) * 0.1);
}

export function getLogLengthScale(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  // Gently tighten logs on higher levels while keeping every jump fair
  return Math.max(0.76, 1 - (lv - 1) * 0.06);
}

export function getDivingGroupCount(
  baseDivingCount: number,
  totalCount: number,
  level: number,
): number {
  if (baseDivingCount <= 0) {
    return 0;
  }
  const lv = Math.max(1, Math.floor(level));
  const extra = Math.floor((lv - 1) / 2);
  // Always keep at least one non-diving turtle group in a lane so there's never an impossible stall
  return Math.min(Math.max(1, totalCount - 1), baseDivingCount + extra);
}

export function getRoundTimeLimitSec(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.max(MIN_ROUND_TIME_SEC, BASE_ROUND_TIME_SEC - Math.floor((lv - 1) / 2) * 2);
}

export function hasRiverPredators(level: number): boolean {
  return Math.floor(level) >= 2;
}
