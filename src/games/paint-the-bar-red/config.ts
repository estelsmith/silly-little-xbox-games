export const GAME_ID = "paint-the-bar-red";
export const GAME_TITLE = "Paint the Bar Red";
export const RECORDS_STORAGE_KEY = "paint-the-bar-red:records:v1";
export const RECORDS_STORAGE_KEY_V2 = "paint-the-bar-red:records:v2";

export type LevelId = "biker-bar" | "disco" | "prison";
export const LEVEL_IDS: readonly LevelId[] = ["biker-bar", "disco", "prison"] as const;
export const DEFAULT_LEVEL_ID: LevelId = "biker-bar";
export type LevelMusicTheme = "roadhouse" | "disco" | "prison";
export type PatronFaction = "free-for-all" | "guard";

// ============================================================================
// Biker Bar Architectural Dimensions (meters, Babylon Y-up: +X East, +Z North)
// ============================================================================

export const BAR_MAIN_MIN_X = -12.0;
export const BAR_MAIN_MAX_X = 12.0;
export const BAR_MAIN_MIN_Z = -9.0;
export const BAR_MAIN_MAX_Z = 9.0;
export const BAR_MAIN_CEILING_Y = 6.4;
export const BAR_MAIN_RIDGE_Y = 7.8;

export const BAR_BACKROOM_MIN_X = -5.5;
export const BAR_BACKROOM_MAX_X = 5.5;
export const BAR_BACKROOM_MIN_Z = 9.0;
export const BAR_BACKROOM_MAX_Z = 15.0;
export const BAR_BACKROOM_CEILING_Y = 3.15;
export const BAR_BACKROOM_DOOR_HALF_WIDTH = 1.6;
export const BAR_BACKROOM_DOOR_HEIGHT = 2.7;

export const BAR_MEZZANINE_Y = 3.2;
export const BAR_MEZZANINE_RAILING_H = 0.98;
export const BAR_MEZZANINE_NORTH_MIN_Z = 5.2;
export const BAR_MEZZANINE_WEST_MAX_X = -8.8;
export const BAR_MEZZANINE_WEST_MIN_Z = -7.5;

export const BAR_STAIRS_START_X = 10.6;
export const BAR_STAIRS_END_X = 5.8;
export const BAR_STAIRS_LANDING_MIN_X = 4.8;
export const BAR_STAIRS_MIN_Z = 3.7;
export const BAR_STAIRS_MAX_Z = 5.2;

export const BAR_STAGE_MIN_X = 7.4;
export const BAR_STAGE_MAX_X = 11.6;
export const BAR_STAGE_MIN_Z = -7.8;
export const BAR_STAGE_MAX_Z = -2.6;
export const BAR_STAGE_HEIGHT = 0.55;

export const BAR_COUNTER_HEIGHT = 1.12;
export const BAR_TABLE_HEIGHT = 0.82;
export const BAR_POOL_TABLE_HEIGHT = 0.86;

export const BAR_TRUSS_Z_POSITIONS: readonly number[] = [-7.2, -4.0, -0.8, 2.4, 5.6, 8.6];

export const MOOSE_HEAD_POS = { x: 11.72, y: 1.85, z: 0.8 } as const;
export const MOOSE_MACHETE_POS = { x: 11.2, y: 1.45, z: 0.8 } as const;

export const BAR_PALETTE = {
  roofDeck: "#25211E",
  timberDark: "#3B2618",
  timberRail: "#4E311E",
  steelGusset: "#C8C8C8",
  upperWallCream: "#D2C9B0",
  wainscotOlive: "#384632",
  concreteFloor: "#595D60",
  poolFeltEmerald: "#1F6B36",
  billiardShadeGreen: "#20C95A",
  barLanternAmber: "#FFB84D",
  stageSpotCyan: "#1CA8FF",
  kitchenCouchTeal: "#7CA8AF",
  bloodBright: "#E01818",
  bloodMid: "#CC1111",
  bloodDeep: "#9A0A0A",
  splinterWood: "#6D4527",
  splinterGlass: "#2E9645",
  splinterVinyl: "#B22222",
} as const;

// ============================================================================
// Player & Physics Constants
// ============================================================================

export const PLAYER_SPAWN = {
  x: 0.0,
  y: 0.0,
  z: -7.2,
  yaw: 0.0,
  pitch: -0.02,
} as const;

export const PLAYER_RADIUS = 0.44;
export const PLAYER_EYE_HEIGHT = 1.62;
export const PLAYER_CROUCH_EYE_HEIGHT = 1.05;
export const PLAYER_WALK_SPEED = 5.4;
export const PLAYER_SPRINT_SPEED = 7.4;
export const PLAYER_CROUCH_SPEED = 2.6;
export const PLAYER_BERSERK_SPEED = 6.8;
export const PLAYER_BLOCK_SPEED = 3.2;
export const PLAYER_TURN_SPEED = 2.45;
export const PLAYER_PITCH_SPEED = 1.75;
export const PLAYER_MIN_PITCH = -1.15;
export const PLAYER_MAX_PITCH = 1.15;
export const PLAYER_JUMP_VELOCITY = 6.2;
export const GRAVITY = 18.5;

export const PLAYER_MAX_HP = 100;
export const PLAYER_MAX_STAMINA = 100;
export const PLAYER_MAX_RAGE = 150;
export const PLAYER_STAMINA_REGEN_PER_SEC = 34;
export const PLAYER_REGEN_DELAY_SEC = 5.5;
export const PLAYER_REGEN_HP_PER_SEC = 2.5;
export const PLAYER_REGEN_STEP_HP = 25;
export const PLAYER_KO_HEAL_HP = 8;
export const PLAYER_FALL_DAMAGE_MIN_HEIGHT = 2.5;
export const PLAYER_FALL_DAMAGE_AMOUNT = 20;

// ============================================================================
// Combat, Power & AI Constants
// ============================================================================

export const HEAVY_CHARGE_THRESHOLD_SEC = 0.25;
export const HEAVY_MAX_CHARGE_SEC = 0.65;
export const HEAVY_STAMINA_COST = 18;

export const KICK_STAMINA_COST = 20;
export const KICK_REACH = 2.2;
export const KICK_DAMAGE = 14;
export const KICK_IMPULSE = 7.5;
export const KICK_LIFT_VELOCITY = 5.6;
export const KICK_COOLDOWN_SEC = 0.62;
export const PUSH_KICK_COOLDOWN_SEC = 0.62;
export const KO_KICK_COOLDOWN_SEC = 4.0;
export const KICK_DURATION_SEC = 0.34;
export const KICK_STAGGER_SEC = 0.95;
export const KICK_BOWL_DAMAGE = 12;
export const KICK_BOWL_STAGGER_SEC = 1.1;

export const BLOCK_DAMAGE_REDUCTION = 0.75;
export const BLOCK_STAMINA_COST = 16;
export const PARRY_WINDOW_SEC = 0.24;
export const PARRY_STAGGER_SEC = 1.4;
export const PARRY_STAMINA_GAIN = 25;
export const PARRY_RAGE_GAIN = 18;
export const GUARD_BREAK_STAGGER_SEC = 0.9;

export const HITSTOP_LIGHT_SEC = 0.032;
export const HITSTOP_HEAVY_SEC = 0.062;
export const HITSTOP_KO_SEC = 0.074;
export const KNOCKDOWN_DURATION_SEC = 2.2;
export const GROUND_POUND_DAMAGE_MULT = 1.75;
export const LAST_HIT_BY_PLAYER_DECAY_SEC = 8.0;
export const LATE_STAGE_LOCATOR_THRESHOLD = 5;

export const PICKUP_RANGE = 2.6;
export const PICKUP_AIM_MIN_DOT = 0.45;

export const THROW_SPEED = 18.0;
export const THROW_GRAVITY = 6.5;
export const THROW_MAX_FLIGHT_SEC = 2.5;

export const RAGE_BAR_SIZE = 50;
export const SHOCKWAVE_RAGE_COST = 50;
export const SHOCKWAVE_RADIUS = 4.8;
export const SHOCKWAVE_DAMAGE = 26;
export const SHOCKWAVE_IMPULSE = 9.2;
export const SHOCKWAVE_LIFT_VELOCITY = 4.4;
export const SHOCKWAVE_STAGGER_SEC = 1.8;

export const BERSERK_RAGE_COST = 100;
export const BERSERK_DURATION_SEC = 6.0;
export const BERSERK_ENEMY_TIME_SCALE = 0.65;
export const BERSERK_DAMAGE_MULT = 5.5;

export const SMITE_RAGE_COST = 150;
export const SMITE_DAMAGE = 220;
export const SMITE_BOSS_DAMAGE = 140;
export const SMITE_RANGE = 24.0;
export const SMITE_RADIUS = 2.6;
export const SMITE_AIM_DURATION_SEC = 2.5;
export const SMITE_TIME_SCALE = 0.35;

export const RAGE_HIT_GAIN = 7;
export const RAGE_HEAVY_HIT_GAIN = 12;
export const RAGE_KO_GAIN = 14;
export const RAGE_HURT_GAIN = 6;

export const COMBO_WINDOW_SEC = 3.8;
const PATRON_RADIUS = 0.42;
const BOSS_RADIUS = 0.5;
export const MAX_SIMULTANEOUS_CLOSE_ATTACKERS = 2;
export const BOSS_TRIGGER_REMAINING = 8;
export const BACKROOM_TRIGGER_Z = 9.4;
export const BACKROOM_BOSS_ENTER_Z = 9.2;
export const FALL_DAMAGE_MIN_HEIGHT = 2.2;
export const FALL_DAMAGE_AMOUNT = 28;

// ============================================================================
// Scoring & Records Config
// ============================================================================

export const SCORE_KO_BASE = 150;
export const SCORE_BOSS_KO_BONUS = 500;
export const SCORE_PARRY_BONUS = 100;
export const SCORE_COMBO_STEP = 35;
export const SCORE_WEAPON_KO_BONUS = 40;
export const SCORE_SPEED_PAR_SEC = 180;
export const SCORE_SPEED_BONUS_PER_SEC = 10;

export type RankGrade = "S" | "A" | "B" | "C";

export interface BarRecords {
  readonly bestScore: number;
  readonly bestTimeSec: number;
  readonly bestCombo: number;
  readonly wins: number;
}

export type LevelRecordsMap = Readonly<Record<LevelId, BarRecords>>;

export const DEFAULT_BAR_RECORDS: BarRecords = {
  bestScore: 0,
  bestTimeSec: 0,
  bestCombo: 0,
  wins: 0,
};

// ============================================================================
// Weapons Roster (18 Holdable Weapons + Fists) & Combat Contracts
// ============================================================================

export type WeaponId =
  | "fists"
  | "beer-bottle"
  | "broken-bottle"
  | "pool-cue"
  | "broken-cue"
  | "bar-stool"
  | "wooden-chair"
  | "wood-leg"
  | "baseball-bat"
  | "kitchen-cleaver"
  | "machete"
  | "katana"
  | "pimp-cane"
  | "nunchucks"
  | "police-baton"
  | "cafeteria-tray"
  | "dumbbell"
  | "shotgun"
  | "pistol";

export type PickupWeaponId = Exclude<WeaponId, "fists">;
export type WeaponKind = "blunt" | "heavy-blunt" | "sharp" | "firearm";
export type BreakMaterial = "none" | "glass" | "wood" | "metal";
export type RagePowerId = "shockwave" | "berserk" | "smite";
export type HitZone = "head" | "torso" | "leftArm" | "rightArm" | "legs";
export type SeveredLimb = "head" | "leftArm" | "rightArm";
export type BossPhase = 1 | 2;
export type BossSignatureStyle = "biker-cleave" | "dragon-flurry" | "iron-juggernaut";

export const HIT_ZONE_MULTIPLIERS: Readonly<Record<HitZone, number>> = {
  head: 1.9,
  torso: 1.0,
  leftArm: 0.85,
  rightArm: 0.85,
  legs: 0.8,
};

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly name: string;
  readonly kind: WeaponKind;
  readonly sharp: boolean;
  readonly lightDamage: number;
  readonly heavyDamage: number;
  readonly reach: number;
  readonly swingDurationSec: number;
  /** 0 indicates infinite durability (fists or empty indestructible firearm club). */
  readonly durability: number;
  readonly throwDamage: number;
  readonly knockback: number;
  readonly heavyKnockback: number;
  readonly maxTargets: number;
  readonly breakMaterial: BreakMaterial;
  readonly fragileOnThrow: boolean;
  readonly transformsOnBreak?: WeaponId;
  readonly modelId: PickupWeaponId | null;
  /** Firearms only: finite shell/round capacity; when 0, acts as ultra-durable blunt club. */
  readonly maxAmmo?: number;
  readonly firearmRange?: number;
  readonly firearmSpreadRad?: number;
  readonly firearmPellets?: number;
  readonly firearmDamage?: number;
  readonly firearmCooldownSec?: number;
  readonly headshotMult?: number;
}

export interface BossProfileSpec {
  readonly style: BossSignatureStyle;
  readonly maxHp: number;
  readonly moveSpeed: number;
  readonly attackDamage: number;
  readonly attackRange: number;
  readonly windupSec: number;
  readonly recoverSec: number;
  readonly poiseHitsToStagger: number;
  readonly phase2HpRatio: number;
  readonly phase2SpeedMult: number;
  readonly phase2DamageMult: number;
  readonly signatureWeapon: PickupWeaponId;
}

export const BOSS_PROFILES: Readonly<Record<LevelId, BossProfileSpec>> = {
  "biker-bar": {
    style: "biker-cleave",
    maxHp: 280,
    moveSpeed: 3.6,
    attackDamage: 24,
    attackRange: 2.45,
    windupSec: 0.54,
    recoverSec: 0.6,
    poiseHitsToStagger: 3,
    phase2HpRatio: 0.5,
    phase2SpeedMult: 1.16,
    phase2DamageMult: 1.25,
    signatureWeapon: "katana",
  },
  disco: {
    style: "dragon-flurry",
    maxHp: 250,
    moveSpeed: 4.15,
    attackDamage: 21,
    attackRange: 2.35,
    windupSec: 0.4,
    recoverSec: 0.46,
    poiseHitsToStagger: 2,
    phase2HpRatio: 0.55,
    phase2SpeedMult: 1.22,
    phase2DamageMult: 1.2,
    signatureWeapon: "katana",
  },
  prison: {
    style: "iron-juggernaut",
    maxHp: 320,
    moveSpeed: 3.45,
    attackDamage: 27,
    attackRange: 2.25,
    windupSec: 0.58,
    recoverSec: 0.64,
    poiseHitsToStagger: 5,
    phase2HpRatio: 0.5,
    phase2SpeedMult: 1.18,
    phase2DamageMult: 1.3,
    signatureWeapon: "machete",
  },
};

export const WEAPONS: Readonly<Record<WeaponId, WeaponSpec>> = {
  fists: {
    id: "fists",
    name: "Fists",
    kind: "blunt",
    sharp: false,
    lightDamage: 14,
    heavyDamage: 26,
    reach: 1.95,
    swingDurationSec: 0.3,
    durability: 0,
    throwDamage: 0,
    knockback: 2.8,
    heavyKnockback: 5.4,
    maxTargets: 1,
    breakMaterial: "none",
    fragileOnThrow: false,
    modelId: null,
    headshotMult: 1.85,
  },
  "beer-bottle": {
    id: "beer-bottle",
    name: "Beer Bottle",
    kind: "blunt",
    sharp: false,
    lightDamage: 24,
    heavyDamage: 38,
    reach: 2.05,
    swingDurationSec: 0.34,
    durability: 1,
    throwDamage: 36,
    knockback: 3.4,
    heavyKnockback: 5.6,
    maxTargets: 1,
    breakMaterial: "glass",
    fragileOnThrow: true,
    transformsOnBreak: "broken-bottle",
    modelId: "beer-bottle",
    headshotMult: 2.0,
  },
  "broken-bottle": {
    id: "broken-bottle",
    name: "Broken Bottle",
    kind: "sharp",
    sharp: true,
    lightDamage: 22,
    heavyDamage: 36,
    reach: 1.95,
    swingDurationSec: 0.28,
    durability: 3,
    throwDamage: 32,
    knockback: 2.6,
    heavyKnockback: 4.5,
    maxTargets: 1,
    breakMaterial: "glass",
    fragileOnThrow: true,
    modelId: "broken-bottle",
    headshotMult: 2.15,
  },
  "pool-cue": {
    id: "pool-cue",
    name: "Pool Cue",
    kind: "blunt",
    sharp: false,
    lightDamage: 20,
    heavyDamage: 34,
    reach: 2.75,
    swingDurationSec: 0.38,
    durability: 5,
    throwDamage: 28,
    knockback: 3.8,
    heavyKnockback: 6.0,
    maxTargets: 1,
    breakMaterial: "wood",
    fragileOnThrow: false,
    transformsOnBreak: "broken-cue",
    modelId: "pool-cue",
    headshotMult: 1.9,
  },
  "broken-cue": {
    id: "broken-cue",
    name: "Broken Cue",
    kind: "sharp",
    sharp: true,
    lightDamage: 26,
    heavyDamage: 44,
    reach: 2.2,
    swingDurationSec: 0.32,
    durability: 4,
    throwDamage: 42,
    knockback: 3.2,
    heavyKnockback: 5.2,
    maxTargets: 1,
    breakMaterial: "wood",
    fragileOnThrow: true,
    modelId: "broken-cue",
    headshotMult: 2.15,
  },
  "bar-stool": {
    id: "bar-stool",
    name: "Bar Stool",
    kind: "heavy-blunt",
    sharp: false,
    lightDamage: 30,
    heavyDamage: 48,
    reach: 2.25,
    swingDurationSec: 0.54,
    durability: 4,
    throwDamage: 44,
    knockback: 6.2,
    heavyKnockback: 8.4,
    maxTargets: 2,
    breakMaterial: "wood",
    fragileOnThrow: true,
    transformsOnBreak: "wood-leg",
    modelId: "bar-stool",
    headshotMult: 1.9,
  },
  "wooden-chair": {
    id: "wooden-chair",
    name: "Wooden Chair",
    kind: "heavy-blunt",
    sharp: false,
    lightDamage: 32,
    heavyDamage: 52,
    reach: 2.35,
    swingDurationSec: 0.56,
    durability: 3,
    throwDamage: 48,
    knockback: 6.4,
    heavyKnockback: 8.6,
    maxTargets: 2,
    breakMaterial: "wood",
    fragileOnThrow: true,
    transformsOnBreak: "wood-leg",
    modelId: "wooden-chair",
    headshotMult: 1.9,
  },
  "wood-leg": {
    id: "wood-leg",
    name: "Wooden Leg",
    kind: "blunt",
    sharp: false,
    lightDamage: 22,
    heavyDamage: 38,
    reach: 1.9,
    swingDurationSec: 0.34,
    durability: 5,
    throwDamage: 30,
    knockback: 4.0,
    heavyKnockback: 6.2,
    maxTargets: 1,
    breakMaterial: "wood",
    fragileOnThrow: false,
    modelId: "wood-leg",
    headshotMult: 1.9,
  },
  "baseball-bat": {
    id: "baseball-bat",
    name: "Baseball Bat",
    kind: "blunt",
    sharp: false,
    lightDamage: 28,
    heavyDamage: 46,
    reach: 2.4,
    swingDurationSec: 0.42,
    durability: 9,
    throwDamage: 38,
    knockback: 5.4,
    heavyKnockback: 7.8,
    maxTargets: 1,
    breakMaterial: "wood",
    fragileOnThrow: false,
    modelId: "baseball-bat",
    headshotMult: 2.0,
  },
  "kitchen-cleaver": {
    id: "kitchen-cleaver",
    name: "Kitchen Cleaver",
    kind: "sharp",
    sharp: true,
    lightDamage: 36,
    heavyDamage: 56,
    reach: 2.15,
    swingDurationSec: 0.34,
    durability: 10,
    throwDamage: 50,
    knockback: 3.4,
    heavyKnockback: 5.6,
    maxTargets: 1,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "kitchen-cleaver",
    headshotMult: 2.15,
  },
  machete: {
    id: "machete",
    name: "Moose Machete",
    kind: "sharp",
    sharp: true,
    lightDamage: 42,
    heavyDamage: 66,
    reach: 2.45,
    swingDurationSec: 0.38,
    durability: 12,
    throwDamage: 58,
    knockback: 4.0,
    heavyKnockback: 6.4,
    maxTargets: 2,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "machete",
    headshotMult: 2.2,
  },
  katana: {
    id: "katana",
    name: "Boss Katana",
    kind: "sharp",
    sharp: true,
    lightDamage: 52,
    heavyDamage: 80,
    reach: 2.7,
    swingDurationSec: 0.32,
    durability: 16,
    throwDamage: 70,
    knockback: 4.2,
    heavyKnockback: 6.8,
    maxTargets: 2,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "katana",
    headshotMult: 2.25,
  },
  "pimp-cane": {
    id: "pimp-cane",
    name: "Gold Pimp Cane",
    kind: "heavy-blunt",
    sharp: false,
    lightDamage: 32,
    heavyDamage: 54,
    reach: 2.5,
    swingDurationSec: 0.42,
    durability: 14,
    throwDamage: 46,
    knockback: 5.8,
    heavyKnockback: 8.2,
    maxTargets: 2,
    breakMaterial: "wood",
    fragileOnThrow: false,
    modelId: "pimp-cane",
    headshotMult: 2.0,
  },
  nunchucks: {
    id: "nunchucks",
    name: "Nunchucks",
    kind: "blunt",
    sharp: false,
    lightDamage: 22,
    heavyDamage: 38,
    reach: 2.05,
    swingDurationSec: 0.24,
    durability: 12,
    throwDamage: 34,
    knockback: 3.2,
    heavyKnockback: 5.4,
    maxTargets: 1,
    breakMaterial: "wood",
    fragileOnThrow: false,
    modelId: "nunchucks",
    headshotMult: 1.95,
  },
  "police-baton": {
    id: "police-baton",
    name: "Nightstick",
    kind: "blunt",
    sharp: false,
    lightDamage: 26,
    heavyDamage: 44,
    reach: 2.2,
    swingDurationSec: 0.34,
    durability: 14,
    throwDamage: 36,
    knockback: 4.8,
    heavyKnockback: 7.2,
    maxTargets: 1,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "police-baton",
    headshotMult: 1.95,
  },
  "cafeteria-tray": {
    id: "cafeteria-tray",
    name: "Cafeteria Tray",
    kind: "blunt",
    sharp: false,
    lightDamage: 20,
    heavyDamage: 36,
    reach: 2.1,
    swingDurationSec: 0.36,
    durability: 6,
    throwDamage: 40,
    knockback: 4.4,
    heavyKnockback: 6.8,
    maxTargets: 2,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "cafeteria-tray",
    headshotMult: 1.85,
  },
  dumbbell: {
    id: "dumbbell",
    name: "Iron Dumbbell",
    kind: "heavy-blunt",
    sharp: false,
    lightDamage: 36,
    heavyDamage: 62,
    reach: 2.0,
    swingDurationSec: 0.5,
    durability: 16,
    throwDamage: 56,
    knockback: 6.4,
    heavyKnockback: 9.0,
    maxTargets: 1,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "dumbbell",
    headshotMult: 2.05,
  },
  shotgun: {
    id: "shotgun",
    name: "Pump Shotgun",
    kind: "firearm",
    sharp: false,
    lightDamage: 30,
    heavyDamage: 52,
    reach: 2.15,
    swingDurationSec: 0.44,
    durability: 0,
    throwDamage: 42,
    knockback: 5.2,
    heavyKnockback: 7.6,
    maxTargets: 1,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "shotgun",
    maxAmmo: 4,
    firearmRange: 18,
    firearmSpreadRad: 0.14,
    firearmPellets: 6,
    firearmDamage: 140,
    firearmCooldownSec: 0.85,
    headshotMult: 2.1,
  },
  pistol: {
    id: "pistol",
    name: "Guard Pistol",
    kind: "firearm",
    sharp: false,
    lightDamage: 22,
    heavyDamage: 38,
    reach: 1.95,
    swingDurationSec: 0.34,
    durability: 0,
    throwDamage: 32,
    knockback: 3.6,
    heavyKnockback: 5.8,
    maxTargets: 1,
    breakMaterial: "metal",
    fragileOnThrow: false,
    modelId: "pistol",
    maxAmmo: 6,
    firearmRange: 26,
    firearmSpreadRad: 0.025,
    firearmPellets: 1,
    firearmDamage: 68,
    firearmCooldownSec: 0.38,
    headshotMult: 2.4,
  },
};

export const WEAPON_IDS: readonly WeaponId[] = [
  "fists",
  "beer-bottle",
  "broken-bottle",
  "pool-cue",
  "broken-cue",
  "bar-stool",
  "wooden-chair",
  "wood-leg",
  "baseball-bat",
  "kitchen-cleaver",
  "machete",
  "katana",
  "pimp-cane",
  "nunchucks",
  "police-baton",
  "cafeteria-tray",
  "dumbbell",
  "shotgun",
  "pistol",
];

export function getWeaponSpec(id: WeaponId): WeaponSpec {
  return WEAPONS[id];
}

// ============================================================================
// Patron Archetypes, Visual Palettes & 22 Curated Biker Bar Spawns
// ============================================================================

export type PatronArchetype =
  "biker" | "bruiser" | "bartender" | "band" | "patron" | "guard" | "boss";
export type PatronStation =
  | "bar"
  | "pool"
  | "table"
  | "stage"
  | "mezzanine"
  | "backroom"
  | "dance"
  | "lounge"
  | "weight-room"
  | "catwalk";
type HairStyle =
  "short" | "mohawk" | "ponytail" | "bandana" | "cap" | "beanie" | "bald" | "afro" | "guard-cap";

export interface PatronArchetypeSpec {
  readonly archetype: PatronArchetype;
  readonly label: string;
  readonly maxHp: number;
  readonly moveSpeed: number;
  readonly attackDamage: number;
  readonly attackRange: number;
  readonly windupSec: number;
  readonly recoverSec: number;
  readonly heightScale: number;
  readonly widthScale: number;
  readonly radius: number;
  readonly weaponScavengeChance: number;
}

export const PATRON_ARCHETYPES: Readonly<Record<PatronArchetype, PatronArchetypeSpec>> = {
  patron: {
    archetype: "patron",
    label: "Bar Patron",
    maxHp: 64,
    moveSpeed: 3.15,
    attackDamage: 9,
    attackRange: 1.7,
    windupSec: 0.5,
    recoverSec: 0.72,
    heightScale: 1.0,
    widthScale: 1.0,
    radius: PATRON_RADIUS,
    weaponScavengeChance: 0.65,
  },
  biker: {
    archetype: "biker",
    label: "Road Biker",
    maxHp: 82,
    moveSpeed: 3.45,
    attackDamage: 12,
    attackRange: 1.8,
    windupSec: 0.46,
    recoverSec: 0.64,
    heightScale: 1.04,
    widthScale: 1.05,
    radius: PATRON_RADIUS,
    weaponScavengeChance: 0.85,
  },
  bruiser: {
    archetype: "bruiser",
    label: "Heavy Bruiser",
    maxHp: 120,
    moveSpeed: 2.95,
    attackDamage: 16,
    attackRange: 1.9,
    windupSec: 0.58,
    recoverSec: 0.78,
    heightScale: 1.12,
    widthScale: 1.2,
    radius: 0.46,
    weaponScavengeChance: 0.55,
  },
  bartender: {
    archetype: "bartender",
    label: "Bartender",
    maxHp: 96,
    moveSpeed: 3.3,
    attackDamage: 14,
    attackRange: 1.85,
    windupSec: 0.48,
    recoverSec: 0.66,
    heightScale: 1.02,
    widthScale: 1.06,
    radius: PATRON_RADIUS,
    weaponScavengeChance: 0.9,
  },
  band: {
    archetype: "band",
    label: "House Band",
    maxHp: 74,
    moveSpeed: 3.55,
    attackDamage: 11,
    attackRange: 1.75,
    windupSec: 0.44,
    recoverSec: 0.62,
    heightScale: 1.0,
    widthScale: 0.96,
    radius: PATRON_RADIUS,
    weaponScavengeChance: 0.75,
  },
  guard: {
    archetype: "guard",
    label: "Prison Guard",
    maxHp: 96,
    moveSpeed: 3.4,
    attackDamage: 14,
    attackRange: 1.9,
    windupSec: 0.45,
    recoverSec: 0.62,
    heightScale: 1.04,
    widthScale: 1.06,
    radius: PATRON_RADIUS,
    weaponScavengeChance: 0.45,
  },
  boss: {
    archetype: "boss",
    label: "Big Red",
    maxHp: 260,
    moveSpeed: 3.7,
    attackDamage: 24,
    attackRange: 2.35,
    windupSec: 0.52,
    recoverSec: 0.58,
    heightScale: 1.22,
    widthScale: 1.28,
    radius: BOSS_RADIUS,
    weaponScavengeChance: 0,
  },
};

export interface PatronOutfitPalette {
  readonly skinHex: string;
  readonly hairHex: string;
  readonly shirtHex: string;
  readonly vestHex?: string;
  readonly pantsHex: string;
  readonly accentHex: string;
  readonly hairStyle: HairStyle;
  readonly hasBeard: boolean;
  readonly hasShades: boolean;
  readonly hasApron?: boolean;
  readonly hasBadge?: boolean;
  readonly patternHex?: string;
  readonly pattern?: "solid" | "checker" | "stripe";
  readonly sleeveless?: boolean;
}

export interface PatronSpawnSpec {
  readonly id: string;
  readonly name: string;
  readonly archetype: PatronArchetype;
  readonly station: PatronStation;
  readonly faction?: PatronFaction;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly initialWeapon: WeaponId;
  readonly palette: PatronOutfitPalette;
}

export const PATRON_SPAWNS: readonly PatronSpawnSpec[] = [
  // ---- Island Bar (4): Bartender behind counter + 3 drinkers ----
  {
    id: "bartender-sal",
    name: "Sal the Barkeep",
    archetype: "bartender",
    station: "bar",
    x: -5.6,
    y: 0.0,
    z: -0.5,
    yaw: Math.PI / 2,
    initialWeapon: "baseball-bat",
    palette: {
      skinHex: "#E0AE88",
      hairHex: "#3A2A20",
      shirtHex: "#E8E2D4",
      pantsHex: "#24272B",
      accentHex: "#7A1C1C",
      hairStyle: "short",
      hasBeard: true,
      hasShades: false,
      hasApron: true,
    },
  },
  {
    id: "bar-biker-1",
    name: "Knuckles",
    archetype: "biker",
    station: "bar",
    x: -2.4,
    y: 0.0,
    z: -1.8,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D9A37C",
      hairHex: "#231B16",
      shirtHex: "#2F353B",
      vestHex: "#1B1B1D",
      pantsHex: "#2B3A4E",
      accentHex: "#B52020",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: true,
    },
  },
  {
    id: "bar-patron-2",
    name: "Rusty",
    archetype: "patron",
    station: "bar",
    x: -2.4,
    y: 0.0,
    z: 0.4,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E8B994",
      hairHex: "#7B4B2A",
      shirtHex: "#8C3D28",
      pantsHex: "#343D4B",
      accentHex: "#D4A359",
      hairStyle: "cap",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "bar-bruiser-3",
    name: "Tank",
    archetype: "bruiser",
    station: "bar",
    x: -5.5,
    y: 0.0,
    z: -3.95,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C58D66",
      hairHex: "#1E1A18",
      shirtHex: "#202226",
      vestHex: "#3B261A",
      pantsHex: "#21262E",
      accentHex: "#C73228",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: true,
    },
  },

  // ---- Pool Tables (4) ----
  {
    id: "pool-biker-1",
    name: "Eightball",
    archetype: "biker",
    station: "pool",
    x: -1.6,
    y: 0.0,
    z: 1.05,
    yaw: 0.0,
    initialWeapon: "pool-cue",
    palette: {
      skinHex: "#DCA680",
      hairHex: "#4D3220",
      shirtHex: "#253B2C",
      vestHex: "#1A1B1E",
      pantsHex: "#2B323D",
      accentHex: "#29A85B",
      hairStyle: "mohawk",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "pool-patron-2",
    name: "Chalky",
    archetype: "patron",
    station: "pool",
    x: -1.6,
    y: 0.0,
    z: 4.15,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#EAC09C",
      hairHex: "#B5844A",
      shirtHex: "#3D5570",
      pantsHex: "#2E2A26",
      accentHex: "#D6C6A5",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "pool-biker-3",
    name: "Racks",
    archetype: "biker",
    station: "pool",
    x: 2.2,
    y: 0.0,
    z: 1.05,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#A6714E",
      hairHex: "#1B1817",
      shirtHex: "#4A2323",
      vestHex: "#1F1D1E",
      pantsHex: "#26303B",
      accentHex: "#D19B3C",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "pool-patron-4",
    name: "Mitch",
    archetype: "patron",
    station: "pool",
    x: 2.2,
    y: 0.0,
    z: 4.15,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DFAC87",
      hairHex: "#5C402C",
      shirtHex: "#695A3A",
      pantsHex: "#2C3542",
      accentHex: "#A63A2B",
      hairStyle: "beanie",
      hasBeard: true,
      hasShades: false,
    },
  },

  // ---- Main Floor Long Tables (5) ----
  {
    id: "table1-biker-1",
    name: "Spoke",
    archetype: "biker",
    station: "table",
    x: -4.2,
    y: 0.0,
    z: -6.3,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D69E78",
      hairHex: "#2A201A",
      shirtHex: "#3A3E45",
      vestHex: "#221D1B",
      pantsHex: "#252F3D",
      accentHex: "#C9322C",
      hairStyle: "ponytail",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "table1-patron-2",
    name: "Lyle",
    archetype: "patron",
    station: "table",
    x: -2.9,
    y: 0.0,
    z: -3.7,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E8BA96",
      hairHex: "#7A5233",
      shirtHex: "#4D6A4C",
      pantsHex: "#332E29",
      accentHex: "#C9A154",
      hairStyle: "cap",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "table2-bruiser-3",
    name: "Diesel",
    archetype: "bruiser",
    station: "table",
    x: 1.6,
    y: 0.0,
    z: -5.75,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C9926C",
      hairHex: "#1C1816",
      shirtHex: "#28282B",
      vestHex: "#4A1C1C",
      pantsHex: "#1F242B",
      accentHex: "#D93829",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: true,
    },
  },
  {
    id: "table2-patron-4",
    name: "Garth",
    archetype: "patron",
    station: "table",
    x: 1.6,
    y: 0.0,
    z: -3.05,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E2B28D",
      hairHex: "#3E2C20",
      shirtHex: "#87633C",
      pantsHex: "#2B3748",
      accentHex: "#B54132",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "table3-biker-5",
    name: "Viper",
    archetype: "biker",
    station: "table",
    x: 5.6,
    y: 0.0,
    z: -1.9,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#BA805B",
      hairHex: "#1A1715",
      shirtHex: "#30262A",
      vestHex: "#1A1A1D",
      pantsHex: "#242A33",
      accentHex: "#CC2424",
      hairStyle: "mohawk",
      hasBeard: false,
      hasShades: true,
    },
  },

  // ---- Band Stage (3, Y = 0.55) ----
  {
    id: "band-singer",
    name: "Johnny Riff",
    archetype: "band",
    station: "stage",
    x: 8.6,
    y: BAR_STAGE_HEIGHT,
    z: -5.2,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E8BC98",
      hairHex: "#1E1918",
      shirtHex: "#1E2229",
      vestHex: "#7A1822",
      pantsHex: "#1B1D22",
      accentHex: "#1CA8FF",
      hairStyle: "mohawk",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "band-guitar",
    name: "Axel",
    archetype: "band",
    station: "stage",
    x: 9.6,
    y: BAR_STAGE_HEIGHT,
    z: -3.7,
    yaw: -Math.PI * 0.65,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D9A47F",
      hairHex: "#96632E",
      shirtHex: "#2D3648",
      pantsHex: "#1F2229",
      accentHex: "#D63A32",
      hairStyle: "ponytail",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "band-bass",
    name: "Thump",
    archetype: "band",
    station: "stage",
    x: 9.4,
    y: BAR_STAGE_HEIGHT,
    z: -6.7,
    yaw: -Math.PI * 0.35,
    initialWeapon: "fists",
    palette: {
      skinHex: "#B57B56",
      hairHex: "#1B1817",
      shirtHex: "#42273B",
      pantsHex: "#232730",
      accentHex: "#E09A3E",
      hairStyle: "beanie",
      hasBeard: true,
      hasShades: true,
    },
  },

  // ---- Mezzanine Balcony (4, Y = 3.20) ----
  {
    id: "mezz-biker-1",
    name: "Cinder",
    archetype: "biker",
    station: "mezzanine",
    x: -4.2,
    y: BAR_MEZZANINE_Y,
    z: 6.8,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E0AE88",
      hairHex: "#36251C",
      shirtHex: "#4F2C24",
      vestHex: "#1F1E20",
      pantsHex: "#293545",
      accentHex: "#D13B2E",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "mezz-patron-2",
    name: "Skeeter",
    archetype: "patron",
    station: "mezzanine",
    x: 2.4,
    y: BAR_MEZZANINE_Y,
    z: 6.9,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#EBC09D",
      hairHex: "#8C633A",
      shirtHex: "#4E5C3E",
      pantsHex: "#332E29",
      accentHex: "#D9AD5B",
      hairStyle: "cap",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "mezz-bruiser-3",
    name: "Crusher",
    archetype: "bruiser",
    station: "mezzanine",
    x: 8.6,
    y: BAR_MEZZANINE_Y,
    z: 7.0,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C78E67",
      hairHex: "#201B19",
      shirtHex: "#292E36",
      vestHex: "#331D1A",
      pantsHex: "#1F242B",
      accentHex: "#C92828",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: true,
    },
  },
  {
    id: "mezz-biker-4",
    name: "Blade",
    archetype: "biker",
    station: "mezzanine",
    x: -10.3,
    y: BAR_MEZZANINE_Y,
    z: 0.6,
    yaw: Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DDA67F",
      hairHex: "#1F1A18",
      shirtHex: "#2E2930",
      vestHex: "#18181A",
      pantsHex: "#29313D",
      accentHex: "#BF2626",
      hairStyle: "short",
      hasBeard: true,
      hasShades: true,
    },
  },

  // ---- Backroom / Kitchen (2): Kitchen Bruiser + Boss "Big Red" ----
  {
    id: "kitchen-bruiser",
    name: "Butch",
    archetype: "bruiser",
    station: "backroom",
    x: -2.2,
    y: 0.0,
    z: 11.6,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DFA984",
      hairHex: "#382820",
      shirtHex: "#DCD5C6",
      pantsHex: "#2B2D33",
      accentHex: "#9E1C1C",
      hairStyle: "short",
      hasBeard: true,
      hasShades: false,
      hasApron: true,
    },
  },
  {
    id: "boss-big-red",
    name: "Big Red",
    archetype: "boss",
    station: "backroom",
    x: 1.2,
    y: 0.0,
    z: 12.2,
    yaw: Math.PI,
    initialWeapon: "katana",
    palette: {
      skinHex: "#D69A72",
      hairHex: "#8C2214",
      shirtHex: "#1B191B",
      vestHex: "#9E1218",
      pantsHex: "#1B1E24",
      accentHex: "#FF2A2A",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: true,
    },
  },
];

// ============================================================================
// Initial World Weapon Pickups (22 Curated Biker Bar Placements)
// ============================================================================

export interface WorldWeaponSpawn {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly isMooseMachete?: boolean;
}

export const WORLD_WEAPON_SPAWNS: readonly WorldWeaponSpawn[] = [
  // Island bar counter bottles (4), loose bar stools (2), and behind-bar pump shotgun (1)
  {
    id: "wp-bar-shotgun",
    weaponId: "shotgun",
    x: -6.5,
    y: 0.0,
    z: -1.6,
    yaw: 0.2,
  },
  {
    id: "wp-bar-bottle-1",
    weaponId: "beer-bottle",
    x: -3.55,
    y: BAR_COUNTER_HEIGHT,
    z: -2.2,
    yaw: 0.2,
  },
  {
    id: "wp-bar-bottle-2",
    weaponId: "beer-bottle",
    x: -3.55,
    y: BAR_COUNTER_HEIGHT,
    z: -0.6,
    yaw: 1.1,
  },
  {
    id: "wp-bar-bottle-3",
    weaponId: "beer-bottle",
    x: -3.55,
    y: BAR_COUNTER_HEIGHT,
    z: 1.0,
    yaw: 2.3,
  },
  {
    id: "wp-bar-bottle-4",
    weaponId: "beer-bottle",
    x: -5.4,
    y: BAR_COUNTER_HEIGHT,
    z: -2.75,
    yaw: 0.6,
  },
  { id: "wp-bar-stool-1", weaponId: "bar-stool", x: -2.45, y: 0.0, z: -0.7, yaw: 0.4 },
  { id: "wp-bar-stool-2", weaponId: "bar-stool", x: -2.45, y: 0.0, z: 1.5, yaw: 1.2 },

  // Pool tables cues (3)
  {
    id: "wp-pool-cue-1",
    weaponId: "pool-cue",
    x: -0.55,
    y: BAR_POOL_TABLE_HEIGHT,
    z: 2.6,
    yaw: 0.25,
  },
  {
    id: "wp-pool-cue-2",
    weaponId: "pool-cue",
    x: 1.4,
    y: BAR_POOL_TABLE_HEIGHT,
    z: 2.6,
    yaw: -0.35,
  },
  { id: "wp-pool-cue-3", weaponId: "pool-cue", x: 3.1, y: BAR_POOL_TABLE_HEIGHT, z: 2.6, yaw: 0.8 },

  // Main floor tables: bottles (4), chairs (3), baseball bat (1)
  {
    id: "wp-t1-bottle-1",
    weaponId: "beer-bottle",
    x: -4.2,
    y: BAR_TABLE_HEIGHT,
    z: -5.0,
    yaw: 0.4,
  },
  {
    id: "wp-t1-bottle-2",
    weaponId: "beer-bottle",
    x: -2.9,
    y: BAR_TABLE_HEIGHT,
    z: -5.0,
    yaw: 1.9,
  },
  { id: "wp-t2-bottle-1", weaponId: "beer-bottle", x: 1.2, y: BAR_TABLE_HEIGHT, z: -4.4, yaw: 0.9 },
  { id: "wp-t3-bottle-1", weaponId: "beer-bottle", x: 5.5, y: BAR_TABLE_HEIGHT, z: -0.6, yaw: 2.4 },
  { id: "wp-t1-chair-1", weaponId: "wooden-chair", x: -4.2, y: 0.0, z: -3.7, yaw: Math.PI },
  { id: "wp-t2-chair-1", weaponId: "wooden-chair", x: 2.5, y: 0.0, z: -5.7, yaw: 0.1 },
  { id: "wp-t3-chair-1", weaponId: "wooden-chair", x: 5.6, y: 0.0, z: 0.7, yaw: Math.PI },
  { id: "wp-t2-bat", weaponId: "baseball-bat", x: 3.45, y: 0.0, z: -4.4, yaw: 0.3 },

  // Mezzanine balcony bottle + baseball bat
  {
    id: "wp-mezz-bottle",
    weaponId: "beer-bottle",
    x: -0.5,
    y: BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT,
    z: 7.2,
    yaw: 0.7,
  },
  { id: "wp-mezz-bat", weaponId: "baseball-bat", x: -10.4, y: BAR_MEZZANINE_Y, z: -1.1, yaw: 0.5 },

  // East wall Moose-Head Secret Machete (pulling ignites the Bar Brawl!)
  {
    id: "wp-moose-machete",
    weaponId: "machete",
    x: MOOSE_MACHETE_POS.x,
    y: MOOSE_MACHETE_POS.y,
    z: MOOSE_MACHETE_POS.z,
    yaw: -Math.PI / 2,
    isMooseMachete: true,
  },

  // Backroom Kitchen Cleaver on West prep counter
  { id: "wp-kitchen-cleaver", weaponId: "kitchen-cleaver", x: -4.45, y: 0.96, z: 11.4, yaw: 0.4 },
];
