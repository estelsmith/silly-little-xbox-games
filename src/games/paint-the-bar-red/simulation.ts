import type { InputSnapshot } from "../../shared/input.ts";
import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  getCeilingHeightAt,
  getFloorHeightAt,
  getZoneAt,
  hasLineOfSight,
  isInBackroom,
  raycastWallHit,
  resolveMovement,
  type BarZone,
  type BoxCollider,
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
  HEAVY_CHARGE_THRESHOLD_SEC,
  HEAVY_MAX_CHARGE_SEC,
  HEAVY_STAMINA_COST,
  KICK_BOWL_DAMAGE,
  KICK_BOWL_STAGGER_SEC,
  KICK_COOLDOWN_SEC,
  KICK_DAMAGE,
  KICK_DURATION_SEC,
  KICK_IMPULSE,
  KICK_LIFT_VELOCITY,
  KICK_REACH,
  KICK_STAGGER_SEC,
  KICK_STAMINA_COST,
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
  PLAYER_EYE_HEIGHT,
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
  PLAYER_STAMINA_REGEN_PER_SEC,
  PLAYER_TURN_SPEED,
  PLAYER_WALK_SPEED,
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
  THROW_GRAVITY,
  THROW_MAX_FLIGHT_SEC,
  THROW_SPEED,
  getWeaponSpec,
  type BarRecords,
  type BreakMaterial,
  type LevelId,
  type LevelMusicTheme,
  type LevelRecordsMap,
  type PatronArchetype,
  type PatronFaction,
  type PatronOutfitPalette,
  type PatronStation,
  type PickupWeaponId,
  type RankGrade,
  type WeaponId,
} from "./config.ts";
import { getLevelDefinition, type LevelDefinition } from "./levels.ts";

export type GameMode = "menu" | "playing" | "paused" | "victory" | "defeat";
type PatronAIState =
  "calm" | "seek_weapon" | "chase" | "windup" | "recover" | "staggered" | "downed";
type DamageZone = "head" | "torso" | "leftArm" | "rightArm";
export type FaceExpression = "calm" | "angry" | "wince" | "ko";
export type RagePowerType = "shockwave" | "berserk";

const MENU_OPTIONS = ["start", "how-to-play", "launcher"] as const;
const PAUSE_OPTIONS = ["resume", "restart", "launcher"] as const;
const END_OPTIONS = ["restart", "menu", "launcher"] as const;

export type MenuOptionId = (typeof MENU_OPTIONS)[number];
export type PauseOptionId = (typeof PAUSE_OPTIONS)[number];
export type EndOptionId = (typeof END_OPTIONS)[number];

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
  face: FaceExpression;
  bowlingActive: boolean;
  readonly bowledHitIds: string[];
  lastHitByPlayer: boolean;
  lastHitDirX: number;
  lastHitDirZ: number;
}

export interface WorldPickupEntity {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  durability: number;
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
      readonly byPlayer: boolean;
      readonly weaponId: WeaponId;
    }
  | {
      readonly type: "parry";
      readonly attackerId: string;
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
  readonly isBlocking: boolean;
  readonly heavyChargeRatio: number;
  readonly isSwinging: boolean;
  readonly swingProgress: number;
  readonly isKicking: boolean;
  readonly kickProgress: number;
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
const DAMAGE_ZONES: readonly DamageZone[] = ["head", "torso", "leftArm", "rightArm"];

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

export class BrawlSimulation {
  levelId: LevelId;
  level: LevelDefinition;
  colliders: readonly BoxCollider[];
  readonly patrons: PatronEntity[] = [];
  readonly pickups: WorldPickupEntity[] = [];
  readonly projectiles: ThrownProjectileEntity[] = [];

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
  playerSpeed = 0;
  playerWalkPhase = 0;

  playerHp: number = PLAYER_MAX_HP;
  playerStamina: number = PLAYER_MAX_STAMINA;
  playerRage = 0;

  equippedWeapon: WeaponId = "fists";
  weaponDurability = 0;

  isBlocking = false;
  parryWindowTimer = 0;
  parryFlashTimer = 0;

  isChargingAttack = false;
  heavyChargeSec = 0;
  swingTimer = 0;
  swingDuration = 0;
  swingIsHeavy = false;
  swingComboStep = 0;
  swingHitResolved = false;
  swingWeaponId: WeaponId = "fists";

  kickTimer = 0;
  kickCooldown = 0;
  kickHitResolved = false;

  berserkTimer = 0;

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
  toast: HudToast | null = null;

  private readonly storage: StorageLike | null | undefined;
  private readonly events: SimEvent[] = [];
  private nextDynamicId = 1;
  private totalHitsResolved = 0;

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

  resetRun(openMenu = false): void {
    this.worldRevision += 1;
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
    this.playerSpeed = 0;
    this.playerWalkPhase = 0;

    this.playerHp = PLAYER_MAX_HP;
    this.playerStamina = PLAYER_MAX_STAMINA;
    this.playerRage = 0;

    this.equippedWeapon = "fists";
    this.weaponDurability = 0;

    this.isBlocking = false;
    this.parryWindowTimer = 0;
    this.parryFlashTimer = 0;

    this.isChargingAttack = false;
    this.heavyChargeSec = 0;
    this.swingTimer = 0;
    this.swingDuration = 0;
    this.swingIsHeavy = false;
    this.swingComboStep = 0;
    this.swingHitResolved = false;
    this.swingWeaponId = "fists";

    this.kickTimer = 0;
    this.kickCooldown = 0;
    this.kickHitResolved = false;

    this.berserkTimer = 0;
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

    // Spawn level patrons
    this.patrons.length = 0;
    for (let i = 0; i < this.level.patrons.length; i += 1) {
      const spec = this.level.patrons[i];
      if (!spec) continue;
      const arch = PATRON_ARCHETYPES[spec.archetype];
      const weaponSpec = getWeaponSpec(spec.initialWeapon);
      this.patrons.push({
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
        hp: arch.maxHp,
        maxHp: arch.maxHp,
        state: "calm",
        stateTimer: 0,
        attackCooldown: 0.4 + (i % 4) * 0.18,
        weaponId: spec.initialWeapon,
        weaponDurability: weaponSpec.durability,
        targetKind: "none",
        targetId: null,
        walkPhase: i * 0.7,
        swingTimer: 0,
        swingDuration: 0.35,
        hitFlashTimer: 0,
        koProgress: 0,
        bloodLevel: 0,
        zoneHits: { head: 0, torso: 0, leftArm: 0, rightArm: 0 },
        face: "calm",
        bowlingActive: false,
        bowledHitIds: [],
        lastHitByPlayer: false,
        lastHitDirX: 0,
        lastHitDirZ: 1,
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
    const sensitivity = 0.0026;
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
    this.refreshTargetingMetrics();
  }

  equipWeapon(weaponId: WeaponId): void {
    const spec = getWeaponSpec(weaponId);
    this.equippedWeapon = weaponId;
    this.weaponDurability = spec.durability;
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
      patron.state = "chase";
      patron.face = "angry";
      patron.stateTimer = 0;
    }
    this.showToast(customToast ?? this.level.brawlToast, "blood", 4.0);
    this.pushEvent({ type: "brawlStarted" });
  }

  activateBoss(): void {
    if (this.bossActive) {
      return;
    }
    const boss = this.patrons.find((p) => p.archetype === "boss");
    if (!boss || boss.state === "downed") {
      return;
    }
    this.bossActive = true;
    const bossUpper = this.level.bossName.toUpperCase();
    if (!this.brawlActive) {
      this.triggerBrawl(`${bossUpper} SPOTTED YOU — ${this.level.brawlBadgeLabel}!`);
    }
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
      });
    }
    return true;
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
    this.isBlocking = false;
    this.isChargingAttack = false;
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
    this.isBlocking = false;
    this.isChargingAttack = false;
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

  getStateSnapshot(): BrawlStateSnapshot {
    const remaining = this.getRemainingPatrons();
    const spec = getWeaponSpec(this.equippedWeapon);
    return {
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
      frozen: this.isSimulationFrozen(),
      elapsedSec: this.elapsedSec,
      playerHp: Math.round(this.playerHp),
      playerMaxHp: PLAYER_MAX_HP,
      playerStamina: Math.round(this.playerStamina),
      playerRage: Math.round(this.playerRage),
      berserkActive: this.berserkTimer > 0,
      berserkRemainingSec: this.berserkTimer,
      equippedWeapon: this.equippedWeapon,
      weaponDurability: this.weaponDurability,
      weaponMaxDurability: spec.durability,
      isBlocking: this.isBlocking,
      heavyChargeRatio: this.getHeavyChargeRatio(),
      isSwinging: this.swingTimer > 0,
      swingProgress: this.getSwingProgress(),
      isKicking: this.kickTimer > 0,
      kickProgress: this.getKickProgress(),
      remainingPatrons: remaining,
      totalPatrons: this.patrons.length,
      koCount: this.patrons.length - remaining,
      playerKoCount: this.playerKoCount,
      combo: this.combo,
      maxCombo: this.maxCombo,
      parryCount: this.parryCount,
      weaponKoCount: this.weaponKoCount,
      score: this.score,
      bloodSplatterCount: this.bloodSplatterCount,
      targetedPickup: this.targetedPickup,
      enemyInStrikeRange: this.enemyInStrikeRange,
      x: this.playerX,
      y: this.playerY,
      z: this.playerZ,
      yaw: this.playerYaw,
      pitch: this.playerPitch,
      zone: getZoneAt(this.playerX, this.playerY, this.playerZ, this.level),
      damageFlashTimer: this.damageFlashTimer,
      parryFlashTimer: this.parryFlashTimer,
      lastDamageAngle: this.lastDamageAngle,
      records: this.records,
      allLevelRecords: this.allLevelRecords,
      lastRank: this.lastRank,
      lastRunWasNewRecord: this.lastRunWasNewRecord,
    };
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
      this.advanceCalmIdles(Math.max(0, dtSec));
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
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
    }

    if (dtSec <= 0) {
      this.refreshTargetingMetrics();
      return;
    }

    const dt = Math.min(dtSec, 0.05);
    this.elapsedSec += dt;

    // Update HUD & combat timers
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
    if (this.parryWindowTimer > 0) {
      this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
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

    this.updatePlayerLookAndMove(dt, input);
    this.updatePlayerCombat(dt, input);
    this.updatePlayerRegen(dt);
    this.updateProjectiles(dt);
    this.updatePatrons(dt);
    this.checkBossAndVictoryTriggers();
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

  // ============================================================================
  // Player Movement, Jumping & Vertical Physics
  // ============================================================================

  private updatePlayerLookAndMove(dt: number, input: InputSnapshot): void {
    // Gamepad right-stick look
    if (Math.abs(input.aimX) > 0.001) {
      this.playerYaw = wrapAngle(this.playerYaw + input.aimX * PLAYER_TURN_SPEED * dt);
    }
    if (Math.abs(input.aimY) > 0.001) {
      this.playerPitch = Math.max(
        PLAYER_MIN_PITCH,
        Math.min(PLAYER_MAX_PITCH, this.playerPitch - input.aimY * PLAYER_PITCH_SPEED * dt),
      );
    }

    // Horizontal movement relative to playerYaw (forward = (+sin(yaw), +cos(yaw)))
    const rawForward = -input.moveY;
    const rawRight = input.moveX;
    const moveMag = Math.hypot(rawForward, rawRight);
    const normForward = moveMag > 1 ? rawForward / moveMag : rawForward;
    const normRight = moveMag > 1 ? rawRight / moveMag : rawRight;

    const baseSpeed =
      this.berserkTimer > 0
        ? PLAYER_BERSERK_SPEED
        : this.isBlocking
          ? PLAYER_BLOCK_SPEED
          : PLAYER_WALK_SPEED;

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const wishVx = (sinY * normForward + cosY * normRight) * baseSpeed;
    const wishVz = (cosY * normForward - sinY * normRight) * baseSpeed;

    this.playerVx = wishVx;
    this.playerVz = wishVz;

    // Jump (A / Space)
    if (this.actionGuardFrames === 0 && input.justPressed.actionPrimary && this.playerGrounded) {
      this.playerVy = PLAYER_JUMP_VELOCITY;
      this.playerGrounded = false;
    }

    // Integrate vertical velocity before horizontal collision so jumping onto tables & over railings feels crisp
    const prevY = this.playerY;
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
    );

    const movedDist = Math.hypot(resolved.x - this.playerX, resolved.z - this.playerZ);
    this.playerX = resolved.x;
    this.playerZ = resolved.z;
    this.playerSpeed = dt > 0 ? movedDist / dt : 0;
    if (this.playerGrounded && this.playerSpeed > 0.25) {
      this.playerWalkPhase += dt * this.playerSpeed * 1.9;
    }

    const floorY = getFloorHeightAt(this.playerX, this.playerZ, prevY, this.level);
    const ceilingY = getCeilingHeightAt(this.playerX, this.playerZ, prevY, this.level);
    const maxPlayerY = Math.max(floorY, ceilingY - (PLAYER_EYE_HEIGHT + 0.12));
    if (this.playerY > maxPlayerY) {
      this.playerY = maxPlayerY;
      this.playerVy = Math.min(0, this.playerVy);
    }
    if (this.playerY <= floorY) {
      this.playerY = floorY;
      this.playerVy = 0;
      this.playerGrounded = true;
    } else if (this.playerGrounded && this.playerY - floorY <= 0.35 && this.playerVy <= 0) {
      // Stick smoothly when walking down stairs
      this.playerY = floorY;
      this.playerVy = 0;
    } else {
      this.playerGrounded = false;
    }

    // Crossing a level restricted boundary (e.g., Prison's yellow line or Guard Catwalk) ignites the riot!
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
  // Player Combat: Block/Parry, Light/Heavy Melee, Kick, Pickup, Throw, Powers
  // ============================================================================

  private updatePlayerCombat(dt: number, input: InputSnapshot): void {
    const canAct = this.actionGuardFrames === 0;
    const attackAllowed = canAct && !this.attackLockUntilRelease;

    // Cooldowns
    if (this.kickCooldown > 0) {
      this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    }

    // Block & Timed Parry (LT / RMB / E)
    if (canAct && input.justPressed.triggerLeft && this.swingTimer <= 0 && this.kickTimer <= 0) {
      this.parryWindowTimer = PARRY_WINDOW_SEC;
    }
    this.isBlocking =
      canAct &&
      input.held.triggerLeft &&
      this.swingTimer <= 0 &&
      this.kickTimer <= 0 &&
      this.playerStamina > 2;

    if (this.isBlocking) {
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
    }

    // Rage Powers (X / R, or D-Pad Up / Digit1 for forced Shockwave)
    if (canAct) {
      if (input.justPressed.dpadUp && this.playerRage >= SHOCKWAVE_RAGE_COST) {
        this.triggerPower("shockwave");
      } else if (input.justPressed.actionSecondary) {
        if (this.playerRage >= BERSERK_RAGE_COST && this.berserkTimer <= 0) {
          this.triggerPower("berserk");
        } else if (this.playerRage >= SHOCKWAVE_RAGE_COST) {
          this.triggerPower("shockwave");
        }
      }
    }

    // Pick Up Weapon (RB / F) — blocked mid-swing so durability & animation stay consistent
    if (canAct && input.justPressed.bumperRight && this.swingTimer <= 0) {
      this.tryPickupTargetedWeapon();
    }

    // Throw Held Weapon (Y / Q) — disabled during Berserk (fists override) and mid-swing
    if (
      canAct &&
      input.justPressed.actionTertiary &&
      this.berserkTimer <= 0 &&
      this.equippedWeapon !== "fists" &&
      this.swingTimer <= 0
    ) {
      this.throwEquippedWeapon();
    }

    // Front Kick (LB / Shift) — blocked mid-swing so kick cannot animation-cancel a swing
    if (
      canAct &&
      input.justPressed.bumperLeft &&
      this.swingTimer <= 0 &&
      this.kickCooldown <= 0 &&
      this.kickTimer <= 0 &&
      (this.berserkTimer > 0 || this.playerStamina >= KICK_STAMINA_COST)
    ) {
      this.startFrontKick();
    }

    // Light & Heavy Melee Attack (RT / LMB)
    if (attackAllowed && !this.isBlocking && this.swingTimer <= 0 && this.kickTimer <= 0) {
      if (input.held.triggerRight) {
        if (!this.isChargingAttack) {
          this.isChargingAttack = true;
          this.heavyChargeSec = 0;
        }
        this.heavyChargeSec = Math.min(HEAVY_MAX_CHARGE_SEC, this.heavyChargeSec + dt);
      } else if (this.isChargingAttack) {
        const wantsHeavy = this.heavyChargeSec >= HEAVY_CHARGE_THRESHOLD_SEC;
        const canAffordHeavy = this.berserkTimer > 0 || this.playerStamina >= HEAVY_STAMINA_COST;
        this.isChargingAttack = false;
        this.heavyChargeSec = 0;
        this.triggerMeleeSwing(wantsHeavy && canAffordHeavy);
      }
    } else if (!input.held.triggerRight) {
      this.isChargingAttack = false;
      this.heavyChargeSec = 0;
    }

    // Advance active melee swing
    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
      const progress = this.getSwingProgress();
      if (!this.swingHitResolved && progress >= 0.34) {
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

  triggerMeleeSwing(heavy: boolean): void {
    const activeWeapon: WeaponId = this.berserkTimer > 0 ? "fists" : this.equippedWeapon;
    const spec = getWeaponSpec(activeWeapon);
    if (heavy && this.berserkTimer <= 0) {
      this.playerStamina = Math.max(0, this.playerStamina - HEAVY_STAMINA_COST);
    }

    this.swingWeaponId = activeWeapon;
    this.swingIsHeavy = heavy;
    this.swingDuration = heavy ? spec.swingDurationSec * 1.2 : spec.swingDurationSec;
    this.swingTimer = this.swingDuration;
    this.swingHitResolved = false;
    this.swingComboStep = (this.swingComboStep + 1) % 3;

    this.pushEvent({
      type: "swing",
      weaponId: activeWeapon,
      heavy,
      comboStep: this.swingComboStep,
    });

    // Swinging aggressively near any patron ignites the brawl!
    if (!this.brawlActive && this.hasConsciousPatronWithin(4.8)) {
      this.triggerBrawl();
    }
  }

  private resolvePlayerMeleeHit(): void {
    const spec = getWeaponSpec(this.swingWeaponId);
    const berserk = this.berserkTimer > 0;
    const baseDmg = this.swingIsHeavy ? spec.heavyDamage : spec.lightDamage;
    const damage = Math.round(baseDmg * (berserk ? BERSERK_DAMAGE_MULT : 1));
    const knockback =
      (this.swingIsHeavy ? spec.heavyKnockback : spec.knockback) * (berserk ? 1.55 : 1);
    const reach = spec.reach + (berserk ? 0.35 : 0);

    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);

    const candidates: { patron: PatronEntity; dist: number; nx: number; nz: number }[] = [];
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
      const dot = nx * fwdX + nz * fwdZ;
      if (dot < 0.4 && dist > 0.85) continue;
      if (
        !this.hasClearCombatLine(
          this.playerX,
          this.playerY + 1.25,
          this.playerZ,
          patron.x,
          patron.y + 1.15 * patron.heightScale,
          patron.z,
        )
      ) {
        continue;
      }
      candidates.push({ patron, dist, nx, nz });
    }

    if (candidates.length === 0) {
      return;
    }

    candidates.sort((a, b) => a.dist - b.dist);
    const maxHits = Math.min(spec.maxTargets, candidates.length);
    let landedAny = false;

    for (let i = 0; i < maxHits; i += 1) {
      const target = candidates[i];
      if (!target) continue;
      landedAny = true;

      target.patron.vx += target.nx * knockback;
      target.patron.vz += target.nz * knockback;
      if (this.swingIsHeavy || berserk || spec.kind === "heavy-blunt") {
        target.patron.vy = Math.max(target.patron.vy, 2.2);
        target.patron.grounded = false;
        target.patron.fallStartY = target.patron.y;
      }

      this.applyDamageToPatron(target.patron, damage, {
        byPlayer: true,
        dirX: target.nx,
        dirZ: target.nz,
        sharp: spec.sharp,
        heavy: this.swingIsHeavy || berserk,
        staggerSec: this.swingIsHeavy || berserk ? 0.85 : 0.32,
        weaponId: this.swingWeaponId,
      });
    }

    if (landedAny) {
      this.addRage(this.swingIsHeavy ? RAGE_HEAVY_HIT_GAIN : RAGE_HIT_GAIN);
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
      this.showToast(`BOTTLE SHATTERED -> ${nextSpec.name.toUpperCase()}!`, "blood", 2.2);
    } else {
      this.equippedWeapon = "fists";
      this.weaponDurability = 0;
      this.showToast(`${spec.name.toUpperCase()} BROKE!`, "info", 2.0);
    }
  }

  startFrontKick(): void {
    if (this.berserkTimer <= 0) {
      this.playerStamina = Math.max(0, this.playerStamina - KICK_STAMINA_COST);
    }
    this.isBlocking = false;
    this.isChargingAttack = false;
    this.heavyChargeSec = 0;
    this.kickTimer = KICK_DURATION_SEC;
    this.kickCooldown = KICK_COOLDOWN_SEC;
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
    });

    if (!this.brawlActive && this.hasConsciousPatronWithin(4.2)) {
      this.triggerBrawl();
    }
  }

  private resolvePlayerKickHit(): void {
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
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
    bestPatron.vx = bestNx * KICK_IMPULSE;
    bestPatron.vz = bestNz * KICK_IMPULSE;
    bestPatron.vy = KICK_LIFT_VELOCITY;
    bestPatron.fallStartY = bestPatron.y;
    bestPatron.y += 0.35;
    bestPatron.grounded = false;
    bestPatron.bowlingActive = true;
    bestPatron.bowledHitIds.length = 0;

    this.applyDamageToPatron(bestPatron, damage, {
      byPlayer: true,
      dirX: bestNx,
      dirZ: bestNz,
      sharp: false,
      heavy: true,
      staggerSec: KICK_STAGGER_SEC,
      weaponId: "fists",
    });
    this.addRage(RAGE_HIT_GAIN);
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
    if (this.equippedWeapon !== "fists" && this.weaponDurability > 0) {
      this.spawnDroppedPickup(
        this.equippedWeapon,
        this.weaponDurability,
        this.playerX,
        this.playerY,
        this.playerZ,
        this.playerYaw,
      );
    }

    this.equippedWeapon = pickup.weaponId;
    this.weaponDurability = pickup.durability;
    this.targetedPickup = null;

    this.pushEvent({
      type: "weaponPickup",
      weaponId: pickup.weaponId,
      fromMooseHead: pickup.isMooseMachete,
    });

    if (pickup.isMooseMachete) {
      this.triggerBrawl("YOU PULLED THE MOOSE MACHETE — BAR BRAWL!");
    } else {
      const spec = getWeaponSpec(pickup.weaponId);
      this.showToast(`EQUIPPED ${spec.name.toUpperCase()}`, "info", 1.8);
    }
    return true;
  }

  throwEquippedWeapon(): boolean {
    if (this.berserkTimer > 0 || this.equippedWeapon === "fists") {
      return false;
    }
    const weaponId = this.equippedWeapon;
    const durability = Math.max(1, this.weaponDurability);
    this.equippedWeapon = "fists";
    this.weaponDurability = 0;

    const cosP = Math.cos(this.playerPitch);
    const dirX = Math.sin(this.playerYaw) * cosP;
    const dirY = Math.sin(this.playerPitch);
    const dirZ = Math.cos(this.playerYaw) * cosP;

    const startX = this.playerX + dirX * 0.6;
    const startY = this.playerY + PLAYER_EYE_HEIGHT - 0.15 + dirY * 0.4;
    const startZ = this.playerZ + dirZ * 0.6;

    this.projectiles.push({
      id: `proj-${String(this.nextDynamicId++)}`,
      weaponId,
      durability,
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
    );
    // Clamp probe elevation below mezzanineSupportY when dropping beneath a balcony/catwalk
    // so thrown weapons bouncing off walls never snap up onto the upper deck.
    const probeY =
      y < this.level.mezzanineSupportY
        ? Math.min(y + 0.3, this.level.mezzanineSupportY - 0.05)
        : y + 0.3;
    const floorY = getFloorHeightAt(safePos.x, safePos.z, probeY, this.level);
    this.pickups.push({
      id: `drop-${String(this.nextDynamicId++)}`,
      weaponId,
      durability,
      x: safePos.x,
      y: floorY,
      z: safePos.z,
      yaw,
      isMooseMachete: false,
      collected: false,
    });
  }

  private updatePlayerRegen(dt: number): void {
    // Stamina regeneration
    if (!this.isBlocking && this.swingTimer <= 0 && this.kickTimer <= 0) {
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

      // 1. Raycast walls/obstacles first to cap patron sweep distance (prevents wall-bangs)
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
        });
        if (proj.fromPlayer) {
          this.addRage(RAGE_HEAVY_HIT_GAIN);
        }

        if (spec.fragileOnThrow || proj.durability <= 1) {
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
            proj.durability - 1,
            hitPatron.x - nx * 0.5,
            hitPatron.y,
            hitPatron.z - nz * 0.5,
            proj.yaw,
            hitPatron.x,
            hitPatron.z,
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
  // Patron Free-For-All AI, Bowling Knockback & Fall Damage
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
      if (patron.hitFlashTimer > 0) {
        patron.hitFlashTimer = Math.max(0, patron.hitFlashTimer - dt);
        if (patron.hitFlashTimer === 0 && patron.state !== "downed") {
          patron.face = this.brawlActive ? "angry" : "calm";
        }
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

      // Target selection (Player + Free-for-all rival patrons)
      const targetPos = this.selectPatronTarget(patron);
      if (!targetPos) {
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Optional weapon scavenging for unarmed non-boss patrons
      if (patron.weaponId === "fists" && patron.archetype !== "boss") {
        this.tryPatronScavengeWeapon(patron);
      }

      const arch = PATRON_ARCHETYPES[patron.archetype];
      const weaponSpec = getWeaponSpec(patron.weaponId);
      const effectiveRange = Math.max(arch.attackRange, weaponSpec.reach * 0.9);

      const dx = targetPos.x - patron.x;
      const dz = targetPos.z - patron.z;
      const dy = targetPos.y - patron.y;
      const distXZ = Math.hypot(dx, dz);

      // Level-specific floor-change & mezzanine/catwalk stair navigation
      const navGoal = this.level.resolveNavGoal(
        patron.x,
        patron.y,
        patron.z,
        targetPos.x,
        targetPos.y,
        targetPos.z,
      );
      const goalX = navGoal ? navGoal.x : targetPos.x;
      const goalZ = navGoal ? navGoal.z : targetPos.z;

      const gdx = goalX - patron.x;
      const gdz = goalZ - patron.z;
      const gDist = Math.hypot(gdx, gdz);

      // Can attack? (requires unobstructed chest-height sightline so patrons never strike through walls)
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
          patron.archetype === "boss" ||
          closePlayerWindups < MAX_SIMULTANEOUS_CLOSE_ATTACKERS;

        if (canWindup) {
          patron.state = "windup";
          patron.stateTimer = arch.windupSec;
          patron.yaw = Math.atan2(dx, dz);
          if (patron.targetKind === "player" && patron.archetype !== "boss") {
            closePlayerWindups += 1;
          }
          this.integratePatronPhysics(patron, dt, false);
          continue;
        }

        // Orbit/strafe politely while waiting for an opening
        const strafeSign = patron.index % 2 === 0 ? 1 : -1;
        const perpX = (-dz / (distXZ || 1)) * strafeSign;
        const perpZ = (dx / (distXZ || 1)) * strafeSign;
        patron.vx += (perpX * arch.moveSpeed * 0.55 - patron.vx) * Math.min(1, enemyDt * 6);
        patron.vz += (perpZ * arch.moveSpeed * 0.55 - patron.vz) * Math.min(1, enemyDt * 6);
        patron.yaw = lerpAngle(patron.yaw, Math.atan2(dx, dz), enemyDt * 8);
        patron.walkPhase += enemyDt * 4.0;
        this.integratePatronPhysics(patron, dt, false);
        continue;
      }

      // Move toward goal with soft separation from other patrons
      if (gDist > 0.15) {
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

        const targetVx = dirX * arch.moveSpeed;
        const targetVz = dirZ * arch.moveSpeed;
        patron.vx += (targetVx - patron.vx) * Math.min(1, enemyDt * 7);
        patron.vz += (targetVz - patron.vz) * Math.min(1, enemyDt * 7);
        patron.yaw = lerpAngle(patron.yaw, Math.atan2(dirX, dirZ), enemyDt * 9);
        patron.walkPhase += enemyDt * arch.moveSpeed * 2.1;
      }

      this.integratePatronPhysics(patron, dt, false);
    }
  }

  private selectPatronTarget(
    patron: PatronEntity,
  ): { readonly x: number; readonly y: number; readonly z: number } | null {
    // Boss always hunts the player
    if (patron.archetype === "boss") {
      patron.targetKind = "player";
      patron.targetId = null;
      return { x: this.playerX, y: this.playerY, z: this.playerZ };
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
      return { x: bestRival.x, y: bestRival.y, z: bestRival.z };
    }

    patron.targetKind = "player";
    patron.targetId = null;
    return { x: this.playerX, y: this.playerY, z: this.playerZ };
  }

  private facePatronTowardTarget(patron: PatronEntity, alpha: number): void {
    let tx = this.playerX;
    let tz = this.playerZ;
    if (patron.targetKind === "patron" && patron.targetId) {
      const rival = this.patrons.find((p) => p.id === patron.targetId && p.state !== "downed");
      if (rival) {
        tx = rival.x;
        tz = rival.z;
      }
    }
    patron.yaw = lerpAngle(patron.yaw, Math.atan2(tx - patron.x, tz - patron.z), alpha);
  }

  private tryPatronScavengeWeapon(patron: PatronEntity): void {
    const arch = PATRON_ARCHETYPES[patron.archetype];
    if (arch.weaponScavengeChance <= 0) return;

    for (let i = 0; i < this.pickups.length; i += 1) {
      const pickup = this.pickups[i];
      if (!pickup || pickup.collected || pickup.isMooseMachete) continue;
      if (Math.abs(pickup.y - patron.y) > 1.35) continue;
      const dist = Math.hypot(pickup.x - patron.x, pickup.z - patron.z);
      if (dist > 2.2) continue;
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

      const deterministicRoll = ((patron.index * 37 + i * 19) % 100) / 100;
      if (deterministicRoll <= arch.weaponScavengeChance) {
        pickup.collected = true;
        this.pickups.splice(i, 1);
        patron.weaponId = pickup.weaponId;
        patron.weaponDurability = pickup.durability;
        return;
      }
    }
  }

  private executePatronAttack(patron: PatronEntity): void {
    const arch = PATRON_ARCHETYPES[patron.archetype];
    const weaponSpec = getWeaponSpec(patron.weaponId);
    const dmg =
      patron.weaponId === "fists"
        ? arch.attackDamage
        : Math.max(arch.attackDamage, Math.round(weaponSpec.lightDamage * 0.65));
    const reach = Math.max(arch.attackRange, weaponSpec.reach * 0.9) + 0.45;

    patron.swingDuration = 0.34;
    patron.swingTimer = patron.swingDuration;
    patron.state = "recover";
    patron.stateTimer = arch.recoverSec;
    patron.attackCooldown = arch.recoverSec + 0.28;

    if (patron.targetKind === "player") {
      const dist = Math.hypot(this.playerX - patron.x, this.playerZ - patron.z);
      const dy = Math.abs(this.playerY - patron.y);
      if (
        dist <= reach &&
        dy <= 1.65 &&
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
      const rival = this.patrons.find((p) => p.id === patron.targetId && p.state !== "downed");
      if (!rival) return;
      // Defensive guard against guard-on-guard friendly fire
      if (patron.faction === "guard" && rival.faction === "guard") return;
      const dx = rival.x - patron.x;
      const dz = rival.z - patron.z;
      const dist = Math.hypot(dx, dz);
      if (
        dist <= reach &&
        Math.abs(rival.y - patron.y) <= 1.6 &&
        this.hasClearCombatLine(patron.x, patron.y + 1.2, patron.z, rival.x, rival.y + 1.2, rival.z)
      ) {
        const nx = dist > 1e-4 ? dx / dist : Math.sin(patron.yaw);
        const nz = dist > 1e-4 ? dz / dist : Math.cos(patron.yaw);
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
    } else {
      patron.weaponId = "fists";
      patron.weaponDurability = 0;
    }
  }

  private applyEnemyStrikeToPlayer(attacker: PatronEntity, rawDamage: number): boolean {
    if (this.mode !== "playing") {
      return false;
    }
    // 1. Timed Parry!
    if (this.parryWindowTimer > 0) {
      this.parryWindowTimer = 0;
      this.parryFlashTimer = 0.36;
      this.parryCount += 1;
      this.score += SCORE_PARRY_BONUS;
      this.playerStamina = Math.min(PLAYER_MAX_STAMINA, this.playerStamina + PARRY_STAMINA_GAIN);
      this.addRage(PARRY_RAGE_GAIN);

      attacker.state = "staggered";
      attacker.stateTimer = PARRY_STAGGER_SEC;
      attacker.hitFlashTimer = 0.16;
      attacker.face = "wince";
      const dx = attacker.x - this.playerX;
      const dz = attacker.z - this.playerZ;
      const dist = Math.hypot(dx, dz) || 1;
      attacker.vx = (dx / dist) * 3.8;
      attacker.vz = (dz / dist) * 3.8;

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

    // 2. Active Block
    const blocked = this.isBlocking && this.playerStamina > 0;
    const finalDamage = blocked
      ? Math.max(1, Math.round(rawDamage * (1 - BLOCK_DAMAGE_REDUCTION)))
      : rawDamage;

    if (blocked) {
      this.playerStamina = Math.max(0, this.playerStamina - BLOCK_STAMINA_COST);
    }

    this.playerHp = Math.max(0, this.playerHp - finalDamage);
    this.timeSincePlayerHurt = 0;
    this.damageFlashTimer = blocked ? 0.16 : 0.38;
    const angleToAttacker = Math.atan2(attacker.x - this.playerX, attacker.z - this.playerZ);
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
    const damping = patron.state === "staggered" || patron.state === "downed" ? 3.2 : 6.5;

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
    );
    patron.x = resolved.x;
    patron.z = resolved.z;

    if (resolved.hitWall) {
      const isChasing = patron.state === "chase" || patron.state === "seek_weapon";
      const nLen = Math.hypot(resolved.hitNormalX, resolved.hitNormalZ);
      if (isChasing && nLen > 0.5) {
        // Smooth tangential obstacle slide so chasing patrons walk around tables/furniture instead of deadlocking head-on
        const nx = resolved.hitNormalX / nLen;
        const nz = resolved.hitNormalZ / nLen;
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

    // Bowling knockback: flying patron slams into other patrons!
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
            other.vx = dirX * 5.0;
            other.vz = dirZ * 5.0;
            other.vy = Math.max(other.vy, 2.0);
            other.grounded = false;
            other.fallStartY = other.y;
            this.applyDamageToPatron(other, KICK_BOWL_DAMAGE, {
              byPlayer: true,
              dirX,
              dirZ,
              sharp: false,
              heavy: true,
              staggerSec: KICK_BOWL_STAGGER_SEC,
              weaponId: "fists",
            });
          }
        }
      }
    }
  }

  private applyDamageToPatron(
    patron: PatronEntity,
    damage: number,
    opts: {
      readonly byPlayer: boolean;
      readonly dirX: number;
      readonly dirZ: number;
      readonly sharp: boolean;
      readonly heavy: boolean;
      readonly staggerSec: number;
      readonly weaponId: WeaponId;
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

    patron.hp = Math.max(0, patron.hp - damage);
    patron.hitFlashTimer = 0.12;
    patron.face = "wince";
    patron.lastHitDirX = opts.dirX;
    patron.lastHitDirZ = opts.dirZ;
    if (opts.byPlayer) {
      patron.lastHitByPlayer = true;
    }

    // Progressive damage zone tracking for voxel blood staining
    const zoneIndex =
      opts.heavy || (opts.byPlayer && this.playerPitch > 0.08)
        ? 0
        : this.totalHitsResolved % DAMAGE_ZONES.length;
    const zone: DamageZone = DAMAGE_ZONES[zoneIndex] ?? "torso";
    patron.zoneHits[zone] += 1;
    this.totalHitsResolved += 1;

    patron.bloodLevel = Math.min(
      1,
      Math.max(patron.bloodLevel, 1 - patron.hp / patron.maxHp + 0.15),
    );

    const hitY = patron.y + (zone === "head" ? 1.55 : 1.15) * patron.heightScale;
    const ko = patron.hp <= 0;

    if (ko) {
      patron.state = "downed";
      patron.face = "ko";
      patron.koProgress = 0;
      patron.bloodLevel = 1;
      patron.bowlingActive = false;

      // Drop held weapon on KO (including Boss Katana, Iron Jaw's Machete, and The Pimp's Gold Cane!)
      if (patron.weaponId !== "fists") {
        const dropDur = Math.max(1, patron.weaponDurability);
        this.spawnDroppedPickup(
          patron.weaponId,
          dropDur,
          patron.x + opts.dirX * 0.4,
          patron.y,
          patron.z + opts.dirZ * 0.4,
          patron.yaw,
          patron.x,
          patron.z,
        );
        patron.weaponId = "fists";
        patron.weaponDurability = 0;
      }
    } else if (opts.staggerSec > 0) {
      patron.state = "staggered";
      patron.stateTimer = Math.max(patron.stateTimer, opts.staggerSec);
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
        if (patron.archetype === "boss") {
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
      });
    }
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
    const eyeY = this.playerY + PLAYER_EYE_HEIGHT;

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
      this.targetedPickup = {
        id: bestPickup.id,
        weaponId: bestPickup.weaponId,
        name: spec.name,
        isMooseMachete: bestPickup.isMooseMachete,
        distance: bestDist,
      };
    } else {
      this.targetedPickup = null;
    }

    // 2. Check whether any conscious patron is within melee strike range
    const activeWeapon: WeaponId = this.berserkTimer > 0 ? "fists" : this.equippedWeapon;
    const reach = getWeaponSpec(activeWeapon).reach + (this.berserkTimer > 0 ? 0.35 : 0);
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    let inRange = false;

    for (const patron of this.patrons) {
      if (patron.state === "downed") continue;
      const dx = patron.x - this.playerX;
      const dz = patron.z - this.playerZ;
      const dy = Math.abs(patron.y - this.playerY);
      if (dy > 1.75) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + patron.radius) continue;
      const dot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 1;
      if (
        (dot >= 0.45 || dist <= 0.85) &&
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
        break;
      }
    }
    this.enemyInStrikeRange = inRange;
  }

  /** Helper for unit tests / debug to verify mezzanine/catwalk height directly if needed. */
  getMezzanineHeight(): number {
    return this.level.mezzanineY;
  }
}
