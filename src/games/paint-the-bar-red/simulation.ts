import type { InputSnapshot } from "../../shared/input.ts";
import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  filterCollidersExcludingBroken,
  getCeilingHeightAt,
  getDestructiblePropHeight,
  getFloorHeightAt,
  getZoneAt,
  hasLineOfSight,
  isInBackroom,
  isPointInLayoutBounds,
  raycastWallHit,
  resolveDestructiblePropSeparation,
  resolveMovement,
  type BarZone,
  type BoxCollider,
  type DestructiblePropKind,
  type MutableMoveResult,
} from "./barLayout.ts";
import {
  BERSERK_DAMAGE_MULT,
  BERSERK_DURATION_SEC,
  BERSERK_ENEMY_TIME_SCALE,
  BERSERK_RAGE_COST,
  BLOCK_DAMAGE_REDUCTION,
  BLOCK_STAMINA_COST,
  COMBO_WINDOW_SEC,
  DEFAULT_BAR_RECORDS,
  DEFAULT_LEVEL_ID,
  FALL_DAMAGE_AMOUNT,
  FALL_DAMAGE_MIN_HEIGHT,
  GRAVITY,
  GROUND_POUND_DAMAGE_MULT,
  GUARD_BREAK_STAGGER_SEC,
  HEAVY_CHARGE_THRESHOLD_SEC,
  HEAVY_MAX_CHARGE_SEC,
  HEAVY_STAMINA_COST,
  HITSTOP_HEAVY_SEC,
  HITSTOP_KO_SEC,
  HITSTOP_LIGHT_SEC,
  HIT_ZONE_MULTIPLIERS,
  KICK_BOWL_DAMAGE,
  KICK_BOWL_STAGGER_SEC,
  KICK_DAMAGE,
  KICK_DURATION_SEC,
  KICK_IMPULSE,
  KICK_LIFT_VELOCITY,
  KICK_REACH,
  KICK_STAGGER_SEC,
  KICK_STAMINA_COST,
  KNOCKDOWN_DURATION_SEC,
  KO_KICK_COOLDOWN_SEC,
  LAST_HIT_BY_PLAYER_DECAY_SEC,
  LATE_STAGE_LOCATOR_THRESHOLD,
  LEVEL_IDS,
  MAX_SIMULTANEOUS_CLOSE_ATTACKERS,
  PARRY_RAGE_GAIN,
  PARRY_STAGGER_SEC,
  PARRY_STAMINA_GAIN,
  PARRY_WINDOW_SEC,
  PATRON_ARCHETYPES,
  PICKUP_AIM_MIN_DOT,
  PICKUP_RANGE,
  PLAYER_BERSERK_SPEED,
  PLAYER_BLOCK_SPEED,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_CROUCH_SPEED,
  PLAYER_EYE_HEIGHT,
  PLAYER_FALL_DAMAGE_AMOUNT,
  PLAYER_FALL_DAMAGE_MIN_HEIGHT,
  PLAYER_JUMP_VELOCITY,
  PLAYER_KO_HEAL_HP,
  PLAYER_MAX_HP,
  PLAYER_MAX_PITCH,
  PLAYER_MAX_RAGE,
  PLAYER_MAX_STAMINA,
  PLAYER_MIN_PITCH,
  PLAYER_PITCH_SPEED,
  PLAYER_RADIUS,
  PLAYER_REGEN_DELAY_SEC,
  PLAYER_REGEN_HP_PER_SEC,
  PLAYER_REGEN_STEP_HP,
  PLAYER_SPRINT_SPEED,
  PLAYER_STAMINA_REGEN_PER_SEC,
  PLAYER_TURN_SPEED,
  PLAYER_WALK_SPEED,
  PUSH_KICK_COOLDOWN_SEC,
  RAGE_HEAVY_HIT_GAIN,
  RAGE_HIT_GAIN,
  RAGE_HURT_GAIN,
  RAGE_KO_GAIN,
  RECORDS_STORAGE_KEY,
  RECORDS_STORAGE_KEY_V2,
  SCORE_BOSS_KO_BONUS,
  SCORE_COMBO_STEP,
  SCORE_KO_BASE,
  SCORE_PARRY_BONUS,
  SCORE_SPEED_BONUS_PER_SEC,
  SCORE_SPEED_PAR_SEC,
  SCORE_WEAPON_KO_BONUS,
  SHOCKWAVE_DAMAGE,
  SHOCKWAVE_IMPULSE,
  SHOCKWAVE_LIFT_VELOCITY,
  SHOCKWAVE_RADIUS,
  SHOCKWAVE_RAGE_COST,
  SHOCKWAVE_STAGGER_SEC,
  SMITE_AIM_DURATION_SEC,
  SMITE_BOSS_DAMAGE,
  SMITE_DAMAGE,
  SMITE_RAGE_COST,
  SMITE_RADIUS,
  SMITE_RANGE,
  SMITE_TIME_SCALE,
  THROW_GRAVITY,
  THROW_MAX_FLIGHT_SEC,
  THROW_SPEED,
  getWeaponSpec,
  type BarRecords,
  type BossPhase,
  type BreakMaterial,
  type HitZone,
  type LevelId,
  type LevelMusicTheme,
  type LevelRecordsMap,
  type PatronArchetype,
  type PatronFaction,
  type PatronOutfitPalette,
  type PatronStation,
  type PickupWeaponId,
  type RagePowerId,
  type RankGrade,
  type SeveredLimb,
  type WeaponId,
} from "./config.ts";
import { getLevelDefinition, type LevelDefinition, type MutableLevelNavGoal } from "./levels.ts";

export type GameMode = "menu" | "playing" | "paused" | "victory" | "defeat";
export type PatronAIState =
  | "calm"
  | "seek_weapon"
  | "chase"
  | "windup"
  | "recover"
  | "blocking"
  | "staggered"
  | "knocked_down"
  | "downed";
export type DamageZone = HitZone;
export type FaceExpression = "calm" | "angry" | "wince" | "ko";
export type RagePowerType = RagePowerId;

const MENU_OPTIONS = ["start", "how-to-play", "launcher"] as const;
const PAUSE_OPTIONS = ["resume", "restart", "launcher"] as const;
const END_OPTIONS = ["restart", "menu", "launcher"] as const;

export type MenuOptionId = (typeof MENU_OPTIONS)[number];
export type PauseOptionId = (typeof PAUSE_OPTIONS)[number];
export type EndOptionId = (typeof END_OPTIONS)[number];

export interface DestructiblePropState {
  readonly id: string;
  readonly kind: DestructiblePropKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly radius: number;
  readonly breakMaterial: Exclude<BreakMaterial, "none">;
  hp: number;
  readonly maxHp: number;
  broken: boolean;
}

export interface PatronEntity {
  readonly id: string;
  readonly index: number;
  readonly name: string;
  readonly archetype: PatronArchetype;
  readonly station: PatronStation;
  readonly faction: PatronFaction;
  readonly palette: PatronOutfitPalette;
  readonly radius: number;
  readonly heightScale: number;
  readonly widthScale: number;
  readonly homeX: number;
  readonly homeY: number;
  readonly homeZ: number;
  readonly homeYaw: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  fallStartY: number;
  hp: number;
  readonly maxHp: number;
  state: PatronAIState;
  stateTimer: number;
  attackCooldown: number;
  weaponId: WeaponId;
  weaponDurability: number;
  targetKind: "none" | "player" | "patron";
  targetId: string | null;
  walkPhase: number;
  swingTimer: number;
  swingDuration: number;
  hitFlashTimer: number;
  koProgress: number;
  bloodLevel: number;
  readonly zoneHits: Record<DamageZone, number>;
  jawCarved: boolean;
  torsoCarved: boolean;
  severedHead: boolean;
  severedLeftArm: boolean;
  severedRightArm: boolean;
  knockdownTimer: number;
  poiseHits: number;
  bossPhase: BossPhase;
  weaponAmmo: number;
  lastHitByPlayerTimer: number;
  knockoutFallStyle: 0 | 1 | 2;
  face: FaceExpression;
  bowlingActive: boolean;
  readonly bowledHitIds: string[];
  lastHitByPlayer: boolean;
  lastHitDirX: number;
  lastHitDirZ: number;
}

interface PatronInternalMeta {
  seekPickupId: string | null;
  holdingBackroom: boolean;
  stuckTimer: number;
  lastProgressX: number;
  lastProgressZ: number;
  blockCooldown: number;
  isRangedWindup: boolean;
}

export interface WorldPickupEntity {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  durability: number;
  ammo?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  readonly isMooseMachete: boolean;
  collected: boolean;
}

export interface ThrownProjectileEntity {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly durability: number;
  readonly ammo?: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  spin: number;
  ageSec: number;
  readonly fromPlayer: boolean;
}

export interface TargetedPickupInfo {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly name: string;
  readonly isMooseMachete: boolean;
  readonly distance: number;
}

export interface HudToast {
  readonly text: string;
  readonly tone: "blood" | "alert" | "power" | "info";
  remainingSec: number;
}

export type SimEvent =
  | { readonly type: "brawlStarted" }
  | {
      readonly type: "bossEntered";
      readonly bossId: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "bossPhaseChange";
      readonly bossId: string;
      readonly phase: BossPhase;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "swing";
      readonly weaponId: WeaponId;
      readonly heavy: boolean;
      readonly comboStep: number;
    }
  | {
      readonly type: "kick";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly isKoKick: boolean;
    }
  | {
      readonly type: "hit";
      readonly targetId: string;
      readonly zone: DamageZone;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly damage: number;
      readonly sharp: boolean;
      readonly heavy: boolean;
      readonly ko: boolean;
      readonly headshot: boolean;
      readonly byPlayer: boolean;
      readonly weaponId: WeaponId;
    }
  | {
      readonly type: "dismember";
      readonly targetId: string;
      readonly limb: SeveredLimb;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly skinHex: string;
      readonly shirtHex: string;
      readonly hairHex: string;
    }
  | {
      readonly type: "gunshot";
      readonly weaponId: "shotgun" | "pistol";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirY: number;
      readonly dirZ: number;
      readonly byPlayer: boolean;
    }
  | { readonly type: "gunEmptyClick"; readonly weaponId: "shotgun" | "pistol" }
  | {
      readonly type: "worldImpact";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly material: BreakMaterial;
      readonly weaponId: WeaponId;
    }
  | {
      readonly type: "propBreak";
      readonly propId: string;
      readonly kind: DestructiblePropKind;
      readonly material: Exclude<BreakMaterial, "none">;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "parry";
      readonly attackerId: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "guardBreak";
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "playerHurt";
      readonly damage: number;
      readonly blocked: boolean;
      readonly fromX: number;
      readonly fromZ: number;
    }
  | {
      readonly type: "weaponPickup";
      readonly weaponId: PickupWeaponId;
      readonly fromMooseHead: boolean;
    }
  | {
      readonly type: "weaponThrow";
      readonly weaponId: PickupWeaponId;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "weaponBreak";
      readonly weaponId: WeaponId;
      readonly material: BreakMaterial;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "bloodBurst";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly count: number;
      readonly heavy: boolean;
      readonly sharp: boolean;
    }
  | {
      readonly type: "bloodSplatter";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly normalX: number;
      readonly normalY: number;
      readonly normalZ: number;
      readonly scale: number;
      readonly count: number;
      readonly dirX?: number;
      readonly dirZ?: number;
    }
  | {
      readonly type: "enemyKo";
      readonly targetId: string;
      readonly archetype: PatronArchetype;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly byPlayer: boolean;
      readonly decapitated?: boolean;
    }
  | {
      readonly type: "shockwave";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
    }
  | { readonly type: "berserkStart" }
  | { readonly type: "berserkEnd" }
  | { readonly type: "smiteAimStart" }
  | {
      readonly type: "smiteStrike";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
    }
  | { readonly type: "footstep"; readonly landing: boolean }
  | { readonly type: "victory"; readonly score: number; readonly rank: RankGrade }
  | { readonly type: "defeat" }
  | { readonly type: "uiMove" }
  | { readonly type: "uiConfirm" }
  | { readonly type: "uiBack" };

export interface BrawlStateSnapshot {
  readonly levelId: LevelId;
  readonly levelTitle: string;
  readonly levelShortName: string;
  readonly levelBannerTitle: string;
  readonly levelEra: string;
  readonly levelTagline: string;
  readonly levelMusicTheme: LevelMusicTheme;
  readonly calmBadgeLabel: string;
  readonly brawlBadgeLabel: string;
  readonly victoryTitle: string;
  readonly bossName: string;
  readonly mode: GameMode;
  readonly brawlActive: boolean;
  readonly bossActive: boolean;
  readonly worldRevision: number;
  readonly frozen: boolean;
  readonly elapsedSec: number;
  readonly playerHp: number;
  readonly playerMaxHp: number;
  readonly playerStamina: number;
  readonly playerRage: number;
  readonly berserkActive: boolean;
  readonly berserkRemainingSec: number;
  readonly equippedWeapon: WeaponId;
  readonly weaponDurability: number;
  readonly weaponMaxDurability: number;
  readonly weaponAmmo: number;
  readonly weaponMaxAmmo: number;
  readonly weaponBloodLevel: number;
  readonly isBlocking: boolean;
  readonly isCrouching: boolean;
  readonly isSprinting: boolean;
  readonly heavyChargeRatio: number;
  readonly isSwinging: boolean;
  readonly swingProgress: number;
  readonly isKicking: boolean;
  readonly kickProgress: number;
  readonly koKickReadyRatio: number;
  readonly smiteAiming: boolean;
  readonly smiteAimRemainingSec: number;
  readonly hitstopRemainingSec: number;
  readonly hitConfirmTimer: number;
  readonly hitConfirmKo: boolean;
  readonly nearestEnemyAngle: number | null;
  readonly lookSensitivity: number;
  readonly remainingPatrons: number;
  readonly totalPatrons: number;
  readonly koCount: number;
  readonly playerKoCount: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly parryCount: number;
  readonly weaponKoCount: number;
  readonly score: number;
  readonly bloodSplatterCount: number;
  readonly targetedPickup: TargetedPickupInfo | null;
  readonly enemyInStrikeRange: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly zone: BarZone;
  readonly damageFlashTimer: number;
  readonly parryFlashTimer: number;
  readonly lastDamageAngle: number;
  readonly records: BarRecords;
  readonly allLevelRecords: LevelRecordsMap;
  readonly lastRank: RankGrade;
  readonly lastRunWasNewRecord: boolean;
}

const EMPTY_EVENTS: readonly SimEvent[] = [];
const NPC_DAMAGE_ZONES: readonly DamageZone[] = [
  "torso",
  "torso",
  "head",
  "leftArm",
  "rightArm",
  "legs",
];
const FRONT_BLOCK_MIN_DOT = 0.25;
const SPRINT_STAMINA_DRAIN_PER_SEC = 14;
const SPRINT_MOVE_THRESHOLD = 0.15;
const SHIFT_KICK_TAP_MAX_SEC = 0.18;
const HEAVY_PROMOTE_HOLD_SEC = 0.08;
const WALL_SLAM_MIN_SPEED = 4.0;
const WALL_SLAM_MIN_DAMAGE = 18;
const WALL_SLAM_MAX_DAMAGE = 26;
const DROP_HOLD_DURATION_SEC = 0.45;
const INPUT_BUFFER_WINDOW_SEC = 0.38;
const PELLET_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.72, 0.25],
  [-0.72, 0.25],
  [0.45, -0.58],
  [-0.45, -0.58],
  [0, 0.78],
];

export function wrapAngle(angle: number): number {
  let out = angle;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * Math.min(1, Math.max(0, alpha)));
}

export function computeBarRank(
  score: number,
  elapsedSec: number,
  parryCount: number,
  maxCombo: number,
): RankGrade {
  const adjusted = score + parryCount * 40 + maxCombo * 25 + (elapsedSec < 120 ? 350 : 0);
  if (adjusted >= 4800) return "S";
  if (adjusted >= 3800) return "A";
  if (adjusted >= 2800) return "B";
  return "C";
}

function sanitizeBarRecord(raw: unknown): BarRecords {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_BAR_RECORDS };
  }
  const obj = raw as Partial<Record<string, unknown>>;
  return {
    bestScore: sanitizeMinInt(obj.bestScore, 0),
    bestTimeSec: sanitizeMinInt(obj.bestTimeSec, 0),
    bestCombo: sanitizeMinInt(obj.bestCombo, 0),
    wins: sanitizeMinInt(obj.wins, 0),
  };
}

export function loadAllLevelRecords(storage?: StorageLike | null): LevelRecordsMap {
  const parsedV2 = readStorageJson(RECORDS_STORAGE_KEY_V2, storage);
  if (parsedV2 && typeof parsedV2 === "object") {
    const map = parsedV2 as Partial<Record<LevelId, unknown>>;
    return {
      "biker-bar": sanitizeBarRecord(map["biker-bar"]),
      disco: sanitizeBarRecord(map.disco),
      prison: sanitizeBarRecord(map.prison),
    };
  }

  // Automatic migration from legacy v1 single-level storage into "biker-bar"
  const legacyV1 = readStorageJson(RECORDS_STORAGE_KEY, storage);
  return {
    "biker-bar": sanitizeBarRecord(legacyV1),
    disco: { ...DEFAULT_BAR_RECORDS },
    prison: { ...DEFAULT_BAR_RECORDS },
  };
}

export function loadBarRecords(
  storage?: StorageLike | null,
  levelId: LevelId = DEFAULT_LEVEL_ID,
): BarRecords {
  return loadAllLevelRecords(storage)[levelId];
}

export function saveBarRecord(
  candidate: {
    readonly score: number;
    readonly timeSec: number;
    readonly maxCombo: number;
    readonly won: boolean;
  },
  storage?: StorageLike | null,
  levelId: LevelId = DEFAULT_LEVEL_ID,
): {
  readonly records: BarRecords;
  readonly allRecords: LevelRecordsMap;
  readonly isNewRecord: boolean;
} {
  const allExisting = loadAllLevelRecords(storage);
  const existing = allExisting[levelId];
  const cleanScore = sanitizeMinInt(candidate.score, 0);
  const cleanCombo = sanitizeMinInt(candidate.maxCombo, 0);
  const cleanTime = sanitizeMinInt(Math.round(candidate.timeSec), 1);

  const nextBestScore = Math.max(existing.bestScore, cleanScore);
  const nextBestCombo = Math.max(existing.bestCombo, cleanCombo);
  const nextWins = existing.wins + (candidate.won ? 1 : 0);
  const nextBestTime = candidate.won
    ? existing.bestTimeSec === 0
      ? cleanTime
      : Math.min(existing.bestTimeSec, cleanTime)
    : existing.bestTimeSec;

  const isNewRecord = cleanScore > existing.bestScore;
  const changed =
    nextBestScore !== existing.bestScore ||
    nextBestCombo !== existing.bestCombo ||
    nextBestTime !== existing.bestTimeSec ||
    nextWins !== existing.wins;

  const next: BarRecords = {
    bestScore: nextBestScore,
    bestTimeSec: nextBestTime,
    bestCombo: nextBestCombo,
    wins: nextWins,
  };
  const allRecords: LevelRecordsMap = {
    ...allExisting,
    [levelId]: next,
  };
  if (changed) {
    writeStorageJson(RECORDS_STORAGE_KEY_V2, allRecords, storage);
  }
  return { records: next, allRecords, isNewRecord };
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Intersects a 3D unit ray `(ox, oy, oz) + t * (dirX, dirY, dirZ)` (`0 < t <= maxT`)
 * against a vertical cylinder centered at `(cx, cz)` with horizontal `radius` and
 * vertical span `[minY, maxY]`. Returns the ray parameter `t` (3D distance along the
 * unit ray) on hit, or `-1` on miss.
 */
function intersectRayCylinder(
  ox: number,
  oy: number,
  oz: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxT: number,
  cx: number,
  cz: number,
  radius: number,
  minY: number,
  maxY: number,
): number {
  const px = cx - ox;
  const pz = cz - oz;
  const hLenSq = dirX * dirX + dirZ * dirZ;
  const rSq = radius * radius;

  let tCylMin: number;
  let tCylMax: number;
  let tMid: number;
  if (hLenSq > 1e-6) {
    tMid = (px * dirX + pz * dirZ) / hLenSq;
    const perpX = dirX * tMid - px;
    const perpZ = dirZ * tMid - pz;
    const perpDistSq = perpX * perpX + perpZ * perpZ;
    if (perpDistSq > rSq) {
      return -1;
    }
    const halfChord = Math.sqrt((rSq - perpDistSq) / hLenSq);
    tCylMin = tMid - halfChord;
    tCylMax = tMid + halfChord;
  } else {
    if (px * px + pz * pz > rSq) {
      return -1;
    }
    tCylMin = 0;
    tCylMax = maxT;
    tMid = 0;
  }

  let tYMin: number;
  let tYMax: number;
  if (Math.abs(dirY) > 1e-6) {
    const t1 = (minY - oy) / dirY;
    const t2 = (maxY - oy) / dirY;
    if (t1 <= t2) {
      tYMin = t1;
      tYMax = t2;
    } else {
      tYMin = t2;
      tYMax = t1;
    }
  } else {
    if (oy < minY || oy > maxY) {
      return -1;
    }
    tYMin = 0;
    tYMax = maxT;
  }

  const tLo = Math.max(0, tCylMin, tYMin);
  const tHi = Math.min(maxT, tCylMax, tYMax);
  if (tLo > tHi || tHi <= 0) {
    return -1;
  }
  const tHit = hLenSq > 1e-6 ? Math.max(tLo, Math.min(tHi, tMid)) : tLo > 0 ? tLo : tHi;
  return tHit > 0 ? tHit : tHi;
}

function isFirearmId(id: WeaponId): id is "shotgun" | "pistol" {
  return id === "shotgun" || id === "pistol";
}

function colliderImpactMaterial(
  colliderId: string,
  colliders: readonly BoxCollider[],
): BreakMaterial {
  for (const col of colliders) {
    if (col.id !== colliderId) continue;
    if (col.kind === "kitchen" || col.kind === "stage-prop") return "metal";
    if (
      col.kind === "counter" ||
      col.kind === "table" ||
      col.kind === "pool-table" ||
      col.kind === "railing" ||
      col.kind === "pillar"
    ) {
      return "wood";
    }
    return "metal";
  }
  return "wood";
}

export class BrawlSimulation {
  levelId: LevelId;
  level: LevelDefinition;
  colliders: readonly BoxCollider[];
  readonly patrons: PatronEntity[] = [];
  readonly pickups: WorldPickupEntity[] = [];
  readonly projectiles: ThrownProjectileEntity[] = [];
  readonly destructibleProps: DestructiblePropState[] = [];

  mode: GameMode = "menu";
  brawlActive = false;
  bossActive = false;
  worldRevision = 0;
  frozen = false;
  debugPanelPaused = false;
  returnToLauncherRequested = false;

  menuSelectedIndex = 0;
  howToPlayOpen = false;
  pauseSelectedIndex = 0;
  endSelectedIndex = 0;

  playerX = 0;
  playerY = 0;
  playerZ = 0;
  playerVx = 0;
  playerVy = 0;
  playerVz = 0;
  playerYaw = 0;
  playerPitch = 0;
  playerGrounded = true;
  playerFallStartY = 0;
  playerSpeed = 0;
  playerWalkPhase = 0;
  isCrouching = false;
  isSprinting = false;
  lookSensitivity = 1.0;

  playerHp: number = PLAYER_MAX_HP;
  playerStamina: number = PLAYER_MAX_STAMINA;
  playerRage = 0;

  equippedWeapon: WeaponId = "fists";
  weaponDurability = 0;
  weaponAmmo = 0;
  weaponBloodLevel = 0;

  isBlocking = false;
  parryWindowTimer = 0;
  parryFlashTimer = 0;
  guardBreakTimer = 0;

  isChargingAttack = false;
  heavyChargeSec = 0;
  swingTimer = 0;
  swingDuration = 0;
  swingIsHeavy = false;
  swingIsUppercut = false;
  swingHeavyChargeAlpha = 0;
  swingComboStep = 0;
  swingHitResolved = false;
  swingWeaponId: WeaponId = "fists";
  firearmCooldownTimer = 0;

  kickTimer = 0;
  kickCooldown = 0;
  koKickCooldown = 0;
  kickIsKoKick = false;
  kickHitResolved = false;

  berserkTimer = 0;
  smiteAimTimer = 0;
  hitstopTimer = 0;
  hitConfirmTimer = 0;
  hitConfirmKo = false;

  elapsedSec = 0;
  timeSincePlayerHurt = 10;
  damageFlashTimer = 0;
  lastDamageAngle = 0;

  attackLockUntilRelease = false;
  actionGuardFrames = 0;
  private pauseGuardFrames = 0;

  combo = 0;
  maxCombo = 0;
  comboTimer = 0;
  score = 0;
  parryCount = 0;
  weaponKoCount = 0;
  playerKoCount = 0;
  bloodSplatterCount = 0;
  lastRank: RankGrade = "C";
  lastRunWasNewRecord = false;
  allLevelRecords: LevelRecordsMap;
  records: BarRecords;

  targetedPickup: TargetedPickupInfo | null = null;
  enemyInStrikeRange = false;
  nearestEnemyAngle: number | null = null;
  toast: HudToast | null = null;
  bossPatronIndex = -1;

  private readonly storage: StorageLike | null | undefined;
  private readonly events: SimEvent[] = [];
  private readonly patronMeta: PatronInternalMeta[] = [];
  private readonly patronById = new Map<string, PatronEntity>();
  private readonly brokenColliderIds = new Set<string>();
  private readonly moveScratch: MutableMoveResult = {
    x: 0,
    z: 0,
    hitWall: false,
    hitNormalX: 0,
    hitNormalZ: 0,
  };
  private readonly propMoveScratch: MutableMoveResult = {
    x: 0,
    z: 0,
    hitWall: false,
    hitNormalX: 0,
    hitNormalZ: 0,
  };
  private readonly navGoalScratch: MutableLevelNavGoal = { x: 0, z: 0 };
  private readonly patronTargetScratch = { x: 0, y: 0, z: 0 };
  private readonly targetedPickupScratch: Mutable<TargetedPickupInfo> = {
    id: "",
    weaponId: "beer-bottle",
    name: "",
    isMooseMachete: false,
    distance: 0,
  };
  private readonly snapshotScratch: Mutable<BrawlStateSnapshot>;
  private nextDynamicId = 1;
  private totalHitsResolved = 0;
  private swingBufferTimer = 0;
  private kickBufferTimer = 0;
  private pickupHoldSec = 0;
  private pickupJustGrabbedThisHold = false;
  private lastFootstepStride = 0;
  private sprintExhausted = false;
  private emptyClickEmittedThisHold = false;
  private prevStickLeftHeld = false;
  private shiftChordActive = false;
  private shiftChordHoldSec = 0;
  private lightSwingCanPromoteToCharge = false;
  private lightSwingHoldSec = 0;
  private pendingLightSwingEvent = false;

  constructor(
    startInMenu = true,
    storage?: StorageLike | null,
    initialLevelId: LevelId = DEFAULT_LEVEL_ID,
  ) {
    this.storage = storage;
    this.levelId = initialLevelId;
    this.level = getLevelDefinition(initialLevelId);
    this.colliders = this.level.colliders;
    this.allLevelRecords = loadAllLevelRecords(storage);
    this.records = this.allLevelRecords[initialLevelId];
    this.snapshotScratch = {
      levelId: this.levelId,
      levelTitle: this.level.title,
      levelShortName: this.level.shortName,
      levelBannerTitle: this.level.bannerTitle,
      levelEra: this.level.eraSubtitle,
      levelTagline: this.level.tagline,
      levelMusicTheme: this.level.musicTheme,
      calmBadgeLabel: this.level.calmBadgeLabel,
      brawlBadgeLabel: this.level.brawlBadgeLabel,
      victoryTitle: this.level.victoryTitle,
      bossName: this.level.bossName,
      mode: this.mode,
      brawlActive: this.brawlActive,
      bossActive: this.bossActive,
      worldRevision: this.worldRevision,
      frozen: false,
      elapsedSec: 0,
      playerHp: PLAYER_MAX_HP,
      playerMaxHp: PLAYER_MAX_HP,
      playerStamina: PLAYER_MAX_STAMINA,
      playerRage: 0,
      berserkActive: false,
      berserkRemainingSec: 0,
      equippedWeapon: "fists",
      weaponDurability: 0,
      weaponMaxDurability: 0,
      weaponAmmo: 0,
      weaponMaxAmmo: 0,
      weaponBloodLevel: 0,
      isBlocking: false,
      isCrouching: false,
      isSprinting: false,
      heavyChargeRatio: 0,
      isSwinging: false,
      swingProgress: 0,
      isKicking: false,
      kickProgress: 0,
      koKickReadyRatio: 1,
      smiteAiming: false,
      smiteAimRemainingSec: 0,
      hitstopRemainingSec: 0,
      hitConfirmTimer: 0,
      hitConfirmKo: false,
      nearestEnemyAngle: null,
      lookSensitivity: this.lookSensitivity,
      remainingPatrons: 0,
      totalPatrons: 0,
      koCount: 0,
      playerKoCount: 0,
      combo: 0,
      maxCombo: 0,
      parryCount: 0,
      weaponKoCount: 0,
      score: 0,
      bloodSplatterCount: 0,
      targetedPickup: null,
      enemyInStrikeRange: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      zone: "main-hall",
      damageFlashTimer: 0,
      parryFlashTimer: 0,
      lastDamageAngle: 0,
      records: this.records,
      allLevelRecords: this.allLevelRecords,
      lastRank: "C",
      lastRunWasNewRecord: false,
    };
    this.resetRun(startInMenu);
  }

  selectLevel(levelId: LevelId, openMenu = true): void {
    const changed = this.levelId !== levelId;
    this.levelId = levelId;
    this.level = getLevelDefinition(levelId);
    this.colliders = this.level.colliders;
    this.records = this.allLevelRecords[levelId];
    this.resetRun(openMenu);
    if (changed && openMenu) {
      this.pushEvent({ type: "uiMove" });
    }
  }

  cycleLevel(delta: -1 | 1): void {
    const currentIdx = LEVEL_IDS.indexOf(this.levelId);
    const nextIdx = (currentIdx + delta + LEVEL_IDS.length) % LEVEL_IDS.length;
    const nextId = LEVEL_IDS[nextIdx] ?? DEFAULT_LEVEL_ID;
    this.selectLevel(nextId, this.mode === "menu");
  }

  setLookSensitivity(mult: number): void {
    if (!Number.isFinite(mult)) {
      return;
    }
    this.lookSensitivity = Math.max(0.5, Math.min(2.0, mult));
  }

  getPlayerEyeHeight(): number {
    return this.isCrouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
  }

  resetRun(openMenu = false): void {
    this.worldRevision += 1;
    this.brokenColliderIds.clear();
    this.colliders = this.level.colliders;
    this.records = this.allLevelRecords[this.levelId];
    this.mode = openMenu ? "menu" : "playing";
    this.brawlActive = false;
    this.bossActive = false;
    this.menuSelectedIndex = 0;
    this.howToPlayOpen = false;
    this.pauseSelectedIndex = 0;
    this.endSelectedIndex = 0;
    this.returnToLauncherRequested = false;

    const spawn = this.level.playerSpawn;
    this.playerX = spawn.x;
    this.playerY = spawn.y;
    this.playerZ = spawn.z;
    this.playerVx = 0;
    this.playerVy = 0;
    this.playerVz = 0;
    this.playerYaw = spawn.yaw;
    this.playerPitch = spawn.pitch;
    this.playerGrounded = true;
    this.playerFallStartY = spawn.y;
    this.playerSpeed = 0;
    this.playerWalkPhase = 0;
    this.isCrouching = false;
    this.isSprinting = false;
    this.lastFootstepStride = 0;
    this.sprintExhausted = false;

    this.playerHp = PLAYER_MAX_HP;
    this.playerStamina = PLAYER_MAX_STAMINA;
    this.playerRage = 0;

    this.equippedWeapon = "fists";
    this.weaponDurability = 0;
    this.weaponAmmo = 0;
    this.weaponBloodLevel = 0;

    this.isBlocking = false;
    this.parryWindowTimer = 0;
    this.parryFlashTimer = 0;
    this.guardBreakTimer = 0;

    this.isChargingAttack = false;
    this.heavyChargeSec = 0;
    this.swingTimer = 0;
    this.swingDuration = 0;
    this.swingIsHeavy = false;
    this.swingIsUppercut = false;
    this.swingHeavyChargeAlpha = 0;
    this.swingComboStep = 0;
    this.swingHitResolved = false;
    this.swingWeaponId = "fists";
    this.firearmCooldownTimer = 0;
    this.swingBufferTimer = 0;
    this.kickBufferTimer = 0;
    this.pickupHoldSec = 0;
    this.pickupJustGrabbedThisHold = false;
    this.emptyClickEmittedThisHold = false;
    this.prevStickLeftHeld = false;
    this.shiftChordActive = false;
    this.shiftChordHoldSec = 0;
    this.lightSwingCanPromoteToCharge = false;
    this.lightSwingHoldSec = 0;
    this.pendingLightSwingEvent = false;

    this.kickTimer = 0;
    this.kickCooldown = 0;
    this.koKickCooldown = 0;
    this.kickIsKoKick = false;
    this.kickHitResolved = false;

    this.berserkTimer = 0;
    this.smiteAimTimer = 0;
    this.hitstopTimer = 0;
    this.hitConfirmTimer = 0;
    this.hitConfirmKo = false;

    this.elapsedSec = 0;
    this.timeSincePlayerHurt = 10;
    this.damageFlashTimer = 0;
    this.lastDamageAngle = 0;

    this.attackLockUntilRelease = false;
    this.actionGuardFrames = openMenu ? 0 : 2;
    this.pauseGuardFrames = 0;

    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.score = 0;
    this.parryCount = 0;
    this.weaponKoCount = 0;
    this.playerKoCount = 0;
    this.bloodSplatterCount = 0;
    this.lastRank = "C";
    this.lastRunWasNewRecord = false;
    this.targetedPickup = null;
    this.enemyInStrikeRange = false;
    this.nearestEnemyAngle = null;
    this.nextDynamicId = 1;
    this.totalHitsResolved = 0;
    this.events.length = 0;
    this.projectiles.length = 0;

    this.toast = openMenu
      ? null
      : {
          text: this.level.calmToast,
          tone: "info",
          remainingSec: 4.5,
        };

    // Instantiate level destructible props
    this.destructibleProps.length = 0;
    for (const propSpec of this.level.destructibleProps) {
      this.destructibleProps.push({
        id: propSpec.id,
        kind: propSpec.kind,
        x: propSpec.x,
        y: propSpec.y,
        z: propSpec.z,
        rotY: propSpec.rotY,
        radius: propSpec.radius,
        breakMaterial: propSpec.breakMaterial,
        hp: propSpec.maxHp,
        maxHp: propSpec.maxHp,
        broken: false,
      });
    }

    // Spawn level patrons
    const backroomHoldSet = new Set(this.level.backroomGuardIds ?? []);
    const bossProfile = this.level.bossProfile;
    this.patrons.length = 0;
    this.patronMeta.length = 0;
    this.patronById.clear();
    this.bossPatronIndex = -1;
    for (let i = 0; i < this.level.patrons.length; i += 1) {
      const spec = this.level.patrons[i];
      if (!spec) continue;
      const arch = PATRON_ARCHETYPES[spec.archetype];
      const isBoss = spec.archetype === "boss";
      const weaponId: WeaponId = isBoss ? bossProfile.signatureWeapon : spec.initialWeapon;
      const weaponSpec = getWeaponSpec(weaponId);
      const maxHp = isBoss ? bossProfile.maxHp : arch.maxHp;

      const patronEntity: PatronEntity = {
        id: spec.id,
        index: i,
        name: spec.name,
        archetype: spec.archetype,
        station: spec.station,
        faction: spec.faction ?? "free-for-all",
        palette: spec.palette,
        radius: arch.radius,
        heightScale: arch.heightScale,
        widthScale: arch.widthScale,
        homeX: spec.x,
        homeY: spec.y,
        homeZ: spec.z,
        homeYaw: spec.yaw,
        x: spec.x,
        y: spec.y,
        z: spec.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: spec.yaw,
        grounded: true,
        fallStartY: spec.y,
        hp: maxHp,
        maxHp,
        state: "calm",
        stateTimer: 0,
        attackCooldown: 0.4 + (i % 4) * 0.18,
        weaponId,
        weaponDurability: weaponSpec.durability,
        weaponAmmo: weaponSpec.maxAmmo ?? 0,
        targetKind: "none",
        targetId: null,
        walkPhase: i * 0.7,
        swingTimer: 0,
        swingDuration: 0.35,
        hitFlashTimer: 0,
        koProgress: 0,
        bloodLevel: 0,
        zoneHits: { head: 0, torso: 0, leftArm: 0, rightArm: 0, legs: 0 },
        jawCarved: false,
        torsoCarved: false,
        severedHead: false,
        severedLeftArm: false,
        severedRightArm: false,
        knockdownTimer: 0,
        poiseHits: 0,
        bossPhase: 1,
        lastHitByPlayerTimer: 0,
        knockoutFallStyle: (i % 3) as 0 | 1 | 2,
        face: "calm",
        bowlingActive: false,
        bowledHitIds: [],
        lastHitByPlayer: false,
        lastHitDirX: 0,
        lastHitDirZ: 1,
      };
      if (isBoss) {
        this.bossPatronIndex = this.patrons.length;
      }
      this.patrons.push(patronEntity);
      this.patronById.set(patronEntity.id, patronEntity);

      this.patronMeta.push({
        seekPickupId: null,
        holdingBackroom: backroomHoldSet.has(spec.id),
        stuckTimer: 0,
        lastProgressX: spec.x,
        lastProgressZ: spec.z,
        blockCooldown: 1.5 + (i % 3) * 0.6,
        isRangedWindup: false,
      });
    }

    // Spawn level world weapon pickups
    this.pickups.length = 0;
    for (const weaponSpawn of this.level.weapons) {
      const spec = getWeaponSpec(weaponSpawn.weaponId);
      this.pickups.push({
        id: weaponSpawn.id,
        weaponId: weaponSpawn.weaponId,
        durability: spec.durability,
        ammo: spec.maxAmmo ?? 0,
        x: weaponSpawn.x,
        y: weaponSpawn.y,
        z: weaponSpawn.z,
        yaw: weaponSpawn.yaw,
        isMooseMachete: Boolean(weaponSpawn.isMooseMachete),
        collected: false,
      });
    }

    this.refreshTargetingMetrics();
  }

  // ============================================================================
  // Mode & Menu Controls
  // ============================================================================

  startGame(): void {
    this.resetRun(false);
    this.pushEvent({ type: "uiConfirm" });
  }

  openMainMenu(): void {
    this.resetRun(true);
    this.pushEvent({ type: "uiBack" });
  }

  setPaused(paused: boolean, fromPointerLock = false): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.pauseSelectedIndex = 0;
      this.pauseGuardFrames = fromPointerLock ? 2 : 0;
      this.isBlocking = false;
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
      this.isSprinting = false;
      this.shiftChordActive = false;
      this.shiftChordHoldSec = 0;
      this.prevStickLeftHeld = false;
      this.lightSwingCanPromoteToCharge = false;
      this.lightSwingHoldSec = 0;
      this.pendingLightSwingEvent = false;
      this.pushEvent({ type: "uiBack" });
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
      this.actionGuardFrames = 2;
      this.pauseGuardFrames = 0;
      this.pushEvent({ type: "uiConfirm" });
    }
  }

  setPhase(mode: GameMode): void {
    if (mode === "menu") {
      this.openMainMenu();
      return;
    }
    if (mode === "victory") {
      this.setVictory();
      return;
    }
    if (mode === "defeat") {
      this.setDefeat();
      return;
    }
    this.mode = mode;
    if (mode === "playing") {
      this.actionGuardFrames = 1;
    }
  }

  setMenuSelectedIndex(index: number): void {
    const clamped = Math.max(0, Math.min(MENU_OPTIONS.length - 1, index));
    if (this.menuSelectedIndex !== clamped) {
      this.menuSelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  setPauseSelectedIndex(index: number): void {
    const clamped = Math.max(0, Math.min(PAUSE_OPTIONS.length - 1, index));
    if (this.pauseSelectedIndex !== clamped) {
      this.pauseSelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  setEndSelectedIndex(index: number): void {
    const clamped = Math.max(0, Math.min(END_OPTIONS.length - 1, index));
    if (this.endSelectedIndex !== clamped) {
      this.endSelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  activateMenuOption(option: MenuOptionId): void {
    if (option === "start") {
      this.startGame();
    } else if (option === "how-to-play") {
      this.howToPlayOpen = !this.howToPlayOpen;
      this.pushEvent({ type: "uiConfirm" });
    } else {
      this.returnToLauncherRequested = true;
      this.pushEvent({ type: "uiBack" });
    }
  }

  activatePauseOption(option: PauseOptionId): void {
    if (option === "resume") {
      this.setPaused(false);
    } else if (option === "restart") {
      this.startGame();
    } else {
      this.returnToLauncherRequested = true;
      this.pushEvent({ type: "uiBack" });
    }
  }

  activateEndOption(option: EndOptionId): void {
    if (option === "restart") {
      this.startGame();
    } else if (option === "menu") {
      this.openMainMenu();
    } else {
      this.returnToLauncherRequested = true;
      this.pushEvent({ type: "uiBack" });
    }
  }

  isSimulationFrozen(): boolean {
    return this.frozen || this.debugPanelPaused;
  }

  applyMouseLook(movementX: number, movementY: number): void {
    if (this.mode !== "playing" || this.isSimulationFrozen()) {
      return;
    }
    const sensitivity = 0.0026 * this.lookSensitivity;
    this.playerYaw = wrapAngle(this.playerYaw + movementX * sensitivity);
    this.playerPitch = Math.max(
      PLAYER_MIN_PITCH,
      Math.min(PLAYER_MAX_PITCH, this.playerPitch - movementY * sensitivity),
    );
  }

  // ============================================================================
  // Deterministic Debug, Test & Snapshot Helpers
  // ============================================================================

  setPlayerPose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.playerX = x;
    this.playerY = y;
    this.playerZ = z;
    this.playerYaw = wrapAngle(yaw);
    this.playerPitch = Math.max(PLAYER_MIN_PITCH, Math.min(PLAYER_MAX_PITCH, pitch));
    this.playerVx = 0;
    this.playerVy = 0;
    this.playerVz = 0;
    const floorY = getFloorHeightAt(x, z, y, this.level);
    this.playerGrounded = y <= floorY + 0.05;
    if (this.playerGrounded) {
      this.playerY = floorY;
    }
    this.playerFallStartY = this.playerY;
    this.refreshTargetingMetrics();
  }

  equipWeapon(weaponId: WeaponId): void {
    const spec = getWeaponSpec(weaponId);
    this.equippedWeapon = weaponId;
    this.weaponDurability = spec.durability;
    this.weaponAmmo = spec.maxAmmo ?? 0;
    this.weaponBloodLevel = 0;
  }

  setRage(value: number): void {
    this.playerRage = Math.max(0, Math.min(PLAYER_MAX_RAGE, value));
  }

  clearToast(): void {
    this.toast = null;
  }

  triggerBrawl(customToast?: string): void {
    if (this.brawlActive) {
      return;
    }
    this.brawlActive = true;
    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      if (patron.archetype === "boss" && !this.bossActive) {
        continue;
      }
      const meta = this.patronMeta[patron.index];
      if (meta?.holdingBackroom && !this.bossActive) {
        continue;
      }
      patron.state = "chase";
      patron.face = "angry";
      patron.stateTimer = 0;
    }
    this.showToast(customToast ?? this.level.brawlToast, "blood", 4.0);
    this.pushEvent({ type: "brawlStarted" });
  }

  private releaseBackroomGuards(): void {
    for (const patron of this.patrons) {
      const meta = this.patronMeta[patron.index];
      if (!meta?.holdingBackroom) continue;
      meta.holdingBackroom = false;
      if (patron.state === "calm" && this.brawlActive) {
        patron.state = "chase";
        patron.face = "angry";
        patron.stateTimer = 0;
      }
    }
  }

  getBossPatron(): PatronEntity | null {
    const cached = this.bossPatronIndex >= 0 ? this.patrons[this.bossPatronIndex] : undefined;
    if (cached && cached.archetype === "boss") {
      return cached;
    }
    for (let i = 0; i < this.patrons.length; i += 1) {
      const p = this.patrons[i];
      if (p && p.archetype === "boss") {
        this.bossPatronIndex = i;
        return p;
      }
    }
    return null;
  }

  private findLivePatronById(id: string): PatronEntity | null {
    const mapped = this.patronById.get(id);
    if (mapped) {
      return mapped.state !== "downed" ? mapped : null;
    }
    for (const p of this.patrons) {
      if (p.id === id) {
        return p.state !== "downed" ? p : null;
      }
    }
    return null;
  }

  activateBoss(): void {
    if (this.bossActive) {
      return;
    }
    const boss = this.getBossPatron();
    if (!boss || boss.state === "downed") {
      return;
    }
    this.bossActive = true;
    const bossUpper = this.level.bossName.toUpperCase();
    if (!this.brawlActive) {
      this.triggerBrawl(`${bossUpper} SPOTTED YOU — ${this.level.brawlBadgeLabel}!`);
    }
    this.releaseBackroomGuards();
    boss.state = "chase";
    boss.face = "angry";
    boss.targetKind = "player";
    boss.targetId = null;
    this.showToast(`BOSS ENTERED: ${bossUpper} IS COMING!`, "alert", 4.0);
    this.pushEvent({
      type: "bossEntered",
      bossId: boss.id,
      x: boss.x,
      y: boss.y,
      z: boss.z,
    });
  }

  triggerPower(power: RagePowerType, ignoreCost = false): boolean {
    if (power === "smite") {
      if (!ignoreCost && (this.playerRage < SMITE_RAGE_COST || this.smiteAimTimer > 0)) {
        return false;
      }
      if (!ignoreCost) {
        this.playerRage = Math.max(0, this.playerRage - SMITE_RAGE_COST);
      }
      this.smiteAimTimer = SMITE_AIM_DURATION_SEC;
      this.isBlocking = false;
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
      this.swingTimer = 0;
      this.shiftChordActive = false;
      this.shiftChordHoldSec = 0;
      this.lightSwingCanPromoteToCharge = false;
      this.lightSwingHoldSec = 0;
      this.pendingLightSwingEvent = false;
      this.triggerBrawl();
      this.showToast("SMITE LOCK — AIM & FIRE!", "power", SMITE_AIM_DURATION_SEC);
      this.pushEvent({ type: "smiteAimStart" });
      return true;
    }

    if (power === "berserk") {
      if (!ignoreCost && (this.playerRage < BERSERK_RAGE_COST || this.berserkTimer > 0)) {
        return false;
      }
      if (!ignoreCost) {
        this.playerRage = Math.max(0, this.playerRage - BERSERK_RAGE_COST);
      }
      this.berserkTimer = BERSERK_DURATION_SEC;
      this.playerStamina = PLAYER_MAX_STAMINA;
      this.triggerBrawl();
      this.showToast("BERSERK UNLEASHED!", "power", 3.0);
      this.pushEvent({ type: "berserkStart" });
      return true;
    }

    // Shockwave
    if (!ignoreCost && this.playerRage < SHOCKWAVE_RAGE_COST) {
      return false;
    }
    if (!ignoreCost) {
      this.playerRage = Math.max(0, this.playerRage - SHOCKWAVE_RAGE_COST);
    }
    this.triggerBrawl();
    this.showToast("CRIMSON SHOCKWAVE!", "power", 2.4);
    this.pushEvent({
      type: "shockwave",
      x: this.playerX,
      y: this.playerY + 1.0,
      z: this.playerZ,
      radius: SHOCKWAVE_RADIUS,
    });

    // Shatter nearby destructible props
    for (const prop of this.destructibleProps) {
      if (prop.broken) continue;
      const dist = Math.hypot(prop.x - this.playerX, prop.z - this.playerZ);
      if (dist <= SHOCKWAVE_RADIUS && Math.abs(prop.y - this.playerY) <= 2.4) {
        this.damageDestructibleProp(prop, prop.maxHp, true);
      }
    }

    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dy = Math.abs(patron.y - this.playerY);
      const dist = Math.hypot(dx, dz);
      if (dist > SHOCKWAVE_RADIUS || dy > 2.6) continue;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          this.playerY + 1.15,
          this.playerZ,
          patron.x,
          patron.y + 1.15 * patron.heightScale,
          patron.z,
        )
      ) {
        continue;
      }

      const nx = dist > 1e-4 ? dx / dist : Math.sin(this.playerYaw);
      const nz = dist > 1e-4 ? dz / dist : Math.cos(this.playerYaw);
      patron.vx = nx * SHOCKWAVE_IMPULSE;
      patron.vz = nz * SHOCKWAVE_IMPULSE;
      patron.vy = SHOCKWAVE_LIFT_VELOCITY;
      patron.grounded = false;
      patron.fallStartY = patron.y;
      patron.bowlingActive = true;
      patron.bowledHitIds.length = 0;

      this.applyDamageToPatron(patron, SHOCKWAVE_DAMAGE, {
        byPlayer: true,
        dirX: nx,
        dirZ: nz,
        sharp: false,
        heavy: true,
        staggerSec: SHOCKWAVE_STAGGER_SEC,
        weaponId: "fists",
        forcedZone: "torso",
        ignoreZoneMult: true,
        breaksGuard: true,
      });
    }
    return true;
  }

  fireSmite(): boolean {
    if (this.smiteAimTimer <= 0 && this.mode !== "playing") {
      return false;
    }
    this.smiteAimTimer = 0;

    const eyeY = this.playerY + this.getPlayerEyeHeight();
    const cosP = Math.cos(this.playerPitch);
    const lookX = Math.sin(this.playerYaw) * cosP;
    const lookY = Math.sin(this.playerPitch);
    const lookZ = Math.cos(this.playerYaw) * cosP;

    const wallHit = raycastWallHit(
      this.playerX,
      eyeY,
      this.playerZ,
      lookX,
      lookY,
      lookZ,
      SMITE_RANGE,
      this.colliders,
    );
    const maxRayDist = wallHit.hit ? wallHit.distance : SMITE_RANGE;

    // Prefer locking onto the closest conscious patron along the player's aim ray
    let targetX = wallHit.hit ? wallHit.x : this.playerX + lookX * Math.min(8, maxRayDist);
    let targetY = wallHit.hit
      ? getFloorHeightAt(wallHit.x, wallHit.z, wallHit.y + 0.3, this.level)
      : this.playerY;
    let targetZ = wallHit.hit ? wallHit.z : this.playerZ + lookZ * Math.min(8, maxRayDist);

    let bestPatronScore = Number.POSITIVE_INFINITY;
    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const px = patron.x - this.playerX;
      const py = patron.y + 1.1 * patron.heightScale - eyeY;
      const pz = patron.z - this.playerZ;
      const proj = px * lookX + py * lookY + pz * lookZ;
      if (proj <= 0.4 || proj > maxRayDist + patron.radius) continue;
      const perpSq = px * px + py * py + pz * pz - proj * proj;
      const lockRadius = patron.radius + 1.15;
      if (perpSq > lockRadius * lockRadius) continue;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          eyeY,
          this.playerZ,
          patron.x,
          patron.y + 1.1 * patron.heightScale,
          patron.z,
        )
      ) {
        continue;
      }
      const score = Math.sqrt(Math.max(0, perpSq)) + proj * 0.08;
      if (score < bestPatronScore) {
        bestPatronScore = score;
        targetX = patron.x;
        targetY = patron.y;
        targetZ = patron.z;
      }
    }

    this.pushEvent({
      type: "smiteStrike",
      x: targetX,
      y: targetY,
      z: targetZ,
      radius: SMITE_RADIUS,
    });
    this.showToast("SMITE OBLITERATION!", "power", 2.6);

    // Obliterate destructible props in blast pillar
    for (const prop of this.destructibleProps) {
      if (prop.broken) continue;
      const dist = Math.hypot(prop.x - targetX, prop.z - targetZ);
      if (dist <= SMITE_RADIUS + prop.radius && Math.abs(prop.y - targetY) <= 3.0) {
        this.damageDestructibleProp(prop, prop.maxHp, true);
      }
    }

    let hitAny = false;
    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const dx = patron.x - targetX;
      const dz = patron.z - targetZ;
      const dist = Math.hypot(dx, dz);
      if (dist > SMITE_RADIUS + patron.radius || Math.abs(patron.y - targetY) > 3.2) continue;

      hitAny = true;
      const nx = dist > 1e-4 ? dx / dist : Math.sin(this.playerYaw);
      const nz = dist > 1e-4 ? dz / dist : Math.cos(this.playerYaw);
      patron.vx = nx * 8.5;
      patron.vz = nz * 8.5;
      patron.vy = 5.4;
      patron.grounded = false;
      patron.fallStartY = patron.y;

      const smiteDmg = patron.archetype === "boss" ? SMITE_BOSS_DAMAGE : SMITE_DAMAGE;
      this.applyDamageToPatron(patron, smiteDmg, {
        byPlayer: true,
        dirX: nx,
        dirZ: nz,
        sharp: true,
        heavy: true,
        staggerSec: 1.6,
        weaponId: "fists",
        forcedZone: "head",
        ignoreZoneMult: true,
        breaksGuard: true,
        canDecapitate: true,
      });
    }

    if (hitAny) {
      this.hitstopTimer = Math.max(this.hitstopTimer, HITSTOP_KO_SEC);
      this.hitConfirmTimer = 0.34;
      this.hitConfirmKo = true;
    }
    return true;
  }

  private clearTransientCombatState(): void {
    this.isBlocking = false;
    this.parryWindowTimer = 0;
    this.parryFlashTimer = 0;
    this.guardBreakTimer = 0;
    this.isChargingAttack = false;
    this.heavyChargeSec = 0;
    this.isSprinting = false;
    this.berserkTimer = 0;
    this.smiteAimTimer = 0;
    this.hitstopTimer = 0;
    this.swingTimer = 0;
    this.swingDuration = 0;
    this.swingIsHeavy = false;
    this.swingIsUppercut = false;
    this.swingHeavyChargeAlpha = 0;
    this.swingHitResolved = false;
    this.swingBufferTimer = 0;
    this.kickTimer = 0;
    this.kickIsKoKick = false;
    this.kickHitResolved = false;
    this.kickBufferTimer = 0;
    this.attackLockUntilRelease = false;
    this.shiftChordActive = false;
    this.shiftChordHoldSec = 0;
    this.lightSwingCanPromoteToCharge = false;
    this.lightSwingHoldSec = 0;
    this.pendingLightSwingEvent = false;
  }

  setVictory(): void {
    if (this.mode === "victory") {
      return;
    }
    for (const patron of this.patrons) {
      if (patron.state !== "downed") {
        patron.hp = 0;
        patron.state = "downed";
        patron.face = "ko";
        patron.koProgress = 1;
        patron.bloodLevel = 1;
        patron.bowlingActive = false;
      }
    }
    if (this.elapsedSec < 1) {
      this.elapsedSec = 84;
    }
    const speedBonus = Math.max(
      0,
      Math.round((SCORE_SPEED_PAR_SEC - this.elapsedSec) * SCORE_SPEED_BONUS_PER_SEC),
    );
    this.score += speedBonus;
    this.lastRank = computeBarRank(this.score, this.elapsedSec, this.parryCount, this.maxCombo);
    const saved = saveBarRecord(
      {
        score: this.score,
        timeSec: Math.max(1, this.elapsedSec),
        maxCombo: this.maxCombo,
        won: true,
      },
      this.storage,
      this.levelId,
    );
    this.allLevelRecords = saved.allRecords;
    this.records = saved.records;
    this.lastRunWasNewRecord = saved.isNewRecord;
    this.mode = "victory";
    this.endSelectedIndex = 0;
    this.clearTransientCombatState();
    this.showToast(this.level.victoryToast, "blood", 5.0);
    this.pushEvent({ type: "victory", score: this.score, rank: this.lastRank });
  }

  setDefeat(): void {
    if (this.mode === "defeat") {
      return;
    }
    this.playerHp = 0;
    const saved = saveBarRecord(
      {
        score: this.score,
        timeSec: Math.max(1, this.elapsedSec),
        maxCombo: this.maxCombo,
        won: false,
      },
      this.storage,
      this.levelId,
    );
    this.allLevelRecords = saved.allRecords;
    this.records = saved.records;
    this.lastRunWasNewRecord = saved.isNewRecord;
    this.mode = "defeat";
    this.endSelectedIndex = 0;
    this.clearTransientCombatState();
    this.showToast("KNOCKED OUT!", "alert", 5.0);
    this.pushEvent({ type: "defeat" });
  }

  /**
   * Deterministically creates dramatic brawl chaos (damaged & KO'd foreground patrons
   * plus flying crimson blood voxels and floor/wall splatters) for E2E & visual tuning.
   */
  spawnTestChaos(koCount = 4): void {
    if (this.mode === "menu") {
      this.resetRun(false);
    }
    this.triggerBrawl();
    if (this.equippedWeapon === "fists") {
      const signatureWeapon: WeaponId =
        this.levelId === "disco"
          ? "pimp-cane"
          : this.levelId === "prison"
            ? "police-baton"
            : "machete";
      this.equipWeapon(signatureWeapon);
    }
    this.setRage(65);

    // Sort conscious non-boss patrons by distance to player
    const targets = this.patrons
      .filter((p) => p.state !== "downed" && p.archetype !== "boss")
      .sort(
        (a, b) =>
          Math.hypot(a.x - this.playerX, a.z - this.playerZ) -
          Math.hypot(b.x - this.playerX, b.z - this.playerZ),
      );

    const clampedKo = Math.max(1, Math.min(targets.length - 2, koCount));
    for (let i = 0; i < targets.length && i < clampedKo + 3; i += 1) {
      const patron = targets[i];
      if (!patron) continue;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;

      if (i < clampedKo) {
        this.applyDamageToPatron(patron, patron.hp + 20, {
          byPlayer: true,
          dirX: nx,
          dirZ: nz,
          sharp: true,
          heavy: true,
          staggerSec: 1.0,
          weaponId: this.equippedWeapon,
          forcedZone: i === 0 ? "head" : "torso",
          ignoreZoneMult: true,
          canDecapitate: i === 0,
        });
        patron.koProgress = 1;
      } else {
        this.applyDamageToPatron(patron, Math.round(patron.maxHp * 0.55), {
          byPlayer: true,
          dirX: nx,
          dirZ: nz,
          sharp: true,
          heavy: false,
          staggerSec: 0.4,
          weaponId: this.equippedWeapon,
          forcedZone: "head",
          ignoreZoneMult: true,
        });
      }
    }

    // Coat the central brawl floor in front of the player with bold crimson voxel blood pools
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    const rightX = fwdZ;
    const rightZ = -fwdX;
    const floorPools: readonly {
      readonly fwd: number;
      readonly side: number;
      readonly scale: number;
      readonly count: number;
    }[] = [
      { fwd: 1.75, side: -0.95, scale: 1.05, count: 4 },
      { fwd: 2.35, side: 0.25, scale: 0.92, count: 4 },
      { fwd: 3.15, side: 1.25, scale: 1.1, count: 4 },
      { fwd: 3.7, side: -0.55, scale: 0.85, count: 3 },
    ];
    for (const pool of floorPools) {
      const px = this.playerX + fwdX * pool.fwd + rightX * pool.side;
      const pz = this.playerZ + fwdZ * pool.fwd + rightZ * pool.side;
      const floorY = getFloorHeightAt(px, pz, this.playerY + 0.2, this.level);
      this.bloodSplatterCount += pool.count;
      this.pushEvent({
        type: "bloodSplatter",
        x: px,
        y: floorY + 0.008,
        z: pz,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        scale: pool.scale,
        count: pool.count,
        dirX: fwdX,
        dirZ: fwdZ,
      });
    }
    this.weaponBloodLevel = 0.7;
    this.refreshTargetingMetrics();
  }

  getRemainingPatrons(): number {
    let count = 0;
    for (const p of this.patrons) {
      if (p.state !== "downed") count += 1;
    }
    return count;
  }

  getKoCount(): number {
    return this.patrons.length - this.getRemainingPatrons();
  }

  getSwingProgress(): number {
    if (this.swingTimer <= 0 || this.swingDuration <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, 1 - this.swingTimer / this.swingDuration));
  }

  getKickProgress(): number {
    if (this.kickTimer <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, 1 - this.kickTimer / KICK_DURATION_SEC));
  }

  getHeavyChargeRatio(): number {
    if (!this.isChargingAttack || this.heavyChargeSec <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, this.heavyChargeSec / HEAVY_MAX_CHARGE_SEC));
  }

  getKoKickReadyRatio(): number {
    if (this.koKickCooldown <= 0) {
      return 1;
    }
    return Math.max(0, Math.min(1, 1 - this.koKickCooldown / KO_KICK_COOLDOWN_SEC));
  }

  getStateSnapshot(): BrawlStateSnapshot {
    const remaining = this.getRemainingPatrons();
    const spec = getWeaponSpec(this.equippedWeapon);
    const out = this.snapshotScratch;
    out.levelId = this.levelId;
    out.levelTitle = this.level.title;
    out.levelShortName = this.level.shortName;
    out.levelBannerTitle = this.level.bannerTitle;
    out.levelEra = this.level.eraSubtitle;
    out.levelTagline = this.level.tagline;
    out.levelMusicTheme = this.level.musicTheme;
    out.calmBadgeLabel = this.level.calmBadgeLabel;
    out.brawlBadgeLabel = this.level.brawlBadgeLabel;
    out.victoryTitle = this.level.victoryTitle;
    out.bossName = this.level.bossName;
    out.mode = this.mode;
    out.brawlActive = this.brawlActive;
    out.bossActive = this.bossActive;
    out.worldRevision = this.worldRevision;
    out.frozen = this.isSimulationFrozen();
    out.elapsedSec = this.elapsedSec;
    out.playerHp = Math.round(this.playerHp);
    out.playerMaxHp = PLAYER_MAX_HP;
    out.playerStamina = Math.round(this.playerStamina);
    out.playerRage = Math.round(this.playerRage);
    out.berserkActive = this.berserkTimer > 0;
    out.berserkRemainingSec = this.berserkTimer;
    out.equippedWeapon = this.equippedWeapon;
    out.weaponDurability = this.weaponDurability;
    out.weaponMaxDurability = spec.durability;
    out.weaponAmmo = this.weaponAmmo;
    out.weaponMaxAmmo = spec.maxAmmo ?? 0;
    out.weaponBloodLevel = this.weaponBloodLevel;
    out.isBlocking = this.isBlocking;
    out.isCrouching = this.isCrouching;
    out.isSprinting = this.isSprinting;
    out.heavyChargeRatio = this.getHeavyChargeRatio();
    out.isSwinging = this.swingTimer > 0;
    out.swingProgress = this.getSwingProgress();
    out.isKicking = this.kickTimer > 0;
    out.kickProgress = this.getKickProgress();
    out.koKickReadyRatio = this.getKoKickReadyRatio();
    out.smiteAiming = this.smiteAimTimer > 0;
    out.smiteAimRemainingSec = this.smiteAimTimer;
    out.hitstopRemainingSec = this.hitstopTimer;
    out.hitConfirmTimer = this.hitConfirmTimer;
    out.hitConfirmKo = this.hitConfirmKo;
    out.nearestEnemyAngle = this.nearestEnemyAngle;
    out.lookSensitivity = this.lookSensitivity;
    out.remainingPatrons = remaining;
    out.totalPatrons = this.patrons.length;
    out.koCount = this.patrons.length - remaining;
    out.playerKoCount = this.playerKoCount;
    out.combo = this.combo;
    out.maxCombo = this.maxCombo;
    out.parryCount = this.parryCount;
    out.weaponKoCount = this.weaponKoCount;
    out.score = this.score;
    out.bloodSplatterCount = this.bloodSplatterCount;
    out.targetedPickup = this.targetedPickup;
    out.enemyInStrikeRange = this.enemyInStrikeRange;
    out.x = this.playerX;
    out.y = this.playerY;
    out.z = this.playerZ;
    out.yaw = this.playerYaw;
    out.pitch = this.playerPitch;
    out.zone = getZoneAt(this.playerX, this.playerY, this.playerZ, this.level);
    out.damageFlashTimer = this.damageFlashTimer;
    out.parryFlashTimer = this.parryFlashTimer;
    out.lastDamageAngle = this.lastDamageAngle;
    out.records = this.records;
    out.allLevelRecords = this.allLevelRecords;
    out.lastRank = this.lastRank;
    out.lastRunWasNewRecord = this.lastRunWasNewRecord;
    return out;
  }

  consumeEvents(): readonly SimEvent[] {
    if (this.events.length === 0) {
      return EMPTY_EVENTS;
    }
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  private pushEvent(event: SimEvent): void {
    this.events.push(event);
  }

  private showToast(text: string, tone: HudToast["tone"], durationSec = 3.0): void {
    this.toast = { text, tone, remainingSec: durationSec };
  }

  private hasClearCombatLine(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): boolean {
    return hasLineOfSight(x1, y1, z1, x2, y2, z2, this.colliders, true);
  }

  // ============================================================================
  // Main Tick Update
  // ============================================================================

  update(dtSec: number, input: InputSnapshot): void {
    if (this.debugPanelPaused) {
      return;
    }
    if (this.mode === "menu") {
      this.updateMenuInput(input);
      this.advanceCalmIdles(Number.isFinite(dtSec) ? Math.max(0, dtSec) : 0);
      return;
    }
    if (this.mode === "paused") {
      this.updatePauseInput(input);
      return;
    }
    if (this.mode === "victory" || this.mode === "defeat") {
      this.updateEndInput(input);
      return;
    }

    if (input.justPressed.pause) {
      this.setPaused(true);
      return;
    }

    if (this.isSimulationFrozen()) {
      this.refreshTargetingMetrics();
      return;
    }

    if (this.attackLockUntilRelease && !input.held.triggerRight) {
      this.attackLockUntilRelease = false;
    }
    if (!input.held.triggerRight) {
      this.emptyClickEmittedThisHold = false;
    }
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
    }

    const dt = Number.isFinite(dtSec) ? Math.max(0, Math.min(0.05, dtSec)) : 0;
    if (dt <= 0) {
      this.refreshTargetingMetrics();
      return;
    }

    this.elapsedSec += dt;

    // Update HUD & feedback timers even during micro-hitstop
    if (this.toast) {
      this.toast.remainingSec -= dt;
      if (this.toast.remainingSec <= 0) {
        this.toast = null;
      }
    }
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer = Math.max(0, this.damageFlashTimer - dt);
    }
    if (this.parryFlashTimer > 0) {
      this.parryFlashTimer = Math.max(0, this.parryFlashTimer - dt);
    }
    if (this.hitConfirmTimer > 0) {
      this.hitConfirmTimer = Math.max(0, this.hitConfirmTimer - dt);
      if (this.hitConfirmTimer === 0) {
        this.hitConfirmKo = false;
      }
    }

    // Micro-hitstop: briefly freeze combat motion while preserving camera look & input buffers!
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.applyStickLook(dt, input);
      if (this.actionGuardFrames === 0 && !this.attackLockUntilRelease) {
        if (input.justPressed.triggerRight) {
          this.swingBufferTimer = INPUT_BUFFER_WINDOW_SEC;
        }
        const hitstopMoveMag = Math.hypot(input.moveX, input.moveY);
        const isSimultaneousShiftChord =
          input.justPressed.bumperLeft &&
          (input.justPressed.stickLeft || (input.held.stickLeft && !this.prevStickLeftHeld));
        if (
          input.justPressed.bumperLeft &&
          (!isSimultaneousShiftChord || hitstopMoveMag <= SPRINT_MOVE_THRESHOLD)
        ) {
          this.kickBufferTimer = INPUT_BUFFER_WINDOW_SEC;
        }
        if (input.justPressed.triggerLeft && this.guardBreakTimer <= 0) {
          this.parryWindowTimer = PARRY_WINDOW_SEC;
        }
      }
      this.prevStickLeftHeld = input.held.stickLeft;
      this.refreshTargetingMetrics();
      return;
    }

    if (this.parryWindowTimer > 0) {
      this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    }
    if (this.guardBreakTimer > 0) {
      this.guardBreakTimer = Math.max(0, this.guardBreakTimer - dt);
    }
    if (this.swingBufferTimer > 0) {
      this.swingBufferTimer = Math.max(0, this.swingBufferTimer - dt);
    }
    if (this.kickBufferTimer > 0) {
      this.kickBufferTimer = Math.max(0, this.kickBufferTimer - dt);
    }
    if (this.firearmCooldownTimer > 0) {
      this.firearmCooldownTimer = Math.max(0, this.firearmCooldownTimer - dt);
    }
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) {
        this.combo = 0;
      }
    }
    if (this.berserkTimer > 0) {
      this.berserkTimer = Math.max(0, this.berserkTimer - dt);
      if (this.berserkTimer === 0) {
        this.pushEvent({ type: "berserkEnd" });
      }
    }

    const worldScale = this.smiteAimTimer > 0 ? SMITE_TIME_SCALE : 1;
    const worldDt = dt * worldScale;

    this.updatePlayerLookAndMove(dt, input);
    this.updatePlayerCombat(dt, input);
    this.updatePlayerRegen(dt);
    this.updateProjectiles(worldDt);
    this.updatePatrons(worldDt);
    this.checkBossAndVictoryTriggers();
    this.prevStickLeftHeld = input.held.stickLeft;
    this.refreshTargetingMetrics();
  }

  private advanceCalmIdles(dt: number): void {
    if (dt <= 0) return;
    for (const patron of this.patrons) {
      if (patron.state === "calm") {
        patron.walkPhase += dt * 1.6;
      }
    }
  }

  private updateMenuInput(input: InputSnapshot): void {
    if (this.howToPlayOpen) {
      if (input.justPressed.cancel || input.justPressed.confirm || input.justPressed.pause) {
        this.howToPlayOpen = false;
        this.pushEvent({ type: "uiBack" });
      }
      return;
    }
    if (input.justPressed.left || input.justPressed.dpadLeft || input.justPressed.bumperLeft) {
      this.cycleLevel(-1);
    } else if (
      input.justPressed.right ||
      input.justPressed.dpadRight ||
      input.justPressed.bumperRight
    ) {
      this.cycleLevel(1);
    } else if (input.justPressed.up) {
      const next = (this.menuSelectedIndex - 1 + MENU_OPTIONS.length) % MENU_OPTIONS.length;
      this.setMenuSelectedIndex(next);
    } else if (input.justPressed.down) {
      const next = (this.menuSelectedIndex + 1) % MENU_OPTIONS.length;
      this.setMenuSelectedIndex(next);
    } else if (input.justPressed.confirm) {
      const opt = MENU_OPTIONS[this.menuSelectedIndex] ?? "start";
      this.activateMenuOption(opt);
    } else if (input.justPressed.cancel) {
      this.returnToLauncherRequested = true;
      this.pushEvent({ type: "uiBack" });
    }
  }

  private updatePauseInput(input: InputSnapshot): void {
    if (this.pauseGuardFrames > 0) {
      this.pauseGuardFrames -= 1;
      return;
    }
    if (input.justPressed.pause || input.justPressed.cancel) {
      this.setPaused(false);
      return;
    }
    if (input.justPressed.up) {
      const next = (this.pauseSelectedIndex - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length;
      this.setPauseSelectedIndex(next);
    } else if (input.justPressed.down) {
      const next = (this.pauseSelectedIndex + 1) % PAUSE_OPTIONS.length;
      this.setPauseSelectedIndex(next);
    } else if (input.justPressed.confirm) {
      const opt = PAUSE_OPTIONS[this.pauseSelectedIndex] ?? "resume";
      this.activatePauseOption(opt);
    }
  }

  private updateEndInput(input: InputSnapshot): void {
    if (input.justPressed.left || input.justPressed.dpadLeft || input.justPressed.up) {
      const next = (this.endSelectedIndex - 1 + END_OPTIONS.length) % END_OPTIONS.length;
      this.setEndSelectedIndex(next);
    } else if (input.justPressed.right || input.justPressed.dpadRight || input.justPressed.down) {
      const next = (this.endSelectedIndex + 1) % END_OPTIONS.length;
      this.setEndSelectedIndex(next);
    } else if (input.justPressed.confirm) {
      const opt = END_OPTIONS[this.endSelectedIndex] ?? "restart";
      this.activateEndOption(opt);
    } else if (input.justPressed.cancel) {
      this.openMainMenu();
    }
  }

  private applyStickLook(dt: number, input: InputSnapshot): void {
    if (Math.abs(input.aimX) > 0.001) {
      this.playerYaw = wrapAngle(
        this.playerYaw + input.aimX * PLAYER_TURN_SPEED * this.lookSensitivity * dt,
      );
    }
    if (Math.abs(input.aimY) > 0.001) {
      this.playerPitch = Math.max(
        PLAYER_MIN_PITCH,
        Math.min(
          PLAYER_MAX_PITCH,
          this.playerPitch - input.aimY * PLAYER_PITCH_SPEED * this.lookSensitivity * dt,
        ),
      );
    }
  }

  // ============================================================================
  // Player Movement, Sprint, Crouch, Jumping, Body Collision & Fall Damage
  // ============================================================================

  private updatePlayerLookAndMove(dt: number, input: InputSnapshot): void {
    this.applyStickLook(dt, input);

    const canAct = this.actionGuardFrames === 0;

    // Crouch toggle (`cancel` = B / C during gameplay)
    if (canAct && input.justPressed.cancel && !this.isBlocking) {
      this.isCrouching = !this.isCrouching;
      if (this.isCrouching) {
        this.isSprinting = false;
      }
    }

    // Horizontal movement relative to playerYaw (forward = (+sin(yaw), +cos(yaw)))
    const rawForward = -input.moveY;
    const rawRight = input.moveX;
    const moveMag = Math.hypot(rawForward, rawRight);
    const normForward = moveMag > 1 ? rawForward / moveMag : rawForward;
    const normRight = moveMag > 1 ? rawRight / moveMag : rawRight;

    // Sprint (`stickLeft` = L3 / Shift-sprint)
    if (this.playerStamina >= 12 || this.berserkTimer > 0) {
      this.sprintExhausted = false;
    }
    const wantsSprint =
      canAct &&
      input.held.stickLeft &&
      moveMag > SPRINT_MOVE_THRESHOLD &&
      !this.isBlocking &&
      this.guardBreakTimer <= 0 &&
      !this.sprintExhausted &&
      (this.berserkTimer > 0 || this.playerStamina > 2);

    if (wantsSprint) {
      this.isCrouching = false;
      this.isSprinting = true;
      if (this.berserkTimer <= 0) {
        this.playerStamina = Math.max(0, this.playerStamina - SPRINT_STAMINA_DRAIN_PER_SEC * dt);
        if (this.playerStamina <= 0) {
          this.sprintExhausted = true;
          this.isSprinting = false;
        }
      }
    } else {
      this.isSprinting = false;
    }

    let baseSpeed: number;
    if (this.guardBreakTimer > 0) {
      baseSpeed = PLAYER_BLOCK_SPEED * 0.75;
    } else if (this.isCrouching) {
      baseSpeed = PLAYER_CROUCH_SPEED;
    } else if (this.isBlocking) {
      baseSpeed = PLAYER_BLOCK_SPEED;
    } else if (this.isSprinting) {
      baseSpeed = Math.max(
        PLAYER_SPRINT_SPEED,
        this.berserkTimer > 0 ? PLAYER_BERSERK_SPEED * 1.15 : PLAYER_SPRINT_SPEED,
      );
    } else if (this.berserkTimer > 0) {
      baseSpeed = PLAYER_BERSERK_SPEED;
    } else {
      baseSpeed = PLAYER_WALK_SPEED;
    }

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const wishVx = (sinY * normForward + cosY * normRight) * baseSpeed;
    const wishVz = (cosY * normForward - sinY * normRight) * baseSpeed;

    this.playerVx = wishVx;
    this.playerVz = wishVz;

    // Jump (A / Space)
    if (canAct && input.justPressed.actionPrimary && this.playerGrounded) {
      this.isCrouching = false;
      this.playerVy = PLAYER_JUMP_VELOCITY;
      this.playerGrounded = false;
      this.playerFallStartY = this.playerY;
    }

    // Integrate vertical velocity before horizontal collision so jumping onto tables & over railings feels crisp
    const prevY = this.playerY;
    const wasGrounded = this.playerGrounded;
    this.playerVy -= GRAVITY * dt;
    this.playerY += this.playerVy * dt;

    const nextX = this.playerX + this.playerVx * dt;
    const nextZ = this.playerZ + this.playerVz * dt;
    const resolved = resolveMovement(
      this.playerX,
      this.playerY,
      this.playerZ,
      PLAYER_RADIUS,
      nextX,
      nextZ,
      this.colliders,
      false,
      this.level,
      this.moveScratch,
    );

    // Separate player from intact destructible props
    const propResolved = resolveDestructiblePropSeparation(
      resolved.x,
      this.playerY,
      resolved.z,
      PLAYER_RADIUS,
      this.destructibleProps,
      this.propMoveScratch,
    );

    let px = propResolved.x;
    let pz = propResolved.z;

    // Solid player-vs-patron body separation (prevent walking straight through enemies)
    let pushedByPatron = false;
    for (const patron of this.patrons) {
      if (patron.state === "downed" || patron.state === "knocked_down") continue;
      if (Math.abs(patron.y - this.playerY) > 1.55) continue;
      const dx = px - patron.x;
      const dz = pz - patron.z;
      const minDist = PLAYER_RADIUS + patron.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      pushedByPatron = true;
      let nx = 1;
      let nz = 0;
      let dist = 0;
      if (distSq > 1e-8) {
        dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
      }
      const overlap = minDist - dist;
      const playerShare = patron.archetype === "boss" ? 0.92 : 0.78;
      px += nx * overlap * playerShare;
      pz += nz * overlap * playerShare;

      if (patron.archetype !== "boss") {
        const nudge = overlap * (1 - playerShare);
        const patronSafe = resolveMovement(
          patron.x,
          patron.y,
          patron.z,
          patron.radius,
          patron.x - nx * nudge,
          patron.z - nz * nudge,
          this.colliders,
          false,
          this.level,
          this.moveScratch,
        );
        patron.x = patronSafe.x;
        patron.z = patronSafe.z;
      }
    }

    if (pushedByPatron || propResolved.hitWall) {
      const clamped = resolveMovement(
        this.playerX,
        this.playerY,
        this.playerZ,
        PLAYER_RADIUS,
        px,
        pz,
        this.colliders,
        false,
        this.level,
        this.moveScratch,
      );
      px = clamped.x;
      pz = clamped.z;
    }

    const movedDist = Math.hypot(px - this.playerX, pz - this.playerZ);
    this.playerX = px;
    this.playerZ = pz;
    this.playerSpeed = dt > 0 ? movedDist / dt : 0;
    if (this.playerGrounded && this.playerSpeed > 0.25) {
      this.playerWalkPhase += dt * this.playerSpeed * 1.9;
      const stride = Math.floor(this.playerWalkPhase / Math.PI);
      if (stride > this.lastFootstepStride) {
        this.lastFootstepStride = stride;
        this.pushEvent({ type: "footstep", landing: false });
      }
    }

    const floorY = getFloorHeightAt(this.playerX, this.playerZ, prevY, this.level);
    const ceilingY = getCeilingHeightAt(this.playerX, this.playerZ, prevY, this.level);
    const maxPlayerY = Math.max(floorY, ceilingY - (this.getPlayerEyeHeight() + 0.12));
    if (this.playerY > maxPlayerY) {
      this.playerY = maxPlayerY;
      this.playerVy = Math.min(0, this.playerVy);
    }
    if (this.playerY <= floorY) {
      const fallHeight = this.playerFallStartY - floorY;
      this.playerY = floorY;
      this.playerVy = 0;
      this.playerGrounded = true;
      this.playerFallStartY = floorY;

      if (!wasGrounded) {
        this.pushEvent({ type: "footstep", landing: true });
        if (fallHeight >= PLAYER_FALL_DAMAGE_MIN_HEIGHT && this.mode === "playing") {
          this.playerHp = Math.max(0, this.playerHp - PLAYER_FALL_DAMAGE_AMOUNT);
          this.timeSincePlayerHurt = 0;
          this.damageFlashTimer = 0.36;
          this.lastDamageAngle = 0;
          this.pushEvent({
            type: "playerHurt",
            damage: PLAYER_FALL_DAMAGE_AMOUNT,
            blocked: false,
            fromX: this.playerX,
            fromZ: this.playerZ,
          });
          if (this.playerHp <= 0) {
            this.setDefeat();
            return;
          }
        }
      }
    } else if (this.playerGrounded && this.playerY - floorY <= 0.35 && this.playerVy <= 0) {
      // Stick smoothly when walking down stairs
      this.playerY = floorY;
      this.playerVy = 0;
      this.playerFallStartY = floorY;
    } else {
      if (wasGrounded) {
        this.playerFallStartY = prevY;
      } else if (this.playerY > this.playerFallStartY) {
        this.playerFallStartY = this.playerY;
      }
      this.playerGrounded = false;
    }

    // Crossing a level restricted boundary (e.g., Prison's yellow line or Disco VIP / DJ Booth) ignites the brawl!
    if (!this.brawlActive && this.level.restrictedTrigger) {
      const breached = this.level.restrictedTrigger.rects.some(
        (rect) =>
          this.playerX >= rect.minX &&
          this.playerX <= rect.maxX &&
          this.playerZ >= rect.minZ &&
          this.playerZ <= rect.maxZ &&
          (rect.minY === undefined || this.playerY >= rect.minY),
      );
      if (breached) {
        this.triggerBrawl(this.level.restrictedTrigger.toast);
      }
    }

    // Stepping deep into the Backroom ignites the Brawl & Boss!
    if (
      !this.brawlActive &&
      this.playerZ > this.level.backroomTriggerZ &&
      isInBackroom(this.playerX, this.playerZ, this.level)
    ) {
      this.activateBoss();
    }
  }

  // ============================================================================
  // Player Combat: Block/Parry, Uppercut, Melee/Firearms, Kick, Pickup, Drop, Powers
  // ============================================================================

  private updatePlayerCombat(dt: number, input: InputSnapshot): void {
    const canAct = this.actionGuardFrames === 0;
    const notGuardBroken = this.guardBreakTimer <= 0;
    const attackAllowed = canAct && notGuardBroken && !this.attackLockUntilRelease;

    // Cooldowns
    if (this.kickCooldown > 0) {
      this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    }
    if (this.koKickCooldown > 0) {
      this.koKickCooldown = Math.max(0, this.koKickCooldown - dt);
    }

    // Smite slow-mo targeting mode
    if (this.smiteAimTimer > 0) {
      this.smiteAimTimer = Math.max(0, this.smiteAimTimer - dt);
      if ((attackAllowed && input.justPressed.triggerRight) || this.smiteAimTimer === 0) {
        this.fireSmite();
        if (input.held.triggerRight) {
          this.attackLockUntilRelease = true;
        }
      }
      return;
    }

    // Disambiguate KBM Shift (simultaneous bumperLeft + stickLeft) from independent Xbox LB / L3:
    // - Xbox LB (without simultaneous L3) always kicks immediately.
    // - KBM Shift while stationary (moveMag <= 0.15) kicks immediately.
    // - KBM Shift while moving (moveMag > 0.15) sprints cleanly; only a quick tap release (<= 0.18s) kicks.
    const moveMag = Math.hypot(input.moveX, input.moveY);
    const isSimultaneousShiftChord =
      input.justPressed.bumperLeft &&
      (input.justPressed.stickLeft || (input.held.stickLeft && !this.prevStickLeftHeld));
    const directKickPressed =
      input.justPressed.bumperLeft &&
      (!isSimultaneousShiftChord || moveMag <= SPRINT_MOVE_THRESHOLD);

    let shiftTapKickReleased = false;
    if (isSimultaneousShiftChord && moveMag > SPRINT_MOVE_THRESHOLD) {
      if (canAct && notGuardBroken && !this.isBlocking) {
        this.shiftChordActive = true;
        this.shiftChordHoldSec = dt;
      }
    } else if (this.shiftChordActive) {
      if (input.held.bumperLeft && input.held.stickLeft) {
        this.shiftChordHoldSec += dt;
      } else {
        shiftTapKickReleased =
          this.shiftChordHoldSec <= SHIFT_KICK_TAP_MAX_SEC &&
          canAct &&
          notGuardBroken &&
          !this.isBlocking;
        this.shiftChordActive = false;
        this.shiftChordHoldSec = 0;
      }
    }

    // Input buffering while busy mid-swing / mid-kick
    if (
      attackAllowed &&
      input.justPressed.triggerRight &&
      (this.swingTimer > 0 || this.kickTimer > 0)
    ) {
      this.swingBufferTimer = INPUT_BUFFER_WINDOW_SEC;
    }
    if (
      canAct &&
      notGuardBroken &&
      (directKickPressed || shiftTapKickReleased) &&
      (this.swingTimer > 0 || this.kickTimer > 0)
    ) {
      this.kickBufferTimer = INPUT_BUFFER_WINDOW_SEC;
    }

    // Swing-cancel into Block/Parry during late recovery
    if (
      canAct &&
      notGuardBroken &&
      input.justPressed.triggerLeft &&
      this.swingTimer > 0 &&
      (this.swingHitResolved || this.getSwingProgress() >= 0.45) &&
      this.playerStamina > 2
    ) {
      this.swingTimer = 0;
      this.swingDuration = 0;
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
      this.lightSwingCanPromoteToCharge = false;
      this.lightSwingHoldSec = 0;
      this.pendingLightSwingEvent = false;
      this.parryWindowTimer = PARRY_WINDOW_SEC;
    }

    // Block & Timed Parry (LT / RMB / E)
    if (
      canAct &&
      notGuardBroken &&
      input.justPressed.triggerLeft &&
      this.swingTimer <= 0 &&
      this.kickTimer <= 0
    ) {
      this.parryWindowTimer = PARRY_WINDOW_SEC;
    }
    this.isBlocking =
      canAct &&
      notGuardBroken &&
      input.held.triggerLeft &&
      this.swingTimer <= 0 &&
      this.kickTimer <= 0 &&
      this.playerStamina > 2;

    if (this.isBlocking) {
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
      this.isSprinting = false;

      // Block + Attack Uppercut Counter!
      if (
        attackAllowed &&
        input.justPressed.triggerRight &&
        (this.berserkTimer > 0 || this.playerStamina >= HEAVY_STAMINA_COST)
      ) {
        this.isBlocking = false;
        this.parryWindowTimer = 0;
        this.attackLockUntilRelease = input.held.triggerRight;
        this.triggerMeleeSwing(true, 0.5, true);
      }
    }

    // 3-Tier Rage Powers:
    // - dpadUp (1): Shockwave (50)
    // - dpadRight (2): Berserk (100) — directly selectable even at 150 full Rage
    // - dpadDown (3): Smite (150)
    // - actionSecondary (X / R): highest affordable tier (Smite 150 -> Berserk 100 -> Shockwave 50)
    if (canAct && notGuardBroken) {
      if (input.justPressed.dpadDown && this.playerRage >= SMITE_RAGE_COST) {
        this.triggerPower("smite");
      } else if (
        input.justPressed.dpadRight &&
        this.playerRage >= BERSERK_RAGE_COST &&
        this.berserkTimer <= 0
      ) {
        this.triggerPower("berserk");
      } else if (input.justPressed.dpadUp && this.playerRage >= SHOCKWAVE_RAGE_COST) {
        this.triggerPower("shockwave");
      } else if (input.justPressed.actionSecondary) {
        if (this.playerRage >= SMITE_RAGE_COST) {
          this.triggerPower("smite");
        } else if (this.playerRage >= BERSERK_RAGE_COST && this.berserkTimer <= 0) {
          this.triggerPower("berserk");
        } else if (this.playerRage >= SHOCKWAVE_RAGE_COST) {
          this.triggerPower("shockwave");
        }
      }
    }

    // Drop Equipped Weapon (dpadLeft or hold bumperRight >= 0.45s without grabbing)
    if (
      canAct &&
      input.justPressed.dpadLeft &&
      this.berserkTimer <= 0 &&
      this.equippedWeapon !== "fists" &&
      this.swingTimer <= 0
    ) {
      this.dropEquippedWeapon();
    }

    // Pick Up Weapon (RB / F) & Hold-RB to Drop
    if (canAct && input.justPressed.bumperRight && this.swingTimer <= 0) {
      this.pickupHoldSec = 0;
      this.pickupJustGrabbedThisHold = this.tryPickupTargetedWeapon();
    }
    if (canAct && input.held.bumperRight && this.swingTimer <= 0) {
      if (!this.pickupJustGrabbedThisHold && this.equippedWeapon !== "fists") {
        this.pickupHoldSec += dt;
        if (this.pickupHoldSec >= DROP_HOLD_DURATION_SEC) {
          this.pickupHoldSec = 0;
          this.pickupJustGrabbedThisHold = true;
          this.dropEquippedWeapon();
        }
      }
    } else {
      this.pickupHoldSec = 0;
      this.pickupJustGrabbedThisHold = false;
    }

    // Throw Held Weapon (Y / Q) — disabled during Berserk (fists override) and mid-swing
    if (
      canAct &&
      notGuardBroken &&
      input.justPressed.actionTertiary &&
      this.berserkTimer <= 0 &&
      this.equippedWeapon !== "fists" &&
      this.swingTimer <= 0
    ) {
      this.throwEquippedWeapon();
    }

    // Front Kick / KO Kick (LB / Shift tap or stationary Shift) — supports input buffering
    const wantsKick = directKickPressed || shiftTapKickReleased || this.kickBufferTimer > 0;
    if (
      canAct &&
      notGuardBroken &&
      wantsKick &&
      this.swingTimer <= 0 &&
      this.kickCooldown <= 0 &&
      this.kickTimer <= 0 &&
      (this.berserkTimer > 0 || this.playerStamina >= KICK_STAMINA_COST)
    ) {
      this.kickBufferTimer = 0;
      this.startFrontKick();
    }

    // Firearms & Light/Heavy Melee Attack (RT / LMB)
    const activeWeapon: WeaponId = this.berserkTimer > 0 ? "fists" : this.equippedWeapon;
    const activeSpec = getWeaponSpec(activeWeapon);
    const hasLoadedFirearm =
      activeSpec.kind === "firearm" && this.weaponAmmo > 0 && this.berserkTimer <= 0;

    if (attackAllowed && !this.isBlocking && this.swingTimer <= 0 && this.kickTimer <= 0) {
      if (hasLoadedFirearm) {
        this.isChargingAttack = false;
        this.heavyChargeSec = 0;
        const wantsShot = input.justPressed.triggerRight || this.swingBufferTimer > 0;
        if (wantsShot && this.firearmCooldownTimer <= 0) {
          this.swingBufferTimer = 0;
          this.fireEquippedFirearm();
        }
      } else {
        // Dry-click feedback when pulling trigger on an empty firearm before clubbing
        if (
          activeSpec.kind === "firearm" &&
          this.weaponAmmo === 0 &&
          isFirearmId(activeWeapon) &&
          input.justPressed.triggerRight &&
          !this.emptyClickEmittedThisHold
        ) {
          this.emptyClickEmittedThisHold = true;
          this.pushEvent({ type: "gunEmptyClick", weaponId: activeWeapon });
          this.showToast("OUT OF AMMO — CLUBBING!", "info", 1.8);
        }

        // Immediate press-commit light attack (zero release latency under real SharedInput where
        // justPressed.triggerRight always co-occurs with held.triggerRight === true).
        // If held past HEAVY_PROMOTE_HOLD_SEC before hit resolution, promotes seamlessly into heavy charge!
        if (this.swingBufferTimer > 0) {
          this.swingBufferTimer = 0;
          const promotable = input.held.triggerRight;
          this.startMeleeSwing(false, 0, false, promotable);
          this.lightSwingCanPromoteToCharge = promotable;
          this.lightSwingHoldSec = 0;
        } else if (input.justPressed.triggerRight) {
          this.swingBufferTimer = 0;
          const promotable = input.held.triggerRight;
          this.startMeleeSwing(false, 0, false, promotable);
          this.lightSwingCanPromoteToCharge = promotable;
          this.lightSwingHoldSec = 0;
        } else if (input.held.triggerRight) {
          this.swingBufferTimer = 0;
          if (!this.isChargingAttack) {
            this.isChargingAttack = true;
            this.heavyChargeSec = 0;
          }
          this.heavyChargeSec = Math.min(HEAVY_MAX_CHARGE_SEC, this.heavyChargeSec + dt);
          // Auto-release at full heavy charge!
          if (this.heavyChargeSec >= HEAVY_MAX_CHARGE_SEC) {
            const canAffordHeavy =
              this.berserkTimer > 0 || this.playerStamina >= HEAVY_STAMINA_COST;
            this.isChargingAttack = false;
            this.heavyChargeSec = 0;
            this.attackLockUntilRelease = true;
            this.triggerMeleeSwing(canAffordHeavy, 1.0, false);
          }
        } else if (this.isChargingAttack) {
          const wantsHeavy = this.heavyChargeSec >= HEAVY_CHARGE_THRESHOLD_SEC;
          const chargeAlpha = wantsHeavy
            ? Math.max(
                0,
                Math.min(
                  1,
                  (this.heavyChargeSec - HEAVY_CHARGE_THRESHOLD_SEC) /
                    Math.max(0.01, HEAVY_MAX_CHARGE_SEC - HEAVY_CHARGE_THRESHOLD_SEC),
                ),
              )
            : 0;
          const canAffordHeavy = this.berserkTimer > 0 || this.playerStamina >= HEAVY_STAMINA_COST;
          this.isChargingAttack = false;
          this.heavyChargeSec = 0;
          this.triggerMeleeSwing(wantsHeavy && canAffordHeavy, chargeAlpha, false);
        }
      }
    } else if (!input.held.triggerRight) {
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
    }

    // Promote a sustained light-attack hold into Heavy Charge before impact resolution
    if (this.swingTimer > 0 && this.lightSwingCanPromoteToCharge) {
      if (attackAllowed && !this.isBlocking && input.held.triggerRight && !this.swingHitResolved) {
        this.lightSwingHoldSec += dt;
        if (this.lightSwingHoldSec >= HEAVY_PROMOTE_HOLD_SEC) {
          this.swingTimer = 0;
          this.swingDuration = 0;
          this.swingHitResolved = false;
          this.pendingLightSwingEvent = false;
          this.lightSwingCanPromoteToCharge = false;
          this.swingComboStep = (this.swingComboStep + 2) % 3;
          this.isChargingAttack = true;
          this.heavyChargeSec = Math.min(HEAVY_MAX_CHARGE_SEC, this.lightSwingHoldSec);
          this.lightSwingHoldSec = 0;
        }
      } else {
        this.lightSwingCanPromoteToCharge = false;
        this.lightSwingHoldSec = 0;
        if (this.pendingLightSwingEvent) {
          this.pendingLightSwingEvent = false;
          this.pushEvent({
            type: "swing",
            weaponId: this.swingWeaponId,
            heavy: this.swingIsHeavy,
            comboStep: this.swingComboStep,
          });
        }
      }
    }

    // Advance active melee swing
    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
      const progress = this.getSwingProgress();
      if (!this.swingHitResolved && progress >= 0.34) {
        if (this.pendingLightSwingEvent) {
          this.pendingLightSwingEvent = false;
          this.pushEvent({
            type: "swing",
            weaponId: this.swingWeaponId,
            heavy: this.swingIsHeavy,
            comboStep: this.swingComboStep,
          });
        }
        this.lightSwingCanPromoteToCharge = false;
        this.lightSwingHoldSec = 0;
        this.swingHitResolved = true;
        this.resolvePlayerMeleeHit();
      }
    }

    // Advance active front kick
    if (this.kickTimer > 0) {
      this.kickTimer = Math.max(0, this.kickTimer - dt);
      const progress = this.getKickProgress();
      if (!this.kickHitResolved && progress >= 0.28) {
        this.kickHitResolved = true;
        this.resolvePlayerKickHit();
      }
    }
  }

  triggerMeleeSwing(heavy: boolean, heavyChargeAlpha = 0, isUppercut = false): void {
    this.startMeleeSwing(heavy, heavyChargeAlpha, isUppercut, false);
  }

  private startMeleeSwing(
    heavy: boolean,
    heavyChargeAlpha: number,
    isUppercut: boolean,
    deferSwingEvent: boolean,
  ): void {
    const activeWeapon: WeaponId = this.berserkTimer > 0 ? "fists" : this.equippedWeapon;
    const spec = getWeaponSpec(activeWeapon);
    if (heavy && this.berserkTimer <= 0) {
      this.playerStamina = Math.max(0, this.playerStamina - HEAVY_STAMINA_COST);
    }

    this.swingWeaponId = activeWeapon;
    this.swingIsHeavy = heavy;
    this.swingIsUppercut = isUppercut;
    this.swingHeavyChargeAlpha = heavy ? Math.max(0, Math.min(1, heavyChargeAlpha)) : 0;
    this.swingDuration = heavy ? spec.swingDurationSec * 1.2 : spec.swingDurationSec;
    this.swingTimer = this.swingDuration;
    this.swingHitResolved = false;
    this.swingComboStep = (this.swingComboStep + 1) % 3;
    this.lightSwingCanPromoteToCharge = false;
    this.lightSwingHoldSec = 0;
    this.pendingLightSwingEvent = deferSwingEvent;

    if (!deferSwingEvent) {
      this.pushEvent({
        type: "swing",
        weaponId: activeWeapon,
        heavy,
        comboStep: this.swingComboStep,
      });
    }

    // Swinging aggressively near any patron ignites the brawl!
    if (!this.brawlActive && this.hasConsciousPatronWithin(4.8)) {
      this.triggerBrawl();
    }
  }

  fireEquippedFirearm(): boolean {
    if (this.berserkTimer > 0 || !isFirearmId(this.equippedWeapon)) {
      return false;
    }
    const weaponId = this.equippedWeapon;
    const spec = getWeaponSpec(weaponId);
    if (this.weaponAmmo <= 0) {
      this.pushEvent({ type: "gunEmptyClick", weaponId });
      return false;
    }

    this.weaponAmmo = Math.max(0, this.weaponAmmo - 1);
    this.firearmCooldownTimer = spec.firearmCooldownSec ?? 0.4;
    this.swingWeaponId = weaponId;
    this.swingIsHeavy = false;
    this.swingIsUppercut = false;
    this.swingDuration = 0.22;
    this.swingTimer = 0.22;
    this.swingHitResolved = true;

    const eyeY = this.playerY + this.getPlayerEyeHeight();
    const muzzleY = eyeY - 0.14;
    const cosP = Math.cos(this.playerPitch);
    const baseDirX = Math.sin(this.playerYaw) * cosP;
    const baseDirY = Math.sin(this.playerPitch);
    const baseDirZ = Math.cos(this.playerYaw) * cosP;

    const muzzleX = this.playerX + baseDirX * 0.55;
    const muzzleZ = this.playerZ + baseDirZ * 0.55;

    this.pushEvent({
      type: "gunshot",
      weaponId,
      x: muzzleX,
      y: muzzleY,
      z: muzzleZ,
      dirX: baseDirX,
      dirY: baseDirY,
      dirZ: baseDirZ,
      byPlayer: true,
    });

    if (!this.brawlActive) {
      this.triggerBrawl();
    }

    const pellets = spec.firearmPellets ?? 1;
    const spread = spec.firearmSpreadRad ?? 0.025;
    const range = spec.firearmRange ?? 20;
    const totalDamage = spec.firearmDamage ?? 68;
    const pelletDamage = Math.max(1, Math.round(totalDamage / pellets));

    // Right and up basis vectors perpendicular to aim ray
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);
    const upX = -Math.sin(this.playerYaw) * Math.sin(this.playerPitch);
    const upY = Math.cos(this.playerPitch);
    const upZ = -Math.cos(this.playerYaw) * Math.sin(this.playerPitch);

    let landedPatronHit = false;
    let landedKo = false;
    let emittedWallImpact = false;

    for (let pIdx = 0; pIdx < pellets; pIdx += 1) {
      const offset = PELLET_OFFSETS[pIdx % PELLET_OFFSETS.length] ?? [0, 0];
      const ox = pellets === 1 ? 0 : offset[0] * spread;
      const oy = pellets === 1 ? 0 : offset[1] * spread;
      let dirX = baseDirX + rightX * ox + upX * oy;
      let dirY = baseDirY + upY * oy;
      let dirZ = baseDirZ + rightZ * ox + upZ * oy;
      const dLen = Math.hypot(dirX, dirY, dirZ) || 1;
      dirX /= dLen;
      dirY /= dLen;
      dirZ /= dLen;

      const wallHit = raycastWallHit(
        this.playerX,
        muzzleY,
        this.playerZ,
        dirX,
        dirY,
        dirZ,
        range,
        this.colliders,
        true,
      );
      const maxDist = wallHit.hit ? wallHit.distance : range;

      // Check destructible props along pellet 3D ray
      let closestProp: DestructiblePropState | null = null;
      let closestPropT = maxDist;
      for (const prop of this.destructibleProps) {
        if (prop.broken) continue;
        const propH = getDestructiblePropHeight(prop.kind);
        const hitT = intersectRayCylinder(
          this.playerX,
          muzzleY,
          this.playerZ,
          dirX,
          dirY,
          dirZ,
          closestPropT,
          prop.x,
          prop.z,
          prop.radius + 0.08,
          prop.y - 0.1,
          prop.y + propH + 0.1,
        );
        if (hitT > 0 && hitT <= closestPropT) {
          closestPropT = hitT;
          closestProp = prop;
        }
      }

      // Check patrons along pellet 3D ray
      let bestPatron: PatronEntity | null = null;
      let bestPatronT = closestPropT;
      let bestHitY = muzzleY;
      let bestHitX = this.playerX;
      let bestHitZ = this.playerZ;

      for (const patron of this.patrons) {
        if (patron.state === "downed") continue;
        const maxH =
          patron.state === "knocked_down" ? 0.65 * patron.heightScale : 1.92 * patron.heightScale;
        const hitT = intersectRayCylinder(
          this.playerX,
          muzzleY,
          this.playerZ,
          dirX,
          dirY,
          dirZ,
          bestPatronT,
          patron.x,
          patron.z,
          patron.radius + 0.12,
          patron.y - 0.08,
          patron.y + maxH,
        );
        if (hitT > 0 && hitT <= bestPatronT) {
          bestPatronT = hitT;
          bestPatron = patron;
          bestHitX = this.playerX + dirX * hitT;
          bestHitY = muzzleY + dirY * hitT;
          bestHitZ = this.playerZ + dirZ * hitT;
        }
      }

      if (bestPatron) {
        const zone = this.classifyHitZoneFromImpact(bestPatron, bestHitX, bestHitY, bestHitZ);
        const hLen = Math.hypot(dirX, dirZ);
        const nx = hLen > 1e-5 ? dirX / hLen : Math.sin(this.playerYaw);
        const nz = hLen > 1e-5 ? dirZ / hLen : Math.cos(this.playerYaw);
        const kb = weaponId === "shotgun" ? 2.2 : 3.2;
        bestPatron.vx += nx * kb;
        bestPatron.vz += nz * kb;
        if (weaponId === "shotgun") {
          bestPatron.vy = Math.max(bestPatron.vy, 1.8);
          bestPatron.grounded = false;
          bestPatron.fallStartY = bestPatron.y;
        }
        const wasAlive = bestPatron.hp > 0;
        this.applyDamageToPatron(bestPatron, pelletDamage, {
          byPlayer: true,
          dirX: nx,
          dirZ: nz,
          sharp: weaponId === "shotgun",
          heavy: weaponId === "shotgun",
          staggerSec: weaponId === "shotgun" ? 0.75 : 0.4,
          weaponId,
          forcedZone: zone,
          breaksGuard: true,
          canDecapitate: weaponId === "shotgun" || zone === "head",
        });
        landedPatronHit = true;
        if (wasAlive && bestPatron.hp <= 0) {
          landedKo = true;
        }
      } else if (closestProp) {
        this.damageDestructibleProp(closestProp, pelletDamage, true);
      } else if (wallHit.hit && !emittedWallImpact) {
        emittedWallImpact = true;
        this.pushEvent({
          type: "worldImpact",
          x: wallHit.x,
          y: wallHit.y,
          z: wallHit.z,
          material: colliderImpactMaterial(wallHit.colliderId, this.colliders),
          weaponId,
        });
      }
    }

    if (landedPatronHit) {
      this.addRage(RAGE_HEAVY_HIT_GAIN);
      this.hitstopTimer = Math.max(
        this.hitstopTimer,
        landedKo ? HITSTOP_KO_SEC : HITSTOP_HEAVY_SEC,
      );
      this.hitConfirmTimer = landedKo ? 0.34 : 0.22;
      this.hitConfirmKo = landedKo;
    }

    return true;
  }

  private classifyHitZoneFromImpact(
    patron: PatronEntity,
    impactX: number,
    impactY: number,
    impactZ: number,
  ): DamageZone {
    if (patron.state === "knocked_down") {
      return "head";
    }
    const relH = (impactY - patron.y) / Math.max(0.5, patron.heightScale);
    if (relH >= 1.45) {
      return "head";
    }
    if (relH < 0.78) {
      return "legs";
    }
    // Chest/shoulder band: check lateral offset along patron's local right vector
    const rx = impactX - patron.x;
    const rz = impactZ - patron.z;
    const localSide = rx * Math.cos(patron.yaw) - rz * Math.sin(patron.yaw);
    if (Math.abs(localSide) >= 0.18 * patron.widthScale) {
      return localSide > 0 ? "rightArm" : "leftArm";
    }
    return "torso";
  }

  private resolvePlayerMeleeHit(): void {
    const spec = getWeaponSpec(this.swingWeaponId);
    const berserk = this.berserkTimer > 0;
    const heavyScale = this.swingIsHeavy ? 1.0 + 0.25 * this.swingHeavyChargeAlpha : 1.0;
    const baseDmg = this.swingIsHeavy ? spec.heavyDamage * heavyScale : spec.lightDamage;
    const damage = Math.round(baseDmg * (berserk ? BERSERK_DAMAGE_MULT : 1));
    const knockback =
      (this.swingIsHeavy ? spec.heavyKnockback * heavyScale : spec.knockback) *
      (berserk ? 1.55 : 1);
    const reach = spec.reach + (berserk ? 0.35 : 0);

    const cosP = Math.cos(this.playerPitch);
    const lookX = Math.sin(this.playerYaw) * cosP;
    const lookY = Math.sin(this.playerPitch);
    const lookZ = Math.cos(this.playerYaw) * cosP;
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    const eyeY = this.playerY + this.getPlayerEyeHeight();
    const strikeOriginY = this.playerY + (this.isCrouching ? 0.92 : 1.42);

    const candidates: {
      patron: PatronEntity;
      dist: number;
      nx: number;
      nz: number;
      zone: DamageZone;
    }[] = [];

    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dy = Math.abs(patron.y - this.playerY);
      if (dy > 1.75) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + patron.radius) continue;
      const nx = dist > 1e-4 ? dx / dist : fwdX;
      const nz = dist > 1e-4 ? dz / dist : fwdZ;
      const dotXZ = nx * fwdX + nz * fwdZ;
      if (dotXZ < 0.4 && dist > 0.85) continue;

      // Pitch-aware 3D attack cone check
      const bodyLow = patron.y;
      const bodyHigh =
        patron.state === "knocked_down"
          ? patron.y + 0.55 * patron.heightScale
          : patron.y + 1.85 * patron.heightScale;
      const clampedTargetY = Math.max(bodyLow, Math.min(bodyHigh, eyeY + lookY * dist));
      const toY = clampedTargetY - eyeY;
      const dist3d = Math.hypot(dx, toY, dz) || 1;
      const dot3d = (dx * lookX + toY * lookY + dz * lookZ) / dist3d;
      if (dot3d < 0.35 && dist > 0.85) continue;

      const checkY =
        patron.state === "knocked_down" ? patron.y + 0.35 : patron.y + 1.15 * patron.heightScale;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          this.playerY + (this.isCrouching ? 0.95 : 1.25),
          this.playerZ,
          patron.x,
          checkY,
          patron.z,
        )
      ) {
        continue;
      }

      // Compute impact point along aim ray for positional damage zone
      const rayT = dist / Math.max(0.25, cosP);
      const impactX = this.playerX + lookX * rayT;
      const impactY = strikeOriginY + lookY * rayT;
      const impactZ = this.playerZ + lookZ * rayT;
      const zone: DamageZone = this.swingIsUppercut
        ? "head"
        : this.classifyHitZoneFromImpact(patron, impactX, impactY, impactZ);

      candidates.push({ patron, dist, nx, nz, zone });
    }

    // Check destructible props in melee cone
    let hitDestructibleProp = false;
    for (const prop of this.destructibleProps) {
      if (prop.broken) continue;
      const dx = prop.x - this.playerX;
      const dz = prop.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + prop.radius) continue;
      if (Math.abs(prop.y - this.playerY) > 1.75) continue;
      const nx = dist > 1e-4 ? dx / dist : fwdX;
      const nz = dist > 1e-4 ? dz / dist : fwdZ;
      if (nx * fwdX + nz * fwdZ < 0.4 && dist > 0.85) continue;
      this.damageDestructibleProp(prop, damage, true);
      hitDestructibleProp = true;
    }

    if (candidates.length === 0) {
      // Check solid world wall/furniture impact if no patron or prop was hit
      if (!hitDestructibleProp) {
        const wallHit = raycastWallHit(
          this.playerX,
          eyeY,
          this.playerZ,
          lookX,
          lookY,
          lookZ,
          reach,
          this.colliders,
        );
        if (wallHit.hit) {
          this.pushEvent({
            type: "worldImpact",
            x: wallHit.x,
            y: wallHit.y,
            z: wallHit.z,
            material: colliderImpactMaterial(wallHit.colliderId, this.colliders),
            weaponId: this.swingWeaponId,
          });
          // Shatter fragile glass bottles when smashed against walls/counters
          if (
            !berserk &&
            this.equippedWeapon === "beer-bottle" &&
            this.swingWeaponId === "beer-bottle"
          ) {
            this.consumeEquippedWeaponDurability();
          }
        }
      } else if (
        !berserk &&
        this.equippedWeapon !== "fists" &&
        this.equippedWeapon === this.swingWeaponId &&
        spec.durability > 0
      ) {
        this.consumeEquippedWeaponDurability();
      }
      return;
    }

    candidates.sort((a, b) => a.dist - b.dist);
    const maxHits = Math.min(spec.maxTargets, candidates.length);
    let landedAny = false;
    let landedKo = false;
    let landedHeadshot = false;

    for (let i = 0; i < maxHits; i += 1) {
      const target = candidates[i];
      if (!target) continue;
      landedAny = true;

      const wasAlive = target.patron.hp > 0;
      const isGroundFinisher = target.patron.state === "knocked_down";
      const isUppercut = this.swingIsUppercut;

      target.patron.vx += target.nx * knockback;
      target.patron.vz += target.nz * knockback;
      if (isUppercut) {
        target.patron.vy = Math.max(target.patron.vy, 5.6);
        target.patron.grounded = false;
        target.patron.fallStartY = target.patron.y;
      } else if (this.swingIsHeavy || berserk || spec.kind === "heavy-blunt") {
        target.patron.vy = Math.max(target.patron.vy, 2.2);
        target.patron.grounded = false;
        target.patron.fallStartY = target.patron.y;
      }

      const finalBaseDamage = isGroundFinisher
        ? Math.round(damage * GROUND_POUND_DAMAGE_MULT)
        : damage;

      const heavyStaggerSec = 0.65 + 0.45 * this.swingHeavyChargeAlpha;
      const staggerSec = this.swingIsHeavy
        ? berserk
          ? Math.max(0.85, heavyStaggerSec)
          : heavyStaggerSec
        : berserk
          ? 0.85
          : 0.32;

      this.applyDamageToPatron(target.patron, finalBaseDamage, {
        byPlayer: true,
        dirX: target.nx,
        dirZ: target.nz,
        sharp: spec.sharp,
        heavy: this.swingIsHeavy || berserk || isUppercut,
        staggerSec,
        weaponId: this.swingWeaponId,
        forcedZone: target.zone,
        knockdownOnHit: isUppercut,
        breaksGuard: this.swingIsHeavy || berserk || isUppercut,
        canDecapitate: spec.sharp || this.swingIsHeavy || berserk,
        ignoreZoneMult: isGroundFinisher,
      });

      if (target.zone === "head") {
        landedHeadshot = true;
      }
      if (wasAlive && target.patron.hp <= 0) {
        landedKo = true;
        if (isGroundFinisher) {
          this.showToast("GROUND FINISHER!", "blood", 1.8);
        }
      }
    }

    if (landedAny) {
      this.weaponBloodLevel = Math.min(1, this.weaponBloodLevel + (this.swingIsHeavy ? 0.28 : 0.2));
      this.addRage(this.swingIsHeavy ? RAGE_HEAVY_HIT_GAIN : RAGE_HIT_GAIN);
      this.hitstopTimer = Math.max(
        this.hitstopTimer,
        landedKo
          ? HITSTOP_KO_SEC
          : this.swingIsHeavy || landedHeadshot || berserk
            ? HITSTOP_HEAVY_SEC
            : HITSTOP_LIGHT_SEC,
      );
      this.hitConfirmTimer = landedKo ? 0.34 : 0.22;
      this.hitConfirmKo = landedKo;

      if (
        !berserk &&
        this.equippedWeapon !== "fists" &&
        this.equippedWeapon === this.swingWeaponId &&
        spec.durability > 0
      ) {
        this.consumeEquippedWeaponDurability();
      }
    }
  }

  private consumeEquippedWeaponDurability(): void {
    const prevWeapon = this.equippedWeapon;
    const spec = getWeaponSpec(prevWeapon);
    this.weaponDurability = Math.max(0, this.weaponDurability - 1);
    if (this.weaponDurability > 0) {
      return;
    }

    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    this.pushEvent({
      type: "weaponBreak",
      weaponId: prevWeapon,
      material: spec.breakMaterial,
      x: this.playerX + fwdX * 1.1,
      y: this.playerY + 1.25,
      z: this.playerZ + fwdZ * 1.1,
    });

    if (spec.transformsOnBreak) {
      const nextSpec = getWeaponSpec(spec.transformsOnBreak);
      this.equippedWeapon = spec.transformsOnBreak;
      this.weaponDurability = nextSpec.durability;
      this.weaponAmmo = nextSpec.maxAmmo ?? 0;
      const prefix =
        spec.breakMaterial === "glass" ? "BOTTLE SHATTERED" : `${spec.name.toUpperCase()} BROKE`;
      this.showToast(`${prefix} -> ${nextSpec.name.toUpperCase()}!`, "blood", 2.2);
    } else {
      this.equippedWeapon = "fists";
      this.weaponDurability = 0;
      this.weaponAmmo = 0;
      this.weaponBloodLevel = 0;
      this.showToast(`${spec.name.toUpperCase()} BROKE!`, "info", 2.0);
    }
  }

  startFrontKick(): void {
    if (this.berserkTimer <= 0) {
      this.playerStamina = Math.max(0, this.playerStamina - KICK_STAMINA_COST);
    }
    const isKoKick = this.koKickCooldown <= 0;
    this.kickIsKoKick = isKoKick;
    this.isBlocking = false;
    this.isChargingAttack = false;
    this.heavyChargeSec = 0;
    this.lightSwingCanPromoteToCharge = false;
    this.lightSwingHoldSec = 0;
    this.pendingLightSwingEvent = false;
    this.kickTimer = KICK_DURATION_SEC;
    this.kickCooldown = PUSH_KICK_COOLDOWN_SEC;
    if (isKoKick) {
      this.koKickCooldown = KO_KICK_COOLDOWN_SEC;
    }
    this.kickHitResolved = false;

    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    this.pushEvent({
      type: "kick",
      x: this.playerX + fwdX * 0.8,
      y: this.playerY + 0.85,
      z: this.playerZ + fwdZ * 0.8,
      dirX: fwdX,
      dirZ: fwdZ,
      isKoKick,
    });

    if (!this.brawlActive && this.hasConsciousPatronWithin(4.2)) {
      this.triggerBrawl();
    }
  }

  private resolvePlayerKickHit(): void {
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);

    // Kicking destructible props shatters them immediately!
    for (const prop of this.destructibleProps) {
      if (prop.broken) continue;
      const dx = prop.x - this.playerX;
      const dz = prop.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > KICK_REACH + prop.radius || Math.abs(prop.y - this.playerY) > 1.55) continue;
      const nx = dist > 1e-4 ? dx / dist : fwdX;
      const nz = dist > 1e-4 ? dz / dist : fwdZ;
      if (nx * fwdX + nz * fwdZ < 0.45 && dist > 0.85) continue;
      this.damageDestructibleProp(prop, this.kickIsKoKick ? prop.maxHp : 28, true);
    }

    let bestPatron: PatronEntity | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    let bestNx = fwdX;
    let bestNz = fwdZ;

    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dy = Math.abs(patron.y - this.playerY);
      if (dy > 1.55) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > KICK_REACH + patron.radius) continue;
      const nx = dist > 1e-4 ? dx / dist : fwdX;
      const nz = dist > 1e-4 ? dz / dist : fwdZ;
      const dot = nx * fwdX + nz * fwdZ;
      if (dot < 0.45 && dist > 0.85) continue;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          this.playerY + 1.0,
          this.playerZ,
          patron.x,
          patron.y + 1.0 * patron.heightScale,
          patron.z,
        )
      ) {
        continue;
      }
      if (dist < bestDist) {
        bestDist = dist;
        bestPatron = patron;
        bestNx = nx;
        bestNz = nz;
      }
    }

    if (!bestPatron) {
      return;
    }

    const damage = Math.round(KICK_DAMAGE * (this.berserkTimer > 0 ? BERSERK_DAMAGE_MULT : 1));
    const impulse = this.kickIsKoKick ? KICK_IMPULSE * 1.2 : KICK_IMPULSE;
    bestPatron.vx = bestNx * impulse;
    bestPatron.vz = bestNz * impulse;
    bestPatron.vy = KICK_LIFT_VELOCITY;
    bestPatron.fallStartY = bestPatron.y;
    bestPatron.y += 0.35;
    bestPatron.grounded = false;
    bestPatron.bowlingActive = true;
    bestPatron.bowledHitIds.length = 0;

    const wasAlive = bestPatron.hp > 0;
    this.applyDamageToPatron(bestPatron, damage, {
      byPlayer: true,
      dirX: bestNx,
      dirZ: bestNz,
      sharp: false,
      heavy: true,
      staggerSec: KICK_STAGGER_SEC,
      weaponId: "fists",
      forcedZone: "torso",
      ignoreZoneMult: true,
      knockdownOnHit: this.kickIsKoKick,
      breaksGuard: true,
    });
    this.addRage(RAGE_HIT_GAIN);
    const ko = wasAlive && bestPatron.hp <= 0;
    this.hitstopTimer = Math.max(
      this.hitstopTimer,
      ko ? HITSTOP_KO_SEC : this.kickIsKoKick ? HITSTOP_HEAVY_SEC : HITSTOP_LIGHT_SEC,
    );
    this.hitConfirmTimer = ko ? 0.34 : 0.22;
    this.hitConfirmKo = ko;
  }

  tryPickupTargetedWeapon(): boolean {
    this.refreshTargetingMetrics();
    if (!this.targetedPickup) {
      return false;
    }
    const pickupIdx = this.pickups.findIndex(
      (p) => !p.collected && p.id === this.targetedPickup?.id,
    );
    const pickup = pickupIdx >= 0 ? this.pickups[pickupIdx] : undefined;
    if (!pickup) {
      return false;
    }

    // Remove collected entry immediately so `this.pickups` never grows unboundedly
    pickup.collected = true;
    this.pickups.splice(pickupIdx, 1);

    // Drop old weapon at player's feet if currently holding one
    if (this.equippedWeapon !== "fists") {
      const oldSpec = getWeaponSpec(this.equippedWeapon);
      if (this.weaponDurability > 0 || oldSpec.durability === 0) {
        this.spawnDroppedPickup(
          this.equippedWeapon,
          this.weaponDurability,
          this.playerX,
          this.playerY,
          this.playerZ,
          this.playerYaw,
          this.playerX,
          this.playerZ,
          this.weaponAmmo,
        );
      }
    }

    const pickedSpec = getWeaponSpec(pickup.weaponId);
    this.equippedWeapon = pickup.weaponId;
    this.weaponDurability = pickup.durability;
    this.weaponAmmo = pickup.ammo ?? pickedSpec.maxAmmo ?? 0;
    this.weaponBloodLevel = 0;
    this.targetedPickup = null;

    const isProvocation =
      pickup.isMooseMachete || Boolean(this.level.provocationPickupIds?.includes(pickup.id));

    this.pushEvent({
      type: "weaponPickup",
      weaponId: pickup.weaponId,
      fromMooseHead: isProvocation,
    });

    if (pickup.isMooseMachete) {
      this.triggerBrawl("YOU PULLED THE MOOSE MACHETE — BAR BRAWL!");
    } else if (isProvocation) {
      this.triggerBrawl(`YOU TOOK THE TROPHY — ${this.level.brawlBadgeLabel}!`);
    } else {
      this.showToast(`EQUIPPED ${pickedSpec.name.toUpperCase()}`, "info", 1.8);
    }
    return true;
  }

  dropEquippedWeapon(): boolean {
    if (this.berserkTimer > 0 || this.equippedWeapon === "fists" || this.swingTimer > 0) {
      return false;
    }
    const weaponId = this.equippedWeapon;
    const durability = this.weaponDurability;
    const ammo = this.weaponAmmo;
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);

    this.equippedWeapon = "fists";
    this.weaponDurability = 0;
    this.weaponAmmo = 0;
    this.weaponBloodLevel = 0;

    this.spawnDroppedPickup(
      weaponId,
      durability,
      this.playerX + fwdX * 0.7,
      this.playerY,
      this.playerZ + fwdZ * 0.7,
      this.playerYaw,
      this.playerX,
      this.playerZ,
      ammo,
    );
    this.showToast("DROPPED WEAPON", "info", 1.4);
    return true;
  }

  throwEquippedWeapon(): boolean {
    if (this.berserkTimer > 0 || this.equippedWeapon === "fists") {
      return false;
    }
    const weaponId = this.equippedWeapon;
    const spec = getWeaponSpec(weaponId);
    const durability = spec.durability === 0 ? 0 : Math.max(1, this.weaponDurability);
    const ammo = this.weaponAmmo;
    this.equippedWeapon = "fists";
    this.weaponDurability = 0;
    this.weaponAmmo = 0;
    this.weaponBloodLevel = 0;

    const cosP = Math.cos(this.playerPitch);
    const dirX = Math.sin(this.playerYaw) * cosP;
    const dirY = Math.sin(this.playerPitch);
    const dirZ = Math.cos(this.playerYaw) * cosP;

    const startX = this.playerX + dirX * 0.6;
    const startY = this.playerY + this.getPlayerEyeHeight() - 0.15 + dirY * 0.4;
    const startZ = this.playerZ + dirZ * 0.6;

    this.projectiles.push({
      id: `proj-${String(this.nextDynamicId++)}`,
      weaponId,
      durability,
      ammo,
      x: startX,
      y: startY,
      z: startZ,
      vx: dirX * THROW_SPEED,
      vy: dirY * THROW_SPEED + 1.4,
      vz: dirZ * THROW_SPEED,
      yaw: this.playerYaw,
      spin: 0,
      ageSec: 0,
      fromPlayer: true,
    });

    this.pushEvent({
      type: "weaponThrow",
      weaponId,
      x: startX,
      y: startY,
      z: startZ,
    });

    if (!this.brawlActive && this.hasConsciousPatronWithin(6.5)) {
      this.triggerBrawl();
    }
    return true;
  }

  private spawnDroppedPickup(
    weaponId: PickupWeaponId,
    durability: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    originX = x,
    originZ = z,
    ammo?: number,
  ): void {
    const safePos = resolveMovement(
      originX,
      y,
      originZ,
      0.24,
      x,
      z,
      this.colliders,
      false,
      this.level,
      this.moveScratch,
    );
    // Clamp probe elevation below mezzanineSupportY when dropping beneath a balcony/catwalk
    // so thrown weapons bouncing off walls never snap up onto the upper deck.
    const probeY =
      y < this.level.mezzanineSupportY
        ? Math.min(y + 0.3, this.level.mezzanineSupportY - 0.05)
        : y + 0.3;
    const floorY = getFloorHeightAt(safePos.x, safePos.z, probeY, this.level);
    const spec = getWeaponSpec(weaponId);
    this.pickups.push({
      id: `drop-${String(this.nextDynamicId++)}`,
      weaponId,
      durability,
      ammo: ammo ?? spec.maxAmmo ?? 0,
      x: safePos.x,
      y: floorY,
      z: safePos.z,
      yaw,
      isMooseMachete: false,
      collected: false,
    });
  }

  private damageDestructibleProp(
    prop: DestructiblePropState,
    damage: number,
    byPlayer: boolean,
  ): boolean {
    if (prop.broken) {
      return false;
    }
    prop.hp = Math.max(0, prop.hp - damage);
    if (prop.hp > 0) {
      this.pushEvent({
        type: "worldImpact",
        x: prop.x,
        y: prop.y + 0.6,
        z: prop.z,
        material: prop.breakMaterial,
        weaponId: byPlayer ? this.swingWeaponId : "fists",
      });
      return false;
    }

    prop.broken = true;
    this.brokenColliderIds.add(prop.id);
    this.colliders = filterCollidersExcludingBroken(this.level.colliders, this.brokenColliderIds);

    this.pushEvent({
      type: "propBreak",
      propId: prop.id,
      kind: prop.kind,
      material: prop.breakMaterial,
      x: prop.x,
      y: prop.y + 0.5,
      z: prop.z,
    });

    const spec = this.level.destructibleProps.find((s) => s.id === prop.id);
    if (spec?.dropWeaponId) {
      const dropSpec = getWeaponSpec(spec.dropWeaponId);
      this.spawnDroppedPickup(
        spec.dropWeaponId,
        dropSpec.durability,
        prop.x,
        prop.y,
        prop.z,
        prop.rotY,
      );
    }

    if (byPlayer && !this.brawlActive && this.hasConsciousPatronWithin(6.5)) {
      this.triggerBrawl();
    }
    return true;
  }

  private updatePlayerRegen(dt: number): void {
    // Stamina regeneration
    if (!this.isBlocking && !this.isSprinting && this.swingTimer <= 0 && this.kickTimer <= 0) {
      const regen =
        this.berserkTimer > 0 ? PLAYER_STAMINA_REGEN_PER_SEC * 2 : PLAYER_STAMINA_REGEN_PER_SEC;
      this.playerStamina = Math.min(PLAYER_MAX_STAMINA, this.playerStamina + regen * dt);
    }

    // Slow out-of-combat health regeneration up to next 25 HP step
    this.timeSincePlayerHurt += dt;
    if (
      this.timeSincePlayerHurt >= PLAYER_REGEN_DELAY_SEC &&
      this.playerHp > 0 &&
      this.playerHp < PLAYER_MAX_HP
    ) {
      const stepCeiling = Math.min(
        PLAYER_MAX_HP,
        Math.ceil(this.playerHp / PLAYER_REGEN_STEP_HP) * PLAYER_REGEN_STEP_HP,
      );
      if (this.playerHp < stepCeiling) {
        this.playerHp = Math.min(stepCeiling, this.playerHp + PLAYER_REGEN_HP_PER_SEC * dt);
      }
    }
  }

  // ============================================================================
  // Thrown Weapon Projectiles
  // ============================================================================

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj) continue;

      proj.ageSec += dt;
      proj.spin += dt * 14;
      proj.vy -= THROW_GRAVITY * dt;

      const prevX = proj.x;
      const prevY = proj.y;
      const prevZ = proj.z;
      const nextX = prevX + proj.vx * dt;
      const nextY = prevY + proj.vy * dt;
      const nextZ = prevZ + proj.vz * dt;

      const stepDx = nextX - prevX;
      const stepDy = nextY - prevY;
      const stepDz = nextZ - prevZ;
      const stepDist = Math.hypot(stepDx, stepDy, stepDz);

      // 1. Raycast walls/obstacles first to cap sweep distance (prevents wall-bangs)
      const wallHit = raycastWallHit(
        prevX,
        prevY,
        prevZ,
        stepDx,
        stepDy,
        stepDz,
        stepDist + 0.08,
        this.colliders,
      );
      const maxHitDist = wallHit.hit ? Math.min(stepDist, wallHit.distance) : stepDist;
      const frac = stepDist > 1e-6 ? maxHitDist / stepDist : 0;
      const segDx = stepDx * frac;
      const segDy = stepDy * frac;
      const segDz = stepDz * frac;
      const segLenSqXZ = segDx * segDx + segDz * segDz;

      // 2. Sweep conscious patrons along [0, maxHitDist] via closest-point-on-segment
      let hitPatron: PatronEntity | null = null;
      let bestU = Number.POSITIVE_INFINITY;
      let hitX = nextX;
      let hitY = nextY;
      let hitZ = nextZ;

      for (const patron of this.patrons) {
        if (patron.state === "downed") continue;
        const u =
          segLenSqXZ > 1e-8
            ? Math.max(
                0,
                Math.min(1, ((patron.x - prevX) * segDx + (patron.z - prevZ) * segDz) / segLenSqXZ),
              )
            : 0;
        const cx = prevX + segDx * u;
        const cy = prevY + segDy * u;
        const cz = prevZ + segDz * u;
        const distXZ = Math.hypot(cx - patron.x, cz - patron.z);
        if (
          distXZ <= patron.radius + 0.36 &&
          cy >= patron.y - 0.1 &&
          cy <= patron.y + 1.85 * patron.heightScale &&
          u < bestU &&
          this.hasClearCombatLine(prevX, prevY, prevZ, patron.x, cy, patron.z)
        ) {
          bestU = u;
          hitPatron = patron;
          hitX = cx;
          hitY = cy;
          hitZ = cz;
        }
      }

      // Check destructible props along segment before patron/wall
      let hitProp: DestructiblePropState | null = null;
      let bestPropU = hitPatron ? bestU : Number.POSITIVE_INFINITY;
      for (const prop of this.destructibleProps) {
        if (prop.broken) continue;
        const u =
          segLenSqXZ > 1e-8
            ? Math.max(
                0,
                Math.min(1, ((prop.x - prevX) * segDx + (prop.z - prevZ) * segDz) / segLenSqXZ),
              )
            : 0;
        const cx = prevX + segDx * u;
        const cy = prevY + segDy * u;
        const cz = prevZ + segDz * u;
        const propH = getDestructiblePropHeight(prop.kind);
        if (
          Math.hypot(cx - prop.x, cz - prop.z) <= prop.radius + 0.2 &&
          cy >= prop.y - 0.1 &&
          cy <= prop.y + propH + 0.15 &&
          u < bestPropU
        ) {
          bestPropU = u;
          hitProp = prop;
          hitX = cx;
          hitY = cy;
          hitZ = cz;
        }
      }

      if (hitProp) {
        const spec = getWeaponSpec(proj.weaponId);
        this.damageDestructibleProp(hitProp, spec.throwDamage, proj.fromPlayer);
        if (spec.fragileOnThrow) {
          this.pushEvent({
            type: "weaponBreak",
            weaponId: proj.weaponId,
            material: spec.breakMaterial,
            x: hitX,
            y: hitY,
            z: hitZ,
          });
        } else {
          this.spawnDroppedPickup(
            proj.weaponId,
            spec.durability === 0 ? 0 : Math.max(1, proj.durability - 1),
            hitX,
            hitProp.y,
            hitZ,
            proj.yaw,
            prevX,
            prevZ,
            proj.ammo,
          );
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      if (hitPatron) {
        const spec = getWeaponSpec(proj.weaponId);
        const hLen = Math.hypot(proj.vx, proj.vz) || 1;
        const nx = proj.vx / hLen;
        const nz = proj.vz / hLen;

        hitPatron.vx += nx * 5.2;
        hitPatron.vz += nz * 5.2;
        this.applyDamageToPatron(hitPatron, spec.throwDamage, {
          byPlayer: proj.fromPlayer,
          dirX: nx,
          dirZ: nz,
          sharp: spec.sharp,
          heavy: true,
          staggerSec: 1.2,
          weaponId: proj.weaponId,
          forcedZone: "torso",
          ignoreZoneMult: true,
          breaksGuard: true,
        });
        if (proj.fromPlayer) {
          this.addRage(RAGE_HEAVY_HIT_GAIN);
          this.hitConfirmTimer = 0.24;
        }

        if (spec.fragileOnThrow || (spec.durability > 0 && proj.durability <= 1)) {
          this.pushEvent({
            type: "weaponBreak",
            weaponId: proj.weaponId,
            material: spec.breakMaterial,
            x: hitX,
            y: hitY,
            z: hitZ,
          });
        } else {
          this.spawnDroppedPickup(
            proj.weaponId,
            spec.durability === 0 ? 0 : proj.durability - 1,
            hitPatron.x - nx * 0.5,
            hitPatron.y,
            hitPatron.z - nz * 0.5,
            proj.yaw,
            hitPatron.x,
            hitPatron.z,
            proj.ammo,
          );
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      // 3. Resolve wall, floor, or max-flight termination
      const floorY = getFloorHeightAt(nextX, nextZ, Math.max(prevY, nextY), this.level);

      if (wallHit.hit || nextY <= floorY || proj.ageSec >= THROW_MAX_FLIGHT_SEC) {
        const impactX = wallHit.hit ? wallHit.x + wallHit.normalX * 0.25 : nextX;
        const impactY = wallHit.hit ? wallHit.y : Math.max(floorY, nextY);
        const impactZ = wallHit.hit ? wallHit.z + wallHit.normalZ * 0.25 : nextZ;
        const spec = getWeaponSpec(proj.weaponId);

        if (spec.fragileOnThrow) {
          this.pushEvent({
            type: "weaponBreak",
            weaponId: proj.weaponId,
            material: spec.breakMaterial,
            x: impactX,
            y: impactY,
            z: impactZ,
          });
          if (!this.brawlActive) {
            this.triggerBrawl();
          }
        } else {
          this.spawnDroppedPickup(
            proj.weaponId,
            proj.durability,
            impactX,
            impactY,
            impactZ,
            proj.yaw,
            prevX,
            prevZ,
            proj.ammo,
          );
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      proj.x = nextX;
      proj.y = nextY;
      proj.z = nextZ;
    }
  }

  // ============================================================================
  // Patron Free-For-All AI, Seek Weapon, Boss Phases, Bowling & Fall Damage
  // ============================================================================

  private updatePatrons(dt: number): void {
    const enemyDt = this.berserkTimer > 0 ? dt * BERSERK_ENEMY_TIME_SCALE : dt;

    // Count close attackers currently winding up on player
    let closePlayerWindups = 0;
    for (const p of this.patrons) {
      if (p.state === "windup" && p.targetKind === "player" && p.archetype !== "boss") {
        closePlayerWindups += 1;
      }
    }

    for (const patron of this.patrons) {
      if (this.mode !== "playing") {
        break;
      }
      const meta = this.patronMeta[patron.index];

      if (patron.hitFlashTimer > 0) {
        patron.hitFlashTimer = Math.max(0, patron.hitFlashTimer - dt);
        if (patron.hitFlashTimer === 0 && patron.state !== "downed") {
          patron.face = this.brawlActive ? "angry" : "calm";
        }
      }

      // Decay player aggro over LAST_HIT_BY_PLAYER_DECAY_SEC when timer was set by combat
      if (patron.lastHitByPlayerTimer > 0) {
        patron.lastHitByPlayerTimer = Math.max(0, patron.lastHitByPlayerTimer - dt);
        if (patron.lastHitByPlayerTimer === 0) {
          patron.lastHitByPlayer = false;
        }
      }

      if (meta && meta.blockCooldown > 0) {
        meta.blockCooldown = Math.max(0, meta.blockCooldown - enemyDt);
      }

      if (patron.state === "downed") {
        patron.koProgress = Math.min(1, patron.koProgress + dt * 3.4);
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      if (patron.attackCooldown > 0) {
        patron.attackCooldown = Math.max(0, patron.attackCooldown - enemyDt);
      }
      if (patron.swingTimer > 0) {
        patron.swingTimer = Math.max(0, patron.swingTimer - enemyDt);
      }

      // Calm idle state
      if (patron.state === "calm") {
        patron.walkPhase += dt * 1.4;
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Knocked-down state (sprawled on floor, vulnerable to Ground-Pound Finishers, bowls while sliding)
      if (patron.state === "knocked_down") {
        patron.knockdownTimer = Math.max(0, patron.knockdownTimer - enemyDt);
        this.integratePatronPhysics(patron, dt, true);
        if (patron.knockdownTimer <= 0 && patron.grounded) {
          patron.state = "chase";
          patron.bowlingActive = false;
          patron.attackCooldown = Math.max(patron.attackCooldown, 0.45);
        }
        continue;
      }

      // Staggered state (cannot attack; may be bowling into bystanders)
      if (patron.state === "staggered") {
        patron.stateTimer -= enemyDt;
        this.integratePatronPhysics(patron, dt, true);
        if (patron.stateTimer <= 0) {
          patron.state = "chase";
          patron.bowlingActive = false;
        }
        continue;
      }

      // Enemy blocking guard state
      if (patron.state === "blocking") {
        this.facePatronTowardTarget(patron, enemyDt * 9);
        patron.stateTimer -= enemyDt;
        patron.vx *= Math.max(0, 1 - 8 * dt);
        patron.vz *= Math.max(0, 1 - 8 * dt);
        this.integratePatronPhysics(patron, dt, false);
        if (patron.stateTimer <= 0) {
          patron.state = "chase";
        }
        continue;
      }

      // Recovery after swing
      if (patron.state === "recover") {
        patron.stateTimer -= enemyDt;
        this.integratePatronPhysics(patron, dt, false);
        if (patron.stateTimer <= 0) {
          patron.state = "chase";
        }
        continue;
      }

      // Active telegraphed windup -> strike!
      if (patron.state === "windup") {
        this.facePatronTowardTarget(patron, enemyDt * 8);
        patron.stateTimer -= enemyDt;
        this.integratePatronPhysics(patron, dt, false);
        if (patron.stateTimer <= 0) {
          this.executePatronAttack(patron);
        }
        continue;
      }

      // Active `seek_weapon` AI state: move purposefully to a nearby ground weapon!
      if (patron.state === "seek_weapon") {
        patron.stateTimer -= enemyDt;
        const targetPickup = meta?.seekPickupId
          ? this.pickups.find((p) => !p.collected && p.id === meta.seekPickupId)
          : undefined;
        const distToPlayer = Math.hypot(this.playerX - patron.x, this.playerZ - patron.z);
        if (
          !targetPickup ||
          patron.weaponId !== "fists" ||
          patron.stateTimer <= 0 ||
          distToPlayer < 1.85
        ) {
          if (meta) meta.seekPickupId = null;
          patron.state = "chase";
        } else {
          const pdx = targetPickup.x - patron.x;
          const pdz = targetPickup.z - patron.z;
          const pDist = Math.hypot(pdx, pdz);
          if (pDist <= 1.5 && Math.abs(targetPickup.y - patron.y) <= 1.35) {
            const idx = this.pickups.indexOf(targetPickup);
            if (idx >= 0) {
              targetPickup.collected = true;
              this.pickups.splice(idx, 1);
              const wSpec = getWeaponSpec(targetPickup.weaponId);
              patron.weaponId = targetPickup.weaponId;
              patron.weaponDurability = targetPickup.durability;
              patron.weaponAmmo = targetPickup.ammo ?? wSpec.maxAmmo ?? 0;
            }
            if (meta) meta.seekPickupId = null;
            patron.state = "chase";
          } else {
            const arch = PATRON_ARCHETYPES[patron.archetype];
            const navGoal = this.level.resolveNavGoal(
              patron.x,
              patron.y,
              patron.z,
              targetPickup.x,
              targetPickup.y,
              targetPickup.z,
              this.navGoalScratch,
            );
            const gx = navGoal ? navGoal.x : targetPickup.x;
            const gz = navGoal ? navGoal.z : targetPickup.z;
            this.steerPatronToward(patron, gx, gz, arch.moveSpeed * 1.05, enemyDt);
            this.integratePatronPhysics(patron, dt, false);
            continue;
          }
        }
      }

      // Target selection (Player + Free-for-all rival patrons)
      const targetPos = this.selectPatronTarget(patron);
      if (!targetPos) {
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Try scavenging nearby weapon or transitioning to `seek_weapon`
      if (patron.weaponId === "fists" && patron.archetype !== "boss") {
        if (this.tryPatronScavengeOrSeekWeapon(patron)) {
          this.integratePatronPhysics(patron, dt, false);
          continue;
        }
      }

      const arch = PATRON_ARCHETYPES[patron.archetype];
      const isBoss = patron.archetype === "boss";
      const bossProfile = this.level.bossProfile;
      const bossPhase2 = isBoss && patron.bossPhase === 2;
      const moveSpeed = isBoss
        ? bossProfile.moveSpeed * (bossPhase2 ? bossProfile.phase2SpeedMult : 1)
        : arch.moveSpeed;
      const weaponSpec = getWeaponSpec(patron.weaponId);
      const hasLoadedGun = weaponSpec.kind === "firearm" && patron.weaponAmmo > 0;
      const baseAttackRange = isBoss
        ? bossProfile.attackRange + (bossPhase2 && bossProfile.style === "biker-cleave" ? 0.35 : 0)
        : arch.attackRange;
      const effectiveRange = Math.max(baseAttackRange, weaponSpec.reach * 0.9);
      const rangedMaxDist = hasLoadedGun ? Math.min(13.5, weaponSpec.firearmRange ?? 13.5) : 0;

      const dx = targetPos.x - patron.x;
      const dz = targetPos.z - patron.z;
      const dy = targetPos.y - patron.y;
      const distXZ = Math.hypot(dx, dz);

      // Tougher archetypes can raise a brief guard when player charges/swings close in front of them
      if (
        meta &&
        meta.blockCooldown <= 0 &&
        patron.targetKind === "player" &&
        distXZ <= 2.6 &&
        Math.abs(dy) <= 1.2 &&
        (patron.archetype === "bruiser" ||
          patron.archetype === "biker" ||
          patron.archetype === "guard" ||
          isBoss) &&
        (this.isChargingAttack || (this.swingTimer > 0 && !this.swingHitResolved))
      ) {
        meta.blockCooldown = isBoss ? 3.2 : 4.2;
        patron.state = "blocking";
        patron.stateTimer = 0.65;
        patron.yaw = Math.atan2(dx, dz);
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Level-specific floor-change & mezzanine/catwalk stair navigation
      const navGoal = this.level.resolveNavGoal(
        patron.x,
        patron.y,
        patron.z,
        targetPos.x,
        targetPos.y,
        targetPos.z,
        this.navGoalScratch,
      );
      const goalX = navGoal ? navGoal.x : targetPos.x;
      const goalZ = navGoal ? navGoal.z : targetPos.z;

      const gdx = goalX - patron.x;
      const gdz = goalZ - patron.z;
      const gDist = Math.hypot(gdx, gdz);

      // Ranged firearm attack (e.g., Prison catwalk guards with pistols)
      if (
        hasLoadedGun &&
        distXZ <= rangedMaxDist &&
        distXZ > effectiveRange &&
        patron.attackCooldown <= 0 &&
        this.hasClearCombatLine(
          patron.x,
          patron.y + 1.35,
          patron.z,
          targetPos.x,
          targetPos.y + 1.25,
          targetPos.z,
        )
      ) {
        patron.state = "windup";
        patron.stateTimer = 0.55;
        patron.yaw = Math.atan2(dx, dz);
        if (meta) meta.isRangedWindup = true;
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Can melee attack? (requires unobstructed chest-height sightline so patrons never strike through walls)
      if (
        distXZ <= effectiveRange &&
        Math.abs(dy) <= 1.5 &&
        patron.attackCooldown <= 0 &&
        this.hasClearCombatLine(
          patron.x,
          patron.y + 1.2,
          patron.z,
          targetPos.x,
          targetPos.y + 1.2,
          targetPos.z,
        )
      ) {
        const canWindup =
          patron.targetKind !== "player" ||
          isBoss ||
          closePlayerWindups < MAX_SIMULTANEOUS_CLOSE_ATTACKERS;

        if (canWindup) {
          patron.state = "windup";
          const windupBase = isBoss ? bossProfile.windupSec : arch.windupSec;
          patron.stateTimer = bossPhase2 ? windupBase * 0.84 : windupBase;
          patron.yaw = Math.atan2(dx, dz);
          if (meta) meta.isRangedWindup = false;
          if (patron.targetKind === "player" && !isBoss) {
            closePlayerWindups += 1;
          }
          this.integratePatronPhysics(patron, dt, false);
          continue;
        }

        // Orbit/strafe politely while waiting for an opening
        const strafeSign = patron.index % 2 === 0 ? 1 : -1;
        const perpX = (-dz / (distXZ || 1)) * strafeSign;
        const perpZ = (dx / (distXZ || 1)) * strafeSign;
        patron.vx += (perpX * moveSpeed * 0.55 - patron.vx) * Math.min(1, enemyDt * 6);
        patron.vz += (perpZ * moveSpeed * 0.55 - patron.vz) * Math.min(1, enemyDt * 6);
        patron.yaw = lerpAngle(patron.yaw, Math.atan2(dx, dz), enemyDt * 8);
        patron.walkPhase += enemyDt * 4.0;
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Move toward goal with soft separation & stuck-AI recovery
      if (gDist > 0.15) {
        this.steerPatronToward(patron, goalX, goalZ, moveSpeed, enemyDt);

        if (meta && gDist > 1.2) {
          const movedSinceCheck = Math.hypot(
            patron.x - meta.lastProgressX,
            patron.z - meta.lastProgressZ,
          );
          if (movedSinceCheck < 0.12) {
            meta.stuckTimer += enemyDt;
            if (meta.stuckTimer >= 1.4) {
              meta.stuckTimer = 0;
              const sideSign = (patron.index + Math.floor(this.elapsedSec)) % 2 === 0 ? 1 : -1;
              const perpX = (-gdz / gDist) * sideSign;
              const perpZ = (gdx / gDist) * sideSign;
              patron.vx = perpX * moveSpeed * 1.15;
              patron.vz = perpZ * moveSpeed * 1.15;
            }
          } else {
            meta.stuckTimer = 0;
            meta.lastProgressX = patron.x;
            meta.lastProgressZ = patron.z;
          }
        }
      }

      this.integratePatronPhysics(patron, dt, false);
    }
  }

  private steerPatronToward(
    patron: PatronEntity,
    goalX: number,
    goalZ: number,
    moveSpeed: number,
    enemyDt: number,
  ): void {
    const gdx = goalX - patron.x;
    const gdz = goalZ - patron.z;
    const gDist = Math.hypot(gdx, gdz);
    if (gDist <= 1e-4) return;

    let dirX = gdx / gDist;
    let dirZ = gdz / gDist;

    for (const other of this.patrons) {
      if (other === patron || other.state === "downed") continue;
      if (Math.abs(other.y - patron.y) > 1.2) continue;
      const ox = patron.x - other.x;
      const oz = patron.z - other.z;
      const oDist = Math.hypot(ox, oz);
      const minSep = patron.radius + other.radius + 0.18;
      if (oDist > 1e-4 && oDist < minSep) {
        const push = (minSep - oDist) / minSep;
        dirX += (ox / oDist) * push * 1.4;
        dirZ += (oz / oDist) * push * 1.4;
      }
    }

    const dirLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dirLen;
    dirZ /= dirLen;

    const targetVx = dirX * moveSpeed;
    const targetVz = dirZ * moveSpeed;
    patron.vx += (targetVx - patron.vx) * Math.min(1, enemyDt * 7);
    patron.vz += (targetVz - patron.vz) * Math.min(1, enemyDt * 7);
    patron.yaw = lerpAngle(patron.yaw, Math.atan2(dirX, dirZ), enemyDt * 9);
    patron.walkPhase += enemyDt * moveSpeed * 2.1;
  }

  private selectPatronTarget(
    patron: PatronEntity,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    const out = this.patronTargetScratch;
    // Boss always hunts the player
    if (patron.archetype === "boss") {
      patron.targetKind = "player";
      patron.targetId = null;
      out.x = this.playerX;
      out.y = this.playerY;
      out.z = this.playerZ;
      return out;
    }

    const playerDist = Math.hypot(this.playerX - patron.x, this.playerZ - patron.z);
    const playerFloorPenalty = Math.abs(this.playerY - patron.y) > 1.5 ? 5.5 : 0;
    const isGuard = patron.faction === "guard";
    const playerBias = isGuard
      ? patron.lastHitByPlayer
        ? 1.5
        : playerDist < 8.5
          ? 1.35
          : 1.0
      : patron.lastHitByPlayer || playerDist < 6.5
        ? 1.45
        : 1.0;
    const weightedPlayerDist = (playerDist + playerFloorPenalty) / playerBias;

    let bestRival: PatronEntity | null = null;
    let bestRivalScore = Number.POSITIVE_INFINITY;

    for (const other of this.patrons) {
      if (other === patron || other.state === "downed") continue;
      if (other.archetype === "boss" && !this.bossActive) continue;
      if (this.patronMeta[other.index]?.holdingBackroom) continue;
      // Prison Guard faction AI: guards NEVER target fellow guards
      if (isGuard && other.faction === "guard") continue;
      const dist = Math.hypot(other.x - patron.x, other.z - patron.z);
      const floorPenalty = Math.abs(other.y - patron.y) > 1.5 ? 6.0 : 0;
      const score = dist + floorPenalty;
      if (score < bestRivalScore) {
        bestRivalScore = score;
        bestRival = other;
      }
    }

    // ~1/3 of free-for-all patrons enthusiastically brawl nearby rivals; guards suppress nearby inmates too
    const prefersRival =
      !patron.lastHitByPlayer &&
      (isGuard
        ? bestRivalScore < 5.5 && playerDist > 4.2
        : patron.index % 3 === 1 && playerDist > 3.6 && bestRivalScore < 7.5) &&
      bestRival !== null;

    if (bestRival && (prefersRival || bestRivalScore < weightedPlayerDist)) {
      patron.targetKind = "patron";
      patron.targetId = bestRival.id;
      out.x = bestRival.x;
      out.y = bestRival.y;
      out.z = bestRival.z;
      return out;
    }

    patron.targetKind = "player";
    patron.targetId = null;
    out.x = this.playerX;
    out.y = this.playerY;
    out.z = this.playerZ;
    return out;
  }

  private facePatronTowardTarget(patron: PatronEntity, alpha: number): void {
    let tx = this.playerX;
    let tz = this.playerZ;
    if (patron.targetKind === "patron" && patron.targetId) {
      const rival = this.findLivePatronById(patron.targetId);
      if (rival) {
        tx = rival.x;
        tz = rival.z;
      }
    }
    patron.yaw = lerpAngle(patron.yaw, Math.atan2(tx - patron.x, tz - patron.z), alpha);
  }

  private tryPatronScavengeOrSeekWeapon(patron: PatronEntity): boolean {
    const arch = PATRON_ARCHETYPES[patron.archetype];
    if (arch.weaponScavengeChance <= 0) return false;
    const meta = this.patronMeta[patron.index];

    let bestSeekPickup: WorldPickupEntity | null = null;
    let bestSeekDist = 6.5;

    for (let i = 0; i < this.pickups.length; i += 1) {
      const pickup = this.pickups[i];
      if (!pickup || pickup.collected || pickup.isMooseMachete) continue;
      if (this.level.provocationPickupIds?.includes(pickup.id)) continue;
      if (Math.abs(pickup.y - patron.y) > 1.35) continue;
      const dist = Math.hypot(pickup.x - patron.x, pickup.z - patron.z);
      if (dist > 6.5) continue;
      if (
        !this.hasClearCombatLine(
          patron.x,
          patron.y + 1.1,
          patron.z,
          pickup.x,
          pickup.y + 0.25,
          pickup.z,
        )
      ) {
        continue;
      }

      // Immediate pickup if already within arm's reach
      if (dist <= 2.2) {
        const deterministicRoll = ((patron.index * 37 + i * 19) % 100) / 100;
        if (deterministicRoll <= arch.weaponScavengeChance) {
          pickup.collected = true;
          this.pickups.splice(i, 1);
          const wSpec = getWeaponSpec(pickup.weaponId);
          patron.weaponId = pickup.weaponId;
          patron.weaponDurability = pickup.durability;
          patron.weaponAmmo = pickup.ammo ?? wSpec.maxAmmo ?? 0;
          return false;
        }
      } else if (dist < bestSeekDist) {
        bestSeekDist = dist;
        bestSeekPickup = pickup;
      }
    }

    // Enter active `seek_weapon` state when a weapon is nearby and player isn't right on top of them
    if (bestSeekPickup && meta && !patron.lastHitByPlayer) {
      const playerDist = Math.hypot(this.playerX - patron.x, this.playerZ - patron.z);
      const roll = ((patron.index * 41) % 100) / 100;
      if (playerDist > 2.8 && roll <= arch.weaponScavengeChance) {
        patron.state = "seek_weapon";
        patron.stateTimer = 4.0;
        meta.seekPickupId = bestSeekPickup.id;
        return true;
      }
    }
    return false;
  }

  private executePatronAttack(patron: PatronEntity): void {
    const arch = PATRON_ARCHETYPES[patron.archetype];
    const isBoss = patron.archetype === "boss";
    const bossProfile = this.level.bossProfile;
    const bossPhase2 = isBoss && patron.bossPhase === 2;
    const weaponSpec = getWeaponSpec(patron.weaponId);
    const meta = this.patronMeta[patron.index];

    // Ranged gunshot execution for firearm-armed guards/patrons
    if (meta?.isRangedWindup && isFirearmId(patron.weaponId) && patron.weaponAmmo > 0) {
      meta.isRangedWindup = false;
      patron.weaponAmmo = Math.max(0, patron.weaponAmmo - 1);
      patron.swingDuration = 0.24;
      patron.swingTimer = patron.swingDuration;
      patron.state = "recover";
      patron.stateTimer = 0.28;
      patron.attackCooldown = 0.72;

      let tx = this.playerX;
      let ty = this.playerY + 1.15;
      let tz = this.playerZ;
      let rivalTarget: PatronEntity | null = null;
      if (patron.targetKind === "patron" && patron.targetId) {
        rivalTarget = this.findLivePatronById(patron.targetId);
        if (rivalTarget) {
          tx = rivalTarget.x;
          ty = rivalTarget.y + 1.15 * rivalTarget.heightScale;
          tz = rivalTarget.z;
        }
      }

      const muzzleY = patron.y + 1.38 * patron.heightScale;
      const dx = tx - patron.x;
      const dy = ty - muzzleY;
      const dz = tz - patron.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const dirX = dx / dist;
      const dirY = dy / dist;
      const dirZ = dz / dist;

      this.pushEvent({
        type: "gunshot",
        weaponId: patron.weaponId,
        x: patron.x + dirX * 0.5,
        y: muzzleY,
        z: patron.z + dirZ * 0.5,
        dirX,
        dirY,
        dirZ,
        byPlayer: false,
      });

      const shotDmg = patron.weaponId === "shotgun" ? 26 : 16;
      if (
        dist <= (weaponSpec.firearmRange ?? 16) &&
        this.hasClearCombatLine(patron.x, muzzleY, patron.z, tx, ty, tz)
      ) {
        if (rivalTarget) {
          if (!(patron.faction === "guard" && rivalTarget.faction === "guard")) {
            const hLen = Math.hypot(dx, dz) || 1;
            this.applyDamageToPatron(rivalTarget, shotDmg, {
              byPlayer: false,
              dirX: dx / hLen,
              dirZ: dz / hLen,
              sharp: false,
              heavy: true,
              staggerSec: 0.45,
              weaponId: patron.weaponId,
            });
          }
        } else if (patron.targetKind === "player") {
          this.applyEnemyStrikeToPlayer(patron, shotDmg, true);
        }
      }
      return;
    }

    const baseAttackDmg = isBoss
      ? Math.round(bossProfile.attackDamage * (bossPhase2 ? bossProfile.phase2DamageMult : 1))
      : arch.attackDamage;
    const dmg =
      patron.weaponId === "fists" || isBoss
        ? baseAttackDmg
        : Math.max(baseAttackDmg, Math.round(weaponSpec.lightDamage * 0.65));

    const baseRange = isBoss
      ? bossProfile.attackRange + (bossPhase2 && bossProfile.style === "biker-cleave" ? 0.35 : 0)
      : arch.attackRange;
    const reach = Math.max(baseRange, weaponSpec.reach * 0.9) + 0.45;

    // Boss Phase 2 signature forward lunge
    if (bossPhase2) {
      const lungeSpeed =
        bossProfile.style === "dragon-flurry"
          ? 4.6
          : bossProfile.style === "iron-juggernaut"
            ? 4.0
            : 2.8;
      patron.vx += Math.sin(patron.yaw) * lungeSpeed;
      patron.vz += Math.cos(patron.yaw) * lungeSpeed;
    }

    patron.swingDuration = bossPhase2 && bossProfile.style === "dragon-flurry" ? 0.26 : 0.34;
    patron.swingTimer = patron.swingDuration;
    patron.state = "recover";
    const baseRecover = isBoss ? bossProfile.recoverSec : arch.recoverSec;
    patron.stateTimer = bossPhase2
      ? baseRecover * (bossProfile.style === "dragon-flurry" ? 0.72 : 0.85)
      : baseRecover;
    patron.attackCooldown = patron.stateTimer + (bossPhase2 ? 0.18 : 0.28);

    const patronFwdX = Math.sin(patron.yaw);
    const patronFwdZ = Math.cos(patron.yaw);

    if (patron.targetKind === "player") {
      const dx = this.playerX - patron.x;
      const dz = this.playerZ - patron.z;
      const dist = Math.hypot(dx, dz);
      const dy = Math.abs(this.playerY - patron.y);
      const enemyFacingDot = dist > 1e-4 ? (dx * patronFwdX + dz * patronFwdZ) / dist : 1;
      if (
        dist <= reach &&
        dy <= 1.65 &&
        (dist <= 0.85 || enemyFacingDot >= FRONT_BLOCK_MIN_DOT) &&
        this.hasClearCombatLine(
          patron.x,
          patron.y + 1.2,
          patron.z,
          this.playerX,
          this.playerY + 1.25,
          this.playerZ,
        )
      ) {
        if (this.applyEnemyStrikeToPlayer(patron, dmg)) {
          this.consumePatronWeaponDurability(patron);
        }
      }
      return;
    }

    if (patron.targetKind === "patron" && patron.targetId) {
      const rival = this.findLivePatronById(patron.targetId);
      if (!rival) return;
      // Defensive guard against guard-on-guard friendly fire
      if (patron.faction === "guard" && rival.faction === "guard") return;
      const dx = rival.x - patron.x;
      const dz = rival.z - patron.z;
      const dist = Math.hypot(dx, dz);
      const enemyFacingDot = dist > 1e-4 ? (dx * patronFwdX + dz * patronFwdZ) / dist : 1;
      if (
        dist <= reach &&
        Math.abs(rival.y - patron.y) <= 1.6 &&
        (dist <= 0.85 || enemyFacingDot >= FRONT_BLOCK_MIN_DOT) &&
        this.hasClearCombatLine(patron.x, patron.y + 1.2, patron.z, rival.x, rival.y + 1.2, rival.z)
      ) {
        const nx = dist > 1e-4 ? dx / dist : patronFwdX;
        const nz = dist > 1e-4 ? dz / dist : patronFwdZ;
        rival.vx += nx * 2.4;
        rival.vz += nz * 2.4;
        this.applyDamageToPatron(rival, dmg, {
          byPlayer: false,
          dirX: nx,
          dirZ: nz,
          sharp: weaponSpec.sharp,
          heavy: false,
          staggerSec: 0.25,
          weaponId: patron.weaponId,
        });
        this.consumePatronWeaponDurability(patron);
      }
    }
  }

  private consumePatronWeaponDurability(patron: PatronEntity): void {
    if (patron.weaponId === "fists") {
      return;
    }
    const spec = getWeaponSpec(patron.weaponId);
    if (spec.durability <= 0) {
      return;
    }
    patron.weaponDurability = Math.max(0, patron.weaponDurability - 1);
    if (patron.weaponDurability > 0) {
      return;
    }
    const prevWeapon = patron.weaponId;
    this.pushEvent({
      type: "weaponBreak",
      weaponId: prevWeapon,
      material: spec.breakMaterial,
      x: patron.x + Math.sin(patron.yaw) * 0.6,
      y: patron.y + 1.25,
      z: patron.z + Math.cos(patron.yaw) * 0.6,
    });
    if (spec.transformsOnBreak) {
      const nextSpec = getWeaponSpec(spec.transformsOnBreak);
      patron.weaponId = spec.transformsOnBreak;
      patron.weaponDurability = nextSpec.durability;
      patron.weaponAmmo = nextSpec.maxAmmo ?? 0;
    } else {
      patron.weaponId = "fists";
      patron.weaponDurability = 0;
      patron.weaponAmmo = 0;
    }
  }

  private applyEnemyStrikeToPlayer(
    attacker: PatronEntity,
    rawDamage: number,
    isRanged = false,
  ): boolean {
    if (this.mode !== "playing") {
      return false;
    }

    const dx = attacker.x - this.playerX;
    const dz = attacker.z - this.playerZ;
    const dist = Math.hypot(dx, dz);
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    const facingDot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 1;
    const inFrontArc = dist < 0.25 || facingDot >= FRONT_BLOCK_MIN_DOT;

    // 1. Timed Parry (melee strikes in frontal arc only — never deflect distant gunshots!)
    if (!isRanged && this.parryWindowTimer > 0 && inFrontArc && this.guardBreakTimer <= 0) {
      this.parryWindowTimer = 0;
      this.parryFlashTimer = 0.36;
      this.parryCount += 1;
      this.score += SCORE_PARRY_BONUS;
      this.playerStamina = Math.min(PLAYER_MAX_STAMINA, this.playerStamina + PARRY_STAMINA_GAIN);
      this.addRage(PARRY_RAGE_GAIN);

      attacker.state = "staggered";
      attacker.stateTimer = PARRY_STAGGER_SEC;
      attacker.poiseHits = 0;
      attacker.hitFlashTimer = 0.16;
      attacker.face = "wince";
      const normDist = dist || 1;
      attacker.vx = (dx / normDist) * 3.8;
      attacker.vz = (dz / normDist) * 3.8;

      this.showToast("TIMED PARRY!", "power", 1.8);
      this.pushEvent({
        type: "parry",
        attackerId: attacker.id,
        x: attacker.x,
        y: attacker.y + 1.35,
        z: attacker.z,
      });
      return false;
    }

    // 2. Active Block (frontal arc only!)
    const blocked =
      this.isBlocking && this.playerStamina > 0 && inFrontArc && this.guardBreakTimer <= 0;
    const finalDamage = blocked
      ? Math.max(1, Math.round(rawDamage * (1 - BLOCK_DAMAGE_REDUCTION)))
      : rawDamage;

    if (blocked) {
      this.playerStamina = Math.max(0, this.playerStamina - BLOCK_STAMINA_COST);
      if (this.playerStamina <= 0) {
        this.isBlocking = false;
        this.guardBreakTimer = GUARD_BREAK_STAGGER_SEC;
        this.showToast("GUARD BROKEN!", "alert", 1.8);
        this.pushEvent({
          type: "guardBreak",
          x: this.playerX,
          y: this.playerY + 1.2,
          z: this.playerZ,
        });
      }
    }

    this.playerHp = Math.max(0, this.playerHp - finalDamage);
    this.timeSincePlayerHurt = 0;
    this.damageFlashTimer = blocked ? 0.16 : 0.38;
    const angleToAttacker = Math.atan2(dx, dz);
    this.lastDamageAngle = wrapAngle(angleToAttacker - this.playerYaw);
    this.addRage(blocked ? Math.round(RAGE_HURT_GAIN * 0.5) : RAGE_HURT_GAIN);

    this.pushEvent({
      type: "playerHurt",
      damage: finalDamage,
      blocked,
      fromX: attacker.x,
      fromZ: attacker.z,
    });

    if (this.playerHp <= 0) {
      this.setDefeat();
    }
    return true;
  }

  private integratePatronPhysics(patron: PatronEntity, dt: number, checkBowling: boolean): void {
    const prevY = patron.y;
    const damping =
      patron.state === "staggered" || patron.state === "knocked_down" || patron.state === "downed"
        ? 3.2
        : 6.5;

    // Integrate vertical velocity first so kicked/launched patrons can clear railings smoothly
    patron.vy -= GRAVITY * dt;
    patron.y += patron.vy * dt;

    const nextX = patron.x + patron.vx * dt;
    const nextZ = patron.z + patron.vz * dt;
    const resolved = resolveMovement(
      patron.x,
      patron.y,
      patron.z,
      patron.radius,
      nextX,
      nextZ,
      this.colliders,
      patron.bowlingActive,
      this.level,
      this.moveScratch,
    );
    const resolvedHitWall = resolved.hitWall;
    const resolvedNormalX = resolved.hitNormalX;
    const resolvedNormalZ = resolved.hitNormalZ;

    // Intact destructible prop collision (flying/bowled patrons shatter props instead of bouncing!)
    let px = resolved.x;
    let pz = resolved.z;
    let propHitWall = false;
    let propNormalX = 0;
    let propNormalZ = 0;
    const hSpeedBefore = Math.hypot(patron.vx, patron.vz);
    if (checkBowling && patron.bowlingActive && hSpeedBefore >= 2.2) {
      for (const prop of this.destructibleProps) {
        if (prop.broken) continue;
        if (Math.abs(prop.y - patron.y) > 1.3) continue;
        if (Math.hypot(prop.x - px, prop.z - pz) <= patron.radius + prop.radius + 0.14) {
          this.damageDestructibleProp(prop, prop.maxHp, patron.lastHitByPlayer);
        }
      }
    } else if (patron.state !== "downed") {
      const propRes = resolveDestructiblePropSeparation(
        px,
        patron.y,
        pz,
        patron.radius,
        this.destructibleProps,
        this.propMoveScratch,
      );
      px = propRes.x;
      pz = propRes.z;
      propHitWall = propRes.hitWall;
      propNormalX = propRes.hitNormalX;
      propNormalZ = propRes.hitNormalZ;

      // Chasing brawlers who get wedged against a breakable chair/glass partition smash right through it
      const meta = this.patronMeta[patron.index];
      if (
        propHitWall &&
        meta &&
        meta.stuckTimer >= 0.6 &&
        (patron.state === "chase" || patron.state === "seek_weapon")
      ) {
        for (const prop of this.destructibleProps) {
          if (prop.broken) continue;
          if (Math.abs(prop.y - patron.y) > 1.4) continue;
          if (Math.hypot(prop.x - px, prop.z - pz) <= patron.radius + prop.radius + 0.28) {
            this.damageDestructibleProp(prop, prop.maxHp, false);
          }
        }
      }
    }

    patron.x = px;
    patron.z = pz;

    // Anti-softlock OOB clamp (only when truly outside building envelope, never in doorway threshold)
    if (!isPointInLayoutBounds(patron.x, patron.z, -0.5, this.level)) {
      const clamped = resolveMovement(
        patron.homeX,
        patron.y,
        patron.homeZ,
        patron.radius,
        patron.x,
        patron.z,
        this.colliders,
        false,
        this.level,
        this.moveScratch,
      );
      patron.x = clamped.x;
      patron.z = clamped.z;
    }

    const hitAnyObstacle = resolvedHitWall || propHitWall;
    const obsNormalX = resolvedHitWall ? resolvedNormalX : propNormalX;
    const obsNormalZ = resolvedHitWall ? resolvedNormalZ : propNormalZ;

    if (hitAnyObstacle) {
      const isChasing = patron.state === "chase" || patron.state === "seek_weapon";
      const nLen = Math.hypot(obsNormalX, obsNormalZ);
      if (
        checkBowling &&
        patron.bowlingActive &&
        resolved.hitWall &&
        hSpeedBefore >= WALL_SLAM_MIN_SPEED &&
        patron.state !== "downed"
      ) {
        const impactDirX = patron.vx / hSpeedBefore;
        const impactDirZ = patron.vz / hSpeedBefore;
        const speedAlpha = Math.max(0, Math.min(1, (hSpeedBefore - WALL_SLAM_MIN_SPEED) / 5.0));
        const slamDamage = Math.round(
          WALL_SLAM_MIN_DAMAGE + (WALL_SLAM_MAX_DAMAGE - WALL_SLAM_MIN_DAMAGE) * speedAlpha,
        );
        const impactY = Math.max(0.3, patron.y + 0.95 * patron.heightScale);
        const wallRay = raycastWallHit(
          patron.x,
          impactY,
          patron.z,
          impactDirX,
          0,
          impactDirZ,
          patron.radius + 0.65,
          this.colliders,
        );
        const impactMaterial = wallRay.hit
          ? colliderImpactMaterial(wallRay.colliderId, this.colliders)
          : "wood";

        patron.bowlingActive = false;
        patron.vx *= 0.25;
        patron.vz *= 0.25;

        this.pushEvent({
          type: "worldImpact",
          x: patron.x + impactDirX * patron.radius,
          y: impactY,
          z: patron.z + impactDirZ * patron.radius,
          material: impactMaterial,
          weaponId: "fists",
        });

        if (nLen > 0.5) {
          const nx = obsNormalX / nLen;
          const nz = obsNormalZ / nLen;
          this.bloodSplatterCount += 2;
          this.pushEvent({
            type: "bloodSplatter",
            x: patron.x - nx * Math.max(0.05, patron.radius - 0.02),
            y: impactY,
            z: patron.z - nz * Math.max(0.05, patron.radius - 0.02),
            normalX: nx,
            normalY: 0,
            normalZ: nz,
            scale: 0.42,
            count: 2,
          });
        }

        this.applyDamageToPatron(patron, slamDamage, {
          byPlayer: patron.lastHitByPlayer,
          dirX: impactDirX,
          dirZ: impactDirZ,
          sharp: false,
          heavy: true,
          staggerSec: 1.0,
          weaponId: "fists",
          forcedZone: "torso",
          ignoreZoneMult: true,
          breaksGuard: true,
        });
      } else if (isChasing && nLen > 0.5) {
        // Smooth tangential obstacle slide so chasing patrons walk around tables/furniture instead of deadlocking head-on
        const nx = obsNormalX / nLen;
        const nz = obsNormalZ / nLen;
        const tx = -nz;
        const tz = nx;
        const tDot = patron.vx * tx + patron.vz * tz;
        const slideSign = Math.abs(tDot) > 0.35 ? Math.sign(tDot) : patron.index % 2 === 0 ? 1 : -1;
        const slideSpeed = Math.max(
          Math.abs(tDot),
          PATRON_ARCHETYPES[patron.archetype].moveSpeed * 0.72,
        );
        patron.vx = tx * slideSign * slideSpeed;
        patron.vz = tz * slideSign * slideSpeed;
      } else {
        patron.vx *= 0.25;
        patron.vz *= 0.25;
      }
    } else {
      const decay = Math.max(0, 1 - damping * dt);
      patron.vx *= decay;
      patron.vz *= decay;
    }

    const floorY = getFloorHeightAt(patron.x, patron.z, prevY, this.level);
    if (patron.y <= floorY) {
      const fallHeight = patron.fallStartY - floorY;
      patron.y = floorY;
      patron.vy = 0;
      const wasAirborne = !patron.grounded;
      patron.grounded = true;
      patron.fallStartY = floorY;

      if (wasAirborne && patron.state !== "downed" && fallHeight >= FALL_DAMAGE_MIN_HEIGHT) {
        this.applyDamageToPatron(patron, FALL_DAMAGE_AMOUNT, {
          byPlayer: patron.lastHitByPlayer,
          dirX: patron.lastHitDirX,
          dirZ: patron.lastHitDirZ,
          sharp: false,
          heavy: true,
          staggerSec: 0.9,
          weaponId: "fists",
          forcedZone: "torso",
          ignoreZoneMult: true,
        });
      }
    } else if (
      patron.grounded &&
      !patron.bowlingActive &&
      patron.y - floorY <= 0.35 &&
      patron.vy <= 0
    ) {
      // Stick smoothly when walking down stairs so patrons don't hop down steps
      patron.y = floorY;
      patron.vy = 0;
      patron.fallStartY = floorY;
    } else {
      if (patron.grounded) {
        patron.fallStartY = prevY;
      } else if (patron.y > patron.fallStartY) {
        patron.fallStartY = patron.y;
      }
      patron.grounded = false;
    }

    // Chain bowling knockback: flying patron slams into other patrons!
    if (checkBowling && patron.bowlingActive) {
      const hSpeed = Math.hypot(patron.vx, patron.vz);
      if (hSpeed < 2.2) {
        patron.bowlingActive = false;
      } else {
        const dirX = patron.vx / hSpeed;
        const dirZ = patron.vz / hSpeed;
        for (const other of this.patrons) {
          if (other === patron || other.state === "downed") continue;
          if (patron.bowledHitIds.includes(other.id)) continue;
          if (Math.abs(other.y - patron.y) > 1.3) continue;
          const dist = Math.hypot(other.x - patron.x, other.z - patron.z);
          if (dist <= patron.radius + other.radius + 0.16) {
            patron.bowledHitIds.push(other.id);
            other.vx = dirX * 5.2;
            other.vz = dirZ * 5.2;
            other.vy = Math.max(other.vy, 2.0);
            other.grounded = false;
            other.fallStartY = other.y;
            // Chain bowling: secondary patron can also bowl a third!
            other.bowlingActive = true;
            other.bowledHitIds.length = 0;
            other.bowledHitIds.push(patron.id);
            this.applyDamageToPatron(other, KICK_BOWL_DAMAGE, {
              byPlayer: true,
              dirX,
              dirZ,
              sharp: false,
              heavy: true,
              staggerSec: KICK_BOWL_STAGGER_SEC,
              weaponId: "fists",
              forcedZone: "torso",
              ignoreZoneMult: true,
              breaksGuard: true,
            });
          }
        }
      }
    }
  }

  private applyDamageToPatron(
    patron: PatronEntity,
    rawDamage: number,
    opts: {
      readonly byPlayer: boolean;
      readonly dirX: number;
      readonly dirZ: number;
      readonly sharp: boolean;
      readonly heavy: boolean;
      readonly staggerSec: number;
      readonly weaponId: WeaponId;
      readonly forcedZone?: DamageZone;
      readonly ignoreZoneMult?: boolean;
      readonly knockdownOnHit?: boolean;
      readonly breaksGuard?: boolean;
      readonly canDecapitate?: boolean;
    },
  ): void {
    if (patron.state === "downed") {
      return;
    }

    if (!this.brawlActive) {
      this.triggerBrawl();
    }
    if (patron.archetype === "boss" && !this.bossActive) {
      this.activateBoss();
    }
    const meta = this.patronMeta[patron.index];
    if (meta?.holdingBackroom) {
      this.releaseBackroomGuards();
    }

    // Check enemy frontal blocking
    let damage = rawDamage;
    let enemyBlockedLight = false;
    if (patron.state === "blocking") {
      const patronFwdX = Math.sin(patron.yaw);
      const patronFwdZ = Math.cos(patron.yaw);
      // Attack coming from the front means incoming dir is opposite patron's facing
      const fromFrontDot = -(opts.dirX * patronFwdX + opts.dirZ * patronFwdZ);
      if (fromFrontDot >= FRONT_BLOCK_MIN_DOT) {
        if (opts.breaksGuard || opts.heavy) {
          patron.state = "staggered";
          patron.stateTimer = GUARD_BREAK_STAGGER_SEC;
          this.pushEvent({
            type: "guardBreak",
            x: patron.x,
            y: patron.y + 1.25 * patron.heightScale,
            z: patron.z,
          });
        } else {
          enemyBlockedLight = true;
          damage = Math.max(1, Math.round(rawDamage * 0.35));
        }
      }
    }

    // Resolve hit zone
    const zone: DamageZone =
      opts.forcedZone ??
      NPC_DAMAGE_ZONES[this.totalHitsResolved % NPC_DAMAGE_ZONES.length] ??
      "torso";
    this.totalHitsResolved += 1;

    // Apply positional damage multiplier
    const weaponSpec = getWeaponSpec(opts.weaponId);
    if (!opts.ignoreZoneMult && !enemyBlockedLight) {
      const zoneMult =
        zone === "head"
          ? (weaponSpec.headshotMult ?? HIT_ZONE_MULTIPLIERS.head)
          : HIT_ZONE_MULTIPLIERS[zone];
      damage = Math.max(1, Math.round(damage * zoneMult));
    }

    const headshot = zone === "head";
    patron.zoneHits[zone] += 1;
    patron.hp = Math.max(0, patron.hp - damage);
    patron.hitFlashTimer = 0.12;
    patron.face = "wince";
    patron.lastHitDirX = opts.dirX;
    patron.lastHitDirZ = opts.dirZ;
    if (opts.byPlayer) {
      patron.lastHitByPlayer = true;
      patron.lastHitByPlayerTimer = LAST_HIT_BY_PLAYER_DECAY_SEC;
    }

    const hitY =
      patron.y + (zone === "head" ? 1.55 : zone === "legs" ? 0.52 : 1.15) * patron.heightScale;

    // Positional voxel gore carving & dismemberment!
    let decapitated = false;
    const isBoss = patron.archetype === "boss";

    if (zone === "head" && !enemyBlockedLight) {
      if (
        opts.heavy ||
        opts.sharp ||
        opts.weaponId === "shotgun" ||
        patron.zoneHits.head >= 2 ||
        damage >= 30
      ) {
        patron.jawCarved = true;
      }
      const canDecap =
        !patron.severedHead &&
        (Boolean(opts.canDecapitate) || opts.sharp || opts.weaponId === "shotgun") &&
        (isBoss
          ? patron.hp <= 0
          : patron.hp <= 0 ||
            ((opts.sharp || opts.weaponId === "shotgun") && opts.heavy && damage >= 65));
      if (canDecap) {
        patron.severedHead = true;
        patron.hp = 0;
        decapitated = true;
        this.pushEvent({
          type: "dismember",
          targetId: patron.id,
          limb: "head",
          x: patron.x,
          y: patron.y + 1.62 * patron.heightScale,
          z: patron.z,
          dirX: opts.dirX,
          dirZ: opts.dirZ,
          skinHex: patron.palette.skinHex,
          shirtHex: patron.palette.shirtHex,
          hairHex: patron.palette.hairHex,
        });
      }
    } else if (zone === "torso" && !enemyBlockedLight) {
      if (
        patron.zoneHits.torso >= 2 ||
        ((opts.heavy || opts.sharp || opts.weaponId === "shotgun") && damage >= 34)
      ) {
        patron.torsoCarved = true;
      }
    } else if ((zone === "leftArm" || zone === "rightArm") && !enemyBlockedLight) {
      // Disarm on arm hit (weapon-holding right arm, or heavy/repeated arm strikes)
      const shouldDisarm =
        patron.weaponId !== "fists" &&
        (!isBoss || patron.zoneHits[zone] >= 2) &&
        (zone === "rightArm" || opts.heavy || opts.sharp);
      if (shouldDisarm) {
        this.dropPatronWeapon(patron, opts.dirX, opts.dirZ);
      }

      // Limb severing with sharp / shotgun strikes
      const shouldSeverArm =
        (opts.sharp || opts.weaponId === "shotgun") &&
        (opts.heavy || patron.zoneHits[zone] >= 2 || damage >= 32);
      if (shouldSeverArm) {
        if (zone === "leftArm" && !patron.severedLeftArm) {
          patron.severedLeftArm = true;
          this.pushEvent({
            type: "dismember",
            targetId: patron.id,
            limb: "leftArm",
            x: patron.x,
            y: hitY,
            z: patron.z,
            dirX: opts.dirX,
            dirZ: opts.dirZ,
            skinHex: patron.palette.skinHex,
            shirtHex: patron.palette.shirtHex,
            hairHex: patron.palette.hairHex,
          });
        } else if (zone === "rightArm" && !patron.severedRightArm) {
          patron.severedRightArm = true;
          this.dropPatronWeapon(patron, opts.dirX, opts.dirZ);
          this.pushEvent({
            type: "dismember",
            targetId: patron.id,
            limb: "rightArm",
            x: patron.x,
            y: hitY,
            z: patron.z,
            dirX: opts.dirX,
            dirZ: opts.dirZ,
            skinHex: patron.palette.skinHex,
            shirtHex: patron.palette.shirtHex,
            hairHex: patron.palette.hairHex,
          });
        }
        // Anti-softlock crippled bleedout if both arms severed on non-boss
        if (!isBoss && patron.severedLeftArm && patron.severedRightArm) {
          patron.hp = 0;
        }
      }
    }

    patron.bloodLevel = Math.min(
      1,
      Math.max(patron.bloodLevel, 1 - patron.hp / patron.maxHp + 0.15),
    );

    const ko = patron.hp <= 0;

    // Boss Phase 2 transition check
    if (
      isBoss &&
      !ko &&
      patron.bossPhase === 1 &&
      patron.hp / patron.maxHp <= this.level.bossProfile.phase2HpRatio
    ) {
      patron.bossPhase = 2;
      const style = this.level.bossProfile.style;
      const phaseToast =
        style === "biker-cleave"
          ? `${this.level.bossName.toUpperCase()} ENRAGED — WIDE CLEAVES!`
          : style === "dragon-flurry"
            ? `${this.level.bossName.toUpperCase()} PHASE 2 — KATANA FLURRY!`
            : `${this.level.bossName.toUpperCase()} UNSTOPPABLE — JUGGERNAUT RUSH!`;
      this.showToast(phaseToast, "alert", 3.2);
      this.pushEvent({
        type: "bossPhaseChange",
        bossId: patron.id,
        phase: 2,
        x: patron.x,
        y: patron.y,
        z: patron.z,
      });
    }

    if (ko) {
      patron.state = "downed";
      patron.face = "ko";
      patron.koProgress = 0;
      patron.bloodLevel = 1;
      patron.bowlingActive = false;
      patron.knockdownTimer = 0;
      patron.knockoutFallStyle = (
        zone === "head"
          ? 2
          : zone === "leftArm" || zone === "rightArm"
            ? 1
            : (patron.index + this.totalHitsResolved) % 3
      ) as 0 | 1 | 2;

      this.dropPatronWeapon(patron, opts.dirX, opts.dirZ);
    } else if (!enemyBlockedLight) {
      const legKnockdown =
        zone === "legs" && (opts.heavy || opts.weaponId === "shotgun" || patron.zoneHits.legs >= 2);
      const wantsKnockdown = Boolean(opts.knockdownOnHit) || legKnockdown;

      if (isBoss) {
        // Boss poise & super-armor
        const bossProfile = this.level.bossProfile;
        patron.poiseHits += opts.heavy || opts.breaksGuard ? 2 : 1;
        if (patron.poiseHits >= bossProfile.poiseHitsToStagger) {
          patron.poiseHits = 0;
          if (wantsKnockdown && bossProfile.style !== "iron-juggernaut") {
            patron.state = "knocked_down";
            patron.knockdownTimer = KNOCKDOWN_DURATION_SEC * 0.7;
          } else {
            patron.state = "staggered";
            patron.stateTimer = Math.max(patron.stateTimer, Math.max(0.75, opts.staggerSec));
          }
        }
      } else if (wantsKnockdown) {
        patron.state = "knocked_down";
        patron.knockdownTimer = KNOCKDOWN_DURATION_SEC;
      } else if (opts.staggerSec > 0 || zone === "legs") {
        const effectiveStagger = zone === "legs" ? Math.max(opts.staggerSec, 0.7) : opts.staggerSec;
        if (patron.state !== "knocked_down") {
          patron.state = "staggered";
          patron.stateTimer = Math.max(patron.stateTimer, effectiveStagger);
        }
      }
    }

    // Score, combo & healing for player hits/KOs
    if (opts.byPlayer) {
      this.combo += 1;
      this.comboTimer = COMBO_WINDOW_SEC;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      this.score += SCORE_COMBO_STEP * Math.min(10, this.combo);

      if (ko) {
        this.playerKoCount += 1;
        this.score += SCORE_KO_BASE;
        if (opts.weaponId !== "fists") {
          this.weaponKoCount += 1;
          this.score += SCORE_WEAPON_KO_BONUS;
        }
        if (isBoss) {
          this.score += SCORE_BOSS_KO_BONUS;
          this.showToast(
            `${this.level.bossName.toUpperCase()} KNOCKED OUT! GRAB THE ${this.level.bossWeaponLabel}!`,
            "blood",
            3.5,
          );
        }
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + PLAYER_KO_HEAL_HP);
        this.addRage(RAGE_KO_GAIN);
      }
    }

    // Emit hit, crimson voxel blood burst, floor splatter, and optional wall splatter!
    this.pushEvent({
      type: "hit",
      targetId: patron.id,
      zone,
      x: patron.x,
      y: hitY,
      z: patron.z,
      dirX: opts.dirX,
      dirZ: opts.dirZ,
      damage,
      sharp: opts.sharp,
      heavy: opts.heavy,
      ko,
      headshot,
      byPlayer: opts.byPlayer,
      weaponId: opts.weaponId,
    });

    const burstCount = ko ? 28 : opts.heavy ? 22 : opts.sharp ? 16 : 10;
    this.pushEvent({
      type: "bloodBurst",
      x: patron.x,
      y: hitY,
      z: patron.z,
      dirX: opts.dirX,
      dirZ: opts.dirZ,
      count: burstCount,
      heavy: opts.heavy || ko,
      sharp: opts.sharp,
    });

    const floorY = getFloorHeightAt(patron.x, patron.z, patron.y + 0.2, this.level);
    const floorSplatCount = ko ? 4 : opts.heavy || opts.sharp ? 3 : 2;
    this.bloodSplatterCount += floorSplatCount;
    this.pushEvent({
      type: "bloodSplatter",
      x: patron.x + opts.dirX * (ko ? 0.35 : 0.45),
      y: floorY + 0.008,
      z: patron.z + opts.dirZ * (ko ? 0.35 : 0.45),
      normalX: 0,
      normalY: 1,
      normalZ: 0,
      scale: ko ? 1.0 : opts.heavy || opts.sharp ? 0.78 : 0.54,
      count: floorSplatCount,
      dirX: opts.dirX,
      dirZ: opts.dirZ,
    });
    if (ko) {
      // Bold forward spray cluster beyond the downed patron body
      const trailX = patron.x + opts.dirX * 0.95;
      const trailZ = patron.z + opts.dirZ * 0.95;
      const trailFloorY = getFloorHeightAt(trailX, trailZ, patron.y + 0.2, this.level);
      this.bloodSplatterCount += 3;
      this.pushEvent({
        type: "bloodSplatter",
        x: trailX,
        y: trailFloorY + 0.008,
        z: trailZ,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        scale: 0.72,
        count: 3,
        dirX: opts.dirX,
        dirZ: opts.dirZ,
      });
    }

    // Raycast behind victim for wall splatter
    const wallHit = raycastWallHit(
      patron.x,
      hitY,
      patron.z,
      opts.dirX,
      0,
      opts.dirZ,
      2.6,
      this.colliders,
    );
    if (wallHit.hit && Math.abs(wallHit.normalY) < 0.5) {
      const wallSplatCount = ko || opts.heavy ? 2 : 1;
      this.bloodSplatterCount += wallSplatCount;
      this.pushEvent({
        type: "bloodSplatter",
        x: wallHit.x + wallHit.normalX * 0.014,
        y: Math.max(0.25, wallHit.y),
        z: wallHit.z + wallHit.normalZ * 0.014,
        normalX: wallHit.normalX,
        normalY: wallHit.normalY,
        normalZ: wallHit.normalZ,
        scale: ko ? 0.38 : 0.28,
        count: wallSplatCount,
      });
    }

    if (ko) {
      this.pushEvent({
        type: "enemyKo",
        targetId: patron.id,
        archetype: patron.archetype,
        x: patron.x,
        y: patron.y,
        z: patron.z,
        byPlayer: opts.byPlayer,
        decapitated,
      });
    }
  }

  private dropPatronWeapon(patron: PatronEntity, dirX: number, dirZ: number): void {
    if (patron.weaponId === "fists") {
      return;
    }
    const spec = getWeaponSpec(patron.weaponId);
    const dropDur = spec.durability === 0 ? 0 : Math.max(1, patron.weaponDurability);
    const dropAmmo = patron.weaponAmmo;
    this.spawnDroppedPickup(
      patron.weaponId,
      dropDur,
      patron.x + dirX * 0.4,
      patron.y,
      patron.z + dirZ * 0.4,
      patron.yaw,
      patron.x,
      patron.z,
      dropAmmo,
    );
    patron.weaponId = "fists";
    patron.weaponDurability = 0;
    patron.weaponAmmo = 0;
  }

  private addRage(amount: number): void {
    if (this.berserkTimer > 0) {
      return;
    }
    this.playerRage = Math.min(PLAYER_MAX_RAGE, this.playerRage + amount);
  }

  private hasConsciousPatronWithin(radius: number): boolean {
    for (const p of this.patrons) {
      if (p.state === "downed") continue;
      if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) <= radius) {
        return true;
      }
    }
    return false;
  }

  private checkBossAndVictoryTriggers(): void {
    const remaining = this.getRemainingPatrons();
    if (remaining === 0 && this.mode === "playing") {
      this.setVictory();
      return;
    }

    // Release backroom guards when breached or remaining drops to <= 40%
    if (
      this.brawlActive &&
      (remaining <= Math.ceil(this.patrons.length * 0.4) ||
        (this.playerZ > this.level.backroomBossEnterZ &&
          isInBackroom(this.playerX, this.playerZ, this.level)))
    ) {
      this.releaseBackroomGuards();
    }

    if (
      !this.bossActive &&
      ((this.playerZ > this.level.backroomBossEnterZ &&
        isInBackroom(this.playerX, this.playerZ, this.level)) ||
        (this.brawlActive && remaining <= this.level.bossTriggerRemaining))
    ) {
      this.activateBoss();
    }
  }

  private refreshTargetingMetrics(): void {
    const cosP = Math.cos(this.playerPitch);
    const lookX = Math.sin(this.playerYaw) * cosP;
    const lookY = Math.sin(this.playerPitch);
    const lookZ = Math.cos(this.playerYaw) * cosP;
    const eyeY = this.playerY + this.getPlayerEyeHeight();

    // 1. Find best aimed weapon pickup within PICKUP_RANGE
    let bestPickup: WorldPickupEntity | null = null;
    let bestScore = -1;
    let bestDist = 0;

    for (const pickup of this.pickups) {
      if (pickup.collected) continue;
      const dx = pickup.x - this.playerX;
      const dy = pickup.y + 0.25 - eyeY;
      const dz = pickup.z - this.playerZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > PICKUP_RANGE) continue;
      const dot = dist > 1e-4 ? (dx * lookX + dy * lookY + dz * lookZ) / dist : 1;
      if (dot < PICKUP_AIM_MIN_DOT && dist > 1.15) continue;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          eyeY,
          this.playerZ,
          pickup.x,
          pickup.y + 0.25,
          pickup.z,
        )
      ) {
        continue;
      }
      const score = dot * 2 - dist * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestPickup = pickup;
        bestDist = dist;
      }
    }

    if (bestPickup) {
      const spec = getWeaponSpec(bestPickup.weaponId);
      const out = this.targetedPickupScratch;
      out.id = bestPickup.id;
      out.weaponId = bestPickup.weaponId;
      out.name = spec.name;
      out.isMooseMachete = bestPickup.isMooseMachete;
      out.distance = bestDist;
      this.targetedPickup = out;
    } else {
      this.targetedPickup = null;
    }

    // 2. Check whether any conscious patron is within melee/firearm strike range & track late-stage locator
    const activeWeapon: WeaponId = this.berserkTimer > 0 ? "fists" : this.equippedWeapon;
    const activeSpec = getWeaponSpec(activeWeapon);
    const hasLoadedGun =
      activeSpec.kind === "firearm" && this.weaponAmmo > 0 && this.berserkTimer <= 0;
    const reach = hasLoadedGun
      ? (activeSpec.firearmRange ?? 18)
      : activeSpec.reach + (this.berserkTimer > 0 ? 0.35 : 0);
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    let inRange = false;
    let remainingCount = 0;
    let nearestDist = Number.POSITIVE_INFINITY;
    let nearestAngle: number | null = null;

    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      remainingCount += 1;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dy = Math.abs(patron.y - this.playerY);
      const dist = Math.hypot(dx, dz);

      if (dist < nearestDist) {
        nearestDist = dist;
        nearestAngle = wrapAngle(Math.atan2(dx, dz) - this.playerYaw);
      }

      if (inRange) continue;
      if (!hasLoadedGun && dy > 1.75) continue;
      if (dist > reach + patron.radius) continue;
      const dot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 1;
      const minDot = hasLoadedGun ? 0.92 : 0.45;
      if (
        (dot >= minDot || dist <= 0.85) &&
        this.hasClearCombatLine(
          this.playerX,
          this.playerY + 1.25,
          this.playerZ,
          patron.x,
          patron.y + 1.15 * patron.heightScale,
          patron.z,
        )
      ) {
        inRange = true;
      }
    }

    this.enemyInStrikeRange = inRange;
    this.nearestEnemyAngle =
      remainingCount > 0 && remainingCount <= LATE_STAGE_LOCATOR_THRESHOLD ? nearestAngle : null;
  }

  /** Helper for unit tests / debug to verify mezzanine/catwalk height directly if needed. */
  getMezzanineHeight(): number {
    return this.level.mezzanineY;
  }
}
