import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_UNLOCK_STAND_POS,
  createWalkableBreachState,
  stepWalkableBreach,
  tryBuyBreachUnlock,
} from "./breach.ts";
import { spawnBossEncounter, stepBossEnemy } from "./bossAi.ts";
import {
  ACTIVE_ITEMS,
  BOSSES,
  BOSS_ENCOUNTERS,
  CHAMBERS,
  CHEST_RARITY_COLORS,
  ENEMIES,
  GUNGEONEERS,
  GUNS,
  NPCS,
  PASSIVES,
  SHRINES,
  SYNERGIES,
  pickChestRarity,
  pickLootActive,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BANNER_DURATION_SEC,
  BLANK_DURATION_SEC,
  BLANK_RADIUS,
  BLANK_STUN_SEC,
  BOSS_DPS_CAP_BY_CHAMBER,
  BOSS_INTRO_DURATION_SEC,
  BREAKABLE_HP,
  BREAKABLE_RADIUS,
  BURN_ROLL_EXTINGUISH,
  CASING_MAGNET_RADIUS,
  CHAMBER_NAMES,
  CHEST_BREAK_HP,
  CHEST_RADIUS,
  CHEST_SOLID_RADIUS,
  DOOR_TRANSITION_COOLDOWN_SEC,
  DOOR_TRIGGER_DEPTH,
  DOOR_TRIGGER_HALF_WIDTH,
  DOUBLE_VISION_DURATION_SEC,
  EMPTY_THROW_CHARGE_SEC,
  ENRAGING_PHOTO_DURATION_SEC,
  FIRE_BUFFER_SEC,
  FIRE_IGNITE_DELAY_SEC,
  GUN_WHEEL_TIMESCALE,
  HOLSTER_RELOAD_SEC,
  INTERACT_RADIUS,
  LEAD_SKIN_DURATION_SEC,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_HAZARDS,
  MAX_ACTIVE_PROJECTILES,
  MAX_CHAMBER,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_CORPSES,
  MAX_ROOM_DECALS,
  MAX_ROOM_PICKUPS,
  MAX_SUMMON_SIGILS,
  PICKUP_COLLECT_RADIUS,
  PILOT_SHOP_DISCOUNT,
  PIT_FALL_DURATION_SEC,
  PIT_INVULN_SEC,
  PIT_ROLL_GRACE_SEC,
  PLAYER_HIT_INVULN_SEC,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  ROLL_BUFFER_SEC,
  ROLL_CONTACT_DAMAGE,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  ROLL_SPEED,
  SUMMON_SIGIL_DURATION_SEC,
  TABLE_FLIP_CLEAR_RADIUS,
  TABLE_FLIP_IFRAME_SEC,
  TABLE_HALF_H_HORIZ,
  TABLE_HALF_H_VERT,
  TABLE_HALF_W_HORIZ,
  TABLE_HALF_W_VERT,
  TABLE_RAGE_DURATION_SEC,
  TABLE_SIGHT_DURATION_SEC,
  TABLE_TECH_BLANK_RADIUS,
  TILE_SIZE,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import {
  circleIntersectsBox,
  clampToRoomInterior,
  createRng,
  generateChamberFloor,
  getRoomSpawnAfterDoor,
  isCircleClearOfRoomObstacles,
  isPointInBox,
  oppositeDirection,
} from "./dungeonGen.ts";
import {
  type AiCombatContext,
  type EnemyBulletOptions,
  type EnemyBulletVisual,
  dealsContactDamage,
  isEnemyFlying,
  pointToSegmentDistSq,
  raycastRoomEndpoint,
  stepRegularEnemy,
} from "./enemyAi.ts";
import { RoomFlowField, computeEnemySeparation, hasLineOfSight } from "./pathfinding.ts";
import type { GungeonRunOutcome } from "./storage.ts";
import type {
  ActiveItemId,
  ActiveItemSlotState,
  BannerState,
  BeamState,
  BlankWaveState,
  BossEncounterId,
  BossKind,
  BreakableKind,
  BreakableState,
  ChamberFloor,
  ChamberNumber,
  ChestRarity,
  ChestState,
  CompanionState,
  CorpseState,
  Direction,
  EnemyKind,
  EnemyState,
  FloorDecalKind,
  GamePhase,
  GunId,
  GunWheelState,
  GungeoneerId,
  GungeonRecords,
  HazardState,
  InteractPrompt,
  NpcState,
  PassiveId,
  PickupState,
  PlayerState,
  ProjectileState,
  RectBox,
  RoomData,
  RoomKind,
  ShellCasingState,
  ShopItemState,
  ShrineState,
  SimEvent,
  SimInput,
  SummonSigilState,
  SynergyId,
  TableState,
  WalkableBreachState,
  WeaponSlotState,
} from "./types.ts";

const CHAMBER_ROMAN: Readonly<Record<ChamberNumber, string>> = {
  1: "CHAMBER I",
  2: "CHAMBER II",
  3: "CHAMBER III",
  4: "CHAMBER IV",
  5: "CHAMBER V",
};

const CHAMBER_ENEMY_POOLS: Readonly<Record<ChamberNumber, readonly EnemyKind[]>> = {
  1: [
    "bullet-kin",
    "red-shotgun",
    "bullet-bat",
    "blobulon",
    "bookllet",
    "pinhead",
    "rubber-kin",
    "spent",
  ],
  2: [
    "bullet-kin",
    "red-shotgun",
    "blue-shotgun",
    "bullet-bat",
    "bookllet",
    "blobulon",
    "gun-cultist",
    "cubulon",
    "veteran-kin",
    "pinhead",
    "rubber-kin",
  ],
  3: [
    "red-shotgun",
    "blue-shotgun",
    "bookllet",
    "blobulon",
    "gun-nut",
    "gun-cultist",
    "veteran-kin",
    "cubulon",
    "sniper-shell",
    "pinhead",
    "lead-maiden",
  ],
  4: [
    "blue-shotgun",
    "gun-nut",
    "gun-cultist",
    "veteran-kin",
    "sniper-shell",
    "lead-maiden",
    "phaser-spider",
    "shelleton",
    "cubulon",
    "spent",
  ],
  5: [
    "blue-shotgun",
    "gun-nut",
    "gun-cultist",
    "veteran-kin",
    "sniper-shell",
    "lead-maiden",
    "phaser-spider",
    "shelleton",
    "pinhead",
    "cubulon",
  ],
};

const SELL_PRICE_BY_TIER: Readonly<Record<ChestRarity, number>> = {
  brown: 15,
  blue: 22,
  green: 30,
  red: 40,
  black: 50,
};

const BURST_INTERVAL_SEC = 0.055;
const FOOTSTEP_INTERVAL_SEC = 0.28;
const TABLE_BULLET_DAMAGE = 9;
const TABLE_PUSH_SPEED_MULT = 0.42;
const BELLO_STRIKE_COOLDOWN_SEC = 0.6;
const BELLO_RETALIATION_INTERVAL_SEC = 1.65;
const ENEMY_BURN_DPS = 6;
const ENEMY_POISON_DPS = 5;
const ELECTRIC_WATER_DPS = 18;
const JUNK_DAMAGE_BONUS_PER_STACK = 0.05;
const ICE_CUBE_DURATION_SEC = 6.0;
const TABLE_SIGHT_SLOW_DURATION_SEC = 1.5;
const TABLE_SIGHT_TIME_SCALE = 0.45;
const TELEGRAPH_AIM_LOCK_SEC = 0.15;
const MIMIC_TOUCH_RADIUS = 36;
const SELL_CREEP_AUTO_RADIUS = 120;

const EMPTY_EVENTS: readonly SimEvent[] = [];

const DIR_NORMALS: Readonly<Record<Direction, { readonly nx: number; readonly ny: number }>> = {
  north: { nx: 0, ny: -1 },
  south: { nx: 0, ny: 1 },
  east: { nx: 1, ny: 0 },
  west: { nx: -1, ny: 0 },
};

const BLOBULON_SPLIT_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -22],
  [0, 22],
];

const SHOP_USABLE: { readonly usable: true } = { usable: true };
const SHOP_UNUSABLE_CLOSED: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "SHOP CLOSED",
};
const SHOP_UNUSABLE_FULL_HEALTH: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "FULL HEALTH",
};
const SHOP_UNUSABLE_AMMO_FULL: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "AMMO FULL",
};
const SHOP_UNUSABLE_OWNED: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "OWNED",
};

const SCRATCH_RAY_END = { x: 0, y: 0 };

interface MutableAiCombatContext extends AiCombatContext {
  room: RoomData;
  player: PlayerState;
  enemies: readonly EnemyState[];
  projectiles: readonly ProjectileState[];
  chamber: ChamberNumber;
  dtSec: number;
  rng: () => number;
}

interface MimicRewardMeta {
  readonly rarity: ChestRarity;
  readonly rewardKind: "gun" | "passive" | "active";
}

export function getHeartDispenserPosition(room: Pick<RoomData, "kind" | "width" | "height">): {
  readonly x: number;
  readonly y: number;
} {
  if (room.kind === "boss") {
    return {
      x: WALL_MARGIN_X + 88,
      y: WALL_MARGIN_TOP + 76,
    };
  }
  return {
    x: WALL_MARGIN_X + 88,
    y: WALL_MARGIN_TOP + 84,
  };
}

function clampScalar(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) {
    a -= Math.PI * 2;
  }
  while (a < -Math.PI) {
    a += Math.PI * 2;
  }
  return a;
}

function clampPosToRoomInPlace(
  entity: { x: number; y: number },
  room: Pick<RoomData, "width" | "height">,
  radius: number,
): void {
  entity.x = clampScalar(entity.x, WALL_MARGIN_X + radius, room.width - WALL_MARGIN_X - radius);
  entity.y = clampScalar(
    entity.y,
    WALL_MARGIN_TOP + radius,
    room.height - WALL_MARGIN_BOTTOM - radius,
  );
}

function resolveCircleVsRectInPlace(
  entity: { x: number; y: number },
  radius: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): void {
  const x = entity.x;
  const y = entity.y;
  const closestX = clampScalar(x, bx, bx + bw);
  const closestY = clampScalar(y, by, by + bh);
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) {
    return;
  }
  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    entity.x = x + (dx / dist) * push;
    entity.y = y + (dy / dist) * push;
    return;
  }
  const leftDist = x - bx;
  const rightDist = bx + bw - x;
  const topDist = y - by;
  const bottomDist = by + bh - y;
  const minPen = Math.min(leftDist, rightDist, topDist, bottomDist);
  if (minPen === leftDist) {
    entity.x = bx - radius;
  } else if (minPen === rightDist) {
    entity.x = bx + bw + radius;
  } else if (minPen === topDist) {
    entity.y = by - radius;
  } else {
    entity.y = by + bh + radius;
  }
}

function isPedestalPickup(pickup: PickupState): boolean {
  return (
    pickup.kind === "gun-drop" ||
    pickup.kind === "passive-drop" ||
    pickup.kind === "active-drop" ||
    pickup.kind === "master-round"
  );
}

function isInteractPickup(pickup: PickupState): boolean {
  return (
    pickup.kind === "gun-drop" || pickup.kind === "passive-drop" || pickup.kind === "active-drop"
  );
}

function computeDirectionFromVector(dx: number, dy: number): Direction {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "east" : "west";
  }
  return dy >= 0 ? "south" : "north";
}

function getDirectionNormal(dir: Direction): { readonly nx: number; readonly ny: number } {
  return DIR_NORMALS[dir];
}

function boxOverlapsRect(ax: number, ay: number, aw: number, ah: number, b: RectBox): boolean {
  return ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y;
}

function isBossEncounterId(value: BossKind | BossEncounterId): value is BossEncounterId {
  return Object.prototype.hasOwnProperty.call(BOSS_ENCOUNTERS, value);
}

export class GungeonSimulation {
  phase: GamePhase = "select";
  selectedGungeoneer: GungeoneerId = "marine";
  breach: WalkableBreachState;
  gunWheel: GunWheelState = {
    open: false,
    selectedIndex: 0,
    holdElapsedSec: 0,
    timescale: 1.0,
  };
  floor: ChamberFloor;
  currentRoomId = 0;
  player: PlayerState;
  enemies: EnemyState[] = [];
  projectiles: ProjectileState[] = [];
  activeBeams: BeamState[] = [];
  hazards: HazardState[] = [];
  summonSigils: SummonSigilState[] = [];
  companion: CompanionState | null = null;
  casings: ShellCasingState[] = [];
  blankWaves: BlankWaveState[] = [];
  banner: BannerState | null = null;
  bossIntroTitle = "";
  bossIntroSubtitle = "";
  bossIntroQuote = "";
  bossIntroEncounter: BossEncounterId | null = null;
  bossIntroKind: BossKind | null = null;
  bossIntroTimerSec = 0;
  savedHalfHearts = 0;
  belloStrikes = 0;
  belloShopClosed = false;
  belloSpeechText = "";
  belloSpeechTimerSec = 0;
  lastWeaponSwapSec = 0;
  lastWeaponSwapName = "";
  hitstopSec = 0;
  tableSightSlowSec = 0;
  screenShake = 0;
  roomRevision = 1;
  score = 0;
  kills = 0;
  bossesSlain = 0;
  masterRounds = 0;
  hegemonyEarned = 0;
  runTimeSec = 0;
  killedBy = "";
  bossTookHit = false;
  godMode = false;
  unlockedGuns: readonly GunId[] = [];
  readonly discoveredGuns: GunId[] = [];
  readonly discoveredPassives: PassiveId[] = [];
  readonly discoveredActives: ActiveItemId[] = [];
  readonly discoveredEnemies: EnemyKind[] = [];
  readonly discoveredBosses: BossKind[] = [];

  private seed: number;
  private rng: () => number;
  private nextEntityId = 1;
  private readonly flowField = new RoomFlowField();
  private readonly piercedTargetIds = new Map<number, Set<number>>();
  private readonly consumedPassiveBonuses = new Set<PassiveId>();
  private readonly finiteAmmoProjectileIds = new Set<number>();
  private readonly projectileRedirectTimers = new Map<number, number>();
  private readonly hazardSources = new Map<number, string>();
  private readonly mimicRewards = new Map<number, MimicRewardMeta>();
  private readonly rollHitEnemyIds = new Set<number>();
  private readonly rollSlidTableIds = new Set<number>();
  private readonly pendingEvents: SimEvent[] = [];
  private readonly stepScratchEvents: SimEvent[] = [];
  private readonly breachScratchEvents: SimEvent[] = [];
  private currentStepEvents: SimEvent[] = [];
  private cachedTeleportFloor: ChamberFloor | null = null;
  private readonly cachedTeleportableRooms: RoomData[] = [];
  private cachedInteractPrompt: InteractPrompt | null = null;
  private cachedPromptSubKey = "";
  private cachedPromptValue = -1;
  private steppingProjectiles = false;
  private steppingHazards = false;
  private burstRemaining = 0;
  private burstTimerSec = 0;
  private burstGunId: GunId | null = null;
  private beamWasActive = false;
  private beamHazardTimerSec = 0;
  private doorCooldownSec = 0;
  private belloStrikeCooldownSec = 0;
  private belloRetaliationTimerSec = 0;
  private bossDpsWindowDamage = 0;
  private gotGunThisFloor = false;
  private angelShrineDamageMult = 1.0;
  private iceCubeActiveSec = 0;
  private readonly aiContext: MutableAiCombatContext;

  constructor(seed = 1337) {
    this.seed = seed >>> 0 || 1337;
    this.rng = createRng(this.seed);
    this.breach = createWalkableBreachState(this.selectedGungeoneer);
    this.player = this.createInitialPlayer("marine");
    this.floor = generateChamberFloor(
      1,
      this.seed,
      false,
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
      this.unlockedGuns,
    );
    this.placePlayerAtRoomCenter(this.getCurrentRoom());

    this.aiContext = {
      room: this.getCurrentRoom(),
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
      chamber: this.floor.chamber,
      dtSec: 0,
      rng: this.rng,
      flowField: this.flowField,
      hasLineOfSight,
      computeSeparation: computeEnemySeparation,
      moveEntity: (entity, dx, dy, blockPits) => {
        this.moveEntityWithObstacles(
          entity,
          entity.radius,
          dx,
          dy,
          this.getCurrentRoom(),
          blockPits,
        );
      },
      spawnEnemyBullet: (x, y, angle, speed, radius, visual, opts) => {
        this.spawnEnemyBullet(x, y, angle, speed, radius, visual, opts);
      },
      spawnEnemy: (kind, isBoss, x, y, opts) => {
        const entity = this.createEnemyEntity(kind, isBoss, x, y, opts);
        return this.pushEnemy(entity) ? entity : null;
      },
      queueSummonSigil: (kind, x, y) => {
        this.pushSummonSigil(kind, x, y);
      },
      spawnHazard: (kind, x, y, radius, durationSec, sourceLabel) => {
        this.pushHazard(
          {
            id: this.allocId(),
            kind,
            x,
            y,
            radius,
            timerSec: 0,
            durationSec,
            alive: true,
          },
          sourceLabel,
        );
      },
      spawnBeam: (beam) => {
        this.activeBeams.push(beam);
      },
      spawnExplosion: (x, y, radius, damagePlayer, sourceLabel) => {
        this.triggerEnemyExplosion(
          x,
          y,
          radius,
          damagePlayer === true,
          sourceLabel ?? "Explosion",
          this.currentStepEvents,
        );
      },
      damagePlayer: (sourceLabel, fullHeart) => {
        this.damagePlayer(
          sourceLabel,
          this.currentStepEvents,
          PLAYER_HIT_INVULN_SEC,
          fullHeart === true,
        );
      },
      knockbackPlayer: (dx, dy) => {
        this.moveEntityWithObstacles(
          this.player,
          PLAYER_RADIUS,
          dx,
          dy,
          this.getCurrentRoom(),
          false,
        );
      },
      addScreenShake: (amount) => {
        this.screenShake = Math.max(this.screenShake, amount);
      },
      emit: (ev) => {
        this.currentStepEvents.push(ev);
      },
    };
  }

  setUnlockedGuns(unlocked: readonly GunId[]): void {
    this.unlockedGuns = [...unlocked];
  }

  selectGungeoneer(gungeoneerId: GungeoneerId): void {
    this.selectedGungeoneer = gungeoneerId;
    const spot = BREACH_CHAR_SPOTS.find((s) => s.id === gungeoneerId);
    if (spot) {
      this.breach.facingX = spot.x < this.breach.x ? -1 : 1;
    }
    if (this.phase === "select") {
      this.player = this.createInitialPlayer(gungeoneerId);
    }
  }

  setBreachPosition(x: number, y: number, records?: GungeonRecords): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    this.breach.x = x;
    this.breach.y = y;
    const rec: GungeonRecords = records ?? {
      bestScore: 0,
      bestChamber: 1,
      totalKills: 0,
      runsWon: 0,
      masterRoundsBest: 0,
      hegemonyCredits: 0,
      unlockedGuns: this.unlockedGuns,
      discoveredGuns: this.discoveredGuns,
      discoveredPassives: this.discoveredPassives,
      discoveredActives: this.discoveredActives,
      discoveredEnemies: this.discoveredEnemies,
      discoveredBosses: this.discoveredBosses,
    };
    stepWalkableBreach(this.breach, 0, 0, 0, rec);
  }

  stepBreach(
    dtSec: number,
    moveX: number,
    moveY: number,
    interactJustPressed: boolean,
    records: GungeonRecords,
  ): {
    readonly startedRun: boolean;
    readonly updatedRecords: GungeonRecords | null;
    readonly events: readonly SimEvent[];
  } {
    const events = this.breachScratchEvents;
    events.length = 0;
    if (this.phase !== "select") {
      return { startedRun: false, updatedRecords: null, events };
    }
    this.unlockedGuns = records.unlockedGuns;
    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    const mx = Number.isFinite(moveX) ? moveX : 0;
    const my = Number.isFinite(moveY) ? moveY : 0;
    const res = stepWalkableBreach(this.breach, dt, mx, my, records);

    if (res.enterKeep) {
      this.startRun(this.selectedGungeoneer, undefined, records.unlockedGuns);
      events.push({ type: "chamber-enter", chamber: 1 });
      return { startedRun: true, updatedRecords: null, events };
    }

    if (interactJustPressed) {
      if (this.breach.nearKeepDoor) {
        this.startRun(this.selectedGungeoneer, undefined, records.unlockedGuns);
        events.push({ type: "chamber-enter", chamber: 1 });
        return { startedRun: true, updatedRecords: null, events };
      }
      if (this.breach.nearbyGungeoneer !== null) {
        const chosen = this.breach.nearbyGungeoneer;
        this.selectGungeoneer(chosen);
        const starterGun = GUNGEONEERS[chosen].startingGuns[0] ?? "marine-sidearm";
        events.push({ type: "weapon-swap", gunId: starterGun });
        events.push({
          type: "world-popup",
          text: `${GUNGEONEERS[chosen].name.toUpperCase()} READY!`,
          x: this.breach.x,
          y: this.breach.y - 26,
          colorHex: GUNGEONEERS[chosen].accentHex,
        });
        return { startedRun: false, updatedRecords: null, events };
      }
      if (this.breach.nearbyUnlockStand) {
        const purchase = tryBuyBreachUnlock(records);
        if (purchase.unlockedGun !== null) {
          this.unlockedGuns = purchase.nextRecords.unlockedGuns;
          this.recordDiscovery("gun", purchase.unlockedGun);
          this.breach.unlockNotice = `UNLOCKED ${GUNS[purchase.unlockedGun].name.toUpperCase()}!`;
          this.breach.unlockNoticeTimerSec = 3.0;
          events.push({
            type: "shop-buy",
            x: BREACH_UNLOCK_STAND_POS.x,
            y: BREACH_UNLOCK_STAND_POS.y,
          });
          events.push({
            type: "world-popup",
            text: `UNLOCKED ${GUNS[purchase.unlockedGun].name.toUpperCase()}!`,
            x: BREACH_UNLOCK_STAND_POS.x,
            y: BREACH_UNLOCK_STAND_POS.y - 28,
            colorHex: "#FACC15",
          });
          return { startedRun: false, updatedRecords: purchase.nextRecords, events };
        }
        this.breach.unlockNotice =
          purchase.cost > 0 ? `NEED ${String(purchase.cost)} KEEP CREDITS` : "ALL GUNS UNLOCKED!";
        this.breach.unlockNoticeTimerSec = 2.4;
        events.push({
          type: "shop-error",
          x: BREACH_UNLOCK_STAND_POS.x,
          y: BREACH_UNLOCK_STAND_POS.y,
        });
      }
    }

    return { startedRun: false, updatedRecords: null, events };
  }

  startRun(
    gungeoneerId: GungeoneerId = this.selectedGungeoneer,
    seed?: number,
    unlockedGuns?: readonly GunId[],
  ): void {
    if (seed !== undefined) {
      this.seed = seed >>> 0 || 1337;
    } else {
      this.seed = (this.seed * 1664525 + 1013904223) >>> 0 || 1337;
    }
    if (unlockedGuns !== undefined) {
      this.unlockedGuns = [...unlockedGuns];
    }
    this.rng = createRng(this.seed);
    this.nextEntityId = 1;
    this.selectedGungeoneer = gungeoneerId;
    this.player = this.createInitialPlayer(gungeoneerId);
    this.recordInitialLoadoutDiscoveries();
    this.floor = generateChamberFloor(
      1,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
      this.unlockedGuns,
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.companion = this.createCompanionIfEligible();
    this.phase = "playing";
    this.gunWheel.open = false;
    this.gunWheel.selectedIndex = 0;
    this.gunWheel.holdElapsedSec = 0;
    this.gunWheel.timescale = 1.0;
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroQuote = "";
    this.bossIntroEncounter = null;
    this.bossIntroKind = null;
    this.bossIntroTimerSec = 0;
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.belloRetaliationTimerSec = 0;
    this.lastWeaponSwapSec = 0;
    this.lastWeaponSwapName = "";
    this.doorCooldownSec = 0;
    this.belloStrikeCooldownSec = 0;
    this.bossDpsWindowDamage = 0;
    this.gotGunThisFloor = false;
    this.angelShrineDamageMult = 1.0;
    this.iceCubeActiveSec = 0;
    this.tableSightSlowSec = 0;
    this.consumedPassiveBonuses.clear();
    this.pendingEvents.length = 0;
    this.stepScratchEvents.length = 0;
    this.cachedTeleportFloor = null;
    this.cachedTeleportableRooms.length = 0;
    this.cachedInteractPrompt = null;
    this.hitstopSec = 0;
    this.screenShake = 0;
    this.score = 0;
    this.kills = 0;
    this.bossesSlain = 0;
    this.masterRounds = 0;
    this.hegemonyEarned = 0;
    this.runTimeSec = 0;
    this.killedBy = "";
    this.bossTookHit = false;
    this.flowField.invalidate();
    this.roomRevision += 1;
    this.showBanner(CHAMBER_ROMAN[1], CHAMBER_NAMES[1], CHAMBERS[1].accentHex, "chamber", "1");
  }

  resetToBreach(): void {
    this.godMode = false;
    this.selectedGungeoneer = "marine";
    this.breach = createWalkableBreachState(this.selectedGungeoneer);
    this.player = this.createInitialPlayer("marine");
    this.floor = generateChamberFloor(
      1,
      this.seed,
      false,
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
      this.unlockedGuns,
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.companion = null;
    this.phase = "select";
    this.gunWheel.open = false;
    this.gunWheel.selectedIndex = 0;
    this.gunWheel.holdElapsedSec = 0;
    this.gunWheel.timescale = 1.0;
    this.banner = null;
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroQuote = "";
    this.bossIntroEncounter = null;
    this.bossIntroKind = null;
    this.bossIntroTimerSec = 0;
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.belloRetaliationTimerSec = 0;
    this.lastWeaponSwapSec = 0;
    this.lastWeaponSwapName = "";
    this.doorCooldownSec = 0;
    this.belloStrikeCooldownSec = 0;
    this.bossDpsWindowDamage = 0;
    this.gotGunThisFloor = false;
    this.angelShrineDamageMult = 1.0;
    this.iceCubeActiveSec = 0;
    this.tableSightSlowSec = 0;
    this.consumedPassiveBonuses.clear();
    this.pendingEvents.length = 0;
    this.stepScratchEvents.length = 0;
    this.cachedTeleportFloor = null;
    this.cachedTeleportableRooms.length = 0;
    this.cachedInteractPrompt = null;
    this.hitstopSec = 0;
    this.screenShake = 0;
    this.flowField.invalidate();
    this.roomRevision += 1;
  }

  recordDiscovery(
    category: "gun" | "passive" | "active" | "enemy" | "boss",
    id: GunId | PassiveId | ActiveItemId | EnemyKind | BossKind,
  ): void {
    switch (category) {
      case "gun": {
        const gunId = id as GunId;
        if (!this.discoveredGuns.includes(gunId)) {
          this.discoveredGuns.push(gunId);
        }
        break;
      }
      case "passive": {
        const passiveId = id as PassiveId;
        if (!this.discoveredPassives.includes(passiveId)) {
          this.discoveredPassives.push(passiveId);
        }
        break;
      }
      case "active": {
        const activeId = id as ActiveItemId;
        if (!this.discoveredActives.includes(activeId)) {
          this.discoveredActives.push(activeId);
        }
        break;
      }
      case "enemy": {
        const enemyKind = id as EnemyKind;
        if (!this.discoveredEnemies.includes(enemyKind)) {
          this.discoveredEnemies.push(enemyKind);
        }
        break;
      }
      case "boss": {
        const bossKind = id as BossKind;
        if (!this.discoveredBosses.includes(bossKind)) {
          this.discoveredBosses.push(bossKind);
        }
        break;
      }
    }
  }

  getRunOutcome(won: boolean): GungeonRunOutcome {
    return {
      score: Math.floor(this.score),
      chamber: this.floor.chamber,
      kills: this.kills,
      won,
      masterRounds: this.masterRounds,
      hegemonyEarned: this.hegemonyEarned,
      discoveredGuns: [...this.discoveredGuns],
      discoveredPassives: [...this.discoveredPassives],
      discoveredActives: [...this.discoveredActives],
      discoveredEnemies: [...this.discoveredEnemies],
      discoveredBosses: [...this.discoveredBosses],
    };
  }

  getCurrentRoom(): RoomData {
    const room = this.floor.rooms[this.currentRoomId] ?? this.floor.rooms[0];
    if (!room) {
      throw new Error("ChamberFloor has no rooms");
    }
    return room;
  }

  getActiveWeaponSlot(): WeaponSlotState {
    const slot = this.player.weapons[this.player.activeWeaponIndex] ?? this.player.weapons[0];
    if (!slot) {
      return this.createWeaponSlot("marine-sidearm", false);
    }
    return slot;
  }

  getWeaponChargeRatio(): number {
    const slot = this.getActiveWeaponSlot();
    const def = GUNS[slot.gunId];
    if (this.player.emptyThrowChargeSec > 0) {
      return clampScalar(this.player.emptyThrowChargeSec / EMPTY_THROW_CHARGE_SEC, 0, 1);
    }
    const target = this.getEffectiveChargeSec(def);
    if (target <= 0 || this.player.chargeSec <= 0) {
      return 0;
    }
    return clampScalar(this.player.chargeSec / target, 0, 1);
  }

  getActiveBeamElement(): "fire" | "energy" | "water" | null {
    for (let i = 0; i < this.activeBeams.length; i += 1) {
      const b = this.activeBeams[i];
      if (b && b.owner === "player" && b.element !== "laser") {
        return b.element;
      }
    }
    return null;
  }

  hasActiveFireHazard(): boolean {
    for (let i = 0; i < this.hazards.length; i += 1) {
      const h = this.hazards[i];
      if (h && h.alive && h.kind === "fire") {
        return true;
      }
    }
    return false;
  }

  getActiveItemSlot(): ActiveItemSlotState | null {
    const list = this.player.activeItems;
    if (list.length === 0) {
      return null;
    }
    const current = list[this.player.activeItemIndex];
    if (current && !current.consumed) {
      return current;
    }
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = i;
        return slot;
      }
    }
    return null;
  }

  cycleActiveItem(): boolean {
    const list = this.player.activeItems;
    if (list.length <= 1) {
      return false;
    }
    for (let offset = 1; offset <= list.length; offset += 1) {
      const idx = (this.player.activeItemIndex + offset) % list.length;
      const slot = list[idx];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = idx;
        return true;
      }
    }
    return false;
  }

  openGunWheel(open: boolean): void {
    if (open && this.phase === "playing" && this.player.weapons.length > 0) {
      this.gunWheel.open = true;
      this.gunWheel.selectedIndex = clampScalar(
        this.player.activeWeaponIndex,
        0,
        Math.max(0, this.player.weapons.length - 1),
      );
      this.gunWheel.timescale = GUN_WHEEL_TIMESCALE;
      this.player.chargeSec = 0;
      this.player.emptyThrowChargeSec = 0;
      this.beamWasActive = false;
    } else {
      this.gunWheel.open = false;
      this.gunWheel.holdElapsedSec = 0;
      this.gunWheel.timescale = 1.0;
    }
  }

  setGunWheelSelection(index: number): void {
    const len = this.player.weapons.length;
    if (len <= 0) {
      return;
    }
    this.gunWheel.selectedIndex = ((Math.floor(index) % len) + len) % len;
  }

  confirmGunWheelSelection(): boolean {
    const targetIdx = this.gunWheel.selectedIndex;
    this.openGunWheel(false);
    return this.selectWeaponByIndex(targetIdx, this.pendingEvents);
  }

  selectWeaponByIndex(index: number, events?: SimEvent[]): boolean {
    const p = this.player;
    if (index < 0 || index >= p.weapons.length || index === p.activeWeaponIndex) {
      return false;
    }
    p.previousWeaponIndex = p.activeWeaponIndex;
    p.activeWeaponIndex = index;
    p.isReloading = false;
    p.reloadElapsedSec = 0;
    p.chargeSec = 0;
    p.emptyThrowChargeSec = 0;
    p.fireCooldownSec = Math.min(p.fireCooldownSec, 0.08);
    this.burstRemaining = 0;
    this.burstGunId = null;
    const newSlot = this.getActiveWeaponSlot();
    this.lastWeaponSwapSec = 1.8;
    this.lastWeaponSwapName = GUNS[newSlot.gunId].name;
    const ev: SimEvent = { type: "weapon-swap", gunId: newSlot.gunId };
    if (events) {
      events.push(ev);
    } else {
      this.pendingEvents.push(ev);
    }
    return true;
  }

  quickSwapWeapon(events?: SimEvent[]): boolean {
    const p = this.player;
    if (p.weapons.length <= 1) {
      return false;
    }
    let target = p.previousWeaponIndex;
    if (target < 0 || target >= p.weapons.length || target === p.activeWeaponIndex) {
      target = (p.activeWeaponIndex + 1) % p.weapons.length;
    }
    return this.selectWeaponByIndex(target, events);
  }

  private canDropEquipment(): boolean {
    return this.phase === "playing" || this.phase === "paused" || this.phase === "map";
  }

  dropCurrentGun(events?: SimEvent[]): boolean {
    if (!this.canDropEquipment()) {
      return false;
    }
    const p = this.player;
    if (p.weapons.length <= 1) {
      return false;
    }
    const slot = p.weapons[p.activeWeaponIndex];
    if (!slot) {
      return false;
    }
    const starterGun = GUNGEONEERS[p.gungeoneerId].startingGuns[0];
    if (slot.gunId === starterGun) {
      return false;
    }

    const removedIdx = p.activeWeaponIndex;
    const def = GUNS[slot.gunId];
    p.weapons.splice(removedIdx, 1);
    if (def.curseBonus) {
      p.curse = Math.max(0, p.curse - def.curseBonus);
    }
    p.activeWeaponIndex = Math.min(removedIdx, p.weapons.length - 1);
    p.previousWeaponIndex = 0;
    p.isReloading = false;
    p.reloadElapsedSec = 0;
    p.chargeSec = 0;
    p.emptyThrowChargeSec = 0;
    this.burstRemaining = 0;
    this.burstGunId = null;

    const room = this.getCurrentRoom();
    const outEvents = events ?? this.pendingEvents;
    if (this.tryAutoSellToCreep(room, def.tier, def.name, outEvents)) {
      this.reevaluateSynergiesAfterDrop();
      return true;
    }

    const dropPos = this.findClearPickupPosition(room, p.x, p.y + 26);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "gun-drop",
      x: dropPos.x,
      y: dropPos.y,
      vx: 0,
      vy: 0,
      value: 1,
      gunId: slot.gunId,
      gunClip: slot.clip,
      gunReserve: slot.reserve,
      label: def.name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    outEvents.push({
      type: "world-popup",
      text: `DROPPED ${def.name.toUpperCase()}`,
      x: dropPos.x,
      y: dropPos.y - 22,
      colorHex: "#CBD5E1",
    });
    this.reevaluateSynergiesAfterDrop();
    return true;
  }

  dropCurrentActive(events?: SimEvent[]): boolean {
    if (!this.canDropEquipment()) {
      return false;
    }
    const p = this.player;
    const slot = this.getActiveItemSlot();
    if (!slot) {
      return false;
    }
    const idx = p.activeItems.indexOf(slot);
    if (idx < 0) {
      return false;
    }
    const def = ACTIVE_ITEMS[slot.itemId];
    p.activeItems.splice(idx, 1);
    if (def.curseBonus) {
      p.curse = Math.max(0, p.curse - def.curseBonus);
    }
    p.activeItemIndex = Math.max(0, Math.min(p.activeItemIndex, p.activeItems.length - 1));

    const room = this.getCurrentRoom();
    const outEvents = events ?? this.pendingEvents;
    if (this.tryAutoSellToCreep(room, def.tier, def.name, outEvents)) {
      return true;
    }

    const dropPos = this.findClearPickupPosition(room, p.x, p.y + 26);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "active-drop",
      x: dropPos.x,
      y: dropPos.y,
      vx: 0,
      vy: 0,
      value: 1,
      activeItemId: slot.itemId,
      activeCharge: slot.chargeCurrent,
      label: def.name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    outEvents.push({
      type: "world-popup",
      text: `DROPPED ${def.name.toUpperCase()}`,
      x: dropPos.x,
      y: dropPos.y - 22,
      colorHex: "#CBD5E1",
    });
    return true;
  }

  dropPassive(passiveId: PassiveId, events?: SimEvent[]): boolean {
    if (!this.canDropEquipment()) {
      return false;
    }
    const p = this.player;
    if (passiveId === GUNGEONEERS[p.gungeoneerId].startingPassive || passiveId === "master-round") {
      return false;
    }
    const idx = p.passives.indexOf(passiveId);
    if (idx < 0) {
      return false;
    }
    if (passiveId === "heart-holster" && p.maxHalfHearts <= 2) {
      return false;
    }
    const def = PASSIVES[passiveId];
    p.passives.splice(idx, 1);
    if (passiveId === "heart-holster" && p.maxHalfHearts > 2) {
      p.maxHalfHearts -= 2;
      p.halfHearts = Math.min(p.halfHearts, p.maxHalfHearts);
    }
    if (passiveId === "dog-sense" && p.gungeoneerId !== "hunter" && !this.hasPassive("dog-sense")) {
      this.companion = null;
    }
    if (def.curseBonus) {
      p.curse = Math.max(0, p.curse - def.curseBonus);
    }

    const room = this.getCurrentRoom();
    const outEvents = events ?? this.pendingEvents;
    if (this.tryAutoSellToCreep(room, def.tier, def.name, outEvents)) {
      this.reevaluateSynergiesAfterDrop();
      return true;
    }

    const dropPos = this.findClearPickupPosition(room, p.x, p.y + 26);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "passive-drop",
      x: dropPos.x,
      y: dropPos.y,
      vx: 0,
      vy: 0,
      value: 1,
      passiveId,
      bonusConsumed: true,
      label: def.name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    outEvents.push({
      type: "world-popup",
      text: `DROPPED ${def.name.toUpperCase()}`,
      x: dropPos.x,
      y: dropPos.y - 22,
      colorHex: "#CBD5E1",
    });
    this.reevaluateSynergiesAfterDrop();
    return true;
  }

  getTeleportableRooms(): readonly RoomData[] {
    const rooms = this.floor.rooms;
    const cached = this.cachedTeleportableRooms;
    if (this.cachedTeleportFloor === this.floor) {
      let matchIdx = 0;
      let same = true;
      for (let i = 0; i < rooms.length; i += 1) {
        const room = rooms[i];
        if (room && room.visited && room.hasTeleporter && room.cleared) {
          if (cached[matchIdx] !== room) {
            same = false;
            break;
          }
          matchIdx += 1;
        }
      }
      if (same && matchIdx === cached.length) {
        return cached;
      }
    }
    this.cachedTeleportFloor = this.floor;
    cached.length = 0;
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      if (room && room.visited && room.hasTeleporter && room.cleared) {
        cached.push(room);
      }
    }
    return cached;
  }

  teleportToRoom(roomId: number): boolean {
    const current = this.getCurrentRoom();
    if (current.locked) {
      return false;
    }
    const target = this.floor.rooms.find((r) => r.id === roomId);
    if (!target || !target.visited || !target.hasTeleporter || !target.cleared) {
      return false;
    }
    this.settleInFlightThrownGuns(current);
    this.currentRoomId = target.id;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(target);
    this.repositionCompanionNearPlayer(target);
    this.doorCooldownSec = DOOR_TRANSITION_COOLDOWN_SEC;
    this.flowField.invalidate();
    this.pendingEvents.push({ type: "teleporter-warp", x: this.player.x, y: this.player.y });
    this.onEnterNonCombatRoomHooks(target, this.pendingEvents);
    this.roomRevision += 1;
    return true;
  }

  advanceToNextChamber(): void {
    if (this.floor.chamber >= MAX_CHAMBER) {
      this.phase = "victory";
      this.showBanner(
        "CALIBER KEEP CONQUERED!",
        "The Relic of First Fire Claimed",
        "#FACC15",
        "chamber",
        "5",
      );
      return;
    }
    const nextChamber = (this.floor.chamber + 1) as ChamberNumber;
    this.player.blanks = Math.max(this.player.blanks, 2);
    this.player.chaffStealReady = false;
    this.savedHalfHearts = 0;
    if (!this.belloShopClosed) {
      this.belloStrikes = 0;
    }
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.belloRetaliationTimerSec = 0;
    this.gotGunThisFloor = false;
    this.bossDpsWindowDamage = 0;
    this.floor = generateChamberFloor(
      nextChamber,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
      this.unlockedGuns,
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.repositionCompanionNearPlayer(this.getCurrentRoom());
    this.phase = "playing";
    this.flowField.invalidate();
    this.roomRevision += 1;
    this.showBanner(
      CHAMBER_ROMAN[nextChamber],
      CHAMBER_NAMES[nextChamber],
      CHAMBERS[nextChamber].accentHex,
      "chamber",
      String(nextChamber),
    );
  }

  getNearestInteractPrompt(): InteractPrompt | null {
    if (this.phase === "select") {
      if (this.breach.nearKeepDoor) {
        return this.resolveCachedInteractPrompt(
          BREACH_KEEP_DOOR_POS.x,
          BREACH_KEEP_DOOR_POS.y + 18,
          "breach-door",
          -10,
          true,
          "ENTER CALIBER KEEP",
          0,
          "ENTER CALIBER KEEP",
        );
      }
      if (this.breach.nearbyGungeoneer !== null) {
        const id = this.breach.nearbyGungeoneer;
        const spot = BREACH_CHAR_SPOTS.find((s) => s.id === id);
        if (spot) {
          const label =
            id === this.selectedGungeoneer
              ? `${GUNGEONEERS[id].name.toUpperCase()} (ACTIVE)`
              : `SELECT ${GUNGEONEERS[id].name.toUpperCase()}`;
          return this.resolveCachedInteractPrompt(
            spot.x,
            spot.y - 34,
            "breach-char",
            -11,
            true,
            label,
            0,
            label,
          );
        }
      }
      if (this.breach.nearbyUnlockStand) {
        return this.resolveCachedInteractPrompt(
          BREACH_UNLOCK_STAND_POS.x,
          BREACH_UNLOCK_STAND_POS.y - 34,
          "breach-unlock",
          -12,
          true,
          "BOLT & SPROCKET UNLOCKS",
          0,
          "BOLT & SPROCKET UNLOCKS",
        );
      }
      this.cachedInteractPrompt = null;
      return null;
    }

    const room = this.getCurrentRoom();
    const px = this.player.x;
    const py = this.player.y;
    let bestDistSq = INTERACT_RADIUS * INTERACT_RADIUS;
    let bestKind: InteractPrompt["kind"] | null = null;
    let bestTable: TableState | null = null;
    let bestChest: ChestState | null = null;
    let bestShop: ShopItemState | null = null;
    let bestPickup: PickupState | null = null;
    let bestShrine: ShrineState | null = null;
    let bestNpc: NpcState | null = null;
    let bestElevX = 0;
    let bestElevY = 0;
    let bestDispX = 0;
    let bestDispY = 0;

    for (const table of room.tables) {
      if (!table.flipped && !table.broken) {
        const dx = table.x - px;
        const dy = table.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "table";
          bestTable = table;
        }
      }
    }

    for (const chest of room.chests) {
      if (!chest.opened && !chest.broken) {
        const dx = chest.x - px;
        const dy = chest.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "chest";
          bestChest = chest;
        }
      }
    }

    const allowShopItems = room.kind !== "shop" || !this.belloShopClosed;
    if (allowShopItems) {
      for (const item of room.shopItems) {
        if (!item.purchased) {
          const dx = item.x - px;
          const dy = item.y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 <= bestDistSq) {
            bestDistSq = d2;
            bestKind = "shop";
            bestShop = item;
          }
        }
      }
    }

    for (const shrine of room.shrines) {
      if (!shrine.used) {
        const dx = shrine.x - px;
        const dy = shrine.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "shrine";
          bestShrine = shrine;
        }
      }
    }

    for (const npc of room.npcs) {
      const dx = npc.x - px;
      const dy = npc.y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestKind = npc.kind === "sell-creep" ? "npc-sell" : "npc-cursula";
        bestNpc = npc;
      }
    }

    for (const pickup of room.pickups) {
      if (!pickup.collected && isInteractPickup(pickup)) {
        const dx = pickup.x - px;
        const dy = pickup.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "pickup";
          bestPickup = pickup;
        }
      }
    }

    if (room.hasHeartDispenser) {
      const dispX = WALL_MARGIN_X + 88;
      const dispY = room.kind === "boss" ? WALL_MARGIN_TOP + 76 : WALL_MARGIN_TOP + 84;
      const dx = dispX - px;
      const dy = dispY - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestKind = "heart-dispenser";
        bestDispX = dispX;
        bestDispY = dispY;
      }
    }

    if (room.kind === "boss" && room.elevatorOpen) {
      const elevX = room.width * 0.5;
      const elevY = WALL_MARGIN_TOP + 68;
      const dx = elevX - px;
      const dy = elevY - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestKind = "elevator";
        bestElevX = elevX;
        bestElevY = elevY;
      }
    }

    if (bestKind === null) {
      this.cachedInteractPrompt = null;
      return null;
    }
    if (bestKind === "table" && bestTable) {
      return this.resolveCachedInteractPrompt(
        bestTable.x,
        bestTable.y - 24,
        "table",
        bestTable.id,
        true,
        "FLIP TABLE",
        0,
        "FLIP TABLE",
      );
    }
    if (bestKind === "chest" && bestChest) {
      if (bestChest.jammed) {
        return this.resolveCachedInteractPrompt(
          bestChest.x,
          bestChest.y - 32,
          "chest",
          bestChest.id,
          false,
          "LOCK JAMMED",
          0,
          "LOCK JAMMED",
        );
      }
      const canAfford = this.player.keys >= 1;
      const label = canAfford ? "OPEN (1 KEY)" : "NEED 1 KEY";
      return this.resolveCachedInteractPrompt(
        bestChest.x,
        bestChest.y - 32,
        "chest",
        bestChest.id,
        canAfford,
        label,
        0,
        label,
      );
    }
    if (bestKind === "shop" && bestShop) {
      const isSteal = this.player.chaffStealReady;
      const price = isSteal ? 0 : this.getEffectiveShopPrice(bestShop, room);
      const availability = this.checkShopItemUsable(bestShop, room);
      const canAfford = availability.usable && (isSteal || this.player.casings >= price);
      const subKey = availability.usable
        ? isSteal
          ? `STEAL:${bestShop.label}`
          : bestShop.label
        : availability.reason;
      const value = availability.usable ? price : -1;
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "shop" &&
        cached.targetId === bestShop.id &&
        cached.x === bestShop.x &&
        cached.y === bestShop.y - 32 &&
        cached.affordable === canAfford &&
        this.cachedPromptSubKey === subKey &&
        this.cachedPromptValue === value
      ) {
        return cached;
      }
      const label = !availability.usable
        ? availability.reason
        : isSteal
          ? `STEAL ${bestShop.label.toUpperCase()} (FREE)`
          : `BUY ${bestShop.label.toUpperCase()} (${String(price)})`;
      return this.storeCachedInteractPrompt(
        bestShop.x,
        bestShop.y - 32,
        "shop",
        bestShop.id,
        canAfford,
        subKey,
        value,
        label,
      );
    }
    if (bestKind === "shrine" && bestShrine) {
      if (bestShrine.kind === "dice") {
        return this.resolveCachedInteractPrompt(
          bestShrine.x,
          bestShrine.y - 34,
          "shrine",
          bestShrine.id,
          true,
          "DICE",
          0,
          "ROLL DICE SHRINE",
        );
      }
      if (bestShrine.kind === "angel") {
        const canOffer = this.player.maxHalfHearts > 2;
        const label = canOffer ? "OFFER 1 HEART (+25% DMG)" : "NEED >1 MAX HEART";
        return this.resolveCachedInteractPrompt(
          bestShrine.x,
          bestShrine.y - 34,
          "shrine",
          bestShrine.id,
          canOffer,
          label,
          0,
          label,
        );
      }
      const cost = this.getCleanseShrineCost();
      const hasCurse = this.player.curse > 0;
      const canAfford = hasCurse && this.player.casings >= cost;
      const label = !hasCurse ? "NO CURSE TO CLEANSE" : `CLEANSE CURSE (${String(cost)})`;
      return this.resolveCachedInteractPrompt(
        bestShrine.x,
        bestShrine.y - 34,
        "shrine",
        bestShrine.id,
        canAfford,
        hasCurse ? "CLEANSE" : "NONE",
        cost,
        label,
      );
    }
    if ((bestKind === "npc-sell" || bestKind === "npc-cursula") && bestNpc) {
      if (bestNpc.kind === "sell-creep") {
        const sellTarget = this.getSellCreepPreview();
        const label = sellTarget
          ? `SELL ${sellTarget.name.toUpperCase()} (+${String(sellTarget.price)})`
          : "DROP A GUN TO SELL";
        return this.resolveCachedInteractPrompt(
          bestNpc.x,
          bestNpc.y - 32,
          "npc-sell",
          bestNpc.id,
          sellTarget !== null,
          sellTarget ? sellTarget.name : "NONE",
          sellTarget ? sellTarget.price : 0,
          label,
        );
      }
      return this.resolveCachedInteractPrompt(
        bestNpc.x,
        bestNpc.y - 32,
        "npc-cursula",
        bestNpc.id,
        true,
        "HEXELLA",
        0,
        "TALK TO HEXELLA",
      );
    }
    if (bestKind === "pickup" && bestPickup) {
      const rawLabel = bestPickup.label ?? "LOOT";
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "pickup" &&
        cached.targetId === bestPickup.id &&
        cached.x === bestPickup.x &&
        cached.y === bestPickup.y - 28 &&
        cached.affordable &&
        this.cachedPromptSubKey === rawLabel &&
        this.cachedPromptValue === 0
      ) {
        return cached;
      }
      return this.storeCachedInteractPrompt(
        bestPickup.x,
        bestPickup.y - 28,
        "pickup",
        bestPickup.id,
        true,
        rawLabel,
        0,
        `TAKE ${rawLabel.toUpperCase()}`,
      );
    }
    if (bestKind === "heart-dispenser") {
      const needsHeal = this.player.halfHearts < this.player.maxHalfHearts;
      const canDispense = this.savedHalfHearts > 0 && needsHeal;
      const subKey = this.savedHalfHearts <= 0 ? "E" : needsHeal ? "D" : "S";
      const value = this.savedHalfHearts;
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "heart-dispenser" &&
        cached.targetId === -2 &&
        cached.x === bestDispX &&
        cached.y === bestDispY - 32 &&
        cached.affordable === canDispense &&
        this.cachedPromptSubKey === subKey &&
        this.cachedPromptValue === value
      ) {
        return cached;
      }
      const label =
        value <= 0
          ? "DISPENSER EMPTY"
          : !needsHeal
            ? `SAVED HEARTS (${String(value)})`
            : `DISPENSE HEART (${String(value)})`;
      return this.storeCachedInteractPrompt(
        bestDispX,
        bestDispY - 32,
        "heart-dispenser",
        -2,
        canDispense,
        subKey,
        value,
        label,
      );
    }
    const elevLabel = this.floor.chamber < MAX_CHAMBER ? "DESCEND ELEVATOR" : "CLAIM VICTORY";
    return this.resolveCachedInteractPrompt(
      bestElevX,
      bestElevY - 36,
      "elevator",
      -1,
      true,
      elevLabel,
      0,
      elevLabel,
    );
  }

  private resolveCachedInteractPrompt(
    x: number,
    y: number,
    kind: InteractPrompt["kind"],
    targetId: number,
    affordable: boolean,
    subKey: string,
    value: number,
    label: string,
  ): InteractPrompt {
    const cached = this.cachedInteractPrompt;
    if (
      cached &&
      cached.kind === kind &&
      cached.targetId === targetId &&
      cached.x === x &&
      cached.y === y &&
      cached.affordable === affordable &&
      this.cachedPromptSubKey === subKey &&
      this.cachedPromptValue === value
    ) {
      return cached;
    }
    return this.storeCachedInteractPrompt(x, y, kind, targetId, affordable, subKey, value, label);
  }

  private storeCachedInteractPrompt(
    x: number,
    y: number,
    kind: InteractPrompt["kind"],
    targetId: number,
    affordable: boolean,
    subKey: string,
    value: number,
    label: string,
  ): InteractPrompt {
    const prompt: InteractPrompt = { x, y, label, kind, targetId, affordable };
    this.cachedInteractPrompt = prompt;
    this.cachedPromptSubKey = subKey;
    this.cachedPromptValue = value;
    return prompt;
  }

  step(dtSec: number, input: SimInput): readonly SimEvent[] {
    return this.stepInto(dtSec, input);
  }

  stepInto(dtSec: number, input: SimInput, out?: SimEvent[]): readonly SimEvent[] {
    if (out) {
      out.length = 0;
    }
    const rawDt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    const dt =
      this.phase === "playing" && this.gunWheel.open ? rawDt * this.gunWheel.timescale : rawDt;

    this.screenShake = Math.max(0, this.screenShake - rawDt * 28);
    this.lastWeaponSwapSec = Math.max(0, this.lastWeaponSwapSec - rawDt);
    this.doorCooldownSec = Math.max(0, this.doorCooldownSec - dt);
    this.belloStrikeCooldownSec = Math.max(0, this.belloStrikeCooldownSec - dt);
    this.iceCubeActiveSec = Math.max(0, this.iceCubeActiveSec - dt);

    if (this.belloSpeechTimerSec > 0) {
      this.belloSpeechTimerSec = Math.max(0, this.belloSpeechTimerSec - rawDt);
      if (this.belloSpeechTimerSec <= 0) {
        this.belloSpeechText = "";
      }
    }

    if (this.banner) {
      this.banner.remainingSec -= rawDt;
      if (this.banner.remainingSec <= 0) {
        this.banner = null;
      }
    }

    if (this.phase === "boss-intro") {
      this.bossIntroTimerSec -= rawDt;
      if (this.bossIntroTimerSec <= 0 || input.interactJustPressed) {
        this.bossIntroTimerSec = 0;
        this.phase = "playing";
      }
      return out ?? EMPTY_EVENTS;
    }

    if (this.phase !== "playing") {
      this.activeBeams.length = 0;
      return out ?? EMPTY_EVENTS;
    }

    if (this.hitstopSec > 0) {
      this.hitstopSec = Math.max(0, this.hitstopSec - rawDt);
      return out ?? EMPTY_EVENTS;
    }

    const events = out ?? this.stepScratchEvents;
    events.length = 0;
    if (this.pendingEvents.length > 0) {
      for (const queued of this.pendingEvents) {
        events.push(queued);
      }
      this.pendingEvents.length = 0;
    }

    this.activeBeams.length = 0;
    this.runTimeSec += dt;
    const bossCap = BOSS_DPS_CAP_BY_CHAMBER[this.floor.chamber];
    this.bossDpsWindowDamage = Math.max(0, this.bossDpsWindowDamage - bossCap * dt);

    // Passive Ice Cube trickle recharge while active
    if (this.iceCubeActiveSec > 0) {
      for (const activeSlot of this.player.activeItems) {
        if (!activeSlot.singleUse && !activeSlot.consumed && activeSlot.chargeMax > 0) {
          activeSlot.chargeCurrent = Math.min(
            activeSlot.chargeMax,
            activeSlot.chargeCurrent + dt * 12,
          );
        }
      }
    }

    this.stepPlayer(dt, input, events);
    if (!this.isPlaying()) {
      return events;
    }

    this.stepDoorTransitions(events);
    if (!this.isPlaying()) {
      return events;
    }

    const enemyDt = this.tableSightSlowSec > 0 ? dt * TABLE_SIGHT_TIME_SCALE : dt;
    if (this.tableSightSlowSec > 0) {
      this.tableSightSlowSec = Math.max(0, this.tableSightSlowSec - dt);
    }

    this.stepBelloRetaliation(dt, events);
    this.stepChests(dt, events);
    this.stepNpcs(dt);
    this.stepSummonSigils(dt);
    this.stepEnemies(enemyDt, events);
    if (this.isPlaying()) {
      this.stepProjectiles(dt, enemyDt, events);
    }
    if (this.isPlaying()) {
      this.stepHazards(dt, events);
    }
    this.compactEnemies();
    if (!this.isPlaying()) {
      return events;
    }

    this.stepCorpses(dt);
    this.stepCombatWaves();
    this.stepCompanion(dt);
    this.stepPickups(dt, events);
    this.stepCasings(dt, events);
    this.stepBlankWaves(dt);
    this.checkRoomClear(events);

    return events;
  }

  // ---- Deterministic Debug & E2E Helpers ----

  debugTeleportToKind(kind: RoomKind): boolean {
    const target = this.floor.rooms.find((r) => r.kind === kind);
    if (!target) {
      return false;
    }
    this.settleInFlightThrownGuns(this.getCurrentRoom());
    this.currentRoomId = target.id;
    target.visited = true;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(target);
    this.repositionCompanionNearPlayer(target);
    this.phase = "playing";
    this.bossIntroTimerSec = 0;
    this.doorCooldownSec = 0;
    this.flowField.invalidate();
    if (kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
    } else if (kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      const intro = this.getChamberBossIntro();
      this.bossIntroKind = intro.kind;
      this.bossIntroEncounter = intro.encounter;
      this.bossIntroTitle = intro.title;
      this.bossIntroSubtitle = intro.subtitle;
      this.bossIntroQuote = intro.quote;
      this.placePlayerNearBossEntry(target);
      this.repositionCompanionNearPlayer(target);
      this.spawnChamberBoss(target);
    } else {
      this.onEnterNonCombatRoomHooks(target, this.pendingEvents);
    }
    this.roomRevision += 1;
    return true;
  }

  debugEnterSecretRoom(): boolean {
    const secretId = this.floor.secretRoomId;
    if (secretId === null) {
      return false;
    }
    const host = this.floor.rooms.find((r) => r.secretTargetRoomId === secretId);
    if (host?.secretWall && !host.secretWall.opened) {
      host.secretWall.hp = 0;
      host.secretWall.revealed = true;
      host.secretWall.opened = true;
    }
    return this.debugTeleportToKind("secret");
  }

  debugSetChamber(chamber: ChamberNumber): void {
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.belloRetaliationTimerSec = 0;
    this.gotGunThisFloor = false;
    this.bossDpsWindowDamage = 0;
    this.floor = generateChamberFloor(
      chamber,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
      this.unlockedGuns,
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.repositionCompanionNearPlayer(this.getCurrentRoom());
    this.phase = "playing";
    this.flowField.invalidate();
    this.roomRevision += 1;
    this.showBanner(
      CHAMBER_ROMAN[chamber],
      CHAMBER_NAMES[chamber],
      CHAMBERS[chamber].accentHex,
      "chamber",
      String(chamber),
    );
  }

  debugSetPlayerPos(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const clamped = clampToRoomInterior(this.getCurrentRoom(), x, y, PLAYER_RADIUS);
    this.player.x = clamped.x;
    this.player.y = clamped.y;
    this.player.safeX = clamped.x;
    this.player.safeY = clamped.y;
    this.doorCooldownSec = 0;
  }

  debugSetCurse(curse: number): void {
    if (!Number.isFinite(curse)) {
      return;
    }
    this.player.curse = Math.max(0, curse);
  }

  debugSpawnMimicChest(x?: number, y?: number): ChestState {
    const room = this.getCurrentRoom();
    const pos = clampToRoomInterior(
      room,
      x !== undefined && Number.isFinite(x) ? x : room.width * 0.5,
      y !== undefined && Number.isFinite(y) ? y : room.height * 0.5,
      CHEST_RADIUS + 8,
    );
    const chest: ChestState = {
      id: this.allocId(),
      x: pos.x,
      y: pos.y,
      rarity: "green",
      rewardKind: "gun",
      opened: false,
      broken: false,
      jammed: false,
      hp: CHEST_BREAK_HP,
      isMimic: true,
      mimicRevealed: false,
      fuseTimerSec: 0,
      fuseDoused: false,
    };
    room.chests.push(chest);
    this.roomRevision += 1;
    return chest;
  }

  debugGiveWeapon(gunId: GunId): void {
    this.grantWeapon(gunId, true, this.pendingEvents);
  }

  debugGivePassive(passiveId: PassiveId): void {
    this.grantPassive(passiveId, this.pendingEvents);
  }

  debugGiveActiveItem(itemId: ActiveItemId): void {
    this.grantActiveItem(itemId);
  }

  debugUseActiveItem(): SimEvent[] {
    const events: SimEvent[] = [];
    this.useActiveItem(events);
    return events;
  }

  debugTriggerBossIntro(override?: BossKind | BossEncounterId): SimEvent[] {
    const intro = this.getChamberBossIntro(override);
    this.bossIntroKind = intro.kind;
    this.bossIntroEncounter = intro.encounter;
    this.bossIntroTitle = intro.title;
    this.bossIntroSubtitle = intro.subtitle;
    this.bossIntroQuote = intro.quote;
    this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
    this.phase = "boss-intro";
    const ev: SimEvent = {
      type: "boss-intro",
      title: intro.title,
      subtitle: intro.subtitle,
      quote: intro.quote,
      bossEncounter: intro.encounter,
    };
    return [ev];
  }

  debugSpawnEnemy(kind: EnemyKind, x: number, y: number, jammed = false): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const def = ENEMIES[kind];
    const clamped = clampToRoomInterior(room, x, y, def.radius);
    if (this.pushEnemy(this.createEnemyEntity(kind, false, clamped.x, clamped.y, { jammed }))) {
      room.enemiesSpawned = true;
      room.cleared = false;
      this.roomRevision += 1;
    }
  }

  debugSpawnBoss(encounterOverride?: BossEncounterId): void {
    const room = this.getCurrentRoom();
    const hasBoss = this.enemies.some((e) => e.alive && e.isBoss);
    if (!hasBoss) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      const encounter = encounterOverride ?? this.floor.bossEncounter;
      const intro = this.getChamberBossIntro(encounter);
      this.bossIntroKind = intro.kind;
      this.bossIntroEncounter = intro.encounter;
      this.bossIntroTitle = intro.title;
      this.bossIntroSubtitle = intro.subtitle;
      this.bossIntroQuote = intro.quote;
      this.spawnChamberBoss(room, encounter);
      this.roomRevision += 1;
    }
  }

  debugSpawnBreakable(kind: BreakableKind, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const clamped = clampToRoomInterior(room, x, y, BREAKABLE_RADIUS);
    room.breakables.push({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      hp: kind === "pot" ? 8 : BREAKABLE_HP,
      broken: false,
    });
    this.roomRevision += 1;
  }

  debugSpawnHazard(kind: HazardState["kind"], x: number, y: number, radius?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const safeRadius =
      radius !== undefined && Number.isFinite(radius) && radius > 0
        ? radius
        : kind === "missile-target"
          ? 38
          : 56;
    const clamped = clampToRoomInterior(room, x, y, Math.min(40, safeRadius));
    this.pushHazard({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      radius: safeRadius,
      timerSec: 0,
      durationSec: kind === "missile-target" ? 1.05 : 7.0,
      alive: true,
    });
  }

  debugTriggerBelloStrike(): SimEvent[] {
    const events: SimEvent[] = [];
    this.belloStrikeCooldownSec = 0;
    this.triggerBelloStrike(events);
    return events;
  }

  debugSetSavedHearts(halfHearts: number): void {
    if (!Number.isFinite(halfHearts)) {
      return;
    }
    this.savedHalfHearts = Math.max(0, Math.round(halfHearts));
  }

  debugOpenSecretWall(): SimEvent[] {
    const events: SimEvent[] = [];
    const room = this.getCurrentRoom();
    if (!room.secretWall) {
      const doorDirs = new Set<Direction>(room.doors.map((d) => d.dir));
      const candidateDirs: readonly Direction[] = ["east", "west", "south", "north"];
      const chosenDir = candidateDirs.find((d) => !doorDirs.has(d)) ?? "east";
      const cx = room.width * 0.5;
      const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
      const wx =
        chosenDir === "west"
          ? WALL_MARGIN_X
          : chosenDir === "east"
            ? room.width - WALL_MARGIN_X
            : cx;
      const wy =
        chosenDir === "north"
          ? WALL_MARGIN_TOP
          : chosenDir === "south"
            ? room.height - WALL_MARGIN_BOTTOM
            : cy;
      room.secretWall = {
        dir: chosenDir,
        x: wx,
        y: wy,
        hp: 30,
        revealed: false,
        opened: false,
      };
    }
    this.openSecretWall(room, events);
    return events;
  }

  debugTriggerBlank(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    if (this.player.blanks > 0) {
      this.player.blanks -= 1;
    }
    this.triggerBlankPulse(this.player.x, this.player.y, BLANK_RADIUS, true, events);
    return events;
  }

  debugFlipNearestTable(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    const room = this.getCurrentRoom();
    let nearest: TableState | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const table of room.tables) {
      if (table.flipped || table.broken) {
        continue;
      }
      const dx = table.x - this.player.x;
      const dy = table.y - this.player.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        nearest = table;
      }
    }
    if (nearest) {
      this.flipTable(nearest, events);
    }
    return events;
  }

  debugClearRoom(): void {
    const room = this.getCurrentRoom();
    for (const enemy of this.enemies) {
      enemy.alive = false;
      enemy.hp = 0;
    }
    this.enemies = [];
    this.summonSigils = [];
    this.activeBeams = [];
    this.mimicRewards.clear();
    this.debugClearBullets();
    room.locked = false;
    room.cleared = true;
    room.waveIndex = room.waveCount;
    if (room.kind === "boss") {
      room.elevatorOpen = true;
    }
    this.roomRevision += 1;
  }

  debugClearBullets(): void {
    this.projectiles = [];
    this.hazards = [];
    this.piercedTargetIds.clear();
    this.finiteAmmoProjectileIds.clear();
    this.projectileRedirectTimers.clear();
    this.hazardSources.clear();
  }

  debugTriggerGameOver(killedBy = "Brass Trooper"): void {
    this.player.halfHearts = 0;
    this.killedBy = killedBy;
    this.phase = "gameover";
  }

  debugTriggerVictory(): void {
    this.phase = "victory";
    this.showBanner(
      "CALIBER KEEP CONQUERED!",
      "The Relic of First Fire Claimed",
      "#FACC15",
      "chamber",
      "5",
    );
  }

  // ---- Internal Helpers ----

  private isPlaying(): boolean {
    return this.phase === "playing";
  }

  private isEnemyAlive(enemy: EnemyState): boolean {
    return enemy.alive;
  }

  private allocId(): number {
    const id = this.nextEntityId;
    this.nextEntityId += 1;
    return id;
  }

  private hasPassive(passiveId: PassiveId): boolean {
    return this.player.passives.includes(passiveId);
  }

  private hasSynergy(synergyId: SynergyId): boolean {
    return this.player.activeSynergies.includes(synergyId);
  }

  private getOwnedActiveItemIds(): ActiveItemId[] {
    const ids: ActiveItemId[] = [];
    for (const slot of this.player.activeItems) {
      if (!slot.consumed) {
        ids.push(slot.itemId);
      }
    }
    return ids;
  }

  private getCleanseShrineCost(): number {
    return Math.max(10, Math.round(this.player.curse * 12));
  }

  getEffectiveShopPrice(item: ShopItemState, room: RoomData = this.getCurrentRoom()): number {
    let price = item.price;
    if (!this.floor.shopDiscountApplied && this.hasPassive("disarming-personality")) {
      price = Math.max(1, Math.round(price * PILOT_SHOP_DISCOUNT));
    }
    if (room.kind === "shop" && this.belloStrikes >= 2) {
      price *= 2;
    }
    return price;
  }

  private pushRoomDecal(
    room: RoomData,
    kind: FloorDecalKind,
    x: number,
    y: number,
    scale = 1,
  ): void {
    if (room.decals.length >= MAX_ROOM_DECALS) {
      room.decals.shift();
    }
    const clamped = clampToRoomInterior(room, x, y, 8);
    room.decals.push({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      rotation: this.rng() * Math.PI * 2,
      scale,
    });
  }

  private pushRoomCorpse(room: RoomData, enemy: EnemyState, dirX: number, dirY: number): void {
    if (room.corpses.length >= MAX_ROOM_CORPSES) {
      room.corpses.shift();
    }
    const mag = Math.hypot(dirX, dirY);
    const nx = mag > 0.01 ? dirX / mag : -enemy.facingX;
    const ny = mag > 0.01 ? dirY / mag : 0;
    const speed = enemy.isBoss ? 120 : 185;
    const corpse: CorpseState = {
      id: this.allocId(),
      kind: enemy.kind,
      x: enemy.x,
      y: enemy.y,
      vx: nx * speed,
      vy: ny * speed,
      rotation: 0,
      vRot: (this.rng() - 0.5) * 14,
      facingX: enemy.facingX,
      ageSec: 0,
      jammed: enemy.jammed,
    };
    room.corpses.push(corpse);
  }

  private pushSummonSigil(kind: EnemyKind, x: number, y: number): boolean {
    if (this.summonSigils.length >= MAX_SUMMON_SIGILS) {
      return false;
    }
    this.summonSigils.push({
      id: this.allocId(),
      kind,
      x,
      y,
      timerSec: 0,
      durationSec: SUMMON_SIGIL_DURATION_SEC,
      alive: true,
    });
    return true;
  }

  private pushProjectile(proj: ProjectileState, finiteAmmo = false): void {
    const list = this.projectiles;
    if (this.steppingProjectiles) {
      let aliveCount = 0;
      let oldestSameIdx = -1;
      let oldestAnyIdx = -1;
      let fallbackThrownIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (!cur || !cur.alive) {
          continue;
        }
        aliveCount += 1;
        if (cur.thrownGunId !== undefined || cur.visual === "player-thrown-gun") {
          if (fallbackThrownIdx < 0) {
            fallbackThrownIdx = i;
          }
          continue;
        }
        if (oldestAnyIdx < 0) {
          oldestAnyIdx = i;
        }
        if (oldestSameIdx < 0 && cur.owner === proj.owner) {
          oldestSameIdx = i;
        }
      }
      if (aliveCount >= MAX_ACTIVE_PROJECTILES) {
        const evictIdx =
          oldestSameIdx >= 0 ? oldestSameIdx : oldestAnyIdx >= 0 ? oldestAnyIdx : fallbackThrownIdx;
        const evicted = evictIdx >= 0 ? list[evictIdx] : undefined;
        if (evicted) {
          if (evicted.thrownGunId !== undefined) {
            this.landThrownGunPickup(
              this.getCurrentRoom(),
              evicted.thrownGunId,
              evicted.x,
              evicted.y,
            );
          }
          evicted.alive = false;
          this.piercedTargetIds.delete(evicted.id);
          this.finiteAmmoProjectileIds.delete(evicted.id);
          this.projectileRedirectTimers.delete(evicted.id);
        }
      }
      if (finiteAmmo) {
        this.finiteAmmoProjectileIds.add(proj.id);
      }
      list.push(proj);
      return;
    }

    if (list.length >= MAX_ACTIVE_PROJECTILES) {
      this.compactProjectiles();
    }
    if (list.length >= MAX_ACTIVE_PROJECTILES) {
      let oldestSameIdx = -1;
      let oldestAnyIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (!cur) {
          continue;
        }
        if (cur.thrownGunId !== undefined || cur.visual === "player-thrown-gun") {
          continue;
        }
        if (oldestAnyIdx < 0) {
          oldestAnyIdx = i;
        }
        if (oldestSameIdx < 0 && cur.owner === proj.owner) {
          oldestSameIdx = i;
          break;
        }
      }
      const evictIdx = oldestSameIdx >= 0 ? oldestSameIdx : oldestAnyIdx >= 0 ? oldestAnyIdx : 0;
      const evicted = list[evictIdx];
      if (evicted) {
        if (evicted.alive && evicted.thrownGunId !== undefined) {
          this.landThrownGunPickup(
            this.getCurrentRoom(),
            evicted.thrownGunId,
            evicted.x,
            evicted.y,
          );
        }
        this.piercedTargetIds.delete(evicted.id);
        this.finiteAmmoProjectileIds.delete(evicted.id);
        this.projectileRedirectTimers.delete(evicted.id);
      }
      list.splice(evictIdx, 1);
    }
    if (finiteAmmo) {
      this.finiteAmmoProjectileIds.add(proj.id);
    }
    list.push(proj);
  }

  private pushEnemy(enemy: EnemyState): boolean {
    let aliveCount = 0;
    let oldestRegularIdx = -1;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const cur = this.enemies[i];
      if (!cur || !cur.alive) {
        continue;
      }
      aliveCount += 1;
      if (!cur.isBoss && oldestRegularIdx < 0) {
        oldestRegularIdx = i;
      }
    }
    if (aliveCount >= MAX_ACTIVE_ENEMIES) {
      if (enemy.isBoss && oldestRegularIdx >= 0) {
        const evicted = this.enemies[oldestRegularIdx];
        if (evicted) {
          evicted.alive = false;
        }
      } else {
        return false;
      }
    }
    this.enemies.push(enemy);
    this.recordDiscovery(enemy.isBoss ? "boss" : "enemy", enemy.kind);
    return true;
  }

  private pushHazard(hazard: HazardState, sourceLabel?: string): void {
    if (this.steppingHazards) {
      let aliveCount = 0;
      let oldestSameIdx = -1;
      let oldestAnyIdx = -1;
      for (let i = 0; i < this.hazards.length; i += 1) {
        const cur = this.hazards[i];
        if (!cur || !cur.alive) {
          continue;
        }
        aliveCount += 1;
        if (oldestAnyIdx < 0) {
          oldestAnyIdx = i;
        }
        if (oldestSameIdx < 0 && cur.kind === hazard.kind) {
          oldestSameIdx = i;
        }
      }
      if (aliveCount >= MAX_ACTIVE_HAZARDS) {
        const evictIdx = oldestSameIdx >= 0 ? oldestSameIdx : oldestAnyIdx;
        const evicted = evictIdx >= 0 ? this.hazards[evictIdx] : undefined;
        if (evicted) {
          evicted.alive = false;
          this.hazardSources.delete(evicted.id);
        }
      }
      if (sourceLabel !== undefined) {
        this.hazardSources.set(hazard.id, sourceLabel);
      }
      this.hazards.push(hazard);
      return;
    }

    if (this.hazards.length >= MAX_ACTIVE_HAZARDS) {
      this.compactHazards();
    }
    if (this.hazards.length >= MAX_ACTIVE_HAZARDS) {
      let evictIdx = 0;
      for (let i = 0; i < this.hazards.length; i += 1) {
        const cur = this.hazards[i];
        if (cur && cur.kind === hazard.kind) {
          evictIdx = i;
          break;
        }
      }
      const evicted = this.hazards[evictIdx];
      if (evicted) {
        this.hazardSources.delete(evicted.id);
      }
      this.hazards.splice(evictIdx, 1);
    }
    if (sourceLabel !== undefined) {
      this.hazardSources.set(hazard.id, sourceLabel);
    }
    this.hazards.push(hazard);
  }

  private pushRoomPickup(room: RoomData, pickup: PickupState): void {
    const list = room.pickups;
    if (list.length >= MAX_ROOM_PICKUPS) {
      this.compactPickups(room);
    }
    if (list.length >= MAX_ROOM_PICKUPS) {
      if (pickup.kind === "casing") {
        for (const existing of list) {
          if (!existing.collected && existing.kind === "casing") {
            existing.value += pickup.value;
            return;
          }
        }
      }
      let firstCasingIdx = -1;
      let secondCasingIdx = -1;
      let oldestNonPedestalIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (!cur) {
          continue;
        }
        if (cur.kind === "casing") {
          if (firstCasingIdx < 0) {
            firstCasingIdx = i;
          } else if (secondCasingIdx < 0) {
            secondCasingIdx = i;
          }
        }
        if (oldestNonPedestalIdx < 0 && !isPedestalPickup(cur)) {
          oldestNonPedestalIdx = i;
        }
      }
      if (firstCasingIdx >= 0 && secondCasingIdx >= 0) {
        const first = list[firstCasingIdx];
        const second = list[secondCasingIdx];
        if (first && second) {
          second.value += first.value;
        }
        list.splice(firstCasingIdx, 1);
      } else if (firstCasingIdx >= 0) {
        list.splice(firstCasingIdx, 1);
      } else if (oldestNonPedestalIdx >= 0) {
        list.splice(oldestNonPedestalIdx, 1);
      } else if (isPedestalPickup(pickup)) {
        list.shift();
      } else {
        return;
      }
    }
    list.push(pickup);
  }

  private compactProjectiles(): void {
    const list = this.projectiles;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const proj = list[read];
      if (!proj) {
        continue;
      }
      if (proj.alive) {
        if (write !== read) {
          list[write] = proj;
        }
        write += 1;
      } else {
        this.piercedTargetIds.delete(proj.id);
        this.finiteAmmoProjectileIds.delete(proj.id);
        this.projectileRedirectTimers.delete(proj.id);
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactEnemies(): void {
    const list = this.enemies;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const enemy = list[read];
      if (enemy && enemy.alive) {
        if (write !== read) {
          list[write] = enemy;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactHazards(): void {
    const list = this.hazards;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const hazard = list[read];
      if (!hazard) {
        continue;
      }
      if (hazard.alive) {
        if (write !== read) {
          list[write] = hazard;
        }
        write += 1;
      } else {
        this.hazardSources.delete(hazard.id);
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactSummonSigils(): void {
    const list = this.summonSigils;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const sigil = list[read];
      if (sigil && sigil.alive) {
        if (write !== read) {
          list[write] = sigil;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactPickups(room: RoomData): void {
    const list = room.pickups;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const pk = list[read];
      if (pk && !pk.collected) {
        if (write !== read) {
          list[write] = pk;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private createWeaponSlot(gunId: GunId, ammoBonus: boolean): WeaponSlotState {
    const def = GUNS[gunId];
    const reserve = def.infiniteReserve
      ? Number.POSITIVE_INFINITY
      : ammoBonus
        ? Math.round(def.maxReserve * 1.1)
        : def.maxReserve;
    return {
      gunId,
      clip: def.clipSize,
      reserve,
      holsterTimerSec: 0,
    };
  }

  private createActiveItemSlot(itemId: ActiveItemId): ActiveItemSlotState {
    const def = ACTIVE_ITEMS[itemId];
    return {
      itemId,
      chargeCurrent: def.chargeMax,
      chargeMax: def.chargeMax,
      singleUse: def.singleUse,
      consumed: false,
    };
  }

  private createInitialPlayer(gungeoneerId: GungeoneerId): PlayerState {
    const def = GUNGEONEERS[gungeoneerId];
    const hasAmmoBonus = def.startingPassive === "disarming-personality";
    const weapons = def.startingGuns.map((id) => this.createWeaponSlot(id, hasAmmoBonus));
    const activeItems: ActiveItemSlotState[] =
      def.startingActive !== null ? [this.createActiveItemSlot(def.startingActive)] : [];
    return {
      gungeoneerId,
      x: 480,
      y: 280,
      vx: 0,
      vy: 0,
      safeX: 480,
      safeY: 280,
      aimAngle: 0,
      facingX: 1,
      halfHearts: def.maxHalfHearts,
      maxHalfHearts: def.maxHalfHearts,
      armor: def.startingArmor,
      blanks: 2,
      keys: def.startingKeys,
      casings: 0,
      weapons,
      activeWeaponIndex: 0,
      previousWeaponIndex: 0,
      passives: [def.startingPassive],
      activeItems,
      activeItemIndex: 0,
      activeSynergies: [],
      junkCount: 0,
      curse: 0,
      coolness: 0,
      burnMeter: 0,
      pitFallSec: 0,
      chargeSec: 0,
      emptyThrowChargeSec: 0,
      doubleVisionSec: 0,
      tableSightSec: 0,
      tableRageSec: 0,
      petrifiedSec: 0,
      chaffStealReady: false,
      recoilKick: 0,
      fireCooldownSec: 0,
      isReloading: false,
      reloadElapsedSec: 0,
      reloadDurationSec: 1.0,
      isRolling: false,
      rollElapsedSec: 0,
      rollDirX: 1,
      rollDirY: 0,
      rollBufferSec: 0,
      fireBufferSec: 0,
      invulnSec: 0,
      rageSec: 0,
      leadSkinSec: 0,
      tableSliding: false,
      hitFlashSec: 0,
      animTime: 0,
      footstepTimerSec: 0,
    };
  }

  private recordInitialLoadoutDiscoveries(): void {
    for (const slot of this.player.weapons) {
      this.recordDiscovery("gun", slot.gunId);
    }
    for (const passiveId of this.player.passives) {
      this.recordDiscovery("passive", passiveId);
    }
    for (const activeSlot of this.player.activeItems) {
      this.recordDiscovery("active", activeSlot.itemId);
    }
  }

  private createCompanionIfEligible(): CompanionState | null {
    if (this.player.gungeoneerId !== "hunter" && !this.hasPassive("dog-sense")) {
      return null;
    }
    const room = this.getCurrentRoom();
    const pos = clampToRoomInterior(room, this.player.x - 28, this.player.y + 12, 10);
    return {
      kind: "dog",
      x: pos.x,
      y: pos.y,
      facingX: 1,
      animTime: 0,
      barkTimerSec: 0,
      digging: false,
    };
  }

  private repositionCompanionNearPlayer(room: RoomData): void {
    if (!this.companion) {
      return;
    }
    const pos = clampToRoomInterior(room, this.player.x - 26, this.player.y + 12, 10);
    this.companion.x = pos.x;
    this.companion.y = pos.y;
    this.companion.digging = false;
  }

  private placePlayerAtRoomCenter(room: RoomData): void {
    const cx = room.width * 0.5;
    let cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
    if (room.kind === "chest" || room.kind === "shrine") {
      cy = room.height - WALL_MARGIN_BOTTOM - 76;
    } else if (room.kind === "shop" || room.kind === "npc") {
      cy = room.height - WALL_MARGIN_BOTTOM - 64;
    }
    const clamped = clampToRoomInterior(room, cx, cy, PLAYER_RADIUS);
    this.player.x = clamped.x;
    this.player.y = clamped.y;
    this.moveEntityWithObstacles(this.player, PLAYER_RADIUS, 0, 0, room, true);
    this.player.safeX = this.player.x;
    this.player.safeY = this.player.y;
    this.player.vx = 0;
    this.player.vy = 0;
  }

  private findClearPickupPosition(
    room: RoomData,
    x: number,
    y: number,
  ): { readonly x: number; readonly y: number } {
    const pos = { x, y };
    this.moveEntityWithObstacles(pos, 18, 0, 0, room, true);
    return pos;
  }

  private canUseAmmoRefill(): boolean {
    const ammoMult = this.hasPassive("disarming-personality") ? 1.1 : 1.0;
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (!def.infiniteReserve) {
        const cap = Math.round(def.maxReserve * ammoMult);
        if (slot.reserve < cap) {
          return true;
        }
      }
    }
    return false;
  }

  private checkShopItemUsable(
    item: ShopItemState,
    room: RoomData = this.getCurrentRoom(),
  ): { readonly usable: true } | { readonly usable: false; readonly reason: string } {
    if (room.kind === "shop" && this.belloShopClosed) {
      return SHOP_UNUSABLE_CLOSED;
    }
    if (
      (item.kind === "heart" || item.kind === "heart-half") &&
      this.player.halfHearts >= this.player.maxHalfHearts
    ) {
      return SHOP_UNUSABLE_FULL_HEALTH;
    }
    if (item.kind === "ammo" && !this.canUseAmmoRefill()) {
      return SHOP_UNUSABLE_AMMO_FULL;
    }
    if (
      item.kind === "passive" &&
      item.passiveId !== undefined &&
      item.passiveId !== "master-round" &&
      this.hasPassive(item.passiveId)
    ) {
      return SHOP_UNUSABLE_OWNED;
    }
    if (item.kind === "gun" && item.gunId !== undefined) {
      for (let i = 0; i < this.player.weapons.length; i += 1) {
        if (this.player.weapons[i]?.gunId === item.gunId) {
          return SHOP_UNUSABLE_OWNED;
        }
      }
    }
    if (item.kind === "active" && item.activeItemId !== undefined) {
      for (let i = 0; i < this.player.activeItems.length; i += 1) {
        const slot = this.player.activeItems[i];
        if (slot && !slot.consumed && slot.itemId === item.activeItemId) {
          return SHOP_UNUSABLE_OWNED;
        }
      }
    }
    return SHOP_USABLE;
  }

  private placePlayerNearBossEntry(room: RoomData): void {
    const entryDoor = room.doors[0];
    if (entryDoor) {
      const pos = getRoomSpawnAfterDoor(room, entryDoor.dir);
      this.player.x = pos.x;
      this.player.y = pos.y;
      this.player.safeX = pos.x;
      this.player.safeY = pos.y;
    } else {
      this.placePlayerAtRoomCenter(room);
    }
  }

  clearRoomTransients(): void {
    this.enemies = [];
    this.projectiles = [];
    this.activeBeams = [];
    this.hazards = [];
    this.summonSigils = [];
    this.casings = [];
    this.blankWaves = [];
    this.piercedTargetIds.clear();
    this.finiteAmmoProjectileIds.clear();
    this.projectileRedirectTimers.clear();
    this.hazardSources.clear();
    this.mimicRewards.clear();
    this.rollHitEnemyIds.clear();
    this.rollSlidTableIds.clear();
    this.cachedInteractPrompt = null;
    this.burstRemaining = 0;
    this.burstTimerSec = 0;
    this.burstGunId = null;
    this.beamWasActive = false;
    this.beamHazardTimerSec = 0;
  }

  private isPlayerAirborne(): boolean {
    const p = this.player;
    return p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC && !p.tableSliding;
  }

  private showBanner(
    title: string,
    subtitle: string,
    accentHex: string,
    iconKind?: BannerState["iconKind"],
    iconId?: string,
  ): void {
    this.banner = {
      title,
      subtitle,
      accentHex,
      ...(iconKind !== undefined ? { iconKind } : {}),
      ...(iconId !== undefined ? { iconId } : {}),
      remainingSec: BANNER_DURATION_SEC,
      durationSec: BANNER_DURATION_SEC,
    };
  }

  private getEffectiveChargeSec(def: (typeof GUNS)[GunId]): number {
    if (!def.chargeSec) {
      return 0;
    }
    if (def.id === "railgun" && this.hasSynergy("double-tap-rail")) {
      return def.chargeSec * 0.65;
    }
    if (def.id === "casey" && this.hasSynergy("big-iron-bat")) {
      return def.chargeSec * 0.7;
    }
    return def.chargeSec;
  }

  private isPointOnIce(room: RoomData, x: number, y: number): boolean {
    for (let i = 0; i < room.iceBoxes.length; i += 1) {
      const box = room.iceBoxes[i];
      if (box && isPointInBox(x, y, box, 0)) {
        return true;
      }
    }
    return false;
  }

  private stepPlayer(dt: number, input: SimInput, events: SimEvent[]): void {
    const p = this.player;
    const room = this.getCurrentRoom();

    const aimAngle = Number.isFinite(input.aimAngle) ? input.aimAngle : p.aimAngle;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;

    p.aimAngle = aimAngle;
    p.facingX = Math.cos(aimAngle) < 0 ? -1 : 1;
    p.fireCooldownSec = Math.max(0, p.fireCooldownSec - dt);
    p.rollBufferSec = Math.max(0, p.rollBufferSec - dt);
    p.fireBufferSec = Math.max(0, p.fireBufferSec - dt);
    p.invulnSec = Math.max(0, p.invulnSec - dt);
    p.rageSec = Math.max(0, p.rageSec - dt);
    p.leadSkinSec = Math.max(0, p.leadSkinSec - dt);
    p.doubleVisionSec = Math.max(0, p.doubleVisionSec - dt);
    p.tableSightSec = Math.max(0, p.tableSightSec - dt);
    p.tableRageSec = Math.max(0, p.tableRageSec - dt);
    p.hitFlashSec = Math.max(0, p.hitFlashSec - dt);
    p.recoilKick = Math.max(0, p.recoilKick - dt * 7.5);
    this.beamHazardTimerSec = Math.max(0, this.beamHazardTimerSec - dt);

    // Animated 0.42s pitfall shrink-and-respawn
    if (p.pitFallSec > 0) {
      p.pitFallSec = Math.max(0, p.pitFallSec - dt);
      p.vx = 0;
      p.vy = 0;
      if (p.pitFallSec === 0) {
        p.x = p.safeX;
        p.y = p.safeY;
        p.isRolling = false;
        p.rollElapsedSec = 0;
        p.tableSliding = false;
        this.damagePlayer("The Abyss", events, PIT_INVULN_SEC);
      }
      return;
    }

    // Viper Medusa petrification brief stone-stun
    if (p.petrifiedSec > 0) {
      p.petrifiedSec = Math.max(0, p.petrifiedSec - dt);
      p.vx = 0;
      p.vy = 0;
      p.chargeSec = 0;
      p.emptyThrowChargeSec = 0;
      return;
    }

    if (input.dodgeJustPressed) {
      p.rollBufferSec = ROLL_BUFFER_SEC;
    }
    if (input.fireJustPressed) {
      p.fireBufferSec = FIRE_BUFFER_SEC;
    }

    // Direct Gun Wheel selection, Quick-Swap, Cycling, and Drop Gun
    if (input.selectWeaponIndex !== undefined && input.selectWeaponIndex >= 0) {
      this.selectWeaponByIndex(input.selectWeaponIndex, events);
    } else if (input.quickSwapJustPressed) {
      this.quickSwapWeapon(events);
    } else if (input.swapWeaponDelta !== 0 && p.weapons.length > 1) {
      const len = p.weapons.length;
      const nextIdx = (p.activeWeaponIndex + input.swapWeaponDelta + len) % len;
      this.selectWeaponByIndex(nextIdx, events);
    }

    if (input.dropGunJustPressed && !p.isRolling) {
      this.dropCurrentGun(events);
    }

    // Passive holster reload for non-active weapons
    for (let i = 0; i < p.weapons.length; i += 1) {
      if (i === p.activeWeaponIndex) {
        continue;
      }
      const slot = p.weapons[i];
      if (!slot) {
        continue;
      }
      const def = GUNS[slot.gunId];
      if (slot.clip < def.clipSize && (def.infiniteReserve || slot.reserve > 0)) {
        slot.holsterTimerSec += dt;
        if (slot.holsterTimerSec >= HOLSTER_RELOAD_SEC) {
          this.refillWeaponSlot(slot);
          slot.holsterTimerSec = 0;
        }
      } else {
        slot.holsterTimerSec = 0;
      }
    }

    // Trigger Dodge Roll (PRESERVES active reload & extinguishes -0.55 burn meter!)
    if (!p.isRolling && p.rollBufferSec > 0) {
      let dirX = rawMoveX;
      let dirY = rawMoveY;
      const mag = Math.hypot(dirX, dirY);
      if (mag > 0.05) {
        dirX /= mag;
        dirY /= mag;
      } else {
        dirX = Math.cos(p.aimAngle);
        dirY = Math.sin(p.aimAngle);
      }
      p.isRolling = true;
      p.rollElapsedSec = 0;
      p.rollDirX = dirX;
      p.rollDirY = dirY;
      p.rollBufferSec = 0;
      p.tableSliding = false;
      p.chargeSec = 0;
      p.emptyThrowChargeSec = 0;
      this.rollHitEnemyIds.clear();
      this.rollSlidTableIds.clear();
      this.burstRemaining = 0;
      this.beamWasActive = false;

      if (p.burnMeter > 0) {
        p.burnMeter = Math.max(0, p.burnMeter - BURN_ROLL_EXTINGUISH);
        events.push({ type: "burn-extinguish", x: p.x, y: p.y });
      }
      events.push({ type: "dodge-start", x: p.x, y: p.y });
    }

    // Movement
    const speedMult = this.hasPassive("shotgun-coffee") ? 1.18 : 1.0;
    if (p.isRolling) {
      const rollRate = this.hasPassive("shotgun-coffee") ? 1.12 : 1.0;
      p.rollElapsedSec += dt * rollRate;
      const inAir = p.rollElapsedSec <= ROLL_IFRAME_SEC;
      const rollSpeed = inAir ? ROLL_SPEED * speedMult : PLAYER_SPEED * 0.72 * speedMult;
      p.vx = p.rollDirX * rollSpeed;
      p.vy = p.rollDirY * rollSpeed;

      const prevX = p.x;
      const prevY = p.y;
      const stepX = p.vx * dt;
      const stepY = p.vy * dt;
      this.moveEntityWithObstacles(p, PLAYER_RADIUS, stepX, stepY, room, false, true);

      // Tangent wall-slide smoothing during dodge-roll wall collisions
      const actualDx = p.x - prevX;
      const actualDy = p.y - prevY;
      if (
        Math.abs(stepX) > 0.5 &&
        Math.abs(actualDx) < Math.abs(stepX) * 0.35 &&
        Math.abs(p.rollDirY) > 0.1
      ) {
        const slideY = Math.sign(p.rollDirY) * rollSpeed * 0.45 * dt;
        this.moveEntityWithObstacles(p, PLAYER_RADIUS, 0, slideY, room, false, true);
      } else if (
        Math.abs(stepY) > 0.5 &&
        Math.abs(actualDy) < Math.abs(stepY) * 0.35 &&
        Math.abs(p.rollDirX) > 0.1
      ) {
        const slideX = Math.sign(p.rollDirX) * rollSpeed * 0.45 * dt;
        this.moveEntityWithObstacles(p, PLAYER_RADIUS, slideX, 0, room, false, true);
      }
      p.animTime += dt * 2;

      // Table slide detection, scrape event & wear
      let slidingNow = false;
      for (const table of room.tables) {
        if (!table.flipped && !table.broken) {
          if (circleIntersectsBox(p.x, p.y, PLAYER_RADIUS + 2, table.box)) {
            slidingNow = true;
            if (!this.rollSlidTableIds.has(table.id)) {
              this.rollSlidTableIds.add(table.id);
              table.slideWear += 1;
              events.push({ type: "table-slide", x: table.x, y: table.y });
              if (table.slideWear >= 3) {
                this.breakTable(table, room, events);
              }
            }
          }
        }
      }
      p.tableSliding = slidingNow;

      // Roll-smash breakables
      for (const brk of room.breakables) {
        if (brk.broken) {
          continue;
        }
        const r = PLAYER_RADIUS + BREAKABLE_RADIUS + 4;
        const dx = p.x - brk.x;
        const dy = p.y - brk.y;
        if (dx * dx + dy * dy <= r * r) {
          this.breakBreakable(brk, room, events);
        }
      }

      // Roll contact damage (4 dmg + knockback once per enemy per roll; stomps slimelets)
      const rollEnemyCount = this.enemies.length;
      for (let i = 0; i < rollEnemyCount; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy || !enemy.alive || this.rollHitEnemyIds.has(enemy.id)) {
          continue;
        }
        const r = PLAYER_RADIUS + enemy.radius + 4;
        const dx = enemy.x - p.x;
        const dy = enemy.y - p.y;
        if (dx * dx + dy * dy <= r * r) {
          this.rollHitEnemyIds.add(enemy.id);
          const dmg =
            enemy.kind === "mini-blobulon"
              ? Math.max(ROLL_CONTACT_DAMAGE, enemy.hp)
              : ROLL_CONTACT_DAMAGE;
          this.damageEnemy(enemy, dmg, p.rollDirX, p.rollDirY, events, 140);
        }
      }

      if (p.rollElapsedSec >= ROLL_DURATION_SEC) {
        p.isRolling = false;
        p.rollElapsedSec = 0;
        p.tableSliding = false;
        this.moveEntityWithObstacles(p, PLAYER_RADIUS, 0, 0, room, false, false);
        events.push({ type: "dodge-land", x: p.x, y: p.y });
      }
    } else {
      p.tableSliding = false;
      let mx = rawMoveX;
      let my = rawMoveY;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      const targetVx = mx * PLAYER_SPEED * speedMult;
      const targetVy = my * PLAYER_SPEED * speedMult;

      // Chamber 4 Frost Crypt low-friction ice patches
      if (this.isPointOnIce(room, p.x, p.y)) {
        const iceLerp = Math.min(1, dt * 3.8);
        p.vx += (targetVx - p.vx) * iceLerp;
        p.vy += (targetVy - p.vy) * iceLerp;
      } else {
        p.vx = targetVx;
        p.vy = targetVy;
      }

      if (mag > 0.1) {
        this.tryPushFlippedTables(room, p.vx * dt, p.vy * dt);
      }

      this.moveEntityWithObstacles(p, PLAYER_RADIUS, p.vx * dt, p.vy * dt, room);
      if (mag > 0.1) {
        p.animTime += dt;
        p.footstepTimerSec += dt;
        if (p.footstepTimerSec >= FOOTSTEP_INTERVAL_SEC) {
          p.footstepTimerSec -= FOOTSTEP_INTERVAL_SEC;
          events.push({ type: "footstep", x: p.x, y: p.y });
        }
      } else {
        p.footstepTimerSec = 0;
      }
    }

    // Pitfall check (triggers 0.42s animated shrink & respawn instead of instant teleport)
    const airborneOverPit = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC + PIT_ROLL_GRACE_SEC;
    if (!airborneOverPit) {
      let inPit = false;
      for (const pit of room.pitBoxes) {
        if (isPointInBox(p.x, p.y, pit, -4)) {
          inPit = true;
          break;
        }
      }
      if (inPit) {
        p.pitFallSec = PIT_FALL_DURATION_SEC;
        p.vx = 0;
        p.vy = 0;
        p.isRolling = false;
        p.rollElapsedSec = 0;
        p.tableSliding = false;
        p.chargeSec = 0;
        p.emptyThrowChargeSec = 0;
        this.burstRemaining = 0;
        events.push({ type: "pit-fall", x: p.x, y: p.y });
        return;
      }
      let nearPit = false;
      for (const pit of room.pitBoxes) {
        if (isPointInBox(p.x, p.y, pit, PLAYER_RADIUS + 4)) {
          nearPit = true;
          break;
        }
      }
      if (!nearPit) {
        p.safeX = p.x;
        p.safeY = p.y;
      }
    }

    // Trigger Blank
    if (input.blankJustPressed && p.blanks > 0) {
      p.blanks -= 1;
      this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS, true, events);
    }

    // Trigger Active Item
    if (input.activeItemJustPressed && !p.isRolling) {
      this.useActiveItem(events);
    }

    // Context-sensitive Interact
    if (input.interactJustPressed && !p.isRolling) {
      this.performInteract(events);
      if (this.phase !== "playing") {
        return;
      }
    }

    // Reloading (continues smoothly during dodge rolls!)
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    if (
      input.reloadJustPressed &&
      !p.isReloading &&
      gunDef.fireMode !== "melee" &&
      slot.clip < gunDef.clipSize &&
      (gunDef.infiniteReserve || slot.reserve > 0)
    ) {
      this.startReload(events);
    }

    if (p.isReloading) {
      p.reloadElapsedSec += dt;
      if (p.reloadElapsedSec >= p.reloadDurationSec) {
        this.refillWeaponSlot(slot);
        p.isReloading = false;
        p.reloadElapsedSec = 0;
        events.push({ type: "reload-complete", reloadClass: gunDef.reloadClass });
      }
    }

    // Queued burst rounds (Laser Rifle 3-round / Shock Rifle 2-round cadence)
    if (this.burstRemaining > 0) {
      if (p.isRolling || p.isReloading || this.burstGunId !== slot.gunId || slot.clip <= 0) {
        this.burstRemaining = 0;
        this.burstGunId = null;
      } else {
        this.burstTimerSec -= dt;
        if (this.burstTimerSec <= 0) {
          this.burstRemaining -= 1;
          this.burstTimerSec = BURST_INTERVAL_SEC;
          this.fireActiveWeapon(events, true, 1);
        }
      }
    }

    // Firing (handles Beam, Charge, Melee-Deflect, Projectile, and Empty-Gun Throw)
    this.stepPlayerWeaponFiring(dt, input, slot, gunDef, room, events);
  }

  private stepPlayerWeaponFiring(
    dt: number,
    input: SimInput,
    slot: WeaponSlotState,
    gunDef: (typeof GUNS)[GunId],
    room: RoomData,
    events: SimEvent[],
  ): void {
    const p = this.player;
    if (this.gunWheel.open || p.isRolling || p.isReloading) {
      this.beamWasActive = false;
      p.chargeSec = 0;
      p.emptyThrowChargeSec = 0;
      return;
    }

    // 1. Empty non-infinite gun -> charge-throw (0.45s) or dry-fire!
    if (
      gunDef.fireMode !== "melee" &&
      slot.clip <= 0 &&
      !gunDef.infiniteReserve &&
      slot.reserve <= 0
    ) {
      this.beamWasActive = false;
      p.chargeSec = 0;
      if (input.fireHeld) {
        if (input.fireJustPressed || p.emptyThrowChargeSec === 0) {
          events.push({ type: "dry-fire", x: p.x, y: p.y });
          p.fireBufferSec = 0;
        }
        p.emptyThrowChargeSec += dt;
        if (p.emptyThrowChargeSec >= EMPTY_THROW_CHARGE_SEC && input.fireReleased === true) {
          this.throwEmptyGun(events);
        } else if (p.emptyThrowChargeSec >= EMPTY_THROW_CHARGE_SEC + 0.12) {
          this.throwEmptyGun(events);
        }
      } else if (p.emptyThrowChargeSec >= EMPTY_THROW_CHARGE_SEC) {
        this.throwEmptyGun(events);
      } else {
        p.emptyThrowChargeSec = 0;
      }
      return;
    }
    p.emptyThrowChargeSec = 0;

    // 2. Auto-reload if clip is 0 but reserve remains
    if (gunDef.fireMode !== "melee" && slot.clip <= 0 && (input.fireHeld || p.fireBufferSec > 0)) {
      this.beamWasActive = false;
      this.startReload(events);
      p.fireBufferSec = 0;
      return;
    }

    // 3. Continuous Beam Guns
    if (gunDef.fireMode === "beam") {
      if (input.fireHeld && slot.clip > 0) {
        this.stepContinuousBeam(dt, slot, gunDef, room, events);
        this.beamWasActive = true;
      } else {
        this.beamWasActive = false;
      }
      return;
    }
    this.beamWasActive = false;

    // 4. Charge Guns (Pulse Gauntlet, Railgun) & Chargeable Melee (Slugger Bat)
    const chargeTarget = this.getEffectiveChargeSec(gunDef);
    if (gunDef.fireMode === "charge" || (gunDef.fireMode === "melee" && chargeTarget > 0)) {
      if (input.fireHeld) {
        if (p.fireCooldownSec <= 0) {
          p.chargeSec = Math.min(chargeTarget, p.chargeSec + dt);
        }
        if (input.fireReleased && p.chargeSec > 0 && p.fireCooldownSec <= 0) {
          const ratio = clampScalar(p.chargeSec / chargeTarget, 0, 1);
          p.chargeSec = 0;
          p.fireBufferSec = 0;
          if (gunDef.fireMode === "melee") {
            this.performMeleeSwing(gunDef, ratio, room, events);
          } else {
            this.fireActiveWeapon(events, false, ratio);
          }
        }
      } else if (p.chargeSec > 0 && p.fireCooldownSec <= 0) {
        const ratio = clampScalar(p.chargeSec / chargeTarget, 0, 1);
        p.chargeSec = 0;
        p.fireBufferSec = 0;
        if (gunDef.fireMode === "melee") {
          this.performMeleeSwing(gunDef, ratio, room, events);
        } else {
          this.fireActiveWeapon(events, false, ratio);
        }
      }
      return;
    }

    // 5. Instant Melee (Bulletbane Blade)
    if (gunDef.fireMode === "melee") {
      if ((input.fireHeld || p.fireBufferSec > 0) && p.fireCooldownSec <= 0) {
        this.performMeleeSwing(gunDef, 1, room, events);
        p.fireBufferSec = 0;
      }
      return;
    }

    // 6. Standard Projectile Guns
    if ((input.fireHeld || p.fireBufferSec > 0) && p.fireCooldownSec <= 0) {
      this.fireActiveWeapon(events, false, 1);
      p.fireBufferSec = 0;
    }
  }

  private throwEmptyGun(events: SimEvent[]): void {
    const p = this.player;
    const slot = this.getActiveWeaponSlot();
    const thrownId = slot.gunId;
    const def = GUNS[thrownId];
    p.emptyThrowChargeSec = 0;
    p.recoilKick = 0.7;

    if (p.weapons.length > 1) {
      const removedIdx = p.activeWeaponIndex;
      p.weapons.splice(removedIdx, 1);
      if (def.curseBonus) {
        p.curse = Math.max(0, p.curse - def.curseBonus);
      }
      p.activeWeaponIndex = Math.min(removedIdx, p.weapons.length - 1);
      p.previousWeaponIndex = 0;
      this.reevaluateSynergiesAfterDrop();
    }

    const muzzleX = p.x + Math.cos(p.aimAngle) * 16;
    const muzzleY = p.y + Math.sin(p.aimAngle) * 16;
    this.pushProjectile(
      {
        id: this.allocId(),
        owner: "player",
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(p.aimAngle) * 520,
        vy: Math.sin(p.aimAngle) * 520,
        originX: p.x,
        originY: p.y,
        radius: 10,
        damage: 28,
        knockback: 185,
        visual: "player-thrown-gun",
        pierceLeft: 0,
        bouncesLeft: 0,
        homingStrength: 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        thrownGunId: thrownId,
        ageSec: 0,
        maxAgeSec: 0.75,
        alive: true,
      },
      true,
    );
    events.push({ type: "gun-throw", gunId: thrownId, x: muzzleX, y: muzzleY });
    this.screenShake = Math.max(this.screenShake, 4);
  }

  private stepContinuousBeam(
    _dt: number,
    slot: WeaponSlotState,
    def: (typeof GUNS)[GunId],
    room: RoomData,
    events: SimEvent[],
  ): void {
    const p = this.player;
    const range = def.beamRange ?? 460;
    const muzzleX = clampScalar(
      p.x + Math.cos(p.aimAngle) * 16,
      WALL_MARGIN_X + 4,
      room.width - WALL_MARGIN_X - 4,
    );
    const muzzleY = clampScalar(
      p.y + Math.sin(p.aimAngle) * 16,
      WALL_MARGIN_TOP + 4,
      room.height - WALL_MARGIN_BOTTOM - 4,
    );

    raycastRoomEndpoint(room, muzzleX, muzzleY, p.aimAngle, range, SCRATCH_RAY_END);
    let endX = SCRATCH_RAY_END.x;
    let endY = SCRATCH_RAY_END.y;
    let curving = false;

    // Arc Projector curving/homing beam lock
    if (def.id === "proton-backpack") {
      let bestTarget: EnemyState | null = null;
      let bestDistSq = range * range;
      for (const enemy of this.enemies) {
        if (!enemy.alive || enemy.airborneSec > 0) {
          continue;
        }
        const dx = enemy.x - muzzleX;
        const dy = enemy.y - muzzleY;
        const dSq = dx * dx + dy * dy;
        if (dSq > bestDistSq) {
          continue;
        }
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.aimAngle));
        if (diff <= 0.55 && hasLineOfSight(room, muzzleX, muzzleY, enemy.x, enemy.y)) {
          bestDistSq = dSq;
          bestTarget = enemy;
        }
      }
      if (bestTarget) {
        endX = bestTarget.x;
        endY = bestTarget.y;
        curving = true;
      }
    }

    const ghostBusters = def.id === "proton-backpack" && this.hasSynergy("ghost-busters");
    const beamWidth =
      (def.id === "flamethrower" ? 16 : def.id === "mega-douser" ? 12 : 11) *
      (ghostBusters ? 1.45 : 1.0);
    const element = def.beamElement ?? "energy";

    this.activeBeams.push({
      owner: "player",
      sourceId: 0,
      x1: muzzleX,
      y1: muzzleY,
      x2: endX,
      y2: endY,
      colorHex: def.beamColorHex ?? "#38BDF8",
      width: beamWidth,
      element,
      curving,
    });

    if (!this.beamWasActive) {
      events.push({
        type: "gun-fire",
        gunId: def.id,
        x: muzzleX,
        y: muzzleY,
        shake: def.shakeAmount,
        aimAngle: p.aimAngle,
      });
    }

    if (p.fireCooldownSec > 0) {
      return;
    }

    p.fireCooldownSec = def.fireCooldownSec;
    p.recoilKick = 0.28;
    slot.clip = Math.max(0, slot.clip - 1);
    this.screenShake = Math.max(this.screenShake, def.shakeAmount * 0.65);

    if (room.kind === "shop" && !this.belloShopClosed && this.belloStrikeCooldownSec <= 0) {
      this.triggerBelloStrike(events);
    }

    let dmg = def.damage * def.fireCooldownSec * this.computePlayerBaseDamageMult(def);
    if (ghostBusters) {
      dmg *= 1.35;
    }
    const cryoForge = def.id === "flamethrower" && this.hasSynergy("cryo-forge");
    if (cryoForge) {
      dmg *= 1.3;
    }
    if (p.doubleVisionSec > 0) {
      dmg *= 1.5;
    }
    if (p.tableSightSec > 0) {
      dmg *= 1.5;
    }

    const dirX = Math.cos(p.aimAngle);
    const dirY = Math.sin(p.aimAngle);
    const halfW = beamWidth * 0.5 + 4;

    // Damage enemies along beam
    const enemyCount = this.enemies.length;
    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      const dSq = pointToSegmentDistSq(enemy.x, enemy.y, muzzleX, muzzleY, endX, endY);
      const hitR = enemy.radius + halfW;
      if (dSq <= hitR * hitR) {
        const kb = def.knockback * def.fireCooldownSec * (element === "water" ? 2.6 : 1.0);
        const survived = this.damageEnemy(enemy, dmg, dirX, dirY, events, kb);
        if (survived) {
          if (element === "fire") {
            enemy.burnSec = Math.max(enemy.burnSec, 2.8);
          }
          if (cryoForge || this.hasPassive("frost-bullets")) {
            enemy.chillSec = Math.max(enemy.chillSec, 3.0);
          }
        }
      }
    }

    // Breakables & Chests along beam
    for (const brk of room.breakables) {
      if (brk.broken) {
        continue;
      }
      const dSq = pointToSegmentDistSq(brk.x, brk.y, muzzleX, muzzleY, endX, endY);
      const hitR = BREAKABLE_RADIUS + halfW;
      if (dSq <= hitR * hitR) {
        brk.hp -= dmg * 1.4;
        if (brk.hp <= 0) {
          this.breakBreakable(brk, room, events);
        }
      }
    }

    for (const chest of room.chests) {
      if (chest.opened || chest.broken) {
        continue;
      }
      const dSq = pointToSegmentDistSq(chest.x, chest.y, muzzleX, muzzleY, endX, endY);
      const hitR = CHEST_RADIUS + halfW;
      if (dSq <= hitR * hitR) {
        if (element === "water" && chest.fuseTimerSec > 0 && !chest.fuseDoused) {
          chest.fuseTimerSec = 0;
          chest.fuseDoused = true;
          events.push({ type: "burn-extinguish", x: chest.x, y: chest.y });
          events.push({
            type: "world-popup",
            text: "FUSE DOUSED!",
            x: chest.x,
            y: chest.y - 26,
            colorHex: "#38BDF8",
          });
        } else if (chest.isMimic && !chest.mimicRevealed) {
          this.triggerChestMimic(chest, room, events);
        } else if (element !== "water") {
          chest.hp -= dmg;
          if (chest.hp <= 0) {
            this.shatterChest(chest, room, events);
          }
        }
      }
    }

    // Beam element world interactions (Oil ignition, Water extinguish/pool, Electric water, Secret Wall crack)
    if (element === "fire") {
      this.igniteOilAlongSegment(muzzleX, muzzleY, endX, endY, events);
      if (def.id === "flamethrower" && this.beamHazardTimerSec <= 0) {
        this.beamHazardTimerSec = 0.28;
        this.pushHazard(
          {
            id: this.allocId(),
            kind: "fire",
            x: endX,
            y: endY,
            radius: 36,
            timerSec: 0,
            durationSec: 4.5,
            alive: true,
          },
          "Flamethrower",
        );
      }
    } else if (element === "water") {
      if (p.burnMeter > 0) {
        p.burnMeter = 0;
        events.push({ type: "burn-extinguish", x: p.x, y: p.y });
      }
      this.extinguishFiresInRadius(endX, endY, 64);
      if (this.beamHazardTimerSec <= 0) {
        this.beamHazardTimerSec = 0.25;
        this.pushHazard({
          id: this.allocId(),
          kind: "water",
          x: endX,
          y: endY,
          radius: 42,
          timerSec: 0,
          durationSec: 6.5,
          alive: true,
        });
      }
    } else if (this.hasPassive("battery-bullets")) {
      this.electrifyWaterAlongSegment(muzzleX, muzzleY, endX, endY, events);
    }

    // Finite-ammo beams can crack secret walls
    if (room.secretWall && !room.secretWall.opened && !def.infiniteReserve) {
      const wall = room.secretWall;
      if (Math.hypot(endX - wall.x, endY - wall.y) <= 52) {
        this.crackSecretWall(wall, dmg, events);
      }
    }

    if (slot.clip === 0 && (def.infiniteReserve || slot.reserve > 0)) {
      this.startReload(events);
    }
  }

  private performMeleeSwing(
    def: (typeof GUNS)[GunId],
    chargeRatio: number,
    room: RoomData,
    events: SimEvent[],
  ): void {
    const p = this.player;
    p.fireCooldownSec = def.fireCooldownSec;
    p.recoilKick = 0.85;

    const isCasey = def.id === "casey";
    const bigIron = isCasey && this.hasSynergy("big-iron-bat");
    const swingRadius = isCasey ? 74 : 68;
    const halfArc = isCasey ? 1.2 : 1.15;
    const dmgScale = isCasey ? 0.4 + 0.6 * chargeRatio : 1.0;
    const dmg = def.damage * dmgScale * this.computePlayerBaseDamageMult(def);
    const kb = def.knockback * (bigIron ? 1.5 : 1.0) * (isCasey ? 0.5 + 0.5 * chargeRatio : 1.0);

    let deflected = false;

    // Destroy (Bulletbane Blade) or Reflect 3× (Slugger Bat) enemy bullets in melee arc
    const prevStepping = this.steppingProjectiles;
    this.steppingProjectiles = true;
    try {
      const projCount = this.projectiles.length;
      for (let i = 0; i < projCount; i += 1) {
        const proj = this.projectiles[i];
        if (!proj || !proj.alive || proj.owner !== "enemy") {
          continue;
        }
        const dx = proj.x - p.x;
        const dy = proj.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > swingRadius + proj.radius) {
          continue;
        }
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.aimAngle));
        if (diff <= halfArc || dist < PLAYER_RADIUS + 14) {
          proj.alive = false;
          deflected = true;
          if (isCasey) {
            const speed = Math.max(460, Math.hypot(proj.vx, proj.vy) * 1.9);
            this.pushProjectile({
              id: this.allocId(),
              owner: "player",
              x: proj.x,
              y: proj.y,
              vx: Math.cos(p.aimAngle) * speed,
              vy: Math.sin(p.aimAngle) * speed,
              originX: p.x,
              originY: p.y,
              radius: proj.radius + 1,
              damage: 30,
              knockback: 140,
              visual: "player-brass",
              pierceLeft: 0,
              bouncesLeft: 1,
              homingStrength: 0,
              explosiveRadius: 0,
              splitOnImpact: false,
              ageSec: 0,
              maxAgeSec: 2.2,
              alive: true,
            });
          }
        }
      }
    } finally {
      this.steppingProjectiles = prevStepping;
      if (!prevStepping) {
        this.compactProjectiles();
      }
    }

    // Hit enemies in arc (Slugger Bat bowls knocked-back enemies into other enemies!)
    const enemyCount = this.enemies.length;
    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      const dx = enemy.x - p.x;
      const dy = enemy.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > swingRadius + enemy.radius) {
        continue;
      }
      const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.aimAngle));
      if (diff <= halfArc || dist < PLAYER_RADIUS + enemy.radius + 8) {
        const launchX = Math.cos(p.aimAngle);
        const launchY = Math.sin(p.aimAngle);
        this.damageEnemy(enemy, dmg, launchX, launchY, events, kb);
        if (isCasey && !enemy.isBoss) {
          // Bowling collision into nearby enemies along launch direction
          for (let j = 0; j < enemyCount; j += 1) {
            if (j === i) {
              continue;
            }
            const other = this.enemies[j];
            if (!other || !other.alive) {
              continue;
            }
            const odx = other.x - enemy.x;
            const ody = other.y - enemy.y;
            if (odx * odx + ody * ody <= (enemy.radius + other.radius + 26) ** 2) {
              this.damageEnemy(other, 24, launchX, launchY, events, 160);
              events.push({
                type: "world-popup",
                text: "HOME RUN!",
                x: other.x,
                y: other.y - 22,
                colorHex: "#FACC15",
              });
            }
          }
        }
      }
    }

    // Breakables & Chests in arc
    for (const brk of room.breakables) {
      if (brk.broken) {
        continue;
      }
      const dx = brk.x - p.x;
      const dy = brk.y - p.y;
      if (dx * dx + dy * dy <= (swingRadius + BREAKABLE_RADIUS) ** 2) {
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.aimAngle));
        if (diff <= halfArc) {
          this.breakBreakable(brk, room, events);
        }
      }
    }
    for (const chest of room.chests) {
      if (chest.opened || chest.broken) {
        continue;
      }
      const dx = chest.x - p.x;
      const dy = chest.y - p.y;
      if (dx * dx + dy * dy <= (swingRadius + CHEST_RADIUS) ** 2) {
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.aimAngle));
        if (diff <= halfArc) {
          if (chest.isMimic && !chest.mimicRevealed) {
            this.triggerChestMimic(chest, room, events);
          } else {
            chest.hp -= dmg;
            if (chest.hp <= 0) {
              this.shatterChest(chest, room, events);
            }
          }
        }
      }
    }

    // Bulletbane Blade full-HP shining sword beam!
    if (def.id === "blasphemy" && p.halfHearts >= p.maxHalfHearts) {
      const muzzleX = p.x + Math.cos(p.aimAngle) * 18;
      const muzzleY = p.y + Math.sin(p.aimAngle) * 18;
      this.pushProjectile({
        id: this.allocId(),
        owner: "player",
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(p.aimAngle) * def.bulletSpeed,
        vy: Math.sin(p.aimAngle) * def.bulletSpeed,
        originX: p.x,
        originY: p.y,
        radius: def.bulletRadius,
        damage: 14 * this.computePlayerBaseDamageMult(def),
        knockback: 95,
        visual: "player-sword-beam",
        pierceLeft: 1,
        bouncesLeft: this.hasPassive("bouncy-bullets") ? 2 : 0,
        homingStrength: this.hasPassive("homing-bullets") ? 3.5 : 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        chills: this.hasPassive("frost-bullets"),
        electrifies: this.hasPassive("battery-bullets"),
        ageSec: 0,
        maxAgeSec: 1.6,
        alive: true,
      });
    }

    if (room.kind === "shop" && !this.belloShopClosed && this.belloStrikeCooldownSec <= 0) {
      this.triggerBelloStrike(events);
    }

    this.screenShake = Math.max(this.screenShake, def.shakeAmount);
    events.push({
      type: "melee-swing",
      gunId: def.id,
      x: p.x,
      y: p.y,
      aimAngle: p.aimAngle,
      deflected,
    });
  }

  private tryPushFlippedTables(room: RoomData, dx: number, dy: number): void {
    const p = this.player;
    const nextPx = p.x + dx;
    const nextPy = p.y + dy;
    for (const table of room.tables) {
      if (!table.flipped || table.broken) {
        continue;
      }
      if (!circleIntersectsBox(nextPx, nextPy, PLAYER_RADIUS + 2, table.box)) {
        continue;
      }
      const pushX = dx * TABLE_PUSH_SPEED_MULT;
      const pushY = dy * TABLE_PUSH_SPEED_MULT;
      const hw = table.orientation === "horizontal" ? TABLE_HALF_W_HORIZ : TABLE_HALF_W_VERT;
      const hh = table.orientation === "horizontal" ? TABLE_HALF_H_HORIZ : TABLE_HALF_H_VERT;
      const candX = clampScalar(
        table.x + pushX,
        WALL_MARGIN_X + hw + 2,
        room.width - WALL_MARGIN_X - hw - 2,
      );
      const candY = clampScalar(
        table.y + pushY,
        WALL_MARGIN_TOP + hh + 2,
        room.height - WALL_MARGIN_BOTTOM - hh - 2,
      );
      const bx = candX - hw;
      const by = candY - hh;
      const bw = hw * 2;
      const bh = hh * 2;
      if (this.canPlaceTableBox(room, table.id, bx, by, bw, bh)) {
        table.x = candX;
        table.y = candY;
        table.box = { x: bx, y: by, w: bw, h: bh };
      }
    }
  }

  private canPlaceTableBox(
    room: RoomData,
    ignoreTableId: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ): boolean {
    for (const pillar of room.pillarBoxes) {
      if (boxOverlapsRect(bx, by, bw, bh, pillar)) {
        return false;
      }
    }
    for (const vBox of room.voidBoxes) {
      if (boxOverlapsRect(bx, by, bw, bh, vBox)) {
        return false;
      }
    }
    for (const pit of room.pitBoxes) {
      if (boxOverlapsRect(bx, by, bw, bh, pit)) {
        return false;
      }
    }
    if (room.shopCounterBox && boxOverlapsRect(bx, by, bw, bh, room.shopCounterBox)) {
      return false;
    }
    for (const other of room.tables) {
      if (
        other.id !== ignoreTableId &&
        !other.broken &&
        boxOverlapsRect(bx, by, bw, bh, other.box)
      ) {
        return false;
      }
    }
    const chestSize = CHEST_SOLID_RADIUS * 2;
    for (const chest of room.chests) {
      if (!chest.broken) {
        const cx = chest.x - CHEST_SOLID_RADIUS;
        const cy = chest.y - CHEST_SOLID_RADIUS;
        if (bx < cx + chestSize && bx + bw > cx && by < cy + chestSize && by + bh > cy) {
          return false;
        }
      }
    }
    return true;
  }

  private startReload(events: SimEvent[]): void {
    const p = this.player;
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    const reloadMult = this.hasPassive("military-training") ? 0.72 : 1.0;
    p.isReloading = true;
    p.reloadElapsedSec = 0;
    p.reloadDurationSec = Math.max(0.2, gunDef.reloadSec * reloadMult);
    p.chargeSec = 0;
    this.burstRemaining = 0;
    this.burstGunId = null;
    events.push({ type: "reload-start", reloadClass: gunDef.reloadClass });
    events.push({
      type: "mag-eject",
      kind: gunDef.casingKind,
      x: p.x,
      y: p.y,
      facingX: p.facingX,
    });
  }

  private refillWeaponSlot(slot: WeaponSlotState): void {
    const def = GUNS[slot.gunId];
    const needed = def.clipSize - slot.clip;
    if (needed <= 0) {
      return;
    }
    if (def.infiniteReserve) {
      slot.clip = def.clipSize;
    } else {
      const taken = Math.min(needed, slot.reserve);
      slot.clip += taken;
      slot.reserve -= taken;
    }
  }

  private computePlayerBaseDamageMult(def: (typeof GUNS)[GunId]): number {
    const p = this.player;
    let mult = this.angelShrineDamageMult;
    if (this.hasPassive("fat-bullets")) {
      mult *= 1.3;
    }
    if (this.hasPassive("heavy-bullets")) {
      mult *= 1.35;
    }
    if (this.hasSynergy("kalibers-grip")) {
      mult *= 1.2;
    }
    if (def.id === "thompson" && this.hasSynergy("mob-boss")) {
      mult *= 1.25;
    }
    if (def.id === "railgun" && this.hasSynergy("double-tap-rail")) {
      mult *= 1.25;
    }
    if (this.hasPassive("cursed-bullets") && p.curse > 0) {
      mult *= 1 + Math.min(10, p.curse) * 0.12;
    }
    if (p.junkCount > 0) {
      mult *= 1 + p.junkCount * JUNK_DAMAGE_BONUS_PER_STACK;
    }
    if (p.rageSec > 0 || p.tableRageSec > 0) {
      mult *= 2.0;
    }
    return mult;
  }

  private fireActiveWeapon(
    events: SimEvent[],
    isBurstFollowup: boolean,
    chargeRatio: number,
  ): void {
    const p = this.player;
    const slot = this.getActiveWeaponSlot();
    const def = GUNS[slot.gunId];

    const isFirstInClip = slot.clip === def.clipSize;
    slot.clip -= 1;

    const isShotgun = def.id === "shotgun-full" || def.id === "sawed-off";
    const leadStormActive = this.hasSynergy("lead-storm") && isShotgun;

    if (!isBurstFollowup) {
      const burstCount = def.burstCount ?? 1;
      const baseCooldown = def.fireCooldownSec * (leadStormActive ? 0.8 : 1.0);
      if (burstCount > 1 && slot.clip > 0) {
        this.burstRemaining = Math.min(burstCount - 1, slot.clip);
        this.burstTimerSec = BURST_INTERVAL_SEC;
        this.burstGunId = def.id;
        p.fireCooldownSec = baseCooldown * 2.4;
      } else {
        p.fireCooldownSec = baseCooldown;
      }
    }

    let dmg = def.damage * this.computePlayerBaseDamageMult(def);
    let radius = def.bulletRadius * (this.hasPassive("fat-bullets") ? 1.3 : 1.0);
    let pierce = def.pierceCount;
    let bounces = def.bounceCount + (this.hasPassive("bouncy-bullets") ? 2 : 0);

    // Charge-gun scaling (Pulse Gauntlet & Railgun)
    if (def.fireMode === "charge") {
      if (def.id === "megahand") {
        if (chargeRatio >= 0.85) {
          radius *= 1.4;
        } else {
          dmg *= 0.35;
          radius *= 0.65;
          pierce = 0;
        }
      } else if (def.id === "railgun") {
        dmg *= 0.45 + 0.55 * chargeRatio;
        if (chargeRatio < 0.85) {
          pierce = Math.min(1, pierce);
          bounces = Math.min(1, bounces);
        }
      }
    }

    if (this.hasPassive("alpha-bullets") && isFirstInClip) {
      dmg *= 1.8;
    }
    if (this.hasPassive("omega-bullets") && slot.clip === 0) {
      dmg *= 2.0;
    }

    let spread = def.spreadRad;
    if (this.hasPassive("military-training")) {
      spread *= 0.75;
    }
    if (this.hasPassive("scope")) {
      spread *= 0.6;
    }
    if (this.hasPassive("battery-bullets")) {
      spread *= 0.72;
    }
    if (this.hasSynergy("kalibers-grip")) {
      spread *= 0.75;
    }
    if (def.id === "thompson" && this.hasSynergy("mob-boss")) {
      spread *= 0.65;
    }

    let speed = def.bulletSpeed * (this.hasPassive("scope") ? 1.15 : 1.0);
    if (this.hasPassive("heavy-bullets")) {
      speed *= 0.82;
    }
    if (leadStormActive) {
      speed *= 1.25;
    }
    if (def.id === "magnum" && this.hasSynergy("deadeye-six")) {
      pierce += 1;
      speed *= 1.25;
    }

    const knockback = def.knockback * (this.hasPassive("heavy-bullets") ? 1.65 : 1.0);
    const homing = def.homingStrength + (this.hasPassive("homing-bullets") ? 3.8 : 0);
    const chills = this.hasPassive("frost-bullets");
    const electrifies =
      def.id === "shock-rifle" || def.id === "railgun" || this.hasPassive("battery-bullets");
    const explosiveRadius =
      def.explosiveRadius > 0 && this.hasSynergy("heavy-artillery")
        ? Math.round(def.explosiveRadius * 1.35)
        : def.explosiveRadius;

    const room = this.getCurrentRoom();
    const rawMuzzleX = p.x + Math.cos(p.aimAngle) * 14;
    const rawMuzzleY = p.y + Math.sin(p.aimAngle) * 14;
    const muzzlePad = radius + 1;
    let muzzleX = clampScalar(
      rawMuzzleX,
      WALL_MARGIN_X + muzzlePad,
      room.width - WALL_MARGIN_X - muzzlePad,
    );
    let muzzleY = clampScalar(
      rawMuzzleY,
      WALL_MARGIN_TOP + muzzlePad,
      room.height - WALL_MARGIN_BOTTOM - muzzlePad,
    );
    for (const pillar of room.pillarBoxes) {
      if (circleIntersectsBox(muzzleX, muzzleY, radius, pillar)) {
        muzzleX = p.x;
        muzzleY = p.y;
        break;
      }
    }
    for (const vBox of room.voidBoxes) {
      if (circleIntersectsBox(muzzleX, muzzleY, radius, vBox)) {
        muzzleX = p.x;
        muzzleY = p.y;
        break;
      }
    }

    // Table Flip: Focus (triple spread) & Double Vision (twin volley) multipliers
    const sightStreams = p.tableSightSec > 0 ? 3 : 1;
    const doubleStreams = p.doubleVisionSec > 0 ? 2 : 1;
    const finiteAmmo = !def.infiniteReserve;

    for (let s = 0; s < sightStreams; s += 1) {
      const sightOffset = sightStreams === 3 ? (s - 1) * 0.095 : 0;
      for (let d = 0; d < doubleStreams; d += 1) {
        const doubleOffset = doubleStreams === 2 ? (d === 0 ? -0.045 : 0.045) : 0;
        for (let i = 0; i < def.pelletCount; i += 1) {
          const spreadOffset =
            def.pelletCount > 1
              ? (i / (def.pelletCount - 1) - 0.5) * spread + (this.rng() - 0.5) * (spread * 0.25)
              : (this.rng() - 0.5) * spread;
          const angle = p.aimAngle + spreadOffset + sightOffset + doubleOffset;
          this.pushProjectile(
            {
              id: this.allocId(),
              owner: "player",
              x: muzzleX,
              y: muzzleY,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              originX: p.x,
              originY: p.y,
              radius,
              damage: dmg,
              knockback,
              visual: def.bulletVisual,
              pierceLeft: pierce,
              bouncesLeft: bounces,
              homingStrength: homing,
              explosiveRadius,
              splitOnImpact: def.splitOnImpact,
              canHex: def.id === "hexagun",
              chills,
              electrifies,
              ageSec: 0,
              maxAgeSec: 2.2,
              alive: true,
            },
            finiteAmmo,
          );
        }
      }
    }

    // Eject floor shell casing perpendicular to aim
    const perpAngle = p.aimAngle + (p.facingX >= 0 ? -Math.PI * 0.55 : Math.PI * 0.55);
    const ejectSpeed = 65 + this.rng() * 55;
    if (this.casings.length >= MAX_FLOOR_CASINGS) {
      this.casings.shift();
    }
    this.casings.push({
      id: this.allocId(),
      kind: def.casingKind,
      x: p.x,
      y: p.y + 4,
      vx: Math.cos(perpAngle) * ejectSpeed,
      vy: Math.sin(perpAngle) * ejectSpeed,
      rotation: this.rng() * Math.PI * 2,
      vRot: (this.rng() - 0.5) * 14,
      lifeSec: 0,
    });

    p.recoilKick = clampScalar(def.shakeAmount / 8, 0.25, 1.0);
    this.screenShake = Math.max(this.screenShake, def.shakeAmount);
    events.push({
      type: "gun-fire",
      gunId: def.id,
      x: muzzleX,
      y: muzzleY,
      shake: def.shakeAmount,
      aimAngle: p.aimAngle,
    });

    if (room.kind === "shop" && !this.belloShopClosed && this.belloStrikeCooldownSec <= 0) {
      this.triggerBelloStrike(events);
    }

    if (slot.clip === 0 && (def.infiniteReserve || slot.reserve > 0)) {
      this.startReload(events);
    }
  }

  private triggerBelloStrike(events: SimEvent[]): void {
    if (this.belloShopClosed) {
      return;
    }
    this.belloStrikeCooldownSec = BELLO_STRIKE_COOLDOWN_SEC;
    this.belloStrikes = Math.min(3, this.belloStrikes + 1);
    const room = this.getCurrentRoom();

    if (this.belloStrikes === 1) {
      this.belloSpeechText = "Hey! Watch where you point that!";
      this.belloSpeechTimerSec = 3.2;
      events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
      events.push({
        type: "world-popup",
        text: "BRAM WARNING (1/3)",
        x: room.width * 0.5,
        y: TILE_SIZE * 2.5,
        colorHex: "#FACC15",
      });
      return;
    }

    if (this.belloStrikes === 2) {
      this.belloSpeechText = "Last warning! Prices just DOUBLED!";
      this.belloSpeechTimerSec = 3.6;
      events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
      events.push({
        type: "world-popup",
        text: "PRICES DOUBLED!",
        x: room.width * 0.5,
        y: TILE_SIZE * 2.5,
        colorHex: "#F97316",
      });
      this.roomRevision += 1;
      return;
    }

    // Strike 3: Shotgun Bullet Storm & Shop Closed + Persistent Retaliation Waves!
    this.belloShopClosed = true;
    this.belloRetaliationTimerSec = BELLO_RETALIATION_INTERVAL_SEC;
    this.belloSpeechText = "THAT'S IT! GET OUT OF MY SHOP!";
    this.belloSpeechTimerSec = 4.2;
    this.fireBelloShotgunWave(room, events);
    events.push({
      type: "world-popup",
      text: "SHOP CLOSED!",
      x: room.width * 0.5,
      y: TILE_SIZE * 2.5,
      colorHex: "#EF4444",
    });
    this.roomRevision += 1;
  }

  private fireBelloShotgunWave(room: RoomData, events: SimEvent[]): void {
    const belloX = room.width * 0.5;
    const belloY = TILE_SIZE * 2.9;
    const aim = Math.atan2(this.player.y - belloY, this.player.x - belloX);
    this.spawnEnemySpread(belloX, belloY, aim, 9, 1.15, 290, 6.5, "enemy-red");
    this.spawnEnemyRing(belloX, belloY, 12, aim + 0.15, 230, 6, "enemy-orange");
    this.screenShake = Math.max(this.screenShake, 10);
    events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
    events.push({ type: "enemy-fire", x: belloX, y: belloY, aimAngle: aim });
  }

  private stepBelloRetaliation(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (!this.belloShopClosed || room.kind !== "shop") {
      return;
    }
    this.belloRetaliationTimerSec -= dt;
    if (this.belloRetaliationTimerSec <= 0) {
      this.belloRetaliationTimerSec = BELLO_RETALIATION_INTERVAL_SEC;
      this.belloSpeechText = "GET OUT OF HERE!";
      this.belloSpeechTimerSec = 2.0;
      this.fireBelloShotgunWave(room, events);
    }
  }

  private stepChests(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;
    for (const chest of room.chests) {
      if (chest.opened || chest.broken) {
        continue;
      }

      // Close proximity triggers Chest Mimic ambush
      if (chest.isMimic && !chest.mimicRevealed) {
        const dx = p.x - chest.x;
        const dy = p.y - chest.y;
        if (dx * dx + dy * dy <= MIMIC_TOUCH_RADIUS * MIMIC_TOUCH_RADIUS) {
          this.triggerChestMimic(chest, room, events);
          continue;
        }
      }

      // Burning chest fuse tick + Water Pool dousing
      if (chest.fuseTimerSec > 0 && !chest.fuseDoused) {
        let doused = false;
        for (const h of this.hazards) {
          if (h.alive && h.kind === "water") {
            const dx = h.x - chest.x;
            const dy = h.y - chest.y;
            if (dx * dx + dy * dy <= (h.radius + CHEST_RADIUS) ** 2) {
              doused = true;
              break;
            }
          }
        }
        if (doused) {
          chest.fuseTimerSec = 0;
          chest.fuseDoused = true;
          events.push({ type: "burn-extinguish", x: chest.x, y: chest.y });
          events.push({
            type: "world-popup",
            text: "FUSE DOUSED!",
            x: chest.x,
            y: chest.y - 26,
            colorHex: "#38BDF8",
          });
          continue;
        }
        chest.fuseTimerSec = Math.max(0, chest.fuseTimerSec - dt);
        if (chest.fuseTimerSec === 0) {
          this.shatterChest(chest, room, events);
          this.triggerExplosion(chest.x, chest.y, 82, 24, events);
          if (
            !this.isPlayerAirborne() &&
            this.player.pitFallSec <= 0 &&
            this.player.leadSkinSec <= 0
          ) {
            const pDx = this.player.x - chest.x;
            const pDy = this.player.y - chest.y;
            if (pDx * pDx + pDy * pDy <= (82 + PLAYER_RADIUS) ** 2) {
              this.damagePlayer("Exploding Chest", events, PLAYER_HIT_INVULN_SEC);
            }
          }
          events.push({
            type: "world-popup",
            text: "CHEST EXPLODED!",
            x: chest.x,
            y: chest.y - 28,
            colorHex: "#F97316",
          });
        }
      }
    }
  }

  private stepNpcs(dt: number): void {
    const room = this.getCurrentRoom();
    for (const npc of room.npcs) {
      if (npc.speechTimerSec > 0) {
        npc.speechTimerSec = Math.max(0, npc.speechTimerSec - dt);
      }
    }
  }

  private stepCorpses(dt: number): void {
    const room = this.getCurrentRoom();
    for (const corpse of room.corpses) {
      corpse.ageSec += dt;
      const speedSq = corpse.vx * corpse.vx + corpse.vy * corpse.vy;
      if (speedSq > 4) {
        const dx = corpse.vx * dt;
        const dy = corpse.vy * dt;
        corpse.x += dx;
        corpse.y += dy;
        clampPosToRoomInPlace(corpse, room, 12);
        for (const box of room.pillarBoxes) {
          resolveCircleVsRectInPlace(corpse, 12, box.x, box.y, box.w, box.h);
        }
        for (const box of room.voidBoxes) {
          resolveCircleVsRectInPlace(corpse, 12, box.x, box.y, box.w, box.h);
        }
        const damp = Math.max(0, 1 - dt * 7.5);
        corpse.vx *= damp;
        corpse.vy *= damp;
        corpse.rotation += corpse.vRot * dt;
        corpse.vRot *= damp;
      } else {
        corpse.vx = 0;
        corpse.vy = 0;
        corpse.vRot = 0;
      }
    }
  }

  private triggerChestMimic(chest: ChestState, room: RoomData, events: SimEvent[]): void {
    if (chest.mimicRevealed || chest.opened || chest.broken) {
      return;
    }
    chest.mimicRevealed = true;
    chest.opened = true;
    chest.fuseTimerSec = 0;
    const mimic = this.createEnemyEntity("chest-mimic", false, chest.x, chest.y);
    if (this.pushEnemy(mimic)) {
      this.mimicRewards.set(mimic.id, {
        rarity: chest.rarity,
        rewardKind: chest.rewardKind,
      });
      room.locked = true;
      room.enemiesSpawned = true;
      room.cleared = false;
      this.roomRevision += 1;
      events.push({ type: "room-lock" });
      events.push({ type: "enemy-vocal", cue: "mimic", x: chest.x, y: chest.y });
      events.push({
        type: "world-popup",
        text: "CHEST MIMIC!",
        x: chest.x,
        y: chest.y - 28,
        colorHex: "#EF4444",
      });
    }
  }

  private shatterChest(chest: ChestState, room: RoomData, events: SimEvent[]): void {
    if (chest.broken) {
      return;
    }
    chest.broken = true;
    chest.hp = 0;
    chest.fuseTimerSec = 0;
    this.pushRoomDecal(room, "splinters", chest.x, chest.y, 1.15);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "junk",
      x: chest.x,
      y: chest.y + 6,
      vx: 0,
      vy: 0,
      value: 1,
      label: "Junk",
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "heart-half",
      x: chest.x - 16,
      y: chest.y + 20,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "casing",
      x: chest.x + 16,
      y: chest.y + 20,
      vx: 0,
      vy: 0,
      value: 4,
      collected: false,
      magnetized: room.cleared,
      ageSec: 0,
    });
    events.push({ type: "table-break", x: chest.x, y: chest.y });
  }

  private findLockpickTargetChest(room: RoomData): ChestState | null {
    const p = this.player;
    let targetChest: ChestState | null = null;
    let bestDistSq = (INTERACT_RADIUS * 1.75) ** 2;
    for (let i = 0; i < room.chests.length; i += 1) {
      const chest = room.chests[i];
      if (!chest || chest.opened || chest.broken || chest.jammed) {
        continue;
      }
      const dx = chest.x - p.x;
      const dy = chest.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        targetChest = chest;
      }
    }
    return targetChest;
  }

  private canExecuteActiveSlot(slot: ActiveItemSlotState, room: RoomData): boolean {
    if (slot.consumed) {
      return false;
    }
    if (!slot.singleUse && slot.chargeCurrent < slot.chargeMax) {
      return false;
    }
    if (slot.itemId === "medkit") {
      return this.player.halfHearts < this.player.maxHalfHearts;
    }
    if (slot.itemId === "trusty-lockpicks") {
      return this.findLockpickTargetChest(room) !== null;
    }
    return true;
  }

  private useActiveItem(events: SimEvent[]): boolean {
    const p = this.player;
    const room = this.getCurrentRoom();

    let slot = this.getActiveItemSlot();
    if (!slot) {
      return false;
    }
    if (!this.canExecuteActiveSlot(slot, room) && p.activeItems.length > 1) {
      for (let i = 0; i < p.activeItems.length; i += 1) {
        if (i === p.activeItemIndex) {
          continue;
        }
        const alt = p.activeItems[i];
        if (alt && this.canExecuteActiveSlot(alt, room)) {
          p.activeItemIndex = i;
          slot = alt;
          break;
        }
      }
    }

    if (!slot.singleUse && slot.chargeCurrent < slot.chargeMax) {
      events.push({ type: "shop-error", x: p.x, y: p.y });
      return false;
    }

    switch (slot.itemId) {
      case "supply-drop": {
        const dropPos = this.findClearPickupPosition(
          room,
          p.x + Math.cos(p.aimAngle) * 32,
          p.y + Math.sin(p.aimAngle) * 32,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "ammo-box",
          x: dropPos.x,
          y: dropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          label: "Ammo Box",
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
        slot.consumed = true;
        this.advanceActiveItemAfterConsume();
        events.push({ type: "active-item-use", itemId: "supply-drop", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "SUPPLY DROP!",
          x: dropPos.x,
          y: dropPos.y - 22,
          colorHex: "#38BDF8",
        });
        return true;
      }

      case "trusty-lockpicks": {
        const targetChest = this.findLockpickTargetChest(room);
        if (!targetChest) {
          events.push({ type: "shop-error", x: p.x, y: p.y });
          events.push({
            type: "world-popup",
            text: "NO CHEST NEARBY",
            x: p.x,
            y: p.y - 24,
            colorHex: "#F59E0B",
          });
          return false;
        }
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "trusty-lockpicks", x: p.x, y: p.y });
        if (targetChest.isMimic && !targetChest.mimicRevealed) {
          this.triggerChestMimic(targetChest, room, events);
          return true;
        }
        if (this.rng() < 0.5) {
          targetChest.opened = true;
          targetChest.fuseTimerSec = 0;
          this.spawnChestReward(room, targetChest);
          events.push({
            type: "active-result",
            itemId: "trusty-lockpicks",
            result: "success",
            x: targetChest.x,
            y: targetChest.y,
          });
          events.push({ type: "chest-open", x: targetChest.x, y: targetChest.y });
          events.push({
            type: "world-popup",
            text: "PICKED LOCK!",
            x: targetChest.x,
            y: targetChest.y - 28,
            colorHex: "#22C55E",
          });
        } else {
          targetChest.jammed = true;
          events.push({
            type: "active-result",
            itemId: "trusty-lockpicks",
            result: "jam",
            x: targetChest.x,
            y: targetChest.y,
          });
          events.push({ type: "shop-error", x: targetChest.x, y: targetChest.y });
          events.push({
            type: "world-popup",
            text: "JAMMED!",
            x: targetChest.x,
            y: targetChest.y - 28,
            colorHex: "#EF4444",
          });
        }
        return true;
      }

      case "molotov": {
        const target = clampToRoomInterior(
          room,
          p.x + Math.cos(p.aimAngle) * 140,
          p.y + Math.sin(p.aimAngle) * 140,
          44,
        );
        this.pushHazard(
          {
            id: this.allocId(),
            kind: "fire",
            x: target.x,
            y: target.y,
            radius: 76,
            timerSec: 0,
            durationSec: 7.5,
            alive: true,
          },
          "Molotov Fire",
        );
        this.igniteOilInRadius(target.x, target.y, 92, events);
        this.pushRoomDecal(room, "scorch", target.x, target.y, 1.25);
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "molotov", x: target.x, y: target.y });
        events.push({ type: "explosion", x: target.x, y: target.y, radius: 52 });
        return true;
      }

      case "medkit": {
        if (p.halfHearts >= p.maxHalfHearts) {
          events.push({ type: "shop-error", x: p.x, y: p.y });
          events.push({
            type: "world-popup",
            text: "FULL HEALTH",
            x: p.x,
            y: p.y - 24,
            colorHex: "#EF4444",
          });
          return false;
        }
        p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 4);
        slot.consumed = true;
        this.advanceActiveItemAfterConsume();
        events.push({ type: "active-item-use", itemId: "medkit", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "+2 HEARTS",
          x: p.x,
          y: p.y - 24,
          colorHex: "#22C55E",
        });
        return true;
      }

      case "potion-of-lead-skin": {
        p.leadSkinSec = LEAD_SKIN_DURATION_SEC;
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "potion-of-lead-skin", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "IRONHIDE!",
          x: p.x,
          y: p.y - 24,
          colorHex: "#CBD5E1",
        });
        return true;
      }

      case "bomb": {
        const bx = clampToRoomInterior(
          room,
          p.x + Math.cos(p.aimAngle) * 28,
          p.y + Math.sin(p.aimAngle) * 28,
          24,
        );
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "bomb", x: bx.x, y: bx.y });
        this.triggerExplosion(bx.x, bx.y, 105, 55, events);
        return true;
      }

      case "ice-cube": {
        this.iceCubeActiveSec = ICE_CUBE_DURATION_SEC;
        slot.chargeCurrent = 0;
        if (p.burnMeter > 0) {
          p.burnMeter = 0;
          events.push({ type: "burn-extinguish", x: p.x, y: p.y });
        }
        this.extinguishFiresInRadius(p.x, p.y, 180);
        for (const enemy of this.enemies) {
          if (!enemy.alive) {
            continue;
          }
          const dx = enemy.x - p.x;
          const dy = enemy.y - p.y;
          if (dx * dx + dy * dy <= 240 * 240) {
            enemy.chillSec = Math.max(enemy.chillSec, 5.0);
          }
        }
        for (const chest of room.chests) {
          if (!chest.opened && !chest.broken && chest.fuseTimerSec > 0 && !chest.fuseDoused) {
            const dx = chest.x - p.x;
            const dy = chest.y - p.y;
            if (dx * dx + dy * dy <= 220 * 220) {
              chest.fuseTimerSec = 0;
              chest.fuseDoused = true;
            }
          }
        }
        events.push({ type: "active-item-use", itemId: "ice-cube", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "ICE CUBE! (+RECHARGE)",
          x: p.x,
          y: p.y - 24,
          colorHex: "#67E8F9",
        });
        return true;
      }

      case "double-vision": {
        p.doubleVisionSec = DOUBLE_VISION_DURATION_SEC;
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "double-vision", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "DOUBLE VISION!",
          x: p.x,
          y: p.y - 24,
          colorHex: "#F59E0B",
        });
        return true;
      }

      case "elder-blank": {
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "elder-blank", x: p.x, y: p.y });
        this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS, true, events);
        return true;
      }

      case "chaff-grenade": {
        slot.chargeCurrent = 0;
        this.clearEnemyBulletsInRadius(p.x, p.y, 140);
        for (const enemy of this.enemies) {
          if (!enemy.alive) {
            continue;
          }
          const dx = enemy.x - p.x;
          const dy = enemy.y - p.y;
          if (dx * dx + dy * dy <= 260 * 260) {
            enemy.stunSec = Math.max(enemy.stunSec, 2.5);
            enemy.telegraphSec = 0;
            enemy.telegraphDurationSec = 0;
          }
        }
        const canStealHere =
          (room.kind === "shop" && !this.belloShopClosed) ||
          (room.kind === "npc" && room.npcs.some((n) => n.kind === "cursula"));
        if (canStealHere) {
          p.chaffStealReady = true;
        }
        events.push({ type: "active-item-use", itemId: "chaff-grenade", x: p.x, y: p.y });
        events.push({ type: "explosion", x: p.x, y: p.y, radius: 110 });
        events.push({
          type: "world-popup",
          text: canStealHere ? "CHAFF! FREE STEAL READY" : "ENEMIES STUNNED!",
          x: p.x,
          y: p.y - 24,
          colorHex: "#CBD5E1",
        });
        return true;
      }
    }
  }

  private advanceActiveItemAfterConsume(): void {
    const list = this.player.activeItems;
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = i;
        return;
      }
    }
    this.player.activeItemIndex = 0;
  }

  private performInteract(events: SimEvent[]): void {
    const prompt = this.getNearestInteractPrompt();
    if (!prompt) {
      return;
    }
    const room = this.getCurrentRoom();

    if (prompt.kind === "table") {
      const table = room.tables.find((t) => t.id === prompt.targetId && !t.flipped && !t.broken);
      if (table) {
        this.flipTable(table, events);
      }
      return;
    }

    if (prompt.kind === "chest") {
      const chest = room.chests.find((c) => c.id === prompt.targetId && !c.opened && !c.broken);
      if (chest) {
        if (chest.isMimic && !chest.mimicRevealed) {
          this.triggerChestMimic(chest, room, events);
          return;
        }
        if (chest.jammed) {
          events.push({ type: "shop-error", x: chest.x, y: chest.y });
          events.push({
            type: "world-popup",
            text: "LOCK JAMMED!",
            x: chest.x,
            y: chest.y - 24,
            colorHex: "#EF4444",
          });
        } else if (this.player.keys >= 1) {
          this.player.keys -= 1;
          chest.opened = true;
          chest.fuseTimerSec = 0;
          this.spawnChestReward(room, chest);
          events.push({ type: "chest-open", x: chest.x, y: chest.y });
        } else {
          events.push({ type: "shop-error", x: chest.x, y: chest.y });
        }
      }
      return;
    }

    if (prompt.kind === "shop") {
      const item = room.shopItems.find((s) => s.id === prompt.targetId && !s.purchased);
      if (item) {
        const availability = this.checkShopItemUsable(item, room);
        const isSteal = this.player.chaffStealReady;
        const price = isSteal ? 0 : this.getEffectiveShopPrice(item, room);
        if (availability.usable && (isSteal || this.player.casings >= price)) {
          this.player.casings -= price;
          item.purchased = true;
          this.applyShopPurchase(item, events);
          if (isSteal) {
            this.player.chaffStealReady = false;
            this.player.curse += 1;
            events.push({
              type: "world-popup",
              text: "STOLEN! (+1 CURSE)",
              x: item.x,
              y: item.y - 26,
              colorHex: "#A855F7",
            });
          } else if (room.kind === "npc" && room.npcs.some((n) => n.kind === "cursula")) {
            this.player.curse += 2.5;
            const cursula = room.npcs.find((n) => n.kind === "cursula");
            if (cursula) {
              cursula.itemsSold += 1;
              cursula.speechText = "A cursed bargain, darling... (+2.5 Curse)";
              cursula.speechTimerSec = 3.2;
            }
            events.push({
              type: "world-popup",
              text: "+2.5 CURSE",
              x: item.x,
              y: item.y - 26,
              colorHex: "#A855F7",
            });
          }
          events.push({ type: "shop-buy", x: item.x, y: item.y });
        } else {
          events.push({ type: "shop-error", x: item.x, y: item.y });
        }
      }
      return;
    }

    if (prompt.kind === "shrine") {
      const shrine = room.shrines.find((s) => s.id === prompt.targetId && !s.used);
      if (shrine) {
        this.activateShrine(shrine, events);
      }
      return;
    }

    if (prompt.kind === "npc-sell") {
      const npc = room.npcs.find((n) => n.id === prompt.targetId && n.kind === "sell-creep");
      if (npc) {
        this.interactSellCreep(npc, events);
      }
      return;
    }

    if (prompt.kind === "npc-cursula") {
      const npc = room.npcs.find((n) => n.id === prompt.targetId && n.kind === "cursula");
      if (npc) {
        npc.speechText = NPCS.cursula.greeting;
        npc.speechTimerSec = 3.2;
        events.push({
          type: "world-popup",
          text: "CURSED WARES BELOW!",
          x: npc.x,
          y: npc.y - 26,
          colorHex: "#A855F7",
        });
      }
      return;
    }

    if (prompt.kind === "heart-dispenser") {
      const disp = getHeartDispenserPosition(room);
      const missing = this.player.maxHalfHearts - this.player.halfHearts;
      if (this.savedHalfHearts > 0 && missing > 0) {
        const dispense = Math.min(2, missing, this.savedHalfHearts);
        this.savedHalfHearts -= dispense;
        this.player.halfHearts += dispense;
        events.push({ type: "heart-dispenser-use", x: disp.x, y: disp.y });
        events.push({
          type: "pickup",
          kind: dispense >= 2 ? "heart-full" : "heart-half",
          x: disp.x,
          y: disp.y,
        });
        events.push({
          type: "world-popup",
          text: dispense >= 2 ? "+1 HEART" : "+HALF HEART",
          x: disp.x,
          y: disp.y - 24,
          colorHex: "#EF4444",
        });
      } else {
        events.push({ type: "shop-error", x: disp.x, y: disp.y });
      }
      return;
    }

    if (prompt.kind === "pickup") {
      const pickup = room.pickups.find((pk) => pk.id === prompt.targetId && !pk.collected);
      if (pickup) {
        this.collectPickup(pickup, events);
      }
      return;
    }

    // Elevator interaction
    if (this.floor.chamber < MAX_CHAMBER) {
      this.advanceToNextChamber();
      events.push({ type: "chamber-enter", chamber: this.floor.chamber });
    } else {
      this.advanceToNextChamber();
    }
  }

  private activateShrine(shrine: ShrineState, events: SimEvent[]): void {
    const p = this.player;
    const def = SHRINES[shrine.kind];
    if (shrine.kind === "dice") {
      shrine.used = true;
      const blessingRoll = Math.floor(this.rng() * 4);
      let blessing: string;
      if (blessingRoll === 0) {
        p.armor += 2;
        blessing = "+2 Armor";
      } else if (blessingRoll === 1) {
        p.keys += 2;
        blessing = "+2 Keys";
      } else if (blessingRoll === 2) {
        p.casings += 35;
        blessing = "+35 Casings";
      } else {
        p.maxHalfHearts += 2;
        p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 2);
        blessing = "+1 Max Heart";
      }

      const tradeRoll = Math.floor(this.rng() * 3);
      let tradeoff: string;
      if (tradeRoll === 0) {
        p.curse += 1.5;
        tradeoff = "+1.5 Curse";
      } else if (tradeRoll === 1 && p.halfHearts > 2) {
        p.halfHearts -= 1;
        tradeoff = "-Half Heart";
      } else {
        p.coolness += 1;
        tradeoff = "+1 Coolness";
      }
      shrine.resultText = `${blessing} / ${tradeoff}`;
      events.push({ type: "shrine-use", kind: "dice", x: shrine.x, y: shrine.y });
      this.showBanner("DICE SHRINE", shrine.resultText, def.accentHex);
      return;
    }

    if (shrine.kind === "angel") {
      if (p.maxHalfHearts <= 2) {
        events.push({ type: "shop-error", x: shrine.x, y: shrine.y });
        return;
      }
      shrine.used = true;
      p.maxHalfHearts -= 2;
      p.halfHearts = Math.min(p.halfHearts, p.maxHalfHearts);
      this.angelShrineDamageMult *= 1.25;
      p.curse += 1.5;
      shrine.resultText = "+25% Damage · +1.5 Curse";
      events.push({ type: "shrine-use", kind: "angel", x: shrine.x, y: shrine.y });
      this.showBanner("ANGEL SHRINE", shrine.resultText, def.accentHex);
      return;
    }

    // Cleansing Shrine
    const cost = this.getCleanseShrineCost();
    if (p.curse <= 0 || p.casings < cost) {
      events.push({ type: "shop-error", x: shrine.x, y: shrine.y });
      return;
    }
    shrine.used = true;
    p.casings -= cost;
    p.curse = 0;
    shrine.resultText = "All Curse Washed Away";
    events.push({ type: "shrine-use", kind: "cleanse", x: shrine.x, y: shrine.y });
    this.showBanner("CURSE CLEANSED", shrine.resultText, def.accentHex);
  }

  private getSellCreepPreview(): { readonly name: string; readonly price: number } | null {
    const p = this.player;
    if (p.weapons.length <= 1) {
      return null;
    }
    const slot = this.getActiveWeaponSlot();
    const starterGun = GUNGEONEERS[p.gungeoneerId].startingGuns[0];
    if (slot.gunId === starterGun) {
      return null;
    }
    const def = GUNS[slot.gunId];
    return { name: def.name, price: SELL_PRICE_BY_TIER[def.tier] };
  }

  private tryAutoSellToCreep(
    room: RoomData,
    tier: ChestRarity,
    name: string,
    events: SimEvent[],
  ): boolean {
    const creep = room.npcs.find((n) => n.kind === "sell-creep");
    if (!creep) {
      return false;
    }
    const dx = this.player.x - creep.x;
    const dy = this.player.y - creep.y;
    if (dx * dx + dy * dy > SELL_CREEP_AUTO_RADIUS * SELL_CREEP_AUTO_RADIUS) {
      return false;
    }
    const price = SELL_PRICE_BY_TIER[tier];
    this.player.casings += price;
    creep.itemsSold += 1;
    creep.speechText = `Bought ${name} for ${String(price)} shells!`;
    creep.speechTimerSec = 3.0;
    events.push({ type: "shop-buy", x: creep.x, y: creep.y });
    events.push({
      type: "world-popup",
      text: `SOLD FOR +${String(price)}!`,
      x: creep.x,
      y: creep.y - 26,
      colorHex: "#22C55E",
    });
    return true;
  }

  private interactSellCreep(npc: NpcState, events: SimEvent[]): void {
    const preview = this.getSellCreepPreview();
    if (!preview) {
      npc.speechText = NPCS["sell-creep"].greeting;
      npc.speechTimerSec = 3.0;
      events.push({ type: "shop-error", x: npc.x, y: npc.y });
      return;
    }
    const p = this.player;
    const slot = p.weapons[p.activeWeaponIndex];
    if (!slot) {
      return;
    }
    const def = GUNS[slot.gunId];
    p.weapons.splice(p.activeWeaponIndex, 1);
    if (def.curseBonus) {
      p.curse = Math.max(0, p.curse - def.curseBonus);
    }
    p.activeWeaponIndex = Math.min(p.activeWeaponIndex, p.weapons.length - 1);
    p.previousWeaponIndex = 0;
    p.casings += preview.price;
    npc.itemsSold += 1;
    npc.speechText = `Heh heh... ${String(preview.price)} shells for ${def.name}!`;
    npc.speechTimerSec = 3.0;
    this.reevaluateSynergiesAfterDrop();
    events.push({ type: "shop-buy", x: npc.x, y: npc.y });
    events.push({
      type: "world-popup",
      text: `SOLD ${def.name.toUpperCase()} (+${String(preview.price)})`,
      x: npc.x,
      y: npc.y - 26,
      colorHex: "#22C55E",
    });
  }

  private flipTable(table: TableState, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    table.flipped = true;
    table.flipDir = computeDirectionFromVector(table.x - this.player.x, table.y - this.player.y);

    this.player.invulnSec = Math.max(this.player.invulnSec, TABLE_FLIP_IFRAME_SEC);

    const hasTableFlipper = this.hasSynergy("table-flipper");
    if (hasTableFlipper) {
      table.hp = Math.round(table.maxHp * 1.5);
    }

    this.moveEntityWithObstacles(this.player, PLAYER_RADIUS, 0, 0, room, false);
    const shoveRadiusSq = TABLE_FLIP_CLEAR_RADIUS * TABLE_FLIP_CLEAR_RADIUS;
    for (const enemy of this.enemies) {
      if (!enemy.alive) {
        continue;
      }
      const dx = enemy.x - table.x;
      const dy = enemy.y - table.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= shoveRadiusSq) {
        const dist = Math.sqrt(d2) || 1;
        const shove = enemy.isBoss ? 10 : 28;
        this.moveEntityWithObstacles(
          enemy,
          enemy.radius,
          (dx / dist) * shove,
          (dy / dist) * shove,
          room,
          !isEnemyFlying(enemy.kind),
        );
      }
    }

    const hasTriple = this.hasSynergy("triple-gun-tech");
    if (this.hasPassive("table-tech-sight") || hasTriple) {
      this.player.tableSightSec = TABLE_SIGHT_DURATION_SEC;
      this.tableSightSlowSec = TABLE_SIGHT_SLOW_DURATION_SEC;
    }
    if (this.hasPassive("table-tech-rage") || hasTriple) {
      this.player.tableRageSec = TABLE_RAGE_DURATION_SEC;
    }

    const hasTechBlank = this.hasPassive("table-tech-blank") || hasTriple;
    if (hasTechBlank) {
      const blankRadius = hasTableFlipper
        ? Math.round(TABLE_TECH_BLANK_RADIUS * 1.4)
        : TABLE_TECH_BLANK_RADIUS;
      this.triggerBlankPulse(table.x, table.y, blankRadius, true, events);
    } else {
      const clearRadius = hasTableFlipper
        ? Math.round(TABLE_FLIP_CLEAR_RADIUS * 1.5)
        : TABLE_FLIP_CLEAR_RADIUS;
      this.clearEnemyBulletsInRadius(table.x, table.y, clearRadius);
    }
    events.push({ type: "table-flip", x: table.x, y: table.y });
  }

  private breakTable(table: TableState, room: RoomData, events: SimEvent[]): void {
    if (table.broken) {
      return;
    }
    table.broken = true;
    table.hp = 0;
    this.clearEnemyBulletsInRadius(table.x, table.y, TABLE_FLIP_CLEAR_RADIUS);
    this.pushRoomDecal(room, "splinters", table.x - 10, table.y + 4, 1.0);
    this.pushRoomDecal(room, "splinters", table.x + 12, table.y - 4, 0.85);
    this.hitstopSec = Math.max(this.hitstopSec, 0.03);
    events.push({ type: "table-break", x: table.x, y: table.y });
  }

  private breakBreakable(brk: BreakableState, room: RoomData, events: SimEvent[]): void {
    if (brk.broken) {
      return;
    }
    brk.broken = true;
    brk.hp = 0;

    switch (brk.kind) {
      case "barrel-explosive": {
        this.pushRoomDecal(room, "scorch", brk.x, brk.y, 1.3);
        this.triggerExplosion(brk.x, brk.y, 92, 36, events);
        this.pushHazard(
          {
            id: this.allocId(),
            kind: "fire",
            x: brk.x,
            y: brk.y,
            radius: 56,
            timerSec: 0,
            durationSec: 5.5,
            alive: true,
          },
          "Explosive Barrel",
        );
        break;
      }
      case "barrel-water": {
        this.pushHazard({
          id: this.allocId(),
          kind: "water",
          x: brk.x,
          y: brk.y,
          radius: 64,
          timerSec: 0,
          durationSec: 8.0,
          alive: true,
        });
        this.extinguishFiresInRadius(brk.x, brk.y, 82);
        events.push({ type: "goop-splash", kind: "water", x: brk.x, y: brk.y });
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
      case "barrel-poison": {
        this.pushHazard({
          id: this.allocId(),
          kind: "poison",
          x: brk.x,
          y: brk.y,
          radius: 64,
          timerSec: 0,
          durationSec: 7.5,
          alive: true,
        });
        this.pushRoomDecal(room, "slime", brk.x, brk.y, 1.15);
        events.push({ type: "goop-splash", kind: "poison", x: brk.x, y: brk.y });
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
      case "pot": {
        this.pushRoomDecal(room, "pot-shards", brk.x, brk.y, 1.0);
        if (this.rng() < 0.18) {
          this.spawnLooseCasing(room, brk.x, brk.y, 1);
        }
        events.push({ type: "pot-shatter", x: brk.x, y: brk.y });
        break;
      }
      case "crate":
      case "barrel": {
        this.pushRoomDecal(room, "splinters", brk.x, brk.y, 0.9);
        if (this.rng() < 0.2) {
          this.spawnLooseCasing(room, brk.x, brk.y, brk.kind === "crate" ? 2 : 1);
        }
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
    }
  }

  private extinguishFiresInRadius(x: number, y: number, radius: number): void {
    const rSq = radius * radius;
    for (const h of this.hazards) {
      if (!h.alive || (h.kind !== "fire" && h.kind !== "poison")) {
        continue;
      }
      const dx = h.x - x;
      const dy = h.y - y;
      if (dx * dx + dy * dy <= (radius + h.radius) ** 2 || dx * dx + dy * dy <= rSq) {
        h.alive = false;
      }
    }
  }

  private igniteOilInRadius(x: number, y: number, radius: number, events: SimEvent[]): void {
    const prevStepping = this.steppingHazards;
    this.steppingHazards = true;
    try {
      const count = this.hazards.length;
      for (let i = 0; i < count; i += 1) {
        const h = this.hazards[i];
        if (!h || !h.alive || h.kind !== "oil") {
          continue;
        }
        const dx = h.x - x;
        const dy = h.y - y;
        if (dx * dx + dy * dy <= (radius + h.radius) ** 2) {
          h.alive = false;
          this.pushHazard(
            {
              id: this.allocId(),
              kind: "fire",
              x: h.x,
              y: h.y,
              radius: Math.round(h.radius * 1.25),
              timerSec: FIRE_IGNITE_DELAY_SEC,
              durationSec: 6.5,
              alive: true,
            },
            "Ignited Oil",
          );
          events.push({ type: "explosion", x: h.x, y: h.y, radius: h.radius });
        }
      }
    } finally {
      this.steppingHazards = prevStepping;
      if (!prevStepping) {
        this.compactHazards();
      }
    }
  }

  private igniteOilAlongSegment(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    events: SimEvent[],
  ): void {
    const prevStepping = this.steppingHazards;
    this.steppingHazards = true;
    try {
      const count = this.hazards.length;
      for (let i = 0; i < count; i += 1) {
        const h = this.hazards[i];
        if (!h || !h.alive || h.kind !== "oil") {
          continue;
        }
        if (pointToSegmentDistSq(h.x, h.y, x1, y1, x2, y2) <= (h.radius + 10) ** 2) {
          this.igniteOilInRadius(h.x, h.y, h.radius + 18, events);
        }
      }
    } finally {
      this.steppingHazards = prevStepping;
      if (!prevStepping) {
        this.compactHazards();
      }
    }
  }

  private electrifyWaterAt(x: number, y: number, radius: number, events: SimEvent[]): void {
    const stormSurge = this.hasSynergy("storm-surge");
    const mult = stormSurge ? 1.35 : 1.0;
    const prevStepping = this.steppingHazards;
    this.steppingHazards = true;
    try {
      const count = this.hazards.length;
      for (let i = 0; i < count; i += 1) {
        const h = this.hazards[i];
        if (!h || !h.alive || h.kind !== "water") {
          continue;
        }
        const dx = h.x - x;
        const dy = h.y - y;
        if (dx * dx + dy * dy <= (radius + h.radius) ** 2) {
          h.alive = false;
          this.pushHazard(
            {
              id: this.allocId(),
              kind: "electric-water",
              x: h.x,
              y: h.y,
              radius: Math.round(h.radius * mult),
              timerSec: 0,
              durationSec: 4.5,
              alive: true,
            },
            "Electrified Water",
          );
          events.push({ type: "goop-splash", kind: "electric", x: h.x, y: h.y });
        }
      }
    } finally {
      this.steppingHazards = prevStepping;
      if (!prevStepping) {
        this.compactHazards();
      }
    }
  }

  private electrifyWaterAlongSegment(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    events: SimEvent[],
  ): void {
    const prevStepping = this.steppingHazards;
    this.steppingHazards = true;
    try {
      const count = this.hazards.length;
      for (let i = 0; i < count; i += 1) {
        const h = this.hazards[i];
        if (!h || !h.alive || h.kind !== "water") {
          continue;
        }
        if (pointToSegmentDistSq(h.x, h.y, x1, y1, x2, y2) <= (h.radius + 10) ** 2) {
          this.electrifyWaterAt(h.x, h.y, h.radius + 14, events);
        }
      }
    } finally {
      this.steppingHazards = prevStepping;
      if (!prevStepping) {
        this.compactHazards();
      }
    }
  }

  private spawnLooseCasing(room: RoomData, x: number, y: number, value: number): void {
    const dropPos = this.findClearPickupPosition(room, x, y);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "casing",
      x: dropPos.x,
      y: dropPos.y,
      vx: (this.rng() - 0.5) * 55,
      vy: (this.rng() - 0.5) * 55,
      value,
      collected: false,
      magnetized: room.cleared,
      ageSec: 0,
    });
  }

  private spawnChestReward(
    room: RoomData,
    chest: {
      readonly x: number;
      readonly y: number;
      readonly rarity: ChestRarity;
      readonly rewardKind: "gun" | "passive" | "active";
    },
  ): void {
    const dropPos = this.findClearPickupPosition(room, chest.x, chest.y + 34);
    if (chest.rewardKind === "gun") {
      const owned = this.player.weapons.map((w) => w.gunId);
      const gunId = pickLootGun(chest.rarity, owned, this.rng, this.unlockedGuns);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "gun-drop",
        x: dropPos.x,
        y: dropPos.y,
        vx: 0,
        vy: 0,
        value: 1,
        gunId,
        label: GUNS[gunId].name,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
    } else if (chest.rewardKind === "active") {
      const activeId = pickLootActive(chest.rarity, this.getOwnedActiveItemIds(), this.rng);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "active-drop",
        x: dropPos.x,
        y: dropPos.y,
        vx: 0,
        vy: 0,
        value: 1,
        activeItemId: activeId,
        label: ACTIVE_ITEMS[activeId].name,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
    } else {
      const passiveId = pickLootPassive(chest.rarity, this.player.passives, this.rng);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "passive-drop",
        x: dropPos.x,
        y: dropPos.y,
        vx: 0,
        vy: 0,
        value: 1,
        passiveId,
        label: PASSIVES[passiveId].name,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
    }
  }

  private applyShopPurchase(item: ShopItemState, events: SimEvent[]): void {
    switch (item.kind) {
      case "key":
        this.player.keys += 1;
        this.showBanner("KEY ACQUIRED", "Unlocks Keep Chests", "#CBD5E1");
        break;
      case "heart":
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
        this.showBanner("FULL HEART", "Restored 1 Heart", "#E8332A");
        break;
      case "heart-half":
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 1);
        this.showBanner("HALF HEART", "Restored Half a Heart", "#E8332A");
        break;
      case "armor":
        this.player.armor += 1;
        this.showBanner("ARMOR ACQUIRED", "+1 Shield & Room Blank on Break", "#60A5FA");
        break;
      case "blank":
        this.player.blanks += 1;
        this.showBanner("BLANK ACQUIRED", "Press Y / Q to Clear Bullets", "#38BDF8");
        break;
      case "ammo": {
        const refilled = this.refillGreenAmmoBox();
        this.showBanner(
          "AMMO REFILLED",
          refilled ? `Refilled ${GUNS[refilled.gunId].name} (100%)` : "Restored Reserve Ammo",
          "#22C55E",
        );
        break;
      }
      case "gun":
        if (item.gunId) {
          this.grantWeapon(item.gunId, true, events);
        }
        break;
      case "passive":
        if (item.passiveId) {
          this.grantPassive(item.passiveId, events);
        }
        break;
      case "active":
        if (item.activeItemId) {
          this.grantActiveItem(item.activeItemId);
        }
        break;
    }
  }

  private getGunReserveCap(gunId: GunId): number {
    const ammoMult = this.hasPassive("disarming-personality") ? 1.1 : 1.0;
    return Math.round(GUNS[gunId].maxReserve * ammoMult);
  }

  private pickPrimaryAmmoTarget(): WeaponSlotState | null {
    const equipped = this.player.weapons[this.player.activeWeaponIndex];
    if (equipped) {
      const def = GUNS[equipped.gunId];
      if (!def.infiniteReserve && equipped.reserve < this.getGunReserveCap(equipped.gunId)) {
        return equipped;
      }
    }
    let bestSlot: WeaponSlotState | null = null;
    let lowestRatio = Number.POSITIVE_INFINITY;
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (def.infiniteReserve) {
        continue;
      }
      const cap = this.getGunReserveCap(slot.gunId);
      if (cap <= 0 || slot.reserve >= cap) {
        continue;
      }
      const ratio = slot.reserve / cap;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
        bestSlot = slot;
      }
    }
    return bestSlot;
  }

  private refillGreenAmmoBox(): WeaponSlotState | null {
    const target = this.pickPrimaryAmmoTarget();
    if (!target) {
      return null;
    }
    target.reserve = this.getGunReserveCap(target.gunId);
    return target;
  }

  private refillSpreadAmmoBox(): WeaponSlotState | null {
    const primary = this.pickPrimaryAmmoTarget();
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (def.infiniteReserve) {
        continue;
      }
      const cap = this.getGunReserveCap(slot.gunId);
      const fraction = slot === primary ? 0.5 : 0.2;
      slot.reserve = Math.min(cap, slot.reserve + Math.ceil(cap * fraction));
    }
    return primary;
  }

  private grantWeapon(
    gunId: GunId,
    equip: boolean,
    events?: SimEvent[],
    preservedClip?: number,
    preservedReserve?: number,
  ): void {
    const def = GUNS[gunId];
    const existingIdx = this.player.weapons.findIndex((w) => w.gunId === gunId);
    const ammoBonus = this.hasPassive("disarming-personality");
    const reserveCap = this.getGunReserveCap(gunId);
    if (existingIdx >= 0) {
      const slot = this.player.weapons[existingIdx];
      if (slot) {
        slot.clip =
          preservedClip !== undefined
            ? clampScalar(Math.round(preservedClip), 0, def.clipSize)
            : def.clipSize;
        if (!def.infiniteReserve) {
          slot.reserve =
            preservedReserve !== undefined
              ? clampScalar(Math.round(preservedReserve), 0, reserveCap)
              : reserveCap;
        }
      }
      if (equip && existingIdx !== this.player.activeWeaponIndex) {
        this.player.previousWeaponIndex = this.player.activeWeaponIndex;
        this.player.activeWeaponIndex = existingIdx;
      }
    } else {
      const newSlot = this.createWeaponSlot(gunId, ammoBonus);
      if (preservedClip !== undefined) {
        newSlot.clip = clampScalar(Math.round(preservedClip), 0, def.clipSize);
      }
      if (!def.infiniteReserve && preservedReserve !== undefined) {
        newSlot.reserve = clampScalar(Math.round(preservedReserve), 0, reserveCap);
      }
      this.player.weapons.push(newSlot);
      if (def.curseBonus) {
        this.player.curse += def.curseBonus;
      }
      if (equip) {
        this.player.previousWeaponIndex = this.player.activeWeaponIndex;
        this.player.activeWeaponIndex = this.player.weapons.length - 1;
      }
      this.gotGunThisFloor = true;
    }
    this.recordDiscovery("gun", gunId);
    this.player.isReloading = false;
    this.player.chargeSec = 0;
    this.player.emptyThrowChargeSec = 0;
    this.lastWeaponSwapSec = 1.8;
    this.lastWeaponSwapName = def.name;
    this.showBanner(
      def.name.toUpperCase(),
      def.subtitle,
      CHEST_RARITY_COLORS[def.tier],
      "gun",
      gunId,
    );
    this.evaluateSynergies(events);
  }

  private grantPassive(passiveId: PassiveId, events?: SimEvent[], bonusConsumed = false): void {
    const def = PASSIVES[passiveId];
    const alreadyHad = this.player.passives.includes(passiveId);
    if (!alreadyHad || passiveId === "master-round") {
      this.player.passives.push(passiveId);
      if (def.curseBonus) {
        this.player.curse += def.curseBonus;
      }
    }
    const oneTimeAlreadyConsumed =
      bonusConsumed || (passiveId !== "master-round" && this.consumedPassiveBonuses.has(passiveId));
    if (passiveId === "heart-holster" || passiveId === "master-round") {
      this.player.maxHalfHearts += 2;
      if (!oneTimeAlreadyConsumed) {
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
      }
    } else if (passiveId === "armor-vest") {
      if (!oneTimeAlreadyConsumed) {
        this.player.armor += 2;
      }
    } else if (passiveId === "dog-sense" && !this.companion) {
      this.companion = this.createCompanionIfEligible();
    }
    if (passiveId === "armor-vest" || passiveId === "heart-holster") {
      this.consumedPassiveBonuses.add(passiveId);
    }
    this.recordDiscovery("passive", passiveId);
    this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex, "passive", passiveId);
    this.evaluateSynergies(events);
  }

  private grantActiveItem(itemId: ActiveItemId, preservedCharge?: number): void {
    const p = this.player;
    const def = ACTIVE_ITEMS[itemId];
    const maxSlots = p.gungeoneerId === "pilot" ? 2 : 1;

    for (let i = p.activeItems.length - 1; i >= 0; i -= 1) {
      const cur = p.activeItems[i];
      if (cur?.consumed) {
        p.activeItems.splice(i, 1);
      }
    }
    if (p.activeItemIndex >= p.activeItems.length) {
      p.activeItemIndex = Math.max(0, p.activeItems.length - 1);
    }

    const existingIdx = p.activeItems.findIndex((s) => s.itemId === itemId);
    if (existingIdx >= 0) {
      const existing = p.activeItems[existingIdx];
      if (existing) {
        existing.chargeCurrent =
          preservedCharge !== undefined
            ? clampScalar(preservedCharge, 0, existing.chargeMax)
            : existing.chargeMax;
        existing.consumed = false;
      }
      p.activeItemIndex = existingIdx;
      this.recordDiscovery("active", itemId);
      this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex, "active", itemId);
      return;
    }

    const newSlot = this.createActiveItemSlot(itemId);
    if (preservedCharge !== undefined) {
      newSlot.chargeCurrent = clampScalar(preservedCharge, 0, newSlot.chargeMax);
    }
    if (p.activeItems.length < maxSlots) {
      p.activeItems.push(newSlot);
      p.activeItemIndex = p.activeItems.length - 1;
    } else {
      const replaced = p.activeItems[p.activeItemIndex];
      if (replaced && !replaced.consumed) {
        const replacedDef = ACTIVE_ITEMS[replaced.itemId];
        if (replacedDef.curseBonus) {
          p.curse = Math.max(0, p.curse - replacedDef.curseBonus);
        }
        const room = this.getCurrentRoom();
        const dropPos = this.findClearPickupPosition(room, p.x, p.y + 24);
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "active-drop",
          x: dropPos.x,
          y: dropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          activeItemId: replaced.itemId,
          activeCharge: replaced.chargeCurrent,
          label: replacedDef.name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }
      p.activeItems[p.activeItemIndex] = newSlot;
    }
    if (def.curseBonus) {
      p.curse += def.curseBonus;
    }
    this.recordDiscovery("active", itemId);
    this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex, "active", itemId);
  }

  private evaluateSynergies(events?: SimEvent[]): void {
    const p = this.player;
    for (const syn of SYNERGIES) {
      if (p.activeSynergies.includes(syn.id)) {
        continue;
      }
      if (syn.requiredGun !== undefined) {
        const hasGun = p.weapons.some((w) => w.gunId === syn.requiredGun);
        if (!hasGun) {
          continue;
        }
      }
      let hasAllPassives = true;
      for (const reqPassive of syn.requiredPassives) {
        if (!p.passives.includes(reqPassive)) {
          hasAllPassives = false;
          break;
        }
      }
      if (!hasAllPassives) {
        continue;
      }
      p.activeSynergies.push(syn.id);
      this.showBanner(
        `SYNERGY: ${syn.name.toUpperCase()}`,
        syn.subtitle,
        "#38BDF8",
        "synergy",
        syn.id,
      );
      const ev: SimEvent = { type: "synergy-unlock", synergyId: syn.id, name: syn.name };
      const popEv: SimEvent = {
        type: "world-popup",
        text: `SYNERGY: ${syn.name.toUpperCase()}!`,
        x: p.x,
        y: p.y - 34,
        colorHex: "#38BDF8",
      };
      if (events) {
        events.push(ev, popEv);
      } else {
        this.pendingEvents.push(ev, popEv);
      }
    }
  }

  private reevaluateSynergiesAfterDrop(): void {
    const p = this.player;
    for (let i = p.activeSynergies.length - 1; i >= 0; i -= 1) {
      const synId = p.activeSynergies[i];
      const def = SYNERGIES.find((s) => s.id === synId);
      if (!def) {
        p.activeSynergies.splice(i, 1);
        continue;
      }
      const hasGun =
        def.requiredGun === undefined || p.weapons.some((w) => w.gunId === def.requiredGun);
      const hasPassives = def.requiredPassives.every((pid) => p.passives.includes(pid));
      if (!hasGun || !hasPassives) {
        p.activeSynergies.splice(i, 1);
      }
    }
  }

  private triggerBlankPulse(
    x: number,
    y: number,
    radius: number,
    stunEnemies: boolean,
    events: SimEvent[],
  ): void {
    this.clearEnemyBulletsInRadius(x, y, radius);
    const rSq = radius * radius;
    for (const hazard of this.hazards) {
      if (hazard.kind === "fire" || hazard.kind === "missile-target") {
        const dx = hazard.x - x;
        const dy = hazard.y - y;
        if (dx * dx + dy * dy <= rSq) {
          hazard.alive = false;
        }
      }
    }
    if (!this.steppingHazards) {
      this.compactHazards();
    }

    const room = this.getCurrentRoom();
    if (stunEnemies) {
      for (const enemy of this.enemies) {
        if (!enemy.alive) {
          continue;
        }
        const dx = enemy.x - x;
        const dy = enemy.y - y;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius) {
          enemy.stunSec = Math.max(enemy.stunSec, BLANK_STUN_SEC);
          enemy.telegraphSec = 0;
          enemy.telegraphDurationSec = 0;
          enemy.sniperSightActive = false;
          if (dist > 0.1) {
            const knock = enemy.isBoss ? 14 : 38;
            this.moveEntityWithObstacles(
              enemy,
              enemy.radius,
              (dx / dist) * knock,
              (dy / dist) * knock,
              room,
              !isEnemyFlying(enemy.kind),
            );
          }
        }
      }
    }

    // Blank shockwave opens Secret Walls into enterable Secret Rooms!
    if (room.secretWall && !room.secretWall.opened && radius >= 200) {
      const dx = room.secretWall.x - x;
      const dy = room.secretWall.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.openSecretWall(room, events);
      }
    }

    this.blankWaves.push({
      x,
      y,
      radius: 24,
      maxRadius: radius,
      ageSec: 0,
      durationSec: BLANK_DURATION_SEC,
    });
    this.hitstopSec = Math.max(this.hitstopSec, 0.04);
    this.screenShake = Math.max(this.screenShake, 9);
    events.push({ type: "blank-blast", x, y });
  }

  private crackSecretWall(
    wall: NonNullable<RoomData["secretWall"]>,
    damage: number,
    events: SimEvent[],
  ): void {
    wall.hp = Math.max(0, wall.hp - damage);
    if (!wall.revealed) {
      wall.revealed = true;
      this.roomRevision += 1;
      events.push({
        type: "world-popup",
        text: "CRACKED WALL! (USE BLANK)",
        x: wall.x,
        y: wall.y,
        colorHex: "#FDE047",
      });
    }
  }

  private openSecretWall(room: RoomData, events: SimEvent[]): void {
    const wall = room.secretWall;
    if (!wall || wall.opened) {
      return;
    }
    wall.hp = 0;
    wall.revealed = true;
    wall.opened = true;
    this.roomRevision += 1;

    const normal = getDirectionNormal(wall.dir);
    this.pushRoomDecal(room, "scorch", wall.x - normal.nx * 18, wall.y - normal.ny * 18, 1.2);
    events.push({ type: "secret-open", x: wall.x, y: wall.y });

    if (room.secretTargetRoomId !== undefined) {
      events.push({
        type: "world-popup",
        text: "SECRET ROOM OPENED!",
        x: wall.x - normal.nx * 36,
        y: wall.y - normal.ny * 36,
        colorHex: "#FACC15",
      });
      return;
    }

    // Fallback stash when opened in a room without an attached Secret Room
    const inX = wall.x - normal.nx * 54;
    const inY = wall.y - normal.ny * 54;
    const stashCenter = this.findClearPickupPosition(room, inX, inY);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "armor",
      x: stashCenter.x - 22,
      y: stashCenter.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "blank",
      x: stashCenter.x + 22,
      y: stashCenter.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "casing",
      x: stashCenter.x,
      y: stashCenter.y + 18,
      vx: 0,
      vy: 0,
      value: 15,
      collected: false,
      magnetized: room.cleared,
      ageSec: 0,
    });
    const activeId = pickLootActive(
      pickChestRarity(this.floor.chamber, this.rng),
      this.getOwnedActiveItemIds(),
      this.rng,
    );
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "active-drop",
      x: stashCenter.x,
      y: stashCenter.y - 18,
      vx: 0,
      vy: 0,
      value: 1,
      activeItemId: activeId,
      label: ACTIVE_ITEMS[activeId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    events.push({
      type: "world-popup",
      text: "SECRET STASH FOUND!",
      x: stashCenter.x,
      y: stashCenter.y - 30,
      colorHex: "#FACC15",
    });
  }

  private clearEnemyBulletsInRadius(x: number, y: number, radius: number): void {
    const rSq = radius * radius;
    for (const proj of this.projectiles) {
      if (proj.owner !== "enemy" || !proj.alive) {
        continue;
      }
      const dx = proj.x - x;
      const dy = proj.y - y;
      if (dx * dx + dy * dy <= rSq) {
        proj.alive = false;
      }
    }
    if (!this.steppingProjectiles) {
      this.compactProjectiles();
    }
  }

  private isDoorTriggered(
    room: RoomData,
    dir: Direction,
    px: number,
    py: number,
    cx: number,
    cy: number,
  ): boolean {
    if (dir === "north") {
      return (
        Math.abs(px - cx) <= DOOR_TRIGGER_HALF_WIDTH && py <= WALL_MARGIN_TOP + DOOR_TRIGGER_DEPTH
      );
    }
    if (dir === "south") {
      return (
        Math.abs(px - cx) <= DOOR_TRIGGER_HALF_WIDTH &&
        py >= room.height - WALL_MARGIN_BOTTOM - DOOR_TRIGGER_DEPTH
      );
    }
    if (dir === "west") {
      return (
        Math.abs(py - cy) <= DOOR_TRIGGER_HALF_WIDTH && px <= WALL_MARGIN_X + DOOR_TRIGGER_DEPTH
      );
    }
    return (
      Math.abs(py - cy) <= DOOR_TRIGGER_HALF_WIDTH &&
      px >= room.width - WALL_MARGIN_X - DOOR_TRIGGER_DEPTH
    );
  }

  private stepDoorTransitions(events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (room.locked || this.doorCooldownSec > 0) {
      return;
    }
    const p = this.player;
    const cx = room.width * 0.5;
    const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;

    for (const door of room.doors) {
      if (this.isDoorTriggered(room, door.dir, p.x, p.y, cx, cy)) {
        this.enterRoom(door.targetRoomId, oppositeDirection(door.dir), events);
        return;
      }
    }

    // Enterable Secret Room doorway once blasted open!
    if (room.secretWall && room.secretWall.opened && room.secretTargetRoomId !== undefined) {
      if (this.isDoorTriggered(room, room.secretWall.dir, p.x, p.y, cx, cy)) {
        this.enterRoom(room.secretTargetRoomId, oppositeDirection(room.secretWall.dir), events);
      }
    }
  }

  private enterRoom(targetRoomId: number, enteredDoorDir: Direction, events: SimEvent[]): void {
    const target = this.floor.rooms[targetRoomId];
    if (!target) {
      return;
    }
    this.settleInFlightThrownGuns(this.getCurrentRoom());
    this.currentRoomId = target.id;
    target.visited = true;
    this.clearRoomTransients();
    this.flowField.invalidate();

    const spawn = getRoomSpawnAfterDoor(target, enteredDoorDir);
    this.player.x = spawn.x;
    this.player.y = spawn.y;
    this.player.safeX = spawn.x;
    this.player.safeY = spawn.y;
    this.player.isRolling = false;
    this.player.tableSliding = false;
    this.player.chaffStealReady = false;
    this.doorCooldownSec = DOOR_TRANSITION_COOLDOWN_SEC;
    this.repositionCompanionNearPlayer(target);
    this.roomRevision += 1;

    if (target.kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
      events.push({ type: "room-lock" });
      this.roomRevision += 1;
    } else if (target.kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      this.spawnChamberBoss(target);
      const intro = this.getChamberBossIntro();
      this.bossIntroKind = intro.kind;
      this.bossIntroEncounter = intro.encounter;
      this.bossIntroTitle = intro.title;
      this.bossIntroSubtitle = intro.subtitle;
      this.bossIntroQuote = intro.quote;
      this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
      this.phase = "boss-intro";
      events.push({ type: "room-lock" });
      events.push({
        type: "boss-intro",
        title: intro.title,
        subtitle: intro.subtitle,
        quote: intro.quote,
        bossEncounter: intro.encounter,
      });
      this.roomRevision += 1;
    } else {
      this.onEnterNonCombatRoomHooks(target, events);
    }
  }

  private onEnterNonCombatRoomHooks(room: RoomData, events: SimEvent[]): void {
    if (room.kind === "shop") {
      if (!this.belloShopClosed) {
        this.belloSpeechText = "We aim to please!";
        this.belloSpeechTimerSec = 2.6;
        events.push({ type: "bello-speak", text: this.belloSpeechText, angry: false });
      } else {
        this.belloRetaliationTimerSec = 0.7;
      }
    }
    if (room.kind === "npc" && room.npcs.length > 0) {
      const npc = room.npcs[0];
      if (npc) {
        npc.speechText = NPCS[npc.kind].greeting;
        npc.speechTimerSec = 3.2;
      }
    }
    if (this.companion) {
      const hasHiddenMimic = room.chests.some(
        (c) => !c.opened && !c.broken && c.isMimic && !c.mimicRevealed,
      );
      if (hasHiddenMimic) {
        this.companion.barkTimerSec = 1.6;
        events.push({
          type: "world-popup",
          text: "GRRR! (CHEST MIMIC!)",
          x: this.companion.x,
          y: this.companion.y - 20,
          colorHex: "#EF4444",
        });
      } else if (room.secretWall && !room.secretWall.opened) {
        this.companion.barkTimerSec = 1.4;
        events.push({
          type: "world-popup",
          text: "WOOF! (SECRET WALL?)",
          x: this.companion.x,
          y: this.companion.y - 20,
          colorHex: "#FDE047",
        });
      }
    }
  }

  private getChamberBossIntro(override?: BossKind | BossEncounterId): {
    readonly encounter: BossEncounterId;
    readonly kind: BossKind;
    readonly title: string;
    readonly subtitle: string;
    readonly quote: string;
  } {
    let encounterId: BossEncounterId = this.floor.bossEncounter;
    let kindOverride: BossKind | null = null;
    if (override !== undefined) {
      if (isBossEncounterId(override)) {
        encounterId = override;
      } else {
        encounterId = BOSSES[override].encounterId;
        kindOverride = override;
      }
    }
    const enc = BOSS_ENCOUNTERS[encounterId];
    const primaryKind = kindOverride ?? enc.bosses[0] ?? "bullet-king";
    return {
      encounter: enc.id,
      kind: primaryKind,
      title: enc.title,
      subtitle: enc.subtitle,
      quote: enc.quote,
    };
  }

  private spawnCombatEnemies(room: RoomData): void {
    room.locked = true;
    room.enemiesSpawned = true;
    room.waveIndex = 1;
    room.waveCount = Math.max(2, room.waveCount);
    const wave1Count = Math.min(6, 2 + this.floor.chamber);
    this.queueCombatWaveSigils(room, wave1Count);
  }

  private queueCombatWaveSigils(room: RoomData, count: number): void {
    const pool = CHAMBER_ENEMY_POOLS[this.floor.chamber];
    for (let i = 0; i < count; i += 1) {
      const kind = pool[Math.floor(this.rng() * pool.length)] ?? "bullet-kin";
      const def = ENEMIES[kind];
      const pos = this.findSafeEnemySpawn(room, def.radius);
      this.pushSummonSigil(kind, pos.x, pos.y);
    }
  }

  private shouldSpawnJammed(): boolean {
    if (this.player.curse <= 0) {
      return false;
    }
    const chance = Math.min(0.45, this.player.curse * 0.05);
    return this.rng() < chance;
  }

  private stepSummonSigils(dt: number): void {
    if (this.summonSigils.length === 0) {
      return;
    }
    for (const sigil of this.summonSigils) {
      if (!sigil.alive) {
        continue;
      }
      sigil.timerSec += dt;
      if (sigil.timerSec >= sigil.durationSec) {
        sigil.alive = false;
        this.pushEnemy(
          this.createEnemyEntity(sigil.kind, false, sigil.x, sigil.y, {
            jammed: this.shouldSpawnJammed(),
          }),
        );
      }
    }
    this.compactSummonSigils();
  }

  private stepCombatWaves(): void {
    const room = this.getCurrentRoom();
    if (
      room.kind !== "combat" ||
      !room.locked ||
      !room.enemiesSpawned ||
      room.waveIndex >= room.waveCount ||
      this.summonSigils.length > 0
    ) {
      return;
    }
    let aliveCount = 0;
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        aliveCount += 1;
      }
    }
    if (aliveCount <= 1) {
      room.waveIndex += 1;
      const wave2Count = Math.min(6, 2 + this.floor.chamber);
      this.queueCombatWaveSigils(room, wave2Count);
    }
  }

  private syncAiContext(room: RoomData, dt: number, events: SimEvent[]): void {
    this.currentStepEvents = events;
    this.aiContext.room = room;
    this.aiContext.player = this.player;
    this.aiContext.enemies = this.enemies;
    this.aiContext.projectiles = this.projectiles;
    this.aiContext.chamber = this.floor.chamber;
    this.aiContext.dtSec = dt;
    this.aiContext.rng = this.rng;
  }

  private spawnChamberBoss(room: RoomData, encounterOverride?: BossEncounterId): void {
    const encounter = encounterOverride ?? this.floor.bossEncounter;
    this.syncAiContext(room, 0, this.pendingEvents);
    spawnBossEncounter(encounter, this.floor.chamber, room, this.aiContext);
  }

  private findSafeEnemySpawn(
    room: RoomData,
    radius: number,
  ): { readonly x: number; readonly y: number } {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const x = WALL_MARGIN_X + 56 + this.rng() * (room.width - (WALL_MARGIN_X + 56) * 2);
      const y =
        WALL_MARGIN_TOP +
        48 +
        this.rng() * (room.height - WALL_MARGIN_TOP - WALL_MARGIN_BOTTOM - 96);
      if (Math.hypot(x - this.player.x, y - this.player.y) < 170) {
        continue;
      }
      if (!isCircleClearOfRoomObstacles(room, x, y, radius + 8)) {
        continue;
      }
      let hitsTable = false;
      for (const table of room.tables) {
        if (!table.broken && circleIntersectsBox(x, y, radius + 6, table.box)) {
          hitsTable = true;
          break;
        }
      }
      if (!hitsTable) {
        return { x, y };
      }
    }
    return clampToRoomInterior(room, room.width * 0.5, room.height * 0.5, radius);
  }

  private createEnemyEntity(
    kind: EnemyKind | BossKind,
    isBoss: boolean,
    x: number,
    y: number,
    opts?: { readonly hostile?: boolean; readonly jammed?: boolean },
  ): EnemyState {
    const jammed = opts?.jammed === true;
    const hostile = opts?.hostile !== false;
    if (isBoss) {
      const def = BOSSES[kind as BossKind];
      const maxHp = jammed ? Math.round(def.maxHp * 1.45) : def.maxHp;
      return {
        id: this.allocId(),
        kind,
        isBoss: true,
        x,
        y,
        vx: 0,
        vy: 0,
        radius: def.radius,
        hp: maxHp,
        maxHp,
        facingX: -1,
        aimAngle: Math.PI,
        stateTimer: 0,
        attackCooldown: 0.75,
        attackIndex: 0,
        telegraphSec: 0,
        telegraphDurationSec: 0,
        chargeDirX: 0,
        chargeDirY: 0,
        dodgeRollSec: 0,
        dodgeDirX: 0,
        dodgeDirY: 0,
        burnSec: 0,
        poisonSec: 0,
        hostile,
        hitFlashSec: 0,
        stunSec: 0,
        enraged: false,
        alive: true,
        animTime: 0,
        jammed,
        chillSec: 0,
        airborneSec: 0,
        airborneDurationSec: 0,
        leapStartX: x,
        leapStartY: y,
        leapTargetX: x,
        leapTargetY: y,
        shellClosed: false,
        skullReviveSec: 0,
        phase: 1,
        darknessSec: 0,
        petrifyFlashSec: 0,
        sniperSightX: x,
        sniperSightY: y,
        sniperSightActive: false,
        heartExposedSec: 0,
      };
    }
    const def = ENEMIES[kind as EnemyKind];
    const hpScale = 1 + (this.floor.chamber - 1) * 0.14;
    const maxHp = Math.round(def.maxHp * hpScale * (jammed ? 2.5 : 1.0));
    return {
      id: this.allocId(),
      kind,
      isBoss: false,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: def.radius,
      hp: maxHp,
      maxHp,
      facingX: -1,
      aimAngle: Math.PI,
      stateTimer: this.rng() * 2,
      attackCooldown: 0.5 + this.rng() * def.attackCooldown * 0.55,
      attackIndex: 0,
      telegraphSec: 0,
      telegraphDurationSec: 0,
      chargeDirX: 0,
      chargeDirY: 0,
      dodgeRollSec: 0,
      dodgeDirX: 0,
      dodgeDirY: 0,
      burnSec: 0,
      poisonSec: 0,
      hostile,
      hitFlashSec: 0,
      stunSec: 0,
      enraged: false,
      alive: true,
      animTime: this.rng() * 1.5,
      jammed,
      chillSec: 0,
      airborneSec: 0,
      airborneDurationSec: 0,
      leapStartX: x,
      leapStartY: y,
      leapTargetX: x,
      leapTargetY: y,
      shellClosed: kind === "lead-maiden",
      skullReviveSec: 0,
      phase: 1,
      darknessSec: 0,
      petrifyFlashSec: 0,
      sniperSightX: x,
      sniperSightY: y,
      sniperSightActive: false,
      heartExposedSec: 0,
    };
  }

  private stepCompanion(dt: number): void {
    const dog = this.companion;
    if (!dog) {
      return;
    }
    const p = this.player;
    const room = this.getCurrentRoom();
    dog.barkTimerSec = Math.max(0, dog.barkTimerSec - dt);
    if (dog.barkTimerSec <= 0) {
      dog.digging = false;
    }
    const targetX = p.x - p.facingX * 30;
    const targetY = p.y + 14;
    const dx = targetX - dog.x;
    const dy = targetY - dog.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 14 && !dog.digging) {
      const speed = Math.min(220, dist * 4.5);
      dog.x += (dx / dist) * speed * dt;
      dog.y += (dy / dist) * speed * dt;
      dog.facingX = dx < -1 ? -1 : dx > 1 ? 1 : dog.facingX;
      dog.animTime += dt;
      clampPosToRoomInPlace(dog, room, 10);
    }
  }

  private stepEnemies(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;
    const enemyCount = this.enemies.length;
    if (enemyCount === 0) {
      return;
    }

    this.flowField.rebuild(room, p.x, p.y);
    this.syncAiContext(room, dt, events);

    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      enemy.animTime += dt;
      enemy.hitFlashSec = Math.max(0, enemy.hitFlashSec - dt);
      enemy.chillSec = Math.max(0, enemy.chillSec - dt);

      // Burn & Poison DoT ticks (routed through damageEnemy for invuln/shell/DPS-cap/Bone Trooper safety)
      if (enemy.burnSec > 0) {
        enemy.burnSec = Math.max(0, enemy.burnSec - dt);
        if (!this.damageEnemy(enemy, ENEMY_BURN_DPS * dt, 0, 0, events, 0, true)) {
          continue;
        }
      }
      if (enemy.poisonSec > 0) {
        enemy.poisonSec = Math.max(0, enemy.poisonSec - dt);
        if (!this.damageEnemy(enemy, ENEMY_POISON_DPS * dt, 0, 0, events, 0, true)) {
          continue;
        }
      }

      if (enemy.stunSec > 0) {
        enemy.stunSec = Math.max(0, enemy.stunSec - dt);
        continue;
      }

      const dx = p.x - enemy.x;
      const dy = p.y - enemy.y;
      const aimLocked = enemy.telegraphSec > 0 && enemy.telegraphSec <= TELEGRAPH_AIM_LOCK_SEC;
      if (!aimLocked) {
        enemy.aimAngle = Math.atan2(dy, dx);
        enemy.facingX = dx < 0 ? -1 : 1;
      }
      enemy.stateTimer += dt;

      if (enemy.isBoss) {
        stepBossEnemy(enemy, this.aiContext);
      } else {
        stepRegularEnemy(enemy, i, this.aiContext);
      }

      if (!this.isPlaying()) {
        return;
      }

      if (!this.isEnemyAlive(enemy)) {
        // Handle Fuse Runner self-destruct corpse & kill accounting cleanly
        if (enemy.kind === "pinhead") {
          this.kills += 1;
          this.pushRoomCorpse(room, enemy, -enemy.facingX, 0);
        }
        continue;
      }

      // Contact damage check (honors dealsContactDamage: excludes passive Royal Herald, Bumper Shell, airborne bosses, skull)
      if (
        dealsContactDamage(enemy) &&
        !this.isPlayerAirborne() &&
        p.leadSkinSec <= 0 &&
        p.pitFallSec <= 0
      ) {
        const contactDx = p.x - enemy.x;
        const contactDy = p.y - enemy.y;
        const contactR = enemy.radius + PLAYER_RADIUS - 2;
        if (contactDx * contactDx + contactDy * contactDy < contactR * contactR) {
          const killerName = enemy.isBoss
            ? BOSSES[enemy.kind as BossKind].name
            : ENEMIES[enemy.kind as EnemyKind].name;
          this.damagePlayer(killerName, events, PLAYER_HIT_INVULN_SEC, enemy.jammed);
          if (this.phase !== "playing") {
            return;
          }
        }
      }
    }
  }

  private spawnEnemyBullet(
    x: number,
    y: number,
    angle: number,
    speed: number,
    radius: number,
    visual: EnemyBulletVisual,
    opts?: EnemyBulletOptions,
  ): void {
    const isJammed = opts?.jammed === true || visual === "enemy-jammed";
    this.pushProjectile({
      id: this.allocId(),
      owner: "enemy",
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      damage: isJammed ? 2 : 1,
      knockback: 0,
      visual: isJammed ? "enemy-jammed" : visual,
      pierceLeft: 0,
      bouncesLeft: opts?.bouncesLeft ?? 0,
      homingStrength: opts?.homingStrength ?? 0,
      explosiveRadius: opts?.explosiveRadius ?? 0,
      splitOnImpact: false,
      ...(opts?.splitIntoEnemyRing !== undefined
        ? { splitIntoEnemyRing: opts.splitIntoEnemyRing }
        : {}),
      ...(isJammed ? { jammed: true } : {}),
      ...(opts?.pauseRedirectSec !== undefined ? { pauseRedirectSec: opts.pauseRedirectSec } : {}),
      ...(opts?.curveRadPerSec !== undefined ? { curveRadPerSec: opts.curveRadPerSec } : {}),
      ageSec: 0,
      maxAgeSec: opts?.maxAgeSec ?? 4.5,
      alive: true,
    });
  }

  private spawnEnemySpread(
    x: number,
    y: number,
    centerAngle: number,
    count: number,
    arcRad: number,
    speed: number,
    radius: number,
    visual: EnemyBulletVisual,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const t = count > 1 ? i / (count - 1) - 0.5 : 0;
      this.spawnEnemyBullet(x, y, centerAngle + t * arcRad, speed, radius, visual);
    }
  }

  private spawnEnemyRing(
    x: number,
    y: number,
    count: number,
    offsetRad: number,
    speed: number,
    radius: number,
    visual: EnemyBulletVisual,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const a = offsetRad + (i / count) * Math.PI * 2;
      this.spawnEnemyBullet(x, y, a, speed, radius, visual);
    }
  }

  private stepProjectiles(dt: number, enemyDt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;
    const playerAirborne = this.isPlayerAirborne();
    const projCount = this.projectiles.length;

    this.steppingProjectiles = true;
    try {
      for (let i = 0; i < projCount; i += 1) {
        const proj = this.projectiles[i];
        if (!proj || !proj.alive) {
          continue;
        }
        const projDt = proj.owner === "enemy" ? enemyDt : dt;

        proj.ageSec += projDt;
        if (proj.ageSec >= proj.maxAgeSec) {
          if (proj.thrownGunId !== undefined) {
            this.landThrownGunPickup(room, proj.thrownGunId, proj.x, proj.y);
          } else if (proj.splitIntoEnemyRing) {
            this.spawnEnemyRing(proj.x, proj.y, 10, 0, 210, 6, "enemy-red");
          } else if (proj.owner === "enemy" && proj.explosiveRadius > 0) {
            this.triggerEnemyExplosion(
              proj.x,
              proj.y,
              proj.explosiveRadius,
              true,
              "Boss Rocket",
              events,
            );
          }
          proj.alive = false;
          continue;
        }

        // Iron Maiden wall-pause then re-aim at player
        if (proj.pauseRedirectSec !== undefined && proj.pauseRedirectSec > 0) {
          const pausedLeft = this.projectileRedirectTimers.get(proj.id);
          if (pausedLeft !== undefined && pausedLeft > 0) {
            const nextLeft = pausedLeft - projDt;
            if (nextLeft <= 0) {
              this.projectileRedirectTimers.set(proj.id, -1);
              const aim = Math.atan2(p.y - proj.y, p.x - proj.x);
              proj.vx = Math.cos(aim) * 245;
              proj.vy = Math.sin(aim) * 245;
            } else {
              this.projectileRedirectTimers.set(proj.id, nextLeft);
              continue;
            }
          }
        }

        // Curving trajectory (Iron Wyrm sinusoidal flame waves)
        if (proj.curveRadPerSec !== undefined && proj.curveRadPerSec !== 0) {
          const rot = proj.curveRadPerSec * projDt;
          const c = Math.cos(rot);
          const s = Math.sin(rot);
          const nvx = proj.vx * c - proj.vy * s;
          const nvy = proj.vx * s + proj.vy * c;
          proj.vx = nvx;
          proj.vy = nvy;
        }

        // Homing steering (Player homing guns & Oculus enemy rockets)
        if (proj.homingStrength > 0) {
          if (proj.owner === "player") {
            this.applyHoming(proj, projDt);
          } else {
            this.applyEnemyHoming(proj, projDt);
          }
        }

        const prevX = proj.x;
        const prevY = proj.y;
        proj.x += proj.vx * projDt;
        proj.y += proj.vy * projDt;

        // Electric player projectiles electrify Water Pool puddles they cross!
        if (proj.owner === "player" && proj.electrifies === true) {
          this.electrifyWaterAt(proj.x, proj.y, proj.radius + 8, events);
        }

        // Wall collision (bounce, Iron Maiden pause-redirect, finite-ammo secret wall crack)
        const hitLeft = proj.x - proj.radius < WALL_MARGIN_X;
        const hitRight = proj.x + proj.radius > room.width - WALL_MARGIN_X;
        const hitTop = proj.y - proj.radius < WALL_MARGIN_TOP;
        const hitBottom = proj.y + proj.radius > room.height - WALL_MARGIN_BOTTOM;
        if (hitLeft || hitRight || hitTop || hitBottom) {
          // Only FINITE-AMMO gunfire cracks secret walls (infinite starters never crack it!)
          if (
            proj.owner === "player" &&
            this.finiteAmmoProjectileIds.has(proj.id) &&
            room.secretWall &&
            !room.secretWall.opened
          ) {
            const wall = room.secretWall;
            const dWall = Math.hypot(proj.x - wall.x, proj.y - wall.y);
            if (dWall <= 54) {
              this.crackSecretWall(wall, proj.damage, events);
            }
          }

          if (
            proj.owner === "enemy" &&
            proj.pauseRedirectSec !== undefined &&
            proj.pauseRedirectSec > 0 &&
            !this.projectileRedirectTimers.has(proj.id)
          ) {
            proj.x = clampScalar(
              proj.x,
              WALL_MARGIN_X + proj.radius,
              room.width - WALL_MARGIN_X - proj.radius,
            );
            proj.y = clampScalar(
              proj.y,
              WALL_MARGIN_TOP + proj.radius,
              room.height - WALL_MARGIN_BOTTOM - proj.radius,
            );
            proj.vx = 0;
            proj.vy = 0;
            this.projectileRedirectTimers.set(proj.id, proj.pauseRedirectSec);
            continue;
          }

          if (proj.bouncesLeft > 0) {
            proj.bouncesLeft -= 1;
            if (hitLeft) {
              proj.vx = Math.abs(proj.vx);
              proj.x = WALL_MARGIN_X + proj.radius;
            } else if (hitRight) {
              proj.vx = -Math.abs(proj.vx);
              proj.x = room.width - WALL_MARGIN_X - proj.radius;
            }
            if (hitTop) {
              proj.vy = Math.abs(proj.vy);
              proj.y = WALL_MARGIN_TOP + proj.radius;
            } else if (hitBottom) {
              proj.vy = -Math.abs(proj.vy);
              proj.y = room.height - WALL_MARGIN_BOTTOM - proj.radius;
            }
            events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
          } else {
            this.onProjectileSurfaceImpact(proj, room, events);
            continue;
          }
        }

        // Non-rectangular voidBoxes collision
        let hitVoid = false;
        for (let vi = 0; vi < room.voidBoxes.length; vi += 1) {
          const box = room.voidBoxes[vi];
          if (box && circleIntersectsBox(proj.x, proj.y, proj.radius, box)) {
            hitVoid = true;
            if (proj.bouncesLeft > 0) {
              proj.bouncesLeft -= 1;
              const prevInX = prevX >= box.x && prevX <= box.x + box.w;
              if (prevInX) {
                proj.vy = -proj.vy;
              } else {
                proj.vx = -proj.vx;
              }
              proj.x = prevX;
              proj.y = prevY;
              hitVoid = false;
              events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
            }
            break;
          }
        }
        if (hitVoid) {
          this.onProjectileSurfaceImpact(proj, room, events);
          continue;
        }

        // Pillar collision (tracks bullet-chipped room.pillarDamage[pi] & emits pillar-chip sparks!)
        let hitPillar = false;
        for (let pi = 0; pi < room.pillarBoxes.length; pi += 1) {
          const box = room.pillarBoxes[pi];
          if (box && circleIntersectsBox(proj.x, proj.y, proj.radius, box)) {
            hitPillar = true;
            const prevChip = room.pillarDamage[pi] ?? 0;
            if (prevChip < 3) {
              room.pillarDamage[pi] = prevChip + 1;
              this.roomRevision += 1;
            }
            events.push({ type: "pillar-chip", x: proj.x, y: proj.y });
            if (proj.bouncesLeft > 0) {
              proj.bouncesLeft -= 1;
              const prevInX = prevX >= box.x && prevX <= box.x + box.w;
              if (prevInX) {
                proj.vy = -proj.vy;
              } else {
                proj.vx = -proj.vx;
              }
              proj.x = prevX;
              proj.y = prevY;
              hitPillar = false;
              events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
            }
            break;
          }
        }
        if (hitPillar) {
          this.onProjectileSurfaceImpact(proj, room, events);
          continue;
        }

        if (proj.owner === "enemy") {
          let blockedByTable = false;
          for (const table of room.tables) {
            if (table.flipped && !table.broken) {
              if (circleIntersectsBox(proj.x, proj.y, proj.radius, table.box)) {
                const { nx, ny } = getDirectionNormal(table.flipDir);
                const dot = proj.vx * nx + proj.vy * ny;
                if (dot <= 0.001) {
                  table.hp -= TABLE_BULLET_DAMAGE;
                  proj.alive = false;
                  blockedByTable = true;
                  if (table.hp <= 0) {
                    this.breakTable(table, room, events);
                  }
                  break;
                }
              }
            }
          }
          if (blockedByTable) {
            continue;
          }

          // Player hit check (Ironhide reflects enemy bullets back!)
          if (!playerAirborne && p.pitFallSec <= 0) {
            const hitDist = proj.radius + PLAYER_RADIUS - 3;
            const dx = proj.x - p.x;
            const dy = proj.y - p.y;
            if (dx * dx + dy * dy <= hitDist * hitDist) {
              if (p.leadSkinSec > 0) {
                proj.alive = false;
                this.pushProjectile({
                  id: this.allocId(),
                  owner: "player",
                  x: proj.x,
                  y: proj.y,
                  vx: -proj.vx * 1.4,
                  vy: -proj.vy * 1.4,
                  originX: p.x,
                  originY: p.y,
                  radius: proj.radius,
                  damage: 14,
                  knockback: 90,
                  visual: "player-cyan",
                  pierceLeft: 0,
                  bouncesLeft: 1,
                  homingStrength: 0,
                  explosiveRadius: 0,
                  splitOnImpact: false,
                  ageSec: 0,
                  maxAgeSec: 2.0,
                  alive: true,
                });
                events.push({
                  type: "active-result",
                  itemId: "potion-of-lead-skin",
                  result: "reflect",
                  x: proj.x,
                  y: proj.y,
                });
                events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
                continue;
              }
              proj.alive = false;
              if (proj.explosiveRadius > 0) {
                this.triggerEnemyExplosion(
                  proj.x,
                  proj.y,
                  proj.explosiveRadius,
                  false,
                  "Boss Rocket",
                  events,
                );
              }
              this.damagePlayer(
                proj.jammed ? "Hexed Crossfire" : "Shellkin Crossfire",
                events,
                PLAYER_HIT_INVULN_SEC,
                proj.jammed === true,
              );
              if (this.phase !== "playing") {
                break;
              }
            }
          }
        } else {
          // Player bullets vs flipped tables: check SHOT ORIGIN (originX/originY) instead of live player pos!
          let blockedByFrontTable = false;
          const ox = proj.originX ?? p.x;
          const oy = proj.originY ?? p.y;
          for (const table of room.tables) {
            if (table.flipped && !table.broken) {
              if (circleIntersectsBox(proj.x, proj.y, proj.radius, table.box)) {
                const { nx, ny } = getDirectionNormal(table.flipDir);
                const dot = proj.vx * nx + proj.vy * ny;
                const shotFromFrontSide = (ox - table.x) * nx + (oy - table.y) * ny > 0;
                if (dot < -0.001 && shotFromFrontSide) {
                  this.onProjectileSurfaceImpact(proj, room, events);
                  blockedByFrontTable = true;
                  events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
                  break;
                }
              }
            }
          }
          if (blockedByFrontTable) {
            continue;
          }

          let alreadyHit =
            this.piercedTargetIds.size > 0 ? this.piercedTargetIds.get(proj.id) : undefined;

          // Player bullets vs breakables
          let hitBreakable = false;
          for (const brk of room.breakables) {
            if (brk.broken) {
              continue;
            }
            const breakableKey = -brk.id;
            if (alreadyHit?.has(breakableKey)) {
              continue;
            }
            const r = proj.radius + BREAKABLE_RADIUS;
            const dx = proj.x - brk.x;
            const dy = proj.y - brk.y;
            if (dx * dx + dy * dy <= r * r) {
              brk.hp -= proj.damage;
              if (brk.hp <= 0) {
                this.breakBreakable(brk, room, events);
              }
              if (proj.pierceLeft > 0) {
                proj.pierceLeft -= 1;
                if (alreadyHit) {
                  alreadyHit.add(breakableKey);
                } else {
                  alreadyHit = new Set<number>([breakableKey]);
                  this.piercedTargetIds.set(proj.id, alreadyHit);
                }
              } else {
                this.onProjectileSurfaceImpact(proj, room, events);
                hitBreakable = true;
                break;
              }
            }
          }
          if (hitBreakable) {
            continue;
          }

          // Player bullets vs unopened chests (reveals Mimics on first shot!)
          let hitChest = false;
          for (const chest of room.chests) {
            if (chest.opened || chest.broken) {
              continue;
            }
            const r = proj.radius + CHEST_RADIUS;
            const dx = proj.x - chest.x;
            const dy = proj.y - chest.y;
            if (dx * dx + dy * dy <= r * r) {
              this.onProjectileSurfaceImpact(proj, room, events);
              hitChest = true;
              if (chest.isMimic && !chest.mimicRevealed) {
                this.triggerChestMimic(chest, room, events);
              } else {
                chest.hp -= proj.damage;
                if (chest.hp <= 0) {
                  this.shatterChest(chest, room, events);
                }
              }
              break;
            }
          }
          if (hitChest) {
            continue;
          }

          // Player bullets vs enemies
          const enemyCount = this.enemies.length;
          for (let ei = 0; ei < enemyCount; ei += 1) {
            const enemy = this.enemies[ei];
            if (!enemy || !enemy.alive) {
              continue;
            }
            if (enemy.kind === "gun-cultist" && enemy.dodgeRollSec > 0.16) {
              continue;
            }
            if (alreadyHit?.has(enemy.id)) {
              continue;
            }
            const r = proj.radius + enemy.radius;
            const dx = proj.x - enemy.x;
            const dy = proj.y - enemy.y;
            if (dx * dx + dy * dy <= r * r) {
              const survived = this.damageEnemy(
                enemy,
                proj.damage,
                proj.vx,
                proj.vy,
                events,
                proj.knockback,
              );
              if (survived && proj.chills === true) {
                enemy.chillSec = Math.max(enemy.chillSec, 3.5);
              }
              if (
                survived &&
                proj.canHex === true &&
                !enemy.isBoss &&
                enemy.hp <= enemy.maxHp * 0.45
              ) {
                enemy.stunSec = Math.max(enemy.stunSec, 0.85);
                enemy.hp = Math.min(enemy.hp, 6);
                events.push({
                  type: "world-popup",
                  text: "HEXED!",
                  x: enemy.x,
                  y: enemy.y - 20,
                  colorHex: "#E879F9",
                });
              }
              if (proj.explosiveRadius > 0) {
                this.triggerExplosion(
                  proj.x,
                  proj.y,
                  proj.explosiveRadius,
                  proj.damage * 0.75,
                  events,
                  enemyCount,
                );
              }
              if (proj.splitOnImpact) {
                this.spawnScramblerSeekers(proj.x, proj.y);
              }
              if (proj.thrownGunId !== undefined) {
                this.landThrownGunPickup(room, proj.thrownGunId, proj.x, proj.y);
              }
              if (proj.pierceLeft > 0) {
                proj.pierceLeft -= 1;
                if (alreadyHit) {
                  alreadyHit.add(enemy.id);
                } else {
                  alreadyHit = new Set<number>([enemy.id]);
                  this.piercedTargetIds.set(proj.id, alreadyHit);
                }
              } else {
                proj.alive = false;
                break;
              }
            }
          }
        }
      }
    } finally {
      this.steppingProjectiles = false;
      this.compactProjectiles();
    }
  }

  private settleInFlightThrownGuns(room: RoomData): void {
    for (let i = 0; i < this.projectiles.length; i += 1) {
      const proj = this.projectiles[i];
      if (proj && proj.alive && proj.thrownGunId !== undefined) {
        proj.alive = false;
        this.landThrownGunPickup(room, proj.thrownGunId, proj.x, proj.y);
      }
    }
  }

  private landThrownGunPickup(room: RoomData, gunId: GunId, x: number, y: number): void {
    const dropPos = this.findClearPickupPosition(room, x, y);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "gun-drop",
      x: dropPos.x,
      y: dropPos.y,
      vx: 0,
      vy: 0,
      value: 1,
      gunId,
      gunClip: 0,
      gunReserve: 0,
      label: GUNS[gunId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
  }

  private applyHoming(proj: ProjectileState, dt: number): void {
    let target: EnemyState | null = null;
    let bestDistSq = 340 * 340;
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.airborneSec > 0) {
        continue;
      }
      const dx = enemy.x - proj.x;
      const dy = enemy.y - proj.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        target = enemy;
      }
    }
    if (!target) {
      return;
    }
    const speed = Math.hypot(proj.vx, proj.vy) || 1;
    const currentAngle = Math.atan2(proj.vy, proj.vx);
    const desiredAngle = Math.atan2(target.y - proj.y, target.x - proj.x);
    const diff = normalizeAngle(desiredAngle - currentAngle);
    const maxTurn = proj.homingStrength * dt;
    const nextAngle = currentAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
    proj.vx = Math.cos(nextAngle) * speed;
    proj.vy = Math.sin(nextAngle) * speed;
  }

  private applyEnemyHoming(proj: ProjectileState, dt: number): void {
    const p = this.player;
    const speed = Math.hypot(proj.vx, proj.vy) || 1;
    const currentAngle = Math.atan2(proj.vy, proj.vx);
    const desiredAngle = Math.atan2(p.y - proj.y, p.x - proj.x);
    const diff = normalizeAngle(desiredAngle - currentAngle);
    const maxTurn = proj.homingStrength * dt;
    const nextAngle = currentAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
    proj.vx = Math.cos(nextAngle) * speed;
    proj.vy = Math.sin(nextAngle) * speed;
  }

  private onProjectileSurfaceImpact(
    proj: ProjectileState,
    room: RoomData,
    events: SimEvent[],
  ): void {
    proj.alive = false;
    if (proj.owner === "player") {
      if (proj.explosiveRadius > 0) {
        this.triggerExplosion(proj.x, proj.y, proj.explosiveRadius, proj.damage * 0.75, events);
      }
      if (proj.splitOnImpact) {
        this.spawnScramblerSeekers(proj.x, proj.y);
      }
      if (proj.thrownGunId !== undefined) {
        this.landThrownGunPickup(room, proj.thrownGunId, proj.x, proj.y);
      }
    } else {
      if (proj.splitIntoEnemyRing) {
        this.spawnEnemyRing(proj.x, proj.y, 10, 0, 210, 6, "enemy-red");
      }
      if (proj.explosiveRadius > 0) {
        this.triggerEnemyExplosion(
          proj.x,
          proj.y,
          proj.explosiveRadius,
          true,
          "Boss Rocket",
          events,
        );
      }
    }
  }

  private triggerEnemyExplosion(
    x: number,
    y: number,
    radius: number,
    damagePlayer: boolean,
    sourceLabel: string,
    events: SimEvent[],
  ): void {
    const room = this.getCurrentRoom();
    this.pushRoomDecal(room, "scorch", x, y, Math.max(0.8, radius / 80));
    this.igniteOilInRadius(x, y, radius, events);
    events.push({ type: "explosion", x, y, radius });
    this.screenShake = Math.max(this.screenShake, 7);
    if (damagePlayer && !this.isPlayerAirborne() && this.player.pitFallSec <= 0) {
      const dx = this.player.x - x;
      const dy = this.player.y - y;
      if (dx * dx + dy * dy <= (radius + PLAYER_RADIUS) ** 2) {
        this.damagePlayer(sourceLabel, events, PLAYER_HIT_INVULN_SEC);
      }
    }
  }

  private triggerExplosion(
    x: number,
    y: number,
    radius: number,
    splashDamage: number,
    events: SimEvent[],
    maxEnemyCount = this.enemies.length,
  ): void {
    const room = this.getCurrentRoom();
    this.clearEnemyBulletsInRadius(x, y, radius);
    this.pushRoomDecal(room, "scorch", x, y, Math.max(0.8, radius / 80));
    this.igniteOilInRadius(x, y, radius, events);

    const rSq = radius * radius;
    const enemyCount = Math.min(maxEnemyCount, this.enemies.length);
    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      const dx = enemy.x - x;
      const dy = enemy.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.damageEnemy(enemy, splashDamage, dx, dy, events, 180);
      }
    }

    for (const brk of room.breakables) {
      if (brk.broken) {
        continue;
      }
      const dx = brk.x - x;
      const dy = brk.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.breakBreakable(brk, room, events);
      }
    }

    // Explosions open Secret Walls within blast radius!
    if (room.secretWall && !room.secretWall.opened) {
      const dx = room.secretWall.x - x;
      const dy = room.secretWall.y - y;
      if (dx * dx + dy * dy <= (radius + 48) ** 2) {
        this.openSecretWall(room, events);
      }
    }

    this.screenShake = Math.max(this.screenShake, 10);
    this.hitstopSec = Math.max(this.hitstopSec, 0.035);
    events.push({ type: "explosion", x, y, radius });
  }

  private spawnScramblerSeekers(x: number, y: number): void {
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + this.rng() * 0.5;
      this.pushProjectile({
        id: this.allocId(),
        owner: "player",
        x,
        y,
        vx: Math.cos(a) * 320,
        vy: Math.sin(a) * 320,
        originX: x,
        originY: y,
        radius: 4.5,
        damage: 7,
        knockback: 45,
        visual: "player-magenta",
        pierceLeft: 0,
        bouncesLeft: 1,
        homingStrength: 7.5,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 1.5,
        alive: true,
      });
    }
  }

  private damageEnemy(
    enemy: EnemyState,
    amount: number,
    dirX: number,
    dirY: number,
    events: SimEvent[],
    knockback = 75,
    isDot = false,
  ): boolean {
    if (!enemy.alive) {
      return false;
    }

    // Airborne leaps/dives are untargetable mid-air
    if (enemy.airborneSec > 0) {
      return true;
    }

    // Armored closed shells (Iron Maiden, Iron Juggernaut ball/darkness, Iron Wyrm P2 curtain)
    if (enemy.shellClosed) {
      if (!isDot) {
        events.push({ type: "bullet-ricochet", x: enemy.x, y: enemy.y });
      }
      return true;
    }

    // Provoke passive Royal Herald if damaged
    if (enemy.kind === "chancellor" && !enemy.hostile) {
      enemy.hostile = true;
      events.push({
        type: "world-popup",
        text: "ROYAL HERALD PROVOKED!",
        x: enemy.x,
        y: enemy.y - 22,
        colorHex: "#FACC15",
      });
    }

    let appliedDamage = amount;
    if (enemy.isBoss) {
      const cap = BOSS_DPS_CAP_BY_CHAMBER[this.floor.chamber];
      const remainingFull = Math.max(0, cap - this.bossDpsWindowDamage);
      if (amount > remainingFull) {
        appliedDamage = remainingFull + (amount - remainingFull) * 0.35;
      }
      this.bossDpsWindowDamage = Math.min(cap * 2.5, this.bossDpsWindowDamage + appliedDamage);
    }

    enemy.hp -= appliedDamage;
    if (!isDot) {
      enemy.hitFlashSec = 0.085;
    }

    // Active Item recharge (accelerated by Ice Cube & Coolness)
    const rechargeMult =
      (this.iceCubeActiveSec > 0 ? 1.35 : 1.0) * (1 + this.player.coolness * 0.05);
    for (const activeSlot of this.player.activeItems) {
      if (!activeSlot.singleUse && !activeSlot.consumed && activeSlot.chargeMax > 0) {
        activeSlot.chargeCurrent = Math.min(
          activeSlot.chargeMax,
          activeSlot.chargeCurrent + appliedDamage * rechargeMult,
        );
      }
    }

    if (!isDot) {
      const hitColor = enemy.isBoss
        ? BOSSES[enemy.kind as BossKind].hitColorHex
        : ENEMIES[enemy.kind as EnemyKind].hitColorHex;
      events.push({ type: "enemy-hit", x: enemy.x, y: enemy.y, colorHex: hitColor });

      // Real directional knockback (pushing non-flying enemies into pits kills them!)
      const mag = Math.hypot(dirX, dirY);
      const room = this.getCurrentRoom();
      if (mag > 0.01 && !enemy.isBoss && enemy.kind !== "dragun-knife" && knockback > 0) {
        const resist = enemy.kind === "gun-nut" || enemy.kind === "lead-maiden" ? 0.25 : 1.0;
        const kbDist = (knockback / 75) * 14 * resist;
        this.moveEntityWithObstacles(
          enemy,
          enemy.radius,
          (dirX / mag) * kbDist,
          (dirY / mag) * kbDist,
          room,
          false,
        );
        if (!isEnemyFlying(enemy.kind)) {
          for (const pit of room.pitBoxes) {
            if (isPointInBox(enemy.x, enemy.y, pit, -2)) {
              events.push({
                type: "world-popup",
                text: "PIT FALL!",
                x: enemy.x,
                y: enemy.y - 16,
                colorHex: "#38BDF8",
              });
              this.killEnemy(enemy, events, dirX, dirY);
              return false;
            }
          }
        }
      }
    }

    if (enemy.hp <= 0) {
      // Bone Trooper collapses into revivable skull form on first lethal hit!
      if (enemy.kind === "shelleton" && enemy.skullReviveSec <= 0 && enemy.phase === 1) {
        enemy.phase = 2;
        enemy.skullReviveSec = 4.0;
        enemy.hp = Math.max(12, Math.round(enemy.maxHp * 0.25));
        enemy.dodgeRollSec = 0;
        enemy.telegraphSec = 0;
        events.push({
          type: "world-popup",
          text: "CRUSH THE SKULL!",
          x: enemy.x,
          y: enemy.y - 22,
          colorHex: "#E2E8F0",
        });
        return true;
      }
      this.killEnemy(enemy, events, dirX, dirY);
      return false;
    }
    return true;
  }

  private killEnemy(enemy: EnemyState, events: SimEvent[], kbDirX = 0, kbDirY = 0): void {
    if (!enemy.alive) {
      return;
    }
    enemy.alive = false;
    enemy.hp = 0;
    this.kills += 1;
    const room = this.getCurrentRoom();

    // Persistent tumbling knocked-back × _ × corpse!
    if (enemy.kind !== "dragun-knife") {
      this.pushRoomCorpse(room, enemy, kbDirX, kbDirY);
    }

    if (enemy.isBoss) {
      const bossDef = BOSSES[enemy.kind as BossKind];
      this.score += bossDef.score;
      this.hitstopSec = Math.max(this.hitstopSec, 0.06);
      this.screenShake = Math.max(this.screenShake, 12);

      if (enemy.kind === "bullet-king") {
        for (const other of this.enemies) {
          if (other.alive && other.kind === "chancellor" && !other.hostile) {
            other.alive = false;
            events.push({
              type: "world-popup",
              text: "ROYAL HERALD FLED!",
              x: other.x,
              y: other.y - 20,
              colorHex: "#FACC15",
            });
          }
        }
      }

      if (enemy.kind === "trigger-smiley" || enemy.kind === "trigger-shades") {
        let partner: EnemyState | undefined;
        for (let i = 0; i < this.enemies.length; i += 1) {
          const other = this.enemies[i];
          if (
            other &&
            other.alive &&
            (other.kind === "trigger-smiley" || other.kind === "trigger-shades")
          ) {
            partner = other;
            break;
          }
        }
        if (partner && !partner.enraged) {
          partner.enraged = true;
          partner.hp = Math.min(
            partner.maxHp,
            Math.max(partner.hp + Math.ceil(partner.maxHp * 0.25), Math.ceil(partner.maxHp * 0.5)),
          );
          partner.attackCooldown = 0.35;
          events.push({ type: "boss-cue", cue: "twins-rage", x: partner.x, y: partner.y });
          this.showBanner("BARREL BRO ENRAGED!", "Survivor Healed & Enraged!", "#EF4444");
        }
      }

      // When the final boss in a boss room falls, dismiss remaining boss minions and pending sigils
      // so lingering adds/turrets never softlock the boss room or keep firing post-victory.
      if (room.kind === "boss") {
        let bossRemaining = false;
        for (let i = 0; i < this.enemies.length; i += 1) {
          const other = this.enemies[i];
          if (other && other.alive && other.isBoss) {
            bossRemaining = true;
            break;
          }
        }
        if (!bossRemaining) {
          for (let i = 0; i < this.enemies.length; i += 1) {
            const minion = this.enemies[i];
            if (!minion || !minion.alive || minion.isBoss) {
              continue;
            }
            minion.alive = false;
            minion.hp = 0;
            events.push({
              type: "enemy-kill",
              x: minion.x,
              y: minion.y,
              isBoss: false,
              enemyKind: minion.kind,
            });
          }
          this.summonSigils.length = 0;
        }
      }
    } else {
      const def = ENEMIES[enemy.kind as EnemyKind];
      this.score += def.score * (enemy.jammed ? 2 : 1);

      // Drop shell casings (2× for Hexed enemies!)
      const rawCasingVal =
        def.casingMin + Math.floor(this.rng() * (def.casingMax - def.casingMin + 1));
      const casingVal = rawCasingVal * (enemy.jammed ? 2 : 1);
      if (casingVal > 0) {
        const dropPos = this.findClearPickupPosition(room, enemy.x, enemy.y);
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "casing",
          x: dropPos.x,
          y: dropPos.y,
          vx: (this.rng() - 0.5) * 60,
          vy: (this.rng() - 0.5) * 60,
          value: casingVal,
          collected: false,
          magnetized: room.cleared,
          ageSec: 0,
        });
      }

      // Chest Mimic drops its free unlocked reward!
      if (enemy.kind === "chest-mimic") {
        const reward = this.mimicRewards.get(enemy.id);
        this.mimicRewards.delete(enemy.id);
        this.spawnChestReward(room, {
          x: enemy.x,
          y: enemy.y,
          rarity: reward?.rarity ?? pickChestRarity(this.floor.chamber, this.rng),
          rewardKind: reward?.rewardKind ?? "gun",
        });
        events.push({
          type: "world-popup",
          text: "FREE MIMIC LOOT!",
          x: enemy.x,
          y: enemy.y - 24,
          colorHex: "#22C55E",
        });
      } else if (enemy.kind === "red-shotgun") {
        this.spawnEnemyRing(enemy.x, enemy.y, 6, this.rng() * Math.PI, 185, 6, "enemy-red");
      } else if (enemy.kind === "blue-shotgun") {
        this.spawnEnemyRing(enemy.x, enemy.y, 8, this.rng() * Math.PI, 195, 6, "enemy-red");
      } else if (enemy.kind === "blobulon") {
        this.pushRoomDecal(room, "slime", enemy.x, enemy.y, 1.1);
        for (const [ox, oy] of BLOBULON_SPLIT_OFFSETS) {
          const spawnPos = { x: enemy.x + ox, y: enemy.y + oy };
          this.moveEntityWithObstacles(spawnPos, 10, 0, 0, room, true);
          this.pushEnemy(this.createEnemyEntity("mini-blobulon", false, spawnPos.x, spawnPos.y));
        }
      }
    }

    events.push({
      type: "enemy-kill",
      x: enemy.x,
      y: enemy.y,
      isBoss: enemy.isBoss,
      enemyKind: enemy.kind,
    });
  }

  private damagePlayer(
    killedByLabel: string,
    events: SimEvent[],
    invulnDuration: number,
    fullHeart = false,
  ): void {
    const p = this.player;
    if (this.godMode || p.invulnSec > 0 || p.leadSkinSec > 0) {
      return;
    }

    let armorBroken = false;
    if (p.armor > 0) {
      p.armor -= 1;
      armorBroken = true;
      this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS, true, events);
    } else {
      const damageHalfHearts = fullHeart ? 2 : 1;
      p.halfHearts = Math.max(0, p.halfHearts - damageHalfHearts);
    }

    p.invulnSec = invulnDuration;
    p.hitFlashSec = 0.22;
    this.screenShake = Math.max(this.screenShake, 8);

    const room = this.getCurrentRoom();
    if (room.kind === "boss" && !room.cleared) {
      this.bossTookHit = true;
    }

    if (this.hasPassive("enraging-photo")) {
      p.rageSec = ENRAGING_PHOTO_DURATION_SEC;
      this.refillWeaponSlot(this.getActiveWeaponSlot());
      p.isReloading = false;
    }

    events.push({ type: "player-hit", x: p.x, y: p.y, armorBroken });

    if (p.halfHearts <= 0) {
      this.killedBy = killedByLabel;
      this.phase = "gameover";
    }
  }

  private stepHazards(dt: number, events: SimEvent[]): void {
    const p = this.player;
    const airborne = this.isPlayerAirborne();
    let playerInActiveFire = false;
    let playerFireSource = "Fire";

    this.steppingHazards = true;
    try {
      for (let i = 0; i < this.hazards.length; i += 1) {
        const hazard = this.hazards[i];
        if (!hazard || !hazard.alive) {
          continue;
        }
        hazard.timerSec += dt;

        if (hazard.kind === "water") {
          for (const other of this.hazards) {
            if (other.alive && (other.kind === "fire" || other.kind === "poison")) {
              const dx = other.x - hazard.x;
              const dy = other.y - hazard.y;
              if (dx * dx + dy * dy <= (hazard.radius + other.radius) ** 2) {
                other.alive = false;
              }
            }
          }
          // Water Pool instantly extinguishes player burnMeter!
          if (!airborne && p.burnMeter > 0) {
            const pdx = p.x - hazard.x;
            const pdy = p.y - hazard.y;
            if (pdx * pdx + pdy * pdy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
              p.burnMeter = 0;
              events.push({ type: "burn-extinguish", x: p.x, y: p.y });
            }
          }
          for (const enemy of this.enemies) {
            if (!enemy.alive || isEnemyFlying(enemy.kind)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.burnSec = 0;
              enemy.poisonSec = 0;
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "oil") {
          // Oil Slick ignites into roaring Fire Slick if overlapped by Fire!
          for (const other of this.hazards) {
            if (other.alive && other.kind === "fire") {
              const dx = other.x - hazard.x;
              const dy = other.y - hazard.y;
              if (dx * dx + dy * dy <= (hazard.radius + other.radius) ** 2) {
                this.igniteOilInRadius(hazard.x, hazard.y, hazard.radius + 16, events);
                break;
              }
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "electric-water") {
          // Electric Water chains to adjacent water puddles & shocks grounded enemies!
          this.electrifyWaterAt(hazard.x, hazard.y, hazard.radius + 8, events);
          const dps = this.hasSynergy("storm-surge")
            ? ELECTRIC_WATER_DPS * 1.35
            : ELECTRIC_WATER_DPS;
          for (const enemy of this.enemies) {
            if (!enemy.alive || isEnemyFlying(enemy.kind)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              const hpBefore = enemy.hp;
              const survived = this.damageEnemy(enemy, dps * dt, 0, 0, events, 0, true);
              if (survived && enemy.hp < hpBefore) {
                enemy.hitFlashSec = Math.max(enemy.hitFlashSec, 0.05);
              }
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "fire") {
          for (const enemy of this.enemies) {
            if (!enemy.alive || isEnemyFlying(enemy.kind)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.burnSec = Math.max(enemy.burnSec, 2.5);
            }
          }
          if (!airborne && p.pitFallSec <= 0 && hazard.timerSec >= FIRE_IGNITE_DELAY_SEC) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
              playerInActiveFire = true;
              playerFireSource = this.hazardSources.get(hazard.id) ?? "Fire";
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "poison") {
          for (const enemy of this.enemies) {
            if (!enemy.alive || isEnemyFlying(enemy.kind)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.poisonSec = Math.max(enemy.poisonSec, 3.0);
            }
          }
          if (!airborne && p.pitFallSec <= 0 && hazard.timerSec >= FIRE_IGNITE_DELAY_SEC) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
              this.damagePlayer("Toxic Pool", events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "dragun-pocket") {
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.timerSec >= hazard.durationSec) {
          // Missile detonation
          hazard.alive = false;
          this.spawnEnemyRing(hazard.x, hazard.y, 8, this.rng() * 0.5, 210, 6, "enemy-orange");
          this.pushRoomDecal(this.getCurrentRoom(), "scorch", hazard.x, hazard.y, 0.9);
          this.igniteOilInRadius(hazard.x, hazard.y, hazard.radius, events);
          events.push({ type: "explosion", x: hazard.x, y: hazard.y, radius: hazard.radius });
          if (!airborne && p.pitFallSec <= 0) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS) ** 2) {
              const source = this.hazardSources.get(hazard.id) ?? "Minigun Gull's Rockets";
              this.damagePlayer(source, events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
        }
      }

      // Player overhead burnMeter fills in Fire Slick -> burns at 1.0 (cool down smoothly outside fire)
      if (playerInActiveFire && this.phase === "playing") {
        p.burnMeter = Math.min(1.0, p.burnMeter + dt * 1.15);
        if (p.burnMeter >= 1.0) {
          p.burnMeter = 0.45;
          this.damagePlayer(playerFireSource, events, PLAYER_HIT_INVULN_SEC);
        }
      } else if (p.burnMeter > 0) {
        p.burnMeter = Math.max(0, p.burnMeter - dt * 0.22);
      }
    } finally {
      this.steppingHazards = false;
      this.compactHazards();
    }
  }

  private stepPickups(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;

    for (const pickup of room.pickups) {
      if (pickup.collected) {
        continue;
      }
      pickup.ageSec += dt;
      pickup.x += pickup.vx * dt;
      pickup.y += pickup.vy * dt;
      pickup.vx *= Math.max(0, 1 - dt * 6);
      pickup.vy *= Math.max(0, 1 - dt * 6);
      clampPosToRoomInPlace(pickup, room, 12);

      const dx = p.x - pickup.x;
      const dy = p.y - pickup.y;
      const dist = Math.hypot(dx, dy);

      if (
        pickup.kind === "casing" &&
        (room.cleared || pickup.magnetized || dist < CASING_MAGNET_RADIUS)
      ) {
        if (room.cleared) {
          pickup.magnetized = true;
        }
        const pull = pickup.magnetized ? 460 : 260;
        if (dist > 0.1) {
          pickup.x += (dx / dist) * pull * dt;
          pickup.y += (dy / dist) * pull * dt;
        }
      }

      if (!isInteractPickup(pickup) && dist <= PICKUP_COLLECT_RADIUS) {
        this.collectPickup(pickup, events);
      }
    }

    this.compactPickups(room);
  }

  private collectPickup(pickup: PickupState, events: SimEvent[]): void {
    const p = this.player;
    if (pickup.collected) {
      return;
    }

    switch (pickup.kind) {
      case "heart-full":
        if (p.halfHearts >= p.maxHalfHearts) {
          this.savedHalfHearts += 2;
          events.push({
            type: "world-popup",
            text: "SAVED TO DISPENSER",
            x: pickup.x,
            y: pickup.y - 18,
            colorHex: "#F87171",
          });
        } else {
          const missing = p.maxHalfHearts - p.halfHearts;
          const overflow = Math.max(0, 2 - missing);
          p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 2);
          if (overflow > 0) {
            this.savedHalfHearts += overflow;
            events.push({
              type: "world-popup",
              text: "SAVED +1 TO DISPENSER",
              x: pickup.x,
              y: pickup.y - 18,
              colorHex: "#F87171",
            });
          }
        }
        break;
      case "heart-half":
        if (p.halfHearts >= p.maxHalfHearts) {
          this.savedHalfHearts += 1;
          events.push({
            type: "world-popup",
            text: "SAVED TO DISPENSER",
            x: pickup.x,
            y: pickup.y - 18,
            colorHex: "#F87171",
          });
        } else {
          p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 1);
        }
        break;
      case "armor":
        p.armor += 1;
        break;
      case "blank":
        p.blanks += 1;
        break;
      case "key":
        p.keys += 1;
        break;
      case "casing":
        p.casings += pickup.value;
        this.score += pickup.value * 5;
        break;
      case "ammo-box": {
        if (!this.canUseAmmoRefill()) {
          return;
        }
        const refilled = this.refillGreenAmmoBox();
        this.showBanner(
          "AMMO BOX",
          refilled ? `Refilled ${GUNS[refilled.gunId].name} (100%)` : "Restored 100% Reserve Ammo",
          "#22C55E",
        );
        break;
      }
      case "spread-ammo-box":
        if (!this.canUseAmmoRefill()) {
          return;
        }
        this.refillSpreadAmmoBox();
        this.showBanner("SPREAD AMMO", "50% Primary · 20% All Other Guns", "#F59E0B");
        break;
      case "junk":
        p.junkCount += 1;
        events.push({
          type: "world-popup",
          text: `JUNK (+${String(Math.round(p.junkCount * JUNK_DAMAGE_BONUS_PER_STACK * 100))}% DMG)`,
          x: pickup.x,
          y: pickup.y - 18,
          colorHex: "#A8A29E",
        });
        break;
      case "master-round":
        this.grantPassive("master-round", events, pickup.bonusConsumed === true);
        break;
      case "gun-drop":
        if (pickup.gunId) {
          this.grantWeapon(pickup.gunId, true, events, pickup.gunClip, pickup.gunReserve);
        }
        break;
      case "passive-drop":
        if (pickup.passiveId) {
          this.grantPassive(pickup.passiveId, events, pickup.bonusConsumed === true);
        }
        break;
      case "active-drop":
        if (pickup.activeItemId) {
          this.grantActiveItem(pickup.activeItemId, pickup.activeCharge);
        }
        break;
    }

    pickup.collected = true;
    events.push({ type: "pickup", kind: pickup.kind, x: pickup.x, y: pickup.y });
  }

  private stepCasings(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    for (const casing of this.casings) {
      const prevLife = casing.lifeSec;
      casing.lifeSec += dt;
      if (casing.lifeSec < 0.35) {
        casing.x += casing.vx * dt;
        casing.y += casing.vy * dt;
        casing.vx *= Math.max(0, 1 - dt * 6);
        casing.vy *= Math.max(0, 1 - dt * 6);
        casing.rotation += casing.vRot * dt;
        clampPosToRoomInPlace(casing, room, 4);
        if (prevLife < 0.22 && casing.lifeSec >= 0.22) {
          events.push({ type: "casing-bounce" });
        }
      }
    }
  }

  private stepBlankWaves(dt: number): void {
    const list = this.blankWaves;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const wave = list[read];
      if (!wave) {
        continue;
      }
      wave.ageSec += dt;
      if (
        !Number.isFinite(wave.durationSec) ||
        wave.durationSec <= 0 ||
        wave.ageSec >= wave.durationSec
      ) {
        continue;
      }
      const t = Math.min(1, Math.max(0, wave.ageSec / wave.durationSec));
      wave.radius = 24 + (wave.maxRadius - 24) * (1 - (1 - t) * (1 - t));
      if (write !== read) {
        list[write] = wave;
      }
      write += 1;
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private checkRoomClear(events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (!room.locked || !room.enemiesSpawned) {
      return;
    }
    if (this.summonSigils.length > 0) {
      return;
    }
    if (room.kind === "combat" && room.waveIndex < room.waveCount) {
      return;
    }
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        return;
      }
    }

    this.enemies.length = 0;
    room.locked = false;
    room.cleared = true;
    for (const proj of this.projectiles) {
      if (proj.owner !== "player") {
        proj.alive = false;
      }
    }
    this.compactProjectiles();
    this.hazards.length = 0;
    this.hazardSources.clear();
    for (const pk of room.pickups) {
      if (!pk.collected && pk.kind === "casing") {
        pk.magnetized = true;
      }
    }
    this.roomRevision += 1;

    if (room.kind === "combat") {
      this.score += 100;
      events.push({ type: "room-clear" });
      events.push({ type: "door-open" });

      const dropChance =
        (this.hasPassive("dog-sense") ? 0.62 : 0.36) + Math.min(0.2, this.player.coolness * 0.04);
      if (this.rng() < dropChance) {
        const dropRoll = this.rng();
        const dropKind: PickupState["kind"] =
          dropRoll < 0.28
            ? "heart-half"
            : dropRoll < 0.48
              ? "key"
              : dropRoll < 0.66
                ? "blank"
                : dropRoll < 0.8
                  ? "ammo-box"
                  : dropRoll < 0.9
                    ? "spread-ammo-box"
                    : "armor";
        const clearDropPos = this.findClearPickupPosition(
          room,
          room.width * 0.5,
          room.height * 0.5,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: dropKind,
          x: clearDropPos.x,
          y: clearDropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }

      if (this.companion) {
        this.companion.barkTimerSec = 1.2;
        if (this.rng() < 0.35) {
          this.companion.digging = true;
          const digRoll = this.rng();
          const digKind: PickupState["kind"] =
            digRoll < 0.35
              ? "key"
              : digRoll < 0.65
                ? "blank"
                : digRoll < 0.85
                  ? "heart-half"
                  : "armor";
          const digPos = this.findClearPickupPosition(room, this.companion.x, this.companion.y);
          this.pushRoomPickup(room, {
            id: this.allocId(),
            kind: digKind,
            x: digPos.x,
            y: digPos.y,
            vx: 0,
            vy: 0,
            value: 1,
            collected: false,
            magnetized: false,
            ageSec: 0,
          });
          events.push({
            type: "world-popup",
            text: "BISCUIT DUG UP LOOT!",
            x: digPos.x,
            y: digPos.y - 22,
            colorHex: "#22C55E",
          });
        }
      }
      return;
    }

    if (room.kind === "boss") {
      this.bossesSlain += 1;
      room.elevatorOpen = true;
      this.roomRevision += 1;
      const flawless = !this.bossTookHit;
      const cx = room.width * 0.5;
      const cy = room.height * 0.52;

      // Award Keep Credits on Boss defeat (+2 bonus for flawless Crown Seal!)
      const hegemonyAward = CHAMBERS[this.floor.chamber].hegemonyReward + (flawless ? 2 : 0);
      this.hegemonyEarned += hegemonyAward;
      events.push({
        type: "world-popup",
        text: `+${String(hegemonyAward)} KEEP CREDITS`,
        x: cx,
        y: cy - 36,
        colorHex: "#38BDF8",
      });

      const rarity = pickChestRarity(this.floor.chamber, this.rng);
      const dropGun = !this.gotGunThisFloor || this.rng() < 0.72;
      if (dropGun) {
        const gunId = pickLootGun(
          rarity,
          this.player.weapons.map((w) => w.gunId),
          this.rng,
          this.unlockedGuns,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "gun-drop",
          x: cx - 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          gunId,
          label: GUNS[gunId].name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      } else {
        const passiveId = pickLootPassive(rarity, this.player.passives, this.rng);
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "passive-drop",
          x: cx - 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          passiveId,
          label: PASSIVES[passiveId].name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "casing",
        x: cx,
        y: cy + 32,
        vx: 0,
        vy: 0,
        value: 20 + this.floor.chamber * 10,
        collected: false,
        magnetized: true,
        ageSec: 0,
      });

      if (flawless) {
        this.masterRounds += 1;
        this.score += 500;
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "master-round",
          x: cx + 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          label: "Crown Seal",
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
        this.showBanner(
          "FLAWLESS VICTORY!",
          `Crown Seal ${CHAMBER_ROMAN[this.floor.chamber]} Awarded`,
          "#FACC15",
          "passive",
          "master-round",
        );
      } else {
        this.showBanner(
          "BOSS DEFEATED!",
          this.floor.chamber < MAX_CHAMBER
            ? "Chamber Elevator Unlocked"
            : "Claim the Relic of First Fire!",
          "#22C55E",
        );
      }

      events.push({ type: "door-open" });
      events.push({ type: "boss-defeated", flawless });
      return;
    }

    // Chest Mimic room clear (non-combat / non-boss room unlocked after killing Mimic!)
    events.push({ type: "room-clear" });
    events.push({ type: "door-open" });
  }

  private moveEntityWithObstacles(
    entity: { x: number; y: number },
    radius: number,
    dx: number,
    dy: number,
    room: RoomData,
    avoidPits = false,
    ignoreUnflippedTables = false,
  ): void {
    entity.x += dx;
    entity.y += dy;

    clampPosToRoomInPlace(entity, room, radius);

    for (const vBox of room.voidBoxes) {
      resolveCircleVsRectInPlace(entity, radius, vBox.x, vBox.y, vBox.w, vBox.h);
    }

    for (const pillar of room.pillarBoxes) {
      resolveCircleVsRectInPlace(entity, radius, pillar.x, pillar.y, pillar.w, pillar.h);
    }

    for (const table of room.tables) {
      if (!table.broken && (!ignoreUnflippedTables || table.flipped)) {
        const box = table.box;
        resolveCircleVsRectInPlace(entity, radius, box.x, box.y, box.w, box.h);
      }
    }

    for (const chest of room.chests) {
      if (!chest.broken && !chest.mimicRevealed) {
        resolveCircleVsRectInPlace(
          entity,
          radius,
          chest.x - CHEST_SOLID_RADIUS,
          chest.y - CHEST_SOLID_RADIUS,
          CHEST_SOLID_RADIUS * 2,
          CHEST_SOLID_RADIUS * 2,
        );
      }
    }

    if (room.shopCounterBox) {
      const box = room.shopCounterBox;
      resolveCircleVsRectInPlace(entity, radius, box.x, box.y, box.w, box.h);
    }

    if (avoidPits) {
      for (const pit of room.pitBoxes) {
        resolveCircleVsRectInPlace(entity, radius, pit.x, pit.y, pit.w, pit.h);
      }
    }

    clampPosToRoomInPlace(entity, room, radius);
  }
}
