import {
  clamp,
  finiteOrZero,
  lookDirection,
  nextLcgState,
  randomFromLcg,
} from "../../shared/gameMath.ts";
import {
  ATLAN_PLAYER_START_POS,
  BASE_FOV_RAD,
  BOSS_PIT_PLAYER_START_POS,
  DAZE_BASE_DURATION_SEC,
  GRAVITY,
  HEAVY_LANDING_RADIUS,
  HEAVY_LANDING_STAGGER_SEC,
  HEAVY_LANDING_VY,
  IMP_PROJECTILE_DAMAGE,
  JUMP_VELOCITY,
  KNIGHT_MELEE_DAMAGE,
  KNIGHT_MELEE_RANGE,
  MAX_LIFE_SIGILS,
  MAX_PITCH_RAD,
  MELEE_ANIM_SEC,
  MELEE_MAX_CHARGES,
  PARRY_HITSTOP_SEC,
  PARRY_REFLECT_MULTIPLIER,
  PARRY_SLOWMO_SCALE,
  PARRY_SLOWMO_SEC,
  PICKUP_HOP_DURATION_SEC,
  PICKUP_HOP_PEAK_Y,
  PICKUP_VACUUM_MAX_SPEED,
  PICKUP_VACUUM_MIN_SPEED,
  PICKUP_VACUUM_RADIUS,
  PLAYER_EYE_HEIGHT,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_START_ARMOR,
  PLAYER_START_POS,
  PLAYER_START_YAW,
  SENTINEL_SHRINE_POS,
  SHIELD_BLOCK_HALF_ANGLE_RAD,
  SHIELD_CHARGE_AOE_RADIUS,
  SHIELD_CHARGE_COOLDOWN_SEC,
  SHIELD_CHARGE_DURATION_SEC,
  SHIELD_CHARGE_LOCK_COS,
  SHIELD_CHARGE_LOCK_RANGE,
  SHIELD_CHARGE_SPEED,
  SHIELD_GUARD_BREAK_SEC,
  SHIELD_MAX_HP,
  SHIELD_RAISE_SEC,
  SHIELD_RECALL_SPEED,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_THROW_FODDER_DAMAGE,
  SHIELD_THROW_MAX_DIST,
  SHIELD_THROW_SPEED,
  SHRINE_INTERACT_RADIUS,
  SPRINT_FOV_RAD,
  SPRINT_SPEED,
  START_LIFE_SIGILS,
  TOTAL_WAVES,
  WALK_SPEED,
  WEAPON_SWAP_CROSS_SEC,
  WEAPON_SWAP_VARIANT_SEC,
  WEAPON_WHEEL_TIME_SCALE,
  GLORY_STRIKE_CONE_COS,
  GLORY_STRIKE_DURATION_SEC,
  GLORY_STRIKE_HITSTOP_SEC,
  GLORY_STRIKE_INVULN_SEC,
  GLORY_STRIKE_RANGE,
  ZONE_1_HALF_W,
  ZONE_1_MAX_Z,
  ZONE_3_BASIN_FLOOR_Y,
  ZONE_3_MIN_Z,
  ZONE_GATE_1_AUTO_OPEN_SEC,
  ZONE_GATE_1_BREACH_DIST,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import {
  ENCOUNTER_WAVES,
  ENEMY_ARCHETYPES,
  buildEnemyAttackProjectiles,
  computeAntiSoftlockFodderSpawns,
  createEnemyState,
  evaluateBossPhaseTransition,
  evaluateMoraleShieldBroken,
  shouldEnterDazedState,
} from "./enemies.ts";
import {
  DIFFICULTY_PRESETS,
  applyDemonicEssenceCaps,
  computeUpgradeModifiers,
  consumeLifeSigilRevive,
  createDefaultSliders,
  evaluateAntiSoftlockDropPolicy,
  getParryWindowSec,
  getProjectileSpeedScale,
  purchaseShrineUpgrade,
  sanitizeDifficultySliders,
  stepDifficultySlider,
  type UpgradeModifiers,
} from "./progression.ts";
import {
  computeStereoPan,
  findDestructibleBarricadeHit,
  findMantleTarget,
  getBaseFloorY,
  getSupportFloorY,
  getZoneAtZ,
  getZoneHalfWidthAtZ,
  normalizeAngle,
  pointHitsObstacle,
  raycastEnemyCylinder,
  raycastObstacleDistance,
  resolveCircleArenaAndObstacles,
  type ZoneGateState,
} from "./simGeometry.ts";
import type {
  AmmoPools,
  AtlanState,
  BiomeMood,
  BossHudState,
  CurrencyState,
  DifficultyPresetId,
  DifficultySliderKey,
  DifficultySliders,
  EnemyAiState,
  EnemyKind,
  EnemyState,
  FrameInput,
  GameMode,
  HazardZoneState,
  MeleeWeaponId,
  PickupKind,
  PickupState,
  PlayerState,
  ProjectileKind,
  ProjectileState,
  ShieldChargeState,
  ShieldRuneId,
  ShrineUpgradeId,
  SiegeZoneId,
  SimEvent,
  SimSnapshot,
  SimulationMode,
  SlayerPortraitMood,
  ThrownShieldState,
  Vec3,
  WaypointState,
  WeaponId,
} from "./types.ts";
import {
  BASE_AMMO_CAPS,
  MELEE_DEFS,
  SHIELD_RUNE_DEFS,
  WEAPON_DEFS,
  clampAmmoRetryFloor,
  computePincushionDetonation,
  computePlasmaOverloadAoe,
  computeRuneParryEffect,
  computeSuperheatShatterAoe,
  consumeWeaponAmmo,
  createInitialAmmoPools,
  getAmmoForWeapon,
  getDirectSlotWeapon,
  getWeaponVariant,
  refillUniversalAmmo,
  resolveArmorAndShieldDamage,
  type DamageResolutionInput,
} from "./weapons.ts";

const COURTYARD_SPAWN_X = 0;
const COURTYARD_SPAWN_Z = 11;
const RAMP_SNAP_TOLERANCE = 0.35;
const ZONE_GATE_1_TOUCH_BREACH_DIST = 1.8;
const ZONE_GATE_1_FIRE_BREACH_RANGE = 14.0;

const MAX_DT_SEC = 0.1;
const MAX_ENEMIES = 24;
const MAX_PROJECTILES = 48;
const MAX_PICKUPS = 32;
const MAX_HAZARDS = 6;
const MAX_EVENTS = 64;

const REFLECTED_PROJECTILE_SPEED = 34;
const SHIELD_THROW_HEAVY_IMPACT_DAMAGE = 25;
const SHIELD_EMBED_DPS = 12;
const SHIELD_EMBED_CHEST_PAD = 0.14;
const SHOTGUN_BURN_SEC = 2.5;
const SHOTGUN_CLOSE_BURN_RANGE = 9.0;
const MELEE_COMBO_RESET_SEC = 1.4;
const MELEE_FINISHER_STAGGER_SEC = 1.5;
const PARRY_MELEE_STAGGER_SEC = 2.4;
const PARRY_SCORE_BONUS = 150;
const GLORY_STRIKE_SCORE_BONUS = 250;
const PICKUP_LIFETIME_SEC = 24;
const PICKUP_COLLECT_RADIUS = 1.5;
const PICKUP_ARMOR_AMOUNT = 12;
const PICKUP_HEALTH_STD_AMOUNT = 15;
const SHIELD_BLOCK_COS = Math.cos(SHIELD_BLOCK_HALF_ANGLE_RAD);
const ACID_POOL_RADIUS = 3.4;
const ACID_POOL_DPS = 14;
const ACID_POOL_LIFE_SEC = 8.5;
const FISSURE_BURN_LIFE_SEC = 4.0;
const AUTO_TURRET_FIRE_INTERVAL = 0.28;
const ATLAN_MAX_HULL_HP = 1000;
const ATLAN_MAX_SPECIAL = 100;
const ATLAN_PUNCH_DAMAGES: readonly [number, number, number] = [130, 165, 240];
const ATLAN_PUNCH_RANGE = 16;
const ATLAN_DODGE_WINDOW_SEC = 0.28;
const ATLAN_DODGE_COOLDOWN_SEC = 0.75;
const ATLAN_STOMP_COOLDOWN_SEC = 4.5;
const ATLAN_FINISHER_DAMAGE = 550;
const ATLAN_ROCKET_PUNCH_DAMAGE = 300;
const MAX_CHAIN_DEPTH = 3;

const PELLET_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.55, 0],
  [-0.55, 0],
  [0, 0.52],
  [0, -0.52],
  [0.85, 0.5],
  [-0.85, 0.5],
  [0.0, -0.92],
  [0.9, -0.45],
  [-0.9, -0.45],
  [0.45, 0.88],
  [-0.45, 0.88],
];

export const EMPTY_FRAME_INPUT: FrameInput = Object.freeze({
  moveX: 0,
  moveY: 0,
  yawDelta: 0,
  pitchDelta: 0,
  fireHeld: false,
  fireJustPressed: false,
  blockHeld: false,
  blockJustPressed: false,
  shieldThrowJustPressed: false,
  shieldChargeJustPressed: false,
  meleeJustPressed: false,
  jumpJustPressed: false,
  weaponSwapJustPressed: false,
  weaponWheelHeld: false,
  weaponWheelSelect: null,
  variantSwitchJustPressed: false,
  directWeaponSlot: 0,
  interactJustPressed: false,
});

const EMPTY_EVENTS: readonly SimEvent[] = Object.freeze([]);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface MutableXZ {
  x: number;
  z: number;
}

interface MutableEnemy extends Mutable<EnemyState> {
  attackCycle: number;
  strafeSign: number;
  embedDamageAccum: number;
}

type MutableAmmoPools = Mutable<AmmoPools>;
type MutableCurrencyState = Mutable<CurrencyState>;
type MutableShieldChargeState = Mutable<ShieldChargeState>;
type MutableThrownShield = Mutable<ThrownShieldState>;
type MutableProjectile = Mutable<ProjectileState> & { zapTimer: number };
interface MutablePickup extends Mutable<PickupState> {
  floorY: number;
  spawnAge: number;
  vacuuming: boolean;
}
type MutableHazardZone = Mutable<HazardZoneState>;
type MutableAtlanState = Mutable<AtlanState>;
type MutableBossHudState = Mutable<BossHudState>;
type MutableWaypointState = Mutable<WaypointState>;

interface MutablePlayer extends Omit<
  Mutable<PlayerState>,
  "ammo" | "shieldCharge" | "unlockedMelees"
> {
  ammo: MutableAmmoPools;
  shieldCharge: MutableShieldChargeState;
  unlockedMelees: readonly MeleeWeaponId[];
}

interface MutableSimSnapshot {
  worldRevision: number;
  mode: GameMode;
  simMode: SimulationMode;
  biomeMood: BiomeMood;
  activeZone: SiegeZoneId;
  zoneGate1Open: boolean;
  zoneGate2Open: boolean;
  zoneGate1Breachable: boolean;
  wave: number;
  totalWaves: number;
  enemiesRemaining: number;
  enemiesKilled: number;
  parriesCount: number;
  gloryStrikesCount: number;
  score: number;
  elapsedSec: number;
  hitstopTimer: number;
  slowMoTimer: number;
  timeScale: number;
  visualClockSec: number;
  weaponWheelOpen: boolean;
  shrineAvailable: boolean;
  shrineNearPlayer: boolean;
  purchasedUpgrades: readonly ShrineUpgradeId[];
  currencies: CurrencyState;
  sliders: DifficultySliders;
  boss: BossHudState;
  atlan: AtlanState;
  activeWaypoint: WaypointState | null;
  brokenObstacleIds: readonly string[];
  player: PlayerState;
  thrownShield: ThrownShieldState;
  enemies: readonly EnemyState[];
  projectiles: readonly ProjectileState[];
  pickups: readonly PickupState[];
  hazards: readonly HazardZoneState[];
}

interface PelletHitAccum {
  count: number;
  headshot: boolean;
}

function getBiomeMoodForWave(wave: number, simMode: SimulationMode): BiomeMood {
  if (simMode === "atlan" || wave >= 5) {
    return "atlan-warfront";
  }
  if (wave === 4) {
    return "boss-acid";
  }
  if (wave === 3) {
    return "hell-citadel";
  }
  return "siege-rain";
}

function getMeleeSourceKind(meleeId: MeleeWeaponId): DamageResolutionInput["sourceKind"] {
  if (meleeId === "flail") return "melee-flail";
  if (meleeId === "dreadmace") return "melee-dreadmace";
  return "melee-gauntlet";
}

export class HellbreakerSimulation {
  private worldRevision = 0;
  private mode: GameMode = "title";
  private simMode: SimulationMode = "infantry";
  private wave = 1;
  private zoneGate1Open = false;
  private zoneGate2Open = false;
  private zoneGate1Breachable = false;
  private zoneGate1AutoOpenTimer = 0;
  private enemiesKilled = 0;
  private parriesCount = 0;
  private gloryStrikesCount = 0;
  private score = 0;
  private elapsedSec = 0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private timeScale = 1;
  private visualClockSec = 0;
  private weaponWheelOpen = false;
  private weaponWheelOpenedByInput = false;
  private nextEntityId = 1;
  private rngState = 0x5f3759df;
  private shieldRegenDelayTimer = 0;
  private meleeComboResetTimer = 0;
  private autoTurretFireAccum = 0;
  private hazardDamageAccum = 0;
  private sinceLastAntiSoftlockSpawnSec = 0;
  private waveBannerEmittedForWave = 0;
  private autoAdvanceArmed = true;

  private sliders: DifficultySliders;
  private readonly purchasedUpgradesSet = new Set<ShrineUpgradeId>();
  private readonly purchasedUpgradesList: ShrineUpgradeId[] = [];
  private upgradeMods: UpgradeModifiers = computeUpgradeModifiers(this.purchasedUpgradesSet);
  private readonly unlockedMeleesList: MeleeWeaponId[] = ["gauntlet"];
  private readonly brokenObstacleSet = new Set<string>();
  private readonly brokenObstacleList: string[] = [];

  private currencies: MutableCurrencyState = this.createDefaultCurrencies();
  private player: MutablePlayer = this.createDefaultPlayer();
  private thrownShield: MutableThrownShield = this.createDefaultThrownShield();
  private atlan: MutableAtlanState = this.createDefaultAtlan();
  private readonly bossHud: MutableBossHudState = {
    active: false,
    enemyId: null,
    name: "",
    hp: 0,
    maxHp: 0,
    stagger: 0,
    maxStagger: 0,
    phase: 1,
    isTitan: false,
  };
  private readonly waypointScratch: MutableWaypointState = {
    id: "shrine",
    label: "SENTINEL SHRINE",
    kind: "shrine",
    x: SENTINEL_SHRINE_POS.x,
    y: 2.8,
    z: SENTINEL_SHRINE_POS.z,
  };

  private enemies: MutableEnemy[] = [];
  private projectiles: MutableProjectile[] = [];
  private pickups: MutablePickup[] = [];
  private hazards: MutableHazardZone[] = [];
  private events: SimEvent[] = [];

  private readonly thrownHitEnemyIds = new Set<number>();
  private readonly chargeHitEnemyIds = new Set<number>();
  private readonly tmpXZ: MutableXZ = { x: 0, z: 0 };
  private readonly tmpRayDir = { x: 0, y: 0, z: 0 };
  private readonly pelletHits = new Map<number, PelletHitAccum>();
  private readonly zoneGatesScratch: { gate1Open: boolean; gate2Open: boolean } = {
    gate1Open: false,
    gate2Open: false,
  };

  private readonly liveSnapshot: MutableSimSnapshot;

  constructor(startPlaying = false, initialSliders?: Partial<DifficultySliders>) {
    this.sliders = initialSliders
      ? sanitizeDifficultySliders(initialSliders)
      : createDefaultSliders();
    this.liveSnapshot = {
      worldRevision: 0,
      mode: "title",
      simMode: "infantry",
      biomeMood: "siege-rain",
      activeZone: "viaduct",
      zoneGate1Open: false,
      zoneGate2Open: false,
      zoneGate1Breachable: false,
      wave: 1,
      totalWaves: TOTAL_WAVES,
      enemiesRemaining: 0,
      enemiesKilled: 0,
      parriesCount: 0,
      gloryStrikesCount: 0,
      score: 0,
      elapsedSec: 0,
      hitstopTimer: 0,
      slowMoTimer: 0,
      timeScale: 1,
      visualClockSec: 0,
      weaponWheelOpen: false,
      shrineAvailable: true,
      shrineNearPlayer: false,
      purchasedUpgrades: this.purchasedUpgradesList,
      currencies: this.currencies,
      sliders: this.sliders,
      boss: this.bossHud,
      atlan: this.atlan,
      activeWaypoint: null,
      brokenObstacleIds: this.brokenObstacleList,
      player: this.player,
      thrownShield: this.thrownShield,
      enemies: this.enemies,
      projectiles: this.projectiles,
      pickups: this.pickups,
      hazards: this.hazards,
    };
    this.resetRun(startPlaying);
  }

  private createDefaultCurrencies(): MutableCurrencyState {
    return {
      gold: 0,
      rubies: 0,
      wraithstones: 0,
      essenceCount: 0,
      lifeSigils: START_LIFE_SIGILS,
      maxLifeSigils: MAX_LIFE_SIGILS,
    };
  }

  private createDefaultAtlan(): MutableAtlanState {
    return {
      active: false,
      hullHp: ATLAN_MAX_HULL_HP,
      maxHullHp: ATLAN_MAX_HULL_HP,
      specialCharge: 0,
      maxSpecialCharge: ATLAN_MAX_SPECIAL,
      comboStep: 0,
      punchAnimTimer: 0,
      dodgeWindowTimer: 0,
      dodgeCooldown: 0,
      stompCooldown: 0,
      finisherReady: false,
      titanId: null,
    };
  }

  private createDefaultPlayer(): MutablePlayer {
    const ammo = { ...createInitialAmmoPools(1) };
    return {
      x: PLAYER_START_POS.x,
      y: PLAYER_START_POS.y,
      z: PLAYER_START_POS.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER_START_YAW,
      pitch: 0,
      grounded: true,
      sprinting: false,
      stridePhase: 0,
      moveSpeedNorm: 0,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      armor: PLAYER_START_ARMOR,
      maxArmor: PLAYER_MAX_ARMOR,
      shells: ammo.shells,
      maxShells: ammo.maxShells,
      ammo,
      equippedWeapon: "combat-shotgun",
      previousWeapon: "super-shotgun",
      weaponSwapTimer: 0,
      weaponSwapDuration: WEAPON_SWAP_CROSS_SEC,
      weaponCooldown: 0,
      weaponRecoil: 0,
      acceleratorHeat: 0,
      chainshotCharge: 0,
      chainshotParryCharged: false,
      impalerEmpowered: false,
      equippedMelee: "gauntlet",
      unlockedMelees: this.unlockedMeleesList,
      equippedRune: "ground-fissure",
      runeCooldownTimer: 0,
      autoTurretTimer: 0,
      shieldState: "ready",
      shieldHp: SHIELD_MAX_HP,
      maxShieldHp: SHIELD_MAX_HP,
      shieldRaiseProgress: 0,
      guardBreakTimer: 0,
      parryWindowTimer: 0,
      parryFlashTimer: 0,
      shieldCharge: {
        active: false,
        timer: 0,
        maxDuration: SHIELD_CHARGE_DURATION_SEC,
        targetEnemyId: null,
        dirX: 0,
        dirZ: -1,
        cooldown: 0,
      },
      meleeCharges: MELEE_MAX_CHARGES,
      maxMeleeCharges: MELEE_MAX_CHARGES,
      meleeRechargeProgress: 0,
      meleeComboStep: 0,
      meleeAnimTimer: 0,
      meleeAnimDuration: MELEE_ANIM_SEC,
      gloryStrikeTimer: 0,
      gloryStrikeTargetId: null,
      gloryLockTargetId: null,
      invulnTimer: 0,
      shotgunCooldown: 0,
      shotgunRecoil: 0,
      muzzleFlashTimer: 0,
      hitMarkerTimer: 0,
      killMarkerTimer: 0,
      damageFlashTimer: 0,
      damageDirectionRad: 0,
      cameraFovRad: BASE_FOV_RAD,
      screenShake: 0,
      portraitMood: "neutral",
    };
  }

  private createDefaultThrownShield(): MutableThrownShield {
    return {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinAngle: 0,
      embeddedEnemyId: null,
      embedTimer: 0,
      recalling: false,
      traveledDist: 0,
    };
  }

  private syncPlayerMirrors(): void {
    const p = this.player;
    p.shells = p.ammo.shells;
    p.maxShells = p.ammo.maxShells;
    p.shotgunCooldown = p.weaponCooldown;
    p.shotgunRecoil = p.weaponRecoil;
  }

  private nextRandom(): number {
    this.rngState = nextLcgState(this.rngState);
    return randomFromLcg(this.rngState);
  }

  private pushEvent(event: SimEvent): void {
    if (this.events.length >= MAX_EVENTS) {
      this.events.shift();
    }
    this.events.push(event);
  }

  private emitWaveStarted(wave: number): void {
    this.waveBannerEmittedForWave = wave;
    this.pushEvent({
      kind: "wave-started",
      wave,
      isBossWave: wave === 4,
      isAtlanWave: wave === 5,
    });
  }

  private getZoneGates(): ZoneGateState {
    this.zoneGatesScratch.gate1Open = this.zoneGate1Open;
    this.zoneGatesScratch.gate2Open = this.zoneGate2Open;
    return this.zoneGatesScratch;
  }

  private syncZoneGatesForWave(waveNumber: number): void {
    this.zoneGate1Open = waveNumber >= 2;
    this.zoneGate2Open = waveNumber >= 4;
    this.zoneGate1Breachable = false;
    this.zoneGate1AutoOpenTimer = 0;
  }

  public breachGate1(): boolean {
    if (this.zoneGate1Open) {
      return false;
    }
    this.zoneGate1Open = true;
    this.zoneGate1Breachable = false;
    this.zoneGate1AutoOpenTimer = 0;
    this.player.screenShake = Math.max(this.player.screenShake, 0.42);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.05);
    this.pushEvent({
      kind: "gate-breached",
      gate: 1,
      position: { x: 0, y: 1.5, z: ZONE_GATE_1_Z },
    });
    if (
      this.mode === "playing" &&
      this.wave === 1 &&
      this.enemies.length === 0 &&
      this.autoAdvanceArmed
    ) {
      this.wave = 2;
      this.sinceLastAntiSoftlockSpawnSec = 0;
      this.spawnWaveEntities(2);
      this.emitWaveStarted(2);
    }
    this.refreshHudMetadata();
    return true;
  }

  private openGate2(): void {
    if (this.zoneGate2Open) {
      return;
    }
    this.zoneGate1Open = true;
    this.zoneGate2Open = true;
    this.zoneGate1Breachable = false;
    this.zoneGate1AutoOpenTimer = 0;
    this.player.screenShake = Math.max(this.player.screenShake, 0.36);
    this.pushEvent({
      kind: "gate-breached",
      gate: 2,
      position: { x: 0, y: 1.5, z: ZONE_GATE_2_Z },
    });
  }

  public startRun(): void {
    this.resetRun(true);
  }

  public resetRun(startPlaying = false): void {
    this.worldRevision += 1;
    this.mode = startPlaying ? "playing" : "title";
    this.simMode = "infantry";
    this.wave = 1;
    this.zoneGate1Open = false;
    this.zoneGate2Open = false;
    this.zoneGate1Breachable = false;
    this.zoneGate1AutoOpenTimer = 0;
    this.enemiesKilled = 0;
    this.parriesCount = 0;
    this.gloryStrikesCount = 0;
    this.score = 0;
    this.elapsedSec = 0;
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.timeScale = this.sliders.gameSpeed;
    this.visualClockSec = 0;
    this.weaponWheelOpen = false;
    this.weaponWheelOpenedByInput = false;
    this.nextEntityId = 1;
    this.rngState = 0x5f3759df;
    this.shieldRegenDelayTimer = 0;
    this.meleeComboResetTimer = 0;
    this.autoTurretFireAccum = 0;
    this.hazardDamageAccum = 0;
    this.sinceLastAntiSoftlockSpawnSec = 0;
    this.waveBannerEmittedForWave = 0;
    this.autoAdvanceArmed = true;

    this.purchasedUpgradesSet.clear();
    this.purchasedUpgradesList.length = 0;
    this.upgradeMods = computeUpgradeModifiers(this.purchasedUpgradesSet);
    this.unlockedMeleesList.length = 0;
    this.unlockedMeleesList.push("gauntlet");
    this.brokenObstacleSet.clear();
    this.brokenObstacleList.length = 0;

    this.currencies = this.createDefaultCurrencies();
    this.player = this.createDefaultPlayer();
    this.thrownShield = this.createDefaultThrownShield();
    this.atlan = this.createDefaultAtlan();

    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.pickups.length = 0;
    this.hazards.length = 0;
    this.events.length = 0;
    this.thrownHitEnemyIds.clear();
    this.chargeHitEnemyIds.clear();

    this.spawnWaveEntities(1);
    if (startPlaying) {
      this.emitWaveStarted(1);
    }
    this.refreshHudMetadata();
    this.updatePortraitMood();
  }

  public retryWave(): void {
    this.worldRevision += 1;
    this.mode = "playing";
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.timeScale = this.sliders.gameSpeed;
    this.weaponWheelOpen = false;
    this.weaponWheelOpenedByInput = false;
    this.sinceLastAntiSoftlockSpawnSec = 0;
    this.hazardDamageAccum = 0;

    const p = this.player;
    const isAtlan = this.wave >= 5;
    this.simMode = isAtlan ? "atlan" : "infantry";

    const caps = applyDemonicEssenceCaps(this.currencies.essenceCount);
    p.maxHp = isAtlan ? ATLAN_MAX_HULL_HP : caps.maxHp;
    p.hp = p.maxHp;
    p.maxArmor = caps.maxArmor;
    p.armor = Math.max(p.armor, PLAYER_START_ARMOR);
    p.maxShieldHp = SHIELD_MAX_HP + this.upgradeMods.bonusMaxShieldHp;
    p.shieldHp = p.maxShieldHp;
    p.shieldState = "ready";
    p.shieldRaiseProgress = 0;
    p.guardBreakTimer = 0;
    p.parryWindowTimer = 0;
    p.parryFlashTimer = 0;
    p.shieldCharge.active = false;
    p.shieldCharge.cooldown = 0;
    p.gloryStrikeTimer = 0;
    p.gloryStrikeTargetId = null;
    p.gloryLockTargetId = null;
    p.invulnTimer = 0;
    p.damageFlashTimer = 0;
    p.meleeCharges = p.maxMeleeCharges;
    p.meleeRechargeProgress = 0;
    p.weaponCooldown = 0;
    p.weaponSwapTimer = 0;

    const flooredAmmo = clampAmmoRetryFloor(p.ammo, 0.4);
    Object.assign(p.ammo, flooredAmmo);
    this.syncPlayerMirrors();

    this.syncZoneGatesForWave(this.wave);
    if (this.wave === 1) {
      this.setPlayerPose(
        PLAYER_START_POS.x,
        PLAYER_START_POS.y,
        PLAYER_START_POS.z,
        PLAYER_START_YAW,
        0,
      );
    } else if (this.wave === 4) {
      this.setPlayerPose(
        BOSS_PIT_PLAYER_START_POS.x,
        BOSS_PIT_PLAYER_START_POS.y,
        BOSS_PIT_PLAYER_START_POS.z,
        PLAYER_START_YAW,
        -0.04,
      );
    } else if (this.wave >= 5) {
      this.setPlayerPose(
        ATLAN_PLAYER_START_POS.x,
        ATLAN_PLAYER_START_POS.y,
        ATLAN_PLAYER_START_POS.z,
        PLAYER_START_YAW,
        -0.14,
      );
    } else {
      this.setPlayerPose(COURTYARD_SPAWN_X, 0, COURTYARD_SPAWN_Z, PLAYER_START_YAW, 0);
    }
    this.clearEnemiesAndProjectiles();
    this.spawnWaveEntities(this.wave);
    this.emitWaveStarted(this.wave);
    this.refreshHudMetadata();
    this.updatePortraitMood();
  }

  public setMode(mode: GameMode): void {
    const prev = this.mode;
    this.mode = mode;
    if (mode !== "playing") {
      this.weaponWheelOpen = false;
      this.weaponWheelOpenedByInput = false;
    }
    if (mode === "playing" && prev === "title" && this.waveBannerEmittedForWave !== this.wave) {
      this.emitWaveStarted(this.wave);
    }
    this.updatePortraitMood();
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public consumeEvents(): readonly SimEvent[] {
    if (this.events.length === 0) {
      return EMPTY_EVENTS;
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  private refreshHudMetadata(): void {
    const p = this.player;
    // Update Boss HUD state
    let bossEnemy: MutableEnemy | null = null;
    let leaderEnemy: MutableEnemy | null = null;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState === "dead" || e.hp <= 0) continue;
      if (e.tier === "titan" || e.tier === "boss") {
        bossEnemy = e;
        break;
      }
      if (e.kind === "leader-demon" && !leaderEnemy) {
        leaderEnemy = e;
      }
    }

    if (bossEnemy) {
      this.bossHud.active = true;
      this.bossHud.enemyId = bossEnemy.id;
      this.bossHud.name = ENEMY_ARCHETYPES[bossEnemy.kind].displayName;
      this.bossHud.hp = bossEnemy.hp;
      this.bossHud.maxHp = bossEnemy.maxHp;
      this.bossHud.stagger = bossEnemy.stagger;
      this.bossHud.maxStagger = bossEnemy.maxStagger;
      this.bossHud.phase = bossEnemy.bossPhase;
      this.bossHud.isTitan = bossEnemy.tier === "titan";
    } else {
      this.bossHud.active = false;
      this.bossHud.enemyId = null;
      this.bossHud.name = "";
      this.bossHud.hp = 0;
      this.bossHud.maxHp = 0;
      this.bossHud.stagger = 0;
      this.bossHud.maxStagger = 0;
      this.bossHud.phase = 1;
      this.bossHud.isTitan = false;
    }

    // Update Active Waypoint (zero-alloc scratch reuse)
    const shrineAvailable = this.simMode === "infantry";
    const shrineNearPlayer =
      shrineAvailable &&
      Math.hypot(p.x - SENTINEL_SHRINE_POS.x, p.z - SENTINEL_SHRINE_POS.z) <=
        SHRINE_INTERACT_RADIUS;

    let waypoint: WaypointState | null = null;
    if (bossEnemy) {
      this.waypointScratch.id = bossEnemy.tier === "titan" ? "titan" : "boss";
      this.waypointScratch.label = ENEMY_ARCHETYPES[bossEnemy.kind].displayName;
      this.waypointScratch.kind = bossEnemy.tier === "titan" ? "titan" : "boss";
      this.waypointScratch.x = bossEnemy.x;
      this.waypointScratch.y = bossEnemy.y + bossEnemy.height + 0.8;
      this.waypointScratch.z = bossEnemy.z;
      waypoint = this.waypointScratch;
    } else if (leaderEnemy) {
      this.waypointScratch.id = "leader";
      this.waypointScratch.label = "LEADER DEMON";
      this.waypointScratch.kind = "leader";
      this.waypointScratch.x = leaderEnemy.x;
      this.waypointScratch.y = leaderEnemy.y + leaderEnemy.height + 0.8;
      this.waypointScratch.z = leaderEnemy.z;
      waypoint = this.waypointScratch;
    } else if (shrineAvailable && this.zoneGate1Breachable && !this.zoneGate1Open) {
      this.waypointScratch.id = "gate-1";
      this.waypointScratch.label = "BREACH IRON SIEGE GATE";
      this.waypointScratch.kind = "shrine";
      this.waypointScratch.x = 0;
      this.waypointScratch.y = 2.6;
      this.waypointScratch.z = ZONE_GATE_1_Z;
      waypoint = this.waypointScratch;
    } else if (shrineAvailable && (this.currencies.gold >= 50 || this.currencies.rubies >= 1)) {
      this.waypointScratch.id = "shrine";
      this.waypointScratch.label = "SENTINEL SHRINE";
      this.waypointScratch.kind = "shrine";
      this.waypointScratch.x = SENTINEL_SHRINE_POS.x;
      this.waypointScratch.y = 2.8;
      this.waypointScratch.z = SENTINEL_SHRINE_POS.z;
      waypoint = this.waypointScratch;
    }

    const view = this.liveSnapshot;
    view.activeZone = getZoneAtZ(p.z, this.simMode);
    view.zoneGate1Open = this.zoneGate1Open;
    view.zoneGate2Open = this.zoneGate2Open;
    view.zoneGate1Breachable = this.zoneGate1Breachable;
    view.shrineAvailable = shrineAvailable;
    view.shrineNearPlayer = shrineNearPlayer;
    view.activeWaypoint = waypoint;
  }

  /**
   * Zero-allocation live snapshot view for 60 FPS rendering/audio/HUD sync.
   * References live internal arrays/state; use `getSnapshot()` for cloned snapshots in tests/debug.
   */
  public getLiveView(): SimSnapshot {
    this.syncPlayerMirrors();
    this.refreshHudMetadata();
    const view = this.liveSnapshot;
    view.worldRevision = this.worldRevision;
    view.mode = this.mode;
    view.simMode = this.simMode;
    view.biomeMood = getBiomeMoodForWave(this.wave, this.simMode);
    view.activeZone = getZoneAtZ(this.player.z, this.simMode);
    view.zoneGate1Open = this.zoneGate1Open;
    view.zoneGate2Open = this.zoneGate2Open;
    view.zoneGate1Breachable = this.zoneGate1Breachable;
    view.wave = this.wave;
    view.totalWaves = TOTAL_WAVES;
    view.enemiesRemaining = this.enemies.length;
    view.enemiesKilled = this.enemiesKilled;
    view.parriesCount = this.parriesCount;
    view.gloryStrikesCount = this.gloryStrikesCount;
    view.score = this.score;
    view.elapsedSec = this.elapsedSec;
    view.hitstopTimer = this.hitstopTimer;
    view.slowMoTimer = this.slowMoTimer;
    view.timeScale = this.timeScale;
    view.visualClockSec = this.visualClockSec;
    view.weaponWheelOpen = this.weaponWheelOpen;
    view.purchasedUpgrades = this.purchasedUpgradesList;
    view.currencies = this.currencies;
    view.sliders = this.sliders;
    view.boss = this.bossHud;
    view.atlan = this.atlan;
    view.brokenObstacleIds = this.brokenObstacleList;
    view.player = this.player;
    view.thrownShield = this.thrownShield;
    view.enemies = this.enemies;
    view.projectiles = this.projectiles;
    view.pickups = this.pickups;
    view.hazards = this.hazards;
    return view;
  }

  public getSnapshot(): SimSnapshot {
    const live = this.getLiveView();
    return {
      worldRevision: live.worldRevision,
      mode: live.mode,
      simMode: live.simMode,
      biomeMood: live.biomeMood,
      activeZone: live.activeZone,
      zoneGate1Open: live.zoneGate1Open,
      zoneGate2Open: live.zoneGate2Open,
      zoneGate1Breachable: live.zoneGate1Breachable,
      wave: live.wave,
      totalWaves: live.totalWaves,
      enemiesRemaining: live.enemiesRemaining,
      enemiesKilled: live.enemiesKilled,
      parriesCount: live.parriesCount,
      gloryStrikesCount: live.gloryStrikesCount,
      score: live.score,
      elapsedSec: live.elapsedSec,
      hitstopTimer: live.hitstopTimer,
      slowMoTimer: live.slowMoTimer,
      timeScale: live.timeScale,
      visualClockSec: live.visualClockSec,
      weaponWheelOpen: live.weaponWheelOpen,
      shrineAvailable: live.shrineAvailable,
      shrineNearPlayer: live.shrineNearPlayer,
      purchasedUpgrades: [...this.purchasedUpgradesList],
      currencies: { ...this.currencies },
      sliders: { ...this.sliders },
      boss: { ...this.bossHud },
      atlan: { ...this.atlan },
      activeWaypoint: live.activeWaypoint ? { ...live.activeWaypoint } : null,
      brokenObstacleIds: [...this.brokenObstacleList],
      player: {
        ...this.player,
        ammo: { ...this.player.ammo },
        shieldCharge: { ...this.player.shieldCharge },
        unlockedMelees: [...this.unlockedMeleesList],
      },
      thrownShield: { ...this.thrownShield },
      enemies: this.enemies.map((e): EnemyState => ({
        id: e.id,
        kind: e.kind,
        tier: e.tier,
        x: e.x,
        y: e.y,
        z: e.z,
        yaw: e.yaw,
        radius: e.radius,
        height: e.height,
        hp: e.hp,
        maxHp: e.maxHp,
        metalArmor: e.metalArmor,
        maxMetalArmor: e.maxMetalArmor,
        armorHeat: e.armorHeat,
        superheated: e.superheated,
        energyShield: e.energyShield,
        maxEnergyShield: e.maxEnergyShield,
        plasmaOverload: e.plasmaOverload,
        moraleShieldActive: e.moraleShieldActive,
        moraleLinkGroupId: e.moraleLinkGroupId,
        stagger: e.stagger,
        maxStagger: e.maxStagger,
        bossPhase: e.bossPhase,
        embeddedSpikes: e.embeddedSpikes,
        shockedTimer: e.shockedTimer,
        dazeTimer: e.dazeTimer,
        aiState: e.aiState,
        stateTimer: e.stateTimer,
        hitFlashTimer: e.hitFlashTimer,
        burningTimer: e.burningTimer,
        staggerTimer: e.staggerTimer,
        walkPhase: e.walkPhase,
      })),
      projectiles: this.projectiles.map((pr): ProjectileState => ({
        id: pr.id,
        kind: pr.kind,
        x: pr.x,
        y: pr.y,
        z: pr.z,
        vx: pr.vx,
        vy: pr.vy,
        vz: pr.vz,
        radius: pr.radius,
        damage: pr.damage,
        life: pr.life,
        ownerEnemyId: pr.ownerEnemyId,
        fromPlayer: pr.fromPlayer,
        charged: pr.charged,
      })),
      pickups: this.pickups.map((pk): PickupState => ({ ...pk })),
      hazards: this.hazards.map((hz): HazardZoneState => ({ ...hz })),
    };
  }

  public step(dtSec: number, input: FrameInput): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) {
      return;
    }
    const rawDt = Math.min(dtSec, MAX_DT_SEC);

    if (this.mode === "title") {
      this.visualClockSec += rawDt;
      return;
    }
    if (this.mode !== "playing") {
      return;
    }

    this.visualClockSec += rawDt;
    this.elapsedSec += rawDt;

    // Smooth camera look even during brief impact hitstop
    this.player.yaw = normalizeAngle(this.player.yaw + finiteOrZero(input.yawDelta));
    this.player.pitch = clamp(
      this.player.pitch + finiteOrZero(input.pitchDelta),
      -MAX_PITCH_RAD,
      MAX_PITCH_RAD,
    );

    // Weapon Wheel selection & hold (infantry mode)
    if (this.simMode === "infantry") {
      if (input.weaponWheelSelect !== null) {
        this.equipWeapon(input.weaponWheelSelect);
        this.weaponWheelOpen = false;
        this.weaponWheelOpenedByInput = false;
      } else if (input.weaponWheelHeld) {
        this.weaponWheelOpen = true;
        this.weaponWheelOpenedByInput = true;
      } else if (this.weaponWheelOpenedByInput) {
        this.weaponWheelOpen = false;
        this.weaponWheelOpenedByInput = false;
      }

      // Sentinel Shrine proximity interaction
      this.refreshHudMetadata();
      if (input.interactJustPressed && this.liveSnapshot.shrineNearPlayer) {
        this.openShrine();
        return;
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      this.timeScale = 0;
      this.player.screenShake = Math.max(0, this.player.screenShake - rawDt * 1.6);
      this.updatePortraitMood();
      return;
    }

    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
    }
    const parryScale = this.slowMoTimer > 0 ? PARRY_SLOWMO_SCALE : 1;
    const wheelScale = this.weaponWheelOpen ? WEAPON_WHEEL_TIME_SCALE : 1;
    this.timeScale = this.sliders.gameSpeed * Math.min(parryScale, wheelScale);
    const simDt = rawDt * this.timeScale;

    if (this.simMode === "atlan") {
      this.stepAtlanMode(rawDt, simDt, input);
      return;
    }

    this.decayPlayerVisualTimers(rawDt, simDt);
    this.updateWeaponSwitching(input);
    this.updateShieldControls(rawDt, simDt, input);
    this.updatePlayerMovement(rawDt, simDt, input);
    this.updateThrownShield(simDt);
    this.updateGloryLockTarget();
    this.updateCombatActions(simDt, input);
    this.updateAutoTurret(simDt);
    this.updateEnemies(rawDt, simDt);
    if (this.getMode() !== "playing") {
      this.updatePortraitMood();
      return;
    }
    this.updateProjectiles(simDt);
    if (this.getMode() !== "playing") {
      this.updatePortraitMood();
      return;
    }
    this.updateHazards(simDt);
    if (this.getMode() !== "playing") {
      this.updatePortraitMood();
      return;
    }
    this.updatePickups(rawDt, simDt);
    this.updateAntiSoftlockReinforcements(simDt);
    this.cleanupDeadEnemiesAndAdvanceWave(simDt);
    this.syncPlayerMirrors();
    this.refreshHudMetadata();
    this.updatePortraitMood();
  }

  private decayPlayerVisualTimers(rawDt: number, simDt: number): void {
    const p = this.player;
    p.weaponCooldown = Math.max(0, p.weaponCooldown - simDt);
    p.weaponSwapTimer = Math.max(0, p.weaponSwapTimer - rawDt);
    p.weaponRecoil = Math.max(0, p.weaponRecoil - rawDt * 4.5);
    p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - rawDt);
    p.hitMarkerTimer = Math.max(0, p.hitMarkerTimer - rawDt);
    p.killMarkerTimer = Math.max(0, p.killMarkerTimer - rawDt);
    p.damageFlashTimer = Math.max(0, p.damageFlashTimer - rawDt);
    p.parryWindowTimer = Math.max(0, p.parryWindowTimer - rawDt);
    p.parryFlashTimer = Math.max(0, p.parryFlashTimer - rawDt);
    p.invulnTimer = Math.max(0, p.invulnTimer - rawDt);
    p.runeCooldownTimer = Math.max(0, p.runeCooldownTimer - simDt);
    p.autoTurretTimer = Math.max(0, p.autoTurretTimer - simDt);
    p.shieldCharge.cooldown = Math.max(0, p.shieldCharge.cooldown - simDt);
    p.screenShake = Math.max(0, p.screenShake - rawDt * 2.4);
    p.meleeAnimTimer = Math.max(0, p.meleeAnimTimer - rawDt);
    p.acceleratorHeat = Math.max(0, p.acceleratorHeat - simDt * 0.35);

    if (this.meleeComboResetTimer > 0) {
      this.meleeComboResetTimer = Math.max(0, this.meleeComboResetTimer - simDt);
      if (this.meleeComboResetTimer <= 0) {
        p.meleeComboStep = 0;
      }
    }

    const meleeDef = MELEE_DEFS[p.equippedMelee];
    if (p.meleeCharges < p.maxMeleeCharges) {
      p.meleeRechargeProgress += simDt / meleeDef.rechargeSec;
      while (p.meleeRechargeProgress >= 1 && p.meleeCharges < p.maxMeleeCharges) {
        p.meleeRechargeProgress -= 1;
        p.meleeCharges += 1;
      }
      if (p.meleeCharges >= p.maxMeleeCharges) {
        p.meleeRechargeProgress = 0;
      }
    } else {
      p.meleeRechargeProgress = 0;
    }

    this.syncPlayerMirrors();
  }

  private updateWeaponSwitching(input: FrameInput): void {
    const p = this.player;
    if (input.directWeaponSlot !== 0) {
      const target = getDirectSlotWeapon(input.directWeaponSlot, p.equippedWeapon);
      if (target !== p.equippedWeapon) {
        this.equipWeapon(target);
      }
      return;
    }
    if (input.variantSwitchJustPressed) {
      const variant = getWeaponVariant(p.equippedWeapon);
      if (variant !== p.equippedWeapon) {
        this.equipWeapon(variant);
      }
      return;
    }
    if (input.weaponSwapJustPressed && p.previousWeapon !== p.equippedWeapon) {
      this.equipWeapon(p.previousWeapon);
    }
  }

  private updateShieldControls(rawDt: number, simDt: number, input: FrameInput): void {
    const p = this.player;

    if (p.shieldState === "guard-broken") {
      p.guardBreakTimer = Math.max(0, p.guardBreakTimer - simDt);
      p.shieldRaiseProgress = Math.max(0, p.shieldRaiseProgress - rawDt * 8);
      if (p.guardBreakTimer <= 0) {
        p.shieldState = "ready";
        p.shieldHp = Math.max(p.shieldHp, Math.round(p.maxShieldHp * 0.4));
      }
      return;
    }

    // Block-to-Recall thrown/embedded shield
    if (input.blockJustPressed && this.thrownShield.active) {
      if (!this.thrownShield.recalling) {
        this.beginShieldRecall();
      }
      return;
    }

    // Shield Throw / Recall toggle (LB / Shift)
    if (input.shieldThrowJustPressed) {
      if (this.thrownShield.active) {
        if (!this.thrownShield.recalling) {
          this.beginShieldRecall();
        }
      } else if (p.shieldState !== "charging") {
        this.launchShieldThrow();
        return;
      }
    }

    // Block hard-cancels active Shield Charge, Weapon Swap, Weapon Recovery & Melee
    if (input.blockJustPressed && p.shieldState === "charging") {
      p.shieldCharge.active = false;
      p.shieldCharge.targetEnemyId = null;
      p.shieldState = "ready";
    }

    const shieldInHand =
      p.shieldState === "ready" || p.shieldState === "raising" || p.shieldState === "blocking";

    // Shield Charge (LT + RT / RMB + LMB)
    if (
      input.shieldChargeJustPressed &&
      shieldInHand &&
      p.shieldCharge.cooldown <= 0 &&
      p.gloryStrikeTimer <= 0
    ) {
      this.startShieldCharge();
      return;
    }

    if (shieldInHand) {
      if (input.blockJustPressed) {
        p.weaponCooldown = Math.min(p.weaponCooldown, 0.05);
        p.weaponSwapTimer = 0;
        p.meleeAnimTimer = 0;
        p.chainshotCharge = 0;
        p.shieldState = "raising";
        p.parryWindowTimer = getParryWindowSec(this.sliders.parryWindowTier);
        this.pushEvent({ kind: "shield-raise" });
      }

      if (p.shieldState === "raising") {
        p.shieldRaiseProgress = Math.min(1, p.shieldRaiseProgress + rawDt / SHIELD_RAISE_SEC);
        if (p.shieldRaiseProgress >= 1) {
          p.shieldState = input.blockHeld ? "blocking" : "ready";
        }
      } else if (p.shieldState === "blocking") {
        p.shieldRaiseProgress = 1;
        if (!input.blockHeld) {
          p.shieldState = "ready";
        }
      } else {
        p.shieldRaiseProgress = Math.max(0, p.shieldRaiseProgress - rawDt * 12);
      }
    }

    // Shield HP regeneration when not actively guarding
    const activelyGuarding = p.shieldState === "raising" || p.shieldState === "blocking";
    if (!activelyGuarding) {
      if (this.shieldRegenDelayTimer > 0) {
        this.shieldRegenDelayTimer = Math.max(0, this.shieldRegenDelayTimer - simDt);
      } else if (p.shieldHp < p.maxShieldHp) {
        p.shieldHp = Math.min(p.maxShieldHp, p.shieldHp + this.upgradeMods.shieldRegenRate * simDt);
      }
    }
  }

  private startShieldCharge(): void {
    const p = this.player;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    let bestTarget: MutableEnemy | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState === "dead" || e.hp <= 0) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.5 || dist > SHIELD_CHARGE_LOCK_RANGE) continue;
      const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
      if (dot < SHIELD_CHARGE_LOCK_COS) continue;
      const score = dist * (2 - dot);
      if (score < bestScore) {
        bestScore = score;
        bestTarget = e;
      }
    }

    let dirX = fwdX;
    let dirZ = fwdZ;
    if (bestTarget) {
      const dx = bestTarget.x - p.x;
      const dz = bestTarget.z - p.z;
      const dist = Math.hypot(dx, dz) || 1;
      dirX = dx / dist;
      dirZ = dz / dist;
    }

    p.shieldCharge.active = true;
    p.shieldCharge.timer = SHIELD_CHARGE_DURATION_SEC;
    p.shieldCharge.maxDuration = SHIELD_CHARGE_DURATION_SEC;
    p.shieldCharge.targetEnemyId = bestTarget ? bestTarget.id : null;
    p.shieldCharge.dirX = dirX;
    p.shieldCharge.dirZ = dirZ;
    p.shieldState = "charging";
    p.shieldRaiseProgress = 1;
    p.parryWindowTimer = 0;
    p.weaponSwapTimer = 0;
    p.meleeAnimTimer = 0;
    this.chargeHitEnemyIds.clear();

    this.pushEvent({
      kind: "shield-charge-start",
      origin: { x: p.x, y: p.y + 1.1, z: p.z },
    });
  }

  private finishShieldCharge(blockHeld: boolean): void {
    const p = this.player;
    p.shieldCharge.active = false;
    p.shieldCharge.timer = 0;
    p.shieldCharge.targetEnemyId = null;
    p.shieldCharge.cooldown = SHIELD_CHARGE_COOLDOWN_SEC;
    p.shieldState = blockHeld ? "blocking" : "ready";
  }

  private stepShieldCharge(simDt: number, blockHeld: boolean): void {
    const p = this.player;
    const sc = p.shieldCharge;

    if (sc.targetEnemyId !== null) {
      const target = this.enemies.find((e) => e.id === sc.targetEnemyId && e.aiState !== "dead");
      if (target) {
        const dx = target.x - p.x;
        const dz = target.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.2) {
          sc.dirX = dx / dist;
          sc.dirZ = dz / dist;
        }
      }
    }

    const totalDist = SHIELD_CHARGE_SPEED * simDt;
    const substeps = Math.max(1, Math.ceil(totalDist / 0.45));
    const subDt = simDt / substeps;

    p.vx = sc.dirX * SHIELD_CHARGE_SPEED;
    p.vz = sc.dirZ * SHIELD_CHARGE_SPEED;
    p.moveSpeedNorm = 1;

    for (let s = 0; s < substeps; s += 1) {
      const nextX = p.x + sc.dirX * SHIELD_CHARGE_SPEED * subDt;
      const nextZ = p.z + sc.dirZ * SHIELD_CHARGE_SPEED * subDt;

      // Breachable Iron Siege Gate smash (Zone 1 -> Zone 2 Courtyard)!
      if (
        this.zoneGate1Breachable &&
        !this.zoneGate1Open &&
        nextZ <= ZONE_GATE_1_Z + PLAYER_RADIUS + 0.6 &&
        Math.abs(nextX) <= ZONE_1_HALF_W
      ) {
        const breachPos: Vec3 = { x: 0, y: 1.5, z: ZONE_GATE_1_Z };
        this.breachGate1();
        this.pushEvent({ kind: "shield-charge-impact", position: breachPos, brokeBarricade: true });
        resolveCircleArenaAndObstacles(
          nextX,
          Math.min(nextZ, ZONE_GATE_1_Z - 1.2),
          p.y,
          PLAYER_RADIUS,
          p,
          this.brokenObstacleSet,
          this.getZoneGates(),
        );
        if (p.grounded) {
          p.y = getSupportFloorY(p.x, p.z, p.y, PLAYER_RADIUS, this.brokenObstacleSet);
        }
        this.finishShieldCharge(blockHeld);
        return;
      }

      // Destructible barricade shatter!
      const barricade = findDestructibleBarricadeHit(
        nextX,
        nextZ,
        PLAYER_RADIUS + 0.35,
        this.brokenObstacleSet,
      );
      if (barricade) {
        this.brokenObstacleSet.add(barricade.id);
        this.brokenObstacleList.push(barricade.id);
        const pos: Vec3 = {
          x: barricade.x,
          y: (barricade.baseY ?? 0) + barricade.height * 0.5,
          z: barricade.z,
        };
        this.pushEvent({ kind: "barricade-shatter", obstacleId: barricade.id, position: pos });
        this.pushEvent({ kind: "shield-charge-impact", position: pos, brokeBarricade: true });
        if (barricade.cacheReward === "ruby") {
          this.spawnPickup("ruby", barricade.x, barricade.z, 1);
        } else if (barricade.cacheReward === "life-sigil") {
          this.spawnPickup("life-sigil", barricade.x, barricade.z, 1);
        } else if (barricade.cacheReward === "gold") {
          this.spawnPickup("gold", barricade.x, barricade.z, 50);
        }
        p.x = nextX;
        p.z = nextZ;
        p.screenShake = Math.max(p.screenShake, 0.38);
        this.applyShieldChargeImpactAoe(barricade.x, barricade.z, null);
        this.finishShieldCharge(blockHeld);
        return;
      }

      const prevX = p.x;
      const prevZ = p.z;
      resolveCircleArenaAndObstacles(
        nextX,
        nextZ,
        p.y,
        PLAYER_RADIUS,
        p,
        this.brokenObstacleSet,
        this.getZoneGates(),
      );
      if (p.grounded) {
        p.y = getSupportFloorY(p.x, p.z, p.y, PLAYER_RADIUS, this.brokenObstacleSet);
      }

      // Enemy collision along bull-rush
      for (let i = 0; i < this.enemies.length; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy || enemy.aiState === "dead" || this.chargeHitEnemyIds.has(enemy.id)) {
          continue;
        }
        const distXZ = Math.hypot(enemy.x - p.x, enemy.z - p.z);
        if (distXZ <= PLAYER_RADIUS + enemy.radius + 0.4) {
          this.chargeHitEnemyIds.add(enemy.id);
          if (enemy.tier === "fodder") {
            // Instant-obliterate fodder in path & keep rushing!
            const lethal = enemy.maxHp + enemy.metalArmor + enemy.energyShield + 120;
            this.triggerPincushionIfNeeded(enemy);
            this.applyDamageToEnemy(enemy, {
              rawDamage: lethal,
              sourceKind: "shield-charge",
              armorHeatGain: 0.4,
              plasmaMultiplier: 0,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
          } else {
            // Heavy / Boss slam + 4.5m AoE stagger
            this.triggerPincushionIfNeeded(enemy);
            const res = this.applyDamageToEnemy(enemy, {
              rawDamage: 110,
              sourceKind: "shield-charge",
              armorHeatGain: 0.45,
              plasmaMultiplier: 0,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
            if (!res.killed && enemy.aiState !== "embedded" && enemy.aiState !== "dazed") {
              enemy.aiState = "staggered";
              enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.8);
              enemy.stateTimer = enemy.staggerTimer;
            }
            this.addEnemyStagger(enemy, 75);
            this.applyShieldChargeImpactAoe(enemy.x, enemy.z, enemy.id);
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.05);
            p.screenShake = Math.max(p.screenShake, 0.36);
            this.pushEvent({
              kind: "shield-charge-impact",
              position: { x: enemy.x, y: enemy.y + enemy.height * 0.5, z: enemy.z },
              brokeBarricade: false,
            });
            this.finishShieldCharge(blockHeld);
            return;
          }
        }
      }

      // Stop if slammed straight into an indestructible pillar/wall
      const moved = Math.hypot(p.x - prevX, p.z - prevZ);
      if (moved < SHIELD_CHARGE_SPEED * subDt * 0.2) {
        this.finishShieldCharge(blockHeld);
        return;
      }
    }

    sc.timer -= simDt;
    if (sc.timer <= 0) {
      this.finishShieldCharge(blockHeld);
    }
  }

  private applyShieldChargeImpactAoe(cx: number, cz: number, excludeEnemyId: number | null): void {
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState === "dead" || e.id === excludeEnemyId) continue;
      const dist = Math.hypot(e.x - cx, e.z - cz);
      if (dist <= SHIELD_CHARGE_AOE_RADIUS + e.radius) {
        const res = this.applyDamageToEnemy(e, {
          rawDamage: 45,
          sourceKind: "shield-charge",
          armorHeatGain: 0.2,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        });
        if (!res.killed && e.aiState !== "embedded" && e.aiState !== "dazed") {
          e.aiState = "staggered";
          e.staggerTimer = Math.max(e.staggerTimer, 1.4);
          e.stateTimer = e.staggerTimer;
        }
      }
    }
  }

  private launchShieldThrow(): void {
    const p = this.player;
    const dir = lookDirection(p.yaw, p.pitch);
    const origin: Vec3 = {
      x: p.x + dir.x * 0.7,
      y: p.y + PLAYER_EYE_HEIGHT - 0.15 + dir.y * 0.7,
      z: p.z + dir.z * 0.7,
    };

    this.thrownShield.active = true;
    this.thrownShield.x = origin.x;
    this.thrownShield.y = origin.y;
    this.thrownShield.z = origin.z;
    this.thrownShield.vx = dir.x * SHIELD_THROW_SPEED;
    this.thrownShield.vy = dir.y * SHIELD_THROW_SPEED;
    this.thrownShield.vz = dir.z * SHIELD_THROW_SPEED;
    this.thrownShield.spinAngle = 0;
    this.thrownShield.embeddedEnemyId = null;
    this.thrownShield.embedTimer = 0;
    this.thrownShield.recalling = false;
    this.thrownShield.traveledDist = 0;
    this.thrownHitEnemyIds.clear();

    p.shieldState = "thrown";
    p.shieldRaiseProgress = 0;
    p.parryWindowTimer = 0;

    this.pushEvent({ kind: "shield-throw", origin });
  }

  private beginShieldRecall(): void {
    if (this.thrownShield.embeddedEnemyId !== null) {
      const embedded = this.enemies.find((e) => e.id === this.thrownShield.embeddedEnemyId);
      if (embedded && embedded.aiState === "embedded") {
        embedded.aiState = "advance";
        embedded.staggerTimer = 0;
        embedded.stateTimer = 0.4;
      }
    }
    this.thrownShield.embeddedEnemyId = null;
    this.thrownShield.embedTimer = 0;
    this.thrownShield.recalling = true;
    this.player.shieldState = "recalling";
  }

  private updateThrownShield(simDt: number): void {
    const ts = this.thrownShield;
    if (!ts.active) {
      return;
    }

    ts.spinAngle += simDt * 24;

    if (ts.embeddedEnemyId !== null) {
      const host = this.enemies.find((e) => e.id === ts.embeddedEnemyId && e.aiState !== "dead");
      if (!host) {
        this.beginShieldRecall();
        return;
      }

      const embedDist = host.radius + SHIELD_EMBED_CHEST_PAD;
      ts.x = host.x + Math.sin(host.yaw) * embedDist;
      ts.y = host.y + host.height * 0.55;
      ts.z = host.z + Math.cos(host.yaw) * embedDist;
      ts.vx = 0;
      ts.vy = 0;
      ts.vz = 0;
      ts.embedTimer = Math.max(0, ts.embedTimer - simDt);

      host.aiState = "embedded";
      host.staggerTimer = ts.embedTimer;
      host.stateTimer = ts.embedTimer;

      let killedByGrind = false;
      host.embedDamageAccum += SHIELD_EMBED_DPS * simDt;
      if (host.embedDamageAccum >= 3) {
        const chunk = Math.floor(host.embedDamageAccum);
        host.embedDamageAccum -= chunk;
        killedByGrind = this.applyDamageToEnemy(host, {
          rawDamage: chunk,
          sourceKind: "shield-throw",
          armorHeatGain: 0.05,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        }).killed;
      }

      if (ts.embedTimer <= 0 || killedByGrind) {
        this.beginShieldRecall();
      }
      return;
    }

    if (ts.recalling) {
      const targetX = this.player.x;
      const targetY = this.player.y + PLAYER_EYE_HEIGHT - 0.2;
      const targetZ = this.player.z;
      const dx = targetX - ts.x;
      const dy = targetY - ts.y;
      const dz = targetZ - ts.z;
      const dist = Math.hypot(dx, dy, dz);
      const stepDist = SHIELD_RECALL_SPEED * simDt;

      if (dist <= stepDist + 0.9) {
        ts.active = false;
        ts.recalling = false;
        ts.embeddedEnemyId = null;
        ts.embedTimer = 0;
        ts.vx = 0;
        ts.vy = 0;
        ts.vz = 0;
        this.player.shieldState = "ready";
        this.pushEvent({ kind: "shield-catch" });
      } else {
        const inv = SHIELD_RECALL_SPEED / dist;
        ts.vx = dx * inv;
        ts.vy = dy * inv;
        ts.vz = dz * inv;
        ts.x += ts.vx * simDt;
        ts.y += ts.vy * simDt;
        ts.z += ts.vz * simDt;
      }
      return;
    }

    // Outbound flight — substepped so 38 m/s shield never tunnels
    const totalMove = SHIELD_THROW_SPEED * simDt;
    const substeps = Math.max(1, Math.ceil(totalMove / 0.45));
    const subDt = simDt / substeps;
    const subDist = totalMove / substeps;

    for (let s = 0; s < substeps; s += 1) {
      ts.x += ts.vx * subDt;
      ts.y += ts.vy * subDt;
      ts.z += ts.vz * subDt;
      ts.traveledDist += subDist;

      if (
        this.zoneGate1Breachable &&
        !this.zoneGate1Open &&
        ts.z <= ZONE_GATE_1_Z + 0.5 &&
        Math.abs(ts.x) <= ZONE_1_HALF_W
      ) {
        this.breachGate1();
        this.beginShieldRecall();
        return;
      }

      const minZ = !this.zoneGate1Open
        ? ZONE_GATE_1_Z + 0.35
        : !this.zoneGate2Open
          ? ZONE_GATE_2_Z + 0.35
          : ZONE_3_MIN_Z + 0.35;
      const maxZ = ZONE_1_MAX_Z - 0.35;
      const halfW = getZoneHalfWidthAtZ(ts.z) - 0.35;
      const floorY = getBaseFloorY(ts.z);
      if (
        Math.abs(ts.x) >= halfW ||
        ts.z <= minZ ||
        ts.z >= maxZ ||
        ts.y <= floorY + 0.12 ||
        pointHitsObstacle(ts.x, ts.y, ts.z, 0.35, this.brokenObstacleSet)
      ) {
        this.beginShieldRecall();
        return;
      }

      for (let i = 0; i < this.enemies.length; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy || enemy.aiState === "dead" || this.thrownHitEnemyIds.has(enemy.id)) {
          continue;
        }
        const distXZ = Math.hypot(ts.x - enemy.x, ts.z - enemy.z);
        if (
          distXZ <= enemy.radius + 0.55 &&
          ts.y >= enemy.y - 0.3 &&
          ts.y <= enemy.y + enemy.height + 0.35
        ) {
          this.thrownHitEnemyIds.add(enemy.id);
          this.triggerPincushionIfNeeded(enemy);

          const def = ENEMY_ARCHETYPES[enemy.kind];
          if (def.canEmbedShieldSec <= 0) {
            // Cleave through fodder and keep flying!
            this.applyDamageToEnemy(enemy, {
              rawDamage: SHIELD_THROW_FODDER_DAMAGE,
              sourceKind: "shield-throw",
              armorHeatGain: 0.25,
              plasmaMultiplier: 0,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
          } else {
            // Embed spinning into Heavy / Super-Heavy / Boss!
            const res = this.applyDamageToEnemy(enemy, {
              rawDamage: SHIELD_THROW_HEAVY_IMPACT_DAMAGE,
              sourceKind: "shield-throw",
              armorHeatGain: 0.25,
              plasmaMultiplier: 0,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
            if (!res.killed && !res.blockedByMorale) {
              const embedSec = def.canEmbedShieldSec;
              const embedDist = enemy.radius + SHIELD_EMBED_CHEST_PAD;
              const embedX = enemy.x + Math.sin(enemy.yaw) * embedDist;
              const embedY = enemy.y + enemy.height * 0.55;
              const embedZ = enemy.z + Math.cos(enemy.yaw) * embedDist;
              ts.embeddedEnemyId = enemy.id;
              ts.embedTimer = embedSec;
              ts.x = embedX;
              ts.y = embedY;
              ts.z = embedZ;
              ts.vx = 0;
              ts.vy = 0;
              ts.vz = 0;
              this.player.shieldState = "embedded";
              enemy.aiState = "embedded";
              enemy.staggerTimer = embedSec;
              enemy.stateTimer = embedSec;
              enemy.embedDamageAccum = 0;
              this.pushEvent({
                kind: "shield-embed",
                position: { x: embedX, y: embedY, z: embedZ },
              });
              return;
            }
          }
        }
      }

      if (ts.traveledDist >= SHIELD_THROW_MAX_DIST) {
        this.beginShieldRecall();
        return;
      }
    }
  }

  private updatePlayerMovement(rawDt: number, simDt: number, input: FrameInput): void {
    const p = this.player;

    // Active Glory Strike first-person lunge
    if (p.gloryStrikeTimer > 0) {
      p.gloryStrikeTimer = Math.max(0, p.gloryStrikeTimer - rawDt);
      if (p.gloryStrikeTargetId !== null) {
        const target = this.enemies.find((e) => e.id === p.gloryStrikeTargetId);
        if (target) {
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          const dist = Math.hypot(dx, dz);
          const stopDist = PLAYER_RADIUS + target.radius + 0.7;
          if (dist > stopDist) {
            const stepDist = Math.min(dist - stopDist, 18 * rawDt);
            resolveCircleArenaAndObstacles(
              p.x + (dx / dist) * stepDist,
              p.z + (dz / dist) * stepDist,
              p.y,
              PLAYER_RADIUS,
              p,
              this.brokenObstacleSet,
              this.getZoneGates(),
            );
            if (p.grounded) {
              p.y = getSupportFloorY(p.x, p.z, p.y, PLAYER_RADIUS, this.brokenObstacleSet);
            }
          }
        }
      }
      if (p.gloryStrikeTimer <= 0) {
        p.gloryStrikeTargetId = null;
      }
      return;
    }

    // Active Shield Charge bull-rush
    if (p.shieldCharge.active) {
      this.stepShieldCharge(simDt, input.blockHeld);
      return;
    }

    const rawMoveX = clamp(finiteOrZero(input.moveX), -1, 1);
    const rawMoveY = clamp(finiteOrZero(input.moveY), -1, 1);

    let fwdInput = -rawMoveY;
    let rightInput = rawMoveX;
    const inputMag = Math.hypot(fwdInput, rightInput);
    if (inputMag > 1) {
      fwdInput /= inputMag;
      rightInput /= inputMag;
    }

    const isBlocking = p.shieldState === "raising" || p.shieldState === "blocking";
    p.sprinting = rawMoveY < -0.5 && !isBlocking;

    const targetSpeed = isBlocking ? WALK_SPEED * 0.65 : p.sprinting ? SPRINT_SPEED : WALK_SPEED;

    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);

    const moveWorldX = fwdX * fwdInput + rightX * rightInput;
    const moveWorldZ = fwdZ * fwdInput + rightZ * rightInput;
    const targetVx = moveWorldX * targetSpeed;
    const targetVz = moveWorldZ * targetSpeed;

    const accel = p.grounded ? 28 : 10;
    const blend = Math.min(1, accel * simDt);
    p.vx += (targetVx - p.vx) * blend;
    p.vz += (targetVz - p.vz) * blend;

    // Smooth Auto-Sprint FOV kick (72° -> 76°)
    const targetFov = p.sprinting ? SPRINT_FOV_RAD : BASE_FOV_RAD;
    p.cameraFovRad += (targetFov - p.cameraFovRad) * Math.min(1, 10 * rawDt);

    // Single heavy jump (zero double-jump / air-dash)
    if (input.jumpJustPressed && p.grounded) {
      p.vy = JUMP_VELOCITY;
      p.grounded = false;
      this.pushEvent({ kind: "player-jump" });
    }

    // Automatic ledge mantle (<= 1.8m) onto step-ledges & 2.75m battlements
    if (inputMag > 0.25) {
      const mantleObs = findMantleTarget(
        p.x,
        p.y,
        p.z,
        moveWorldX,
        moveWorldZ,
        PLAYER_RADIUS,
        this.brokenObstacleSet,
      );
      if (mantleObs && (!p.grounded || mantleObs.kind === "ledge" || input.jumpJustPressed)) {
        const targetX = clamp(
          p.x + moveWorldX * 0.6,
          mantleObs.x - mantleObs.halfW + 0.25,
          mantleObs.x + mantleObs.halfW - 0.25,
        );
        const targetZ = clamp(
          p.z + moveWorldZ * 0.6,
          mantleObs.z - mantleObs.halfD + 0.25,
          mantleObs.z + mantleObs.halfD - 0.25,
        );
        p.x = targetX;
        p.z = targetZ;
        p.y = (mantleObs.baseY ?? 0) + mantleObs.height;
        p.vy = 0;
        p.grounded = true;
        this.pushEvent({
          kind: "player-mantle",
          position: { x: p.x, y: p.y, z: p.z },
        });
      }
    }

    // Horizontal motion + obstacle/perimeter collision
    const nextX = p.x + p.vx * simDt;
    const nextZ = p.z + p.vz * simDt;
    resolveCircleArenaAndObstacles(
      nextX,
      nextZ,
      p.y,
      PLAYER_RADIUS,
      p,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );

    // Walkable battlement / ledge / stepped-ramp support floor & vertical gravity
    const prevY = p.y;
    const prevVy = p.vy;
    const supportAtCurrent = getSupportFloorY(
      p.x,
      p.z,
      prevY,
      PLAYER_RADIUS,
      this.brokenObstacleSet,
    );

    if (p.grounded) {
      if (p.y > supportAtCurrent + RAMP_SNAP_TOLERANCE) {
        p.grounded = false;
      } else {
        p.y = supportAtCurrent;
        p.vy = 0;
      }
    }

    if (!p.grounded) {
      p.vy += GRAVITY * simDt;
      p.y += p.vy * simDt;
      const supportFloor = getSupportFloorY(
        p.x,
        p.z,
        Math.max(p.y, prevY),
        PLAYER_RADIUS,
        this.brokenObstacleSet,
      );
      if (p.vy <= 0 && p.y <= supportFloor) {
        const impactSpeed = Math.max(Math.abs(prevVy), Math.abs(p.vy));
        p.y = supportFloor;
        p.vy = 0;
        p.grounded = true;
        const heavy = impactSpeed >= HEAVY_LANDING_VY;
        this.pushEvent({
          kind: "player-land",
          heavy,
          position: { x: p.x, y: p.y, z: p.z },
        });
        if (heavy) {
          p.screenShake = Math.max(p.screenShake, 0.35);
          this.applyHeavyLandingShockwave();
        }
      }
    }

    // Soft solid separation against live enemies
    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || enemy.aiState === "dead") continue;
      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const minDist = PLAYER_RADIUS + enemy.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        resolveCircleArenaAndObstacles(
          p.x + (dx / dist) * push,
          p.z + (dz / dist) * push,
          p.y,
          PLAYER_RADIUS,
          p,
          this.brokenObstacleSet,
          this.getZoneGates(),
        );
        if (p.grounded) {
          p.y = getSupportFloorY(p.x, p.z, p.y, PLAYER_RADIUS, this.brokenObstacleSet);
        }
      }
    }

    // Grounded stride bob & footsteps
    const horizSpeed = Math.hypot(p.vx, p.vz);
    p.moveSpeedNorm = clamp(horizSpeed / SPRINT_SPEED, 0, 1);
    if (p.grounded && horizSpeed > 1.2) {
      const prevStep = Math.floor(p.stridePhase / Math.PI);
      p.stridePhase += simDt * (p.sprinting ? 9.5 : 6.8);
      const nextStep = Math.floor(p.stridePhase / Math.PI);
      if (nextStep > prevStep) {
        this.pushEvent({ kind: "player-footstep", sprinting: p.sprinting });
      }
    }
  }

  private applyHeavyLandingShockwave(): void {
    const p = this.player;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || enemy.aiState === "dead") continue;
      const dist = Math.hypot(enemy.x - p.x, enemy.z - p.z);
      if (dist <= HEAVY_LANDING_RADIUS + enemy.radius) {
        if (enemy.tier === "fodder") {
          enemy.aiState = "staggered";
          enemy.staggerTimer = Math.max(enemy.staggerTimer, HEAVY_LANDING_STAGGER_SEC);
          enemy.stateTimer = enemy.staggerTimer;
          this.applyDamageToEnemy(enemy, {
            rawDamage: 18,
            sourceKind: "melee-gauntlet",
            armorHeatGain: 0,
            plasmaMultiplier: 0,
            demonDamageScale: this.sliders.damageToDemonsScale,
            upgradeMods: this.upgradeMods,
          });
        } else {
          this.applyDamageToEnemy(enemy, {
            rawDamage: 12,
            sourceKind: "melee-gauntlet",
            armorHeatGain: 0,
            plasmaMultiplier: 0,
            demonDamageScale: this.sliders.damageToDemonsScale,
            upgradeMods: this.upgradeMods,
          });
        }
      }
    }
  }

  private updateGloryLockTarget(): void {
    const p = this.player;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    let bestId: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState !== "dazed" || e.hp <= 0) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GLORY_STRIKE_RANGE + e.radius) continue;
      const dot = dist > 1e-4 ? (dx / dist) * fwdX + (dz / dist) * fwdZ : 1;
      if (dot < GLORY_STRIKE_CONE_COS && dist > e.radius + 1.5) continue;
      if (dist < bestDist) {
        bestDist = dist;
        bestId = e.id;
      }
    }

    p.gloryLockTargetId = bestId;
  }

  private executeGloryStrike(target: MutableEnemy): boolean {
    if (target.aiState !== "dazed" || target.hp <= 0) {
      return false;
    }
    const p = this.player;
    if (p.shieldState === "raising" || p.shieldState === "blocking") {
      p.shieldState = "ready";
      p.shieldRaiseProgress = 0;
    }
    p.parryWindowTimer = 0;
    p.gloryStrikeTimer = GLORY_STRIKE_DURATION_SEC;
    p.gloryStrikeTargetId = target.id;
    p.gloryLockTargetId = null;
    p.invulnTimer = Math.max(p.invulnTimer, GLORY_STRIKE_INVULN_SEC);
    p.screenShake = Math.max(p.screenShake, 0.34);
    this.hitstopTimer = Math.max(this.hitstopTimer, GLORY_STRIKE_HITSTOP_SEC);
    this.gloryStrikesCount += 1;
    this.score += GLORY_STRIKE_SCORE_BONUS;

    const pos: Vec3 = { x: target.x, y: target.y + target.height * 0.55, z: target.z };
    this.pushEvent({ kind: "glory-strike", position: pos, enemyKind: target.kind });

    // Execute non-bosses instantly; chunk bosses (or execute if <= 25% HP)
    const isBossSurvivable =
      (target.tier === "boss" || target.tier === "titan") && target.hp > target.maxHp * 0.25;
    const rawDamage = isBossSurvivable
      ? 380
      : target.hp + target.metalArmor + target.energyShield + 100;

    if (isBossSurvivable) {
      target.dazeTimer = 0;
      target.aiState = "staggered";
      target.staggerTimer = 0.8;
      target.stateTimer = 0.8;
    }

    this.applyDamageToEnemy(
      target,
      {
        rawDamage,
        sourceKind: getMeleeSourceKind(p.equippedMelee),
        armorHeatGain: 0,
        plasmaMultiplier: 0,
        demonDamageScale: 1,
        upgradeMods: this.upgradeMods,
      },
      { isGloryStrike: true },
    );

    // Guaranteed Glory Strike burst drops
    this.spawnPickup("health", target.x - 0.4, target.z, 25);
    this.spawnPickup("universal-ammo", target.x + 0.4, target.z, 35);
    return true;
  }

  private updateCombatActions(simDt: number, input: FrameInput): void {
    const p = this.player;
    if (p.gloryStrikeTimer > 0 || p.shieldCharge.active) {
      return;
    }

    // Priority 1: First-Person Glory Strike on Dazed foe in range (RB / F)
    if (input.meleeJustPressed && p.gloryLockTargetId !== null) {
      const target = this.enemies.find((e) => e.id === p.gloryLockTargetId);
      if (target && this.executeGloryStrike(target)) {
        return;
      }
    }

    // Priority 2: Charge-Based Heavy Melee (Gauntlet / Flail / Dreadmace)
    if (input.meleeJustPressed && p.meleeCharges > 0 && p.meleeAnimTimer <= 0.05) {
      this.performMeleeSwing();
      return;
    }

    // Priority 3: Equipped Firearm (RT / LMB)
    const isBlocking = p.shieldState === "raising" || p.shieldState === "blocking";
    if (isBlocking || p.weaponSwapTimer > 0 || p.weaponCooldown > 0) {
      if (isBlocking) {
        p.chainshotCharge = 0;
      }
      return;
    }

    if (p.equippedWeapon === "chainshot") {
      this.updateChainshotTrigger(simDt, input);
      return;
    }

    if (input.fireJustPressed || input.fireHeld) {
      this.fireEquippedWeapon(false, input.fireJustPressed);
    }
  }

  private updateChainshotTrigger(simDt: number, input: FrameInput): void {
    const p = this.player;
    if (p.chainshotParryCharged && (input.fireJustPressed || input.fireHeld)) {
      this.fireEquippedWeapon(true, true);
      return;
    }
    if (input.fireHeld) {
      p.chainshotCharge = clamp(p.chainshotCharge + simDt * 1.15, 0, 1);
      if (p.chainshotCharge >= 1) {
        this.fireEquippedWeapon(true, true);
      }
    } else if (p.chainshotCharge > 0) {
      this.fireEquippedWeapon(p.chainshotCharge >= 0.85, true);
    } else if (input.fireJustPressed) {
      this.fireEquippedWeapon(false, true);
    }
  }

  private fireEquippedWeapon(charged: boolean, emitDryOnEmpty: boolean): void {
    const p = this.player;
    const weaponId = p.equippedWeapon;
    const def = WEAPON_DEFS[weaponId];

    // Eldritch Blessing free max-charge on Chainshot after Green Parry
    const freeParryShot = weaponId === "chainshot" && p.chainshotParryCharged;
    if (!freeParryShot) {
      const nextAmmo = consumeWeaponAmmo(p.ammo, weaponId);
      if (!nextAmmo) {
        if (emitDryOnEmpty) {
          p.weaponCooldown = 0.25;
          p.chainshotCharge = 0;
          this.syncPlayerMirrors();
          this.pushEvent({ kind: "weapon-dry", weaponId });
        }
        return;
      }
      Object.assign(p.ammo, nextAmmo);
    } else {
      p.chainshotParryCharged = false;
    }

    const effectiveCharged = charged || freeParryShot;
    p.chainshotCharge = 0;

    let cooldown = def.cooldownSec;
    if (weaponId === "accelerator") {
      p.acceleratorHeat = clamp(p.acceleratorHeat + 0.12, 0, 1);
      cooldown = def.cooldownSec / (1 + p.acceleratorHeat * 0.45);
    }

    p.weaponCooldown = cooldown;
    p.weaponRecoil = 1.0;
    p.muzzleFlashTimer = 0.08;
    p.screenShake = Math.max(
      p.screenShake,
      weaponId === "bfc" ? 0.42 : weaponId === "super-shotgun" ? 0.28 : 0.16,
    );
    this.syncPlayerMirrors();

    const origin: Vec3 = {
      x: p.x,
      y: p.y + PLAYER_EYE_HEIGHT - 0.1,
      z: p.z,
    };
    const centerDir = lookDirection(p.yaw, p.pitch);

    // Shooting the cracked Iron Siege Gate at close/medium range shatters it cleanly
    if (
      this.zoneGate1Breachable &&
      !this.zoneGate1Open &&
      p.z >= ZONE_GATE_1_Z &&
      p.z - ZONE_GATE_1_Z <= ZONE_GATE_1_FIRE_BREACH_RANGE &&
      centerDir.z < -0.25
    ) {
      this.breachGate1();
    }

    if (def.isProjectile) {
      const projKind: ProjectileKind = weaponId === "bfc" ? "bfc-bolt" : "chainshot-ball";
      const speed = weaponId === "bfc" ? 26 : effectiveCharged ? 42 : 32;
      const dmg =
        weaponId === "chainshot"
          ? Math.round(def.damagePerHit * (effectiveCharged ? 1.5 : 0.85))
          : def.damagePerHit;
      this.spawnProjectileInternal(
        projKind,
        origin.x + centerDir.x * 0.8,
        origin.y + centerDir.y * 0.8,
        origin.z + centerDir.z * 0.8,
        centerDir.x * speed,
        centerDir.y * speed,
        centerDir.z * speed,
        null,
        dmg,
        true,
        effectiveCharged,
      );
      this.pushEvent({
        kind: "weapon-fire",
        weaponId,
        origin,
        target: {
          x: origin.x + centerDir.x * def.range,
          y: origin.y + centerDir.y * def.range,
          z: origin.z + centerDir.z * def.range,
        },
        hit: false,
        headshot: false,
        charged: effectiveCharged,
      });
      return;
    }

    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);
    const upX = Math.sin(p.yaw) * Math.sin(p.pitch);
    const upY = Math.cos(p.pitch);
    const upZ = Math.cos(p.yaw) * Math.sin(p.pitch);

    this.pelletHits.clear();
    let anyHit = false;
    let anyHeadshot = false;
    let bestTargetDist = def.range;
    let bestTarget: Vec3 = {
      x: origin.x + centerDir.x * def.range,
      y: origin.y + centerDir.y * def.range,
      z: origin.z + centerDir.z * def.range,
    };

    for (let i = 0; i < def.pellets; i += 1) {
      const pattern = PELLET_OFFSETS[i % PELLET_OFFSETS.length] ?? [0, 0];
      const jitterX = def.pellets > 1 ? (this.nextRandom() - 0.5) * 0.18 : 0;
      const jitterY = def.pellets > 1 ? (this.nextRandom() - 0.5) * 0.18 : 0;
      const spreadX = (pattern[0] + jitterX) * def.spreadRad;
      const spreadY = (pattern[1] + jitterY) * def.spreadRad;

      let dx = centerDir.x + rightX * spreadX + upX * spreadY;
      let dy = centerDir.y + upY * spreadY;
      let dz = centerDir.z + rightZ * spreadX + upZ * spreadY;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;

      this.tmpRayDir.x = dx;
      this.tmpRayDir.y = dy;
      this.tmpRayDir.z = dz;

      const wallDist = raycastObstacleDistance(
        origin,
        this.tmpRayDir,
        def.range,
        this.brokenObstacleSet,
      );

      if (i === 0 && !anyHit) {
        bestTargetDist = wallDist;
        bestTarget = {
          x: origin.x + dx * wallDist,
          y: origin.y + dy * wallDist,
          z: origin.z + dz * wallDist,
        };
      }

      let closestEnemy: MutableEnemy | null = null;
      let closestT = wallDist;
      let closestHeadshot = false;
      for (let eIdx = 0; eIdx < this.enemies.length; eIdx += 1) {
        const enemy = this.enemies[eIdx];
        if (!enemy || enemy.aiState === "dead") continue;
        const hit = raycastEnemyCylinder(origin, this.tmpRayDir, enemy, closestT);
        if (hit !== null && hit.dist < closestT) {
          closestT = hit.dist;
          closestEnemy = enemy;
          closestHeadshot = hit.headshot;
        }
      }

      if (closestEnemy) {
        anyHit = true;
        if (closestHeadshot) {
          anyHeadshot = true;
        }
        const prev = this.pelletHits.get(closestEnemy.id);
        if (prev) {
          prev.count += 1;
          prev.headshot = prev.headshot || closestHeadshot;
        } else {
          this.pelletHits.set(closestEnemy.id, { count: 1, headshot: closestHeadshot });
        }
        if (closestT < bestTargetDist) {
          bestTargetDist = closestT;
          bestTarget = {
            x: origin.x + dx * closestT,
            y: origin.y + dy * closestT,
            z: origin.z + dz * closestT,
          };
        }
      }
    }

    const isPlasma = def.weaponClass === "plasma";
    const isShotgun = def.weaponClass === "shotgun";
    const impalerBoost = weaponId === "impaler" && p.impalerEmpowered ? 1.3 : 1;
    if (weaponId === "impaler" && p.impalerEmpowered && anyHit) {
      p.impalerEmpowered = false;
    }

    for (const [enemyId, accum] of this.pelletHits) {
      const enemy = this.enemies.find((e) => e.id === enemyId && e.aiState !== "dead");
      if (!enemy) continue;
      const dist = Math.hypot(enemy.x - p.x, enemy.z - p.z);
      const closeBurnKill = isShotgun && dist <= SHOTGUN_CLOSE_BURN_RANGE;
      const heatAmp = weaponId === "accelerator" ? 1 + p.acceleratorHeat * 0.25 : 1;
      const headMult = accum.headshot ? def.headshotMultiplier : 1;
      const totalRaw = accum.count * def.damagePerHit * headMult * heatAmp * impalerBoost;

      this.applyDamageToEnemy(
        enemy,
        {
          rawDamage: totalRaw,
          sourceKind: isPlasma ? "plasma" : "ballistic",
          armorHeatGain: accum.count * def.armorHeatFactor,
          plasmaMultiplier: def.plasmaFactor,
          applyShock: weaponId === "cycler",
          addEmbeddedSpike: weaponId === "shredder",
          applyBurnSec: isShotgun ? SHOTGUN_BURN_SEC : undefined,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        },
        { burningKill: closeBurnKill || enemy.burningTimer > 0 },
      );

      // Impaler headshot refills +1 melee charge
      if (weaponId === "impaler" && accum.headshot) {
        p.meleeCharges = Math.min(p.maxMeleeCharges, p.meleeCharges + 1);
      }

      // Blast Furnace upgrade AoE on close shotgun hits
      if (isShotgun && this.upgradeMods.shotgunBlastAoe && closeBurnKill) {
        for (let j = 0; j < this.enemies.length; j += 1) {
          const other = this.enemies[j];
          if (!other || other.id === enemy.id || other.aiState === "dead") continue;
          if (Math.hypot(other.x - enemy.x, other.z - enemy.z) <= 3.2 + other.radius) {
            this.applyDamageToEnemy(other, {
              rawDamage: 28,
              sourceKind: "ballistic",
              armorHeatGain: 0.2,
              plasmaMultiplier: 0,
              applyBurnSec: SHOTGUN_BURN_SEC,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
          }
        }
      }
    }

    this.pushEvent({
      kind: "weapon-fire",
      weaponId,
      origin,
      target: bestTarget,
      hit: anyHit,
      headshot: anyHeadshot,
      charged: effectiveCharged,
    });
  }

  private performMeleeSwing(): void {
    const p = this.player;
    const meleeId = p.equippedMelee;
    const def = MELEE_DEFS[meleeId];

    if (p.shieldState === "raising" || p.shieldState === "blocking") {
      p.shieldState = "ready";
      p.shieldRaiseProgress = 0;
    }
    p.parryWindowTimer = 0;

    p.meleeCharges -= 1;
    const maxCombo = Math.min(4, Math.max(1, p.maxMeleeCharges, def.comboDamages.length));
    const nextStepRaw = p.meleeComboStep >= maxCombo ? 1 : p.meleeComboStep + 1;
    const nextStep = clamp(nextStepRaw, 1, 4) as 1 | 2 | 3 | 4;
    p.meleeComboStep = nextStep;
    p.meleeAnimTimer = def.animSec;
    p.meleeAnimDuration = def.animSec;
    this.meleeComboResetTimer = MELEE_COMBO_RESET_SEC;

    const damageIdx = Math.min(nextStep - 1, def.comboDamages.length - 1);
    const damage = def.comboDamages[damageIdx] ?? 34;
    const hitstopIdx = Math.min(nextStep - 1, def.hitstopSec.length - 1);
    const hitstop = def.hitstopSec[hitstopIdx] ?? 0.04;
    const isFinisher = nextStep >= maxCombo || meleeId === "dreadmace";

    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    // Heavy Melee against the cracked Iron Siege Gate shatters it cleanly
    if (
      this.zoneGate1Breachable &&
      !this.zoneGate1Open &&
      p.z >= ZONE_GATE_1_Z - 1 &&
      p.z - ZONE_GATE_1_Z <= ZONE_GATE_1_BREACH_DIST &&
      fwdZ < -0.25
    ) {
      this.breachGate1();
    }

    let anyHit = false;
    let hitPos: Vec3 = {
      x: p.x + fwdX * 1.8,
      y: p.y + 1.25,
      z: p.z + fwdZ * 1.8,
    };
    let closestDist = Infinity;
    const sourceKind = getMeleeSourceKind(meleeId);

    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || enemy.aiState === "dead") continue;
      const dx = enemy.x - p.x;
      const dz = enemy.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > def.range + enemy.radius) continue;

      const dot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 1;
      if (dot < def.coneCos && dist > enemy.radius + 1.1) continue;

      anyHit = true;
      if (dist < closestDist) {
        closestDist = dist;
        hitPos = { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z };
      }

      if (def.shattersSuperheated) {
        this.triggerPincushionIfNeeded(enemy);
      }

      const res = this.applyDamageToEnemy(
        enemy,
        {
          rawDamage: damage,
          sourceKind,
          armorHeatGain: 0.25,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        },
        { isMeleeKill: true },
      );

      this.addEnemyStagger(enemy, meleeId === "dreadmace" ? 110 : meleeId === "flail" ? 55 : 35);

      // Guaranteed Universal Ammo burst drop on EVERY melee hit (anti-softlock!)
      const dropX = enemy.x - (dist > 1e-4 ? (dx / dist) * 0.65 : 0);
      const dropZ = enemy.z - (dist > 1e-4 ? (dz / dist) * 0.65 : 0);
      this.spawnPickup("universal-ammo", dropX, dropZ, meleeId === "dreadmace" ? 60 : 25);
      if (meleeId === "flail") {
        this.spawnPickup("armor", dropX + 0.3, dropZ, PICKUP_ARMOR_AMOUNT);
      } else if (meleeId === "dreadmace") {
        this.spawnPickup("health", dropX - 0.3, dropZ, 22);
      }

      if (isFinisher && !res.killed && enemy.aiState !== "embedded" && enemy.aiState !== "dazed") {
        enemy.aiState = "staggered";
        enemy.staggerTimer = Math.max(enemy.staggerTimer, MELEE_FINISHER_STAGGER_SEC);
        enemy.stateTimer = enemy.staggerTimer;
      }
    }

    if (anyHit) {
      p.screenShake = Math.max(p.screenShake, isFinisher ? 0.32 : 0.16);
      this.hitstopTimer = Math.max(this.hitstopTimer, hitstop);
    }

    this.pushEvent({
      kind: "melee-swing",
      meleeId,
      comboStep: nextStep,
      hit: anyHit,
      position: hitPos,
    });
  }

  private addEnemyStagger(enemy: MutableEnemy, amount: number): void {
    if (
      enemy.aiState === "dead" ||
      enemy.hp <= 0 ||
      enemy.maxStagger <= 0 ||
      enemy.moraleShieldActive
    ) {
      return;
    }
    enemy.stagger = Math.min(enemy.maxStagger, enemy.stagger + amount);
    if (shouldEnterDazedState(enemy)) {
      enemy.aiState = "dazed";
      enemy.dazeTimer = DAZE_BASE_DURATION_SEC * this.sliders.dazeDurationScale;
      enemy.stateTimer = enemy.dazeTimer;
      enemy.stagger = 0;
    }
  }

  private triggerPincushionIfNeeded(enemy: MutableEnemy): void {
    if (enemy.embeddedSpikes <= 0) {
      return;
    }
    const spikes = enemy.embeddedSpikes;
    enemy.embeddedSpikes = 0;
    const det = computePincushionDetonation(spikes, this.upgradeMods);
    if (det.damage <= 0) {
      return;
    }
    const pos: Vec3 = { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z };
    this.pushEvent({ kind: "pincushion-detonate", position: pos, spikes });

    for (let i = 0; i < this.enemies.length; i += 1) {
      const other = this.enemies[i];
      if (!other || other.aiState === "dead") continue;
      const dist = Math.hypot(other.x - enemy.x, other.z - enemy.z);
      if (dist <= det.radius + other.radius) {
        this.applyDamageToEnemy(
          other,
          {
            rawDamage: det.damage,
            sourceKind: "ballistic",
            armorHeatGain: 0.3,
            plasmaMultiplier: 0,
            demonDamageScale: this.sliders.damageToDemonsScale,
            upgradeMods: this.upgradeMods,
          },
          { chainDepth: 1 },
        );
      }
    }
  }

  private applyDamageToEnemy(
    enemy: MutableEnemy,
    input: DamageResolutionInput,
    meta: {
      readonly burningKill?: boolean;
      readonly isMeleeKill?: boolean;
      readonly isGloryStrike?: boolean;
      readonly chainDepth?: number;
    } = {},
  ): { readonly killed: boolean; readonly blockedByMorale: boolean } {
    if (enemy.aiState === "dead" || enemy.hp <= 0) {
      return { killed: false, blockedByMorale: false };
    }

    const wasBurning = enemy.burningTimer > 0;
    const result = resolveArmorAndShieldDamage(enemy, input);
    const pos: Vec3 = { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z };
    const pan = computeStereoPan(this.player.x, this.player.z, this.player.yaw, enemy.x, enemy.z);

    if (result.blockedByMorale) {
      enemy.hitFlashTimer = 0.08;
      return { killed: false, blockedByMorale: true };
    }

    enemy.hitFlashTimer = 0.14;
    this.player.hitMarkerTimer = 0.18;

    if (result.becameSuperheated) {
      this.pushEvent({ kind: "armor-superheated", position: pos });
    }

    const depth = meta.chainDepth ?? 0;

    if (result.shatteredMetalArmor) {
      this.pushEvent({ kind: "armor-shatter", position: pos, pan });
      this.player.screenShake = Math.max(this.player.screenShake, 0.3);
      if (depth < MAX_CHAIN_DEPTH) {
        const aoe = computeSuperheatShatterAoe(this.upgradeMods);
        for (let i = 0; i < this.enemies.length; i += 1) {
          const other = this.enemies[i];
          if (!other || other.id === enemy.id || other.aiState === "dead") continue;
          if (Math.hypot(other.x - enemy.x, other.z - enemy.z) <= aoe.radius + other.radius) {
            const sub = this.applyDamageToEnemy(
              other,
              {
                rawDamage: aoe.damage,
                sourceKind: "shield-charge",
                armorHeatGain: 0.4,
                plasmaMultiplier: 0,
                demonDamageScale: this.sliders.damageToDemonsScale,
                upgradeMods: this.upgradeMods,
              },
              { chainDepth: depth + 1 },
            );
            if (!sub.killed && other.aiState !== "embedded" && other.aiState !== "dazed") {
              other.aiState = "staggered";
              other.staggerTimer = Math.max(other.staggerTimer, aoe.staggerSec);
              other.stateTimer = other.staggerTimer;
            }
          }
        }
      }
    }

    if (result.overloadedEnergyShield) {
      this.pushEvent({ kind: "plasma-overload", position: pos, pan });
      this.player.screenShake = Math.max(this.player.screenShake, 0.32);
      if (depth < MAX_CHAIN_DEPTH) {
        const aoe = computePlasmaOverloadAoe(this.upgradeMods);
        for (let i = 0; i < this.enemies.length; i += 1) {
          const other = this.enemies[i];
          if (!other || other.id === enemy.id || other.aiState === "dead") continue;
          if (Math.hypot(other.x - enemy.x, other.z - enemy.z) <= aoe.radius + other.radius) {
            other.shockedTimer = Math.max(other.shockedTimer, aoe.shockSec);
            // Domino plasma chain into nearby energy-shielded enemies!
            const sub = this.applyDamageToEnemy(
              other,
              {
                rawDamage: aoe.damage,
                sourceKind: "plasma",
                armorHeatGain: 0.15,
                plasmaMultiplier: 2.0,
                applyShock: true,
                demonDamageScale: this.sliders.damageToDemonsScale,
                upgradeMods: this.upgradeMods,
              },
              { chainDepth: depth + 1 },
            );
            if (!sub.killed && other.aiState !== "embedded" && other.aiState !== "dazed") {
              other.aiState = "staggered";
              other.staggerTimer = Math.max(other.staggerTimer, aoe.staggerSec);
              other.stateTimer = other.staggerTimer;
            }
          }
        }
      }
    }

    // Boss phase transitions
    const phaseCheck = evaluateBossPhaseTransition(enemy);
    if (phaseCheck.shifted) {
      enemy.bossPhase = phaseCheck.nextPhase;
      if (phaseCheck.refreshArmor) {
        enemy.metalArmor = enemy.maxMetalArmor;
        enemy.armorHeat = 0;
        enemy.superheated = false;
      }
      this.pushEvent({ kind: "boss-phase-shift", phase: phaseCheck.nextPhase, position: pos });
    }

    const killed = enemy.hp <= 0;
    const burningKill = killed && (Boolean(meta.burningKill) || wasBurning);

    if (!killed && shouldEnterDazedState(enemy)) {
      enemy.aiState = "dazed";
      enemy.dazeTimer = DAZE_BASE_DURATION_SEC * this.sliders.dazeDurationScale;
      enemy.stateTimer = enemy.dazeTimer;
    }

    if (killed) {
      this.handleEnemyKilled(
        enemy,
        burningKill,
        Boolean(meta.isMeleeKill),
        Boolean(meta.isGloryStrike),
      );
    }

    this.pushEvent({
      kind: "enemy-hit",
      position: pos,
      enemyKind: enemy.kind,
      killed,
      burningKill,
      pan,
    });

    return { killed, blockedByMorale: false };
  }

  private handleEnemyKilled(
    enemy: MutableEnemy,
    burningKill: boolean,
    isMeleeKill: boolean,
    isGloryStrike: boolean,
  ): void {
    const def = ENEMY_ARCHETYPES[enemy.kind];
    enemy.aiState = "dead";
    enemy.stateTimer = 0;
    this.player.killMarkerTimer = 0.26;
    this.enemiesKilled += 1;
    this.score += def.scoreValue;

    if (this.thrownShield.embeddedEnemyId === enemy.id) {
      this.beginShieldRecall();
    }

    // Check if killing this warband member shatters a Leader Demon's Golden Morale Shield
    this.checkLeaderMoraleShields();

    // Gold drop from every killed demon
    if (def.goldDrop > 0) {
      this.spawnPickup("gold", enemy.x + 0.25, enemy.z + 0.25, def.goldDrop);
    }

    // Progression drops for Leader & Boss
    if (enemy.kind === "leader-demon") {
      this.spawnPickup("demonic-essence", enemy.x, enemy.z, 1);
      this.spawnPickup("ruby", enemy.x - 0.5, enemy.z + 0.3, 1);
    } else if (enemy.kind === "vagary-champion") {
      this.spawnPickup("demonic-essence", enemy.x, enemy.z, 1);
      this.spawnPickup("wraithstone", enemy.x + 0.5, enemy.z - 0.3, 1);
    }

    if (burningKill) {
      this.spawnPickup("armor", enemy.x + 0.35, enemy.z, PICKUP_ARMOR_AMOUNT);
    }

    const activeAmmo = getAmmoForWeapon(this.player.ammo, this.player.equippedWeapon);
    const ammoRatio = activeAmmo.max > 0 ? activeAmmo.current / activeAmmo.max : 1;
    const hpRatio = this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1;
    const policy = evaluateAntiSoftlockDropPolicy({
      hpRatio,
      primaryAmmoRatio: ammoRatio,
      isMeleeKill,
      isGloryStrike,
    });

    if (policy.guaranteeHealthDrop && !isGloryStrike) {
      this.spawnPickup("health", enemy.x - 0.35, enemy.z, policy.healthDropAmount);
    } else if (enemy.tier === "heavy" || enemy.tier === "super-heavy") {
      this.spawnPickup("health", enemy.x - 0.35, enemy.z, 20);
    } else if (policy.guaranteeUniversalAmmo && !isMeleeKill && !isGloryStrike) {
      this.spawnPickup(
        "universal-ammo",
        enemy.x,
        enemy.z,
        Math.round(policy.universalAmmoFraction * 100),
      );
    } else if (this.nextRandom() < 0.35) {
      if (this.player.ammo.shells < 6) {
        this.spawnPickup("shells", enemy.x, enemy.z, 2);
      } else {
        this.spawnPickup("health", enemy.x, enemy.z, PICKUP_HEALTH_STD_AMOUNT);
      }
    }
  }

  private checkLeaderMoraleShields(): void {
    for (let i = 0; i < this.enemies.length; i += 1) {
      const leader = this.enemies[i];
      if (!leader || !leader.moraleShieldActive || leader.aiState === "dead") continue;
      if (evaluateMoraleShieldBroken(leader, this.enemies)) {
        leader.moraleShieldActive = false;
        leader.aiState = "staggered";
        leader.staggerTimer = Math.max(leader.staggerTimer, 1.5);
        leader.stateTimer = leader.staggerTimer;
        this.pushEvent({
          kind: "morale-shield-broken",
          position: { x: leader.x, y: leader.y + leader.height * 0.6, z: leader.z },
        });
      }
    }
  }

  private isInShieldCone(sourceX: number, sourceZ: number): boolean {
    const dx = sourceX - this.player.x;
    const dz = sourceZ - this.player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) {
      return true;
    }
    const dot = (dx / dist) * Math.sin(this.player.yaw) + (dz / dist) * Math.cos(this.player.yaw);
    return dot >= SHIELD_BLOCK_COS;
  }

  private triggerShieldRuneOnParry(origin: Vec3, sourcePos: Vec3): void {
    const p = this.player;
    if (p.runeCooldownTimer > 0) {
      return;
    }
    const runeId = p.equippedRune;
    const runeDef = SHIELD_RUNE_DEFS[runeId];
    const effect = computeRuneParryEffect(runeId, this.upgradeMods.runeEmpowered);
    p.runeCooldownTimer = runeDef.cooldownSec;

    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    // Resolve heaven-splitter strike coordinates before emitting shield-rune-proc so VFX/light
    // strike the nearest live demon instead of the player's shield position.
    let heavenCenterX = sourcePos.x;
    let heavenCenterY = getBaseFloorY(sourcePos.z) + 0.1;
    let heavenCenterZ = sourcePos.z;
    if (runeId === "heaven-splitter") {
      let bestDist = effect.range;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const e = this.enemies[i];
        if (!e || e.aiState === "dead") continue;
        const dist = Math.hypot(e.x - p.x, e.z - p.z);
        if (dist <= bestDist) {
          bestDist = dist;
          heavenCenterX = e.x;
          heavenCenterY = e.y + 0.1;
          heavenCenterZ = e.z;
        }
      }
    }

    const target: Vec3 =
      runeId === "heaven-splitter"
        ? {
            x: heavenCenterX,
            y: heavenCenterY,
            z: heavenCenterZ,
          }
        : {
            x: sourcePos.x,
            y: sourcePos.y,
            z: sourcePos.z,
          };

    this.pushEvent({
      kind: "shield-rune-proc",
      runeId,
      origin,
      target,
    });

    if (runeId === "ground-fissure") {
      // Forward seismic fissure wave + fissure-burn hazard
      const hazardX = p.x + fwdX * Math.min(effect.range * 0.5, 6);
      const hazardZ = p.z + fwdZ * Math.min(effect.range * 0.5, 6);
      this.spawnHazardZone(
        "fissure-burn",
        hazardX,
        hazardZ,
        effect.radius,
        18,
        FISSURE_BURN_LIFE_SEC,
      );
      let hitAny = false;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const e = this.enemies[i];
        if (!e || e.aiState === "dead") continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const along = dx * fwdX + dz * fwdZ;
        if (along < 0 || along > effect.range) continue;
        const perp = Math.abs(dx * -fwdZ + dz * fwdX);
        if (perp <= effect.radius + e.radius) {
          hitAny = true;
          const res = this.applyDamageToEnemy(e, {
            rawDamage: effect.damage,
            sourceKind: "rune",
            armorHeatGain: 0.35,
            plasmaMultiplier: 0,
            demonDamageScale: this.sliders.damageToDemonsScale,
            upgradeMods: this.upgradeMods,
          });
          if (!res.killed && e.aiState !== "embedded" && e.aiState !== "dazed") {
            e.aiState = "staggered";
            e.staggerTimer = Math.max(e.staggerTimer, effect.staggerSec);
            e.stateTimer = e.staggerTimer;
          }
        }
      }
      if (hitAny) {
        this.spawnPickup("armor", p.x + fwdX * 2.5, p.z + fwdZ * 2.5, PICKUP_ARMOR_AMOUNT);
      }
    } else if (runeId === "holy-swarm") {
      // Launch homing holy daggers toward live demons
      const liveEnemies = this.enemies.filter((e) => e.aiState !== "dead" && e.hp > 0);
      for (let d = 0; d < effect.daggerCount; d += 1) {
        const tgt = liveEnemies.length > 0 ? liveEnemies[d % liveEnemies.length] : undefined;
        let dx: number;
        let dy = 0;
        let dz: number;
        if (tgt) {
          const tx = tgt.x - origin.x;
          const ty = tgt.y + tgt.height * 0.55 - origin.y;
          const tz = tgt.z - origin.z;
          const len = Math.hypot(tx, ty, tz) || 1;
          dx = tx / len;
          dy = ty / len;
          dz = tz / len;
        } else {
          const angle = p.yaw + (d - (effect.daggerCount - 1) * 0.5) * 0.16;
          dx = Math.sin(angle);
          dz = Math.cos(angle);
        }
        this.spawnProjectileInternal(
          "holy-dagger",
          origin.x,
          origin.y,
          origin.z,
          dx * 32,
          dy * 32,
          dz * 32,
          null,
          effect.damage,
          true,
          false,
        );
      }
    } else if (runeId === "auto-turret") {
      p.autoTurretTimer = Math.max(p.autoTurretTimer, effect.turretDurationSec);
      this.autoTurretFireAccum = AUTO_TURRET_FIRE_INTERVAL;
    } else {
      // heaven-splitter: orbital lightning AoE + Shocked at pre-resolved nearest struck demon
      const centerX = heavenCenterX;
      const centerZ = heavenCenterZ;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const e = this.enemies[i];
        if (!e || e.aiState === "dead") continue;
        if (Math.hypot(e.x - centerX, e.z - centerZ) <= effect.radius + e.radius) {
          const res = this.applyDamageToEnemy(e, {
            rawDamage: effect.damage,
            sourceKind: "rune",
            armorHeatGain: 0.2,
            plasmaMultiplier: 1.5,
            applyShock: effect.applyShock,
            demonDamageScale: this.sliders.damageToDemonsScale,
            upgradeMods: this.upgradeMods,
          });
          if (!res.killed && e.aiState !== "embedded" && e.aiState !== "dazed") {
            e.aiState = "staggered";
            e.staggerTimer = Math.max(e.staggerTimer, effect.staggerSec);
            e.stateTimer = e.staggerTimer;
          }
        }
      }
    }
  }

  private updateAutoTurret(simDt: number): void {
    const p = this.player;
    if (p.autoTurretTimer <= 0) {
      return;
    }
    this.autoTurretFireAccum += simDt;
    if (this.autoTurretFireAccum < AUTO_TURRET_FIRE_INTERVAL) {
      return;
    }
    const effect = computeRuneParryEffect("auto-turret", this.upgradeMods.runeEmpowered);
    let nearest: MutableEnemy | null = null;
    let bestDist = effect.range;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState === "dead" || e.hp <= 0) continue;
      const dist = Math.hypot(e.x - p.x, e.z - p.z);
      if (dist <= bestDist) {
        bestDist = dist;
        nearest = e;
      }
    }
    if (!nearest) {
      return;
    }
    this.autoTurretFireAccum = 0;
    const ox = p.x + Math.cos(p.yaw) * 0.45;
    const oy = p.y + PLAYER_EYE_HEIGHT + 0.15;
    const oz = p.z - Math.sin(p.yaw) * 0.45;
    const tx = nearest.x - ox;
    const ty = nearest.y + nearest.height * 0.55 - oy;
    const tz = nearest.z - oz;
    const len = Math.hypot(tx, ty, tz) || 1;
    this.spawnProjectileInternal(
      "turret-bolt",
      ox,
      oy,
      oz,
      (tx / len) * 38,
      (ty / len) * 38,
      (tz / len) * 38,
      null,
      effect.damage,
      true,
      false,
    );
  }

  private resolveIncomingAttack(params: {
    readonly sourceX: number;
    readonly sourceY: number;
    readonly sourceZ: number;
    readonly damage: number;
    readonly isGreenSurge: boolean;
    readonly projectile?: MutableProjectile;
    readonly meleeAttacker?: MutableEnemy;
  }): "parried" | "blocked" | "hit" {
    if (this.mode !== "playing") {
      return "hit";
    }
    const p = this.player;

    // Invulnerability window (Glory Strike or Life Sigil Revive)
    if (p.invulnTimer > 0) {
      return "blocked";
    }

    const inFront = this.isInShieldCone(params.sourceX, params.sourceZ);
    const shieldInHand =
      p.shieldState === "ready" || p.shieldState === "raising" || p.shieldState === "blocking";

    // 1. Green Hell Surge Parry (slider-driven window, 0 dmg, reflect/stagger, +1/+2 melee refill, Rune proc, weapon synergies)
    if (
      params.isGreenSurge &&
      inFront &&
      shieldInHand &&
      (p.parryWindowTimer > 0 || p.shieldState === "raising")
    ) {
      const heavyParry =
        Boolean(
          params.meleeAttacker &&
          (params.meleeAttacker.tier === "heavy" ||
            params.meleeAttacker.tier === "super-heavy" ||
            params.meleeAttacker.tier === "boss"),
        ) ||
        (params.projectile !== undefined && params.projectile.damage >= 24);

      p.parryWindowTimer = 0;
      p.parryFlashTimer = 0.22;
      const meleeRefill = heavyParry ? 2 : 1;
      p.meleeCharges = Math.min(p.maxMeleeCharges, p.meleeCharges + meleeRefill);
      if (p.meleeCharges >= p.maxMeleeCharges) {
        p.meleeRechargeProgress = 0;
      }

      // Weapon parry synergies: Chainshot Eldritch Blessing & Impaler Stalwart
      p.chainshotParryCharged = true;
      p.impalerEmpowered = true;
      p.ammo.spikes = Math.min(p.ammo.maxSpikes, p.ammo.spikes + 2);

      this.hitstopTimer = PARRY_HITSTOP_SEC;
      this.slowMoTimer = PARRY_SLOWMO_SEC;
      this.timeScale = this.sliders.gameSpeed * PARRY_SLOWMO_SCALE;
      this.parriesCount += 1;
      this.score += PARRY_SCORE_BONUS;
      p.screenShake = Math.max(p.screenShake, 0.28);

      const impactPos: Vec3 = { x: params.sourceX, y: params.sourceY, z: params.sourceZ };

      if (params.projectile) {
        const proj = params.projectile;
        proj.kind = "reflected-surge";
        proj.fromPlayer = true;
        proj.damage = Math.round(proj.damage * PARRY_REFLECT_MULTIPLIER);
        proj.life = 3.0;

        const owner =
          proj.ownerEnemyId !== null
            ? this.enemies.find((e) => e.id === proj.ownerEnemyId && e.aiState !== "dead")
            : undefined;
        let dirX: number;
        let dirY: number;
        let dirZ: number;
        if (owner) {
          const tx = owner.x - proj.x;
          const ty = owner.y + owner.height * 0.55 - proj.y;
          const tz = owner.z - proj.z;
          const len = Math.hypot(tx, ty, tz) || 1;
          dirX = tx / len;
          dirY = ty / len;
          dirZ = tz / len;
        } else {
          const look = lookDirection(p.yaw, p.pitch);
          dirX = look.x;
          dirY = look.y;
          dirZ = look.z;
        }
        proj.vx = dirX * REFLECTED_PROJECTILE_SPEED;
        proj.vy = dirY * REFLECTED_PROJECTILE_SPEED;
        proj.vz = dirZ * REFLECTED_PROJECTILE_SPEED;
        proj.x += dirX * 0.45;
        proj.y += dirY * 0.45;
        proj.z += dirZ * 0.45;
        proj.ownerEnemyId = null;

        this.pushEvent({
          kind: "shield-parry",
          position: { x: proj.x, y: proj.y, z: proj.z },
          reflected: true,
          heavy: heavyParry,
        });
      } else if (params.meleeAttacker) {
        const attacker = params.meleeAttacker;
        attacker.aiState = "staggered";
        attacker.staggerTimer = PARRY_MELEE_STAGGER_SEC;
        attacker.stateTimer = PARRY_MELEE_STAGGER_SEC;
        const meleeParryStagger =
          attacker.tier === "boss" || attacker.tier === "titan"
            ? Math.max(85, Math.ceil(attacker.maxStagger / 3))
            : 85;
        this.addEnemyStagger(attacker, meleeParryStagger);
        this.pushEvent({
          kind: "shield-parry",
          position: { x: attacker.x, y: attacker.y + 1.35, z: attacker.z },
          reflected: false,
          heavy: heavyParry,
        });
      }

      // Shield Retaliation Shock upgrade AoE
      if (this.upgradeMods.shieldRetaliationAoe) {
        for (let i = 0; i < this.enemies.length; i += 1) {
          const e = this.enemies[i];
          if (!e || e.aiState === "dead") continue;
          if (Math.hypot(e.x - p.x, e.z - p.z) <= 4.5 + e.radius) {
            const res = this.applyDamageToEnemy(e, {
              rawDamage: 35,
              sourceKind: "reflected",
              armorHeatGain: 0.2,
              plasmaMultiplier: 0,
              demonDamageScale: this.sliders.damageToDemonsScale,
              upgradeMods: this.upgradeMods,
            });
            if (!res.killed && e.aiState !== "embedded" && e.aiState !== "dazed") {
              e.aiState = "staggered";
              e.staggerTimer = Math.max(e.staggerTimer, 1.2);
              e.stateTimer = e.staggerTimer;
            }
          }
        }
      }

      // Automatic Equipped Shield Rune proc!
      this.triggerShieldRuneOnParry(
        { x: p.x, y: p.y + PLAYER_EYE_HEIGHT - 0.15, z: p.z },
        impactPos,
      );

      return "parried";
    }

    const scaledDamage = Math.max(1, Math.round(params.damage * this.sliders.damageToPlayerScale));

    // 2. Standard Frontal Block
    if (
      inFront &&
      (p.shieldState === "raising" || p.shieldState === "blocking") &&
      p.shieldHp > 0
    ) {
      const absorbed = Math.min(p.shieldHp, scaledDamage);
      p.shieldHp = Math.max(0, p.shieldHp - scaledDamage);
      this.shieldRegenDelayTimer = SHIELD_REGEN_DELAY_SEC;
      const guardBroken = p.shieldHp <= 0;
      if (guardBroken) {
        p.shieldState = "guard-broken";
        p.guardBreakTimer = SHIELD_GUARD_BREAK_SEC;
        p.shieldRaiseProgress = 0;
        p.parryWindowTimer = 0;
        p.screenShake = Math.max(p.screenShake, 0.3);
      }
      this.pushEvent({ kind: "shield-block", absorbed, guardBroken });
      return "blocked";
    }

    // 3. Direct Hit on Slayer (with Life Sigil lethal auto-revive!)
    this.applyDirectDamageToPlayer(scaledDamage, params.sourceX, params.sourceZ);
    return "hit";
  }

  private applyDirectDamageToPlayer(damage: number, sourceX: number, sourceZ: number): void {
    const p = this.player;
    if (this.mode !== "playing" || p.invulnTimer > 0 || damage <= 0) {
      return;
    }

    const armorAbsorb = Math.min(p.armor, Math.floor(damage * 0.65));
    p.armor -= armorAbsorb;
    const hpDamage = Math.max(0, damage - armorAbsorb);
    p.hp = Math.max(0, p.hp - hpDamage);

    const toSourceYaw = Math.atan2(sourceX - p.x, sourceZ - p.z);
    p.damageDirectionRad = normalizeAngle(toSourceYaw - p.yaw);
    p.damageFlashTimer = 0.35;
    p.screenShake = Math.max(p.screenShake, 0.22);

    this.pushEvent({
      kind: "player-damage",
      amount: damage,
      angleRad: p.damageDirectionRad,
    });

    if (p.hp <= 0) {
      const revive = consumeLifeSigilRevive(this.currencies);
      if (revive.revived) {
        Object.assign(this.currencies, revive.currencies);
        p.hp = Math.max(1, Math.round(p.maxHp * revive.reviveHpFraction));
        p.invulnTimer = Math.max(p.invulnTimer, revive.invulnSec);
        p.screenShake = Math.max(p.screenShake, 0.45);
        for (let i = 0; i < this.enemies.length; i += 1) {
          const e = this.enemies[i];
          if (!e || e.aiState === "dead") continue;
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= revive.knockbackRadius + e.radius) {
            const nx = dist > 1e-4 ? dx / dist : 0;
            const nz = dist > 1e-4 ? dz / dist : 1;
            resolveCircleArenaAndObstacles(
              e.x + nx * 4.5,
              e.z + nz * 4.5,
              e.y,
              e.radius,
              e,
              this.brokenObstacleSet,
              this.getZoneGates(),
            );
            e.y = getBaseFloorY(e.z);
            if (e.aiState !== "embedded" && e.aiState !== "dazed") {
              e.aiState = "staggered";
              e.staggerTimer = Math.max(e.staggerTimer, 1.8);
              e.stateTimer = e.staggerTimer;
            }
          }
        }
        this.pushEvent({
          kind: "life-sigil-revive",
          position: { x: p.x, y: p.y + 1.0, z: p.z },
          remaining: this.currencies.lifeSigils,
        });
      } else {
        this.mode = "defeat";
        this.pushEvent({ kind: "run-defeat" });
      }
    }
  }

  private updateEnemies(rawDt: number, simDt: number): void {
    const p = this.player;

    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || enemy.aiState === "dead") continue;

      enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - rawDt);
      enemy.burningTimer = Math.max(0, enemy.burningTimer - simDt);
      enemy.shockedTimer = Math.max(0, enemy.shockedTimer - simDt);

      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dist > 1e-4 ? dx / dist : 0;
      const dirZ = dist > 1e-4 ? dz / dist : 1;
      enemy.yaw = Math.atan2(dirX, dirZ);

      if (enemy.aiState === "embedded") {
        continue;
      }

      if (enemy.aiState === "dazed") {
        enemy.dazeTimer = Math.max(0, enemy.dazeTimer - simDt);
        enemy.stateTimer = enemy.dazeTimer;
        if (enemy.dazeTimer <= 0) {
          enemy.aiState = "advance";
          enemy.stateTimer = 0.6;
        }
        continue;
      }

      if (enemy.aiState === "staggered") {
        enemy.staggerTimer = Math.max(0, enemy.staggerTimer - simDt);
        enemy.stateTimer = enemy.staggerTimer;
        if (enemy.staggerTimer <= 0) {
          enemy.aiState = "advance";
          enemy.stateTimer = 0.55;
        }
        continue;
      }

      if (enemy.kind === "hell-knight") {
        this.stepHellKnight(enemy, simDt, dist, dirX, dirZ);
      } else if (enemy.kind === "hell-titan") {
        this.stepHellTitan(enemy, simDt, dist, dirX, dirZ);
      } else {
        this.stepRangedArchetype(enemy, simDt, dist, dirX, dirZ);
      }

      if (this.mode !== "playing") {
        return;
      }
    }

    // Soft enemy-enemy separation so hordes fan out cleanly
    for (let i = 0; i < this.enemies.length; i += 1) {
      const a = this.enemies[i];
      if (!a || a.aiState === "dead") continue;
      for (let j = i + 1; j < this.enemies.length; j += 1) {
        const b = this.enemies[j];
        if (!b || b.aiState === "dead") continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minDist = a.radius + b.radius + 0.2;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const halfPush = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          resolveCircleArenaAndObstacles(
            a.x - nx * halfPush,
            a.z - nz * halfPush,
            a.y,
            a.radius,
            a,
            this.brokenObstacleSet,
            this.getZoneGates(),
          );
          a.y = getBaseFloorY(a.z);
          resolveCircleArenaAndObstacles(
            b.x + nx * halfPush,
            b.z + nz * halfPush,
            b.y,
            b.radius,
            b,
            this.brokenObstacleSet,
            this.getZoneGates(),
          );
          b.y = getBaseFloorY(b.z);
        }
      }
    }
  }

  private stepRangedArchetype(
    enemy: MutableEnemy,
    simDt: number,
    dist: number,
    dirX: number,
    dirZ: number,
  ): void {
    const def = ENEMY_ARCHETYPES[enemy.kind];
    const strafeX = -dirZ * enemy.strafeSign;
    const strafeZ = dirX * enemy.strafeSign;

    if (enemy.aiState === "windup-green" || enemy.aiState === "windup-red") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        const isGreen = enemy.aiState === "windup-green";
        const speedScale = getProjectileSpeedScale(this.sliders.projectileSpeedTier);
        const specs = buildEnemyAttackProjectiles(
          enemy,
          { x: this.player.x, y: this.player.y + 1.2, z: this.player.z },
          isGreen,
          speedScale,
        );
        for (let i = 0; i < specs.length; i += 1) {
          const s = specs[i];
          if (!s) continue;
          this.spawnProjectileInternal(
            s.kind,
            s.x,
            s.y,
            s.z,
            s.vx,
            s.vy,
            s.vz,
            enemy.id,
            s.damage,
            false,
            false,
            s.radiusOverride,
          );
        }
        const pan = computeStereoPan(
          this.player.x,
          this.player.z,
          this.player.yaw,
          enemy.x,
          enemy.z,
        );
        this.pushEvent({
          kind: "enemy-fireball",
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.65, z: enemy.z },
          pan,
          isGreen,
          projectileKind: specs[0]?.kind ?? (isGreen ? "green-surge" : "red-fire"),
          enemyKind: enemy.kind,
        });
        enemy.aiState = "attack";
        enemy.stateTimer = enemy.kind === "vagary-champion" ? 0.35 : 0.25;
      }
      return;
    }

    if (enemy.aiState === "attack") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "advance";
        const phaseCd =
          enemy.kind === "vagary-champion"
            ? enemy.bossPhase === 3
              ? 0.9
              : enemy.bossPhase === 2
                ? 1.15
                : 1.4
            : 1.25 + (enemy.id % 3) * 0.25;
        enemy.stateTimer = phaseCd;
      }
      return;
    }

    const minDist = enemy.kind === "vagary-champion" || enemy.kind === "mancubus" ? 7.5 : 8.5;
    const maxDist = Math.max(minDist + 4, def.engageRange * 0.72);
    let moveX = strafeX * 0.7;
    let moveZ = strafeZ * 0.7;
    if (dist > maxDist) {
      moveX += dirX;
      moveZ += dirZ;
    } else if (dist < minDist) {
      moveX -= dirX * 0.8;
      moveZ -= dirZ * 0.8;
    }
    const moveLen = Math.hypot(moveX, moveZ) || 1;
    resolveCircleArenaAndObstacles(
      enemy.x + (moveX / moveLen) * def.speed * simDt,
      enemy.z + (moveZ / moveLen) * def.speed * simDt,
      enemy.y,
      enemy.radius,
      enemy,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    enemy.y = getBaseFloorY(enemy.z);
    enemy.walkPhase += simDt * (enemy.tier === "fodder" ? 7.2 : 5.0);

    enemy.stateTimer -= simDt;
    if (enemy.stateTimer <= 0 && dist <= def.engageRange + 2) {
      const isGreen = enemy.attackCycle % 2 === 0;
      enemy.attackCycle += 1;
      enemy.aiState = isGreen ? "windup-green" : "windup-red";
      enemy.stateTimer = def.windupSec;
      const pan = computeStereoPan(this.player.x, this.player.z, this.player.yaw, enemy.x, enemy.z);
      if (isGreen) {
        this.pushEvent({
          kind: "enemy-telegraph-green",
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.65, z: enemy.z },
          pan,
        });
      } else {
        this.pushEvent({
          kind: "enemy-telegraph-red",
          enemyKind: enemy.kind,
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.65, z: enemy.z },
          pan,
        });
      }
      if (enemy.tier === "boss" || enemy.tier === "super-heavy") {
        this.pushEvent({
          kind: "enemy-roar",
          enemyKind: enemy.kind,
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.75, z: enemy.z },
          pan,
        });
      }
    }
  }

  private stepHellKnight(
    enemy: MutableEnemy,
    simDt: number,
    dist: number,
    dirX: number,
    dirZ: number,
  ): void {
    const def = ENEMY_ARCHETYPES["hell-knight"];
    if (enemy.aiState === "windup-green" || enemy.aiState === "windup-red") {
      const isGreen = enemy.aiState === "windup-green";
      const lungeSpeed = isGreen ? 2.2 : 3.8;
      resolveCircleArenaAndObstacles(
        enemy.x + dirX * lungeSpeed * simDt,
        enemy.z + dirZ * lungeSpeed * simDt,
        enemy.y,
        enemy.radius,
        enemy,
        this.brokenObstacleSet,
        this.getZoneGates(),
      );
      enemy.y = getBaseFloorY(enemy.z);

      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        const strikeDist = Math.hypot(this.player.x - enemy.x, this.player.z - enemy.z);
        const meleeReach = KNIGHT_MELEE_RANGE + PLAYER_RADIUS + enemy.radius;
        const pan = computeStereoPan(
          this.player.x,
          this.player.z,
          this.player.yaw,
          enemy.x,
          enemy.z,
        );
        const meleePos: Vec3 = {
          x: enemy.x + dirX * 1.1,
          y: enemy.y + 0.2,
          z: enemy.z + dirZ * 1.1,
        };
        if (isGreen) {
          if (strikeDist <= meleeReach) {
            const outcome = this.resolveIncomingAttack({
              sourceX: enemy.x,
              sourceY: enemy.y + 1.5,
              sourceZ: enemy.z,
              damage: KNIGHT_MELEE_DAMAGE,
              isGreenSurge: true,
              meleeAttacker: enemy,
            });
            if (outcome === "parried") {
              return;
            }
            this.pushEvent({
              kind: "enemy-melee-attack",
              enemyKind: "hell-knight",
              position: meleePos,
              isGreen: true,
              hit: outcome === "hit",
              pan,
            });
          } else if (strikeDist <= meleeReach + 2.5) {
            this.pushEvent({
              kind: "enemy-melee-attack",
              enemyKind: "hell-knight",
              position: meleePos,
              isGreen: true,
              hit: false,
              pan,
            });
          }
        } else if (strikeDist <= meleeReach) {
          const outcome = this.resolveIncomingAttack({
            sourceX: enemy.x,
            sourceY: enemy.y + 1.5,
            sourceZ: enemy.z,
            damage: KNIGHT_MELEE_DAMAGE,
            isGreenSurge: false,
            meleeAttacker: enemy,
          });
          this.pushEvent({
            kind: "enemy-melee-attack",
            enemyKind: "hell-knight",
            position: meleePos,
            isGreen: false,
            hit: outcome === "hit",
            pan,
          });
        } else {
          const speedScale = getProjectileSpeedScale(this.sliders.projectileSpeedTier);
          const specs = buildEnemyAttackProjectiles(
            enemy,
            { x: this.player.x, y: this.player.y + 1.2, z: this.player.z },
            false,
            speedScale,
          );
          for (let i = 0; i < specs.length; i += 1) {
            const s = specs[i];
            if (!s) continue;
            this.spawnProjectileInternal(
              s.kind,
              s.x,
              s.y,
              s.z,
              s.vx,
              s.vy,
              s.vz,
              enemy.id,
              s.damage,
              false,
              false,
              s.radiusOverride,
            );
          }
          this.pushEvent({
            kind: "enemy-fireball",
            position: { x: enemy.x, y: enemy.y + 1.65, z: enemy.z },
            pan,
            isGreen: false,
            projectileKind: "red-fire",
            enemyKind: "hell-knight",
          });
        }
        enemy.aiState = "attack";
        enemy.stateTimer = 0.45;
      }
      return;
    }

    if (enemy.aiState === "attack") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "advance";
        enemy.stateTimer = 0.4;
      }
      return;
    }

    const nextIsGreen = enemy.attackCycle % 2 === 0;
    const triggerRange = nextIsGreen ? def.engageRange : def.engageRange * 2.1;
    if (dist <= triggerRange) {
      enemy.attackCycle += 1;
      enemy.aiState = nextIsGreen ? "windup-green" : "windup-red";
      enemy.stateTimer = nextIsGreen ? def.windupSec : def.windupSec * 0.85;
      const pan = computeStereoPan(this.player.x, this.player.z, this.player.yaw, enemy.x, enemy.z);
      if (nextIsGreen) {
        this.pushEvent({
          kind: "enemy-telegraph-green",
          position: { x: enemy.x, y: enemy.y + 1.65, z: enemy.z },
          pan,
        });
      } else {
        this.pushEvent({
          kind: "enemy-telegraph-red",
          enemyKind: "hell-knight",
          position: { x: enemy.x, y: enemy.y + 1.65, z: enemy.z },
          pan,
        });
      }
      return;
    }

    resolveCircleArenaAndObstacles(
      enemy.x + dirX * def.speed * simDt,
      enemy.z + dirZ * def.speed * simDt,
      enemy.y,
      enemy.radius,
      enemy,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    enemy.y = getBaseFloorY(enemy.z);
    enemy.walkPhase += simDt * 6.0;
  }

  private stepHellTitan(
    enemy: MutableEnemy,
    simDt: number,
    dist: number,
    dirX: number,
    dirZ: number,
  ): void {
    const def = ENEMY_ARCHETYPES["hell-titan"];
    if (enemy.aiState === "windup-green" || enemy.aiState === "windup-red") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        const isGreen = enemy.aiState === "windup-green";
        const strikeDist = Math.hypot(this.player.x - enemy.x, this.player.z - enemy.z);
        const pan = computeStereoPan(
          this.player.x,
          this.player.z,
          this.player.yaw,
          enemy.x,
          enemy.z,
        );
        if (strikeDist <= def.engageRange + 3) {
          const outcome = this.resolveAtlanIncomingStrike(enemy, isGreen ? 85 : 105);
          const slamX = enemy.x + dirX * (enemy.radius + 2.5);
          const slamZ = enemy.z + dirZ * (enemy.radius + 2.5);
          this.pushEvent({
            kind: "enemy-melee-attack",
            enemyKind: "hell-titan",
            position: { x: slamX, y: getBaseFloorY(slamZ) + 0.25, z: slamZ },
            isGreen,
            hit: outcome === "hit",
            pan,
          });
        } else {
          const speedScale = getProjectileSpeedScale(this.sliders.projectileSpeedTier);
          const specs = buildEnemyAttackProjectiles(
            enemy,
            { x: this.player.x, y: this.player.y + 4.5, z: this.player.z },
            isGreen,
            speedScale,
          );
          for (let i = 0; i < specs.length; i += 1) {
            const s = specs[i];
            if (!s) continue;
            this.spawnProjectileInternal(
              s.kind,
              s.x,
              s.y,
              s.z,
              s.vx,
              s.vy,
              s.vz,
              enemy.id,
              s.damage,
              false,
              false,
              s.radiusOverride,
            );
          }
          this.pushEvent({
            kind: "enemy-fireball",
            position: { x: enemy.x, y: enemy.y + enemy.height * 0.58, z: enemy.z },
            pan,
            isGreen,
            projectileKind: isGreen ? "green-surge" : "red-fire",
            enemyKind: "hell-titan",
          });
        }
        enemy.aiState = "attack";
        enemy.stateTimer = 0.55;
      }
      return;
    }

    if (enemy.aiState === "attack") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "advance";
        enemy.stateTimer = 1.1;
      }
      return;
    }

    if (dist > def.engageRange * 0.75) {
      resolveCircleArenaAndObstacles(
        enemy.x + dirX * def.speed * simDt,
        enemy.z + dirZ * def.speed * simDt,
        enemy.y,
        enemy.radius,
        enemy,
        this.brokenObstacleSet,
        this.getZoneGates(),
      );
      enemy.y = getBaseFloorY(enemy.z);
      enemy.walkPhase += simDt * 3.2;
    }

    enemy.stateTimer -= simDt;
    if (enemy.stateTimer <= 0) {
      const isGreen = enemy.attackCycle % 2 === 0;
      enemy.attackCycle += 1;
      enemy.aiState = isGreen ? "windup-green" : "windup-red";
      enemy.stateTimer = def.windupSec;
      const pan = computeStereoPan(this.player.x, this.player.z, this.player.yaw, enemy.x, enemy.z);
      if (isGreen) {
        this.pushEvent({
          kind: "enemy-telegraph-green",
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z },
          pan,
        });
      } else {
        this.pushEvent({
          kind: "enemy-telegraph-red",
          enemyKind: "hell-titan",
          position: { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z },
          pan,
        });
      }
      this.pushEvent({
        kind: "enemy-roar",
        enemyKind: "hell-titan",
        position: { x: enemy.x, y: enemy.y + enemy.height * 0.7, z: enemy.z },
        pan,
      });
    }
  }

  private stepAtlanMode(rawDt: number, simDt: number, input: FrameInput): void {
    const p = this.player;
    const at = this.atlan;

    at.punchAnimTimer = Math.max(0, at.punchAnimTimer - rawDt);
    at.dodgeWindowTimer = Math.max(0, at.dodgeWindowTimer - rawDt);
    at.dodgeCooldown = Math.max(0, at.dodgeCooldown - simDt);
    at.stompCooldown = Math.max(0, at.stompCooldown - simDt);
    p.damageFlashTimer = Math.max(0, p.damageFlashTimer - rawDt);
    p.parryFlashTimer = Math.max(0, p.parryFlashTimer - rawDt);
    p.hitMarkerTimer = Math.max(0, p.hitMarkerTimer - rawDt);
    p.killMarkerTimer = Math.max(0, p.killMarkerTimer - rawDt);
    p.screenShake = Math.max(0, p.screenShake - rawDt * 2.2);

    // Colossal mech stride movement
    const rawMoveX = clamp(finiteOrZero(input.moveX), -1, 1);
    const rawMoveY = clamp(finiteOrZero(input.moveY), -1, 1);
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);
    const moveX = fwdX * -rawMoveY + rightX * rawMoveX;
    const moveZ = fwdZ * -rawMoveY + rightZ * rawMoveX;
    const mag = Math.hypot(moveX, moveZ);
    const speed = WALK_SPEED * 1.1;
    p.vx = mag > 1 ? (moveX / mag) * speed : moveX * speed;
    p.vz = mag > 1 ? (moveZ / mag) * speed : moveZ * speed;
    resolveCircleArenaAndObstacles(
      p.x + p.vx * simDt,
      p.z + p.vz * simDt,
      p.y,
      PLAYER_RADIUS * 2.4,
      p,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    p.y = getBaseFloorY(p.z);
    p.grounded = true;
    p.moveSpeedNorm = clamp(Math.hypot(p.vx, p.vz) / speed, 0, 1);

    // 280ms Perfect Dodge (Block / Jump)
    if ((input.blockJustPressed || input.jumpJustPressed) && at.dodgeCooldown <= 0) {
      at.dodgeWindowTimer = ATLAN_DODGE_WINDOW_SEC;
      at.dodgeCooldown = ATLAN_DODGE_COOLDOWN_SEC;
      const dashX = mag > 0.1 ? moveX / mag : rightX;
      const dashZ = mag > 0.1 ? moveZ / mag : rightZ;
      resolveCircleArenaAndObstacles(
        p.x + dashX * 3.8,
        p.z + dashZ * 3.8,
        p.y,
        PLAYER_RADIUS * 2.4,
        p,
        this.brokenObstacleSet,
        this.getZoneGates(),
      );
      p.y = getBaseFloorY(p.z);
    }

    const titan = this.enemies.find((e) => e.kind === "hell-titan" && e.aiState !== "dead");
    at.titanId = titan ? titan.id : null;

    // 100% Palm Strike Finisher or Rocket Punch
    if (
      (input.variantSwitchJustPressed ||
        input.weaponSwapJustPressed ||
        (input.meleeJustPressed && at.finisherReady)) &&
      at.specialCharge >= 50
    ) {
      const fullFinisher = at.finisherReady;
      at.specialCharge = fullFinisher ? 0 : Math.max(0, at.specialCharge - 50);
      at.finisherReady = at.specialCharge >= at.maxSpecialCharge;
      at.punchAnimTimer = 0.45;
      this.hitstopTimer = Math.max(this.hitstopTimer, fullFinisher ? 0.085 : 0.055);
      p.screenShake = Math.max(p.screenShake, 0.45);
      const pos: Vec3 = titan
        ? { x: titan.x, y: titan.y + 8, z: titan.z }
        : { x: p.x + fwdX * 8, y: p.y + 6, z: p.z + fwdZ * 8 };
      this.pushEvent({ kind: "atlan-finisher", position: pos });
      if (titan && Math.hypot(titan.x - p.x, titan.z - p.z) <= ATLAN_PUNCH_RANGE + 8) {
        this.applyDamageToEnemy(titan, {
          rawDamage: fullFinisher ? ATLAN_FINISHER_DAMAGE : ATLAN_ROCKET_PUNCH_DAMAGE,
          sourceKind: "melee-dreadmace",
          armorHeatGain: 0,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        });
        this.addEnemyStagger(titan, 180);
      }
    } else if (
      (input.shieldThrowJustPressed || input.shieldChargeJustPressed) &&
      at.stompCooldown <= 0
    ) {
      // Earth Stomp + Hull Repair
      at.stompCooldown = ATLAN_STOMP_COOLDOWN_SEC;
      at.hullHp = Math.min(at.maxHullHp, at.hullHp + 140);
      p.screenShake = Math.max(p.screenShake, 0.38);
      this.pushEvent({ kind: "atlan-stomp", position: { x: p.x, y: p.y + 0.5, z: p.z } });
      if (titan && Math.hypot(titan.x - p.x, titan.z - p.z) <= 18 + titan.radius) {
        const res = this.applyDamageToEnemy(titan, {
          rawDamage: 160,
          sourceKind: "melee-flail",
          armorHeatGain: 0,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        });
        if (!res.killed && titan.aiState !== "dazed") {
          titan.aiState = "staggered";
          titan.staggerTimer = Math.max(titan.staggerTimer, 1.5);
          titan.stateTimer = titan.staggerTimer;
        }
      }
    } else if ((input.fireJustPressed || input.meleeJustPressed) && at.punchAnimTimer <= 0.05) {
      // 3-Hit Colossal Heavy Punch Combo (+15% Finisher Meter per hit)
      const nextStep: 1 | 2 | 3 = at.comboStep === 1 ? 2 : at.comboStep === 2 ? 3 : 1;
      at.comboStep = nextStep;
      at.punchAnimTimer = 0.34;
      const dmg = ATLAN_PUNCH_DAMAGES[nextStep - 1] ?? 130;
      const hitTitan =
        titan !== undefined &&
        Math.hypot(titan.x - p.x, titan.z - p.z) <= ATLAN_PUNCH_RANGE + titan.radius
          ? titan
          : null;
      const hitPos: Vec3 = hitTitan
        ? { x: hitTitan.x, y: hitTitan.y + 7, z: hitTitan.z }
        : { x: p.x + fwdX * 6, y: p.y + 6, z: p.z + fwdZ * 6 };

      if (hitTitan) {
        this.applyDamageToEnemy(hitTitan, {
          rawDamage: dmg,
          sourceKind: "melee-gauntlet",
          armorHeatGain: 0,
          plasmaMultiplier: 0,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        });
        at.specialCharge = Math.min(at.maxSpecialCharge, at.specialCharge + 15);
        at.finisherReady = at.specialCharge >= at.maxSpecialCharge;
        this.addEnemyStagger(hitTitan, 45);
        this.hitstopTimer = Math.max(this.hitstopTimer, nextStep === 3 ? 0.065 : 0.04);
        p.screenShake = Math.max(p.screenShake, nextStep === 3 ? 0.35 : 0.2);
      }
      this.pushEvent({
        kind: "atlan-punch",
        comboStep: nextStep,
        hit: hitTitan !== null,
        position: hitPos,
      });
    }

    this.updateEnemies(rawDt, simDt);
    if (this.getMode() !== "playing") {
      this.updatePortraitMood();
      return;
    }
    this.updateProjectiles(simDt);
    if (this.getMode() !== "playing") {
      this.updatePortraitMood();
      return;
    }

    p.hp = at.hullHp;
    p.maxHp = at.maxHullHp;

    this.cleanupDeadEnemiesAndAdvanceWave(simDt);
    this.refreshHudMetadata();
    this.updatePortraitMood();
  }

  private resolveAtlanIncomingStrike(
    attacker: MutableEnemy | null,
    baseDamage: number,
  ): "dodged" | "hit" {
    const p = this.player;
    const at = this.atlan;
    if (at.dodgeWindowTimer > 0) {
      at.dodgeWindowTimer = 0;
      at.specialCharge = Math.min(at.maxSpecialCharge, at.specialCharge + 40);
      at.finisherReady = at.specialCharge >= at.maxSpecialCharge;
      p.parryFlashTimer = 0.25;
      this.parriesCount += 1;
      this.score += PARRY_SCORE_BONUS;
      this.hitstopTimer = Math.max(this.hitstopTimer, PARRY_HITSTOP_SEC);
      this.slowMoTimer = Math.max(this.slowMoTimer, PARRY_SLOWMO_SEC);
      if (attacker && attacker.aiState !== "dead") {
        attacker.aiState = "staggered";
        attacker.staggerTimer = Math.max(attacker.staggerTimer, 1.6);
        attacker.stateTimer = attacker.staggerTimer;
        if (attacker.maxStagger > 0) {
          this.addEnemyStagger(attacker, Math.max(34, Math.ceil(attacker.maxStagger / 3)));
        }
      }
      this.pushEvent({
        kind: "atlan-perfect-dodge",
        position: { x: p.x, y: p.y + 6, z: p.z },
      });
      return "dodged";
    }

    const dmg = Math.max(1, Math.round(baseDamage * this.sliders.damageToPlayerScale));
    at.hullHp = Math.max(0, at.hullHp - dmg);
    at.specialCharge = 0;
    at.finisherReady = false;
    p.hp = at.hullHp;
    p.damageFlashTimer = 0.35;
    p.screenShake = Math.max(p.screenShake, 0.32);
    this.pushEvent({
      kind: "player-damage",
      amount: dmg,
      angleRad: 0,
    });
    if (at.hullHp <= 0) {
      this.mode = "defeat";
      this.pushEvent({ kind: "run-defeat" });
    }
    return "hit";
  }

  private spawnHazardZone(
    kind: "acid-pool" | "fissure-burn",
    x: number,
    z: number,
    radius: number,
    dps: number,
    life: number,
  ): void {
    const approxY = getBaseFloorY(z);
    resolveCircleArenaAndObstacles(
      x,
      z,
      approxY + 0.1,
      0.5,
      this.tmpXZ,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    const floorY = getBaseFloorY(this.tmpXZ.z);
    if (this.hazards.length >= MAX_HAZARDS) {
      this.hazards.shift();
    }
    this.hazards.push({
      id: this.nextEntityId++,
      kind,
      x: this.tmpXZ.x,
      y: floorY + 0.05,
      z: this.tmpXZ.z,
      radius,
      dps,
      life,
      maxLife: life,
    });
    if (kind === "acid-pool") {
      this.pushEvent({
        kind: "acid-pool-spawn",
        position: { x: this.tmpXZ.x, y: floorY + 0.1, z: this.tmpXZ.z },
      });
    }
  }

  private updateHazards(simDt: number): void {
    const p = this.player;
    let writeIdx = 0;

    for (let i = 0; i < this.hazards.length; i += 1) {
      const hz = this.hazards[i];
      if (!hz) continue;
      hz.life -= simDt;
      if (hz.life <= 0) {
        continue;
      }

      if (hz.kind === "acid-pool") {
        const dist = Math.hypot(p.x - hz.x, p.z - hz.z);
        if (dist <= hz.radius + PLAYER_RADIUS && p.y <= hz.y + 0.6) {
          this.hazardDamageAccum += hz.dps * simDt;
          if (this.hazardDamageAccum >= 4) {
            const chunk = Math.floor(this.hazardDamageAccum);
            this.hazardDamageAccum -= chunk;
            const scaled = Math.max(1, Math.round(chunk * this.sliders.damageToPlayerScale));
            this.applyDirectDamageToPlayer(scaled, hz.x, hz.z);
            if (this.mode !== "playing") {
              this.hazards[writeIdx] = hz;
              writeIdx += 1;
              this.hazards.length = writeIdx;
              return;
            }
          }
        }
      } else {
        // fissure-burn ticks damage on enemies standing in the burning crack
        for (let eIdx = 0; eIdx < this.enemies.length; eIdx += 1) {
          const e = this.enemies[eIdx];
          if (!e || e.aiState === "dead") continue;
          if (Math.hypot(e.x - hz.x, e.z - hz.z) <= hz.radius + e.radius) {
            e.burningTimer = Math.max(e.burningTimer, 0.5);
          }
        }
      }

      this.hazards[writeIdx] = hz;
      writeIdx += 1;
    }

    this.hazards.length = writeIdx;
  }

  private updateProjectiles(simDt: number): void {
    const p = this.player;
    let writeIdx = 0;

    for (let i = 0; i < this.projectiles.length; i += 1) {
      const proj = this.projectiles[i];
      if (!proj) continue;

      // Homing steering for holy-dagger rune projectiles
      if (proj.kind === "holy-dagger") {
        let nearest: MutableEnemy | null = null;
        let bestDist = 20;
        for (let eIdx = 0; eIdx < this.enemies.length; eIdx += 1) {
          const e = this.enemies[eIdx];
          if (!e || e.aiState === "dead") continue;
          const d = Math.hypot(e.x - proj.x, e.z - proj.z);
          if (d < bestDist) {
            bestDist = d;
            nearest = e;
          }
        }
        if (nearest) {
          const tx = nearest.x - proj.x;
          const ty = nearest.y + nearest.height * 0.55 - proj.y;
          const tz = nearest.z - proj.z;
          const len = Math.hypot(tx, ty, tz) || 1;
          proj.vx = (tx / len) * 32;
          proj.vy = (ty / len) * 32;
          proj.vz = (tz / len) * 32;
        }
      }

      // BFC arcane tendril zaps while in flight
      if (proj.kind === "bfc-bolt") {
        proj.zapTimer += simDt;
        if (proj.zapTimer >= 0.15) {
          proj.zapTimer = 0;
          for (let eIdx = 0; eIdx < this.enemies.length; eIdx += 1) {
            const e = this.enemies[eIdx];
            if (!e || e.aiState === "dead") continue;
            if (Math.hypot(e.x - proj.x, e.z - proj.z) <= 6.5 + e.radius) {
              this.applyDamageToEnemy(e, {
                rawDamage: 45,
                sourceKind: "bfc",
                armorHeatGain: 0.3,
                plasmaMultiplier: 2.0,
                demonDamageScale: this.sliders.damageToDemonsScale,
                upgradeMods: this.upgradeMods,
              });
            }
          }
        }
      }

      proj.x += proj.vx * simDt;
      proj.y += proj.vy * simDt;
      proj.z += proj.vz * simDt;
      proj.life -= simDt;

      const minZ = !this.zoneGate1Open
        ? ZONE_GATE_1_Z
        : !this.zoneGate2Open
          ? ZONE_GATE_2_Z
          : ZONE_3_MIN_Z;
      const maxZ = ZONE_1_MAX_Z;
      const halfW = getZoneHalfWidthAtZ(proj.z);
      const floorY = getBaseFloorY(proj.z);
      const inArenaXZ = Math.abs(proj.x) < halfW && proj.z > minZ && proj.z < maxZ;

      const hitObstacleOrBounds =
        proj.life <= 0 ||
        !inArenaXZ ||
        proj.y <= floorY + 0.1 ||
        proj.y > 22 ||
        pointHitsObstacle(proj.x, proj.y, proj.z, proj.radius * 0.6, this.brokenObstacleSet);

      if (hitObstacleOrBounds) {
        if (proj.kind === "acid-glob" && inArenaXZ) {
          this.spawnHazardZone(
            "acid-pool",
            proj.x,
            proj.z,
            ACID_POOL_RADIUS,
            ACID_POOL_DPS,
            ACID_POOL_LIFE_SEC,
          );
        } else if (proj.kind === "bfc-bolt") {
          this.detonateBfcBolt(proj);
        }
        if (
          proj.life > 0 &&
          proj.y <= 22 &&
          proj.kind !== "holy-dagger" &&
          proj.kind !== "turret-bolt" &&
          proj.kind !== "bfc-bolt"
        ) {
          const hitType = proj.y <= floorY + 0.1 ? "floor" : "wall";
          const pan = computeStereoPan(p.x, p.z, p.yaw, proj.x, proj.z);
          this.pushEvent({
            kind: "projectile-impact",
            projectileKind: proj.kind,
            position: { x: proj.x, y: Math.max(floorY + 0.1, proj.y), z: proj.z },
            hitType,
            pan,
          });
        }
        continue;
      }

      if (proj.fromPlayer || proj.kind === "reflected-surge") {
        let hitEnemy = false;
        for (let eIdx = 0; eIdx < this.enemies.length; eIdx += 1) {
          const enemy = this.enemies[eIdx];
          if (!enemy || enemy.aiState === "dead") continue;
          const distXZ = Math.hypot(proj.x - enemy.x, proj.z - enemy.z);
          if (
            distXZ <= enemy.radius + proj.radius + 0.3 &&
            proj.y >= enemy.y - 0.3 &&
            proj.y <= enemy.y + enemy.height + 0.4
          ) {
            if (proj.kind === "bfc-bolt") {
              this.detonateBfcBolt(proj);
            } else {
              if (proj.kind === "chainshot-ball" && proj.charged) {
                this.triggerPincushionIfNeeded(enemy);
              }
              const sourceKind: DamageResolutionInput["sourceKind"] =
                proj.kind === "reflected-surge"
                  ? "reflected"
                  : proj.kind === "chainshot-ball"
                    ? proj.charged
                      ? "chainshot-full"
                      : "ballistic"
                    : "rune";
              const res = this.applyDamageToEnemy(enemy, {
                rawDamage: proj.damage,
                sourceKind,
                armorHeatGain: proj.kind === "chainshot-ball" ? 0.45 : 0.15,
                plasmaMultiplier: 0,
                demonDamageScale: this.sliders.damageToDemonsScale,
                upgradeMods: this.upgradeMods,
              });
              if (proj.kind === "turret-bolt" && res.killed) {
                this.spawnPickup("health", enemy.x, enemy.z, 12);
              }
              if (!res.killed && proj.kind === "reflected-surge") {
                const isBossTier = enemy.tier === "boss" || enemy.tier === "titan";
                const staggerAmount = isBossTier
                  ? Math.max(34, Math.ceil(enemy.maxStagger / 3))
                  : 50;
                this.addEnemyStagger(enemy, staggerAmount);
              }
              if (
                !res.killed &&
                (proj.kind === "reflected-surge" || proj.kind === "chainshot-ball") &&
                enemy.aiState !== "embedded" &&
                enemy.aiState !== "dazed"
              ) {
                enemy.aiState = "staggered";
                enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.2);
                enemy.stateTimer = enemy.staggerTimer;
              }
              if (proj.kind === "reflected-surge" || proj.kind === "chainshot-ball") {
                const pan = computeStereoPan(p.x, p.z, p.yaw, proj.x, proj.z);
                this.pushEvent({
                  kind: "projectile-impact",
                  projectileKind: proj.kind,
                  position: { x: proj.x, y: proj.y, z: proj.z },
                  hitType: "enemy",
                  pan,
                });
              }
            }
            hitEnemy = true;
            break;
          }
        }
        if (!hitEnemy) {
          this.projectiles[writeIdx] = proj;
          writeIdx += 1;
        }
      } else {
        const hitRadius = this.simMode === "atlan" ? PLAYER_RADIUS * 3.0 : PLAYER_RADIUS;
        const hitHeight = this.simMode === "atlan" ? 12 : PLAYER_EYE_HEIGHT + 0.4;
        const distXZ = Math.hypot(proj.x - p.x, proj.z - p.z);
        if (
          distXZ <= hitRadius + proj.radius + 0.25 &&
          proj.y >= p.y - 0.1 &&
          proj.y <= p.y + hitHeight
        ) {
          if (this.simMode === "atlan") {
            const atlanOutcome = this.resolveAtlanIncomingStrike(null, proj.damage);
            if (atlanOutcome === "hit") {
              const pan = computeStereoPan(p.x, p.z, p.yaw, proj.x, proj.z);
              this.pushEvent({
                kind: "projectile-impact",
                projectileKind: proj.kind,
                position: { x: proj.x, y: proj.y, z: proj.z },
                hitType: "player",
                pan,
              });
            }
          } else {
            const outcome = this.resolveIncomingAttack({
              sourceX: proj.x,
              sourceY: proj.y,
              sourceZ: proj.z,
              damage: proj.damage,
              isGreenSurge: proj.kind === "green-surge",
              projectile: proj,
            });
            if (outcome === "parried") {
              this.projectiles[writeIdx] = proj;
              writeIdx += 1;
            } else {
              if (proj.kind === "acid-glob") {
                this.spawnHazardZone(
                  "acid-pool",
                  proj.x,
                  proj.z,
                  ACID_POOL_RADIUS,
                  ACID_POOL_DPS,
                  ACID_POOL_LIFE_SEC,
                );
              }
              const pan = computeStereoPan(p.x, p.z, p.yaw, proj.x, proj.z);
              this.pushEvent({
                kind: "projectile-impact",
                projectileKind: proj.kind,
                position: { x: proj.x, y: proj.y, z: proj.z },
                hitType: outcome === "blocked" ? "shield" : "player",
                pan,
              });
            }
          }
          if (this.mode !== "playing") {
            this.projectiles.length = writeIdx;
            return;
          }
        } else {
          this.projectiles[writeIdx] = proj;
          writeIdx += 1;
        }
      }
    }

    this.projectiles.length = writeIdx;
  }

  private detonateBfcBolt(proj: MutableProjectile): void {
    this.player.screenShake = Math.max(this.player.screenShake, 0.45);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || e.aiState === "dead") continue;
      if (Math.hypot(e.x - proj.x, e.z - proj.z) <= 8.5 + e.radius) {
        this.applyDamageToEnemy(e, {
          rawDamage: proj.damage,
          sourceKind: "bfc",
          armorHeatGain: 1.0,
          plasmaMultiplier: 2.5,
          demonDamageScale: this.sliders.damageToDemonsScale,
          upgradeMods: this.upgradeMods,
        });
      }
    }
  }

  private spawnPickup(
    kind: PickupKind,
    x: number,
    z: number,
    amount: number,
    initialSpawnAge = 0,
  ): number {
    const approxY = getBaseFloorY(z);
    resolveCircleArenaAndObstacles(
      x,
      z,
      approxY + 0.35,
      0.35,
      this.tmpXZ,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    const floorY = getBaseFloorY(this.tmpXZ.z);
    if (this.pickups.length >= MAX_PICKUPS) {
      this.pickups.shift();
    }
    const id = this.nextEntityId++;
    this.pickups.push({
      id,
      kind,
      x: this.tmpXZ.x,
      y: floorY,
      z: this.tmpXZ.z,
      amount,
      life: PICKUP_LIFETIME_SEC,
      bobPhase: (id * 1.37) % (Math.PI * 2),
      floorY,
      spawnAge: initialSpawnAge,
      vacuuming: false,
    });
    return id;
  }

  private canUsePickup(kind: PickupKind): boolean {
    const p = this.player;
    switch (kind) {
      case "health":
        return p.hp < p.maxHp;
      case "armor":
        return p.armor < p.maxArmor;
      case "shells":
        return p.ammo.shells < p.ammo.maxShells;
      case "universal-ammo":
        return (
          p.ammo.shells < p.ammo.maxShells ||
          p.ammo.spikes < p.ammo.maxSpikes ||
          p.ammo.cells < p.ammo.maxCells ||
          p.ammo.cores < p.ammo.maxCores
        );
      case "life-sigil":
        return this.currencies.lifeSigils < this.currencies.maxLifeSigils;
      case "gold":
      case "ruby":
      case "wraithstone":
      case "demonic-essence":
        return true;
    }
  }

  private collectPickup(pk: MutablePickup): number {
    const p = this.player;
    switch (pk.kind) {
      case "health": {
        const gained = Math.min(p.maxHp - p.hp, pk.amount);
        p.hp += gained;
        return gained;
      }
      case "armor": {
        const gained = Math.min(p.maxArmor - p.armor, pk.amount);
        p.armor += gained;
        return gained;
      }
      case "shells": {
        const gained = Math.min(p.ammo.maxShells - p.ammo.shells, pk.amount);
        p.ammo.shells += gained;
        this.syncPlayerMirrors();
        return gained;
      }
      case "universal-ammo": {
        const frac = clamp(pk.amount / 100, 0.1, 1);
        const before = p.ammo.shells + p.ammo.spikes + p.ammo.cells + p.ammo.cores;
        const refilled = refillUniversalAmmo(p.ammo, frac);
        Object.assign(p.ammo, refilled);
        this.syncPlayerMirrors();
        const after = p.ammo.shells + p.ammo.spikes + p.ammo.cells + p.ammo.cores;
        return Math.max(0, after - before);
      }
      case "gold":
        this.currencies.gold += pk.amount;
        return pk.amount;
      case "ruby":
        this.currencies.rubies += pk.amount;
        return pk.amount;
      case "wraithstone":
        this.currencies.wraithstones += pk.amount;
        return pk.amount;
      case "life-sigil": {
        const gained = Math.min(
          this.currencies.maxLifeSigils - this.currencies.lifeSigils,
          pk.amount,
        );
        this.currencies.lifeSigils += gained;
        return gained;
      }
      case "demonic-essence": {
        this.currencies.essenceCount += pk.amount;
        this.applyEssenceProgressionCaps(true);
        return pk.amount;
      }
    }
  }

  private applyEssenceProgressionCaps(healDifference: boolean): void {
    const p = this.player;
    const caps = applyDemonicEssenceCaps(this.currencies.essenceCount);
    const hpDiff = Math.max(0, caps.maxHp - p.maxHp);
    const armorDiff = Math.max(0, caps.maxArmor - p.maxArmor);
    p.maxHp = caps.maxHp;
    p.maxArmor = caps.maxArmor;
    if (healDifference) {
      p.hp = Math.min(p.maxHp, p.hp + hpDiff);
      p.armor = Math.min(p.maxArmor, p.armor + armorDiff);
    }
    const scaledMaxShells = Math.round(BASE_AMMO_CAPS.shells * caps.ammoCapScale);
    const scaledMaxSpikes = Math.round(BASE_AMMO_CAPS.spikes * caps.ammoCapScale);
    const scaledMaxCells = Math.round(BASE_AMMO_CAPS.cells * caps.ammoCapScale);
    const scaledMaxCores = Math.round(BASE_AMMO_CAPS.cores * caps.ammoCapScale);
    const scaledMaxBfc = Math.max(
      BASE_AMMO_CAPS.bfcBolts,
      Math.round(BASE_AMMO_CAPS.bfcBolts * caps.ammoCapScale),
    );

    p.ammo.maxShells = scaledMaxShells;
    p.ammo.maxSpikes = scaledMaxSpikes;
    p.ammo.maxCells = scaledMaxCells;
    p.ammo.maxCores = scaledMaxCores;
    p.ammo.maxBfcBolts = scaledMaxBfc;
    if (healDifference) {
      Object.assign(p.ammo, refillUniversalAmmo(p.ammo, 0.2));
    }
    this.syncPlayerMirrors();
  }

  private updatePickups(rawDt: number, simDt: number): void {
    const p = this.player;
    let writeIdx = 0;

    for (let i = 0; i < this.pickups.length; i += 1) {
      const pk = this.pickups[i];
      if (!pk) continue;

      pk.bobPhase += rawDt * 2.6;
      pk.spawnAge += simDt;
      pk.life -= simDt;
      if (pk.life <= 0) {
        continue;
      }

      let hopY = 0;
      if (pk.spawnAge < PICKUP_HOP_DURATION_SEC) {
        const tHop = clamp(pk.spawnAge / PICKUP_HOP_DURATION_SEC, 0, 1);
        hopY = 4 * tHop * (1 - tHop) * PICKUP_HOP_PEAK_Y;
      }

      const dx = p.x - pk.x;
      const dz = p.z - pk.z;
      const dist = Math.hypot(dx, dz);
      const usable = this.canUsePickup(pk.kind);

      if (usable && dist <= PICKUP_VACUUM_RADIUS && dist > 1e-4) {
        pk.vacuuming = true;
        const tDist = clamp(1 - dist / PICKUP_VACUUM_RADIUS, 0, 1);
        const pullSpeed =
          PICKUP_VACUUM_MIN_SPEED + (PICKUP_VACUUM_MAX_SPEED - PICKUP_VACUUM_MIN_SPEED) * tDist;
        const pull = Math.min(dist, pullSpeed * simDt);
        pk.x += (dx / dist) * pull;
        pk.z += (dz / dist) * pull;
        pk.floorY = getBaseFloorY(pk.z);
        const postVacuumDist = Math.hypot(p.x - pk.x, p.z - pk.z);
        const tLift = clamp(1 - postVacuumDist / PICKUP_VACUUM_RADIUS, 0, 1);
        const baseY = pk.floorY + hopY;
        const targetChestY = p.y + 1.05;
        pk.y = baseY + (targetChestY - baseY) * tLift;
      } else {
        pk.vacuuming = false;
        pk.floorY = getBaseFloorY(pk.z);
        pk.y = pk.floorY + hopY;
      }

      const postDist = Math.hypot(p.x - pk.x, p.z - pk.z);
      if (usable && postDist <= PICKUP_COLLECT_RADIUS) {
        const gained = this.collectPickup(pk);
        if (gained > 0) {
          this.pushEvent({
            kind: "pickup-collected",
            pickupKind: pk.kind,
            amount: gained,
            position: { x: pk.x, y: pk.y + 0.5, z: pk.z },
          });
        }
        continue;
      }

      this.pickups[writeIdx] = pk;
      writeIdx += 1;
    }

    this.pickups.length = writeIdx;
  }

  private updateAntiSoftlockReinforcements(simDt: number): void {
    if (!this.autoAdvanceArmed || this.simMode !== "infantry") {
      return;
    }
    this.sinceLastAntiSoftlockSpawnSec += simDt;
    const activeAmmo = getAmmoForWeapon(this.player.ammo, this.player.equippedWeapon);
    const ammoRatio = activeAmmo.max > 0 ? activeAmmo.current / activeAmmo.max : 1;
    const hpRatio = this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1;
    const reinforcements = computeAntiSoftlockFodderSpawns(
      this.wave,
      this.enemies,
      hpRatio,
      ammoRatio,
      this.sinceLastAntiSoftlockSpawnSec,
    );
    if (reinforcements.length > 0) {
      this.sinceLastAntiSoftlockSpawnSec = 0;
      for (let i = 0; i < reinforcements.length; i += 1) {
        const entry = reinforcements[i];
        if (!entry) continue;
        this.spawnEnemyInternal(entry.kind, entry.x, entry.z, "advance", null, this.enemies.length);
      }
    }
  }

  private cleanupDeadEnemiesAndAdvanceWave(simDt: number): void {
    let writeIdx = 0;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (enemy && enemy.aiState !== "dead") {
        this.enemies[writeIdx] = enemy;
        writeIdx += 1;
      }
    }
    this.enemies.length = writeIdx;

    if (this.mode !== "playing" || !this.autoAdvanceArmed || this.enemies.length > 0) {
      return;
    }

    // Wave 1 cleared on Outer Rainy Viaduct: arm breachable Iron Siege Gate (z = +18)
    if (this.wave === 1 && !this.zoneGate1Open) {
      if (!this.zoneGate1Breachable) {
        this.zoneGate1Breachable = true;
        this.zoneGate1AutoOpenTimer = ZONE_GATE_1_AUTO_OPEN_SEC;
        return;
      }
      this.zoneGate1AutoOpenTimer = Math.max(0, this.zoneGate1AutoOpenTimer - simDt);
      if (
        this.player.z <= ZONE_GATE_1_Z + ZONE_GATE_1_TOUCH_BREACH_DIST ||
        this.zoneGate1AutoOpenTimer <= 0
      ) {
        this.breachGate1();
      }
      return;
    }

    if (this.wave < TOTAL_WAVES) {
      if (this.wave === 3) {
        this.openGate2();
      }
      this.wave += 1;
      this.sinceLastAntiSoftlockSpawnSec = 0;
      this.spawnWaveEntities(this.wave);
      this.emitWaveStarted(this.wave);
    } else {
      this.mode = "victory";
      this.pushEvent({ kind: "run-victory" });
    }
  }

  private enterAtlanWave(): void {
    this.simMode = "atlan";
    this.zoneGate1Open = true;
    this.zoneGate2Open = true;
    this.zoneGate1Breachable = false;
    this.zoneGate1AutoOpenTimer = 0;
    this.weaponWheelOpen = false;
    this.weaponWheelOpenedByInput = false;
    this.atlan = this.createDefaultAtlan();
    this.atlan.active = true;
    this.player.hp = ATLAN_MAX_HULL_HP;
    this.player.maxHp = ATLAN_MAX_HULL_HP;
    this.setPlayerPose(
      ATLAN_PLAYER_START_POS.x,
      ATLAN_PLAYER_START_POS.y,
      ATLAN_PLAYER_START_POS.z,
      PLAYER_START_YAW,
      0,
    );
  }

  private spawnWaveEntities(waveNumber: number): void {
    this.syncZoneGatesForWave(waveNumber);
    if (waveNumber >= 5) {
      this.enterAtlanWave();
    } else {
      this.simMode = "infantry";
      this.atlan.active = false;
    }

    const entries = ENCOUNTER_WAVES[waveNumber - 1] ?? [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;
      const id = this.spawnEnemyInternal(
        entry.kind,
        entry.x,
        entry.z,
        "advance",
        entry.moraleLinkGroupId ?? null,
        i,
      );
      if (entry.kind === "hell-titan") {
        this.atlan.titanId = id;
      }
    }
    this.autoAdvanceArmed = true;
  }

  private spawnEnemyInternal(
    kind: EnemyKind,
    x: number,
    z: number,
    aiState: EnemyAiState,
    moraleLinkGroupId: number | null,
    indexHint: number,
  ): number {
    if (this.enemies.length >= MAX_ENEMIES) {
      return -1;
    }
    const id = this.nextEntityId++;
    const base = createEnemyState(id, kind, x, z, aiState, moraleLinkGroupId, indexHint);
    const mutable: MutableEnemy = {
      ...base,
      yaw: Math.atan2(this.player.x - base.x, this.player.z - base.z),
      attackCycle: kind === "hell-knight" ? 0 : indexHint % 2,
      strafeSign: indexHint % 2 === 0 ? 1 : -1,
      embedDamageAccum: 0,
    };
    this.enemies.push(mutable);
    this.autoAdvanceArmed = true;
    return id;
  }

  private spawnProjectileInternal(
    kind: ProjectileKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    ownerEnemyId: number | null,
    damageOverride?: number,
    fromPlayer = false,
    charged = false,
    radiusOverride?: number,
  ): number {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    const id = this.nextEntityId++;
    const radius =
      radiusOverride !== undefined
        ? radiusOverride
        : kind === "bfc-bolt"
          ? 0.55
          : kind === "chainshot-ball"
            ? 0.42
            : kind === "red-fire"
              ? 0.34
              : 0.38;
    const damage =
      damageOverride !== undefined
        ? damageOverride
        : kind === "reflected-surge"
          ? Math.round(IMP_PROJECTILE_DAMAGE * PARRY_REFLECT_MULTIPLIER)
          : IMP_PROJECTILE_DAMAGE;

    this.projectiles.push({
      id,
      kind,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      radius,
      damage,
      life: kind === "bfc-bolt" ? 5.0 : 4.0,
      ownerEnemyId,
      fromPlayer: fromPlayer || kind === "reflected-surge",
      charged,
      zapTimer: 0,
    });
    return id;
  }

  private updatePortraitMood(): void {
    const p = this.player;
    let mood: SlayerPortraitMood = "neutral";
    if (this.mode === "victory") {
      mood = "victory";
    } else if (p.parryFlashTimer > 0) {
      mood = "parry";
    } else if (p.damageFlashTimer > 0) {
      mood = "hurt";
    } else if (p.hp <= p.maxHp * 0.25) {
      mood = "critical";
    } else if (
      p.muzzleFlashTimer > 0 ||
      p.weaponRecoil > 0.35 ||
      p.meleeAnimTimer > 0 ||
      p.gloryStrikeTimer > 0
    ) {
      mood = "firing";
    } else if (p.hp < p.maxHp * 0.5) {
      mood = "bruised";
    }
    p.portraitMood = mood;
  }

  // --- Progression, Equipment & Live Difficulty Slider APIs ---

  public equipWeapon(weaponId: WeaponId, instant = false): void {
    const p = this.player;
    if (p.equippedWeapon === weaponId) {
      return;
    }
    const isVariant = WEAPON_DEFS[p.equippedWeapon].variantPair === weaponId;
    p.previousWeapon = p.equippedWeapon;
    p.equippedWeapon = weaponId;
    p.chainshotCharge = 0;
    const duration = isVariant ? WEAPON_SWAP_VARIANT_SEC : WEAPON_SWAP_CROSS_SEC;
    p.weaponSwapDuration = duration;
    p.weaponSwapTimer = instant ? 0 : duration;
    if (instant) {
      p.weaponCooldown = 0;
    }
    this.syncPlayerMirrors();
  }

  public equipMelee(meleeId: MeleeWeaponId): void {
    const p = this.player;
    if (!this.unlockedMeleesList.includes(meleeId)) {
      this.unlockedMeleesList.push(meleeId);
    }
    p.equippedMelee = meleeId;
    const def = MELEE_DEFS[meleeId];
    const bonus =
      meleeId === "gauntlet"
        ? this.upgradeMods.gauntletBonusCharges
        : meleeId === "dreadmace"
          ? this.upgradeMods.dreadmaceBonusCharges
          : 0;
    p.maxMeleeCharges = def.baseMaxCharges + bonus;
    p.meleeCharges = Math.min(p.meleeCharges, p.maxMeleeCharges);
    p.meleeAnimDuration = def.animSec;
    p.meleeComboStep = 0;
  }

  public equipRune(runeId: ShieldRuneId): void {
    this.player.equippedRune = runeId;
  }

  public setWeaponWheelOpen(open: boolean): void {
    if (this.simMode !== "infantry") {
      this.weaponWheelOpen = false;
      this.weaponWheelOpenedByInput = false;
      return;
    }
    this.weaponWheelOpen = open;
    this.weaponWheelOpenedByInput = false;
  }

  public openShrine(): boolean {
    if (this.simMode !== "infantry") {
      return false;
    }
    if (this.mode !== "playing" && this.mode !== "shrine" && this.mode !== "paused") {
      return false;
    }
    this.mode = "shrine";
    this.weaponWheelOpen = false;
    this.weaponWheelOpenedByInput = false;
    return true;
  }

  public closeShrine(): void {
    if (this.mode === "shrine") {
      this.mode = "playing";
    }
  }

  public buyShrineUpgrade(id: ShrineUpgradeId): boolean {
    const res = purchaseShrineUpgrade(id, this.currencies, this.purchasedUpgradesSet);
    if (!res.ok) {
      return false;
    }
    Object.assign(this.currencies, res.currencies);
    this.purchasedUpgradesSet.add(id);
    this.purchasedUpgradesList.push(id);
    this.upgradeMods = computeUpgradeModifiers(this.purchasedUpgradesSet);

    const p = this.player;
    if (id === "shield-steadfast") {
      p.maxShieldHp = SHIELD_MAX_HP + this.upgradeMods.bonusMaxShieldHp;
      p.shieldHp = Math.min(p.maxShieldHp, p.shieldHp + 50);
    } else if (id === "gauntlet-fourth-charge") {
      if (p.equippedMelee === "gauntlet") {
        p.maxMeleeCharges =
          MELEE_DEFS.gauntlet.baseMaxCharges + this.upgradeMods.gauntletBonusCharges;
        p.meleeCharges = Math.min(p.maxMeleeCharges, p.meleeCharges + 1);
      }
    } else if (id === "unlock-flail") {
      this.equipMelee("flail");
      p.meleeCharges = p.maxMeleeCharges;
    } else if (id === "unlock-dreadmace") {
      this.equipMelee("dreadmace");
      p.meleeCharges = p.maxMeleeCharges;
    } else if (id === "melee-capstone") {
      if (p.equippedMelee === "dreadmace") {
        p.maxMeleeCharges =
          MELEE_DEFS.dreadmace.baseMaxCharges + this.upgradeMods.dreadmaceBonusCharges;
        p.meleeCharges = Math.min(p.maxMeleeCharges, p.meleeCharges + 1);
      }
    }

    this.pushEvent({ kind: "shrine-upgrade", upgradeId: id });
    return true;
  }

  public setSliders(partial: Partial<DifficultySliders>): DifficultySliders {
    this.sliders = sanitizeDifficultySliders({
      ...this.sliders,
      ...partial,
      preset: partial.preset ?? "custom",
    });
    return this.sliders;
  }

  public changeSlider(key: DifficultySliderKey, delta: number): DifficultySliders {
    this.sliders = stepDifficultySlider(this.sliders, key, delta);
    return this.sliders;
  }

  public applyDifficultyPreset(preset: Exclude<DifficultyPresetId, "custom">): DifficultySliders {
    this.sliders = { ...DIFFICULTY_PRESETS[preset] };
    return this.sliders;
  }

  public grantCurrencies(
    gold: number,
    rubies: number,
    wraithstones: number,
    lifeSigils?: number,
  ): void {
    this.currencies.gold = Math.max(0, Math.floor(finiteOrZero(gold)));
    this.currencies.rubies = Math.max(0, Math.floor(finiteOrZero(rubies)));
    this.currencies.wraithstones = Math.max(0, Math.floor(finiteOrZero(wraithstones)));
    if (lifeSigils !== undefined) {
      this.currencies.lifeSigils = clamp(
        Math.floor(finiteOrZero(lifeSigils)),
        0,
        this.currencies.maxLifeSigils,
      );
    }
  }

  // --- Deterministic Debug & Showcase Helpers ---

  public setPlayerPose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    const cleanX = finiteOrZero(x);
    const cleanZ = finiteOrZero(z);
    // Teleporting into Zone 2 or Zone 3 automatically unlocks the required siege gate(s)
    if (cleanZ < ZONE_GATE_2_Z) {
      this.zoneGate1Open = true;
      this.zoneGate2Open = true;
      this.zoneGate1Breachable = false;
      this.zoneGate1AutoOpenTimer = 0;
    } else if (cleanZ < ZONE_GATE_1_Z) {
      this.zoneGate1Open = true;
      this.zoneGate1Breachable = false;
      this.zoneGate1AutoOpenTimer = 0;
    }
    const approxY = Math.max(getBaseFloorY(cleanZ), finiteOrZero(y));
    resolveCircleArenaAndObstacles(
      cleanX,
      cleanZ,
      approxY,
      PLAYER_RADIUS,
      this.player,
      this.brokenObstacleSet,
      this.getZoneGates(),
    );
    const baseFloorY = getBaseFloorY(this.player.z);
    const cleanY = Math.max(baseFloorY, finiteOrZero(y));
    this.player.y = cleanY;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.yaw = normalizeAngle(finiteOrZero(yaw));
    this.player.pitch = clamp(finiteOrZero(pitch), -MAX_PITCH_RAD, MAX_PITCH_RAD);
    const supportY = getSupportFloorY(
      this.player.x,
      this.player.z,
      cleanY,
      PLAYER_RADIUS,
      this.brokenObstacleSet,
    );
    this.player.grounded = cleanY <= supportY + 0.01;
    this.refreshHudMetadata();
  }

  public goToZone(zone: SiegeZoneId): void {
    this.mode = "playing";
    if (zone === "viaduct") {
      this.simMode = "infantry";
      this.atlan.active = false;
      this.zoneGate1Open = false;
      this.zoneGate2Open = false;
      this.zoneGate1Breachable = false;
      this.zoneGate1AutoOpenTimer = 0;
      this.setPlayerPose(
        PLAYER_START_POS.x,
        PLAYER_START_POS.y,
        PLAYER_START_POS.z,
        PLAYER_START_YAW,
        0,
      );
    } else if (zone === "courtyard") {
      this.simMode = "infantry";
      this.atlan.active = false;
      this.zoneGate1Open = true;
      this.zoneGate2Open = false;
      this.zoneGate1Breachable = false;
      this.zoneGate1AutoOpenTimer = 0;
      this.setPlayerPose(COURTYARD_SPAWN_X, 0, 10.5, PLAYER_START_YAW, 0);
    } else if (zone === "citadel") {
      this.simMode = "infantry";
      this.atlan.active = false;
      this.zoneGate1Open = true;
      this.zoneGate2Open = true;
      this.zoneGate1Breachable = false;
      this.zoneGate1AutoOpenTimer = 0;
      this.setPlayerPose(
        BOSS_PIT_PLAYER_START_POS.x,
        BOSS_PIT_PLAYER_START_POS.y,
        BOSS_PIT_PLAYER_START_POS.z,
        PLAYER_START_YAW,
        -0.04,
      );
    } else {
      this.startAtlanShowcase();
    }
    this.refreshHudMetadata();
  }

  public setPlayerVitals(hp: number, armor?: number, shells?: number, shieldHp?: number): void {
    const p = this.player;
    p.hp = clamp(finiteOrZero(hp), 0, p.maxHp);
    if (this.simMode === "atlan") {
      this.atlan.hullHp = clamp(finiteOrZero(hp), 0, this.atlan.maxHullHp);
    }
    if (armor !== undefined) {
      p.armor = clamp(finiteOrZero(armor), 0, p.maxArmor);
    }
    if (shells !== undefined) {
      p.ammo.shells = clamp(finiteOrZero(shells), 0, p.ammo.maxShells);
    }
    if (shieldHp !== undefined) {
      p.shieldHp = clamp(finiteOrZero(shieldHp), 0, p.maxShieldHp);
    }
    this.syncPlayerMirrors();
    this.updatePortraitMood();
  }

  public spawnEnemy(
    kind: EnemyKind,
    x: number,
    z: number,
    aiState: EnemyAiState = "advance",
    moraleLinkGroupId: number | null = null,
  ): number {
    return this.spawnEnemyInternal(
      kind,
      finiteOrZero(x),
      finiteOrZero(z),
      aiState,
      moraleLinkGroupId,
      this.enemies.length,
    );
  }

  public spawnProjectile(
    kind: ProjectileKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    damage?: number,
  ): number {
    return this.spawnProjectileInternal(
      kind,
      finiteOrZero(x),
      finiteOrZero(y),
      finiteOrZero(z),
      finiteOrZero(vx),
      finiteOrZero(vy),
      finiteOrZero(vz),
      null,
      damage,
      kind === "reflected-surge" ||
        kind === "chainshot-ball" ||
        kind === "bfc-bolt" ||
        kind === "holy-dagger" ||
        kind === "turret-bolt",
      false,
    );
  }

  public spawnPickupDebug(kind: PickupKind, x: number, z: number, amount?: number): number {
    const defaultAmount =
      kind === "health"
        ? 25
        : kind === "armor"
          ? 15
          : kind === "shells"
            ? 4
            : kind === "universal-ammo"
              ? 35
              : kind === "gold"
                ? 50
                : 1;
    const cleanAmount =
      amount !== undefined && Number.isFinite(amount) && amount > 0
        ? Math.floor(amount)
        : defaultAmount;
    return this.spawnPickup(
      kind,
      finiteOrZero(x),
      finiteOrZero(z),
      cleanAmount,
      PICKUP_HOP_DURATION_SEC,
    );
  }

  public clearPickups(): void {
    this.pickups.length = 0;
  }

  public emitShowcaseEvent(event: SimEvent): void {
    this.pushEvent(event);
  }

  public clearEnemiesAndProjectiles(): void {
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.pickups.length = 0;
    this.hazards.length = 0;
    if (this.thrownShield.active) {
      this.thrownShield = this.createDefaultThrownShield();
      this.thrownHitEnemyIds.clear();
      this.player.shieldState = "ready";
    }
    this.autoAdvanceArmed = false;
    this.refreshHudMetadata();
  }

  public triggerParryShowcase(): void {
    this.mode = "playing";
    const p = this.player;
    if (this.thrownShield.active) {
      this.thrownShield = this.createDefaultThrownShield();
      this.thrownHitEnemyIds.clear();
    }
    p.shieldState = "blocking";
    p.shieldRaiseProgress = 1;
    p.shieldHp = p.maxShieldHp;
    p.parryWindowTimer = 0;
    p.parryFlashTimer = 0.25;
    p.meleeCharges = p.maxMeleeCharges;
    p.meleeRechargeProgress = 0;
    p.runeCooldownTimer = 0;
    this.parriesCount += 1;
    this.score += PARRY_SCORE_BONUS;
    this.slowMoTimer = PARRY_SLOWMO_SEC;
    this.timeScale = this.sliders.gameSpeed * PARRY_SLOWMO_SCALE;

    const dir = lookDirection(p.yaw, p.pitch);
    const impactPos: Vec3 = {
      x: p.x + dir.x * 2.4,
      y: p.y + PLAYER_EYE_HEIGHT - 0.15 + dir.y * 2.4,
      z: p.z + dir.z * 2.4,
    };
    this.spawnProjectileInternal(
      "reflected-surge",
      impactPos.x + dir.x * 0.8,
      impactPos.y + dir.y * 0.8,
      impactPos.z + dir.z * 0.8,
      dir.x * REFLECTED_PROJECTILE_SPEED,
      dir.y * REFLECTED_PROJECTILE_SPEED,
      dir.z * REFLECTED_PROJECTILE_SPEED,
      null,
      Math.round(IMP_PROJECTILE_DAMAGE * PARRY_REFLECT_MULTIPLIER),
      true,
      false,
    );
    this.pushEvent({
      kind: "shield-parry",
      position: impactPos,
      reflected: true,
      heavy: false,
    });
    this.triggerShieldRuneOnParry({ x: p.x, y: p.y + PLAYER_EYE_HEIGHT - 0.15, z: p.z }, impactPos);
    this.updatePortraitMood();
  }

  public triggerShieldCharge(): void {
    if (this.mode !== "playing" || this.simMode !== "infantry") {
      return;
    }
    this.player.shieldCharge.cooldown = 0;
    this.startShieldCharge();
  }

  public triggerGloryStrike(): boolean {
    if (this.mode !== "playing" || this.simMode !== "infantry") {
      return false;
    }
    this.updateGloryLockTarget();
    const targetId = this.player.gloryLockTargetId;
    if (targetId === null) {
      return false;
    }
    const target = this.enemies.find((e) => e.id === targetId);
    if (!target) {
      return false;
    }
    return this.executeGloryStrike(target);
  }

  public superheatEnemy(enemyId: number): void {
    const enemy = this.enemies.find((e) => e.id === enemyId && e.aiState !== "dead");
    if (!enemy) {
      return;
    }
    if (enemy.maxMetalArmor <= 0) {
      enemy.maxMetalArmor = 100;
    }
    if (enemy.metalArmor <= 0) {
      enemy.metalArmor = enemy.maxMetalArmor;
    }
    enemy.armorHeat = 1;
    enemy.superheated = true;
    this.pushEvent({
      kind: "armor-superheated",
      position: { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z },
    });
  }

  public dazeEnemy(enemyId: number): void {
    const enemy = this.enemies.find((e) => e.id === enemyId && e.aiState !== "dead");
    if (!enemy) {
      return;
    }
    enemy.aiState = "dazed";
    enemy.dazeTimer = DAZE_BASE_DURATION_SEC * this.sliders.dazeDurationScale;
    enemy.stateTimer = enemy.dazeTimer;
    this.updateGloryLockTarget();
  }

  public startLeaderWave(): void {
    this.mode = "playing";
    this.forceWave(3);
  }

  public startBossShowcase(): void {
    this.mode = "playing";
    this.forceWave(4);
    this.setPlayerPose(
      BOSS_PIT_PLAYER_START_POS.x,
      BOSS_PIT_PLAYER_START_POS.y,
      BOSS_PIT_PLAYER_START_POS.z,
      PLAYER_START_YAW,
      -0.04,
    );
    this.equipWeapon("accelerator", true);
    this.spawnHazardZone(
      "acid-pool",
      -3.8,
      -39.5,
      ACID_POOL_RADIUS,
      ACID_POOL_DPS,
      ACID_POOL_LIFE_SEC,
    );
    this.spawnHazardZone(
      "acid-pool",
      4.2,
      -41.0,
      ACID_POOL_RADIUS,
      ACID_POOL_DPS,
      ACID_POOL_LIFE_SEC,
    );
    this.refreshHudMetadata();
  }

  public startAtlanShowcase(): void {
    this.mode = "playing";
    this.forceWave(5);
    this.setPlayerPose(
      ATLAN_PLAYER_START_POS.x,
      ZONE_3_BASIN_FLOOR_Y,
      ATLAN_PLAYER_START_POS.z,
      PLAYER_START_YAW,
      -0.14,
    );
    this.refreshHudMetadata();
  }

  public forceWave(wave: number): void {
    this.worldRevision += 1;
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.timeScale = this.sliders.gameSpeed;
    const targetWave = clamp(Math.floor(finiteOrZero(wave)), 1, TOTAL_WAVES);
    this.wave = targetWave;
    this.clearEnemiesAndProjectiles();
    this.spawnWaveEntities(targetWave);
    if (targetWave === 1 && this.player.z < ZONE_GATE_1_Z + PLAYER_RADIUS) {
      this.setPlayerPose(
        PLAYER_START_POS.x,
        PLAYER_START_POS.y,
        PLAYER_START_POS.z,
        PLAYER_START_YAW,
        0,
      );
      this.syncZoneGatesForWave(1);
    } else if (
      (targetWave === 2 || targetWave === 3) &&
      (this.player.z < ZONE_GATE_2_Z + PLAYER_RADIUS || this.player.z > ZONE_GATE_1_Z)
    ) {
      this.setPlayerPose(COURTYARD_SPAWN_X, 0, COURTYARD_SPAWN_Z, PLAYER_START_YAW, 0);
      this.syncZoneGatesForWave(targetWave);
    } else if (targetWave === 4 && this.player.z > ZONE_GATE_1_Z) {
      this.setPlayerPose(
        BOSS_PIT_PLAYER_START_POS.x,
        BOSS_PIT_PLAYER_START_POS.y,
        BOSS_PIT_PLAYER_START_POS.z,
        PLAYER_START_YAW,
        -0.04,
      );
    }
    this.emitWaveStarted(targetWave);
    this.refreshHudMetadata();
    this.updatePortraitMood();
  }

  public forceOutcome(outcome: "victory" | "defeat"): void {
    if (outcome === "victory") {
      this.mode = "victory";
      this.wave = TOTAL_WAVES;
      this.enemies.length = 0;
      this.projectiles.length = 0;
      this.pushEvent({ kind: "run-victory" });
    } else {
      this.mode = "defeat";
      this.player.hp = 0;
      if (this.simMode === "atlan") {
        this.atlan.hullHp = 0;
      }
      this.pushEvent({ kind: "run-defeat" });
    }
    this.updatePortraitMood();
  }

  public resetVisualPhase(): void {
    this.visualClockSec = 0;
    this.player.stridePhase = 0;
    this.player.weaponRecoil = 0;
    this.player.shotgunRecoil = 0;
    this.player.screenShake = 0;
    this.thrownShield.spinAngle = 0;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      if (enemy) {
        enemy.walkPhase = 0;
      }
    }
    for (let i = 0; i < this.pickups.length; i += 1) {
      const pk = this.pickups[i];
      if (pk) {
        pk.bobPhase = 0;
        pk.spawnAge = PICKUP_HOP_DURATION_SEC;
        pk.floorY = getBaseFloorY(pk.z);
        pk.y = pk.floorY;
        pk.vacuuming = false;
      }
    }
  }
}
