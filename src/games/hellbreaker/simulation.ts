import {
  ARENA_HALF_SIZE,
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  GRAVITY,
  HEAVY_LANDING_RADIUS,
  HEAVY_LANDING_STAGGER_SEC,
  HEAVY_LANDING_VY,
  IMP_HEIGHT,
  IMP_MAX_HP,
  IMP_PROJECTILE_DAMAGE,
  IMP_PROJECTILE_SPEED,
  IMP_RADIUS,
  IMP_SPEED,
  JUMP_VELOCITY,
  KNIGHT_HEIGHT,
  KNIGHT_MAX_HP,
  KNIGHT_MELEE_DAMAGE,
  KNIGHT_MELEE_RANGE,
  KNIGHT_RADIUS,
  KNIGHT_SPEED,
  MAX_PITCH_RAD,
  MELEE_AMMO_DROP,
  MELEE_ANIM_SEC,
  MELEE_DAMAGES,
  MELEE_MAX_CHARGES,
  MELEE_RANGE,
  MELEE_RECHARGE_SEC,
  PARRY_HITSTOP_SEC,
  PARRY_REFLECT_MULTIPLIER,
  PARRY_SLOWMO_SCALE,
  PARRY_SLOWMO_SEC,
  PARRY_WINDOW_SEC,
  PLAYER_EYE_HEIGHT,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_START_ARMOR,
  SHIELD_BLOCK_HALF_ANGLE_RAD,
  SHIELD_GUARD_BREAK_SEC,
  SHIELD_MAX_HP,
  SHIELD_RAISE_SEC,
  SHIELD_RECALL_SPEED,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_REGEN_RATE,
  SHIELD_THROW_EMBED_SEC,
  SHIELD_THROW_FODDER_DAMAGE,
  SHIELD_THROW_MAX_DIST,
  SHIELD_THROW_SPEED,
  SHOTGUN_COOLDOWN_SEC,
  SHOTGUN_MAX_SHELLS,
  SHOTGUN_PELLET_DAMAGE,
  SHOTGUN_PELLETS,
  SHOTGUN_RANGE,
  SHOTGUN_SPREAD_RAD,
  SHOTGUN_START_SHELLS,
  SPRINT_FOV_RAD,
  SPRINT_SPEED,
  TOTAL_WAVES,
  WALK_SPEED,
  WAVE_SPAWNS,
} from "./constants.ts";
import type {
  EnemyAiState,
  EnemyKind,
  EnemyState,
  FrameInput,
  GameMode,
  PickupKind,
  PickupState,
  ProjectileKind,
  ProjectileState,
  ShieldState,
  SimEvent,
  SimSnapshot,
  SlayerPortraitMood,
  Vec3,
} from "./types.ts";

const PLAYER_SPAWN_X = 0;
const PLAYER_SPAWN_Z = 11;
const PLAYER_SPAWN_YAW = Math.PI;

const MAX_DT_SEC = 0.1;
const MAX_ENEMIES = 24;
const MAX_PROJECTILES = 48;
const MAX_PICKUPS = 32;
const MAX_EVENTS = 64;

const REFLECTED_PROJECTILE_SPEED = 34;
const SHIELD_THROW_HEAVY_IMPACT_DAMAGE = 25;
const SHIELD_EMBED_DPS = 12;
const SHIELD_EMBED_CHEST_PAD = 0.14;
const SHOTGUN_BURN_SEC = 2.5;
const SHOTGUN_CLOSE_BURN_RANGE = 9.0;
const MELEE_COMBO_RESET_SEC = 1.4;
const MELEE_FINISHER_STAGGER_SEC = 1.5;
const MELEE_FINISHER_HITSTOP_SEC = 0.05;
const PARRY_MELEE_STAGGER_SEC = 2.4;
const PARRY_SCORE_BONUS = 150;
const IMP_KILL_SCORE = 100;
const KNIGHT_KILL_SCORE = 350;
const PICKUP_LIFETIME_SEC = 22;
const PICKUP_VACUUM_RADIUS = 3.2;
const PICKUP_COLLECT_RADIUS = 1.45;
const PICKUP_ARMOR_AMOUNT = 12;
const PICKUP_HEALTH_LOW_AMOUNT = 20;
const PICKUP_HEALTH_STD_AMOUNT = 15;
const PICKUP_LOW_HP_THRESHOLD = 0.4;

const IMP_WINDUP_SEC = 0.65;
const KNIGHT_WINDUP_SEC = 0.55;
const KNIGHT_ENGAGE_RANGE = 3.2;

const SHIELD_BLOCK_COS = Math.cos(SHIELD_BLOCK_HALF_ANGLE_RAD);

const PELLET_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.55, 0],
  [-0.55, 0],
  [0, 0.52],
  [0, -0.52],
  [0.85, 0.5],
  [-0.85, 0.5],
  [0.0, -0.92],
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
  meleeJustPressed: false,
  jumpJustPressed: false,
});

const EMPTY_EVENTS: readonly SimEvent[] = Object.freeze([]);

interface MutableXZ {
  x: number;
  z: number;
}

interface MutableSimSnapshot {
  worldRevision: number;
  mode: GameMode;
  wave: number;
  totalWaves: number;
  enemiesRemaining: number;
  enemiesKilled: number;
  parriesCount: number;
  score: number;
  elapsedSec: number;
  hitstopTimer: number;
  slowMoTimer: number;
  timeScale: number;
  visualClockSec: number;
  player: MutablePlayer;
  thrownShield: MutableThrownShield;
  enemies: readonly MutableEnemy[];
  projectiles: readonly MutableProjectile[];
  pickups: readonly MutablePickup[];
}

interface MutablePlayer {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  sprinting: boolean;
  stridePhase: number;
  moveSpeedNorm: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  shells: number;
  maxShells: number;
  shieldState: ShieldState;
  shieldHp: number;
  maxShieldHp: number;
  shieldRaiseProgress: number;
  guardBreakTimer: number;
  parryWindowTimer: number;
  parryFlashTimer: number;
  meleeCharges: number;
  maxMeleeCharges: number;
  meleeRechargeProgress: number;
  meleeComboStep: 0 | 1 | 2 | 3;
  meleeAnimTimer: number;
  meleeAnimDuration: number;
  shotgunCooldown: number;
  shotgunRecoil: number;
  muzzleFlashTimer: number;
  hitMarkerTimer: number;
  killMarkerTimer: number;
  damageFlashTimer: number;
  damageDirectionRad: number;
  cameraFovRad: number;
  screenShake: number;
  portraitMood: SlayerPortraitMood;
}

interface MutableThrownShield {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinAngle: number;
  embeddedEnemyId: number | null;
  embedTimer: number;
  recalling: boolean;
  traveledDist: number;
}

interface MutableEnemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  aiState: EnemyAiState;
  stateTimer: number;
  hitFlashTimer: number;
  burningTimer: number;
  staggerTimer: number;
  walkPhase: number;
  attackCycle: number;
  strafeSign: number;
  embedDamageAccum: number;
}

interface MutableProjectile {
  id: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  damage: number;
  life: number;
  ownerEnemyId: number | null;
}

interface MutablePickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  amount: number;
  life: number;
  bobPhase: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getLookDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * cosPitch,
  };
}

function resolveCircleArenaAndObstacles(
  x: number,
  z: number,
  y: number,
  radius: number,
  out: MutableXZ,
): void {
  let rx = x;
  let rz = z;

  for (const obs of ARENA_OBSTACLES) {
    if (y >= obs.height) continue;
    const minX = obs.x - obs.halfW;
    const maxX = obs.x + obs.halfW;
    const minZ = obs.z - obs.halfD;
    const maxZ = obs.z + obs.halfD;

    const closestX = clamp(rx, minX, maxX);
    const closestZ = clamp(rz, minZ, maxZ);
    const dx = rx - closestX;
    const dz = rz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      } else {
        // Center is inside AABB; push out along minimum penetration axis.
        const penLeft = Math.abs(rx - minX);
        const penRight = Math.abs(maxX - rx);
        const penBack = Math.abs(rz - minZ);
        const penFront = Math.abs(maxZ - rz);
        const minPen = Math.min(penLeft, penRight, penBack, penFront);
        if (minPen === penLeft) {
          rx = minX - radius;
        } else if (minPen === penRight) {
          rx = maxX + radius;
        } else if (minPen === penBack) {
          rz = minZ - radius;
        } else {
          rz = maxZ + radius;
        }
      }
    }
  }

  const limit = ARENA_HALF_SIZE - radius;
  out.x = clamp(rx, -limit, limit);
  out.z = clamp(rz, -limit, limit);
}

function pointHitsObstacle(x: number, y: number, z: number, pad: number): boolean {
  for (const obs of ARENA_OBSTACLES) {
    if (y < 0 || y > obs.height) continue;
    if (
      x >= obs.x - obs.halfW - pad &&
      x <= obs.x + obs.halfW + pad &&
      z >= obs.z - obs.halfD - pad &&
      z <= obs.z + obs.halfD + pad
    ) {
      return true;
    }
  }
  return false;
}

function raycastAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

function raycastEnemyCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  enemy: MutableEnemy,
  maxDist: number,
): number | null {
  const rx = ox - enemy.x;
  const rz = oz - enemy.z;
  const a = dx * dx + dz * dz;
  const r = enemy.radius + 0.14;

  if (a < 1e-8) {
    if (rx * rx + rz * rz <= r * r) {
      if (oy >= enemy.y && oy <= enemy.y + enemy.height) return 0;
    }
    return null;
  }

  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t0 = (-b - sqrtDisc) / (2 * a);
  const t1 = (-b + sqrtDisc) / (2 * a);
  const t = t0 >= 0 ? t0 : t1;
  if (t < 0 || t > maxDist) return null;

  const hitY = oy + dy * t;
  if (hitY < enemy.y - 0.1 || hitY > enemy.y + enemy.height + 0.15) {
    return null;
  }
  return t;
}

export class HellbreakerSimulation {
  private worldRevision = 0;
  private mode: GameMode = "title";
  private wave = 1;
  private enemiesKilled = 0;
  private parriesCount = 0;
  private score = 0;
  private elapsedSec = 0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private timeScale = 1;
  private visualClockSec = 0;
  private nextEntityId = 1;
  private rngState = 0x5f3759df;
  private shieldRegenDelayTimer = 0;
  private meleeComboResetTimer = 0;
  private waveBannerEmittedForWave = 0;
  private autoAdvanceArmed = true;

  private player: MutablePlayer = this.createDefaultPlayer();
  private thrownShield: MutableThrownShield = this.createDefaultThrownShield();
  private enemies: MutableEnemy[] = [];
  private projectiles: MutableProjectile[] = [];
  private pickups: MutablePickup[] = [];
  private events: SimEvent[] = [];
  private readonly thrownHitEnemyIds = new Set<number>();
  private readonly tmpXZ: MutableXZ = { x: 0, z: 0 };
  private readonly pelletCounts = new Map<number, number>();
  private readonly liveSnapshot: MutableSimSnapshot = {
    worldRevision: 0,
    mode: "title",
    wave: 1,
    totalWaves: TOTAL_WAVES,
    enemiesRemaining: 0,
    enemiesKilled: 0,
    parriesCount: 0,
    score: 0,
    elapsedSec: 0,
    hitstopTimer: 0,
    slowMoTimer: 0,
    timeScale: 1,
    visualClockSec: 0,
    player: this.player,
    thrownShield: this.thrownShield,
    enemies: this.enemies,
    projectiles: this.projectiles,
    pickups: this.pickups,
  };

  constructor(startPlaying = false) {
    this.resetRun(startPlaying);
  }

  private createDefaultPlayer(): MutablePlayer {
    return {
      x: PLAYER_SPAWN_X,
      y: 0,
      z: PLAYER_SPAWN_Z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER_SPAWN_YAW,
      pitch: 0,
      grounded: true,
      sprinting: false,
      stridePhase: 0,
      moveSpeedNorm: 0,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      armor: PLAYER_START_ARMOR,
      maxArmor: PLAYER_MAX_ARMOR,
      shells: SHOTGUN_START_SHELLS,
      maxShells: SHOTGUN_MAX_SHELLS,
      shieldState: "ready",
      shieldHp: SHIELD_MAX_HP,
      maxShieldHp: SHIELD_MAX_HP,
      shieldRaiseProgress: 0,
      guardBreakTimer: 0,
      parryWindowTimer: 0,
      parryFlashTimer: 0,
      meleeCharges: MELEE_MAX_CHARGES,
      maxMeleeCharges: MELEE_MAX_CHARGES,
      meleeRechargeProgress: 0,
      meleeComboStep: 0,
      meleeAnimTimer: 0,
      meleeAnimDuration: MELEE_ANIM_SEC,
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

  private nextRandom(): number {
    // Deterministic 32-bit LCG (zero wall-clock / Math.random dependence)
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
  }

  private pushEvent(event: SimEvent): void {
    if (this.events.length >= MAX_EVENTS) {
      this.events.shift();
    }
    this.events.push(event);
  }

  public resetRun(startPlaying = false): void {
    this.worldRevision += 1;
    this.mode = startPlaying ? "playing" : "title";
    this.wave = 1;
    this.enemiesKilled = 0;
    this.parriesCount = 0;
    this.score = 0;
    this.elapsedSec = 0;
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.timeScale = 1;
    this.visualClockSec = 0;
    this.nextEntityId = 1;
    this.rngState = 0x5f3759df;
    this.shieldRegenDelayTimer = 0;
    this.meleeComboResetTimer = 0;
    this.waveBannerEmittedForWave = 0;
    this.autoAdvanceArmed = true;

    this.player = this.createDefaultPlayer();
    this.thrownShield = this.createDefaultThrownShield();
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.pickups.length = 0;
    this.events.length = 0;
    this.thrownHitEnemyIds.clear();

    this.spawnWaveEntities(1);
    if (startPlaying) {
      this.waveBannerEmittedForWave = 1;
      this.pushEvent({ kind: "wave-started", wave: 1 });
    }
  }

  public setMode(mode: GameMode): void {
    const prev = this.mode;
    this.mode = mode;
    if (mode === "playing" && prev === "title" && this.waveBannerEmittedForWave !== this.wave) {
      this.waveBannerEmittedForWave = this.wave;
      this.pushEvent({ kind: "wave-started", wave: this.wave });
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

  /**
   * Zero-allocation live snapshot view for 60 FPS rendering/audio/HUD sync.
   * References live internal arrays/state; use `getSnapshot()` for cloned snapshots in tests/debug.
   */
  public getLiveView(): SimSnapshot {
    const view = this.liveSnapshot;
    view.worldRevision = this.worldRevision;
    view.mode = this.mode;
    view.wave = this.wave;
    view.totalWaves = TOTAL_WAVES;
    view.enemiesRemaining = this.enemies.length;
    view.enemiesKilled = this.enemiesKilled;
    view.parriesCount = this.parriesCount;
    view.score = this.score;
    view.elapsedSec = this.elapsedSec;
    view.hitstopTimer = this.hitstopTimer;
    view.slowMoTimer = this.slowMoTimer;
    view.timeScale = this.timeScale;
    view.visualClockSec = this.visualClockSec;
    view.player = this.player;
    view.thrownShield = this.thrownShield;
    view.enemies = this.enemies;
    view.projectiles = this.projectiles;
    view.pickups = this.pickups;
    return view;
  }

  public getSnapshot(): SimSnapshot {
    return {
      worldRevision: this.worldRevision,
      mode: this.mode,
      wave: this.wave,
      totalWaves: TOTAL_WAVES,
      enemiesRemaining: this.enemies.length,
      enemiesKilled: this.enemiesKilled,
      parriesCount: this.parriesCount,
      score: this.score,
      elapsedSec: this.elapsedSec,
      hitstopTimer: this.hitstopTimer,
      slowMoTimer: this.slowMoTimer,
      timeScale: this.timeScale,
      visualClockSec: this.visualClockSec,
      player: { ...this.player },
      thrownShield: { ...this.thrownShield },
      enemies: this.enemies.map((e): EnemyState => ({
        id: e.id,
        kind: e.kind,
        x: e.x,
        y: e.y,
        z: e.z,
        yaw: e.yaw,
        radius: e.radius,
        height: e.height,
        hp: e.hp,
        maxHp: e.maxHp,
        aiState: e.aiState,
        stateTimer: e.stateTimer,
        hitFlashTimer: e.hitFlashTimer,
        burningTimer: e.burningTimer,
        staggerTimer: e.staggerTimer,
        walkPhase: e.walkPhase,
      })),
      projectiles: this.projectiles.map((p): ProjectileState => ({ ...p })),
      pickups: this.pickups.map((pk): PickupState => ({ ...pk })),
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

    // Always allow smooth camera look even during brief impact hitstop
    this.player.yaw = normalizeAngle(this.player.yaw + finiteOrZero(input.yawDelta));
    this.player.pitch = clamp(
      this.player.pitch + finiteOrZero(input.pitchDelta),
      -MAX_PITCH_RAD,
      MAX_PITCH_RAD,
    );

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      this.timeScale = 0;
      this.player.screenShake = Math.max(0, this.player.screenShake - rawDt * 1.6);
      this.updatePortraitMood();
      return;
    }

    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      this.timeScale = this.slowMoTimer > 0 ? PARRY_SLOWMO_SCALE : 1;
    } else {
      this.timeScale = 1;
    }

    const simDt = rawDt * this.timeScale;

    this.decayPlayerVisualTimers(rawDt, simDt);
    this.updateShieldControls(rawDt, simDt, input);
    this.updatePlayerMovement(rawDt, simDt, input);
    this.updateThrownShield(simDt);
    this.updateCombatActions(input);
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
    this.updatePickups(rawDt, simDt);
    this.cleanupDeadEnemiesAndAdvanceWave();
    this.updatePortraitMood();
  }

  private decayPlayerVisualTimers(rawDt: number, simDt: number): void {
    const p = this.player;
    p.shotgunCooldown = Math.max(0, p.shotgunCooldown - simDt);
    p.shotgunRecoil = Math.max(0, p.shotgunRecoil - rawDt * 4.5);
    p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - rawDt);
    p.hitMarkerTimer = Math.max(0, p.hitMarkerTimer - rawDt);
    p.killMarkerTimer = Math.max(0, p.killMarkerTimer - rawDt);
    p.damageFlashTimer = Math.max(0, p.damageFlashTimer - rawDt);
    p.parryWindowTimer = Math.max(0, p.parryWindowTimer - rawDt);
    p.parryFlashTimer = Math.max(0, p.parryFlashTimer - rawDt);
    p.screenShake = Math.max(0, p.screenShake - rawDt * 2.4);
    p.meleeAnimTimer = Math.max(0, p.meleeAnimTimer - rawDt);

    if (this.meleeComboResetTimer > 0) {
      this.meleeComboResetTimer = Math.max(0, this.meleeComboResetTimer - simDt);
      if (this.meleeComboResetTimer <= 0) {
        p.meleeComboStep = 0;
      }
    }

    // Passive Power Gauntlet recharge (anti-softlock)
    if (p.meleeCharges < p.maxMeleeCharges) {
      p.meleeRechargeProgress += simDt / MELEE_RECHARGE_SEC;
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
  }

  private updateShieldControls(rawDt: number, simDt: number, input: FrameInput): void {
    const p = this.player;

    if (p.shieldState === "guard-broken") {
      p.guardBreakTimer = Math.max(0, p.guardBreakTimer - simDt);
      p.shieldRaiseProgress = Math.max(0, p.shieldRaiseProgress - rawDt * 8);
      if (p.guardBreakTimer <= 0) {
        p.shieldState = "ready";
        p.shieldHp = Math.max(p.shieldHp, Math.round(SHIELD_MAX_HP * 0.4));
      }
      return;
    }

    // Shield Throw / Recall toggle (LB / Shift)
    if (input.shieldThrowJustPressed) {
      if (this.thrownShield.active) {
        if (!this.thrownShield.recalling) {
          this.beginShieldRecall();
        }
      } else {
        this.launchShieldThrow();
        return;
      }
    }

    const shieldInHand =
      p.shieldState === "ready" || p.shieldState === "raising" || p.shieldState === "blocking";

    if (shieldInHand) {
      if (input.blockJustPressed) {
        // Instant 50ms cancel out of weapon/melee recovery
        p.shotgunCooldown = Math.min(p.shotgunCooldown, 0.05);
        p.meleeAnimTimer = 0;
        p.shieldState = "raising";
        p.parryWindowTimer = PARRY_WINDOW_SEC;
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
        p.shieldHp = Math.min(p.maxShieldHp, p.shieldHp + SHIELD_REGEN_RATE * simDt);
      }
    }
  }

  private launchShieldThrow(): void {
    const p = this.player;
    const dir = getLookDirection(p.yaw, p.pitch);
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

      // Saw-grind damage over time while embedded in Heavy
      let killedByGrind = false;
      host.embedDamageAccum += SHIELD_EMBED_DPS * simDt;
      if (host.embedDamageAccum >= 3) {
        const chunk = Math.floor(host.embedDamageAccum);
        host.embedDamageAccum -= chunk;
        killedByGrind = this.damageEnemy(host, chunk, {});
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

    // Outbound flight — substepped so 38 m/s shield never tunnels through enemies/pillars
    const totalMove = SHIELD_THROW_SPEED * simDt;
    const substeps = Math.max(1, Math.ceil(totalMove / 0.45));
    const subDt = simDt / substeps;
    const subDist = totalMove / substeps;

    for (let s = 0; s < substeps; s += 1) {
      ts.x += ts.vx * subDt;
      ts.y += ts.vy * subDt;
      ts.z += ts.vz * subDt;
      ts.traveledDist += subDist;

      // Arena wall / floor / obstacle hit -> recall
      if (
        Math.abs(ts.x) >= ARENA_HALF_SIZE - 0.35 ||
        Math.abs(ts.z) >= ARENA_HALF_SIZE - 0.35 ||
        ts.y <= 0.12 ||
        pointHitsObstacle(ts.x, ts.y, ts.z, 0.35)
      ) {
        this.beginShieldRecall();
        return;
      }

      // Enemy collision check
      for (const enemy of this.enemies) {
        if (enemy.aiState === "dead" || this.thrownHitEnemyIds.has(enemy.id)) {
          continue;
        }
        const distXZ = Math.hypot(ts.x - enemy.x, ts.z - enemy.z);
        if (
          distXZ <= enemy.radius + 0.55 &&
          ts.y >= enemy.y - 0.3 &&
          ts.y <= enemy.y + enemy.height + 0.35
        ) {
          this.thrownHitEnemyIds.add(enemy.id);
          if (enemy.kind === "imp-stalker") {
            // Cleave through fodder and keep flying!
            this.damageEnemy(enemy, SHIELD_THROW_FODDER_DAMAGE, {});
          } else {
            // Embed spinning into Armored Hell Knight
            const killed = this.damageEnemy(enemy, SHIELD_THROW_HEAVY_IMPACT_DAMAGE, {});
            if (!killed) {
              const embedDist = enemy.radius + SHIELD_EMBED_CHEST_PAD;
              const embedX = enemy.x + Math.sin(enemy.yaw) * embedDist;
              const embedY = enemy.y + enemy.height * 0.55;
              const embedZ = enemy.z + Math.cos(enemy.yaw) * embedDist;
              ts.embeddedEnemyId = enemy.id;
              ts.embedTimer = SHIELD_THROW_EMBED_SEC;
              ts.x = embedX;
              ts.y = embedY;
              ts.z = embedZ;
              ts.vx = 0;
              ts.vy = 0;
              ts.vz = 0;
              this.player.shieldState = "embedded";
              enemy.aiState = "embedded";
              enemy.staggerTimer = SHIELD_THROW_EMBED_SEC;
              enemy.stateTimer = SHIELD_THROW_EMBED_SEC;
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

    const targetVx = (fwdX * fwdInput + rightX * rightInput) * targetSpeed;
    const targetVz = (fwdZ * fwdInput + rightZ * rightInput) * targetSpeed;

    const accel = p.grounded ? 28 : 10;
    const blend = Math.min(1, accel * simDt);
    p.vx += (targetVx - p.vx) * blend;
    p.vz += (targetVz - p.vz) * blend;

    // Smooth Auto-Sprint FOV kick (72° -> 76°)
    const targetFov = p.sprinting ? SPRINT_FOV_RAD : BASE_FOV_RAD;
    p.cameraFovRad += (targetFov - p.cameraFovRad) * Math.min(1, 10 * rawDt);

    // Single heavy jump (strictly ZERO double-jump or air-dash)
    if (input.jumpJustPressed && p.grounded) {
      p.vy = JUMP_VELOCITY;
      p.grounded = false;
      this.pushEvent({ kind: "player-jump" });
    }

    // Vertical gravity & heavy landing shockwave
    const prevVy = p.vy;
    if (!p.grounded) {
      p.vy += GRAVITY * simDt;
    }
    p.y += p.vy * simDt;

    if (!p.grounded && p.y <= 0) {
      const impactSpeed = Math.max(Math.abs(prevVy), Math.abs(p.vy));
      p.y = 0;
      p.vy = 0;
      p.grounded = true;
      const heavy = impactSpeed > HEAVY_LANDING_VY;
      this.pushEvent({
        kind: "player-land",
        heavy,
        position: { x: p.x, y: 0, z: p.z },
      });
      if (heavy) {
        p.screenShake = Math.max(p.screenShake, 0.35);
        this.applyHeavyLandingShockwave();
      }
    } else if (p.y < 0) {
      p.y = 0;
      p.vy = 0;
      p.grounded = true;
    }

    // Horizontal motion + obstacle/perimeter collision
    const nextX = p.x + p.vx * simDt;
    const nextZ = p.z + p.vz * simDt;
    resolveCircleArenaAndObstacles(nextX, nextZ, p.y, PLAYER_RADIUS, p);

    // Soft solid separation against live enemies
    for (const enemy of this.enemies) {
      if (enemy.aiState === "dead") continue;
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
        );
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
    for (const enemy of this.enemies) {
      if (enemy.aiState === "dead") continue;
      const dist = Math.hypot(enemy.x - p.x, enemy.z - p.z);
      if (dist <= HEAVY_LANDING_RADIUS + enemy.radius) {
        if (enemy.kind === "imp-stalker") {
          enemy.aiState = "staggered";
          enemy.staggerTimer = Math.max(enemy.staggerTimer, HEAVY_LANDING_STAGGER_SEC);
          enemy.stateTimer = enemy.staggerTimer;
          this.damageEnemy(enemy, 18, {});
        } else {
          this.damageEnemy(enemy, 12, {});
        }
      }
    }
  }

  private updateCombatActions(input: FrameInput): void {
    const p = this.player;

    // Power Gauntlet 3-hit Melee (RB / F)
    if (input.meleeJustPressed && p.meleeCharges > 0 && p.meleeAnimTimer <= 0.05) {
      this.performMeleeSwing();
      return;
    }

    // Combat Shotgun (RT / LMB)
    const isBlocking = p.shieldState === "raising" || p.shieldState === "blocking";
    if ((input.fireJustPressed || input.fireHeld) && p.shotgunCooldown <= 0 && !isBlocking) {
      if (p.shells <= 0) {
        if (input.fireJustPressed) {
          p.shotgunCooldown = 0.25;
          this.pushEvent({ kind: "shotgun-dry" });
        }
      } else {
        this.fireCombatShotgun();
      }
    }
  }

  private fireCombatShotgun(): void {
    const p = this.player;
    p.shells -= 1;
    p.shotgunCooldown = SHOTGUN_COOLDOWN_SEC;
    p.shotgunRecoil = 1.0;
    p.muzzleFlashTimer = 0.08;
    p.screenShake = Math.max(p.screenShake, 0.18);

    const origin: Vec3 = {
      x: p.x,
      y: p.y + PLAYER_EYE_HEIGHT - 0.1,
      z: p.z,
    };
    const centerDir = getLookDirection(p.yaw, p.pitch);
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);
    // Camera up orthogonal to look dir (centerDir · up === 0)
    const upX = Math.sin(p.yaw) * Math.sin(p.pitch);
    const upY = Math.cos(p.pitch);
    const upZ = Math.cos(p.yaw) * Math.sin(p.pitch);

    const pelletCounts = this.pelletCounts;
    pelletCounts.clear();
    let anyHit = false;
    let bestTargetDist = SHOTGUN_RANGE;
    let bestTarget: Vec3 = {
      x: origin.x + centerDir.x * SHOTGUN_RANGE,
      y: origin.y + centerDir.y * SHOTGUN_RANGE,
      z: origin.z + centerDir.z * SHOTGUN_RANGE,
    };

    for (let i = 0; i < SHOTGUN_PELLETS; i += 1) {
      const pattern = PELLET_OFFSETS[i] ?? [0, 0];
      const jitterX = (this.nextRandom() - 0.5) * 0.18;
      const jitterY = (this.nextRandom() - 0.5) * 0.18;
      const spreadX = (pattern[0] + jitterX) * SHOTGUN_SPREAD_RAD;
      const spreadY = (pattern[1] + jitterY) * SHOTGUN_SPREAD_RAD;

      let dx = centerDir.x + rightX * spreadX + upX * spreadY;
      let dy = centerDir.y + upY * spreadY;
      let dz = centerDir.z + rightZ * spreadX + upZ * spreadY;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;

      // Obstacle occlusion distance
      let wallDist = SHOTGUN_RANGE;
      for (const obs of ARENA_OBSTACLES) {
        const t = raycastAabb(
          origin.x,
          origin.y,
          origin.z,
          dx,
          dy,
          dz,
          obs.x - obs.halfW,
          0,
          obs.z - obs.halfD,
          obs.x + obs.halfW,
          obs.height,
          obs.z + obs.halfD,
          wallDist,
        );
        if (t !== null && t < wallDist) {
          wallDist = t;
        }
      }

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
      for (const enemy of this.enemies) {
        if (enemy.aiState === "dead") continue;
        const t = raycastEnemyCylinder(origin.x, origin.y, origin.z, dx, dy, dz, enemy, closestT);
        if (t !== null && t < closestT) {
          closestT = t;
          closestEnemy = enemy;
        }
      }

      if (closestEnemy) {
        anyHit = true;
        pelletCounts.set(closestEnemy.id, (pelletCounts.get(closestEnemy.id) ?? 0) + 1);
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

    for (const [enemyId, count] of pelletCounts) {
      const enemy = this.enemies.find((e) => e.id === enemyId && e.aiState !== "dead");
      if (!enemy) continue;
      const dist = Math.hypot(enemy.x - p.x, enemy.z - p.z);
      const closeBurnKill = dist <= SHOTGUN_CLOSE_BURN_RANGE;
      this.damageEnemy(enemy, count * SHOTGUN_PELLET_DAMAGE, {
        allowBurningTag: true,
        burningKill: closeBurnKill || enemy.burningTimer > 0,
      });
    }

    this.pushEvent({
      kind: "shotgun-fire",
      origin,
      target: bestTarget,
      hit: anyHit,
    });
  }

  private performMeleeSwing(): void {
    const p = this.player;
    if (p.shieldState === "raising" || p.shieldState === "blocking") {
      p.shieldState = "ready";
      p.shieldRaiseProgress = 0;
    }
    p.parryWindowTimer = 0;

    p.meleeCharges -= 1;
    const nextStep: 1 | 2 | 3 = p.meleeComboStep === 1 ? 2 : p.meleeComboStep === 2 ? 3 : 1;
    p.meleeComboStep = nextStep;
    p.meleeAnimTimer = MELEE_ANIM_SEC;
    p.meleeAnimDuration = MELEE_ANIM_SEC;
    this.meleeComboResetTimer = MELEE_COMBO_RESET_SEC;

    const damage = MELEE_DAMAGES[nextStep - 1] ?? MELEE_DAMAGES[0];
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    let anyHit = false;
    let hitPos: Vec3 = {
      x: p.x + fwdX * 1.8,
      y: p.y + 1.25,
      z: p.z + fwdZ * 1.8,
    };
    let closestDist = Infinity;

    for (const enemy of this.enemies) {
      if (enemy.aiState === "dead") continue;
      const dx = enemy.x - p.x;
      const dz = enemy.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > MELEE_RANGE + enemy.radius) continue;

      const dot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 1;
      if (dot < 0.4 && dist > enemy.radius + 1.1) continue;

      anyHit = true;
      if (dist < closestDist) {
        closestDist = dist;
        hitPos = { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z };
      }

      const killed = this.damageEnemy(enemy, damage, {});

      // Guaranteed Universal Ammo burst drop on EVERY melee hit (anti-softlock!)
      const dropX = enemy.x - (dist > 1e-4 ? (dx / dist) * 0.65 : 0);
      const dropZ = enemy.z - (dist > 1e-4 ? (dz / dist) * 0.65 : 0);
      this.spawnPickup("shells", dropX, dropZ, MELEE_AMMO_DROP);

      if (nextStep === 3 && !killed && enemy.aiState !== "embedded") {
        enemy.aiState = "staggered";
        enemy.staggerTimer = Math.max(enemy.staggerTimer, MELEE_FINISHER_STAGGER_SEC);
        enemy.stateTimer = enemy.staggerTimer;
      }
    }

    if (anyHit) {
      p.screenShake = Math.max(p.screenShake, nextStep === 3 ? 0.3 : 0.16);
      if (nextStep === 3) {
        this.hitstopTimer = Math.max(this.hitstopTimer, MELEE_FINISHER_HITSTOP_SEC);
      }
    }

    this.pushEvent({
      kind: "melee-swing",
      comboStep: nextStep,
      hit: anyHit,
      position: hitPos,
    });
  }

  private damageEnemy(
    enemy: MutableEnemy,
    amount: number,
    options: { readonly allowBurningTag?: boolean; readonly burningKill?: boolean },
  ): boolean {
    if (enemy.aiState === "dead" || amount <= 0) {
      return false;
    }

    const wasBurning = enemy.burningTimer > 0;
    if (options.allowBurningTag) {
      enemy.burningTimer = SHOTGUN_BURN_SEC;
    }

    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hitFlashTimer = 0.14;
    this.player.hitMarkerTimer = 0.18;

    const killed = enemy.hp <= 0;
    const burningKill = killed && (Boolean(options.burningKill) || wasBurning);

    if (killed) {
      enemy.aiState = "dead";
      enemy.stateTimer = 0;
      this.player.killMarkerTimer = 0.26;
      this.enemiesKilled += 1;
      this.score += enemy.kind === "hell-knight" ? KNIGHT_KILL_SCORE : IMP_KILL_SCORE;

      if (this.thrownShield.embeddedEnemyId === enemy.id) {
        this.beginShieldRecall();
      }

      if (burningKill) {
        this.spawnPickup("armor", enemy.x + 0.35, enemy.z, PICKUP_ARMOR_AMOUNT);
      }

      // Low-HP health drop bias (< 40% HP guarantees health shard)
      if (this.player.hp < this.player.maxHp * PICKUP_LOW_HP_THRESHOLD) {
        this.spawnPickup("health", enemy.x - 0.35, enemy.z, PICKUP_HEALTH_LOW_AMOUNT);
      } else if (enemy.kind === "hell-knight") {
        this.spawnPickup("health", enemy.x - 0.35, enemy.z, PICKUP_HEALTH_LOW_AMOUNT);
      } else if (this.nextRandom() < 0.35) {
        if (this.player.shells < 6) {
          this.spawnPickup("shells", enemy.x, enemy.z, 2);
        } else {
          this.spawnPickup("health", enemy.x, enemy.z, PICKUP_HEALTH_STD_AMOUNT);
        }
      }
    }

    this.pushEvent({
      kind: "enemy-hit",
      position: { x: enemy.x, y: enemy.y + enemy.height * 0.55, z: enemy.z },
      enemyKind: enemy.kind,
      killed,
      burningKill,
    });

    return killed;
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

  private computeStereoPan(sourceX: number, sourceZ: number): number {
    const dx = sourceX - this.player.x;
    const dz = sourceZ - this.player.z;
    const dist = Math.max(1, Math.hypot(dx, dz));
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    return clamp((dx * rightX + dz * rightZ) / dist, -1, 1);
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
    const inFront = this.isInShieldCone(params.sourceX, params.sourceZ);
    const shieldInHand =
      p.shieldState === "ready" || p.shieldState === "raising" || p.shieldState === "blocking";

    // 1. Green Hell Surge Parry (260ms window, 0 dmg, reflect/stagger, +1 melee charge, hitstop + slow-mo)
    if (
      params.isGreenSurge &&
      inFront &&
      shieldInHand &&
      (p.parryWindowTimer > 0 || p.shieldState === "raising")
    ) {
      p.parryWindowTimer = 0;
      p.parryFlashTimer = 0.22;
      p.meleeCharges = Math.min(p.maxMeleeCharges, p.meleeCharges + 1);
      if (p.meleeCharges >= p.maxMeleeCharges) {
        p.meleeRechargeProgress = 0;
      }
      this.hitstopTimer = PARRY_HITSTOP_SEC;
      this.slowMoTimer = PARRY_SLOWMO_SEC;
      this.timeScale = PARRY_SLOWMO_SCALE;
      this.parriesCount += 1;
      this.score += PARRY_SCORE_BONUS;
      p.screenShake = Math.max(p.screenShake, 0.28);

      if (params.projectile) {
        const proj = params.projectile;
        proj.kind = "reflected-surge";
        proj.damage = Math.round(proj.damage * PARRY_REFLECT_MULTIPLIER);
        proj.life = 3.0;

        // Aim back at original attacker if alive, otherwise along player reticle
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
          const look = getLookDirection(p.yaw, p.pitch);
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
        });
      } else if (params.meleeAttacker) {
        const attacker = params.meleeAttacker;
        attacker.aiState = "staggered";
        attacker.staggerTimer = PARRY_MELEE_STAGGER_SEC;
        attacker.stateTimer = PARRY_MELEE_STAGGER_SEC;
        this.pushEvent({
          kind: "shield-parry",
          position: { x: attacker.x, y: attacker.y + 1.35, z: attacker.z },
          reflected: false,
        });
      }
      return "parried";
    }

    // 2. Standard Frontal Block
    if (
      inFront &&
      (p.shieldState === "raising" || p.shieldState === "blocking") &&
      p.shieldHp > 0
    ) {
      const absorbed = Math.min(p.shieldHp, params.damage);
      p.shieldHp = Math.max(0, p.shieldHp - params.damage);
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

    // 3. Direct Hit on Slayer
    const armorAbsorb = Math.min(p.armor, Math.floor(params.damage * 0.65));
    p.armor -= armorAbsorb;
    const hpDamage = Math.max(0, params.damage - armorAbsorb);
    p.hp = Math.max(0, p.hp - hpDamage);

    const toSourceYaw = Math.atan2(params.sourceX - p.x, params.sourceZ - p.z);
    p.damageDirectionRad = normalizeAngle(toSourceYaw - p.yaw);
    p.damageFlashTimer = 0.35;
    p.screenShake = Math.max(p.screenShake, 0.22);

    this.pushEvent({
      kind: "player-damage",
      amount: params.damage,
      angleRad: p.damageDirectionRad,
    });

    if (p.hp <= 0) {
      this.mode = "defeat";
      this.pushEvent({ kind: "run-defeat" });
    }
    return "hit";
  }

  private updateEnemies(rawDt: number, simDt: number): void {
    const p = this.player;

    for (const enemy of this.enemies) {
      if (enemy.aiState === "dead") continue;

      enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - rawDt);
      enemy.burningTimer = Math.max(0, enemy.burningTimer - simDt);

      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dist > 1e-4 ? dx / dist : 0;
      const dirZ = dist > 1e-4 ? dz / dist : 1;
      enemy.yaw = Math.atan2(dirX, dirZ);

      if (enemy.aiState === "embedded") {
        // Locked by spinning Shield Saw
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

      if (enemy.kind === "imp-stalker") {
        this.stepImpStalker(enemy, simDt, dist, dirX, dirZ);
      } else {
        this.stepHellKnight(enemy, simDt, dist, dirX, dirZ);
      }

      // If player died during this enemy's strike, halt further enemy steps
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
          );
          resolveCircleArenaAndObstacles(
            b.x + nx * halfPush,
            b.z + nz * halfPush,
            b.y,
            b.radius,
            b,
          );
        }
      }
    }
  }

  private stepImpStalker(
    enemy: MutableEnemy,
    simDt: number,
    dist: number,
    dirX: number,
    dirZ: number,
  ): void {
    const strafeX = -dirZ * enemy.strafeSign;
    const strafeZ = dirX * enemy.strafeSign;

    if (enemy.aiState === "windup-green" || enemy.aiState === "windup-red") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        const kind: ProjectileKind = enemy.aiState === "windup-green" ? "green-surge" : "red-fire";
        this.fireImpProjectile(enemy, kind);
        enemy.aiState = "attack";
        enemy.stateTimer = 0.25;
      }
      return;
    }

    if (enemy.aiState === "attack") {
      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        enemy.aiState = "advance";
        enemy.stateTimer = 1.25 + (enemy.id % 3) * 0.25;
      }
      return;
    }

    // Kite at 9-16m range
    let moveX = strafeX * 0.7;
    let moveZ = strafeZ * 0.7;
    if (dist > 16) {
      moveX += dirX;
      moveZ += dirZ;
    } else if (dist < 9) {
      moveX -= dirX * 0.85;
      moveZ -= dirZ * 0.85;
    }
    const moveLen = Math.hypot(moveX, moveZ) || 1;
    const nextX = enemy.x + (moveX / moveLen) * IMP_SPEED * simDt;
    const nextZ = enemy.z + (moveZ / moveLen) * IMP_SPEED * simDt;
    resolveCircleArenaAndObstacles(nextX, nextZ, enemy.y, enemy.radius, enemy);
    enemy.walkPhase += simDt * 7.2;

    enemy.stateTimer -= simDt;
    if (enemy.stateTimer <= 0 && dist <= 26) {
      const isGreen = enemy.attackCycle % 2 === 0;
      enemy.attackCycle += 1;
      enemy.aiState = isGreen ? "windup-green" : "windup-red";
      enemy.stateTimer = IMP_WINDUP_SEC;
      if (isGreen) {
        this.pushEvent({
          kind: "enemy-telegraph-green",
          position: { x: enemy.x, y: enemy.y + 1.25, z: enemy.z },
          pan: this.computeStereoPan(enemy.x, enemy.z),
        });
      }
    }
  }

  private fireImpProjectile(enemy: MutableEnemy, kind: ProjectileKind): void {
    const startX = enemy.x + Math.sin(enemy.yaw) * 0.75;
    const startY = enemy.y + 1.25;
    const startZ = enemy.z + Math.cos(enemy.yaw) * 0.75;

    const tx = this.player.x - startX;
    const ty = this.player.y + 1.25 - startY;
    const tz = this.player.z - startZ;
    const len = Math.hypot(tx, ty, tz) || 1;

    this.spawnProjectileInternal(
      kind,
      startX,
      startY,
      startZ,
      (tx / len) * IMP_PROJECTILE_SPEED,
      (ty / len) * IMP_PROJECTILE_SPEED,
      (tz / len) * IMP_PROJECTILE_SPEED,
      enemy.id,
    );
  }

  private stepHellKnight(
    enemy: MutableEnemy,
    simDt: number,
    dist: number,
    dirX: number,
    dirZ: number,
  ): void {
    if (enemy.aiState === "windup-green") {
      // Short forward lunge during readable green-parryable melee windup
      const lungeSpeed = 2.2;
      resolveCircleArenaAndObstacles(
        enemy.x + dirX * lungeSpeed * simDt,
        enemy.z + dirZ * lungeSpeed * simDt,
        enemy.y,
        enemy.radius,
        enemy,
      );

      enemy.stateTimer -= simDt;
      if (enemy.stateTimer <= 0) {
        const strikeDist = Math.hypot(this.player.x - enemy.x, this.player.z - enemy.z);
        if (strikeDist <= KNIGHT_MELEE_RANGE + PLAYER_RADIUS + enemy.radius) {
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

    // Relentless heavy rush
    if (dist <= KNIGHT_ENGAGE_RANGE) {
      enemy.aiState = "windup-green";
      enemy.stateTimer = KNIGHT_WINDUP_SEC;
      this.pushEvent({
        kind: "enemy-telegraph-green",
        position: { x: enemy.x, y: enemy.y + 1.65, z: enemy.z },
        pan: this.computeStereoPan(enemy.x, enemy.z),
      });
      return;
    }

    resolveCircleArenaAndObstacles(
      enemy.x + dirX * KNIGHT_SPEED * simDt,
      enemy.z + dirZ * KNIGHT_SPEED * simDt,
      enemy.y,
      enemy.radius,
      enemy,
    );
    enemy.walkPhase += simDt * 6.0;
  }

  private updateProjectiles(simDt: number): void {
    const p = this.player;
    let writeIdx = 0;

    for (let i = 0; i < this.projectiles.length; i += 1) {
      const proj = this.projectiles[i];
      if (!proj) continue;

      proj.x += proj.vx * simDt;
      proj.y += proj.vy * simDt;
      proj.z += proj.vz * simDt;
      proj.life -= simDt;

      if (
        proj.life <= 0 ||
        Math.abs(proj.x) > ARENA_HALF_SIZE ||
        Math.abs(proj.z) > ARENA_HALF_SIZE ||
        proj.y < 0 ||
        proj.y > 12 ||
        pointHitsObstacle(proj.x, proj.y, proj.z, proj.radius * 0.6)
      ) {
        continue;
      }

      if (proj.kind === "reflected-surge") {
        let hitEnemy = false;
        for (const enemy of this.enemies) {
          if (enemy.aiState === "dead") continue;
          const distXZ = Math.hypot(proj.x - enemy.x, proj.z - enemy.z);
          if (
            distXZ <= enemy.radius + proj.radius + 0.25 &&
            proj.y >= enemy.y - 0.3 &&
            proj.y <= enemy.y + enemy.height + 0.35
          ) {
            const killed = this.damageEnemy(enemy, proj.damage, {});
            if (!killed && enemy.aiState !== "embedded") {
              enemy.aiState = "staggered";
              enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.2);
              enemy.stateTimer = enemy.staggerTimer;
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
        const distXZ = Math.hypot(proj.x - p.x, proj.z - p.z);
        if (
          distXZ <= PLAYER_RADIUS + proj.radius + 0.25 &&
          proj.y >= p.y - 0.1 &&
          proj.y <= p.y + PLAYER_EYE_HEIGHT + 0.4
        ) {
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

  private spawnPickup(kind: PickupKind, x: number, z: number, amount: number): void {
    resolveCircleArenaAndObstacles(x, z, 0.35, 0.35, this.tmpXZ);
    if (this.pickups.length >= MAX_PICKUPS) {
      this.pickups.shift();
    }
    this.pickups.push({
      id: this.nextEntityId++,
      kind,
      x: this.tmpXZ.x,
      y: 0.45,
      z: this.tmpXZ.z,
      amount,
      life: PICKUP_LIFETIME_SEC,
      bobPhase: 0,
    });
  }

  private canUsePickup(kind: PickupKind): boolean {
    if (kind === "health") return this.player.hp < this.player.maxHp;
    if (kind === "armor") return this.player.armor < this.player.maxArmor;
    return this.player.shells < this.player.maxShells;
  }

  private updatePickups(rawDt: number, simDt: number): void {
    const p = this.player;
    let writeIdx = 0;

    for (let i = 0; i < this.pickups.length; i += 1) {
      const pk = this.pickups[i];
      if (!pk) continue;

      pk.bobPhase += rawDt * 3.2;
      pk.life -= simDt;
      if (pk.life <= 0) {
        continue;
      }

      const dx = p.x - pk.x;
      const dz = p.z - pk.z;
      const dist = Math.hypot(dx, dz);
      const usable = this.canUsePickup(pk.kind);

      if (usable && dist <= PICKUP_VACUUM_RADIUS && dist > 1e-4) {
        const pull = Math.min(dist, 9.5 * simDt);
        pk.x += (dx / dist) * pull;
        pk.z += (dz / dist) * pull;
      }

      const postDist = Math.hypot(p.x - pk.x, p.z - pk.z);
      if (usable && postDist <= PICKUP_COLLECT_RADIUS) {
        let gained: number;
        if (pk.kind === "health") {
          gained = Math.min(p.maxHp - p.hp, pk.amount);
          p.hp += gained;
        } else if (pk.kind === "armor") {
          gained = Math.min(p.maxArmor - p.armor, pk.amount);
          p.armor += gained;
        } else {
          gained = Math.min(p.maxShells - p.shells, pk.amount);
          p.shells += gained;
        }
        if (gained > 0) {
          this.pushEvent({
            kind: "pickup-collected",
            pickupKind: pk.kind,
            amount: gained,
          });
        }
        continue;
      }

      this.pickups[writeIdx] = pk;
      writeIdx += 1;
    }

    this.pickups.length = writeIdx;
  }

  private cleanupDeadEnemiesAndAdvanceWave(): void {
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

    if (this.wave < TOTAL_WAVES) {
      this.wave += 1;
      this.spawnWaveEntities(this.wave);
      this.waveBannerEmittedForWave = this.wave;
      this.pushEvent({ kind: "wave-started", wave: this.wave });
    } else {
      this.mode = "victory";
      this.pushEvent({ kind: "run-victory" });
    }
  }

  private spawnWaveEntities(waveNumber: number): void {
    const entries = WAVE_SPAWNS[waveNumber - 1] ?? [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;
      this.spawnEnemyInternal(entry.kind, entry.x, entry.z, "advance", i);
    }
    this.autoAdvanceArmed = true;
  }

  private spawnEnemyInternal(
    kind: EnemyKind,
    x: number,
    z: number,
    aiState: EnemyAiState,
    indexHint: number,
  ): number {
    if (this.enemies.length >= MAX_ENEMIES) {
      return -1;
    }
    const radius = kind === "hell-knight" ? KNIGHT_RADIUS : IMP_RADIUS;
    const height = kind === "hell-knight" ? KNIGHT_HEIGHT : IMP_HEIGHT;
    const maxHp = kind === "hell-knight" ? KNIGHT_MAX_HP : IMP_MAX_HP;
    resolveCircleArenaAndObstacles(x, z, 0, radius, this.tmpXZ);
    const id = this.nextEntityId++;
    const yaw = Math.atan2(this.player.x - this.tmpXZ.x, this.player.z - this.tmpXZ.z);

    let stateTimer = 0.8 + (indexHint % 3) * 0.35;
    let staggerTimer = 0;
    if (aiState === "windup-green") {
      stateTimer = kind === "hell-knight" ? KNIGHT_WINDUP_SEC : IMP_WINDUP_SEC;
    } else if (aiState === "windup-red") {
      stateTimer = IMP_WINDUP_SEC;
    } else if (aiState === "staggered" || aiState === "embedded") {
      stateTimer = 2.0;
      staggerTimer = 2.0;
    }

    this.enemies.push({
      id,
      kind,
      x: this.tmpXZ.x,
      y: 0,
      z: this.tmpXZ.z,
      yaw,
      radius,
      height,
      hp: maxHp,
      maxHp,
      aiState,
      stateTimer,
      hitFlashTimer: 0,
      burningTimer: 0,
      staggerTimer,
      walkPhase: 0,
      attackCycle: indexHint % 2,
      strafeSign: indexHint % 2 === 0 ? 1 : -1,
      embedDamageAccum: 0,
    });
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
  ): number {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    const id = this.nextEntityId++;
    const radius = kind === "red-fire" ? 0.34 : 0.38;
    const damage =
      kind === "reflected-surge"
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
      life: 4.0,
      ownerEnemyId,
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
    } else if (p.hp <= 25) {
      mood = "critical";
    } else if (p.muzzleFlashTimer > 0 || p.shotgunRecoil > 0.35 || p.meleeAnimTimer > 0) {
      mood = "firing";
    }
    p.portraitMood = mood;
  }

  // --- Deterministic Debug & Showcase Helpers ---

  public setPlayerPose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    const cleanY = Math.max(0, finiteOrZero(y));
    resolveCircleArenaAndObstacles(
      finiteOrZero(x),
      finiteOrZero(z),
      cleanY,
      PLAYER_RADIUS,
      this.player,
    );
    this.player.y = cleanY;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.yaw = normalizeAngle(finiteOrZero(yaw));
    this.player.pitch = clamp(finiteOrZero(pitch), -MAX_PITCH_RAD, MAX_PITCH_RAD);
    this.player.grounded = cleanY <= 0.001;
  }

  public setPlayerVitals(hp: number, armor?: number, shells?: number, shieldHp?: number): void {
    this.player.hp = clamp(finiteOrZero(hp), 0, PLAYER_MAX_HP);
    if (armor !== undefined) {
      this.player.armor = clamp(finiteOrZero(armor), 0, PLAYER_MAX_ARMOR);
    }
    if (shells !== undefined) {
      this.player.shells = clamp(finiteOrZero(shells), 0, SHOTGUN_MAX_SHELLS);
    }
    if (shieldHp !== undefined) {
      this.player.shieldHp = clamp(finiteOrZero(shieldHp), 0, SHIELD_MAX_HP);
    }
    this.updatePortraitMood();
  }

  public spawnEnemy(
    kind: EnemyKind,
    x: number,
    z: number,
    aiState: EnemyAiState = "advance",
  ): number {
    return this.spawnEnemyInternal(
      kind,
      finiteOrZero(x),
      finiteOrZero(z),
      aiState,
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
    );
  }

  public clearEnemiesAndProjectiles(): void {
    this.enemies.length = 0;
    this.projectiles.length = 0;
    this.pickups.length = 0;
    if (this.thrownShield.active) {
      this.thrownShield = this.createDefaultThrownShield();
      this.thrownHitEnemyIds.clear();
      this.player.shieldState = "ready";
    }
    this.autoAdvanceArmed = false;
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
    p.shieldHp = SHIELD_MAX_HP;
    p.parryWindowTimer = 0;
    p.parryFlashTimer = 0.25;
    p.meleeCharges = MELEE_MAX_CHARGES;
    p.meleeRechargeProgress = 0;
    this.parriesCount += 1;
    this.score += PARRY_SCORE_BONUS;
    this.slowMoTimer = PARRY_SLOWMO_SEC;
    this.timeScale = PARRY_SLOWMO_SCALE;

    const dir = getLookDirection(p.yaw, p.pitch);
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
    );
    this.pushEvent({
      kind: "shield-parry",
      position: impactPos,
      reflected: true,
    });
    this.updatePortraitMood();
  }

  public forceWave(wave: number): void {
    const targetWave = clamp(Math.floor(finiteOrZero(wave)), 1, TOTAL_WAVES);
    this.wave = targetWave;
    this.clearEnemiesAndProjectiles();
    this.spawnWaveEntities(targetWave);
    this.waveBannerEmittedForWave = targetWave;
    this.pushEvent({ kind: "wave-started", wave: targetWave });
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
      this.pushEvent({ kind: "run-defeat" });
    }
    this.updatePortraitMood();
  }

  public resetVisualPhase(): void {
    this.visualClockSec = 0;
    this.player.stridePhase = 0;
    this.player.shotgunRecoil = 0;
    this.player.screenShake = 0;
    this.thrownShield.spinAngle = 0;
    for (const enemy of this.enemies) {
      enemy.walkPhase = 0;
    }
    for (const pk of this.pickups) {
      pk.bobPhase = 0;
    }
  }
}
