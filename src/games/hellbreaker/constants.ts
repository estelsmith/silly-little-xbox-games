import type {
  ArenaObstacle,
  BrazierPlacement,
  DifficultySliders,
  Vec3,
  WaveSpawnEntry,
} from "./types.ts";

// Identity & Persistence
export const GAME_ID = "hellbreaker";
export const GAME_TITLE = "HELLBREAKER";
export const STORAGE_KEY = "silly-xbox-games:hellbreaker:records:v1";
export const SLIDERS_STORAGE_KEY = "silly-xbox-games:hellbreaker:sliders:v1";

export const DEFAULT_DIFFICULTY_SLIDERS: DifficultySliders = Object.freeze({
  preset: "hurt-me-plenty",
  gameSpeed: 1.0,
  parryWindowTier: 3,
  projectileSpeedTier: 3,
  dazeDurationScale: 1.0,
  damageToPlayerScale: 1.0,
  damageToDemonsScale: 1.0,
});

// Sentinel Courtyard Arena
export const ARENA_HALF_SIZE = 24;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_EYE_HEIGHT = 1.75;
export const SENTINEL_SHRINE_POS: Vec3 = Object.freeze({ x: 0, y: 0, z: -19.8 });
export const SHRINE_INTERACT_RADIUS = 4.2;

export const ARENA_OBSTACLES: readonly ArenaObstacle[] = [
  // 4 symmetric gothic stone pillars leaving wide central strafe lanes
  { id: "pillar-nw", kind: "pillar", x: -9.5, z: -9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-ne", kind: "pillar", x: 9.5, z: -9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-sw", kind: "pillar", x: -9.5, z: 9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  { id: "pillar-se", kind: "pillar", x: 9.5, z: 9.5, halfW: 1.5, halfD: 1.5, height: 7.5 },
  // 4 destructible perimeter stone barricades guarding hidden caches
  {
    id: "barricade-n",
    kind: "barricade",
    x: 0,
    z: -16.8,
    halfW: 2.8,
    halfD: 0.75,
    height: 1.45,
    destructible: true,
    mantleable: true,
    cacheReward: "ruby",
  },
  {
    id: "barricade-s",
    kind: "barricade",
    x: 0,
    z: 16.5,
    halfW: 2.8,
    halfD: 0.75,
    height: 1.45,
    destructible: true,
    mantleable: true,
    cacheReward: "gold",
  },
  {
    id: "barricade-w",
    kind: "barricade",
    x: -17.5,
    z: 0,
    halfW: 0.85,
    halfD: 3.0,
    height: 1.45,
    destructible: true,
    mantleable: true,
    cacheReward: "gold",
  },
  {
    id: "barricade-e",
    kind: "barricade",
    x: 17.5,
    z: 0,
    halfW: 0.85,
    halfD: 3.0,
    height: 1.45,
    destructible: true,
    mantleable: true,
    cacheReward: "life-sigil",
  },
  // 3 elevated 2.75m gothic battlements (north flanks + south wall) for high-ground & heavy landings
  {
    id: "battlement-nw",
    kind: "battlement",
    x: -12.5,
    z: -20.5,
    halfW: 5.5,
    halfD: 2.0,
    height: 2.75,
    mantleable: true,
  },
  {
    id: "battlement-ne",
    kind: "battlement",
    x: 12.5,
    z: -20.5,
    halfW: 5.5,
    halfD: 2.0,
    height: 2.75,
    mantleable: true,
  },
  {
    id: "battlement-s",
    kind: "battlement",
    x: 0,
    z: 20.8,
    halfW: 7.5,
    halfD: 2.0,
    height: 2.75,
    mantleable: true,
  },
  // 4 mantleable 1.45m step-ledges bridging floor (0m) -> battlement (2.75m) within <= 1.8m rise
  {
    id: "ledge-nw",
    kind: "ledge",
    x: -12.5,
    z: -17.4,
    halfW: 2.2,
    halfD: 1.1,
    height: 1.45,
    mantleable: true,
  },
  {
    id: "ledge-ne",
    kind: "ledge",
    x: 12.5,
    z: -17.4,
    halfW: 2.2,
    halfD: 1.1,
    height: 1.45,
    mantleable: true,
  },
  {
    id: "ledge-sw",
    kind: "ledge",
    x: -6.2,
    z: 17.7,
    halfW: 2.0,
    halfD: 1.1,
    height: 1.45,
    mantleable: true,
  },
  {
    id: "ledge-se",
    kind: "ledge",
    x: 6.2,
    z: 17.7,
    halfW: 2.0,
    halfD: 1.1,
    height: 1.45,
    mantleable: true,
  },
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
export const MANTLE_MAX_HEIGHT = 1.8;
export const HEAVY_LANDING_VY = 11;
export const HEAVY_LANDING_RADIUS = 3.5;
export const HEAVY_LANDING_STAGGER_SEC = 1.2;
export const BASE_FOV_RAD = (72 * Math.PI) / 180;
export const SPRINT_FOV_RAD = (76 * Math.PI) / 180;
export const MAX_PITCH_RAD = 1.25;

// Player Vitals, Progression Caps, Weapons & Shield Saw
export const PLAYER_MAX_HP = 100;
export const PLAYER_MAX_ARMOR = 50;
export const PLAYER_START_ARMOR = 25;
export const ESSENCE_MAX_HP_CAP = 200;
export const ESSENCE_MAX_ARMOR_CAP = 150;
export const MAX_LIFE_SIGILS = 3;
export const START_LIFE_SIGILS = 1;

export const SHOTGUN_MAX_SHELLS = 18;
export const SHOTGUN_START_SHELLS = 14;
export const SHOTGUN_COOLDOWN_SEC = 0.62;
export const SHOTGUN_PELLETS = 8;
export const SHOTGUN_PELLET_DAMAGE = 9;
export const SHOTGUN_SPREAD_RAD = 0.065;
export const SHOTGUN_RANGE = 32;

export const WEAPON_WHEEL_TIME_SCALE = 0.15;
export const WEAPON_WHEEL_HOLD_SEC = 0.18;
export const WEAPON_SWAP_CROSS_SEC = 0.38;
export const WEAPON_SWAP_VARIANT_SEC = 0.32;

export const SHIELD_MAX_HP = 150;
export const SHIELD_RAISE_SEC = 0.05;
export const SHIELD_BLOCK_HALF_ANGLE_RAD = (55 * Math.PI) / 180;
export const SHIELD_REGEN_DELAY_SEC = 1.4;
export const SHIELD_REGEN_RATE = 55;
export const SHIELD_GUARD_BREAK_SEC = 2.5;
export const PARRY_HITSTOP_SEC = 0.06;
export const PARRY_SLOWMO_SEC = 0.22;
export const PARRY_SLOWMO_SCALE = 0.35;
export const PARRY_REFLECT_MULTIPLIER = 2.5;
export const SHIELD_THROW_SPEED = 38;
export const SHIELD_THROW_MAX_DIST = 28;
export const SHIELD_THROW_FODDER_DAMAGE = 90;
export const SHIELD_THROW_EMBED_SEC = 2.5;
export const SHIELD_RECALL_SPEED = 52;

export const SHIELD_CHARGE_SPEED = 28;
export const SHIELD_CHARGE_DURATION_SEC = 0.65;
export const SHIELD_CHARGE_LOCK_RANGE = 20;
export const SHIELD_CHARGE_LOCK_COS = Math.cos((16 * Math.PI) / 180);
export const SHIELD_CHARGE_AOE_RADIUS = 4.5;
export const SHIELD_CHARGE_COOLDOWN_SEC = 0.75;

// Power Gauntlet, Heavy Melee & Glory Strikes
export const MELEE_MAX_CHARGES = 3;
export const MELEE_RECHARGE_SEC = 8.0;
export const MELEE_RANGE = 3.4;
export const MELEE_DAMAGES: readonly [number, number, number] = [34, 42, 68];
export const MELEE_ANIM_SEC = 0.28;

export const GLORY_STRIKE_RANGE = 5.5;
export const GLORY_STRIKE_CONE_COS = Math.cos((35 * Math.PI) / 180);
export const GLORY_STRIKE_DURATION_SEC = 0.35;
export const GLORY_STRIKE_INVULN_SEC = 0.3;
export const GLORY_STRIKE_HITSTOP_SEC = 0.06;
export const DAZE_BASE_DURATION_SEC = 4.0;
export const DAZE_HP_THRESHOLD = 0.2;

// Enemies & 5-Wave Siege Escalation
export const TOTAL_WAVES = 5;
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
  // Wave 1: Siege Vanguard (Imp Stalkers + Metal & Energy Shield Soldiers)
  [
    { kind: "imp-stalker", x: -6, z: -13 },
    { kind: "imp-stalker", x: 6, z: -13 },
    { kind: "shield-soldier-metal", x: -14, z: -4 },
    { kind: "shield-soldier-energy", x: 14, z: -4 },
    { kind: "imp-stalker", x: 0, z: -13.5 },
  ],
  // Wave 2: Armored Assault (Hell Knight + Mancubus + Shield Soldiers + Imps)
  [
    { kind: "imp-stalker", x: -15.5, z: -13.5 },
    { kind: "imp-stalker", x: 15.5, z: -13.5 },
    { kind: "shield-soldier-metal", x: -14, z: 5.5 },
    { kind: "shield-soldier-energy", x: 14, z: 5.5 },
    { kind: "hell-knight", x: -4.5, z: -12.5 },
    { kind: "mancubus", x: 4.5, z: -12.5 },
  ],
  // Wave 3: Leader Demon Warband (Golden Morale Shield linked to warband)
  [
    { kind: "leader-demon", x: 0, z: -12.5, moraleLinkGroupId: 1 },
    { kind: "hell-knight", x: -5.5, z: -12.5, moraleLinkGroupId: 1 },
    { kind: "shield-soldier-metal", x: -14, z: -4, moraleLinkGroupId: 1 },
    { kind: "shield-soldier-energy", x: 14, z: -4, moraleLinkGroupId: 1 },
    { kind: "imp-stalker", x: -14, z: 5.5, moraleLinkGroupId: 1 },
    { kind: "imp-stalker", x: 14, z: 5.5, moraleLinkGroupId: 1 },
    { kind: "mancubus", x: 5.5, z: -12.5 },
  ],
  // Wave 4: Vagary Champion Boss Encounter
  [
    { kind: "vagary-champion", x: 0, z: -11.5 },
    { kind: "imp-stalker", x: -14.5, z: -4 },
    { kind: "imp-stalker", x: 14.5, z: -4 },
    { kind: "shield-soldier-energy", x: -14, z: 5.5 },
    { kind: "shield-soldier-metal", x: 14, z: 5.5 },
  ],
  // Wave 5: Atlan Mech vs. Hell Titan Climax
  [{ kind: "hell-titan", x: 0, z: -10 }],
];

// Color Tokens (6 Orthogonal Combat Signals + Gothic Metal Palette)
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
  superheatWhite: "#FFF0C2",
  superheatAmber: "#FF9A2E",
  plasmaBlue: "#5CD2EB",
  plasmaCore: "#D6F8FF",
  acidChartreuse: "#D8E035",
  acidCore: "#F2F763",
  acidDark: "#8A9E24",
  moraleGold: "#FFD166",
  dazeViolet: "#B25CFF",
  bloodDark: "#7D1111",
  hudSlate: "#070D0E",
  focusEmber: "#E86A24",
  hudCyan: "#7EE6F2",
  shieldCyan: "#75DEEE",
  armorGreen: "#28E068",
  healthBlue: "#2E9CFF",
  knightVisor: "#FFD166",
  currencyGold: "#F5B935",
  currencyRuby: "#E84228",
  currencyWraithstone: "#9E6BFF",
  sigilEmerald: "#58F078",
  waypointGold: "#E8A338",
  shrineSecondary: "#95C6CF",
  bossCrimson: "#E6353B",
} as const;
