export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const ARENA_MARGIN = 36;

export const PLAYER_RADIUS = 16;
export const PLAYER_SPEED = 290;
export const PLAYER_MAX_HP = 100;
export const PLAYER_INVULN_SEC = 0.65;

export const PISTOL_COOLDOWN_SEC = 0.13;
export const PISTOL_BULLET_SPEED = 860;
export const PISTOL_DAMAGE = 25;
export const PISTOL_SHAKE_INTENSITY = 3.5;
export const PISTOL_SHAKE_DURATION_MS = 75;
export const PISTOL_RECOIL_PER_SHOT = 0.24;
export const PISTOL_RECOIL_RECOVERY_PER_SEC = 1.35;
export const PISTOL_MAX_SPREAD_RAD = 0.14;
export const GAMEPAD_RETICLE_DISTANCE = 220;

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

export const PICKUP_DROP_CHANCE = 0.22;
export const PICKUP_HEALTH_AMOUNT = 25;
export const PICKUP_LIFETIME_SEC = 10;
export const PICKUP_COLLECT_RADIUS = 28;

export const SHELL_CASING_LIFETIME_SEC = 7;
export const MAX_SHELL_CASINGS = 60;
export const MAX_HIT_PARTICLES = 120;

export type EnemyArchetype = "rusher" | "shooter" | "spreader" | "brute";

export interface EnemyArchetypeStats {
  readonly hp: number;
  readonly speed: number;
  readonly radius: number;
  readonly contactDamage: number;
  readonly fireCooldownSec: number;
  readonly preferredRange: number;
  readonly scoreValue: number;
  readonly colorHex: string;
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
  },
};
