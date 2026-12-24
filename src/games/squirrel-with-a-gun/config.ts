export const GAME_ID = "squirrel-with-a-gun";
export const GAME_TITLE = "SQUIRREL WITH A GUN";

export const ARENA_HALF_SIZE = 42;
export const ARENA_PLAY_LIMIT = 40.8;

// Core movement & recoil-propulsion physics constants
export const GRAVITY = 22.0;
export const WALK_SPEED = 7.2;
export const ADS_WALK_SPEED = 4.1;
export const AIR_CONTROL_ACCEL = 14.0;
export const JUMP_VY = 8.4;
export const COYOTE_TIME_SEC = 0.12;
export const JUMP_BUFFER_SEC = 0.12;
export const DASH_SPEED = 13.0;
export const DASH_DURATION_SEC = 0.22;
export const DASH_COOLDOWN_SEC = 0.85;
export const UMBRELLA_BOUNCE_VY = 12.6;
export const MAX_VEL_Y = 16.5;
export const MIN_VEL_Y = -24.0;
export const MAX_VEL_XZ = 15.5;

// Player dimensions & combat constants
export const PLAYER_RADIUS = 0.28;
export const PLAYER_HEIGHT = 0.44;
export const PLAYER_MAX_HP = 5;
export const PLAYER_INVULN_SEC = 0.85;
export const ACORN_PICKUP_RADIUS = 1.15;
export const WEAPON_PICKUP_RADIUS = 1.45;
export const ACORNS_PER_HEAL = 15;

// Golden Reload Circles economy
export const MAX_RELOAD_CIRCLES = 4;
export const RELOAD_RECHARGE_PER_SEC = 0.55;
export const RELOAD_DURATION_SEC = 0.3;
export const EMPTY_AUTO_RELOAD_DELAY_SEC = 0.15;
export const ACORN_RELOAD_BONUS = 0.25;
export const TAKEDOWN_RELOAD_BONUS = 1.5;

// Bite, Disarm & Cinematic Slow-Mo Takedown constants
export const BITE_RANGE = 2.1;
export const BITE_DAMAGE = 25;
export const BITE_DURATION_SEC = 0.22;
export const BITE_COOLDOWN_SEC = 0.55;
export const BITE_DISARM_SEC = 3.0;

export const TAKEDOWN_STAGGERED_RANGE = 4.2;
export const TAKEDOWN_STEALTH_RANGE = 2.3;
export const TAKEDOWN_DURATION_SEC = 1.1;
export const TAKEDOWN_IMPACT_TIME_SEC = 0.62;
export const TAKEDOWN_SLOWMO_START_SEC = 0.15;
export const TAKEDOWN_SLOWMO_END_SEC = 0.85;
export const TAKEDOWN_TIME_SCALE = 0.22;
export const TAKEDOWN_BONUS_SCORE = 300;
export const TAKEDOWN_ACORN_SHOWER = 6;

// Agent AI constants
export const AGENT_RADIUS = 0.38;
export const AGENT_HEIGHT = 1.85;
export const AGENT_HEAD_MIN_Y = 1.42;
export const AGENT_HEARING_RADIUS = 18.0;
export const AGENT_VISION_RADIUS = 17.5;
export const AGENT_STAGGER_DURATION_SEC = 3.2;
export const AGENT_TELEGRAPH_DURATION_SEC = 0.55;
export const AGENT_ALERT_DURATION_SEC = 0.6;
export const AGENT_SHOT_SPEED = 24.0;
export const VAULT_AUTO_UNLOCK_ACORNS = 4;

// Camera & aiming constants
export const MIN_PITCH = -1.42;
export const MAX_PITCH = 1.12;
export const GAMEPAD_AIM_YAW_SPEED = 2.65;
export const GAMEPAD_AIM_PITCH_SPEED = 2.15;
export const MOUSE_LOOK_SENSITIVITY = 0.0028;

// Explosions & sandbox props
export const PROPANE_BLAST_RADIUS = 4.2;
export const PROPANE_BLAST_DAMAGE = 140;
export const ROCKET_SPEED = 28.0;
export const ROCKET_BLAST_RADIUS = 4.2;

// Multi-biome hazard, slide & Boss Tank tuning constants
export const WATER_BOUNCE_VY = 11.4;
export const WATER_BOUNCE_COOLDOWN_SEC = 0.35;
export const AGENT_VOID_KILL_Y = -6.0;
export const TANK_SHELL_SPEED = 21.0;
export const TANK_SHELL_BLAST_RADIUS = 3.6;
export const TANK_TELEGRAPH_SEC = 0.85;
export const TANK_FIRE_INTERVAL_SEC = 2.6;

export type WeaponId = "pistol" | "smg" | "shotgun" | "rocket";

export const WEAPON_ORDER: readonly WeaponId[] = ["pistol", "smg", "shotgun", "rocket"];

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly slot: 1 | 2 | 3 | 4;
  readonly name: string;
  readonly shortName: string;
  readonly automatic: boolean;
  readonly magSize: number;
  readonly fireIntervalSec: number;
  readonly damage: number;
  readonly headshotMultiplier: number;
  readonly pellets: number;
  readonly recoilImpulse: number;
  readonly airLiftScale: number;
  readonly hipSpread: number;
  readonly adsSpread: number;
  readonly range: number;
  readonly projectile: boolean;
  readonly splashRadius: number;
  readonly muzzleForward: number;
  readonly muzzleUp: number;
  readonly unlockHint: string;
}

export const WEAPON_SPECS: Readonly<Record<WeaponId, WeaponSpec>> = {
  pistol: {
    id: "pistol",
    slot: 1,
    name: "9mm Pistol",
    shortName: "PISTOL",
    automatic: false,
    magSize: 9,
    fireIntervalSec: 0.23,
    damage: 34,
    headshotMultiplier: 2.0,
    pellets: 1,
    recoilImpulse: 6.8,
    airLiftScale: 1.18,
    hipSpread: 0.024,
    adsSpread: 0.007,
    range: 48,
    projectile: false,
    splashRadius: 0,
    muzzleForward: 0.56,
    muzzleUp: 0.24,
    unlockHint: "Starter sidearm",
  },
  smg: {
    id: "smg",
    slot: 2,
    name: "Uzi SMG",
    shortName: "UZI SMG",
    automatic: true,
    magSize: 24,
    fireIntervalSec: 0.075,
    damage: 16,
    headshotMultiplier: 1.875,
    pellets: 1,
    recoilImpulse: 3.3,
    airLiftScale: 1.08,
    hipSpread: 0.055,
    adsSpread: 0.022,
    range: 42,
    projectile: false,
    splashRadius: 0,
    muzzleForward: 0.6,
    muzzleUp: 0.24,
    unlockHint: "Lime Ranch patio / SMG Operative",
  },
  shotgun: {
    id: "shotgun",
    slot: 3,
    name: "Double-Barrel",
    shortName: "SHOTGUN",
    automatic: false,
    magSize: 2,
    fireIntervalSec: 0.38,
    damage: 18,
    headshotMultiplier: 1.4,
    pellets: 6,
    recoilImpulse: 13.6,
    airLiftScale: 1.12,
    hipSpread: 0.095,
    adsSpread: 0.06,
    range: 28,
    projectile: false,
    splashRadius: 0,
    muzzleForward: 0.78,
    muzzleUp: 0.24,
    unlockHint: "Coral Cottage shed",
  },
  rocket: {
    id: "rocket",
    slot: 4,
    name: "Rocket Launcher",
    shortName: "ROCKET",
    automatic: false,
    magSize: 1,
    fireIntervalSec: 0.9,
    damage: 145,
    headshotMultiplier: 1.0,
    pellets: 1,
    recoilImpulse: 15.0,
    airLiftScale: 1.1,
    hipSpread: 0.015,
    adsSpread: 0.005,
    range: 64,
    projectile: true,
    splashRadius: ROCKET_BLAST_RADIUS,
    muzzleForward: 0.88,
    muzzleUp: 0.26,
    unlockHint: "Sky-Blue Colonial roof",
  },
};

export interface PlayerSpawnConfig {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

export const PLAYER_SPAWN: PlayerSpawnConfig = {
  x: 0,
  y: 0,
  z: -28,
  yaw: 0,
  pitch: -0.06,
};

type WorldSolidKind =
  | "house-wall"
  | "roof"
  | "porch"
  | "awning"
  | "chimney"
  | "shed"
  | "gazebo-deck"
  | "gazebo-step"
  | "gazebo-pillar"
  | "gazebo-roof"
  | "fence"
  | "hedge"
  | "bunker-wall"
  | "catwalk"
  | "hazard-trim"
  | "pool-deck"
  | "slide-tower"
  | "cabana"
  | "diving-board"
  | "sky-island"
  | "cloud-deck"
  | "hangar-wall"
  | "cover-block"
  | "flagpole";

export type BouncePadVisualKind = "umbrella" | "bounce-pad" | "pool-ring" | "cloud-pad";

export type GoldenAcornLockKind =
  "none" | "vault" | "target-group" | "slides-all" | "agent-group" | "boss-phase";

export interface WorldSolid {
  readonly id: string;
  readonly kind: WorldSolidKind;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly colorHex: string;
  readonly accentHex?: string;
}

/**
 * Single source of truth for all static neighborhood collision geometry.
 * Both `simulation.ts` (collision & raycast) and `worldRenderer.ts` (Babylon meshes)
 * build directly from `WORLD_SOLIDS` for exact collision parity.
 */
export const WORLD_SOLIDS: readonly WorldSolid[] = [
  // --- 1. Sunny Yellow Ranch (Southwest) ---
  {
    id: "yellow-house",
    kind: "house-wall",
    minX: -31,
    maxX: -19,
    minY: 0,
    maxY: 3.6,
    minZ: -15,
    maxZ: -5,
    colorHex: "#f5d34e",
    accentHex: "#f8fafc",
  },
  {
    id: "yellow-roof",
    kind: "roof",
    minX: -31.5,
    maxX: -18.5,
    minY: 3.6,
    maxY: 3.85,
    minZ: -15.5,
    maxZ: -4.5,
    colorHex: "#3d424d",
  },
  {
    id: "yellow-porch",
    kind: "porch",
    minX: -19,
    maxX: -16,
    minY: 0,
    maxY: 0.55,
    minZ: -12.5,
    maxZ: -7.5,
    colorHex: "#e8ecf1",
  },
  {
    id: "yellow-awning",
    kind: "awning",
    minX: -19.1,
    maxX: -15.8,
    minY: 2.25,
    maxY: 2.5,
    minZ: -12.8,
    maxZ: -7.2,
    colorHex: "#49505e",
  },

  // --- 2. Lime Green Ranch (Southeast) ---
  {
    id: "lime-house",
    kind: "house-wall",
    minX: 19,
    maxX: 31,
    minY: 0,
    maxY: 3.6,
    minZ: -13,
    maxZ: -3,
    colorHex: "#82c949",
    accentHex: "#f8fafc",
  },
  {
    id: "lime-roof",
    kind: "roof",
    minX: 18.5,
    maxX: 31.5,
    minY: 3.6,
    maxY: 3.85,
    minZ: -13.5,
    maxZ: -2.5,
    colorHex: "#383f4a",
  },
  {
    id: "lime-patio",
    kind: "porch",
    minX: 15.5,
    maxX: 19,
    minY: 0,
    maxY: 0.5,
    minZ: -11,
    maxZ: -5,
    colorHex: "#e6eaef",
  },
  {
    id: "lime-awning",
    kind: "awning",
    minX: 15.5,
    maxX: 19.1,
    minY: 2.25,
    maxY: 2.5,
    minZ: -11.2,
    maxZ: -4.8,
    colorHex: "#434b59",
  },

  // --- 3. Coral-Brick Cottage (Northwest) ---
  {
    id: "coral-house",
    kind: "house-wall",
    minX: -30,
    maxX: -18,
    minY: 0,
    maxY: 4.0,
    minZ: 17,
    maxZ: 27,
    colorHex: "#de6b53",
    accentHex: "#fdf4ed",
  },
  {
    id: "coral-roof",
    kind: "roof",
    minX: -30.5,
    maxX: -17.5,
    minY: 4.0,
    maxY: 4.25,
    minZ: 16.5,
    maxZ: 27.5,
    colorHex: "#3d3a42",
  },
  {
    id: "coral-shed",
    kind: "shed",
    minX: -18,
    maxX: -14.5,
    minY: 0,
    maxY: 2.55,
    minZ: 19,
    maxZ: 25,
    colorHex: "#c95b46",
    accentHex: "#46424c",
  },
  {
    id: "coral-chimney",
    kind: "chimney",
    minX: -22.6,
    maxX: -20.4,
    minY: 4.25,
    maxY: 6.6,
    minZ: 22.9,
    maxZ: 25.1,
    colorHex: "#9e4334",
    accentHex: "#cfd4dc",
  },

  // --- 4. Sky-Blue Colonial (Northeast, two-story) ---
  {
    id: "blue-house",
    kind: "house-wall",
    minX: 16,
    maxX: 28,
    minY: 0,
    maxY: 5.65,
    minZ: 19,
    maxZ: 29,
    colorHex: "#5ea5e6",
    accentHex: "#f8fafc",
  },
  {
    id: "blue-roof",
    kind: "roof",
    minX: 15.5,
    maxX: 28.5,
    minY: 5.65,
    maxY: 5.9,
    minZ: 18.5,
    maxZ: 29.5,
    colorHex: "#343c4a",
  },
  {
    id: "blue-porch",
    kind: "porch",
    minX: 17,
    maxX: 27,
    minY: 0,
    maxY: 0.55,
    minZ: 16.2,
    maxZ: 19,
    colorHex: "#edf1f5",
  },
  {
    id: "blue-balcony",
    kind: "awning",
    minX: 16.8,
    maxX: 27.2,
    minY: 2.75,
    maxY: 3.0,
    minZ: 16.0,
    maxZ: 19.1,
    colorHex: "#414b5c",
  },

  // --- 5. Central Cul-de-Sac Gazebo Vault ---
  {
    id: "gazebo-deck",
    kind: "gazebo-deck",
    minX: -4.2,
    maxX: 4.2,
    minY: 0,
    maxY: 1.0,
    minZ: -4.2,
    maxZ: 4.2,
    colorHex: "#d5dae1",
    accentHex: "#f5f7fa",
  },
  {
    id: "gazebo-step-south",
    kind: "gazebo-step",
    minX: -1.8,
    maxX: 1.8,
    minY: 0,
    maxY: 0.5,
    minZ: -5.3,
    maxZ: -4.2,
    colorHex: "#c8ced6",
  },
  {
    id: "gazebo-step-north",
    kind: "gazebo-step",
    minX: -1.8,
    maxX: 1.8,
    minY: 0,
    maxY: 0.5,
    minZ: 4.2,
    maxZ: 5.3,
    colorHex: "#c8ced6",
  },
  {
    id: "gazebo-step-west",
    kind: "gazebo-step",
    minX: -5.3,
    maxX: -4.2,
    minY: 0,
    maxY: 0.5,
    minZ: -1.8,
    maxZ: 1.8,
    colorHex: "#c8ced6",
  },
  {
    id: "gazebo-step-east",
    kind: "gazebo-step",
    minX: 4.2,
    maxX: 5.3,
    minY: 0,
    maxY: 0.5,
    minZ: -1.8,
    maxZ: 1.8,
    colorHex: "#c8ced6",
  },
  {
    id: "gazebo-pillar-sw",
    kind: "gazebo-pillar",
    minX: -3.85,
    maxX: -3.35,
    minY: 1.0,
    maxY: 3.9,
    minZ: -3.85,
    maxZ: -3.35,
    colorHex: "#f2f5f9",
  },
  {
    id: "gazebo-pillar-se",
    kind: "gazebo-pillar",
    minX: 3.35,
    maxX: 3.85,
    minY: 1.0,
    maxY: 3.9,
    minZ: -3.85,
    maxZ: -3.35,
    colorHex: "#f2f5f9",
  },
  {
    id: "gazebo-pillar-nw",
    kind: "gazebo-pillar",
    minX: -3.85,
    maxX: -3.35,
    minY: 1.0,
    maxY: 3.9,
    minZ: 3.35,
    maxZ: 3.85,
    colorHex: "#f2f5f9",
  },
  {
    id: "gazebo-pillar-ne",
    kind: "gazebo-pillar",
    minX: 3.35,
    maxX: 3.85,
    minY: 1.0,
    maxY: 3.9,
    minZ: 3.35,
    maxZ: 3.85,
    colorHex: "#f2f5f9",
  },
  {
    id: "gazebo-roof",
    kind: "gazebo-roof",
    minX: -4.6,
    maxX: 4.6,
    minY: 3.9,
    maxY: 4.2,
    minZ: -4.6,
    maxZ: 4.6,
    colorHex: "#36404f",
    accentHex: "#f0b429",
  },

  // --- 6. Crisp White Picket Fences ---
  {
    id: "fence-yellow-front-s",
    kind: "fence",
    minX: -14.75,
    maxX: -14.25,
    minY: 0,
    maxY: 1.15,
    minZ: -18.5,
    maxZ: -13.2,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-yellow-front-n",
    kind: "fence",
    minX: -14.75,
    maxX: -14.25,
    minY: 0,
    maxY: 1.15,
    minZ: -6.8,
    maxZ: -2.0,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-yellow-south",
    kind: "fence",
    minX: -33.0,
    maxX: -14.25,
    minY: 0,
    maxY: 1.15,
    minZ: -18.75,
    maxZ: -18.25,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-lime-front-s",
    kind: "fence",
    minX: 13.75,
    maxX: 14.25,
    minY: 0,
    maxY: 1.15,
    minZ: -17.5,
    maxZ: -11.5,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-lime-front-n",
    kind: "fence",
    minX: 13.75,
    maxX: 14.25,
    minY: 0,
    maxY: 1.15,
    minZ: -4.5,
    maxZ: 0.5,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-coral-south",
    kind: "fence",
    minX: -31.0,
    maxX: -18.5,
    minY: 0,
    maxY: 1.15,
    minZ: 12.75,
    maxZ: 13.25,
    colorHex: "#f3f5f8",
  },
  {
    id: "fence-blue-west",
    kind: "fence",
    minX: 11.75,
    maxX: 12.25,
    minY: 0,
    maxY: 1.15,
    minZ: 14.0,
    maxZ: 28.0,
    colorHex: "#f3f5f8",
  },

  // --- 7. Vivid Ornamental Hedges (Magenta-Crimson & Golden-Amber) ---
  {
    id: "hedge-yellow-magenta",
    kind: "hedge",
    minX: -13.6,
    maxX: -12.4,
    minY: 0,
    maxY: 0.95,
    minZ: -18.0,
    maxZ: -13.5,
    colorHex: "#c92d58",
  },
  {
    id: "hedge-lime-amber",
    kind: "hedge",
    minX: 12.4,
    maxX: 13.6,
    minY: 0,
    maxY: 0.95,
    minZ: -17.0,
    maxZ: -12.0,
    colorHex: "#df8c28",
  },
  {
    id: "hedge-coral-magenta",
    kind: "hedge",
    minX: -13.5,
    maxX: -12.3,
    minY: 0,
    maxY: 0.95,
    minZ: 17.5,
    maxZ: 23.0,
    colorHex: "#c92d58",
  },
  {
    id: "hedge-blue-amber",
    kind: "hedge",
    minX: 15.0,
    maxX: 22.0,
    minY: 0,
    maxY: 0.95,
    minZ: 13.4,
    maxZ: 14.6,
    colorHex: "#df8c28",
  },
  {
    id: "hedge-south-avenue-w",
    kind: "hedge",
    minX: -9.5,
    maxX: -8.3,
    minY: 0,
    maxY: 0.95,
    minZ: -33.0,
    maxZ: -21.0,
    colorHex: "#c92d58",
  },
  {
    id: "hedge-south-avenue-e",
    kind: "hedge",
    minX: 8.3,
    maxX: 9.5,
    minY: 0,
    maxY: 0.95,
    minZ: -33.0,
    maxZ: -21.0,
    colorHex: "#df8c28",
  },
];

export interface GoldenAcornSpawn {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vaultProtected: boolean;
  readonly lockKind?: GoldenAcornLockKind;
  readonly lockGroupId?: string;
  readonly lockPhase?: 1 | 2 | 3;
}

export const GOLDEN_ACORN_SPAWNS: readonly GoldenAcornSpawn[] = [
  {
    id: 0,
    name: "Picket Fence Heist",
    x: -14.5,
    y: 2.5,
    z: -16.0,
    vaultProtected: false,
  },
  {
    id: 1,
    name: "Yellow Roof Ridge",
    x: -25.0,
    y: 5.1,
    z: -10.0,
    vaultProtected: false,
  },
  {
    id: 2,
    name: "SMG Jetpack Sky-Arc",
    x: 11.5,
    y: 7.6,
    z: -4.5,
    vaultProtected: false,
  },
  {
    id: 3,
    name: "Chimney Shotgun Launch",
    x: -21.5,
    y: 8.2,
    z: 24.0,
    vaultProtected: false,
  },
  {
    id: 4,
    name: "Agency Rooftop Stash",
    x: 22.0,
    y: 7.4,
    z: 24.0,
    vaultProtected: false,
  },
  {
    id: 5,
    name: "The Agency Vault",
    x: 0.0,
    y: 5.5,
    z: 0.0,
    vaultProtected: true,
  },
];

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function buildParabolicArc(
  start: Vec3Tuple,
  end: Vec3Tuple,
  apexY: number,
  count: number,
): readonly Vec3Tuple[] {
  const points: Vec3Tuple[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const baseY = start.y + (end.y - start.y) * t;
    const archOffset = Math.max(0, apexY - (start.y + end.y) * 0.5) * 4 * t * (1 - t);
    points.push({
      x: Number((start.x + (end.x - start.x) * t).toFixed(2)),
      y: Number((baseY + archOffset).toFixed(2)),
      z: Number((start.z + (end.z - start.z) * t).toFixed(2)),
    });
  }
  return points;
}

/**
 * 42 floating brown acorns across 5 signature parabolic arcs & yard trails.
 */
export const BROWN_ACORN_SPAWNS: readonly Vec3Tuple[] = [
  // Arc 1: South Avenue -> Yellow Ranch picket fence (8)
  ...buildParabolicArc({ x: -1.5, y: 0.85, z: -24.5 }, { x: -13.0, y: 1.65, z: -16.5 }, 2.1, 8),
  // Arc 2: Yellow Roof -> Central Gazebo (8)
  ...buildParabolicArc({ x: -18.5, y: 4.5, z: -9.5 }, { x: -4.8, y: 4.9, z: -2.0 }, 6.8, 8),
  // Arc 3: Lime Roof -> Gazebo SMG Jetpack Sky-Arc (10, cresting near Golden Acorn #3)
  ...buildParabolicArc({ x: 19.5, y: 4.6, z: -7.5 }, { x: 4.2, y: 5.0, z: -1.5 }, 7.6, 10),
  // Arc 4: Coral Umbrella -> Chimney Shotgun Launch (8)
  ...buildParabolicArc({ x: -14.0, y: 3.1, z: 26.5 }, { x: -21.5, y: 7.4, z: 24.2 }, 8.0, 8),
  // Arc 5: Blue Colonial Roof -> Gazebo Vault (8)
  ...buildParabolicArc({ x: 16.5, y: 6.4, z: 20.0 }, { x: 4.5, y: 5.1, z: 4.5 }, 7.8, 8),
];

export interface WeaponPickupSpawn {
  readonly id: string;
  readonly weaponId: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const WEAPON_PICKUP_SPAWNS: readonly WeaponPickupSpawn[] = [
  { id: "pickup-smg", weaponId: "smg", x: 17.2, y: 0.5, z: -8.0 },
  { id: "pickup-shotgun", weaponId: "shotgun", x: -15.5, y: 0.0, z: 17.2 },
  { id: "pickup-rocket", weaponId: "rocket", x: 24.5, y: 5.9, z: 22.0 },
];

export type AgentArchetype = "patrol" | "smg-operative" | "boss";

export interface AgentSpawn {
  readonly id: number;
  readonly archetype: AgentArchetype;
  readonly name: string;
  readonly isBoss: boolean;
  readonly hp: number;
  readonly weaponId: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly patrolPoints: readonly { readonly x: number; readonly z: number }[];
  readonly groupId?: string;
}

export const AGENT_SPAWNS: readonly AgentSpawn[] = [
  {
    id: 0,
    archetype: "patrol",
    name: "Agent Miller",
    isBoss: false,
    hp: 100,
    weaponId: "pistol",
    x: -5.5,
    y: 0,
    z: -18.0,
    yaw: 1.5,
    patrolPoints: [
      { x: -5.5, z: -18.0 },
      { x: 4.5, z: -18.0 },
    ],
  },
  {
    id: 1,
    archetype: "patrol",
    name: "Agent Cole",
    isBoss: false,
    hp: 100,
    weaponId: "pistol",
    x: -11.5,
    y: 0,
    z: -2.0,
    yaw: 0.4,
    patrolPoints: [
      { x: -11.5, z: -2.0 },
      { x: -11.5, z: -10.5 },
    ],
  },
  {
    id: 2,
    archetype: "patrol",
    name: "Agent Shaw",
    isBoss: false,
    hp: 100,
    weaponId: "pistol",
    x: 10.5,
    y: 0,
    z: -15.0,
    yaw: -1.1,
    patrolPoints: [
      { x: 10.5, z: -15.0 },
      { x: 10.5, z: -4.0 },
    ],
  },
  {
    id: 3,
    archetype: "patrol",
    name: "Agent Pierce",
    isBoss: false,
    hp: 100,
    weaponId: "pistol",
    x: -11.0,
    y: 0,
    z: 14.5,
    yaw: 2.2,
    patrolPoints: [
      { x: -11.0, z: 14.5 },
      { x: -16.5, z: 14.5 },
    ],
  },
  {
    id: 4,
    archetype: "patrol",
    name: "Agent Brooks",
    isBoss: false,
    hp: 100,
    weaponId: "pistol",
    x: 2.0,
    y: 0,
    z: 19.5,
    yaw: 3.14,
    patrolPoints: [
      { x: 2.0, z: 19.5 },
      { x: -6.5, z: 19.5 },
    ],
  },
  {
    id: 5,
    archetype: "smg-operative",
    name: "SMG Operative",
    isBoss: false,
    hp: 130,
    weaponId: "smg",
    x: 14.8,
    y: 0,
    z: -6.5,
    yaw: -1.57,
    patrolPoints: [
      { x: 14.8, z: -6.5 },
      { x: 14.8, z: -11.0 },
    ],
  },
  {
    id: 6,
    archetype: "smg-operative",
    name: "Rooftop Operative",
    isBoss: false,
    hp: 130,
    weaponId: "smg",
    x: 20.0,
    y: 5.9,
    z: 25.5,
    yaw: -2.4,
    patrolPoints: [
      { x: 20.0, z: 25.5 },
      { x: 25.5, z: 25.5 },
    ],
  },
  {
    id: 7,
    archetype: "boss",
    name: "Agent Vance",
    isBoss: true,
    hp: 260,
    weaponId: "smg",
    x: 0.0,
    y: 1.0,
    z: -2.8,
    yaw: 3.14,
    patrolPoints: [
      { x: 0.0, z: -2.8 },
      { x: 2.4, z: 0.0 },
      { x: 0.0, z: 2.8 },
      { x: -2.4, z: 0.0 },
    ],
  },
];

export interface TrashBinSpawn {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const TRASH_BIN_SPAWNS: readonly TrashBinSpawn[] = [
  { id: 0, x: -13.4, y: 0, z: -12.0 },
  { id: 1, x: -15.6, y: 0, z: -17.0 },
  { id: 2, x: 12.8, y: 0, z: -10.5 },
  { id: 3, x: -14.2, y: 0, z: 16.2 },
  { id: 4, x: 13.4, y: 0, z: 16.0 },
  { id: 5, x: -6.5, y: 0, z: -23.0 },
];

export interface PropaneTankSpawn {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const PROPANE_TANK_SPAWNS: readonly PropaneTankSpawn[] = [
  { id: 0, x: -16.8, y: 0, z: -4.2 },
  { id: 1, x: 15.8, y: 0, z: -2.8 },
  { id: 2, x: -16.5, y: 0, z: 26.8 },
  { id: 3, x: 21.0, y: 5.9, z: 21.0 },
  { id: 4, x: 7.2, y: 0, z: -1.8 },
  { id: 5, x: -7.0, y: 0, z: 8.5 },
];

export interface UmbrellaSpawn {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly canopyY: number;
  readonly radius: number;
  readonly bounceVy?: number;
  readonly visualKind?: BouncePadVisualKind;
  readonly colorHex?: string;
}

export const UMBRELLA_SPAWNS: readonly UmbrellaSpawn[] = [
  { id: 0, x: 15.0, y: 0, z: -14.0, canopyY: 2.3, radius: 1.55 },
  { id: 1, x: -14.0, y: 0, z: 26.5, canopyY: 2.3, radius: 1.55 },
  { id: 2, x: 14.2, y: 0, z: 22.0, canopyY: 2.3, radius: 1.55 },
  { id: 3, x: -8.5, y: 0, z: 3.5, canopyY: 2.3, radius: 1.55 },
];

export interface OakTreeSpawn {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
}

export const OAK_TREE_SPAWNS: readonly OakTreeSpawn[] = [
  { x: -35.5, z: -25.0, scale: 1.1, yaw: 0.4 },
  { x: -35.5, z: 6.0, scale: 1.0, yaw: 1.8 },
  { x: -35.0, z: 33.5, scale: 1.15, yaw: 2.6 },
  { x: -8.0, z: 34.0, scale: 1.05, yaw: 0.9 },
  { x: 8.5, z: 34.5, scale: 1.1, yaw: 3.7 },
  { x: 35.0, z: 33.5, scale: 1.05, yaw: 4.5 },
  { x: 35.5, z: 7.5, scale: 1.0, yaw: 2.1 },
  { x: 35.5, z: -24.0, scale: 1.15, yaw: 5.1 },
  { x: -18.0, z: -34.0, scale: 0.95, yaw: 1.2 },
  { x: 18.0, z: -34.0, scale: 1.0, yaw: 4.0 },
];
