export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const ARENA_MARGIN = 36;

export const PLAYER_RADIUS = 16;
export const PLAYER_SPEED = 290;
export const PLAYER_MAX_HP = 100;
export const PLAYER_INVULN_SEC = 0.65;

export const COOP_WAVE_ENEMY_MULT = 1.35;
export const COOP_BOSS_HP_MULT = 1.45;
export const COOP_PICKUP_DROP_MULT = 1.25;
export const COOP_REVIVE_RADIUS = 78;
export const COOP_REVIVE_DURATION_SEC = 2.0;
export const COOP_REVIVE_HP_RATIO = 0.4;
export const COOP_WAVE_CLEAR_REVIVE_HP_RATIO = 0.5;
export const COOP_REVIVE_INVULN_SEC = 1.5;

export interface PlayerPalette {
  readonly label: string;
  readonly fillHex: string;
  readonly strokeHex: string;
  readonly accentHex: string;
}

export const PLAYER_PALETTES: readonly [PlayerPalette, PlayerPalette] = [
  {
    label: "P1",
    fillHex: "#22c55e",
    strokeHex: "#dcfce7",
    accentHex: "#4ade80",
  },
  {
    label: "P2",
    fillHex: "#0284c7",
    strokeHex: "#bae6fd",
    accentHex: "#38bdf8",
  },
];

export const DASH_SPEED = 780;
export const DASH_DURATION_SEC = 0.16;
export const DASH_INVULN_SEC = 0.22;
export const DASH_COOLDOWN_SEC = 1.1;
export const DASH_SHOCKWAVE_RADIUS = 95;
export const DASH_SHOCKWAVE_DAMAGE = 45;

const PISTOL_COOLDOWN_SEC = 0.14;
const PISTOL_BULLET_SPEED = 880;
const PISTOL_DAMAGE = 25;
const PISTOL_SHAKE_INTENSITY = 3.5;
const PISTOL_SHAKE_DURATION_MS = 75;
const PISTOL_RECOIL_PER_SHOT = 0.22;
const PISTOL_RECOIL_RECOVERY_PER_SEC = 1.45;
const PISTOL_MAX_SPREAD_RAD = 0.14;
export const GAMEPAD_RETICLE_DISTANCE = 220;
export const GAMEPAD_AIM_THRESHOLD = 0.15;
export const GAMEPAD_AIM_SMOOTH_SPEED = 10.5;
export const GAMEPAD_AIM_MAX_TURN_RATE_RAD_PER_SEC = 9.5;

export const ACTIVE_RELOAD_SWEET_START = 0.52;
export const ACTIVE_RELOAD_SWEET_END = 0.72;
export const ACTIVE_RELOAD_JAM_PENALTY_SEC = 0.35;
export const AMPED_DAMAGE_MULT = 1.35;
export const STEADY_HANDS_RECOIL_MULT = 0.5;
export const SCAVENGER_DROP_CHANCE_MULT = 2;
export const QUICK_HANDS_RELOAD_MULT = 0.5;
export const QUICK_HANDS_AUTO_PERFECT_CHANCE = 0.5;

export const BEAT_DAMAGE_MULT = 1.15;
export const BEAT_INTENSITY_BONUS = 0.04;
export const BEAT_STREAK_CHARGE_BONUS = 0.025;
export const BEAT_STREAK_MILESTONE = 4;
export const BEAT_STREAK_MILESTONE_CHARGE = 0.05;
export const SHOTGUN_KICKBACK_SPEED = 175;

export const OVERDRIVE_THRESHOLD = 0.85;
export const OVERDRIVE_DAMAGE_MULT = 1.2;
export const OVERDRIVE_FIRE_RATE_MULT = 1.25;
export const AMP_SHOCKWAVE_RADIUS = 260;
export const AMP_SHOCKWAVE_DAMAGE = 75;
export const AMP_SHOCKWAVE_KNOCKBACK = 460;

export const COMBO_DECAY_SEC = 3.5;
export const HITSTOP_BIG_KILL_SEC = 0.032;

export const MAX_GRENADES = 3;
export const GRENADE_THROW_SPEED = 520;
export const GRENADE_DRAG = 3.6;
export const GRENADE_FUSE_SEC = 1.5;
export const GRENADE_RADIUS = 155;
export const GRENADE_DAMAGE = 120;
export const GRENADE_SHAKE_INTENSITY = 14;
export const GRENADE_SHAKE_DURATION_MS = 260;

export const SPAWN_TELEGRAPH_SEC = 1.0;
export const WAVE_BREATHER_SEC = 2.0;
export const PERK_SELECT_LOCKOUT_SEC = 0.65;
export const GAME_OVER_LOCKOUT_SEC = 0.35;

export const PICKUP_DROP_CHANCE = 0.1;
export const PICKUP_HEALTH_AMOUNT = 25;
export const PICKUP_LIFETIME_SEC = 11;
export const PICKUP_COLLECT_RADIUS = 30;
export const PICKUP_MAGNET_RADIUS = 135;
export const PICKUP_MAGNET_SPEED = 290;
export const PICKUP_BLINK_THRESHOLD_SEC = 2.5;

export const SHELL_CASING_LIFETIME_SEC = 7;
export const MAX_SHELL_CASINGS = 60;
export const MAX_HIT_PARTICLES = 96;
export const MAX_VFX_ENTITIES = 64;
export const MAX_FLOATING_TEXTS = 12;
export const MAX_SCORCH_MARKS = 18;

export const AMP_PILLAR_HALF_SIZE = 24;
export const AMP_PILLAR_ARC_RADIUS = 260;
export const AMP_PILLAR_ARC_DAMAGE = 55;
export const AMP_PILLAR_ARC_MAX_TARGETS = 3;
export const AMP_PILLAR_ARC_COOLDOWN_SEC = 3.0;
export const AMP_PILLAR_POSITIONS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 310, y: 210 },
  { x: 970, y: 210 },
  { x: 310, y: 510 },
  { x: 970, y: 510 },
];

export const STAGE_FLAME_VENT_SLOTS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 420, y: ARENA_MARGIN + 34 },
  { x: 860, y: ARENA_MARGIN + 34 },
  { x: 420, y: ARENA_HEIGHT - ARENA_MARGIN - 34 },
  { x: 860, y: ARENA_HEIGHT - ARENA_MARGIN - 34 },
  { x: ARENA_MARGIN + 34, y: 360 },
  { x: ARENA_WIDTH - ARENA_MARGIN - 34, y: 360 },
];
export const FLAME_VENT_RADIUS = 58;
export const FLAME_VENT_TELEGRAPH_SEC = 1.0;
export const FLAME_VENT_ACTIVE_SEC = 0.65;
export const FLAME_VENT_ENEMY_DAMAGE = 65;
export const FLAME_VENT_PLAYER_DAMAGE = 16;

export const MORTAR_RADIUS = 72;
export const MORTAR_TELEGRAPH_SEC = 0.95;
export const MORTAR_ACTIVE_SEC = 0.45;
export const MORTAR_PLAYER_DAMAGE = 20;
export const MORTAR_ENEMY_DAMAGE = 55;

export const PYRO_BARREL_RADIUS = 17;
export const PYRO_BARREL_HP = 30;
export const PYRO_BARREL_BLAST_RADIUS = 160;
export const PYRO_BARREL_BLAST_DAMAGE = 140;
export const PYRO_BARREL_SLOTS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 470, y: 170 },
  { x: 810, y: 550 },
  { x: 215, y: 360 },
  { x: 1065, y: 360 },
];

export type WeaponId = "pistol" | "shotgun" | "smg" | "assault_rifle" | "railgun";

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  "pistol",
  "shotgun",
  "smg",
  "assault_rifle",
  "railgun",
];

export interface WeaponStats {
  readonly id: WeaponId;
  readonly name: string;
  readonly magSize: number;
  readonly fireCooldownSec: number;
  readonly bulletSpeed: number;
  readonly damage: number;
  readonly pellets: number;
  readonly baseSpreadRad: number;
  readonly maxRecoilSpreadRad: number;
  readonly recoilPerShot: number;
  readonly recoilRecoveryPerSec: number;
  readonly reloadDurationSec: number;
  readonly pierce: number;
  readonly knockback: number;
  readonly shakeIntensity: number;
  readonly shakeDurationMs: number;
  readonly autoFire: boolean;
  readonly unlockWave: number;
  readonly colorHex: string;
}

export const WEAPON_STATS: Readonly<Record<WeaponId, WeaponStats>> = {
  pistol: {
    id: "pistol",
    name: "HEAVY PISTOL",
    magSize: 12,
    fireCooldownSec: PISTOL_COOLDOWN_SEC,
    bulletSpeed: PISTOL_BULLET_SPEED,
    damage: PISTOL_DAMAGE,
    pellets: 1,
    baseSpreadRad: 0,
    maxRecoilSpreadRad: PISTOL_MAX_SPREAD_RAD,
    recoilPerShot: PISTOL_RECOIL_PER_SHOT,
    recoilRecoveryPerSec: PISTOL_RECOIL_RECOVERY_PER_SEC,
    reloadDurationSec: 1.05,
    pierce: 0,
    knockback: 130,
    shakeIntensity: PISTOL_SHAKE_INTENSITY,
    shakeDurationMs: PISTOL_SHAKE_DURATION_MS,
    autoFire: false,
    unlockWave: 1,
    colorHex: "#fde047",
  },
  shotgun: {
    id: "shotgun",
    name: "SAWED-OFF",
    magSize: 4,
    fireCooldownSec: 0.48,
    bulletSpeed: 760,
    damage: 18,
    pellets: 5,
    baseSpreadRad: 0.22,
    maxRecoilSpreadRad: 0.1,
    recoilPerShot: 0.45,
    recoilRecoveryPerSec: PISTOL_RECOIL_RECOVERY_PER_SEC,
    reloadDurationSec: 1.3,
    pierce: 0,
    knockback: 220,
    shakeIntensity: 7.5,
    shakeDurationMs: 125,
    autoFire: false,
    unlockWave: 2,
    colorHex: "#fb923c",
  },
  smg: {
    id: "smg",
    name: "AUTO-RIFF SMG",
    magSize: 28,
    fireCooldownSec: 0.085,
    bulletSpeed: 840,
    damage: 14,
    pellets: 1,
    baseSpreadRad: 0.04,
    maxRecoilSpreadRad: 0.32,
    recoilPerShot: 0.22,
    recoilRecoveryPerSec: 1.05,
    reloadDurationSec: 1.15,
    pierce: 0,
    knockback: 75,
    shakeIntensity: 2.2,
    shakeDurationMs: 55,
    autoFire: true,
    unlockWave: 3,
    colorHex: "#38bdf8",
  },
  assault_rifle: {
    id: "assault_rifle",
    name: "ASSAULT RIFLE",
    magSize: 20,
    fireCooldownSec: 0.17,
    bulletSpeed: 980,
    damage: 26,
    pellets: 1,
    baseSpreadRad: 0.01,
    maxRecoilSpreadRad: 0.11,
    recoilPerShot: 0.2,
    recoilRecoveryPerSec: 1.15,
    reloadDurationSec: 1.2,
    pierce: 0,
    knockback: 145,
    shakeIntensity: 3.2,
    shakeDurationMs: 65,
    autoFire: true,
    unlockWave: 4,
    colorHex: "#4ade80",
  },
  railgun: {
    id: "railgun",
    name: "AMP RAILGUN",
    magSize: 5,
    fireCooldownSec: 0.56,
    bulletSpeed: 1320,
    damage: 72,
    pellets: 1,
    baseSpreadRad: 0,
    maxRecoilSpreadRad: 0.03,
    recoilPerShot: 0.38,
    recoilRecoveryPerSec: PISTOL_RECOIL_RECOVERY_PER_SEC,
    reloadDurationSec: 1.35,
    pierce: 4,
    knockback: 260,
    shakeIntensity: 8.5,
    shakeDurationMs: 140,
    autoFire: false,
    unlockWave: 5,
    colorHex: "#f43f5e",
  },
};

export type EnemyArchetype =
  "rusher" | "shooter" | "spreader" | "brute" | "pyro" | "shielded" | "boss" | "pyro_rig";

export function isBossArchetype(archetype: EnemyArchetype): boolean {
  return archetype === "boss" || archetype === "pyro_rig";
}

export interface EnemyArchetypeStats {
  readonly hp: number;
  readonly speed: number;
  readonly radius: number;
  readonly contactDamage: number;
  readonly fireCooldownSec: number;
  readonly preferredRange: number;
  readonly scoreValue: number;
  readonly colorHex: string;
  readonly knockbackResist: number;
}

export const ENEMY_STATS: Readonly<Record<EnemyArchetype, EnemyArchetypeStats>> = {
  rusher: {
    hp: 40,
    speed: 195,
    radius: 15,
    contactDamage: 15,
    fireCooldownSec: 0,
    preferredRange: 0,
    scoreValue: 100,
    colorHex: "#ef4444",
    knockbackResist: 0,
  },
  shooter: {
    hp: 55,
    speed: 130,
    radius: 16,
    contactDamage: 12,
    fireCooldownSec: 1.55,
    preferredRange: 300,
    scoreValue: 150,
    colorHex: "#f97316",
    knockbackResist: 0.2,
  },
  spreader: {
    hp: 75,
    speed: 100,
    radius: 19,
    contactDamage: 16,
    fireCooldownSec: 2.15,
    preferredRange: 340,
    scoreValue: 225,
    colorHex: "#a855f7",
    knockbackResist: 0.35,
  },
  brute: {
    hp: 150,
    speed: 95,
    radius: 24,
    contactDamage: 26,
    fireCooldownSec: 0,
    preferredRange: 0,
    scoreValue: 300,
    colorHex: "#b91c1c",
    knockbackResist: 0.72,
  },
  pyro: {
    hp: 45,
    speed: 165,
    radius: 16,
    contactDamage: 20,
    fireCooldownSec: 0,
    preferredRange: 0,
    scoreValue: 200,
    colorHex: "#eab308",
    knockbackResist: 0.15,
  },
  shielded: {
    hp: 95,
    speed: 112,
    radius: 20,
    contactDamage: 18,
    fireCooldownSec: 0,
    preferredRange: 0,
    scoreValue: 275,
    colorHex: "#06b6d4",
    knockbackResist: 0.6,
  },
  boss: {
    hp: 750,
    speed: 88,
    radius: 40,
    contactDamage: 32,
    fireCooldownSec: 1.45,
    preferredRange: 260,
    scoreValue: 1500,
    colorHex: "#dc2626",
    knockbackResist: 0.92,
  },
  pyro_rig: {
    hp: 820,
    speed: 74,
    radius: 38,
    contactDamage: 30,
    fireCooldownSec: 1.75,
    preferredRange: 340,
    scoreValue: 1800,
    colorHex: "#ea580c",
    knockbackResist: 0.94,
  },
};
