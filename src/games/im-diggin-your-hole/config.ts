export const GAME_ID = "im-diggin-your-hole";
export const GAME_TITLE = "I'm Diggin' Your Hole";

export const VOXEL_SIZE = 0.85;
export const GRID_X = 30;
export const GRID_Y = 42;
export const GRID_Z = 30;
export const SURFACE_Y_INDEX = 40.5;
export const CHUNK_SIZE_X = 10;
export const CHUNK_SIZE_Z = 10;
export const CHUNK_HEIGHT_CELLS = 6;

export const LAYER_UNDERGROUND = 0x1;
export const LAYER_SURFACE = 0x2;

export const DIG_HALF_EXTENT = 10.8;
export const PIT_CARVE_MARGIN = 0.15;
export const YARD_MIN_X = -18.8;
export const YARD_MAX_X = 12.6;
export const YARD_MIN_Z = -12.6;
export const YARD_MAX_Z = 12.6;
export const BEDROCK_DEPTH = 31.4;
export const VICTORY_VAULT_DEPTH = 29.6;

export const PLAYER_RADIUS = 0.38;
export const PLAYER_HEIGHT = 1.65;
export const PLAYER_EYE_HEIGHT = 1.42;
export const PLAYER_WALK_SPEED = 4.9;
export const PLAYER_AIR_CONTROL = 0.72;
export const PLAYER_JUMP_SPEED = 6.2;
export const PLAYER_GRAVITY = 17.5;
export const MAX_FALL_SPEED = 22;
export const MAX_FLIGHT_HEIGHT = 14.5;

export const PLAYER_SPAWN_X = -1.2;
export const PLAYER_SPAWN_Y = 0;
export const PLAYER_SPAWN_Z = -11.9;
export const PLAYER_SPAWN_YAW = 0;
export const PLAYER_SPAWN_PITCH = -0.14;

export const SHED_TERMINAL_POS = { x: -15.2, y: 0, z: 3.4 } as const;
export const CHARGER_PAD_POS = { x: -15.2, y: 0, z: -0.4 } as const;
export const SIGN_811_POS = { x: -15.6, y: 0, z: 8.0 } as const;
export const SHOP_INTERACT_RADIUS = 2.6;
export const CHARGER_PAD_RADIUS = 1.85;
export const CHARGER_RECHARGE_RATE = 52;

export const DYNAMITE_COST = 45;
export const DYNAMITE_MAX = 9;
export const DYNAMITE_FUSE_SECONDS = 1.15;
export const DYNAMITE_BLAST_RADIUS = 2.75;
export const DYNAMITE_THROW_SPEED = 8.2;

export const LAMP_COST = 20;
export const LAMP_MAX = 12;
export const HEADLAMP_COST = 200;
export const MAX_PLACED_LAMPS = 48;
export const INITIAL_LAMPS = 2;
export const INITIAL_DYNAMITE = 1;
export const MAX_ACTIVE_LAMP_LIGHTS = 4;

export const RESCUE_CASH_PENALTY_RATIO = 0.15;
export const WINCH_HOLD_SECONDS = 1.0;
export const LOOK_SENSITIVITY_STICK = 2.35;
export const LOOK_SENSITIVITY_MOUSE = 0.0026;
export const MAX_PITCH = 1.46;
export const MIN_PITCH = -1.46;

export interface RgbTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface StratumDef {
  readonly id: string;
  readonly name: string;
  readonly minDepth: number;
  readonly maxDepth: number;
  readonly hardness: number;
  readonly color: RgbTuple;
  readonly accentColor: RgbTuple;
  readonly energyMultiplier: number;
}

const STRATA: readonly [StratumDef, ...StratumDef[]] = [
  {
    id: "topsoil",
    name: "Backyard Topsoil",
    minDepth: 0,
    maxDepth: 5.5,
    hardness: 1,
    color: { r: 0.39, g: 0.25, b: 0.14 },
    accentColor: { r: 0.26, g: 0.56, b: 0.2 },
    energyMultiplier: 1.0,
  },
  {
    id: "clay",
    name: "Dense Clay",
    minDepth: 5.5,
    maxDepth: 12.0,
    hardness: 1,
    color: { r: 0.66, g: 0.34, b: 0.2 },
    accentColor: { r: 0.54, g: 0.27, b: 0.16 },
    energyMultiplier: 1.18,
  },
  {
    id: "limestone",
    name: "Gravel & Limestone",
    minDepth: 12.0,
    maxDepth: 19.0,
    hardness: 2,
    color: { r: 0.48, g: 0.51, b: 0.54 },
    accentColor: { r: 0.37, g: 0.4, b: 0.45 },
    energyMultiplier: 1.35,
  },
  {
    id: "basalt",
    name: "Utility Basalt",
    minDepth: 19.0,
    maxDepth: 26.0,
    hardness: 3,
    color: { r: 0.24, g: 0.26, b: 0.34 },
    accentColor: { r: 0.34, g: 0.38, b: 0.48 },
    energyMultiplier: 1.55,
  },
  {
    id: "deep-cavern",
    name: "Deep Cavern Slate",
    minDepth: 26.0,
    maxDepth: 34.0,
    hardness: 4,
    color: { r: 0.19, g: 0.14, b: 0.24 },
    accentColor: { r: 0.42, g: 0.22, b: 0.14 },
    energyMultiplier: 1.75,
  },
];

export function getStratumAtDepth(depth: number): StratumDef {
  const clamped = Math.max(0, depth);
  for (const stratum of STRATA) {
    if (clamped < stratum.maxDepth) {
      return stratum;
    }
  }
  return STRATA[STRATA.length - 1] ?? STRATA[0];
}

export interface ShovelTier {
  readonly tier: number;
  readonly name: string;
  readonly cost: number;
  readonly digRadius: number;
  readonly digReach: number;
  readonly cooldownSec: number;
  readonly maxHardness: number;
  readonly energyCost: number;
  readonly description: string;
}

export const SHOVEL_TIERS: readonly [ShovelTier, ...ShovelTier[]] = [
  {
    tier: 1,
    name: "Rusty Shovel",
    cost: 0,
    digRadius: 1.12,
    digReach: 3.7,
    cooldownSec: 0.34,
    maxHardness: 1,
    energyCost: 4.5,
    description: "Breaks Topsoil & Clay",
  },
  {
    tier: 2,
    name: "Steel Spade",
    cost: 90,
    digRadius: 1.42,
    digReach: 4.2,
    cooldownSec: 0.27,
    maxHardness: 2,
    energyCost: 4.0,
    description: "Breaks Limestone, wider scoop",
  },
  {
    tier: 3,
    name: "Pneumatic Drill",
    cost: 260,
    digRadius: 1.78,
    digReach: 4.7,
    cooldownSec: 0.21,
    maxHardness: 3,
    energyCost: 3.5,
    description: "Breaks Utility Basalt fast",
  },
  {
    tier: 4,
    name: "Plasma Bore",
    cost: 580,
    digRadius: 2.18,
    digReach: 5.3,
    cooldownSec: 0.16,
    maxHardness: 4,
    energyCost: 3.0,
    description: "Carves Deep Cavern Slate",
  },
];

export interface BatteryTier {
  readonly tier: number;
  readonly name: string;
  readonly cost: number;
  readonly capacity: number;
  readonly description: string;
}

export const BATTERY_TIERS: readonly [BatteryTier, ...BatteryTier[]] = [
  { tier: 1, name: "Lawnmower Cell", cost: 0, capacity: 100, description: "100 Energy" },
  { tier: 2, name: "Dual Lithium Pack", cost: 75, capacity: 170, description: "170 Energy" },
  { tier: 3, name: "Contractor Bank", cost: 190, capacity: 260, description: "260 Energy" },
  { tier: 4, name: "Suburban Reactor", cost: 420, capacity: 380, description: "380 Energy" },
];

export interface BackpackTier {
  readonly tier: number;
  readonly name: string;
  readonly cost: number;
  readonly capacity: number;
  readonly description: string;
}

export const BACKPACK_TIERS: readonly [BackpackTier, ...BackpackTier[]] = [
  { tier: 1, name: "Canvas Tote", cost: 0, capacity: 6, description: "Holds 6 items" },
  { tier: 2, name: "Tool Satchel", cost: 65, capacity: 10, description: "Holds 10 items" },
  { tier: 3, name: "Hauler Pack", cost: 170, capacity: 16, description: "Holds 16 items" },
  { tier: 4, name: "Bottomless Duffel", cost: 360, capacity: 24, description: "Holds 24 items" },
];

export interface JetpackTier {
  readonly tier: number;
  readonly name: string;
  readonly cost: number;
  readonly thrustAccel: number;
  readonly maxAscentSpeed: number;
  readonly energyPerSec: number;
  readonly description: string;
}

export const JETPACK_TIERS: readonly [JetpackTier, ...JetpackTier[]] = [
  {
    tier: 1,
    name: "Leaf-Blower Pack",
    cost: 0,
    thrustAccel: 24.5,
    maxAscentSpeed: 5.2,
    energyPerSec: 16,
    description: "Basic shaft lift",
  },
  {
    tier: 2,
    name: "Twin Blower Mk II",
    cost: 85,
    thrustAccel: 28.0,
    maxAscentSpeed: 7.0,
    energyPerSec: 12.5,
    description: "Stronger, smoother lift",
  },
  {
    tier: 3,
    name: "Propane Thruster",
    cost: 220,
    thrustAccel: 32.0,
    maxAscentSpeed: 9.2,
    energyPerSec: 10.0,
    description: "Fast vertical ascent",
  },
  {
    tier: 4,
    name: "Backyard Rocket",
    cost: 480,
    thrustAccel: 37.0,
    maxAscentSpeed: 12.0,
    energyPerSec: 7.5,
    description: "Blazing surface return",
  },
];

export type LootShape = "gem" | "nugget" | "artifact" | "junk" | "vault";

export interface LootDef {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly minDepth: number;
  readonly maxDepth: number;
  readonly color: RgbTuple;
  readonly shape: LootShape;
  readonly weight: number;
}

export const LOOT_CATALOG: readonly LootDef[] = [
  // Topsoil (1.2m - 5.5m)
  {
    id: "bottlecap",
    name: "Vintage Bottlecap",
    value: 10,
    minDepth: 1.1,
    maxDepth: 5.2,
    color: { r: 0.85, g: 0.35, b: 0.22 },
    shape: "junk",
    weight: 4,
  },
  {
    id: "sprinkler",
    name: "Lost Sprinkler Head",
    value: 18,
    minDepth: 1.3,
    maxDepth: 5.5,
    color: { r: 0.72, g: 0.76, b: 0.8 },
    shape: "junk",
    weight: 4,
  },
  {
    id: "copper-scrap",
    name: "Copper Ore",
    value: 26,
    minDepth: 1.6,
    maxDepth: 6.5,
    color: { r: 0.88, g: 0.52, b: 0.25 },
    shape: "nugget",
    weight: 5,
  },
  {
    id: "garden-gnome",
    name: "Buried Garden Gnome",
    value: 34,
    minDepth: 2.0,
    maxDepth: 6.2,
    color: { r: 0.92, g: 0.22, b: 0.26 },
    shape: "artifact",
    weight: 3,
  },
  {
    id: "quartz",
    name: "Quartz Crystal",
    value: 32,
    minDepth: 2.2,
    maxDepth: 8.5,
    color: { r: 0.88, g: 0.94, b: 1.0 },
    shape: "gem",
    weight: 4,
  },
  // Clay (5.5m - 12m)
  {
    id: "iron-ore",
    name: "Iron Chunk",
    value: 44,
    minDepth: 5.2,
    maxDepth: 12.5,
    color: { r: 0.65, g: 0.68, b: 0.75 },
    shape: "nugget",
    weight: 5,
  },
  {
    id: "silver-coin",
    name: "Silver Coin Stash",
    value: 62,
    minDepth: 6.0,
    maxDepth: 13.0,
    color: { r: 0.86, g: 0.9, b: 0.96 },
    shape: "artifact",
    weight: 4,
  },
  {
    id: "brick-phone",
    name: "1998 Brick Phone (94% Bat)",
    value: 74,
    minDepth: 6.5,
    maxDepth: 12.2,
    color: { r: 0.22, g: 0.36, b: 0.62 },
    shape: "junk",
    weight: 2,
  },
  {
    id: "hoa-sign",
    name: "HOA Fine Notice",
    value: 52,
    minDepth: 5.8,
    maxDepth: 11.5,
    color: { r: 0.96, g: 0.84, b: 0.24 },
    shape: "junk",
    weight: 2,
  },
  // Limestone (12m - 19m)
  {
    id: "gold-nugget",
    name: "Gold Nugget",
    value: 105,
    minDepth: 11.5,
    maxDepth: 20.0,
    color: { r: 0.98, g: 0.8, b: 0.18 },
    shape: "nugget",
    weight: 5,
  },
  {
    id: "fossil",
    name: "Ammonite Fossil",
    value: 125,
    minDepth: 12.2,
    maxDepth: 19.5,
    color: { r: 0.84, g: 0.77, b: 0.62 },
    shape: "artifact",
    weight: 4,
  },
  {
    id: "emerald",
    name: "Emerald Shard",
    value: 150,
    minDepth: 13.0,
    maxDepth: 21.0,
    color: { r: 0.16, g: 0.88, b: 0.42 },
    shape: "gem",
    weight: 4,
  },
  {
    id: "bowling-ball",
    name: "1974 Bowling Ball",
    value: 95,
    minDepth: 12.5,
    maxDepth: 18.5,
    color: { r: 0.62, g: 0.18, b: 0.76 },
    shape: "junk",
    weight: 2,
  },
  // Basalt (19m - 26m)
  {
    id: "ruby",
    name: "Ruby Cluster",
    value: 210,
    minDepth: 18.8,
    maxDepth: 26.8,
    color: { r: 0.95, g: 0.16, b: 0.34 },
    shape: "gem",
    weight: 5,
  },
  {
    id: "sapphire",
    name: "Sapphire Geode",
    value: 245,
    minDepth: 19.5,
    maxDepth: 27.5,
    color: { r: 0.22, g: 0.56, b: 0.98 },
    shape: "gem",
    weight: 4,
  },
  {
    id: "time-capsule",
    name: "1986 Time Capsule",
    value: 280,
    minDepth: 20.0,
    maxDepth: 26.0,
    color: { r: 0.9, g: 0.62, b: 0.18 },
    shape: "artifact",
    weight: 3,
  },
  // Deep Cavern (26m - 30.5m)
  {
    id: "diamond",
    name: "Diamond Core",
    value: 390,
    minDepth: 25.5,
    maxDepth: 30.5,
    color: { r: 0.68, g: 0.96, b: 1.0 },
    shape: "gem",
    weight: 5,
  },
  {
    id: "meteorite",
    name: "Meteorite Fragment",
    value: 460,
    minDepth: 26.2,
    maxDepth: 30.5,
    color: { r: 0.96, g: 0.48, b: 0.16 },
    shape: "artifact",
    weight: 3,
  },
  {
    id: "golden-flamingo",
    name: "Solid Gold Flamingo",
    value: 540,
    minDepth: 27.0,
    maxDepth: 30.2,
    color: { r: 1.0, g: 0.84, b: 0.25 },
    shape: "artifact",
    weight: 2,
  },
];

export interface UtilityPipeDef {
  readonly id: string;
  readonly label: string;
  readonly toastMessage: string;
  readonly depth: number;
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly axis: "x" | "z";
  readonly color: RgbTuple;
}

export const UTILITY_PIPE_SPECS: readonly UtilityPipeDef[] = [
  {
    id: "fiber-line",
    label: "Fiber Optic Conduit",
    toastMessage: "NICKED DAVE'S FIBER LINE! Pretend nothing happened.",
    depth: 7.4,
    offsetX: 1.6,
    offsetZ: -1.1,
    axis: "x",
    color: { r: 0.96, g: 0.46, b: 0.12 },
  },
  {
    id: "water-main",
    label: "Sprinkler Main",
    toastMessage: "GRAZED THE WATER MAIN! HOA drone dispatched.",
    depth: 15.2,
    offsetX: -1.8,
    offsetZ: 1.5,
    axis: "z",
    color: { r: 0.18, g: 0.62, b: 0.95 },
  },
  {
    id: "mystery-cable",
    label: "Unmarked 811 Trunk",
    toastMessage: "SPARKED AN UNMARKED TRUNK LINE! Seriously, call 811.",
    depth: 23.0,
    offsetX: 0.8,
    offsetZ: 0.9,
    axis: "x",
    color: { r: 0.98, g: 0.82, b: 0.16 },
  },
];
