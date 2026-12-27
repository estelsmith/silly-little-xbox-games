import type { ArenaObstacle, BrazierPlacement, WaveSpawnEntry } from "./types.ts";

// Identity & Persistence
export const GAME_ID = "hellbreaker";
export const GAME_TITLE = "HELLBREAKER";
export const STORAGE_KEY = "silly-xbox-games:hellbreaker:records:v1";

// Sentinel Courtyard Arena
export const ARENA_HALF_SIZE = 24;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_EYE_HEIGHT = 1.75;

export const ARENA_OBSTACLES: readonly ArenaObstacle[] = [
  // 4 symmetric gothic stone pillars leaving wide central strafe lanes
  { id: "pillar-nw", kind: "pillar", x: -9.5, z: -9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-ne", kind: "pillar", x: 9.5, z: -9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-sw", kind: "pillar", x: -9.5, z: 9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-se", kind: "pillar", x: 9.5, z: 9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  // 4 low perimeter stone barricades
  { id: "barricade-n", kind: "barricade", x: 0, z: -17.5, halfW: 3.2, halfD: 0.9, height: 1.45 },
  { id: "barricade-s", kind: "barricade", x: 0, z: 17.5, halfW: 3.2, halfD: 0.9, height: 1.45 },
  { id: "barricade-w", kind: "barricade", x: -17.5, z: 0, halfW: 0.9, halfD: 3.2, height: 1.45 },
  { id: "barricade-e", kind: "barricade", x: 17.5, z: 0, halfW: 0.9, halfD: 3.2, height: 1.45 },
];

export const BRAZIER_PLACEMENTS: readonly BrazierPlacement[] = [
  { x: -12.2, z: -12.2, height: 2.2 },
  { x: 12.2, z: -12.2, height: 2.2 },
  { x: -12.2, z: 12.2, height: 2.2 },
  { x: 12.2, z: 12.2, height: 2.2 },
  { x: -21.2, z: -8.5, height: 2.6 },
  { x: 21.2, z: -8.5, height: 2.6 },
  { x: -21.2, z: 8.5, height: 2.6 },
  { x: 21.2, z: 8.5, height: 2.6 },
];

// Movement & Camera
export const WALK_SPEED = 8.5;
export const SPRINT_SPEED = 12.5;
export const JUMP_VELOCITY = 8.2;
export const GRAVITY = -24;
export const HEAVY_LANDING_VY = 11;
export const HEAVY_LANDING_RADIUS = 3.5;
export const HEAVY_LANDING_STAGGER_SEC = 1.2;
export const BASE_FOV_RAD = (72 * Math.PI) / 180;
export const SPRINT_FOV_RAD = (76 * Math.PI) / 180;
export const MAX_PITCH_RAD = 1.25;

// Player Vitals, Combat Shotgun & Shield Saw
export const PLAYER_MAX_HP = 100;
export const PLAYER_MAX_ARMOR = 50;
export const PLAYER_START_ARMOR = 25;
export const SHOTGUN_MAX_SHELLS = 18;
export const SHOTGUN_START_SHELLS = 14;
export const SHOTGUN_COOLDOWN_SEC = 0.62;
export const SHOTGUN_PELLETS = 8;
export const SHOTGUN_PELLET_DAMAGE = 9;
export const SHOTGUN_SPREAD_RAD = 0.065;
export const SHOTGUN_RANGE = 32;

export const SHIELD_MAX_HP = 150;
export const SHIELD_RAISE_SEC = 0.05;
export const SHIELD_BLOCK_HALF_ANGLE_RAD = (55 * Math.PI) / 180;
export const SHIELD_REGEN_DELAY_SEC = 1.4;
export const SHIELD_REGEN_RATE = 45;
export const SHIELD_GUARD_BREAK_SEC = 2.5;
export const PARRY_WINDOW_SEC = 0.26;
export const PARRY_HITSTOP_SEC = 0.06;
export const PARRY_SLOWMO_SEC = 0.22;
export const PARRY_SLOWMO_SCALE = 0.35;
export const PARRY_REFLECT_MULTIPLIER = 2.5;
export const SHIELD_THROW_SPEED = 38;
export const SHIELD_THROW_MAX_DIST = 28;
export const SHIELD_THROW_FODDER_DAMAGE = 90;
export const SHIELD_THROW_EMBED_SEC = 2.5;
export const SHIELD_RECALL_SPEED = 52;

// Power Gauntlet Melee
export const MELEE_MAX_CHARGES = 3;
export const MELEE_RECHARGE_SEC = 8.0;
export const MELEE_RANGE = 3.4;
export const MELEE_DAMAGES: readonly [number, number, number] = [34, 42, 68];
export const MELEE_ANIM_SEC = 0.28;
export const MELEE_AMMO_DROP = 3;

// Enemies & Siege Waves
export const TOTAL_WAVES = 3;
export const IMP_MAX_HP = 65;
export const IMP_SPEED = 4.6;
export const IMP_RADIUS = 0.65;
export const IMP_HEIGHT = 1.85;
export const IMP_PROJECTILE_SPEED = 14.5;
export const IMP_PROJECTILE_DAMAGE = 16;

export const KNIGHT_MAX_HP = 260;
export const KNIGHT_SPEED = 6.2;
export const KNIGHT_RADIUS = 0.95;
export const KNIGHT_HEIGHT = 2.65;
export const KNIGHT_MELEE_RANGE = 2.9;
export const KNIGHT_MELEE_DAMAGE = 26;

export const WAVE_SPAWNS: readonly (readonly WaveSpawnEntry[])[] = [
  // Wave 1: 4 Imp Stalkers
  [
    { kind: "imp-stalker", x: -6, z: -13 },
    { kind: "imp-stalker", x: 6, z: -13 },
    { kind: "imp-stalker", x: -14, z: -4 },
    { kind: "imp-stalker", x: 14, z: -4 },
  ],
  // Wave 2: 4 Imp Stalkers + 1 Armored Hell Knight
  [
    { kind: "imp-stalker", x: -15.5, z: -14 },
    { kind: "imp-stalker", x: 15.5, z: -14 },
    { kind: "imp-stalker", x: -14, z: 6 },
    { kind: "imp-stalker", x: 14, z: 6 },
    { kind: "hell-knight", x: 0, z: -13.5 },
  ],
  // Wave 3: 5 Imp Stalkers + 2 Armored Hell Knights
  [
    { kind: "imp-stalker", x: -15.5, z: -14 },
    { kind: "imp-stalker", x: 15.5, z: -14 },
    { kind: "imp-stalker", x: 0, z: -15 },
    { kind: "imp-stalker", x: -14, z: 5.5 },
    { kind: "imp-stalker", x: 14, z: 5.5 },
    { kind: "hell-knight", x: -5.5, z: -12.5 },
    { kind: "hell-knight", x: 5.5, z: -12.5 },
  ],
];

// Color Tokens
export const PALETTE = {
  stormSky: "#3A414A",
  wetBasalt: "#232120",
  stoneArch: "#3C3A38",
  hellRiftCore: "#FFE17D",
  hellRiftGlow: "#FF5A1A",
  slayerOlive: "#4A542F",
  slayerMark: "#7D201A",
  gunmetal: "#34393D",
  bronze: "#6E4B32",
  parryGreenCore: "#7CFF9E",
  parryGreenHalo: "#22E85E",
  redFireCore: "#FFE07D",
  redFireHalo: "#FF5A1A",
  dazeViolet: "#B25CFF",
  bloodDark: "#7D1111",
  hudSlate: "#070D0E",
  focusEmber: "#E86A24",
  hudCyan: "#7EE6F2",
  shieldCyan: "#75DEEE",
  armorGreen: "#28E068",
  healthBlue: "#2E9CFF",
  knightVisor: "#FFD166",
} as const;
