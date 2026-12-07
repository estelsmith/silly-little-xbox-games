export const HIGHWAY_WIDTH = 1280;
export const HIGHWAY_HEIGHT = 720;

export const ROAD_LEFT_X = 330;
export const ROAD_RIGHT_X = 950;
export const ROAD_WIDTH = ROAD_RIGHT_X - ROAD_LEFT_X;
export const LANE_COUNT = 4;
export const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT;
export const LANE_CENTERS: readonly number[] = Array.from(
  { length: LANE_COUNT },
  (_, index) => ROAD_LEFT_X + LANE_WIDTH * (index + 0.5),
);

export function getLaneCenter(index: number): number {
  const clamped = Math.max(0, Math.min(LANE_COUNT - 1, Math.floor(index)));
  return ROAD_LEFT_X + LANE_WIDTH * (clamped + 0.5);
}

export const SHOULDER_WIDTH = 44;
export const GUARDRAIL_LEFT_X = ROAD_LEFT_X - SHOULDER_WIDTH;
export const GUARDRAIL_RIGHT_X = ROAD_RIGHT_X + SHOULDER_WIDTH;
export const PLAYER_MIN_X = GUARDRAIL_LEFT_X + 18;
export const PLAYER_MAX_X = GUARDRAIL_RIGHT_X - 18;

export const PLAYER_BASE_Y = 540;
export const PLAYER_FAST_Y = 486;
export const PLAYER_BRAKE_Y = 582;

export const MIN_SPEED_MPH = 48;
export const CRUISE_SPEED_MPH = 102;
export const MAX_SPEED_MPH = 198;
export const ACCEL_MPH_PER_SEC = 148;
export const BRAKE_MPH_PER_SEC = 195;
export const COAST_DECEL_MPH_PER_SEC = 46;
export const SPEED_MPH_TO_PX_PER_SEC = 4.9;
export const METERS_PER_PIXEL = 0.055;

export const PLAYER_STEER_MAX_VEL = 490;
export const PLAYER_LATERAL_ACCEL = 2900;
export const PLAYER_LATERAL_FRICTION = 9.0;
export const PLAYER_MAX_HP = 100;
export const PLAYER_WIDTH = 42;
export const PLAYER_HEIGHT = 78;
export const PLAYER_MASS = 1.3;
export const PLAYER_INVULN_SEC = 0.9;
export const PLAYER_SPIN_DURATION_SEC = 0.65;

export const CIVILIAN_HP = 30;
export const CIVILIAN_MASS = 0.9;
export const ROAD_LORD_INITIAL_FIRE_DELAY_SEC = 1.2;
export const SKID_MARK_INTERVAL_SEC = 0.045;
export const MAX_VFX_POOL_SIZE = 48;
export const MAX_FLOATING_TEXT_POOL_SIZE = 24;

export const MG_FIRE_COOLDOWN_SEC = 0.105;
export const MG_BULLET_SPEED = 1200;
export const MG_BULLET_DAMAGE = 15;
export const MG_BULLET_LIFETIME_SEC = 0.72;

export const ROCKET_SPEED = 960;
export const ROCKET_DAMAGE = 145;
export const ROCKET_BLAST_RADIUS = 120;
export const ROCKET_LIFETIME_SEC = 1.05;

export const ENEMY_SHOT_SPEED = 420;
export const ENEMY_SHOT_DAMAGE = 14;
export const ENEMY_SHOT_LIFETIME_SEC = 1.8;

export const CIVILIAN_PENALTY_SCORE = 250;
export const RAM_OFFROAD_BONUS = 350;
export const GADGET_TAKEDOWN_BONUS = 300;
export const COMBO_DECAY_SEC = 5.2;

export const VAN_WIDTH = 66;
export const VAN_HEIGHT = 176;
export const VAN_CRUISE_SPEED_MPH = 94;
export const VAN_FIRST_SPAWN_METERS = 480;
export const VAN_INTERVAL_METERS = 920;
export const VAN_ANNOUNCEMENT_SEC = 2.6;
export const VAN_DOCK_DURATION_SEC = 0.55;
export const VAN_REPAIR_HP = 35;
export const VAN_DOCK_SCORE = 200;
export const VAN_LIFETIME_SEC = 22;

export const SECTOR_DISTANCE_METERS = 1200;
export const MAX_PARTICLES = 180;
export const MAX_SKID_MARKS = 80;

export type GadgetKind = "none" | "smoke_screen" | "oil_slick" | "roof_rockets";
export type ActiveGadgetKind = Exclude<GadgetKind, "none">;

export interface GadgetSpec {
  readonly id: ActiveGadgetKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly maxAmmo: number;
  readonly cooldownSec: number;
  readonly accentHex: string;
  readonly description: string;
}

export const GADGET_SPECS: Readonly<Record<ActiveGadgetKind, GadgetSpec>> = {
  smoke_screen: {
    id: "smoke_screen",
    label: "SMOKE SCREEN",
    shortLabel: "SMOKE",
    maxAmmo: 6,
    cooldownSec: 0.52,
    accentHex: "#cbd5e1",
    description: "Billowing rear smoke blinds & spins out pursuers.",
  },
  oil_slick: {
    id: "oil_slick",
    label: "OIL SLICK",
    shortLabel: "OIL",
    maxAmmo: 6,
    cooldownSec: 0.48,
    accentHex: "#c084fc",
    description: "Slick rear oil sends trailing enemies off the road.",
  },
  roof_rockets: {
    id: "roof_rockets",
    label: "ROOF ROCKETS",
    shortLabel: "ROCKETS",
    maxAmmo: 5,
    cooldownSec: 0.42,
    accentHex: "#fb923c",
    description: "Twin forward explosive rockets obliterate armored targets.",
  },
};

export const GADGET_CYCLE: readonly ActiveGadgetKind[] = [
  "smoke_screen",
  "oil_slick",
  "roof_rockets",
];

export type EnemyArchetype = "switcher" | "enforcer" | "tire_slasher" | "road_lord";
export type CivilianArchetype = "sedan_blue" | "hatch_yellow" | "coupe_mint" | "van_cream";

export interface EnemySpec {
  readonly archetype: EnemyArchetype;
  readonly label: string;
  readonly hp: number;
  readonly score: number;
  readonly width: number;
  readonly height: number;
  readonly mass: number;
  readonly mgDamageScale: number;
  readonly cruiseOffsetMph: number;
  readonly maxSpeedMph: number;
  readonly accelMphPerSec: number;
  readonly steerSpeed: number;
  readonly minSector: number;
}

export const ENEMY_SPECS: Readonly<Record<EnemyArchetype, EnemySpec>> = {
  switcher: {
    archetype: "switcher",
    label: "SWITCHER",
    hp: 42,
    score: 250,
    width: 42,
    height: 76,
    mass: 1.0,
    mgDamageScale: 1.0,
    cruiseOffsetMph: 8,
    maxSpeedMph: 158,
    accelMphPerSec: 68,
    steerSpeed: 235,
    minSector: 1,
  },
  enforcer: {
    archetype: "enforcer",
    label: "ENFORCER",
    hp: 112,
    score: 450,
    width: 48,
    height: 86,
    mass: 1.7,
    mgDamageScale: 0.35,
    cruiseOffsetMph: -4,
    maxSpeedMph: 142,
    accelMphPerSec: 46,
    steerSpeed: 165,
    minSector: 1,
  },
  tire_slasher: {
    archetype: "tire_slasher",
    label: "SLASHER",
    hp: 58,
    score: 350,
    width: 46,
    height: 78,
    mass: 1.18,
    mgDamageScale: 0.85,
    cruiseOffsetMph: 14,
    maxSpeedMph: 166,
    accelMphPerSec: 74,
    steerSpeed: 285,
    minSector: 2,
  },
  road_lord: {
    archetype: "road_lord",
    label: "ROAD LORD",
    hp: 140,
    score: 650,
    width: 56,
    height: 104,
    mass: 2.1,
    mgDamageScale: 0.45,
    cruiseOffsetMph: -6,
    maxSpeedMph: 138,
    accelMphPerSec: 42,
    steerSpeed: 130,
    minSector: 3,
  },
};

export const ALL_ENEMY_ARCHETYPES: readonly EnemyArchetype[] = [
  "switcher",
  "enforcer",
  "tire_slasher",
  "road_lord",
];

export interface CivilianSpec {
  readonly archetype: CivilianArchetype;
  readonly width: number;
  readonly height: number;
  readonly speedMph: number;
}

export const CIVILIAN_SPECS: Readonly<Record<CivilianArchetype, CivilianSpec>> = {
  sedan_blue: { archetype: "sedan_blue", width: 40, height: 72, speedMph: 74 },
  hatch_yellow: { archetype: "hatch_yellow", width: 38, height: 64, speedMph: 78 },
  coupe_mint: { archetype: "coupe_mint", width: 40, height: 70, speedMph: 84 },
  van_cream: { archetype: "van_cream", width: 46, height: 86, speedMph: 66 },
};

export const ALL_CIVILIAN_ARCHETYPES: readonly CivilianArchetype[] = [
  "sedan_blue",
  "hatch_yellow",
  "coupe_mint",
  "van_cream",
];

export interface HighwaySectorTheme {
  readonly sector: number;
  readonly name: string;
  readonly oceanDeepHex: string;
  readonly oceanMidHex: string;
  readonly sandHex: string;
  readonly cliffHex: string;
  readonly roadHex: string;
  readonly shoulderHex: string;
  readonly accentHex: string;
}

const HIGHWAY_SECTORS: readonly [HighwaySectorTheme, ...HighwaySectorTheme[]] = [
  {
    sector: 1,
    name: "SUNSET COAST",
    oceanDeepHex: "#0b4f78",
    oceanMidHex: "#0e7490",
    sandHex: "#d9b37c",
    cliffHex: "#2d4a36",
    roadHex: "#272c38",
    shoulderHex: "#363c4a",
    accentHex: "#38bdf8",
  },
  {
    sector: 2,
    name: "CLIFFSIDE PASS",
    oceanDeepHex: "#0d3b66",
    oceanMidHex: "#155e75",
    sandHex: "#c99a6b",
    cliffHex: "#513b2c",
    roadHex: "#252936",
    shoulderHex: "#353946",
    accentHex: "#f59e0b",
  },
  {
    sector: 3,
    name: "TWILIGHT CAUSEWAY",
    oceanDeepHex: "#132247",
    oceanMidHex: "#1e3a6d",
    sandHex: "#9e7e67",
    cliffHex: "#2a2b44",
    roadHex: "#1f2330",
    shoulderHex: "#2d3242",
    accentHex: "#c084fc",
  },
  {
    sector: 4,
    name: "REDLINE OVERPASS",
    oceanDeepHex: "#0b132b",
    oceanMidHex: "#1c2541",
    sandHex: "#6f5e5c",
    cliffHex: "#331e2c",
    roadHex: "#1b1e29",
    shoulderHex: "#292d3d",
    accentHex: "#fb7185",
  },
];

export function getSectorTheme(sector: number): HighwaySectorTheme {
  const index = Math.max(0, sector - 1) % HIGHWAY_SECTORS.length;
  return HIGHWAY_SECTORS[index] ?? HIGHWAY_SECTORS[0];
}
