import { clamp, finiteOrZero } from "../../shared/gameMath.ts";
import {
  BOSS_PIT_PLAYER_START_POS,
  DAZE_BASE_DURATION_SEC,
  DAZE_HP_THRESHOLD,
  IMP_HEIGHT,
  IMP_MAX_HP,
  IMP_PROJECTILE_DAMAGE,
  IMP_PROJECTILE_SPEED,
  IMP_RADIUS,
  IMP_SPEED,
  KNIGHT_HEIGHT,
  KNIGHT_MAX_HP,
  KNIGHT_MELEE_DAMAGE,
  KNIGHT_RADIUS,
  KNIGHT_SPEED,
  PLAYER_START_POS,
  SHIELD_THROW_EMBED_SEC,
  TOTAL_WAVES,
  WAVE_SPAWNS,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import {
  getBaseFloorY,
  resolveCircleArenaAndObstacles,
  type ZoneGateState,
} from "./simGeometry.ts";
import type {
  BossPhase,
  EnemyAiState,
  EnemyKind,
  EnemyState,
  EnemyTier,
  ProjectileKind,
  Vec3,
  WaveSpawnEntry,
} from "./types.ts";

export interface EnemyArchetypeDef {
  readonly kind: EnemyKind;
  readonly displayName: string;
  readonly tier: EnemyTier;
  readonly maxHp: number;
  readonly metalArmor: number;
  readonly energyShield: number;
  readonly maxStagger: number;
  readonly speed: number;
  readonly radius: number;
  readonly height: number;
  readonly engageRange: number;
  readonly windupSec: number;
  readonly scoreValue: number;
  readonly goldDrop: number;
  readonly canEmbedShieldSec: number; // 0 = cleave kill, 2.5 = heavy, 1.5 = boss
}

export interface EnemyProjectileSpec {
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly damage: number;
  readonly radiusOverride?: number;
}

interface PatternShotDef {
  readonly angleOffsetRad: number;
  readonly kind: ProjectileKind;
  readonly damage: number;
}

const DEFAULT_FACE_TARGET_X = 0;
const DEFAULT_FACE_TARGET_Z = 11;
const MIN_PROJECTILE_SPEED_SCALE = 0.4;
const MAX_PROJECTILE_SPEED_SCALE = 2.5;
const BOSS_PHASE_2_THRESHOLD = 0.66;
const BOSS_PHASE_3_THRESHOLD = 0.33;
const BOSS_SHIELD_EMBED_SEC = 1.5;
const DEFAULT_STAGGER_SEC = 2.0;
const DEFAULT_ATTACK_SEC = 0.35;
const ANTI_SOFTLOCK_MAX_ALIVE = 10;
const ANTI_SOFTLOCK_BOSS_COOLDOWN_SEC = 10.0;
const ANTI_SOFTLOCK_STARVED_COOLDOWN_SEC = 6.0;
const ANTI_SOFTLOCK_HEAVY_COOLDOWN_SEC = 10.0;
const ANTI_SOFTLOCK_LOW_HP_RATIO = 0.4;
const ANTI_SOFTLOCK_LOW_AMMO_RATIO = 0.25;

const EMPTY_PROJECTILES: readonly EnemyProjectileSpec[] = Object.freeze([]);
const EMPTY_SPAWNS: readonly WaveSpawnEntry[] = Object.freeze([]);

// Pre-allocated scratch point for obstacle-safe spawn placement
const spawnScratchXZ = { x: 0, z: 0 };

// Safe perimeter flank coordinates clear of pillars, barricades, and battlements per siege zone
const ANTI_SOFTLOCK_VIADUCT_SPOTS: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([-9.0, 26.0] as const),
  Object.freeze([9.0, 26.0] as const),
  Object.freeze([-9.0, 34.0] as const),
  Object.freeze([9.0, 34.0] as const),
]);

const ANTI_SOFTLOCK_FLANK_SPOTS: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([-14.5, -4.0] as const),
  Object.freeze([14.5, -4.0] as const),
  Object.freeze([-14.0, 5.5] as const),
  Object.freeze([14.0, 5.5] as const),
]);

const ANTI_SOFTLOCK_BOSS_PIT_SPOTS: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([-12.5, -39.0] as const),
  Object.freeze([12.5, -39.0] as const),
  Object.freeze([-12.5, -49.0] as const),
  Object.freeze([12.5, -49.0] as const),
]);

// Readable 1993-style horizontal projectile weave patterns (zero per-call pattern allocation)
const IMP_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.26, kind: "red-fire", damage: Math.round(IMP_PROJECTILE_DAMAGE * 0.85) },
  { angleOffsetRad: 0, kind: "green-surge", damage: IMP_PROJECTILE_DAMAGE },
  { angleOffsetRad: 0.26, kind: "red-fire", damage: Math.round(IMP_PROJECTILE_DAMAGE * 0.85) },
]);

const IMP_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.26, kind: "red-fire", damage: IMP_PROJECTILE_DAMAGE },
  { angleOffsetRad: 0, kind: "red-fire", damage: IMP_PROJECTILE_DAMAGE },
  { angleOffsetRad: 0.26, kind: "red-fire", damage: IMP_PROJECTILE_DAMAGE },
]);

const METAL_SOLDIER_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.24, kind: "red-fire", damage: 14 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 18 },
  { angleOffsetRad: 0.24, kind: "red-fire", damage: 14 },
]);

const METAL_SOLDIER_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.1, kind: "red-fire", damage: 15 },
  { angleOffsetRad: 0.1, kind: "red-fire", damage: 15 },
]);

const ENERGY_SOLDIER_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.24, kind: "plasma-enemy", damage: 14 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 18 },
  { angleOffsetRad: 0.24, kind: "plasma-enemy", damage: 14 },
]);

const ENERGY_SOLDIER_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.16, kind: "plasma-enemy", damage: 14 },
  { angleOffsetRad: 0, kind: "plasma-enemy", damage: 14 },
  { angleOffsetRad: 0.16, kind: "plasma-enemy", damage: 14 },
]);

const KNIGHT_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: 0, kind: "green-surge", damage: KNIGHT_MELEE_DAMAGE },
]);

const KNIGHT_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.28, kind: "red-fire", damage: 22 },
  { angleOffsetRad: 0, kind: "red-fire", damage: 22 },
  { angleOffsetRad: 0.28, kind: "red-fire", damage: 22 },
]);

const MANCUBUS_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.44, kind: "red-fire", damage: 18 },
  { angleOffsetRad: -0.22, kind: "red-fire", damage: 18 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 24 },
  { angleOffsetRad: 0.22, kind: "red-fire", damage: 18 },
  { angleOffsetRad: 0.44, kind: "red-fire", damage: 18 },
]);

const MANCUBUS_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.44, kind: "red-fire", damage: 20 },
  { angleOffsetRad: -0.22, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0.22, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0.44, kind: "red-fire", damage: 20 },
]);

const LEADER_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.28, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 26 },
  { angleOffsetRad: 0.28, kind: "red-fire", damage: 20 },
]);

const LEADER_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.33, kind: "red-fire", damage: 20 },
  { angleOffsetRad: -0.11, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0.11, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0.33, kind: "red-fire", damage: 20 },
]);

const VAGARY_P1_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.3, kind: "acid-glob", damage: 18 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 26 },
  { angleOffsetRad: 0.3, kind: "acid-glob", damage: 18 },
]);

const VAGARY_P1_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.32, kind: "acid-glob", damage: 18 },
  { angleOffsetRad: 0, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: 0.32, kind: "acid-glob", damage: 18 },
]);

const VAGARY_P2_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.48, kind: "acid-glob", damage: 18 },
  { angleOffsetRad: -0.24, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 28 },
  { angleOffsetRad: 0.24, kind: "red-fire", damage: 20 },
  { angleOffsetRad: 0.48, kind: "acid-glob", damage: 18 },
]);

const VAGARY_P2_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.42, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: -0.14, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: 0.14, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: 0.42, kind: "acid-glob", damage: 20 },
]);

const VAGARY_P3_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.5, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: -0.25, kind: "green-surge", damage: 26 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 30 },
  { angleOffsetRad: 0.25, kind: "green-surge", damage: 26 },
  { angleOffsetRad: 0.5, kind: "acid-glob", damage: 20 },
]);

const VAGARY_P3_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.48, kind: "acid-glob", damage: 20 },
  { angleOffsetRad: -0.24, kind: "red-fire", damage: 22 },
  { angleOffsetRad: 0, kind: "acid-glob", damage: 22 },
  { angleOffsetRad: 0.24, kind: "red-fire", damage: 22 },
  { angleOffsetRad: 0.48, kind: "acid-glob", damage: 20 },
]);

const TITAN_GREEN_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.22, kind: "green-surge", damage: 36 },
  { angleOffsetRad: 0, kind: "green-surge", damage: 38 },
  { angleOffsetRad: 0.22, kind: "green-surge", damage: 36 },
]);

const TITAN_RED_PATTERN: readonly PatternShotDef[] = Object.freeze([
  { angleOffsetRad: -0.52, kind: "red-fire", damage: 32 },
  { angleOffsetRad: -0.26, kind: "red-fire", damage: 32 },
  { angleOffsetRad: 0, kind: "red-fire", damage: 34 },
  { angleOffsetRad: 0.26, kind: "red-fire", damage: 32 },
  { angleOffsetRad: 0.52, kind: "red-fire", damage: 32 },
]);

export const ENEMY_ARCHETYPES: Readonly<Record<EnemyKind, EnemyArchetypeDef>> = Object.freeze({
  "imp-stalker": Object.freeze({
    kind: "imp-stalker",
    displayName: "IMP STALKER",
    tier: "fodder",
    maxHp: IMP_MAX_HP,
    metalArmor: 0,
    energyShield: 0,
    maxStagger: 0,
    speed: IMP_SPEED,
    radius: IMP_RADIUS,
    height: IMP_HEIGHT,
    engageRange: 24,
    windupSec: 0.65,
    scoreValue: 100,
    goldDrop: 10,
    canEmbedShieldSec: 0,
  }),
  "shield-soldier-metal": Object.freeze({
    kind: "shield-soldier-metal",
    displayName: "IRON SHIELD TROOPER",
    tier: "fodder",
    maxHp: 90,
    metalArmor: 85,
    energyShield: 0,
    maxStagger: 0,
    speed: 4.0,
    radius: 0.7,
    height: 1.85,
    engageRange: 20,
    windupSec: 0.68,
    scoreValue: 140,
    goldDrop: 15,
    canEmbedShieldSec: 0,
  }),
  "shield-soldier-energy": Object.freeze({
    kind: "shield-soldier-energy",
    displayName: "PLASMA SHIELD TROOPER",
    tier: "fodder",
    maxHp: 85,
    metalArmor: 0,
    energyShield: 95,
    maxStagger: 0,
    speed: 4.1,
    radius: 0.7,
    height: 1.85,
    engageRange: 21,
    windupSec: 0.66,
    scoreValue: 150,
    goldDrop: 15,
    canEmbedShieldSec: 0,
  }),
  "hell-knight": Object.freeze({
    kind: "hell-knight",
    displayName: "HELL KNIGHT",
    tier: "heavy",
    maxHp: KNIGHT_MAX_HP,
    metalArmor: 110,
    energyShield: 0,
    maxStagger: 120,
    speed: KNIGHT_SPEED,
    radius: KNIGHT_RADIUS,
    height: KNIGHT_HEIGHT,
    engageRange: 3.4,
    windupSec: 0.55,
    scoreValue: 350,
    goldDrop: 30,
    canEmbedShieldSec: SHIELD_THROW_EMBED_SEC,
  }),
  mancubus: Object.freeze({
    kind: "mancubus",
    displayName: "MANCUBUS",
    tier: "heavy",
    maxHp: 380,
    metalArmor: 160,
    energyShield: 0,
    maxStagger: 160,
    speed: 3.4,
    radius: 1.25,
    height: 3.25,
    engageRange: 22,
    windupSec: 0.72,
    scoreValue: 450,
    goldDrop: 40,
    canEmbedShieldSec: SHIELD_THROW_EMBED_SEC,
  }),
  "leader-demon": Object.freeze({
    kind: "leader-demon",
    displayName: "LEADER DEMON",
    tier: "super-heavy",
    maxHp: 520,
    metalArmor: 200,
    energyShield: 0,
    maxStagger: 200,
    speed: 4.8,
    radius: 1.15,
    height: 3.2,
    engageRange: 20,
    windupSec: 0.62,
    scoreValue: 800,
    goldDrop: 75,
    canEmbedShieldSec: SHIELD_THROW_EMBED_SEC,
  }),
  "vagary-champion": Object.freeze({
    kind: "vagary-champion",
    displayName: "VAGARY CHAMPION",
    tier: "boss",
    maxHp: 1400,
    metalArmor: 260,
    energyShield: 0,
    maxStagger: 320,
    speed: 4.5,
    radius: 1.85,
    height: 4.5,
    engageRange: 26,
    windupSec: 0.7,
    scoreValue: 2500,
    goldDrop: 150,
    canEmbedShieldSec: BOSS_SHIELD_EMBED_SEC,
  }),
  "hell-titan": Object.freeze({
    kind: "hell-titan",
    displayName: "HELL TITAN",
    tier: "titan",
    maxHp: 2200,
    metalArmor: 0,
    energyShield: 0,
    maxStagger: 400,
    speed: 3.2,
    radius: 3.2,
    height: 18.0,
    engageRange: 14,
    windupSec: 0.85,
    scoreValue: 5000,
    goldDrop: 250,
    canEmbedShieldSec: 0,
  }),
});

export const ENCOUNTER_WAVES: readonly (readonly WaveSpawnEntry[])[] = WAVE_SPAWNS;

export function createEnemyState(
  id: number,
  kind: EnemyKind,
  x: number,
  z: number,
  aiState: EnemyAiState,
  moraleLinkGroupId: number | null,
  spawnIndex: number,
  zoneGates?: ZoneGateState,
): EnemyState {
  const def = ENEMY_ARCHETYPES[kind];
  const cleanX = finiteOrZero(x);
  const cleanZ = finiteOrZero(z);
  const approxY = getBaseFloorY(cleanZ);
  resolveCircleArenaAndObstacles(
    cleanX,
    cleanZ,
    approxY,
    def.radius,
    spawnScratchXZ,
    undefined,
    zoneGates,
  );
  const floorY = getBaseFloorY(spawnScratchXZ.z);

  const faceTargetZ =
    spawnScratchXZ.z > ZONE_GATE_1_Z
      ? PLAYER_START_POS.z
      : spawnScratchXZ.z < ZONE_GATE_2_Z
        ? BOSS_PIT_PLAYER_START_POS.z
        : DEFAULT_FACE_TARGET_Z;
  const yaw = Math.atan2(DEFAULT_FACE_TARGET_X - spawnScratchXZ.x, faceTargetZ - spawnScratchXZ.z);
  const staggerBucket = Math.abs(Math.floor(finiteOrZero(spawnIndex))) % 4;

  let stateTimer = 0;
  let staggerTimer = 0;
  let dazeTimer = 0;
  let hp = def.maxHp;

  if (aiState === "windup-green" || aiState === "windup-red") {
    stateTimer = def.windupSec;
  } else if (aiState === "staggered") {
    stateTimer = DEFAULT_STAGGER_SEC;
    staggerTimer = DEFAULT_STAGGER_SEC;
  } else if (aiState === "embedded") {
    const embedSec = def.canEmbedShieldSec > 0 ? def.canEmbedShieldSec : BOSS_SHIELD_EMBED_SEC;
    stateTimer = embedSec;
    staggerTimer = embedSec;
  } else if (aiState === "dazed") {
    stateTimer = DAZE_BASE_DURATION_SEC;
    dazeTimer = DAZE_BASE_DURATION_SEC;
  } else if (aiState === "attack") {
    stateTimer = DEFAULT_ATTACK_SEC;
  } else if (aiState === "dead") {
    hp = 0;
    stateTimer = 0;
  } else if (aiState === "advance") {
    stateTimer = 0.65 + staggerBucket * 0.28;
  }

  return {
    id,
    kind,
    tier: def.tier,
    x: spawnScratchXZ.x,
    y: floorY,
    z: spawnScratchXZ.z,
    yaw,
    radius: def.radius,
    height: def.height,
    hp,
    maxHp: def.maxHp,
    metalArmor: def.metalArmor,
    maxMetalArmor: def.metalArmor,
    armorHeat: 0,
    superheated: false,
    energyShield: def.energyShield,
    maxEnergyShield: def.energyShield,
    plasmaOverload: 0,
    moraleShieldActive: kind === "leader-demon" && moraleLinkGroupId !== null,
    moraleLinkGroupId,
    stagger: 0,
    maxStagger: def.maxStagger,
    bossPhase: 1,
    embeddedSpikes: 0,
    shockedTimer: 0,
    dazeTimer,
    aiState,
    stateTimer,
    hitFlashTimer: 0,
    burningTimer: 0,
    staggerTimer,
    walkPhase: 0,
  };
}

function getProjectilePattern(
  kind: EnemyKind,
  bossPhase: BossPhase,
  isGreenAttack: boolean,
): readonly PatternShotDef[] {
  switch (kind) {
    case "imp-stalker":
      return isGreenAttack ? IMP_GREEN_PATTERN : IMP_RED_PATTERN;
    case "shield-soldier-metal":
      return isGreenAttack ? METAL_SOLDIER_GREEN_PATTERN : METAL_SOLDIER_RED_PATTERN;
    case "shield-soldier-energy":
      return isGreenAttack ? ENERGY_SOLDIER_GREEN_PATTERN : ENERGY_SOLDIER_RED_PATTERN;
    case "hell-knight":
      return isGreenAttack ? KNIGHT_GREEN_PATTERN : KNIGHT_RED_PATTERN;
    case "mancubus":
      return isGreenAttack ? MANCUBUS_GREEN_PATTERN : MANCUBUS_RED_PATTERN;
    case "leader-demon":
      return isGreenAttack ? LEADER_GREEN_PATTERN : LEADER_RED_PATTERN;
    case "vagary-champion":
      if (bossPhase === 3) {
        return isGreenAttack ? VAGARY_P3_GREEN_PATTERN : VAGARY_P3_RED_PATTERN;
      }
      if (bossPhase === 2) {
        return isGreenAttack ? VAGARY_P2_GREEN_PATTERN : VAGARY_P2_RED_PATTERN;
      }
      return isGreenAttack ? VAGARY_P1_GREEN_PATTERN : VAGARY_P1_RED_PATTERN;
    case "hell-titan":
      return isGreenAttack ? TITAN_GREEN_PATTERN : TITAN_RED_PATTERN;
  }
}

function getBaseProjectileSpeed(kind: EnemyKind, bossPhase: BossPhase): number {
  switch (kind) {
    case "imp-stalker":
      return IMP_PROJECTILE_SPEED;
    case "shield-soldier-metal":
      return 16.0;
    case "shield-soldier-energy":
      return 17.5;
    case "hell-knight":
      return 18.0;
    case "mancubus":
      return 13.5;
    case "leader-demon":
      return 16.0;
    case "vagary-champion":
      return 15.0 * (bossPhase === 3 ? 1.24 : bossPhase === 2 ? 1.12 : 1.0);
    case "hell-titan":
      return 17.0 * (bossPhase === 3 ? 1.2 : bossPhase === 2 ? 1.1 : 1.0);
  }
}

export function buildEnemyAttackProjectiles(
  enemy: EnemyState,
  targetPos: Vec3,
  isGreenAttack: boolean,
  projectileSpeedScale: number,
): readonly EnemyProjectileSpec[] {
  if (enemy.aiState === "dead" || enemy.hp <= 0) {
    return EMPTY_PROJECTILES;
  }

  const rawScale =
    Number.isFinite(projectileSpeedScale) && projectileSpeedScale > 0 ? projectileSpeedScale : 1;
  const speedScale = clamp(rawScale, MIN_PROJECTILE_SPEED_SCALE, MAX_PROJECTILE_SPEED_SCALE);
  const speed = getBaseProjectileSpeed(enemy.kind, enemy.bossPhase) * speedScale;
  const pattern = getProjectilePattern(enemy.kind, enemy.bossPhase, isGreenAttack);

  const tx = finiteOrZero(targetPos.x);
  const ty = finiteOrZero(targetPos.y);
  const tz = finiteOrZero(targetPos.z);

  const toX = tx - enemy.x;
  const toZ = tz - enemy.z;
  const distXZ = Math.hypot(toX, toZ);
  const baseYaw = distXZ > 1e-4 ? Math.atan2(toX, toZ) : enemy.yaw;

  const muzzleDist = enemy.radius + 0.25;
  const muzzleHeightFrac =
    enemy.kind === "hell-titan"
      ? 0.58
      : enemy.kind === "vagary-champion" || enemy.kind === "mancubus"
        ? 0.62
        : 0.66;
  const startX = enemy.x + Math.sin(baseYaw) * muzzleDist;
  const startY = enemy.y + enemy.height * muzzleHeightFrac;
  const startZ = enemy.z + Math.cos(baseYaw) * muzzleDist;

  const horizDist = Math.max(1.0, Math.hypot(tx - startX, tz - startZ));
  const targetFloorY = getBaseFloorY(tz);
  const standardAimY =
    enemy.kind === "hell-titan"
      ? Math.max(ty, targetFloorY + 4.0)
      : Math.max(ty, targetFloorY + 1.15);
  const acidAimY = targetFloorY + Math.max(0.25, (ty - targetFloorY) * 0.35 + 0.25);

  const radiusOverride =
    enemy.kind === "hell-titan"
      ? 0.72
      : enemy.kind === "mancubus" || enemy.kind === "vagary-champion"
        ? 0.44
        : undefined;

  const specs: EnemyProjectileSpec[] = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const shot = pattern[i];
    if (!shot) continue;

    const shotYaw = baseYaw + shot.angleOffsetRad;
    const aimY = shot.kind === "acid-glob" ? acidAimY : standardAimY;
    const dirX = Math.sin(shotYaw) * horizDist;
    const dirY = aimY - startY;
    const dirZ = Math.cos(shotYaw) * horizDist;
    const invLen = 1 / (Math.hypot(dirX, dirY, dirZ) || 1);

    specs.push({
      kind: shot.kind,
      x: startX,
      y: startY,
      z: startZ,
      vx: dirX * invLen * speed,
      vy: dirY * invLen * speed,
      vz: dirZ * invLen * speed,
      damage: shot.damage,
      ...(radiusOverride !== undefined ? { radiusOverride } : {}),
    });
  }

  return specs;
}

export function evaluateMoraleShieldBroken(
  leader: EnemyState,
  allEnemies: readonly EnemyState[],
): boolean {
  if (leader.aiState === "dead" || leader.hp <= 0 || !leader.moraleShieldActive) {
    return false;
  }

  const groupId = leader.moraleLinkGroupId;
  if (groupId === null) {
    return true;
  }

  for (let i = 0; i < allEnemies.length; i += 1) {
    const member = allEnemies[i];
    if (!member || member.id === leader.id || member.aiState === "dead" || member.hp <= 0) {
      continue;
    }
    if (member.moraleLinkGroupId === groupId) {
      return false;
    }
  }

  return true;
}

export function evaluateBossPhaseTransition(enemy: EnemyState): {
  readonly nextPhase: BossPhase;
  readonly shifted: boolean;
  readonly refreshArmor: boolean;
} {
  if (
    (enemy.tier !== "boss" && enemy.tier !== "titan") ||
    enemy.aiState === "dead" ||
    enemy.hp <= 0 ||
    enemy.maxHp <= 0
  ) {
    return { nextPhase: enemy.bossPhase, shifted: false, refreshArmor: false };
  }

  const hpRatio = enemy.hp / enemy.maxHp;
  const targetPhase: BossPhase =
    hpRatio <= BOSS_PHASE_3_THRESHOLD ? 3 : hpRatio <= BOSS_PHASE_2_THRESHOLD ? 2 : 1;

  if (targetPhase > enemy.bossPhase) {
    return {
      nextPhase: targetPhase,
      shifted: true,
      refreshArmor: enemy.maxMetalArmor > 0,
    };
  }

  return { nextPhase: enemy.bossPhase, shifted: false, refreshArmor: false };
}

export function shouldEnterDazedState(enemy: EnemyState): boolean {
  if (
    enemy.aiState === "dead" ||
    enemy.aiState === "dazed" ||
    enemy.hp <= 0 ||
    enemy.tier === "fodder" ||
    enemy.moraleShieldActive
  ) {
    return false;
  }

  if (enemy.maxStagger > 0 && enemy.stagger >= enemy.maxStagger) {
    return true;
  }

  return enemy.maxHp > 0 && enemy.hp / enemy.maxHp <= DAZE_HP_THRESHOLD;
}

export function computeAntiSoftlockFodderSpawns(
  wave: number,
  enemies: readonly EnemyState[],
  playerHpRatio: number,
  primaryAmmoRatio: number,
  sinceLastSpawnSec: number,
): readonly WaveSpawnEntry[] {
  const cleanWave = Math.floor(finiteOrZero(wave));
  const elapsed = finiteOrZero(sinceLastSpawnSec);
  if (cleanWave >= TOTAL_WAVES || elapsed <= 0) {
    return EMPTY_SPAWNS;
  }

  let aliveTotal = 0;
  let aliveFodder = 0;
  let aliveBossOrLeader = 0;
  let aliveHeavy = 0;
  let aliveTitan = 0;

  for (let i = 0; i < enemies.length; i += 1) {
    const enemy = enemies[i];
    if (!enemy || enemy.aiState === "dead" || enemy.hp <= 0) {
      continue;
    }
    aliveTotal += 1;
    if (enemy.tier === "fodder") {
      aliveFodder += 1;
    } else if (enemy.tier === "boss" || enemy.tier === "super-heavy") {
      aliveBossOrLeader += 1;
    } else if (enemy.tier === "heavy") {
      aliveHeavy += 1;
    } else {
      aliveTitan += 1;
    }
  }

  if (aliveTitan > 0 || aliveTotal === 0 || aliveTotal >= ANTI_SOFTLOCK_MAX_ALIVE) {
    return EMPTY_SPAWNS;
  }

  const hpRatio = clamp(finiteOrZero(playerHpRatio), 0, 1);
  const ammoRatio = clamp(finiteOrZero(primaryAmmoRatio), 0, 1);
  const starved =
    hpRatio <= ANTI_SOFTLOCK_LOW_HP_RATIO || ammoRatio <= ANTI_SOFTLOCK_LOW_AMMO_RATIO;

  let spawnCount = 0;
  if (aliveBossOrLeader > 0) {
    const cooldown = starved ? ANTI_SOFTLOCK_STARVED_COOLDOWN_SEC : ANTI_SOFTLOCK_BOSS_COOLDOWN_SEC;
    if (aliveFodder < 2 && elapsed >= cooldown) {
      spawnCount = 2 - aliveFodder;
    }
  } else if (aliveHeavy > 0 && starved) {
    if (aliveFodder === 0 && elapsed >= ANTI_SOFTLOCK_HEAVY_COOLDOWN_SEC) {
      spawnCount = 2;
    }
  }

  if (spawnCount <= 0) {
    return EMPTY_SPAWNS;
  }

  const spots =
    cleanWave === 4
      ? ANTI_SOFTLOCK_BOSS_PIT_SPOTS
      : cleanWave === 1
        ? ANTI_SOFTLOCK_VIADUCT_SPOTS
        : ANTI_SOFTLOCK_FLANK_SPOTS;
  const startSpot = Math.abs(cleanWave + aliveTotal) % spots.length;
  const spawns: WaveSpawnEntry[] = [];
  for (let i = 0; i < spawnCount; i += 1) {
    const spot = spots[(startSpot + i) % spots.length];
    if (!spot) continue;
    spawns.push({
      kind: "imp-stalker",
      x: spot[0],
      z: spot[1],
    });
  }

  return spawns;
}
